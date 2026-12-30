"""Torch-free inference: an ONNX bundle (:mod:`vtuberai.onnx_bundle`) run with onnxruntime + numpy.

    from motion.runtime import OnnxModels
    models = OnnxModels(threads=4)           # checkpoints/motion_generator
    segment = models.segment(models.presets['happy'].style)
    for pcm in chunks_16k:                     # any chunk size, float32 mono 16 kHz
        frames = segment.push(pcm)             # (k, 59) newly final render frames
    frames = segment.finish()

Same contract as the torch path (:class:`vtuberai.live.LiveSegment`): render frames
``[blendshapes 52 | head quat 4 | head translation 3]``, frame ``k`` covering audio
``[k / 25, (k + 1) / 25)``. :class:`OnnxAudioStream` mirrors
:class:`~vtuberai.audio_encoder.streaming.StreamingConvEncoder` and :class:`OnnxMotionStream`
mirrors :class:`~vtuberai.motion_generator.model.MotionGeneratorStream`; with the same noise
they match the torch outputs to float precision (``scripts/export_onnx.py`` checks this).

Imports nothing from torch: needs numpy, scipy (head-pose conversion) and onnxruntime.
"""

from __future__ import annotations

import copy
import json
import math
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Dict, List, Optional

import numpy as np

from .face_motion import LAYOUTS
from .frames import FRAME_DIM, latent_to_frames

DEFAULT_BUNDLE = Path(__file__).resolve().parents[1] / 'checkpoints' / 'motion_generator'
STYLE_RAMP_BLOCKS = 2
ROPE_MAX_PERIOD = 10_000.0
F32 = np.float32


def _session(path: Path, threads: int):
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = max(1, int(threads))
    options.inter_op_num_threads = 1
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    return ort.InferenceSession(str(path), options, providers=['CPUExecutionProvider'])


@dataclass
class Preset:
    name: str
    style: np.ndarray            # (1, 1, d_style)
    listening_face: np.ndarray   # (52,)


class OnnxModels:
    """A loaded bundle: both ONNX sessions, the emotion presets and the stream settings."""

    def __init__(self, bundle=DEFAULT_BUNDLE, threads: int = 4):
        self.path = Path(bundle)
        meta_path = self.path / 'model.json'
        if not meta_path.is_file():
            raise FileNotFoundError(f'no ONNX bundle at {self.path} (export one with scripts/export_onnx.py)')
        self.meta = json.loads(meta_path.read_text())
        self.audio_meta, self.motion_meta = self.meta['audio_encoder'], self.meta['motion_generator']
        self.audio = _session(self.path / self.audio_meta['file'], threads)
        self.denoiser = _session(self.path / self.motion_meta['file'], threads)
        self.denoiser_inputs = {i.name for i in self.denoiser.get_inputs()}
        styles = np.load(self.path / 'styles.npz')
        self.null_style = styles['null_style'].astype(F32)
        self.presets: Dict[str, Preset] = {
            name: Preset(name, styles[f'style/{name}'].astype(F32), styles[f'listening/{name}'].astype(F32))
            for name in self.meta['emotions']}
        self.latency_s = float(self.meta['latency_s'])
        self.fps = int(self.meta['fps'])
        self.block_size = int(self.motion_meta['block_size'])
        self.layout = LAYOUTS[self.motion_meta['layout']]
        self.latent_mean = np.asarray(self.motion_meta['latent_mean'], F32)
        self.latent_std = np.asarray(self.motion_meta['latent_std'], F32)
        self.is_distilled = bool(self.motion_meta['use_r_embed'])

    def audio_stream(self) -> 'OnnxAudioStream':
        return OnnxAudioStream(self)

    def motion_stream(self, style: Optional[np.ndarray] = None, **kwargs) -> 'OnnxMotionStream':
        return OnnxMotionStream(self, style, **kwargs)

    def segment(self, style: Optional[np.ndarray] = None, seed: Optional[int] = 0, **kwargs) -> 'OnnxLiveSegment':
        return OnnxLiveSegment(self, style, seed=seed, **kwargs)

    def warmup(self, seconds: float = 1.0) -> None:
        segment = self.segment(None, seed=0)
        segment.push(np.zeros(int(16000 * seconds), F32))
        segment.finish()


class OnnxAudioStream:
    """16 kHz chunks in, newly final 25 Hz features out (as ``StreamingConvEncoder``)."""

    def __init__(self, models: OnnxModels):
        self.session = models.audio
        meta = models.audio_meta
        self.frame = int(meta['frame_samples'])
        self.lookahead = int(meta['lookahead'])
        self.out_dim = int(meta['out_dim'])
        self.state_shapes = [tuple(s) for s in meta['state_shapes']]
        self.state_names = [f'state_{i}' for i in range(len(self.state_shapes))]
        self.reset()

    def reset(self):
        self.state = [np.zeros(s, F32) for s in self.state_shapes]
        self.buffer = np.zeros(0, F32)
        self._skip = self.lookahead

    def _run(self, samples: np.ndarray) -> np.ndarray:
        feeds = {'audio': samples[None].astype(F32), **dict(zip(self.state_names, self.state))}
        feats, *self.state = self.session.run(None, feeds)
        feats = feats[0]
        if self._skip:
            n = min(self._skip, len(feats))
            feats, self._skip = feats[n:], self._skip - n
        return feats

    def push(self, chunk: np.ndarray) -> np.ndarray:
        self.buffer = np.concatenate([self.buffer, np.asarray(chunk, F32).reshape(-1)])
        n = len(self.buffer) // self.frame
        if n == 0:
            return np.zeros((0, self.out_dim), F32)
        ready, self.buffer = self.buffer[: n * self.frame], self.buffer[n * self.frame:]
        return self._run(ready)

    def flush(self) -> np.ndarray:
        out = self._run(np.zeros(self.lookahead * self.frame, F32)) if self.lookahead \
            else np.zeros((0, self.out_dim), F32)
        self.reset()
        return out


def rope_tables(offset: int, length: int, d_head: int):
    """cos / sin ``(length, d_head / 2)`` for positions ``offset ..`` (float32, as the torch model)."""
    half = d_head // 2
    ds = np.arange(half, dtype=F32)
    freqs = np.exp(F32(-math.log(ROPE_MAX_PERIOD)) * ds * F32(2.0) / F32(d_head)).astype(F32)
    angles = (np.arange(length, dtype=F32) + F32(offset))[:, None] * freqs[None]
    return np.cos(angles).astype(F32), np.sin(angles).astype(F32)


def append_bias(n_new: int, n_past: int, block_size: int, audio_lookahead: bool) -> np.ndarray:
    """``DenoisingNetwork._block_causal_append_bias``: additive mask for ``n_new`` tokens after ``n_past``."""
    bias = np.zeros((n_new, n_past + n_new), F32)
    if n_new > 1:
        idx = np.arange(n_new)
        block = (idx // 2) // block_size
        attend = block[None, :] <= block[:, None]
        if audio_lookahead:
            attend |= (block[None, :] == block[:, None] + 1) & (idx % 2 == 0)[None, :]
        bias[:, n_past:] = np.where(attend, F32(0.0), F32(-np.inf))
    return bias


class OnnxMotionStream:
    """Block-wise generation with an explicit KV-cache (as ``MotionGeneratorStream``)."""

    def __init__(self, models: OnnxModels, style: Optional[np.ndarray] = None, cfg_scale: Optional[float] = None,
                 steps: Optional[int] = None, seed: Optional[int] = 0, cache_mode: str = 'reset',
                 noise: Optional[Callable[[tuple], np.ndarray]] = None):
        if cache_mode not in ('reset', 'sliding'):
            raise ValueError(f'cache_mode must be "reset" or "sliding", got {cache_mode!r}')
        meta = models.motion_meta
        self.models, self.session = models, models.denoiser
        self.block = int(meta['block_size'])
        self.n_future = int(meta['n_future'])
        self.cfg_scale = float(meta['cfg_scale'] if cfg_scale is None else cfg_scale)
        self.steps = int(meta['steps'] if steps is None else steps)
        self.cfg_split = 2 if self.cfg_scale > 0 else 1
        self.cache_mode = cache_mode
        self.n_layers, self.n_heads, self.d_head = int(meta['n_layers']), int(meta['n_heads']), int(meta['d_head'])
        self.d_exp, self.audio_dim = int(meta['d_exp']), int(meta['audio_dim'])
        self.max_cache = int(meta['max_cache_length'])
        self.context_timestep = F32(meta['context_timestep'])
        self.use_r = 'r_timestep' in models.denoiser_inputs
        # An attribute (not a closure) so a copy of the stream gets its own generator: see OnnxLiveSegment.preview.
        self._rng = np.random.default_rng(seed)
        self.noise = noise or self._standard_noise
        self.use_null = np.array([0.0, 1.0][: self.cfg_split], F32)
        self.style_in = self._style(style)
        self._ramp: List[np.ndarray] = []
        self.past_names = [f'past_{kind}_{i}' for i in range(self.n_layers) for kind in ('key', 'value')]
        self.reset()

    def _standard_noise(self, shape) -> np.ndarray:
        return self._rng.standard_normal(shape, dtype=F32)

    def reset(self):
        self.block_times: List[float] = []
        self.cache: Optional[List[np.ndarray]] = None
        self.pos = 0
        self.pending = np.zeros((0, self.audio_dim), F32)

    def _style(self, style) -> np.ndarray:
        style = self.models.null_style if style is None else np.asarray(style, F32)
        return np.repeat(style.reshape(1, 1, -1), self.cfg_split, axis=0)

    def set_style(self, style: Optional[np.ndarray] = None, ramp_blocks: int = 0) -> None:
        target, start = self._style(style), self.style_in
        n = max(0, int(ramp_blocks))
        self._ramp = [start + (target - start) * F32((i + 1) / (n + 1)) for i in range(n)] + [target]

    def _empty_cache(self):
        shape = (self.cfg_split, self.n_heads, 0, self.d_head)
        return [np.zeros(shape, F32) for _ in range(2 * self.n_layers)]

    def _denoise(self, audio, t, x, cache, r=None):
        """One denoiser pass over the window; returns ``(flow, new_cache)``."""
        x_in = np.repeat(x, self.cfg_split, axis=0)
        B, T = x_in.shape[0], x_in.shape[1]
        L = 2 * T
        past = cache if cache is not None else self._empty_cache()
        n_past = past[0].shape[2]
        cos, sin = rope_tables(self.pos, L, self.d_head)
        feeds = {
            'noise': x_in, 'audio': audio, 'use_null_audio': self.use_null,
            'timestep': np.full((B, T), t, F32), 'style': self.style_in, 'rope_cos': cos, 'rope_sin': sin,
            'bias_first': append_bias(L, n_past, self.block, True),
            'bias_rest': append_bias(L, n_past, self.block, False),
            **dict(zip(self.past_names, past)),
        }
        if self.use_r:
            feeds['r_timestep'] = np.full((B, T), F32(1.0) if r is None else F32(r), F32)
        flow, *new_cache = self.session.run(None, feeds)
        return flow, new_cache

    def _run_block(self, window: np.ndarray) -> np.ndarray:
        if self._ramp:
            self.style_in = self._ramp.pop(0)
        audio = window[None].astype(F32)
        L = window.shape[0]
        x = np.asarray(self.noise((1, L, self.d_exp)), F32)
        t_span = np.linspace(0, 1, self.steps + 1, dtype=F32)
        t, dt = t_span[0], t_span[1] - t_span[0]
        for i in range(1, len(t_span)):
            out, _ = self._denoise(audio, t, x, self.cache, r=t_span[i])
            if self.cfg_split == 2:
                cond, uncond = out[:1], out[1:]
                out = cond + (cond - uncond) * F32(self.cfg_scale)
            x = (x + dt * out).astype(F32)
            t = F32(t + dt)
            if i < len(t_span) - 1:
                dt = F32(t_span[i + 1] - t)

        if self.cache_mode == 'reset' and self.cache is not None and self.cache[0].shape[2] > self.max_cache:
            self.cache, self.pos = None, 0
        _, cache = self._denoise(audio, self.context_timestep, x, self.cache)
        n_keep = cache[0].shape[2] - self.n_future * 2
        cache = [c[:, :, :n_keep] for c in cache]
        self.pos += self.block * 2
        if self.cache_mode == 'sliding' and n_keep > self.max_cache:
            cache = [c[:, :, n_keep - self.max_cache:] for c in cache]
        self.cache = [np.ascontiguousarray(c) for c in cache]
        return x[0, : self.block]

    def _timed_block(self, window):
        start = time.perf_counter()
        out = self._run_block(window)
        self.block_times.append(time.perf_counter() - start)
        return out

    def _emit(self, frames: List[np.ndarray], n_valid: Optional[int] = None) -> np.ndarray:
        """Raw full ``(k, 59)`` latents (channels outside the model's layout are 0)."""
        if not frames:
            return np.zeros((0, 59), F32)
        x = np.concatenate(frames, axis=0)
        if n_valid is not None:
            x = x[:n_valid]
        return self.models.layout.expand(x * self.models.latent_std + self.models.latent_mean).astype(F32)

    def push(self, features: np.ndarray) -> np.ndarray:
        features = np.asarray(features, F32).reshape(-1, self.audio_dim)
        self.pending = np.concatenate([self.pending, features], axis=0)
        frames = []
        need = self.block + self.n_future
        while self.pending.shape[0] >= need:
            frames.append(self._timed_block(self.pending[:need]))
            self.pending = self.pending[self.block:]
        return self._emit(frames)

    def flush(self) -> np.ndarray:
        remaining = self.pending.shape[0]
        if remaining == 0:
            return self._emit([])
        n_blocks = -(-remaining // self.block)
        padded_len = n_blocks * self.block + self.n_future
        padded = np.concatenate([self.pending, np.repeat(self.pending[-1:], padded_len - remaining, axis=0)], axis=0)
        frames = [self._timed_block(padded[i * self.block: i * self.block + self.block + self.n_future])
                  for i in range(n_blocks)]
        self.pending = self.pending[:0]
        return self._emit(frames, n_valid=remaining)


class OnnxLiveSegment:
    """One utterance: audio stream + motion stream, chained (as :class:`vtuberai.live.LiveSegment`)."""

    def __init__(self, models: OnnxModels, style: Optional[np.ndarray] = None, seed: Optional[int] = 0, **kwargs):
        self.audio = models.audio_stream()
        self.motion = models.motion_stream(style, seed=seed, **kwargs)
        self.samples_in = 0
        self.frames_out = 0

    @property
    def block_times(self) -> List[float]:
        return self.motion.block_times

    def set_style(self, style: Optional[np.ndarray], ramp_blocks: int = STYLE_RAMP_BLOCKS) -> None:
        self.motion.set_style(style, ramp_blocks=ramp_blocks)

    def push(self, pcm: np.ndarray) -> np.ndarray:
        pcm = np.asarray(pcm, F32).reshape(-1)
        self.samples_in += pcm.shape[0]
        return self._frames(self.motion.push(self.audio.push(pcm)))

    def finish(self) -> np.ndarray:
        latent = np.concatenate([self.motion.push(self.audio.flush()), self.motion.flush()], axis=0)
        return self._frames(latent)

    def preview(self) -> np.ndarray:
        """Provisional frames from ``frames_out`` up to the newest audio, without changing this segment.

        The real frames need ``latency_s`` of audio beyond the frames they cover. When the audio arrives faster
        than real time (TTS) that only delays the first blocks of an utterance, so those can be shown early from
        a copy of the stream finished as if the speech stopped here (the missing future is silence, exactly as
        at the end of an utterance). The copy is thrown away: the real frames, sent later for the same indices,
        are unaffected and identical to a run without previews.
        """
        shared = {id(obj): obj for obj in (self.audio.session, self.motion.session, self.motion.models)}
        return copy.deepcopy(self, memo=shared).finish()

    def _frames(self, latent: np.ndarray) -> np.ndarray:
        frames = latent_to_frames(latent) if latent.shape[0] else np.zeros((0, FRAME_DIM), F32)
        self.frames_out += frames.shape[0]
        return frames

"""CPU-only live VTuberAI motion. Private stdio carries playback PCM and poses."""
import base64
import json
import math
from pathlib import Path
import sys

root = Path(__file__).resolve().parent
sys.path[:0] = [str(root / "motion-deps"), str(root)]
import numpy as np
import onnxruntime as ort
from scipy.signal import resample_poly
from motion.runtime import OnnxModels
from motion.face_motion import (
    BLENDSHAPE_NAMES, DEFAULT_NEUTRAL_ROTATION, DEFAULT_NEUTRAL_TRANSLATION,
)

ort.disable_telemetry_events()


def emit(**data):
    print(json.dumps(data, allow_nan=False, separators=(",", ":")), flush=True)


def run():
    models = OnnxModels(threads=2)
    providers = [s.get_providers() for s in (models.audio, models.denoiser)]
    if providers != [["CPUExecutionProvider"]] * 2 or models.fps != 25:
        raise RuntimeError("Unexpected animation runtime")
    models.warmup()
    emit(kind="ready", providers=providers, names=BLENDSHAPE_NAMES,
         neutral=[*DEFAULT_NEUTRAL_ROTATION.tolist(), *DEFAULT_NEUTRAL_TRANSLATION.tolist()])
    segment = active = None
    for line in sys.stdin.buffer:
        try:
            msg = json.loads(line)
            ident = msg["id"]
            if msg.get("stop"):
                if active == ident:
                    segment = active = None
                continue
            if active != ident:
                active = ident
                style = msg["style"]
                segment = models.segment(models.presets[style].style, seed=None,
                                         cache_mode="sliding")
            elif msg["style"] != style:
                # A new feeling mid-sentence blends in over the next blocks.
                style = msg["style"]
                segment.set_style(models.presets[style].style)
            # Chunks start at exact 40 ms boundaries. Only the last can be short.
            rate = msg["rate"]
            samples = np.frombuffer(base64.b64decode(msg["pcm"]), dtype="<f4")
            divisor = math.gcd(rate, 16000)
            pcm = (resample_poly(samples, 16000 // divisor, rate // divisor)
                   if samples.size else samples)
            if msg["end"] and len(pcm) % 640:
                pcm = np.pad(pcm, (0, 640 - len(pcm) % 640))
            start = segment.frames_out
            final = segment.push(pcm)
            if msg["end"]:
                final = np.concatenate([final, segment.finish()])
            preview = segment.preview() if msg["preview"] and not msg["end"] else []
            emit(kind="frames", id=ident, start=start, count=len(final),
                 frames=final.tolist() + [row.tolist() for row in preview])
            segment.block_times.clear()
            if msg["end"]:
                segment = active = None
        except Exception:
            segment = active = None
            emit(kind="error")


if __name__ == "__main__":
    run()

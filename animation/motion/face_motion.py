"""AIRI face motion: the 59-d latent the motion generator predicts, and the ``.npz`` the renderer reads.

LATENT (what :class:`~vtuberai.motion_generator.AiriMotionGenerator` generates, 25 FPS)::

    [ blendshapes (52) | rel_rotation (4, quat x y z w) | rel_translation (3, cm) ]

    rel_rotation    = neutral_rotation^-1 * head_rotation   (canonicalized to w >= 0)
    rel_translation = head_translation - neutral_translation

exactly as built by expressive_avatars' ``build_lmdb_ergodic_airi.py``.

FACE-MOTION NPZ (what ``renderer/render/renderClip.ts`` reads; the format AIRI's
``extractDataset.ts`` writes, see ``renderer/render/faceMotion.ts``)::

    blendshapes          [T,52] f4   ARKit scores, columns per blendshape_names
    blendshape_names     [52]   S32
    head_rotation        [T,4]  f4   quaternion (x, y, z, w), MediaPipe camera space
    head_translation     [T,3]  f4   centimetres
    detected             [T]    u1
    neutral_rotation     [4]    f4   rest pose the motion is measured against
    neutral_translation  [3]    f4
    fps                  ()     f4
    n_frames             ()     i4
    height, width        ()     i4

Generated motion only defines the head pose *relative* to a neutral, so
:func:`latent_to_face_motion` re-anchors it on a neutral -- by default
:data:`DEFAULT_NEUTRAL_ROTATION` / :data:`DEFAULT_NEUTRAL_TRANSLATION`, the
typical rest pose of the training data -- and stores that neutral in the file.
The renderer measures movement against the stored neutral, so the rendered
head moves by exactly the generated relative pose.
"""

from __future__ import annotations

from pathlib import Path
from typing import Optional

import numpy as np
from scipy.signal import savgol_filter
from scipy.spatial.transform import Rotation, Slerp

# ── latent layout (build_lmdb_ergodic_airi.py) ───────────────────────────────

N_BLENDSHAPES = 52
ROT_SLICE = slice(52, 56)
TRANS_SLICE = slice(56, 59)
POSE_SLICE = slice(52, 59)
LATENT_DIM = 59
FPS = 25

# MediaPipe Face Landmarker's 52 categories, in the order it emits them (and the
# column order of every airi_face_motion npz the model was trained on).
BLENDSHAPE_NAMES = (
    '_neutral', 'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft',
    'browOuterUpRight', 'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight', 'eyeBlinkLeft',
    'eyeBlinkRight', 'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight',
    'eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookUpLeft', 'eyeLookUpRight', 'eyeSquintLeft',
    'eyeSquintRight', 'eyeWideLeft', 'eyeWideRight', 'jawForward', 'jawLeft', 'jawOpen',
    'jawRight', 'mouthClose', 'mouthDimpleLeft', 'mouthDimpleRight', 'mouthFrownLeft',
    'mouthFrownRight', 'mouthFunnel', 'mouthLeft', 'mouthLowerDownLeft', 'mouthLowerDownRight',
    'mouthPressLeft', 'mouthPressRight', 'mouthPucker', 'mouthRight', 'mouthRollLower',
    'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper', 'mouthSmileLeft', 'mouthSmileRight',
    'mouthStretchLeft', 'mouthStretchRight', 'mouthUpperUpLeft', 'mouthUpperUpRight',
    'noseSneerLeft', 'noseSneerRight',
)
assert len(BLENDSHAPE_NAMES) == N_BLENDSHAPES

# ── what the model predicts: the full latent, or only what the Live2D avatar reads ──

# Every channel the Live2D path reads (renderer/src/live2d/face-to-live2d.ts plus the face
# shaper in renderer/src/blendshapes.ts). Everything else is never rendered: the Live2D mouth
# is only open + form, there is no jaw / lip roll / dimple / nose / cheek control, and
# eyeSquint (~0.5 at rest), mouthFrown and cheekSquint (never fire) are unusable.
LIVE2D_BLENDSHAPES = (
    # eyes: lids (blink, wide) and gaze
    'eyeBlinkLeft', 'eyeBlinkRight', 'eyeWideLeft', 'eyeWideRight',
    'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight',
    'eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookUpLeft', 'eyeLookUpRight',
    # brows: height, angle, form
    'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight',
    # mouth: ParamMouthOpenY, ParamMouthForm (and eye smile from mouthSmile)
    'jawOpen', 'mouthClose', 'mouthFunnel', 'mouthPucker',
    'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthUpperUpLeft', 'mouthUpperUpRight',
    'mouthSmileLeft', 'mouthSmileRight', 'mouthStretchLeft', 'mouthStretchRight',
    'mouthPressLeft', 'mouthPressRight',
)


class MotionLayout:
    """Which channels of the full 59-d latent a motion generator predicts.

    A layout keeps the full latent's structure: ``[blendshapes | rel quat (4) | rel translation]``.
    :meth:`select` takes the predicted channels out of a full latent, :meth:`expand` puts a
    prediction back into a full latent with every dropped channel at 0 (a blendshape at rest,
    no head movement along that axis), so files and renderers keep one format.
    """

    def __init__(self, name: str, blendshapes, translation_axes):
        self.name = name
        self.blendshapes = tuple(blendshapes)
        self.translation_axes = tuple(translation_axes)
        bs = [BLENDSHAPE_NAMES.index(n) for n in self.blendshapes]
        self.channels = np.array(bs + list(range(ROT_SLICE.start, ROT_SLICE.stop))
                                 + [TRANS_SLICE.start + a for a in self.translation_axes])
        self.n_blendshapes = len(bs)
        self.dim = len(self.channels)
        self.pose_slice = slice(self.n_blendshapes, self.dim)

    def index(self, blendshape: str) -> int:
        """Position of a blendshape within this layout."""
        return self.blendshapes.index(blendshape)

    def select(self, full: np.ndarray) -> np.ndarray:
        if full.shape[-1] == self.dim and self.dim != LATENT_DIM:
            return full                           # already in this layout
        return full[..., self.channels]

    def expand(self, latent: np.ndarray) -> np.ndarray:
        if self.dim == LATENT_DIM:
            return latent
        out = np.zeros(latent.shape[:-1] + (LATENT_DIM,), dtype=latent.dtype)
        out[..., self.channels] = latent
        return out


def live2d_mouth_open(blendshapes: np.ndarray) -> np.ndarray:
    """The mouth opening ``[0..1]`` as the Live2D retarget computes it (``mouthOpening`` in
    renderer/src/live2d/face-to-live2d.ts, including its square-root lift), from ``(T, 52)`` blendshapes,
    before the per-model ``ParamMouthOpenY`` band. Used to score lip sync the way the avatar shows it.

    Rounded lips (``mouthPucker``) keep a small opening, as in the retarget. The renderers read pucker
    as its rise above a slow resting floor (``puckerAboveRest`` in renderer/src/blendshapes.ts), which
    is stateful; this takes the scores as given."""
    b = np.clip(np.asarray(blendshapes, dtype=np.float32), 0, 1)
    get = lambda n: b[:, BLENDSHAPE_NAMES.index(n)]  # noqa: E731
    remap = lambda x, lo, hi: np.clip((x - lo) / (hi - lo), 0, 1)  # noqa: E731
    lower = (get('mouthLowerDownLeft') + get('mouthLowerDownRight')) / 2
    upper = (get('mouthUpperUpLeft') + get('mouthUpperUpRight')) / 2
    spoken = np.sqrt(np.clip(remap(get('jawOpen'), 0.02, 0.32) + remap(lower, 0.03, 0.3) * 0.8
                             + remap(upper, 0.15, 0.8) * 0.25 + get('mouthFunnel') * 0.3 - get('mouthClose') * 0.5, 0, 1))
    return np.maximum(spoken, 0.45 * remap(get('mouthPucker'), 0.2, 0.55) ** 2)


LAYOUTS = {
    'full': MotionLayout('full', BLENDSHAPE_NAMES, (0, 1, 2)),
    # Live2D moves the model in the image plane only, so depth (translation z) is dropped too.
    'live2d': MotionLayout('live2d', LIVE2D_BLENDSHAPES, (0, 1)),
}

# Typical rest pose of the training data: sign-aligned mean neutral rotation and
# median neutral translation over 400 val clips of
# all_ergodic_airi_seg100_hand_filtered (about -3.9 deg pitch, 30 cm from the lens).
DEFAULT_NEUTRAL_ROTATION = np.array([-0.034138, 0.000701, 0.004809, 0.999405], dtype=np.float32)
DEFAULT_NEUTRAL_TRANSLATION = np.array([0.178339, -1.312208, -29.769993], dtype=np.float32)


# ── reading a reference clip (for the style condition) ───────────────────────

def _longest_run(mask: np.ndarray) -> int:
    if not mask.any():
        return 0
    padded = np.concatenate([[0], mask.astype(np.int8), [0]])
    edges = np.flatnonzero(np.diff(padded))
    return int((edges[1::2] - edges[::2]).max())


def _interp_missing(arr: np.ndarray, valid: np.ndarray) -> np.ndarray:
    if valid.all():
        return arr
    t = np.arange(arr.shape[0])
    out = np.empty_like(arr)
    for j in range(arr.shape[1]):
        out[:, j] = np.interp(t, t[valid], arr[valid, j])
    return out


def _slerp_missing(quat: np.ndarray, valid: np.ndarray) -> np.ndarray:
    if valid.all():
        return quat
    t = np.arange(quat.shape[0])
    tv = t[valid]
    if len(tv) == 1:
        return np.repeat(quat[valid], len(t), axis=0)
    out = Slerp(tv, Rotation.from_quat(quat[valid]))(np.clip(t, tv[0], tv[-1])).as_quat().astype(quat.dtype)
    out[valid] = quat[valid]
    return out


def face_motion_to_latent(arrays, max_missing_ratio: float = 0.5) -> np.ndarray:
    """Raw face-motion arrays (an airi_face_motion npz) -> ``(T, 59)`` latent.

    Same construction as ``build_lmdb_ergodic_airi.load_airi_motion``: missing
    frames (``detected == 0`` or non-finite) are interpolated (linear for
    blendshapes/translation, slerp for rotation), then the head pose is made
    relative to the stored neutral.
    """
    blendshapes = np.asarray(arrays['blendshapes'], dtype=np.float32)
    head_rot = np.asarray(arrays['head_rotation'], dtype=np.float32)
    head_trans = np.asarray(arrays['head_translation'], dtype=np.float32)
    detected = np.asarray(arrays['detected']).astype(bool)
    neutral_rot = np.asarray(arrays['neutral_rotation'], dtype=np.float32).reshape(-1, 4)[0]
    neutral_trans = np.asarray(arrays['neutral_translation'], dtype=np.float32).reshape(-1, 3)[0]

    names = arrays.get('blendshape_names') if hasattr(arrays, 'get') else None
    if names is not None:
        names = tuple(n.decode() if isinstance(n, bytes) else str(n) for n in np.asarray(names))
        if names != BLENDSHAPE_NAMES:
            index = [names.index(n) for n in BLENDSHAPE_NAMES]
            blendshapes = blendshapes[:, index]

    T = min(len(blendshapes), len(head_rot), len(head_trans), len(detected))
    blendshapes, head_rot, head_trans, detected = blendshapes[:T], head_rot[:T], head_trans[:T], detected[:T]
    valid = (detected
             & np.isfinite(blendshapes).all(1) & np.isfinite(head_rot).all(1) & np.isfinite(head_trans).all(1)
             & (np.nan_to_num(np.linalg.norm(head_rot, axis=1)) > 1e-6))
    if T == 0 or not valid.any():
        raise ValueError('reference clip has no detected frames')
    if (~valid).mean() > max_missing_ratio:
        raise ValueError(f'reference clip is {(~valid).mean():.0%} undetected frames')

    blendshapes = _interp_missing(blendshapes, valid)
    head_trans = _interp_missing(head_trans, valid)
    head_rot = _slerp_missing(head_rot, valid)

    rel_rot = (Rotation.from_quat(neutral_rot).inv() * Rotation.from_quat(head_rot)).as_quat()
    rel_rot[rel_rot[:, 3] < 0] *= -1
    rel_trans = head_trans - neutral_trans[None]
    return np.concatenate([blendshapes, rel_rot, rel_trans], axis=1).astype(np.float32)


def load_reference_latent(path) -> np.ndarray:
    """A reference clip on disk -> ``(T, 59)`` latent for :meth:`AiriMotionGenerator.extract_style`.

    Accepts either an airi_face_motion ``.npz`` (extracted from a real video by
    AIRI's ``mocap:extract-dataset``), or any ``.npz`` / ``.npy`` holding the
    59-d ``latent`` directly (e.g. a file :func:`save_face_motion` wrote). The
    head pose gets the same light Savitzky-Golay smoothing the training
    dataset applies (``datasets_airi.py``).
    """
    path = Path(path)
    if path.suffix == '.npy':
        latent = np.load(path).astype(np.float32)
    else:
        with np.load(path) as data:
            latent = (np.asarray(data['latent'], dtype=np.float32) if 'latent' in data
                      else face_motion_to_latent({k: data[k] for k in data.files}))
    if latent.ndim != 2 or latent.shape[1] != LATENT_DIM:
        raise ValueError(f'{path}: expected a (T, {LATENT_DIM}) latent, got {latent.shape}')
    latent = latent.copy()
    if len(latent) >= 5:
        latent[:, POSE_SLICE] = savgol_filter(latent[:, POSE_SLICE], 5, 2, axis=0)
    return latent


# ── writing generated motion for the renderer ────────────────────────────────

def latent_to_face_motion(latent: np.ndarray, fps: float = FPS,
                          neutral_rotation: Optional[np.ndarray] = None,
                          neutral_translation: Optional[np.ndarray] = None,
                          width: int = 512, height: int = 512) -> dict:
    """``(T, 59)`` latent -> the face-motion arrays the renderer reads.

    The absolute head pose is re-anchored on ``neutral_*`` (default: the
    typical training rest pose) as the exact inverse of the training
    construction: ``head_rotation = neutral * rel``, ``head_translation =
    neutral + rel``. The ``latent`` itself is stored too, so the file can be fed
    back as a style reference.
    """
    latent = np.asarray(latent, dtype=np.float32)
    if latent.ndim != 2 or latent.shape[1] != LATENT_DIM:
        raise ValueError(f'expected a (T, {LATENT_DIM}) latent, got {latent.shape}')
    T = latent.shape[0]
    n_rot = np.asarray(DEFAULT_NEUTRAL_ROTATION if neutral_rotation is None else neutral_rotation,
                       dtype=np.float64).reshape(4)
    n_trans = np.asarray(DEFAULT_NEUTRAL_TRANSLATION if neutral_translation is None else neutral_translation,
                         dtype=np.float64).reshape(3)
    n_rot = n_rot / np.linalg.norm(n_rot)

    blendshapes = np.clip(latent[:, :N_BLENDSHAPES], 0.0, 1.0)
    rel_rot = latent[:, ROT_SLICE].astype(np.float64)
    norms = np.linalg.norm(rel_rot, axis=1, keepdims=True)
    rel_rot = np.where(norms > 1e-6, rel_rot / np.maximum(norms, 1e-12), np.array([0.0, 0.0, 0.0, 1.0]))
    head_rot = (Rotation.from_quat(n_rot) * Rotation.from_quat(rel_rot)).as_quat()
    head_trans = latent[:, TRANS_SLICE].astype(np.float64) + n_trans[None]

    return {
        'blendshapes': blendshapes.astype(np.float32),
        'blendshape_names': np.array(BLENDSHAPE_NAMES, dtype='S32'),
        'head_rotation': head_rot.astype(np.float32),
        'head_translation': head_trans.astype(np.float32),
        'detected': np.ones(T, dtype=np.uint8),
        'neutral_rotation': n_rot.astype(np.float32),
        'neutral_translation': n_trans.astype(np.float32),
        'fps': np.float32(fps),
        'n_frames': np.int32(T),
        'height': np.int32(height),
        'width': np.int32(width),
        'latent': latent,
    }


def save_face_motion(path, arrays: dict) -> Path:
    """Write face-motion arrays as an *uncompressed* ``.npz`` (the renderer's npz reader
    supports stored members only, and dtypes f4 / i4 / u1 / S)."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    np.savez(path, **arrays)
    return path

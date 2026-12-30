"""Torch-free helpers shared by the torch (:mod:`vtuberai.live`) and ONNX (:mod:`vtuberai.runtime`) live paths:
the render-frame layout and the listening face of an emotion preset."""

from __future__ import annotations

import numpy as np

from .face_motion import BLENDSHAPE_NAMES, N_BLENDSHAPES, latent_to_face_motion

FRAME_DIM = N_BLENDSHAPES + 4 + 3

# Listening face = the reference's resting expression with a closed mouth and no
# eye movement of its own (the client animates blinks and gaze).
_MOUTH_PREFIXES = ('jaw', 'mouthClose', 'mouthFunnel', 'mouthPucker', 'mouthLowerDown', 'mouthUpperUp',
                   'mouthStretch', 'mouthRoll', 'mouthShrug', 'mouthPress', 'mouthLeft', 'mouthRight')
_EYE_PREFIXES = ('eyeBlink', 'eyeLook')
MOUTH_CHANNELS = [i for i, n in enumerate(BLENDSHAPE_NAMES) if n.startswith(_MOUTH_PREFIXES)]
EYE_CHANNELS = [i for i, n in enumerate(BLENDSHAPE_NAMES) if n.startswith(_EYE_PREFIXES)]


def listening_face(reference_latent: np.ndarray) -> np.ndarray:
    """Reference clip -> ``(52,)`` blendshapes of its resting face while not talking.

    Per-channel median of the clip; mouth channels use their 10th percentile
    (the clip is speech, so the median mouth is half open), and eye blink /
    gaze channels are zeroed because the client animates them procedurally.
    """
    blendshapes = np.clip(np.asarray(reference_latent, dtype=np.float32)[:, :N_BLENDSHAPES], 0.0, 1.0)
    face = np.median(blendshapes, axis=0)
    face[MOUTH_CHANNELS] = np.percentile(blendshapes[:, MOUTH_CHANNELS], 10, axis=0)
    face[EYE_CHANNELS] = 0.0
    return face.astype(np.float32)



def latent_to_frames(latent: np.ndarray) -> np.ndarray:
    """Raw ``(k, 59)`` latent -> ``(k, 59)`` render frames (see module docstring)."""
    if latent.shape[0] == 0:
        return np.zeros((0, FRAME_DIM), dtype=np.float32)
    motion = latent_to_face_motion(latent)
    return np.concatenate([motion['blendshapes'], motion['head_rotation'], motion['head_translation']],
                          axis=1).astype(np.float32)

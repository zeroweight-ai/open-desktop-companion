"""Speech -> face motion, torch-free (onnxruntime + numpy + scipy).

Copied from VTuberAI (`src/vtuberai/{runtime,frames,face_motion,audio}.py`); only the imports and the
default bundle path changed. The ONNX bundle in `checkpoints/motion_generator` is VTuberAI's
`checkpoints/onnx/motion_generator` (the distilled model, 2 Euler steps, CFG baked in), exported by
VTuberAI's `scripts/export_onnx.py`. Re-copy both when VTuberAI ships a new model.
"""

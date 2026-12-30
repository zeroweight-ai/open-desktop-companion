"""Shrink the speech motion models by storing their matrix weights as int8.

    uv run --with onnx --with onnxruntime==1.32.0 --with sympy scripts/quantize.py FLOAT_DIR

Uses the same settings as VTubify's web app and writes to animation/checkpoints/motion_generator. FLOAT_DIR is the
original float32 bundle. Never quantize the int8 files again.
"""
import sys
from pathlib import Path

from onnxruntime.quantization import QuantType, quantize_dynamic

source = Path(sys.argv[1]).resolve()
out = Path(__file__).resolve().parent.parent / "animation/checkpoints/motion_generator"
if source == out:
    sys.exit("Give the folder with the original float32 models")
for name in ("audio_encoder.onnx", "motion_generator.onnx"):
    quantize_dynamic(source / name, out / name, weight_type=QuantType.QInt8, per_channel=True,
                     op_types_to_quantize=["MatMul", "Gemm"])

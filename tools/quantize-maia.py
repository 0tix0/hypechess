# Rebuild site/models/maia3-5m.int8.onnx from the fp32 export (pip install onnx onnxruntime)
import onnx, sys
from onnxruntime.quantization import quantize_dynamic, QuantType
src = sys.argv[1] if len(sys.argv) > 1 else 'maia3_5m.onnx'
m = onnx.load(src); del m.graph.value_info[:]; onnx.save(m, 'clean.onnx')  # stale shape info breaks the quantizer
quantize_dynamic('clean.onnx', 'maia3-5m.int8.onnx', weight_type=QuantType.QInt8, op_types_to_quantize=['MatMul', 'Gemm'])

# Human-move model

`maia3-5m.int8.onnx` is Maia-3 5M (Chessformer, ICLR 2026) by the University of Toronto CSSLab,
licensed AGPL-3.0 (same as hypechess). Source checkpoint: https://huggingface.co/UofTCSSLab/Maia3-5M
ONNX export used: https://huggingface.co/cemoss17/maia3-onnx (maia3_5m.onnx).

Converted for hypechess with onnxruntime's dynamic int8 quantization of the MatMul/Gemm weights
(22.5 MB → 7.8 MB). Rebuild it with tools/quantize-maia.py.

Inputs: tokens float32 [B,64,96] (8 boards × 12 piece channels, oldest first, each board mirrored to
its side to move), self_elo int64 [B], oppo_elo int64 [B]. Outputs: logits_move [B,4352]
(from×64+to, then 256 promotions), logits_value [B,3] = [loss, draw, win] for the side to move.

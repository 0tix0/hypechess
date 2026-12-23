# weights → one browser file. The graph gives the move scores plus the pieces the page needs to finish the job itself:
# style factors (a, b), think-time parts (tf, tt, tp) and the premove part (ph), so nothing has to run twice.
import sys, torch, torch.nn as nn, numpy as np, json; from net import *
src, dst = sys.argv[1:3]; c = torch.load(src, map_location='cpu', weights_only=False); m = load_maia(); m.load_state_dict({**c['m'], **c['ema']}); h = c['hd']; K = h['z.weight'].shape[1]; R = h['a.weight'].shape[0] // K
class E(nn.Module):
    def __init__(s):
        super().__init__(); s.m = m; lin = lambda w, b=None: (lambda l: (l.weight.data.copy_(w), b is not None and l.bias.data.copy_(b), l)[-1])(nn.Linear(w.shape[1], w.shape[0], bias=b is not None))
        s.a, s.b = lin(h['a.weight']), lin(h['b.weight']); w = h['t1.weight']; s.tf, s.tt = lin(w[:, D:2 * D]), lin(w[:, 2 * D:3 * D]); s.tp = lin(torch.cat([w[:, :D], w[:, 3 * D:3 * D + NC]], 1), h['t1.bias']); s.ph = lin(h['pre.0.weight'][:, :D + NC], h['pre.0.bias'])
    def forward(s, tokens, self_elo, oppo_elo, ctx):
        x = s.m.trunk(tokens, self_elo, oppo_elo, ctx); lg, v, p = s.m.heads(x); q = torch.cat([p, ctx], 1); return lg, v, s.a(x), s.b(x), s.tf(x), s.tt(x), s.tp(q), s.ph(q)
e = E().eval(); names = ['logits_move', 'logits_value', 'a', 'b', 'tf', 'tt', 'tp', 'ph']; B = 2
ex = ((torch.rand(B, 64, 96) < .08).float(), torch.full((B,), 1500.), torch.full((B,), 1600.), torch.randn(B, NC))
torch.onnx.export(e, ex, '/tmp/h.onnx', input_names=['tokens', 'self_elo', 'oppo_elo', 'ctx'], output_names=names, dynamic_axes={k: {0: 'B'} for k in ['tokens', 'self_elo', 'oppo_elo', 'ctx'] + names}, opset_version=17, dynamo=False)
from onnxruntime.quantization import quantize_dynamic, QuantType; import onnx, onnxruntime as ort, os
from onnxruntime.quantization.shape_inference import quant_pre_process
quant_pre_process('/tmp/h.onnx', '/tmp/h2.onnx', skip_symbolic_shape=True); quantize_dynamic('/tmp/h2.onnx', dst, weight_type=QuantType.QInt8, per_channel=True, reduce_range=False, op_types_to_quantize=['MatMul', 'Gemm'])
with torch.no_grad(): r = e(*ex)
o = ort.InferenceSession(dst).run(None, {k: v.numpy() for k, v in zip(['tokens', 'self_elo', 'oppo_elo', 'ctx'], ex)}); print(os.path.getsize(dst) / 1e6, 'MB; difference in move scores', float(np.abs(o[0] - r[0].numpy()).mean()), 'spread', float(r[0].std()))
rd = lambda t: [round(float(x), 4) for x in t.flatten()]; from data import EDGE; z = h['z.weight'][1:]
json.dump({'K': K, 'R': R, 'edge': rd(torch.tensor(EDGE)), 'tlo': rd(h['t1.weight'][:, 3 * D + NC]), 't2': rd(h['t2.weight']), 't2b': rd(h['t2.bias']), 'plo': rd(h['pre.0.weight'][:, D + NC:]), 'p2': rd(h['pre.2.weight']), 'p2b': rd(h['pre.2.bias']), 'zsd': [round(max(.02, float(x)), 4) for x in z.std(0)], 'zmean': rd(z.mean(0))}, open(dst.replace('.onnx', '.json'), 'w'), separators=(',', ':'))

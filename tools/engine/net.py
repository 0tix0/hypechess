# Hype human engine: Maia-3 5M (Chessformer, AGPL-3.0, CSSLab) made aware of the clock, the site and the player.
# Same trunk; a context vector (clocks, time control, recent tempo, site) is added to every square at the input and,
# scaled per layer, before every block. Everything new starts at zero, so an untrained copy is exactly Maia-3.
import math, torch, torch.nn as nn, torch.nn.functional as F
D, H, L, G, NC = 256, 8, 8, 64, 40   # width, heads, layers, bias generators, context inputs
class Block(nn.Module):
    def __init__(s):
        super().__init__()
        s.qkv = nn.Linear(D, 3 * D, bias=False); s.out = nn.Linear(D, D, bias=False)
        s.sm2 = nn.Linear(D, 64); s.ln1 = nn.LayerNorm(64); s.sm3 = nn.Linear(64, H * G); s.ln2 = nn.LayerNorm(H * G)
        s.l1 = nn.Linear(D, 2 * D); s.l2 = nn.Linear(2 * D, D); s.n1 = nn.Parameter(torch.ones(D)); s.n2 = nn.Parameter(torch.ones(D))
    def rms(s, x, w): return x * torch.rsqrt(x.pow(2).mean(-1, keepdim=True) + 1.1920929e-07) * w
    def forward(s, x, gab):
        B = x.size(0)
        y = s.ln2(F.gelu(s.sm3(s.ln1(F.gelu(s.sm2(x.mean(1))))))).view(B, H, G)
        bias = (y @ gab.t()).view(B, H, 64, 64)
        q, k, v = s.qkv(x).view(B, 64, 3, H, D // H).permute(2, 0, 3, 1, 4)
        a = (q @ k.transpose(-1, -2)) * (1 / math.sqrt(D // H)) + bias
        x = s.rms(x + s.out((a.softmax(-1) @ v).transpose(1, 2).reshape(B, 64, D)), s.n1)
        return s.rms(x + s.l2(F.gelu(s.l1(x))), s.n2)
class Hype(nn.Module):
    def __init__(s, K=32, ctx=True):
        super().__init__(); s.K, s.ctx = K, ctx
        s.elo_lo = nn.Parameter(torch.zeros(128)); s.elo_hi = nn.Parameter(torch.zeros(128))
        s.inp = nn.Linear(352, D); s.gab = nn.Parameter(torch.zeros(4096, G)); s.blocks = nn.ModuleList([Block() for _ in range(L)])
        s.norm = nn.LayerNorm(D); s.last = nn.LayerNorm(D); s.vh = nn.Linear(D, D); s.v = nn.Linear(D, 3)
        s.pf = nn.Linear(D, D, bias=False); s.pt = nn.Linear(D, D, bias=False); s.promo = nn.Linear(D, 4, bias=False)
        if ctx:
            s.c1 = nn.Linear(NC, 128); s.c2 = nn.Linear(128, D); s.cl = nn.Parameter(torch.zeros(L, D)); nn.init.zeros_(s.c2.weight); nn.init.zeros_(s.c2.bias); nn.init.ones_(s.cl)
    def elo(s, e): w = (e.clamp(0, 5000) / 5000).unsqueeze(1); return w * s.elo_lo + (1 - w) * s.elo_hi
    def trunk(s, tok, se, oe, c=None):
        B = tok.size(0); x = s.inp(torch.cat([tok, s.elo(se).unsqueeze(1).expand(B, 64, 128), s.elo(oe).unsqueeze(1).expand(B, 64, 128)], -1))
        g = s.c2(F.gelu(s.c1(c))).unsqueeze(1) if s.ctx and c is not None else None
        for i, b in enumerate(s.blocks):
            if g is not None: x = x + g * s.cl[i]
            x = b(x, s.gab)
        return s.norm(x)
    def heads(s, x):
        a, b = s.pf(x), s.pt(x); m = (a @ b.transpose(1, 2)) / math.sqrt(D); B = x.size(0)
        pb = s.promo(b[:, 56:64]) * math.sqrt(D)                          # to-file × piece
        pr = (m[:, 48:56, 56:64].unsqueeze(-1) + pb.unsqueeze(1)).reshape(B, 256)
        p = s.last(x.mean(1)); return torch.cat([m.reshape(B, 4096), pr], 1), s.v(F.relu(s.vh(p))), p
    def forward(s, tok, se, oe, c=None): return s.heads(s.trunk(tok, se, oe, c))
def load_maia(path='/home/claude/eng/w/maia3-5m.pt', **k):
    sd = torch.load(path, map_location='cpu', weights_only=False); sd = sd.get('model_state_dict', sd); m = Hype(**k); o = {}
    o['elo_lo'], o['elo_hi'] = sd['elo_embedding_low.weight'][0], sd['elo_embedding_high.weight'][0]
    o['inp.weight'], o['inp.bias'], o['gab'] = sd['token_projection.weight'], sd['token_projection.bias'], sd['smolgen_shared_weight']
    for i in range(L):
        p, q = f'transformer.layers.{i}.', f'blocks.{i}.'
        for a, b in [('self_attn.mha.in_proj_weight', 'qkv.weight'), ('self_attn.mha.out_proj.weight', 'out.weight'), ('self_attn.sm2.weight', 'sm2.weight'), ('self_attn.sm2.bias', 'sm2.bias'), ('self_attn.ln1.weight', 'ln1.weight'), ('self_attn.ln1.bias', 'ln1.bias'), ('self_attn.sm3.weight', 'sm3.weight'), ('self_attn.sm3.bias', 'sm3.bias'), ('self_attn.ln2.weight', 'ln2.weight'), ('self_attn.ln2.bias', 'ln2.bias'), ('linear1.weight', 'l1.weight'), ('linear1.bias', 'l1.bias'), ('linear2.weight', 'l2.weight'), ('linear2.bias', 'l2.bias'), ('norm1.weight', 'n1'), ('norm2.weight', 'n2')]: o[q + b] = sd[p + a]
        if i: assert torch.equal(sd[p + 'self_attn.smolgen_weight'], sd['smolgen_shared_weight'])
    for a, b in [('transformer.norm', 'norm'), ('last_ln', 'last'), ('fc_value_hid', 'vh'), ('fc_value', 'v')]:
        for w in ('weight', 'bias'): o[f'{b}.{w}'] = sd[f'{a}.{w}']
    o['pf.weight'], o['pt.weight'], o['promo.weight'] = sd['proj_sq_from.weight'], sd['proj_sq_to.weight'], sd['promo_bias_proj.weight']
    miss, extra = m.load_state_dict(o, strict=False); assert not extra, extra; return m

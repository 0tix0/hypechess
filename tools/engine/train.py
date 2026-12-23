import sys, time, math, json, torch, numpy as np, torch.nn as nn, torch.nn.functional as F; from net import *; from data import *
torch.set_num_threads(2); torch.manual_seed(1); rng = np.random.default_rng(1); STEPS, B, HOURS = 10**9, 128, float(sys.argv[1]); LR = 1.6e-4
G = Games('data/cc1.npz', 'data/li17.npz'); print(len(G.len), 'games', len(G.names), 'players', flush=True)
tid = np.array([G.names.get(t, -1) for t in TEST]); istest = np.isin(G.w, tid) | np.isin(G.b, tid); h = (G.off[:-1] * 2654435761 % 1000); val = h < 4; ok = ~istest & (G.len >= 12) & (G.base >= 10)
f = fmt(G.base); tr = np.where(ok & ~val)[0]; vl = np.where(ok & val)[0]
cnt = np.bincount(np.concatenate([G.w[tr], G.b[tr]]), minlength=len(G.names)); star = np.where(cnt >= 250)[0]; sid = np.zeros(len(G.names), np.int64); sid[star] = np.arange(1, len(star) + 1); print('style players', len(star), flush=True)
SHARE = [[.36, .27, .17, .10], [.03, .05, .02, 0]]                 # chess.com, Lichess × format
pools = [[tr[(G.site[tr] == s) & (f[tr] == k)] for k in range(4)] for s in (0, 1)]; print([[len(x) for x in y] for y in pools], flush=True)
pr = np.array(SHARE).ravel(); pr = np.where([len(x) > 0 for y in pools for x in y], pr, 0); pr /= pr.sum(); flat = [x for y in pools for x in y]
def draw(n, rng, flat=flat, pr=pr):
    k = rng.choice(8, n, p=pr); g = np.array([flat[a][rng.integers(len(flat[a]))] for a in k]); ln = G.len[g]; ply = 2 + (rng.random(n) * (ln - 2)).astype(np.int64); e = (ply < 8) & (rng.random(n) < .6); ply = np.where(e, 2 + (rng.random(n) * (ln - 2)).astype(np.int64), ply)
    w, b = sid[G.w[g]] > 0, sid[G.b[g]] > 0; flip = np.where(ply & 1, b, w); alt = np.where(ply & 1, w, b); mv = ~flip & alt & (rng.random(n) < .7); ply = np.where(mv & (ply + 1 < ln), ply + 1, ply); return g, ply, rng.random(n) < .2
q = prefetch(lambda: G.batch(*draw(B, rng)))
vr = np.random.default_rng(5); VG = []
for k in range(4): p = vl[(f[vl] == k) & (G.site[vl] == 0)]; g = p[vr.integers(len(p), size=1536)]; ply = 2 + (vr.random(1536) * (G.len[g] - 2)).astype(np.int64); VG.append((g, ply))
class Heads(nn.Module):
    def __init__(s, n, K=24, R=8):
        super().__init__(); s.K, s.R = K, R; s.z = nn.Embedding(n + 1, K); nn.init.zeros_(s.z.weight); s.a = nn.Linear(D, K * R, bias=False); s.b = nn.Linear(D, K * R, bias=False)
        s.pre = nn.Sequential(nn.Linear(D + NC + 2, 96), nn.GELU(), nn.Linear(96, 1)); s.t1 = nn.Linear(3 * D + NC + 1, 128); s.t2 = nn.Linear(128, 32)
    def style(s, x, z): B = x.size(0); a = (s.a(x).view(B, 64, s.K, s.R) * z.view(B, 1, s.K, 1)).flatten(2); m = (a @ s.b(x).transpose(1, 2)) / 16; return torch.cat([m.reshape(B, 4096), m[:, 48:56, 56:64].unsqueeze(-1).expand(B, 8, 8, 4).reshape(B, 256)], 1)
def T(d): return {k: torch.from_numpy(np.asarray(v)) for k, v in d.items()}
def frto(y): p = y >= 4096; r = (y - 4096) // 4; return torch.where(p, 48 + r // 8, y // 64), torch.where(p, 56 + r % 8, y % 64)
m = load_maia(); hd = Heads(len(star)); start = torch.load(sys.argv[3], map_location='cpu', weights_only=False) if len(sys.argv) > 3 else None
if start: m.load_state_dict({**start['m'], **start['ema']}); hd.load_state_dict(start['hd']); LR *= .25
def fwd(d, m=m, ctx=True, style=True):
    c = d['ctx']; x = m.trunk(d['tok'].float(), d['self'].float(), d['opp'].float(), c if ctx else None); lg, v, p = m.heads(x); si = torch.from_numpy(sid)[d['who'].long()]; z = hd.z(si)
    if style: lg = lg + hd.style(x, z)
    return x, lg.float().masked_fill(d['mask'] == 0, -1e4), v.float(), p, z, si
@torch.no_grad()
def evaluate(ctx=True, style=False):
    m.eval(); out = []
    for g, ply in VG:
        a = n = c = 0
        for i in range(0, len(g), 256):
            d = T(G.batch(g[i:i + 256], ply[i:i + 256], np.zeros(len(g[i:i + 256]))))
            with torch.autocast('cpu', torch.bfloat16): _, lg, *_ = fwd(d, ctx=ctx, style=style)
            a += (lg.argmax(1) == d['y']).sum().item(); n += F.cross_entropy(lg, d['y'], reduction='sum').item(); c += len(lg)
        out.append((round(100 * a / c, 2), round(n / c, 4)))
    m.train(); return out
print('start:', evaluate(), flush=True)
new = [p for n, p in m.named_parameters() if n[:2] in ('c1', 'c2', 'cl')]; ids = {id(p) for p in new}; old = [p for p in m.parameters() if id(p) not in ids]
opt = torch.optim.AdamW([{'params': old, 'k': 1.}, {'params': new, 'k': 6.}, {'params': [p for n, p in hd.named_parameters() if n[0] != 'z'], 'k': 5.}, {'params': [hd.z.weight], 'k': 60., 'weight_decay': 0.}], lr=LR, betas=(.9, .98), weight_decay=.01, fused=True)
edge = torch.from_numpy(EDGE); fast = torch.compile(m.trunk, dynamic=False) if len(sys.argv) > 2 else None
if fast: m.trunk = fast
t0 = time.time(); av = np.zeros(6); an = 0; step = 0; ema = {k: v.detach().clone() for k, v in list(m.state_dict().items())}; last = t0
while True:
    fr = (time.time() - t0) / 3600 / HOURS
    if fr >= 1: break
    lr = LR * min(1, (step + 1) / 150) * (.03 + .97 * .5 * (1 + math.cos(math.pi * fr)))
    for gr in opt.param_groups: gr['lr'] = lr * gr['k']
    d = T(q.get()); y = d['y']; sp, osp = d['spent'], d['ospent']; pre = d['mode'] > 0; inst = (sp >= 0) & (sp <= .105)
    with torch.autocast('cpu', torch.bfloat16):
        x, lg, v, p, z, si = fwd(d); a, b = frto(y); r = torch.arange(len(y)); lo = torch.log(osp.clamp(min=0) + .05)
        pl = hd.pre(torch.cat([p, d['ctx'], (lo / 2).unsqueeze(1), (osp < 0).float().unsqueeze(1)], 1)); tl = hd.t2(F.gelu(hd.t1(torch.cat([p, x[r, a], x[r, b], d['ctx'], (lo / 2).unsqueeze(1)], 1))))
    use = ~pre | inst; ce = F.cross_entropy(lg, y, reduction='none'); lp = (ce * use).sum() / use.sum().clamp(min=1)
    known = pre & (sp >= 0); lb = (F.binary_cross_entropy_with_logits(pl.float().squeeze(1), inst.float(), reduction='none') * known).sum() / known.sum().clamp(min=1)
    tk = ~pre & (sp >= 0); lt = (F.cross_entropy(tl.float(), torch.bucketize(sp, edge), reduction='none') * tk).sum() / tk.sum().clamp(min=1); lv = F.cross_entropy(v, d['res'])
    n0 = ((si > 0).float() * z.float().pow(2).sum(1)).mean() * .004
    (lp + .3 * lb + .15 * lt + .1 * lv + n0).backward(); gn = nn.utils.clip_grad_norm_([*m.parameters(), *hd.parameters()], 1.); opt.step(); opt.zero_grad(set_to_none=True); step += 1
    with torch.no_grad():
        e = min(.999, (1 + step) / (20 + step))
        if step % 5 == 0: torch._foreach_lerp_([ema[k] for k, _ in m.named_parameters()], [p for _, p in m.named_parameters()], 1 - e ** 5)
    av += [lp.item(), lb.item(), lt.item(), lv.item(), z.abs().mean().item(), gn.item()]; an += 1
    if step % 400 == 0: print(f'{(time.time() - t0) / 60:5.0f}m step {step} {step * B / (time.time() - t0):.0f}/s lr {lr:.1e}', 'move %.3f premove %.3f time %.3f value %.3f z %.2f gn %.2f' % tuple(av / an), flush=True); av[:] = 0; an = 0
    if time.time() - last > 1e9: last = time.time(); print('   validation:', evaluate(), flush=True); torch.save({'m': m.state_dict(), 'ema': ema, 'hd': hd.state_dict(), 'star': star, 'step': step}, 'w/hype.pt')
m.load_state_dict({**m.state_dict(), **ema}); print('final (averaged):', evaluate(), 'with style', evaluate(style=True), flush=True); torch.save({'m': m.state_dict(), 'ema': ema, 'hd': hd.state_dict(), 'names': [list(G.names)[i] for i in star], 'step': step}, 'w/hype.pt'); print('saved', flush=True)

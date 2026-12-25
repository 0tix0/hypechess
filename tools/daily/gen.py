# Hypechess — "Find the traitor": games in which one of your pieces works for the other side (AGPL-3.0-or-later)
# Everybody plays good moves, only the traitor plays bad ones. usage: gen.py OUT.jsonl SEED SECONDS
import chess, chess.engine, json, random, sys, math, time, glob, os
OUT, SEED, SECS = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]); R = random.Random(SEED); T0 = time.time()
eng = chess.engine.SimpleEngine.popen_uci('/home/claude/sf/sf17'); eng.configure({'Threads': 1, 'Hash': 64})
VAL = {1: 1, 2: 3, 3: 3, 4: 5, 5: 9, 6: 0}; NAME = {1: 'P', 2: 'N', 3: 'B', 4: 'R', 5: 'Q', 6: 'K'}
def cp(s): return max(-1500, min(1500, s.score(mate_score=1500)))
def win(c): return 100 / (1 + math.exp(-0.00368208 * c))
GAMES = []
for f in glob.glob('/home/claude/masters/*.json'):
    for g in json.load(open(f)):
        if len(g.get('san', [])) > 40 and min(g.get('r') or 0, g.get('or') or 0) > 2300: GAMES.append(g['san'][:24])
R.shuffle(GAMES); print(len(GAMES), 'games', flush=True)
def best(b, nodes, mpv=1, roots=None):
    r = eng.analyse(b, chess.engine.Limit(nodes=nodes), multipv=mpv, root_moves=roots); return [(i['pv'][0], cp(i['score'].pov(b.turn)), i['pv'], i['score'].pov(b.turn).is_mate()) for i in r if 'pv' in i]
def guards(b, sq, target): return target in b.attacks(sq)
# what the bad move did, in a form the page can put into words
def why(b0, mv, b1, reply, pv):
    tr = mv.to_square; me = b0.turn
    if len(pv) and b1.is_game_over(): return None
    x = b1.copy(); mates = False
    for m in pv[:7]:
        if m not in x.legal_moves: break
        x.push(m)
        if x.is_checkmate(): mates = x.turn == me; break
    if mates: return {'k': 'mate'}
    if b1.is_capture(reply) and not b1.is_en_passant(reply):
        S = reply.to_square; X = b1.piece_at(S)
        if X and X.color == me and VAL[X.piece_type] >= 1:
            o = {'p': NAME[X.piece_type], 's': chess.square_name(S)}
            if S == tr: return {'k': 'walk', **o}
            if guards(b0, mv.from_square, S) and not guards(b1, tr, S): return {'k': 'guard', **o}
            ray = chess.SquareSet.between(reply.from_square, S)
            if mv.from_square in ray: return {'k': 'open', **o}
            return {'k': 'lets', **o}
    # later: what goes first
    x = b1.copy(); bal = 0
    for i, m in enumerate(pv[:7]):
        if m not in x.legal_moves: break
        c = x.piece_at(m.to_square)
        if c and x.is_capture(m):
            bal += VAL[c.piece_type] * (1 if x.turn != me else -1)
            if x.turn != me and bal >= 2 and c.color == me: return {'k': 'soon', 'p': NAME[c.piece_type], 's': chess.square_name(m.to_square)}
        x.push(m)
    return {'k': 'drop'}
def plaus(b, m):  # how natural it looks
    s = 1.0; pc = b.piece_at(m.from_square); y0, y1 = chess.square_rank(m.from_square), chess.square_rank(m.to_square); f = 1 if b.turn else -1
    if b.gives_check(m): s += 1.6
    if b.is_capture(m): s += 1.8
    if (y1 - y0) * f > 0: s += .5
    if (y1 - y0) * f < 0: s -= .25
    s += .5 * (3.5 - abs(chess.square_file(m.to_square) - 3.5)) / 3.5; n = b.copy(); n.push(m)
    for q in n.attacks(m.to_square):
        t = n.piece_at(q)
        if t and t.color != b.turn and VAL[t.piece_type] > VAL[pc.piece_type]: s += .9; break
    return max(.15, s)
def make():
    san = R.choice(GAMES); k = R.randint(13, 22); b = chess.Board()
    for s in san[:k]: b.push_san(s)
    if b.is_check() or len(b.piece_map()) < 24: return None
    e = best(b, 120000)[0]
    if abs(e[1]) > 55: return None
    me = b.turn if R.random() < .5 else not b.turn; M = R.choice([6, 6, 7]); start = b.fen(); moves = []; track = {} # square -> id of my pieces (id = square at the start)
    for q, p in b.piece_map().items():
        if p.color == me: track[q] = q
    kinds = {2: 3.0, 3: 3.0, 4: 1.6, 5: 1.8, 1: .8}; L = [q for q in track if b.piece_at(q).piece_type != 6]; tid = R.choices(L, [kinds[b.piece_at(q).piece_type] for q in L])[0]; kind = b.piece_at(tid).piece_type
    mine = 0; bad = []; good = 0; movers = {}; info = []; last_bad = -9
    while mine < M and not b.is_game_over():
        if b.turn != me:
            m, c, pv, mt = best(b, 160000)[0]
            tq = next((q for q, i in track.items() if i == tid), None)
            if m.to_square == tq: return None # the traitor has to live
            if b.is_capture(m):
                q = m.to_square if not b.is_en_passant(m) else m.to_square + (-8 if b.turn else 8); track.pop(q, None)
            moves.append(m); b.push(m); continue
        T = best(b, 330000, 7); top = T[0][1]; tq = next(q for q, i in track.items() if i == tid); act = None
        if mine >= 1 and len(bad) < 3 and mine - last_bad >= 1 and (len(bad) < 2 or R.random() < .55) and (mine >= 2 or R.random() < .5):
            C = []
            for m in [x for x in b.legal_moves if x.from_square == tq]:
                if m.promotion and m.promotion != 5: continue
                n = b.copy(); n.push(m)
                if n.is_game_over(): continue
                r = best(n, 45000)[0]; v = -r[1]; loss = top - v; wl = win(top) - win(v)
                if r[0].to_square == m.to_square: continue # walks into a capture: too plain, and it would be gone
                if (wl >= 11 or (loss >= 190 and top < -120)) and loss >= 130 and not (top > -500 and loss > 1400 and mine < 3): C.append((m, v, loss, wl, r))
            if C:
                C = sorted(C, key=lambda x: -plaus(b, x[0]) * (1.25 if b.is_capture(x[0]) else 1))[:4]; m, v, loss, wl, r = R.choices(C, [plaus(b, x[0]) for x in C])[0]
                n = b.copy(); n.push(m); r = best(n, 260000)[0]; w = why(b, m, n, r[0], r[2])
                if w and r[0].to_square != m.to_square: act = (m, {'n': len(moves), 'loss': int(top + r[1]), 'a': round(win(top)), 'b': round(win(-r[1])), 'best': b.san(T[0][0]), 'why': w})
        if act: m = act[0]; bad.append(act[1]); last_bad = mine; info.append(act[1]); 
        else:
            G = [x for x in T if top - x[1] <= 28 and win(top) - win(x[1]) <= 2.6]; N = [x for x in G if x[0].from_square != tq]
            if N: # not always the same piece
                ws = [1 / (1 + 1.5 * movers.get(track.get(x[0].from_square), 0)) for x in N]; m = R.choices(N, ws)[0][0]
            else:
                m = G[0][0]; good += 1
                if good > 1: return None
        i = track.pop(m.from_square); track[m.to_square] = i
        if b.is_castling(m):
            r0 = m.to_square + (1 if m.to_square > m.from_square else -2); r1 = m.to_square + (-1 if m.to_square > m.from_square else 1)
            if r0 in track: track[r1] = track.pop(r0)
        movers[i] = movers.get(i, 0) + 1; moves.append(m); b.push(m); mine += 1
        if len(bad) == 0 and mine >= 4: return None
    if len(bad) < 2 or tid not in track.values(): return None
    if b.turn != me and not b.is_game_over(): # the answer to the last move is part of the story
        m = best(b, 160000)[0][0]; tq = next(q for q, i in track.items() if i == tid)
        if m.to_square == tq: return None
        if b.is_capture(m): track.pop(m.to_square, None)
        moves.append(m); b.push(m)
    if tid not in track.values(): return None
    others = [i for i in movers if i != tid]
    if len(others) < 3: return None
    # look again, closer: everybody else really played well, the traitor really did not
    x = chess.Board(start); chk = []
    for j, m in enumerate(moves):
        if x.turn == me:
            tb = next((q for q in bad if q['n'] == j), None); t = best(x, 900000)[0]; n = x.copy(); n.push(m)
            v = (1500 if n.is_checkmate() else -best(n, 900000)[0][1]) if not n.is_stalemate() else 0; loss = t[1] - v; wl = win(t[1]) - win(v)
            if tb is None and (loss > 60 and wl > 4.5): return None
            if tb is not None and (loss < 100 or (wl < 9 and loss < 150)): return None
            chk.append(int(loss))
            if tb is not None: tb['loss'] = int(loss); tb['a'] = round(win(t[1])); tb['b'] = round(win(v)); tb['best'] = x.san(t[0])
        x.push(m)
    fin = x.is_checkmate(); vis = sum(1 for q in bad if q['why']['k'] in ('guard', 'open', 'lets', 'mate')); hard = round(3.2 - vis * .9 + (3 - len(bad)) * .8 + (.6 if any(i for i in others if movers[i] > 1) else 0) + (sum(1 for c in chk) - len(bad)) * .1 - sum(min(600, q['loss']) for q in bad) / 900, 2)
    y = chess.Board(start); sans = []
    for m in moves: sans.append(y.san(m)); y.push(m)
    return {'fen': start, 'me': 'w' if me else 'b', 'm': ' '.join(m.uci() for m in moves), 'san': sans, 't': chess.square_name(tid), 'k': NAME[kind], 'bad': bad, 'loss': chk, 'mate': fin, 'hard': hard, 'src': k}
n = tries = 0
with open(OUT, 'a') as f:
    while time.time() - T0 < SECS:
        tries += 1
        try: p = make()
        except Exception as e: print('oops', repr(e)[:200], flush=True); continue
        if p: n += 1; f.write(json.dumps(p) + '\n'); f.flush(); print(f'{n}/{tries} {time.time()-T0:.0f}s', p['k'], p['t'], 'hard', p['hard'], [q['why']['k'] for q in p['bad']], [q['loss'] for q in p['bad']], ' '.join(p['san']), flush=True)
eng.quit()

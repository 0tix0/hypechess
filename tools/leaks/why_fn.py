import chess,feat
def grab_sq(b,side):
    best=(0,None)
    for t in chess.scan_forward(b.occupied_co[not side]&~b.kings):
        if b.is_attacked_by(side,t):
            v=feat.see(b,t,side)
            if v>best[0]: best=(v,t)
    return best
def any_mate(b):
    for m in b.legal_moves:
        if b.gives_check(m):
            b.push(m); x=b.is_checkmate(); b.pop()
            if x: return True
    return False

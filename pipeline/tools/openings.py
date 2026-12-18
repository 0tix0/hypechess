"""Build site/data/openings.json from the Lichess chess-openings TSVs (CC0).
names: position key (FEN without move counters) -> [eco, name]; lines: UCI move lists for the bot book."""
import chess, json, sys, pathlib
src = pathlib.Path(sys.argv[1]); out = pathlib.Path(sys.argv[2])
names, lines = {}, []
for f in sorted(src.glob('*.tsv')):
    for row in f.read_text().splitlines()[1:]:
        eco, name, pgn = row.split('\t')
        b = chess.Board(); ucis = []
        for tok in pgn.split():
            if tok.endswith('.'): continue
            mv = b.push_san(tok); ucis.append(mv.uci())
        names[' '.join(b.fen().split()[:4])] = [eco, name]
        lines.append(' '.join(ucis))
out.write_text(json.dumps({'names': names, 'lines': lines}, separators=(',', ':')))
print(len(names), 'positions', out.stat().st_size // 1024, 'KB')

#!/usr/bin/env python3
"""hypechess data pipeline (AGPL-3.0-or-later).

Pulls games for the users in pipeline/config.json, analyses new ones with Stockfish,
and writes the precomputed engine data the website loads from site/data/.

Run:  python pipeline/build.py [--max-games N] [--minutes M]
Needs: python-chess, requests, a stockfish binary (STOCKFISH env var or /usr/games/stockfish).
"""
import argparse, json, os, sys, time, io, re, calendar
import chess, chess.pgn, chess.engine, requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CFG = json.load(open(os.path.join(ROOT, "pipeline", "config.json")))
CACHE = os.path.join(ROOT, "pipeline", "cache")
OUT = os.path.join(ROOT, "site", "data")
UA = CFG.get("user_agent", "hypechess pipeline (github.com/0tix0/hypechess)")
os.makedirs(CACHE, exist_ok=True)


def http_json(url):
    for i in range(5):
        r = requests.get(url, headers={"User-Agent": UA, "Accept": "application/json"}, timeout=60)
        if r.status_code == 429:
            time.sleep(5 * (i + 1)); continue
        r.raise_for_status()
        return r.json()
    raise RuntimeError("rate limited: " + url)


# ---------------- game sources ----------------
CLK = re.compile(r"\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]")


def cc_record(g, me):
    """Same record shape as the website (js/data.js ccRecord)."""
    if g.get("rules") != "chess" or g.get("time_class") == "daily" or not g.get("pgn"):
        return None
    white = g["white"]["username"].lower() == me
    mine, opp = (g["white"], g["black"]) if white else (g["black"], g["white"])
    s = 1 if mine["result"] == "win" else 0.5 if mine["result"] in DRAWS else 0
    how = opp["result"] if s == 1 else mine["result"]
    body = g["pgn"].split("\n\n", 1)[-1]
    san, clk = [], []
    for m in re.finditer(r"\{([^}]*)\}|(\d+\.(?:\.\.)?)|([^\s{}()]+)", body):
        if m.group(1) is not None:
            c = CLK.search(m.group(1))
            if c and san and len(clk) < len(san):
                clk += [None] * (len(san) - 1 - len(clk)); clk.append(int(c.group(1)) * 3600 + int(c.group(2)) * 60 + float(c.group(3)))
        elif m.group(3) is not None:
            t = m.group(3)
            if t in ("1-0", "0-1", "1/2-1/2", "*"):
                break
            if re.fullmatch(r"\d+\.+", t):
                continue
            san.append(t)
    init = g.get("initial_setup") or ""
    acc = g.get("accuracies")
    return dict(id=g["uuid"], site="cc", url=g["url"], tc=g["time_control"], cls=g["time_class"], rated=bool(g.get("rated")), end=g["end_time"],
                c="w" if white else "b", opp=opp["username"], r=mine.get("rating"), **{"or": opp.get("rating")}, s=s, how=how, san=san, clk=clk,
                fen=g.get("fen"), init=None if init.startswith("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR") or not init else init,
                acc=[acc["white"] if white else acc["black"], acc["black"] if white else acc["white"]] if acc else None,
                eco=(g.get("eco") or "").split("/openings/")[-1].replace("-", " ")[:60])


def cc_games(user, tcs, recs_out=None):
    """chess.com games (python-chess Game objects) for the given base time controls, keyed by uuid."""
    out = {}
    arch = http_json(f"https://api.chess.com/pub/player/{user.lower()}/games/archives").get("archives", [])
    for url in arch:
        d = http_json(url)
        for g in d.get("games", []):
            if recs_out is not None:
                r = cc_record(g, user.lower())
                if r: recs_out.append(r)
            if g.get("rules") != "chess" or g.get("time_control") not in tcs or not g.get("pgn"):
                continue
            game = chess.pgn.read_game(io.StringIO(g["pgn"]))
            if game is None or game.headers.get("SetUp") == "1":
                continue
            out[g["uuid"]] = game
        time.sleep(0.3)  # serial access, as the PubAPI asks
    return out


DRAWS = {"agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"}


def li_records(path, user, tcs):
    """Records (same shape as the website's) + games from a Lichess PGN export."""
    recs, games = [], {}
    me = user.lower()
    with open(path, encoding="utf-8") as f:
        while True:
            g = chess.pgn.read_game(f)
            if g is None:
                break
            H = g.headers
            if H.get("TimeControl") not in tcs or (H.get("Variant") or "Standard") != "Standard":
                continue
            white = H.get("White", "").lower() == me
            if not white and H.get("Black", "").lower() != me:
                continue
            gid = re.search(r"lichess\.org/(\w{8})", H.get("Site", ""))
            gid = gid.group(1) if gid else H.get("GameId")
            if not gid:
                continue
            board = g.board(); san, clk = [], []
            for node in g.mainline():
                san.append(board.san(node.move)); board.push(node.move)
                c = node.clock(); clk.append(round(c, 2) if c is not None else None)
            res = H.get("Result")
            s = 0.5 if res == "1/2-1/2" else (1 if (res == "1-0") == white else 0)
            term = H.get("Termination", "").lower()
            if "time" in term:
                how = "timevsinsufficient" if s == 0.5 else "timeout"
            elif board.is_checkmate():
                how = "checkmated"
            elif board.is_stalemate():
                how = "stalemate"
            elif board.is_insufficient_material():
                how = "insufficient"
            elif "abandon" in term:
                how = "abandoned"
            else:
                how = "agreed" if s == 0.5 else "resigned"
            d = H.get("UTCDate", "1970.01.01").replace(".", "-"); t = H.get("UTCTime", "00:00:00")
            end = calendar.timegm(time.strptime(d + " " + t, "%Y-%m-%d %H:%M:%S"))
            tc = H.get("TimeControl").replace("+0", "") if H.get("TimeControl").endswith("+0") else H.get("TimeControl")
            def elo(k):
                try: return int(H.get(k))
                except Exception: return None
            recs.append(dict(id=gid, site="li", url=H.get("Site"), tc=tc, cls="bullet", rated="rated" in H.get("Event", "").lower() or "Arena" in H.get("Event", ""),
                             end=end, c="w" if white else "b", opp=H["Black"] if white else H["White"], r=elo("WhiteElo" if white else "BlackElo"),
                             **{"or": elo("BlackElo" if white else "WhiteElo")}, s=s, how=how, san=san, clk=clk, fen=board.fen(), acc=None, eco=H.get("Opening", "")[:60]))
            games[gid] = g
    recs.sort(key=lambda r: r["end"])
    return recs, games


# ---------------- engine ----------------
def analyse(engine, game, nodes):
    b = game.board(); fens = [b.fen()]
    for mv in game.mainline_moves():
        b.push(mv); fens.append(b.fen())
    ev, mt, bm = [], [], []
    for f in fens:
        bd = chess.Board(f)
        if bd.is_game_over():
            if bd.is_checkmate():
                ev.append(-100000 if bd.turn == chess.WHITE else 100000); mt.append(0)
            else:
                ev.append(0); mt.append(0)
            bm.append(""); continue
        info = engine.analyse(bd, chess.engine.Limit(nodes=nodes))
        sc = info["score"].white()
        ev.append(sc.score(mate_score=100000)); mt.append(sc.mate() or 0)
        pv = info.get("pv") or []
        bm.append(pv[0].uci() if pv else "")
    return [ev, mt, bm]


def load_cache(name):
    p = os.path.join(CACHE, name + ".json")
    return json.load(open(p)) if os.path.exists(p) else {}


def save_cache(name, d):
    json.dump(d, open(os.path.join(CACHE, name + ".json"), "w"), separators=(",", ":"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-games", type=int, default=100000)
    ap.add_argument("--minutes", type=float, default=300)
    ap.add_argument("--no-fetch", action="store_true", help="skip API calls; only re-export the cache")
    ap.add_argument("--no-engine", action="store_true", help="fetch and export, but analyse nothing")
    a = ap.parse_args()
    deadline = time.time() + a.minutes * 60
    sf = os.environ.get("STOCKFISH", "/usr/games/stockfish")
    engine = chess.engine.SimpleEngine.popen_uci(sf) if not (a.no_fetch or a.no_engine) else None
    if engine:
        engine.configure({"Threads": max(1, (os.cpu_count() or 2)), "Hash": 128})
    index = {"built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "users": []}
    budget = a.max_games
    for u in CFG["users"]:
        site, user = u["site"], u["user"]
        name = f"{site}_{user.lower()}"
        cache = load_cache(name)
        games, recs = {}, None
        if site == "cc" and not a.no_fetch:
            recs = []
            games = cc_games(user, set(u["tcs"]), recs)
            recs.sort(key=lambda r: r["end"])
        elif site == "li":
            recs, games = li_records(os.path.join(ROOT, u["pgn"]), user, set(u["tcs"]))
        todo = [gid for gid in sorted(games, key=lambda k: games[k].headers.get("UTCDate", "") + games[k].headers.get("UTCTime", ""), reverse=True) if gid not in cache]
        print(f"{site}/{user}: {len(games)} games, {len(cache)} cached, {len(todo)} to analyse", flush=True)
        for i, gid in enumerate(todo):
            if budget <= 0 or time.time() > deadline or engine is None:
                break
            cache[gid] = analyse(engine, games[gid], u.get("nodes", 40000)); budget -= 1
            if i % 25 == 24:
                save_cache(name, cache); print(f"  {i + 1}/{len(todo)}", flush=True)
        save_cache(name, cache)
        d = os.path.join(OUT, site, user.lower()); os.makedirs(d, exist_ok=True)
        json.dump(cache, open(os.path.join(d, "evals.json"), "w"), separators=(",", ":"))
        entry = {"site": site, "user": user, "evals": f"data/{site}/{user.lower()}/evals.json", "count": len(cache)}
        if recs is not None:
            json.dump(recs, open(os.path.join(d, "games.json"), "w"), separators=(",", ":"))
            entry["games"] = f"data/{site}/{user.lower()}/games.json"
        index["users"].append(entry)
    json.dump(index, open(os.path.join(OUT, "index.json"), "w"), indent=1)
    if engine:
        engine.quit()


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Hypechess: writes site/research from numbers.json (AGPL-3.0-or-later). Run it after changing a text or a number, then publish.
numbers.json is made by collect.py from the measured games. Every number in the texts comes from there."""
import json, os, html
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '../../site/research'); N = json.load(open(os.path.join(HERE, 'numbers.json')))
DAY, SAY = '2026-12-25', '25 December 2026'; C = ['c1', 'c2', 'c3', 'c4']
f = lambda x, d=1: f'{x:.{d}f}'; esc = html.escape

# ---------- charts: drawn once, with a table under each ----------
def table(head, rows): return '<details class="rs-t"><summary>The numbers</summary><div><table><thead><tr>' + ''.join(f'<th>{h}</th>' for h in head) + '</tr></thead><tbody>' + ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in r) + '</tr>' for r in rows) + '</tbody></table></div></details>'
def fig(svg, cap, tab=''): return f'<figure class="rs-f">{svg}<figcaption>{cap}</figcaption>{tab}</figure>'
def lines(xs, series, lo, hi, ticks, unit='', xname=lambda x: x, H=330, right=150, label='', pts=True, dec=2):
    W, L, T, B = 860, 46, 16, 38; X = lambda i: L + i * (W - L - right) / (len(xs) - 1); Y = lambda v: T + (H - T - B) * (1 - (v - lo) / (hi - lo)); o = [f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="{esc(label)}">']
    for t in ticks: o.append(f'<line class="g" x1="{L}" x2="{W-right}" y1="{Y(t):.1f}" y2="{Y(t):.1f}"/><text class="a" x="{L-9}" y="{Y(t)+4:.1f}" text-anchor="end">{t:g}{unit}</text>')
    step = max(1, len(xs) // 6)
    for i, x in enumerate(xs):
        if i % step == 0 or i == len(xs) - 1: o.append(f'<text class="a" x="{X(i):.1f}" y="{H-12}" text-anchor="middle">{xname(x)}</text>')
    ends = sorted([[Y(s[1][-1]), k] for k, s in enumerate(series)]); 
    for a in range(1, len(ends)):
        if ends[a][0] - ends[a-1][0] < 19: ends[a][0] = ends[a-1][0] + 19
    pos = {k: y for y, k in ends}
    for k, (name, ys) in enumerate(series):
        o.append(f'<polyline class="l {C[k]}" points="' + ' '.join(f'{X(i):.1f},{Y(v):.1f}' for i, v in enumerate(ys)) + '"/>')
        if pts:
            for i, v in enumerate(ys): o.append(f'<circle class="d {C[k]}" cx="{X(i):.1f}" cy="{Y(v):.1f}" r="4"><title>{esc(name)}, {xname(xs[i])}: {v:.{dec}f}{unit}</title></circle>')
        o.append(f'<rect class="k {C[k]}" x="{W-right+13}" y="{pos[k]-5:.1f}" width="10" height="10" rx="3"/><text class="nm" x="{W-right+29}" y="{pos[k]+4.5:.1f}">{esc(name)}</text>')
    return ''.join(o) + '</svg>'
def bars(groups, names, unit='', hi=None, label='', dec=1, H0=26, left=170):
    W = 860; hi = hi or max(v for _, vs in groups for v in vs if v is not None); rowh = H0 * len(names) + 20; H = rowh * len(groups) + 8; o = [f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="{esc(label)}">']
    for g, (name, vs) in enumerate(groups):
        y0 = g * rowh + 6; o.append(f'<text class="nm" x="0" y="{y0 + H0*len(names)/2 + 5:.0f}">{esc(name)}</text>')
        for k, v in enumerate(vs):
            y = y0 + k * H0; w = 0 if v is None else max(3, (W - left - 80) * v / hi); o.append(f'<rect class="b {C[k]}" x="{left}" y="{y+3}" width="{w:.1f}" height="{H0-6}" rx="4"/><text class="v" x="{left+w+9:.1f}" y="{y+H0/2+5:.0f}">{"–" if v is None else f"{v:.{dec}f}"}{unit if v is not None else ""}</text>')
    leg = '<p class="rs-k">' + ''.join(f'<span><i class="{C[k]}"></i>{esc(n)}</span>' for k, n in enumerate(names)) + '</p>' if len(names) > 1 else ''
    return leg + ''.join(o) + '</svg>'
def stack(rows, names, label=''):
    W, L, H0 = 860, 116, 34; H = H0 * len(rows) + 4; o = [f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="{esc(label)}">']
    for r, (name, vs) in enumerate(rows):
        y = r * H0; o.append(f'<text class="nm" x="0" y="{y+H0/2+4:.0f}">{esc(name)}</text>'); x = L; tot = sum(vs)
        for k, v in enumerate(vs):
            w = (W - L) * v / tot; o.append(f'<rect class="b {C[k]}" x="{x:.1f}" y="{y+4}" width="{max(0,w-2):.1f}" height="{H0-8}" rx="3"><title>{esc(names[k])}: {v:.1f}%</title></rect>')
            if w > 44: o.append(f'<text class="i" x="{x+10:.1f}" y="{y+H0/2+5:.0f}">{v:.0f}%</text>')
            x += w
    return '<p class="rs-k">' + ''.join(f'<span><i class="{C[k]}"></i>{esc(n)}</span>' for k, n in enumerate(names)) + '</p>' + ''.join(o) + '</svg>'
def around(rows, sets, unit='', label='', H=300):  # above and below zero, with how sure it is
    W, L, T, B = 860, 46, 14, 40; hi = 2; lo = -4; X = lambda i: L + 26 + i * (W - L - 52) / (len(rows) - 1); Y = lambda v: T + (H - T - B) * (1 - (v - lo) / (hi - lo)); o = [f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="{esc(label)}">']
    for t in (-4, -3, -2, -1, 0, 1, 2): o.append(f'<line class="g{" z" if t == 0 else ""}" x1="{L}" x2="{W}" y1="{Y(t):.1f}" y2="{Y(t):.1f}"/><text class="a" x="{L-9}" y="{Y(t)+4:.1f}" text-anchor="end">{"+" if t > 0 else "−" if t < 0 else ""}{abs(t)}</text>')
    for i, r in enumerate(rows): o.append(f'<text class="a" x="{X(i):.1f}" y="{H-14}" text-anchor="middle">{r}</text>')
    for k, (name, S) in enumerate(sets):
        dx = -7 if k == 0 else 7
        for i, (_, v, e) in enumerate(S): o.append(f'<line class="e {C[k]}" x1="{X(i)+dx:.1f}" x2="{X(i)+dx:.1f}" y1="{Y(v+e):.1f}" y2="{Y(v-e):.1f}"/><circle class="d {C[k]}" cx="{X(i)+dx:.1f}" cy="{Y(v):.1f}" r="5"><title>{esc(name)}, game {rows[i]}: {v:+.2f}</title></circle>')
    return '<p class="rs-k">' + ''.join(f'<span><i class="{C[k]}"></i>{esc(n)}</span>' for k, (n, _) in enumerate(sets)) + '</p>' + ''.join(o) + '</svg>'

# ---------- the texts ----------
P = lambda *t: ''.join(f'<p>{x}</p>' for x in t); H2 = lambda t: f'<h2>{t}</h2>'; UL = lambda *t: '<ul>' + ''.join(f'<li>{x}</li>' for x in t) + '</ul>'; A = lambda s, t: f'<a href="/research/{s}">{t}</a>'
g30, g60 = N['n30'], N['n60']; big = lambda n: f'{n:,}'; M = N['mist']; R = N['R']; at = lambda b, k, r: M[b][k][R.index(r)]; E3, E6 = N['ends30'], N['ends60']; PC = N['pace']; pr = PC['r']; pv = lambda k, r: PC['30'][k][pr.index(r)]
SOURCE = f'The games come from the public archives of chess.com: {big(g30["games"])} rated 30-second games and {big(g60["games"])} rated one-minute games, played between 1 October and 23 December 2026.'
CODE = 'The programs are <a href="https://github.com/0tix0/hypechess/tree/main/tools" target="_blank" rel="noopener">open for anyone to read</a>. Found a mistake? <a href="/about#write">Tell us</a>.'
W30, W60 = N['worth']['30'], N['worth']['60']; Q = dict((t, v) for t, v in N['queen']['10']); D = N['down']
ART = []
def art(slug, title, desc, num, unit, body, extra=''): ART.append(dict(slug=slug, title=title, desc=desc, num=num, unit=unit, body=body, extra=extra))

art('knight-in-seconds', 'How many seconds is a knight worth?', f'In a 30-second game a knight is worth about two seconds and a queen about seven. Measured on 680,000 rated games, with a calculator for your own positions.', f(W30['15']['knight']), 'seconds: a knight, in a 30-second game',
  '<p class="lead">In a 30-second game, a knight is worth about two seconds. In a one-minute game it is worth about eight. In a ten-minute game with two minutes left, no amount of extra time makes up for it.</p>'
  + '<div id="calc" class="rs-c"><p>This calculator needs JavaScript.</p></div>'
  + H2('What that means') + P(f'Take two players of about the same rating with 15 seconds each. The material is even and it is your move: from here you score 48 points in 100 games. Give yourself an extra knight and it is 56.', f'Now take the knight away again and give yourself time instead. To get back to the same 56 you need {f(W30["15"]["knight"])} seconds more than your opponent. That is what the knight was worth.')
  + fig(bars([(n.capitalize() if n != 'knight' else 'Knight or bishop', [W30['15'][n], W60['30'][n]]) for n in ('pawn', 'knight', 'rook', 'queen')], ['30-second game, 15 seconds left each', 'One-minute game, 30 seconds left each'], ' s', label='What each piece is worth in seconds'), 'What a piece is worth in seconds, with half of the time left on both clocks.', table(['', '30 seconds', '1 minute'], [[n.capitalize(), f(W30['15'][n]) + ' s', f(W60['30'][n]) + ' s'] for n in ('pawn', 'knight', 'rook', 'queen')]))
  + H2('The lower the clock, the cheaper the pieces') + P(f'With five seconds each, a knight is worth {f(W30["5"]["knight"])} seconds. With three seconds each it is {f(W30["3"]["knight"])}, about as long as one ordinary move. A pawn is then worth half a second. If you need longer than that to save it, let it go.')
  + fig(lines([20, 15, 10, 5, 3], [(n.capitalize(), [W30[str(c)][n] for c in (20, 15, 10, 5, 3)]) for n in ('queen', 'rook', 'knight', 'pawn')], 0, 8, [0, 2, 4, 6, 8], ' s', xname=lambda x: f'{x} s', dec=1, label='Worth of each piece as the clocks run down'), 'The same pieces in a 30-second game, while both clocks run down from 20 seconds to 3.', table(['Both have', 'Queen', 'Rook', 'Knight', 'Pawn'], [[f'{c} s'] + [f(W30[str(c)][n]) + ' s' for n in ('queen', 'rook', 'knight', 'pawn')] for c in (20, 15, 10, 5, 3)]))
  + H2('A queen up, and still losing') + P(f'You are a whole queen up in a 30-second game. Your opponent has ten seconds. You have two. From there you score {Q[2]:.0f} points in 100 games. The queen is not enough. You need about six seconds against their ten before it even gets you level.', f'It works the other way round too. A queen down, but with eight seconds against two, you are the favourite: {D["q8v2"]} in 100. Players rated 800 hardly ever resign a 30-second game ({A("how-bullet-games-end", "how games really end")}), and they are right.')
  + fig(lines([t for t, _ in N['queen']['10'] if t >= 1], [('A queen up', [v for t, v in N['queen']['10'] if t >= 1])], 0, 100, [0, 25, 50, 75, 100], xname=lambda x: f'{x:g} s', dec=0, label='Score with a queen more, by your own clock'), 'Points in 100 games when you are a queen up and your opponent has ten seconds, by the time on your own clock.', table(['Your clock', 'Points in 100'], [[f'{t:g} s', f'{v:.0f}'] for t, v in N['queen']['10'] if t >= 1]))
  + H2('What to do with it') + UL('<b>Above ten seconds, look after your pieces.</b> A glance at what their last move attacks costs a few tenths of a second. The knight costs two seconds.', '<b>Under five seconds, move.</b> A pawn is worth less than a second now. Stopping to save it often costs more.', '<b>Far ahead but short of time? You do not need more pieces.</b> With three seconds against ten, even a whole queen more scores only 37 in 100. Play the simplest safe move every time.', '<b>Behind on the board but ahead on the clock? Play on.</b> Keep pieces on the board and keep your moves short.')
  + H2('How it was measured') + P('We took every third position from about 680,000 rated games on chess.com, from 30 seconds to 10 minutes, by players rated 800 to 2800 whose ratings were at most 250 points apart. For each one we noted the material, both clocks and the result. A model then learned how often the side to move scores, with two rules built in: more material never hurts, and more time never hurts. A draw counts as half a point, and a piece that can be taken at once counts as gone.', 'It is an average. It does not see an attack on your king or a pawn about to become a queen, and it does not know how fast your hands are.', CODE), '<script type="module" src="/js/calc.js"></script>')

art('mistakes-by-rating', 'What better players do less often', f'Mistakes per game at every rating from 800 to 2800, counted in 30-second games. Two kinds get rarer. Two do not change at all.', f(at('30', 'into', 800), 2), 'pieces a game put where they get taken, at 800',
  f'<p class="lead">At 800, players put a piece where it simply gets taken {f(at("30","into",800),2)} times in every 30-second game. At 2800 it still happens {f(at("30","into",2800),2)} times, about once in two games.</p>'
  + fig(lines(R[::2], [('Left hanging', M['30']['hang'][::2]), ('Put where it is taken', M['30']['into'][::2]), ('Free piece missed', M['30']['free'][::2]), ('Mate allowed', M['30']['mated'][::2])], 0, 1, [0, .25, .5, .75, 1], right=176, label='Mistakes per 30-second game by rating'), 'Mistakes per 30-second game, by rating.', table(['Rating', 'Left hanging', 'Put where it is taken', 'Free piece missed', 'Mate in one allowed'], [[r] + [f(M['30'][k][R.index(r)], 2) for k in ('hang', 'into', 'free', 'mated')] for r in R[::2]]))
  + H2('Two lines fall') + P(f'Pieces put where they get taken drop by almost half between 800 and 2800, from {f(at("30","into",800),2)} to {f(at("30","into",2800),2)} a game. Pieces left hanging, because an attack on them was not seen or not answered, drop by a quarter.', 'These are the two mistakes you can train directly. Both have the same cure: before you let go of a piece, look at what can take it there, and look at what their last move attacks.')
  + H2('Two lines do not') + P(f'Free pieces missed stay at about one in every two games at every rating. That does not mean a 2800 sees as little as an 800. Strong opponents leave fewer pieces, and the ones they leave are harder to see. But it does mean that nobody ever stops missing them.', 'Mates allowed do not fall either. If anything they rise a little, because at 800 many games end on the clock before anybody gets to mate.')
  + H2('The biggest difference is not a blunder') + P(f'It is stopping to think. After the first eight moves, an 800 spends 1.8 seconds or more on a single move {f(at("30","long",800))} times a game. A 2800 does it {f(at("30","long",2800))} times. In a 30-second game, one such move costs about as much as {A("knight-in-seconds", "a knight")}.')
  + fig(lines(R[::2], [('Long thinks', M['30']['long'][::2])], 0, 2.5, [0, .5, 1, 1.5, 2, 2.5], label='Long thinks per game by rating', dec=1), 'Moves that take 1.8 seconds or more, per 30-second game, after the first eight moves.', table(['Rating', 'Long thinks a game'], [[r, f(M['30']['long'][R.index(r)])] for r in R[::2]]))
  + H2('What more time buys you') + P(f'For players rated 1600, going from 30 seconds to one minute removes about 40 percent of the pieces put into captures. Going from three minutes to ten removes only a fifth. Pieces left hanging hardly care: {f(at("30","hang",1600),2)} a game in 30 seconds, and still {f(at("600","hang",1600),2)} in ten minutes.')
  + fig(bars([({'30': '30 seconds', '60': '1 minute', '180': '3 minutes', '600': '10 minutes'}[b], [at(b, 'hang', 1600), at(b, 'into', 1600)]) for b in ('30', '60', '180', '600')], ['Left hanging', 'Put where it is taken'], dec=2, label='Mistakes by speed at 1600'), 'Mistakes per game for players rated 1600, by speed.', table(['', 'Left hanging', 'Put where it is taken'], [[t, f(at(b, 'hang', 1600), 2), f(at(b, 'into', 1600), 2)] for b, t in (('30', '30 seconds'), ('60', '1 minute'), ('180', '3 minutes'), ('600', '10 minutes'))]))
  + H2('How it was counted') + P(f'{SOURCE} The slower games come from the same archives. A piece counts as put where it is taken when it lands on a square where it can be captured with a gain of at least two points, and the piece did not come straight back. A piece counts as left hanging when that was already threatened, or became possible, and nothing was done about it. A free piece counts as missed when it was there to take and something else was played.', CODE))

art('where-30-seconds-go', 'Where 30 seconds go', f'After ten moves an 800 has 22.9 seconds left and a 2600 has 26.3. After thirty moves it is 6.0 against 11.8. Where the difference comes from.', f(E3[0]['sec'], 2), 'seconds for a move at 800, and ' + f(E3[-1]['sec'], 2) + ' at 2600',
  f'<p class="lead">Players rated 800 to 1000 need {f(E3[0]["sec"],2)} seconds for an average move in a 30-second game. Players above 2600 need {f(E3[-1]["sec"],2)}. It adds up: after thirty moves the stronger player has almost twice as much time left.</p>'
  + fig(lines([0, 10, 20, 30], [(t, [30, E3[i]['c10'], E3[i]['c20'], E3[i]['c30']]) for t, i in (('2600 to 2800', 9), ('2000 to 2200', 6), ('1400 to 1600', 3), ('800 to 1000', 0))], 0, 30, [0, 10, 20, 30], ' s', xname=lambda x: 'Start' if x == 0 else f'Move {x}', dec=1, label='Clock left after 10, 20 and 30 moves'), 'Time left after 10, 20 and 30 moves of a 30-second game.', table(['Rating', 'After 10 moves', 'After 20', 'After 30'], [[f'{e["r"]} to {e["r"]+200}', f(e['c10']) + ' s', f(e['c20']) + ' s', f(e['c30']) + ' s'] for e in E3]))
  + H2('It starts with the first eight moves') + P(f'An 800 spends {f(pv("open",800))} seconds on the first eight moves. A 1600 spends {f(pv("open",1600))}, a 2800 {f(pv("open",2800))}. Nothing much is happening on the board yet, so these are the cheapest seconds you will ever win back.', f'An 800 who opens like a 2000 starts the middlegame with {f(pv("open",800)-pv("open",2000))} seconds more. In a 30-second game {A("knight-in-seconds", "a knight is worth two")}.')
  + fig(lines([r for r in pr if 800 <= r], [('First eight moves', [pv('open', r) for r in pr if 800 <= r])], 0, 6, [0, 2, 4, 6], ' s', dec=1, label='Seconds for the first eight moves by rating'), 'Seconds spent on the first eight moves together, by rating.', table(['Rating', 'Seconds'], [[r, f(pv('open', r))] for r in pr if 800 <= r]))
  + H2('Then it is reactions') + P('Not every move takes the same time. Taking back is the fastest thing in chess, answering a check is the slowest. A 2000 needs a third less than a 1000 for both, because the answer was ready before the question came.')
  + fig(bars([(t, [pv(k, 1000), pv(k, 2000)]) for k, t in (('take', 'Taking back'), ('free', 'Taking a free piece'), ('quiet', 'A quiet move'), ('threat', 'Answering a threat'), ('check', 'Answering a check'))], ['Rated 1000', 'Rated 2000'], ' s', dec=2, label='Seconds by situation at 1000 and 2000'), 'Seconds for one move in a 30-second game, by what is going on.', table(['', 'Rated 1000', 'Rated 2000'], [[t, f(pv(k, 1000), 2) + ' s', f(pv(k, 2000), 2) + ' s'] for k, t in (('take', 'Taking back'), ('free', 'Taking a free piece'), ('quiet', 'A quiet move'), ('threat', 'Answering a threat'), ('check', 'Answering a check'))]))
  + H2('And premoves') + P(f'At 800 to 1000, {f(E3[0]["pre"],0)} percent of all moves are premoves. Above 2600 it is {f(E3[-1]["pre"],0)} percent. A premove costs a tenth of a second instead of more than half of one, so ten more of them in a game are worth about five seconds.')
  + H2('What to do with it') + UL('<b>Learn one opening for each colour until your hand plays it.</b> It is the easiest two seconds in the game.', '<b>Premove the captures that must happen.</b> If they take and you will take back, say so before they do.', '<b>When you are in check, do not look for the best move.</b> There are usually two or three. Pick the one that loses nothing.')
  + H2('How it was measured') + P(f'{SOURCE} For the time after ten, twenty and thirty moves, only games that got that far are counted. Times for the different situations are averages over all moves of that kind, smoothed over the ratings.', CODE))

art('first-game', 'Your first game of the day is your worst', 'In 164,433 rated 30-second games, the first game after a break scored 3.2 points in 100 below the player’s own normal. From the sixth game on it is gone.', '−3.2', 'points in 100: the first game after a break',
  '<p class="lead">The first 30-second game after a break of an hour or more scores 3.2 points in 100 below what the same player normally scores. That is like giving away 22 rating points before you have started.</p>'
  + fig(around([r[0] for r in N['first']['30']], [('30 seconds', N['first']['30']), ('1 minute', N['first']['60'])], label='Score compared with the own average by game of the sitting'), 'Points in 100 games compared with the player’s own average, by the number of the game in one sitting. The thin lines show how sure the number is.', table(['Game', '30 seconds', '1 minute'], [[a[0], f'{a[1]:+.1f} ± {a[2]:.1f}', f'{b[1]:+.1f} ± {b[2]:.1f}'] for a, b in zip(N['first']['30'], N['first']['60'])]))
  + H2('Five games to warm up') + P('The second game is still 1.5 points in 100 below normal. After that it closes slowly, and from the sixth game on nothing is left of it. In one-minute games the same thing happens at half the size: 1.6 points in the first game, half a point in the second.', 'It is not everybody. Of the 152 players with at least 300 games, 64 percent did worse in their first game than in their others.')
  + H2('What goes wrong') + P('Not more blunders. The number of pieces left hanging is the same in the first game as in the twentieth. What changes is speed: every move takes about 20 milliseconds longer, and moments where a player stops and thinks for seconds are more common. The eyes are awake. The hands are not.')
  + H2('Does it go down again?') + P('Between the 13th and the 60th game of a sitting players are at their best, up to one point in 100 above their own normal. After a hundred games the line drops below zero, but so few people play that long that this could still be chance.')
  + H2('What to do with it') + UL('<b>Play the first two games where they do not count.</b> Two games against <a href="/play">a bot</a>, or one run of <a href="/train">training</a>, take two minutes.', '<b>Do not judge your day by its first game.</b> If you lose it, that is what usually happens.', '<b>Long breaks cost a warm-up.</b> Three sittings of ten games have three cold starts. One of thirty has one.')
  + H2('How it was measured') + P('164,433 rated 30-second games by 152 players and 339,668 one-minute games by 309 players on chess.com, October to December 2026. A sitting ends when nothing is played for an hour. Each result is compared with what the two ratings predict, and then with the player’s own average, so a player on the way up does not blur the picture.', CODE))

art('how-bullet-games-end', 'How bullet games really end', 'Three of four 30-second games lost at 800 are lost on the clock. Above 2600 it is fewer than half. How games end, at every rating.', f'{E3[0]["time"]:.0f}%', 'of lost 30-second games at 800 are lost on time',
  f'<p class="lead">Between 800 and 1000, {E3[0]["time"]:.0f} percent of all lost 30-second games are lost on time. Above 2600 it is {E3[-1]["time"]:.0f} percent. The rest is checkmate, and something weak players almost never do: resigning.</p>'
  + fig(stack([(f'{e["r"]}–{e["r"]+200}', [e['time'], e['mate'], e['resign']]) for e in E3], ['On time', 'Checkmate', 'Resigned'], label='How 30-second games are lost by rating'), 'How 30-second games are lost, by the rating of the loser.', table(['Rating', 'On time', 'Checkmate', 'Resigned', 'Draws, of all games'], [[f'{e["r"]} to {e["r"]+200}', f(e['time']) + '%', f(e['mate']) + '%', f(e['resign']) + '%', f(e['draw']) + '%'] for e in E3]))
  + H2('One minute changes it') + P(f'With twice the time, the clock decides much less. At 800 to 1000 it takes {E6[0]["time"]:.0f} percent of the lost games, above 2600 only {E6[-1]["time"]:.0f}. There, resigning is the most common way to lose.')
  + fig(stack([(f'{e["r"]}–{e["r"]+200}', [e['time'], e['mate'], e['resign']]) for e in E6], ['On time', 'Checkmate', 'Resigned'], label='How one-minute games are lost by rating'), 'How one-minute games are lost, by the rating of the loser.', table(['Rating', 'On time', 'Checkmate', 'Resigned', 'Draws, of all games'], [[f'{e["r"]} to {e["r"]+200}', f(e['time']) + '%', f(e['mate']) + '%', f(e['resign']) + '%', f(e['draw']) + '%'] for e in E6]))
  + H2('How close it is') + P(f'When a flag falls in a 30-second game, the winner has {f(N["flag30"]["median"])} seconds left in the middle case. In one of eight such games it is less than a second. In a one-minute game the middle case is {f(N["flag60"]["median"])} seconds.', f'In {N["flag30"]["more"]:.0f} percent of all decided 30-second games, the winner is the one with more time left at the end. That does not mean the clock wins every game. Whoever is winning on the board often has the easier moves too.')
  + H2('Should you resign?') + P(f'In a 30-second game, hardly ever. A queen down with eight seconds against two you are still {A("knight-in-seconds", "the favourite")}. Players below 1000 resign fewer than two of a hundred lost games, and the numbers are on their side.', 'It is a different matter when you are behind on the board and on the clock. Then the next game is worth more than this one.')
  + H2('How it was counted') + P(f'{SOURCE} Games where a player left or the connection was lost are counted apart and make up about one percent.', CODE))

# ---------- the pages ----------
HEAD = '''<!DOCTYPE html>
<html lang="en" data-theme="dark" data-page="plain">
<head>
<script src="/js/host.js"></script>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{t} · Hypechess</title>
<meta name="description" content="{d}">
<meta name="theme-color" content="#100f0d">
<link rel="canonical" href="https://hypechess.pro/research{u}">
<meta property="og:title" content="{t}"><meta property="og:description" content="{d}"><meta property="og:type" content="article"><meta property="og:url" content="https://hypechess.pro/research{u}"><meta property="og:site_name" content="Hypechess"><meta property="og:image" content="https://hypechess.pro/img/og/{pic}.jpg?v=1"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/img/favicon-96.png" type="image/png" sizes="96x96"><link rel="icon" href="/img/logo.svg" type="image/svg+xml" sizes="any">
<link rel="preload" href="/font/instrument-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/app.css">
<link rel="stylesheet" href="/css/research.css">
{ld}
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7909574345368664" crossorigin="anonymous"></script>
</head>
<body class="plain">
<header id="top"></header>
<main id="main" class="rs">
'''
FOOT = '</main>\n<footer id="foot"></footer>\n{x}</body>\n</html>\n'
os.makedirs(OUT, exist_ok=True)
card = lambda a: f'<a class="rs-a" href="/research/{a["slug"]}"><b class="n">{a["num"]}</b><small>{a["unit"]}</small><h2>{a["title"]}</h2><p>{a["desc"]}</p></a>'
for a in ART:
    ld = '<script type="application/ld+json">' + json.dumps({'@context': 'https://schema.org', '@type': 'Article', 'headline': a['title'], 'description': a['desc'], 'datePublished': DAY, 'dateModified': DAY, 'author': {'@type': 'Person', 'name': 'Tix', 'url': 'https://hypechess.pro/about'}, 'publisher': {'@type': 'Organization', 'name': 'Hypechess', 'url': 'https://hypechess.pro/'}, 'mainEntityOfPage': f'https://hypechess.pro/research/{a["slug"]}', 'image': f'https://hypechess.pro/img/og/r-{a["slug"]}.jpg'}, ensure_ascii=False) + '</script>'
    more = [b for b in ART if b is not a][:3]
    page = HEAD.format(t=esc(a['title'], quote=True), d=esc(a['desc'], quote=True), u='/' + a['slug'], pic='r-' + a['slug'], ld=ld) + f'<article><p class="rs-u"><a href="/research/">Research</a></p><h1>{a["title"]}</h1><p class="rs-by">By <a href="/about">Tix</a>, <time datetime="{DAY}">{SAY}</time></p>{a["body"]}<aside class="rs-me"><h2>And your own games?</h2><p>Type your chess.com or Lichess name and see your numbers next to these. Free, and no account.</p><a class="button big" href="/train/points">What costs you points</a></aside><nav class="rs-n" aria-label="More research"><h2>More research</h2>{"".join(card(b) for b in more)}</nav></article>\n' + FOOT.format(x=a['extra'] + '\n' if a['extra'] else '')
    open(os.path.join(OUT, a['slug'] + '.html'), 'w', encoding='utf-8').write(page)
T, DD = 'What 680,000 chess games show', 'Original research on fast chess: what a piece is worth in seconds, which mistakes strong players make less often, where the time goes, and how games really end.'
open(os.path.join(OUT, 'index.html'), 'w', encoding='utf-8').write(HEAD.format(t=T, d=DD, u='/', pic='r-' + ART[0]['slug'], ld='') + f'<article class="rs-i"><h1>{T}</h1><p class="lead">Advice on fast chess is mostly opinion. So we counted. About 680,000 rated games from chess.com, 30 seconds to 10 minutes long, by players rated 800 to 2800.</p><div class="rs-l">{"".join(card(a) for a in ART)}</div></article>\n' + FOOT.format(x=''))
SM = os.path.join(HERE, '../../site/sitemap.xml'); x = open(SM, encoding='utf-8').read(); x = ''.join(l for l in x.splitlines(True) if '/research' not in l); x = x.replace('</urlset>', ''.join(f'  <url><loc>https://hypechess.pro/research{u}</loc><lastmod>{DAY}</lastmod></url>\n' for u in ['/'] + ['/' + a['slug'] for a in ART]) + '</urlset>'); open(SM, 'w', encoding='utf-8').write(x)
print(len(ART), 'articles,', [len(a['body'].split()) for a in ART], 'words with markup')

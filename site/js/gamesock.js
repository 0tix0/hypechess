// Hypechess — one connection to a game or to the lobby (AGPL-3.0-or-later)
// Rules that keep games from getting stuck:
//  · each page owns its own connection object. Once closed it is dead for good: it never reconnects and never
//    delivers another message, so a finished game can't come back and take over the next one;
//  · a silent (half-open) connection is noticed within seconds and replaced;
//  · important messages (resign, chat, rematch…) wait for the connection instead of being dropped.
export function gameSocket(path, { onMsg, onUp = () => {}, onDown = () => {}, beat = 2500 }) {
  let ws = null, dead = false, retry = 0, timer = 0, lastIn = 0, pingAt = 0, openedAt = 0, box = [];
  const url = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${path}`;
  const up = () => ws && ws.readyState === 1;
  function open() {
    clearTimeout(timer); if (dead) return;
    const s = ws = new WebSocket(url), mine = () => !dead && s === ws; openedAt = Date.now(); pingAt = 0;
    s.onopen = () => { if (!mine()) return; lastIn = Date.now(); onUp(); const q = box; box = []; for (const o of q) send(o, true); };
    s.onmessage = e => { if (!mine()) return; lastIn = Date.now(); retry = 0; let m; try { m = JSON.parse(e.data); } catch (x) { return; } try { onMsg(m); } catch (x) { console.error(x); } };
    s.onclose = () => { if (!mine()) return; ws = null; onDown(); timer = setTimeout(open, [150, 500, 1000, 2000, 4000, 8000][Math.min(retry++, 5)]); };
  }
  // sure: keep it until the connection is back
  function send(o, sure = false) { if (dead) return false; if (up()) { ws.send(JSON.stringify(o)); return true; } if (sure) { box = box.filter(x => x.t !== o.t || x.t === 'chat').concat(o); } return false; }
  function reopen() { if (dead) return; const s = ws; ws = null; if (s) { try { s.close(); } catch (e) {} } onDown(); open(); }
  function tick() {
    if (dead) return; const t = Date.now();
    if (!ws) return;
    if (ws.readyState === 0) { if (t - openedAt > 8000) reopen(); return; }
    if (pingAt && lastIn < pingAt && t - pingAt > 5000) return reopen(); // asked, and heard nothing back
    if (!pingAt || lastIn >= pingAt) { pingAt = t; send({ t: 'ping', at: t }); }
  }
  const wake = () => { if (document.visibilityState === 'visible') { if (!ws) { retry = 0; open(); } else { tick(); setTimeout(tick, 5500); } } };
  const iv = setInterval(tick, beat); document.addEventListener('visibilitychange', wake); addEventListener('online', wake);
  open();
  return { send, reopen, up, close() { if (dead) return; dead = true; clearTimeout(timer); clearInterval(iv); document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake); const s = ws; ws = null; if (s) { try { s.close(1000); } catch (e) {} } } };
}
// a move the server didn't confirm: play it again? Normal moves only on the position they were meant for; a founder's
// free move also when it crossed the other side's move on the way
export const again = (p, m) => p && p.tries < 3 && (p.free ? !m.moves.slice(p.ply).some(x => x.startsWith(p.uci + '!')) : !m.refused && p.ply === m.moves.length);

// hypechess — the link to a game in one of the modes, with the name of whoever sent it (AGPL-3.0-or-later)
import { page, info, nameIn } from '../../../previews/page.js';
export async function onRequestGet(cx) {
  const mode = String(cx.params.mode).replace(/[^a-z-]/g, ''), id = String(cx.params.id), j = /^[A-Za-z0-9]{8}$/.test(id) ? await info(cx.env, '/mode/' + id) : null, n = j && !j.full && nameIn(j.names && j.names.a), r = await page(cx, '/p/invite-' + mode, n && !/^Guest-/.test(n) ? [['You are invited to a game of', `${n} invites you to a game of`]] : null);
  return r.ok ? r : page(cx, '/p/modes');
}

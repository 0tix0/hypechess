// hypechess — the link of a party: whose it is, what is played, who is there (AGPL-3.0-or-later)
import { page, info, nameIn } from '../../previews/page.js';
export async function onRequestGet(cx) {
  const id = nameIn(cx.params.id), j = id && await info(cx.env, '/party/' + id); if (!j || j.over) return page(cx, '/p/invite-party'); const esc = t => String(t).replace(/[<>&"]/g, ''), mode = j.mode === 'mix' ? 'a different mode every game' : String(j.mode).replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
  return page(cx, '/p/invite-party', [['You are invited to a chess party', `${esc(j.name)}: ${mode}`], ['Open the link, type a name and play.', `${j.people > 1 ? j.people + ' people are here. ' : ''}Open the link, type a name and play.`]]);
}

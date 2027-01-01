// hypechess — the rooms of features that are gone: games, lobby, modes, parties, league (AGPL-3.0-or-later)
// Nothing reaches them any more. The classes stay because Cloudflare only lets one go together with everything stored in it
// (a "deleted_classes" migration in wrangler.jsonc). An alarm that was still set does nothing.
import { DurableObject } from 'cloudflare:workers';
class Retired extends DurableObject { fetch() { return new Response('Gone', { status: 410 }); } alarm() {} webSocketMessage(ws) { try { ws.close(1001, 'Gone'); } catch (e) { /* already closed */ } } webSocketClose() {} webSocketError() {} }
export class GameRoom extends Retired {}
export class Lobby extends Retired {}
export class PvpRoom extends Retired {}
export class ModeRoom extends Retired {}
export class Party extends Retired {}
export class LeagueRoom extends Retired {}

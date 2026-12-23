import { UserError, type Rpc } from './service.ts';

export interface EventInput { id?: string; title: string; message: string; starts_at: string; ends_at: string; xp: number; coins: number; cup: number; gift: number }
export type AdminRequest =
  | { op: 'overview'; days: number }
  | { op: 'players'; search?: string; sort?: string; offset?: number }
  | { op: 'player'; id: string }
  | { op: 'change'; id: string; coins?: number; name?: string; banned?: boolean }
  | { op: 'matches'; mode?: string; offset?: number }
  | { op: 'events' }
  | { op: 'save_event'; event: EventInput }
  | { op: 'delete_event'; id: string }
  | { op: 'reports' }
  | { op: 'handle_report'; id: string }
  | { op: 'log' };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const id = (v: unknown) => { if (!UUID.test(String(v))) throw new UserError('Not found.'); return v; };
const page = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
const within = (what: string, v: unknown, min: number, max: number) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new UserError(`${what} must be between ${min.toLocaleString('en')} and ${max.toLocaleString('en')}.`);
  return n;
};

export async function handleAdmin(rpc: Rpc, userId: string, req: AdminRequest): Promise<unknown> {
  if (!(await rpc('ad_is_admin', { p_uid: userId }))) throw new UserError('This account is not an admin.');
  switch (req.op) {
    case 'overview': return rpc('ad_overview', { p_days: [7, 30, 90].includes(req.days) ? req.days : 30 });
    case 'players': return rpc('ad_players', { p_search: String(req.search ?? '').trim().slice(0, 80), p_sort: String(req.sort ?? ''), p_offset: page(req.offset) });
    case 'player': {
      const player = await rpc('ad_player', { p_id: id(req.id) });
      if (!player) throw new UserError('This player no longer exists.');
      return player;
    }
    case 'change': {
      const name = req.name === undefined ? null : String(req.name).trim();
      if (name === '') throw new UserError('Type a name first.');
      const coins = req.coins === undefined ? null : Math.trunc(within('Coins', req.coins, -1e9, 1e9));
      if (req.banned && req.id === userId) throw new UserError('You can\'t block yourself.');
      await rpc('ad_change', { p_admin: userId, p_id: id(req.id), p_coins: coins, p_name: name, p_banned: typeof req.banned === 'boolean' ? req.banned : null });
      return {};
    }
    case 'matches': return rpc('ad_matches', { p_mode: String(req.mode ?? ''), p_offset: page(req.offset) });
    case 'events': return rpc('ad_events', {});
    case 'save_event': {
      const e = req.event ?? {}, title = String(e.title ?? '').trim();
      if (!title || title.length > 60) throw new UserError('Give the event a title of up to 60 letters.');
      if (String(e.message ?? '').length > 200) throw new UserError('Keep the message under 200 letters.');
      const [from, to] = [Date.parse(e.starts_at), Date.parse(e.ends_at)];
      if (!from || !to || to <= from) throw new UserError('The event has to end after it starts.');
      await rpc('ad_save_event', { p_admin: userId, p_event: {
        ...(e.id ? { id: id(e.id) } : {}), title, message: String(e.message ?? ''), starts_at: new Date(from).toISOString(), ends_at: new Date(to).toISOString(),
        xp: within('XP', e.xp, 1, 5), coins: Math.trunc(within('Bonus coins', e.coins, 0, 200)), cup: within('Tournament prizes', e.cup, 1, 10), gift: Math.trunc(within('The gift', e.gift, 0, 1_000_000)),
      } });
      return {};
    }
    case 'delete_event': await rpc('ad_delete_event', { p_admin: userId, p_id: id(req.id) }); return {};
    case 'reports': return rpc('ad_reports', {});
    case 'handle_report': await rpc('ad_handle_report', { p_admin: userId, p_id: id(req.id) }); return {};
    case 'log': return rpc('ad_log', {});
    default: throw new UserError('Unknown request.');
  }
}

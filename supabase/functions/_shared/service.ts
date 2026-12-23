import {
  IllegalMove, VENUES, applyAction, createGame, forfeit, other, viewFor,
  type Action, type GameState, type Player, type Rng,
} from './engine/index.ts';

/** Calls a Postgres function by name. Lets tests run this file against a local database. */
export type Rpc = (name: string, args: Record<string, unknown>) => Promise<any>;

export interface User {
  id: string;
  isGuest: boolean;
}

export type MatchRequest =
  | { op: 'create'; venue?: string }
  | { op: 'find'; code: string }
  | { op: 'join'; code: string }
  | { op: 'queue'; venue?: string }
  | { op: 'cancel' }
  | { op: 'act'; matchId: string; action: Action }
  | { op: 'claim'; matchId: string }
  | { op: 'resign'; matchId: string };

/** An error whose message is safe and useful to show to the player. */
export class UserError extends Error {}

export const TURN_SECONDS = 60;
const CLAIM_GRACE_MS = 3_000;

interface MatchRow {
  id: string;
  status: string;
  p0: string;
  p1: string;
  state: GameState;
  version: number;
  deadline: string | null;
}

const newDeadline = () => new Date(Date.now() + TURN_SECONDS * 1000).toISOString();
const views = (s: GameState) => [viewFor(s, 0), viewFor(s, 1)];
const isExpired = (m: MatchRow) => m.deadline !== null && Date.now() > Date.parse(m.deadline) + CLAIM_GRACE_MS;

export async function handle(rpc: Rpc, rng: Rng, user: User, req: MatchRequest): Promise<Record<string, unknown>> {
  const start = async (id: string): Promise<boolean> => {
    const state = createGame(rng);
    return rpc('mp_start', { p_id: id, p_uid: user.id, p_state: state, p_views: views(state), p_deadline: newDeadline() });
  };
  const commit = async (m: MatchRow, state: GameState): Promise<boolean> => {
    // Swapping keeps the turn, so it must not extend the clock.
    const deadline = state.turn === m.state.turn && state.last?.type === 'swap' ? m.deadline : newDeadline();
    return rpc('mp_commit', {
      p_id: m.id, p_version: m.version, p_state: state, p_views: views(state),
      p_deadline: deadline, p_winner: state.over ? state.winner : null,
    });
  };
  const load = async (id: unknown): Promise<{ m: MatchRow; seat: Player }> => {
    const m: MatchRow | null = typeof id === 'string' ? await rpc('mp_load', { p_id: id }) : null;
    if (!m || (m.p0 !== user.id && m.p1 !== user.id)) throw new UserError('Match not found.');
    if (m.status !== 'active') throw new UserError('This match is over.');
    return { m, seat: m.p0 === user.id ? 0 : 1 };
  };

  const venue = (id: string = VENUES[0].id): string => {
    if (!VENUES.some((v) => v.id === id)) throw new UserError('Unknown venue.');
    return id;
  };
  const findRoom = async (code: unknown) => {
    if (!/^\d{4}$/.test(String(code))) throw new UserError('Room codes are 4 digits.');
    const room = await rpc('mp_find_room', { p_code: String(code) });
    if (!room) throw new UserError('No open room has that code.');
    if (room.p0 === user.id) throw new UserError('That is your own room. Share the code with a friend.');
    return room;
  };

  switch (req.op) {
    case 'create':
      return rpc('mp_create_room', { p_uid: user.id, p_venue: venue(req.venue) });

    // Lets a player see what a room costs before joining it.
    case 'find': {
      const room = await findRoom(req.code);
      return { venue: room.venue, host: room.host };
    }

    case 'join': {
      const room = await findRoom(req.code);
      if (!(await start(room.id))) throw new UserError('That room just filled up.');
      return { matchId: room.id };
    }

    case 'queue': {
      if (user.isGuest) throw new UserError('Sign in to play ranked.');
      const { active, candidate } = await rpc('mp_queue', { p_uid: user.id, p_venue: venue(req.venue) });
      if (active) {
        const { m } = await load(active);
        if (!isExpired(m)) return { matchId: active };
        // Both players left. Whoever ran out of time loses, and the next poll queues normally.
        await commit(m, forfeit(m.state, other(m.state.turn)));
        return { matchId: null };
      }
      return { matchId: candidate && (await start(candidate.id)) ? candidate.id : null };
    }

    case 'cancel':
      await rpc('mp_cancel', { p_uid: user.id });
      return {};

    case 'act': {
      const { m, seat } = await load(req.matchId);
      if (!req.action || !['play', 'swap', 'discard'].includes(req.action.type)) throw new UserError('Unknown action.');
      let next: GameState;
      try {
        next = applyAction(m.state, seat, req.action, rng);
      } catch (e) {
        if (e instanceof IllegalMove) throw new UserError(e.message);
        throw e;
      }
      if (!(await commit(m, next))) throw new UserError('The table changed. Try again.');
      return {};
    }

    case 'claim': {
      const { m, seat } = await load(req.matchId);
      if (m.state.turn === seat || !isExpired(m)) throw new UserError('Your opponent still has time.');
      await commit(m, forfeit(m.state, seat));
      return {};
    }

    case 'resign': {
      const { m, seat } = await load(req.matchId);
      if (!(await commit(m, forfeit(m.state, other(seat))))) throw new UserError('The table changed. Try again.');
      return {};
    }

    default:
      throw new UserError('Unknown request.');
  }
}

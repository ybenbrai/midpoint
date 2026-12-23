import {
  BOT_LEVELS, DAILY, HOUSE_BET, IllegalMove, TOURNAMENT, VENUES, applyAction, chooseAction, createGame, earnings, forfeit, missionsFor, newBracket,
  openPairs, other, runnerUp, scoreLine, seatEveryone, today, venueOf, viewFor, withWinner,
  type Action, type Bracket, type Difficulty, type GameState, type Mode, type Player, type PlayerView, type Rng, type Seat,
} from './engine/index.ts';

/** Calls a Postgres function by name. Lets tests run this file against a local database. */
export type Rpc = (name: string, args: Record<string, unknown>) => Promise<any>;

export interface User {
  id: string;
  isGuest: boolean;
}

export type MatchRequest =
  | { op: 'sync' }
  | { op: 'stats' }
  | { op: 'import'; coins: number }
  | { op: 'daily' }
  | { op: 'mission'; id: string }
  | { op: 'gift'; id: string }
  | { op: 'house'; level: Difficulty }
  | { op: 'create'; venue?: string; friend?: string }
  | { op: 'find'; code: string }
  | { op: 'join'; code: string }
  | { op: 'queue'; venue?: string }
  | { op: 'cancel' }
  | { op: 'act'; matchId: string; action: Action }
  | { op: 'claim'; matchId: string }
  | { op: 'resign'; matchId: string }
  | { op: 'abandon' }
  | { op: 'rematch'; matchId: string }
  | { op: 'emote'; matchId: string; emote: number }
  | { op: 'befriend'; code?: string; matchId?: string }
  | { op: 'answer'; id: string; yes: boolean }
  | { op: 'tour_join' }
  | { op: 'tour'; id: string }
  | { op: 'tour_leave' };

/** An error whose message is safe and useful to show to the player. */
export class UserError extends Error {}

export const TURN_SECONDS = 60;
export const EMOTES = 8;
const CLAIM_GRACE_MS = 3_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

interface MatchRow {
  id: string;
  mode: Mode;
  status: string;
  p0: string;
  /** Null when the opponent is the House or a bot. */
  p1: string | null;
  level: Difficulty | null;
  state: GameState;
  version: number;
  deadline: string | null;
}
interface TourRow {
  id: string;
  status: 'filling' | 'playing' | 'done';
  entry: number;
  seats: Seat[];
  bracket: Bracket | null;
  version: number;
  age: number;
  matches: Record<string, { id: string; status: string; winner: Player | null; p0: string; p1: string | null }>;
}
/** What a player sees of a tournament. Nobody is given another player's id. */
export interface TourView {
  id: string;
  status: TourRow['status'];
  seats: { name: string; avatar: string; bot: boolean; you: boolean }[];
  bracket: Bracket | null;
  /** The match this player has to play now. */
  matchId: string | null;
  startsIn: number;
}

const newDeadline = () => new Date(Date.now() + TURN_SECONDS * 1000).toISOString();
const views = (s: GameState) => [viewFor(s, 0), viewFor(s, 1)];
const isExpired = (m: MatchRow) => m.deadline !== null && Date.now() > Date.parse(m.deadline) + CLAIM_GRACE_MS;

/** Plays the computer's side until it is the player's turn. Returns every step, so the app can show them one by one. */
function letHousePlay(state: GameState, level: Difficulty, rng: Rng): GameState[] {
  const steps: GameState[] = [];
  let s = state;
  while (!s.over && s.turn === 1) {
    s = applyAction(s, 1, chooseAction(viewFor(s, 1), level, rng), rng);
    steps.push(s);
  }
  return steps;
}

/** Calls a minute. Room and friend codes are short, so guessing them has to be slow. */
const LIMITS: Record<string, [kind: string, max: number]> = { find: ['code', 12], join: ['code', 12], befriend: ['code', 12], house: ['start', 20], create: ['start', 20], tour_join: ['start', 20] };
/** Stops anyone who sends far more requests than the game does. */
export async function gate(rpc: Rpc, userId: string, op: unknown): Promise<void> {
  const own = Object.hasOwn(LIMITS, String(op)) ? LIMITS[String(op)] : undefined;
  for (const [kind, max] of [['all', 240] as const, ...(own ? [own] : [])]) {
    if ((await rpc('mp_gate', { p_uid: userId, p_kind: kind, p_max: max })) === false) throw new UserError('Too many tries. Wait a few minutes.');
  }
}

/** Gets a player out of everything before their account goes, so opponents win and nobody's bet disappears. True if someone was still playing them. */
export async function closeAccount(rpc: Rpc, rng: Rng, user: User): Promise<boolean> {
  if (await rpc('ad_is_admin', { p_uid: user.id })) throw new UserError('Admin accounts can\'t be deleted from the game.');
  let playing = false;
  // Again if the opponent moved at the same moment.
  for (let i = 0; i < 3; i++) {
    const active: string[] = await rpc('mp_active', { p_uid: user.id });
    if (active.length === 0) break;
    for (const id of active) playing ||= (await rpc('mp_load', { p_id: id })).p1 !== null;
    await handle(rpc, rng, user, { op: 'abandon' });
  }
  await handle(rpc, rng, user, { op: 'cancel' });
  await handle(rpc, rng, user, { op: 'tour_leave' });
  return playing;
}

export async function handle(rpc: Rpc, rng: Rng, user: User, req: MatchRequest): Promise<Record<string, unknown>> {
  const start = async (id: string, bet: number): Promise<string> => {
    const state = createGame(rng);
    return rpc('mp_start', { p_id: id, p_uid: user.id, p_state: state, p_views: views(state), p_deadline: newDeadline(), p_bet: bet });
  };
  const commit = async (m: MatchRow, state: GameState): Promise<boolean> => {
    // Swapping keeps the turn, so it must not extend the clock.
    const deadline = m.mode === 'house' ? null : state.turn === m.state.turn && state.last?.type === 'swap' ? m.deadline : newDeadline();
    const result = (seat: Player) => ({ ...earnings(state, seat, m.mode, m.level), ...scoreLine(state, seat) });
    return rpc('mp_commit', {
      p_id: m.id, p_version: m.version, p_state: state, p_views: views(state),
      p_deadline: deadline, p_winner: state.over ? state.winner : null, p_results: state.over ? [result(0), m.p1 ? result(1) : null] : null,
    });
  };
  const load = async (id: unknown): Promise<{ m: MatchRow; seat: Player }> => {
    const m: MatchRow | null = typeof id === 'string' && UUID.test(id) ? await rpc('mp_load', { p_id: id }) : null;
    if (!m || (m.p0 !== user.id && m.p1 !== user.id)) throw new UserError('Match not found.');
    if (m.status !== 'active') throw new UserError('This match is over.');
    return { m, seat: m.p0 === user.id ? 0 : 1 };
  };
  /** Starts a match against a computer player. Null if the player can't pay or it was already started. */
  const openSolo = async (match: Record<string, unknown>, level: Difficulty) => {
    const first = createGame(rng);
    const steps = [first, ...letHousePlay(first, level, rng)];
    const state = steps.at(-1)!;
    const id: string | null = await rpc('mp_open', { p_match: { ...match, level }, p_state: state, p_views: views(state), p_deadline: match.mode === 'house' ? null : newDeadline() });
    return id && { id, views: steps.map((s) => viewFor(s, 0)) };
  };
  /** A player who leaves has lost, however they left. */
  const abandon = async () => {
    for (const id of (await rpc('mp_active', { p_uid: user.id })) as string[]) {
      const { m, seat } = await load(id);
      await commit(m, forfeit(m.state, other(seat)));
    }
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
  const sync = () => rpc('mp_sync', { p_uid: user.id });

  /** Moves a tournament along: fills it, starts matches that are ready, and passes winners on. Any player asking does this for everyone. */
  const tick = async (id: string): Promise<TourRow | null> => {
    for (let guard = 0; guard < 12; guard++) {
      const t: TourRow | null = await rpc('mp_tour_load', { p_id: id });
      if (!t || t.status === 'done') return t;
      const save = (status: string, seats: Seat[], bracket: Bracket, prizes: { id: string; coins: number }[] = []) =>
        rpc('mp_tour_save', { p_id: id, p_version: t.version, p_status: status, p_seats: seats, p_bracket: bracket, p_prizes: prizes });
      if (t.status === 'filling') {
        if (t.seats.length === 0 || (t.seats.length < TOURNAMENT.seats && t.age < TOURNAMENT.fillSeconds)) return t;
        await save('playing', seatEveryone(t.seats, rng), newBracket());
        continue;
      }
      let bracket = t.bracket!;
      let opened = false;
      for (const { round, pair, x, y } of openPairs(bracket)) {
        const [a, b] = [t.seats[x]!, t.seats[y]!];
        const spot = `${round}-${pair}`, played = t.matches[spot];
        if (!a.id && !b.id) bracket = withWinner(bracket, round, pair, rng() < 0.5 ? x : y);
        else if (!played) {
          opened = true;
          if (a.id && b.id) {
            const state = createGame(rng);
            await rpc('mp_open', { p_match: { mode: 'tournament', p0: a.id, p1: b.id, tournament: id, spot, bet: 0 }, p_state: state, p_views: views(state), p_deadline: newDeadline() });
          } else {
            const bot = a.id ? b : a;
            await openSolo({ mode: 'tournament', p0: a.id ?? b.id, tournament: id, spot, bet: 0, bot: { name: bot.name, avatar: bot.avatar, cardBack: 'house', bot: true } }, BOT_LEVELS[round]!);
          }
        } else if (played.status === 'finished') {
          const winner = played.winner === 0 ? played.p0 : played.p1;
          bracket = withWinner(bracket, round, pair, (a.id ?? null) === winner ? x : y);
        } else {
          // Whoever lets the clock run out is gone, so the others don't have to wait for them.
          const m: MatchRow = await rpc('mp_load', { p_id: played.id });
          if (m.status === 'active' && isExpired(m)) { await commit(m, forfeit(m.state, other(m.state.turn))); opened = true; }
        }
      }
      if (bracket !== t.bracket) {
        const champion = bracket[3]![0] ?? null;
        const prizes = champion === null ? [] : [champion, runnerUp(bracket)!].flatMap((seat, i) => (t.seats[seat]!.id ? [{ id: t.seats[seat]!.id!, coins: TOURNAMENT.prizes[i]! }] : []));
        await save(champion === null ? 'playing' : 'done', t.seats, bracket, prizes);
      } else if (!opened) return t;
    }
    return rpc('mp_tour_load', { p_id: id });
  };
  const showTour = (t: TourRow): TourView => ({
    id: t.id, status: t.status, bracket: t.bracket, startsIn: Math.max(0, Math.ceil(TOURNAMENT.fillSeconds - t.age)),
    seats: t.seats.map((s) => ({ name: s.name, avatar: s.avatar, bot: !s.id, you: s.id === user.id })),
    matchId: Object.values(t.matches).find((m) => m.status === 'active' && (m.p0 === user.id || m.p1 === user.id))?.id ?? null,
  });

  if (['house', 'create', 'join', 'queue', 'tour_join', 'rematch', 'emote', 'befriend'].includes(req.op) && (await rpc('mp_banned', { p_uid: user.id }))) {
    throw new UserError('This account has been blocked.');
  }

  switch (req.op) {
    case 'sync':
      return sync();

    case 'stats':
      return rpc('mp_stats', { p_uid: user.id });

    case 'import': {
      const coins = Math.floor(Number(req.coins));
      if (!user.isGuest && coins >= 0 && coins < 1e15) await rpc('mp_import', { p_uid: user.id, p_coins: coins });
      return sync();
    }

    case 'daily': {
      const got = await rpc('mp_daily', { p_uid: user.id, p_rewards: `{${DAILY}}` });
      if (!got) throw new UserError('You already collected today\'s reward.');
      return got;
    }

    case 'mission': {
      const mission = missionsFor(today()).find((m) => m.id === req.id);
      if (!mission) throw new UserError('That mission has ended.');
      const got = await rpc('mp_claim', { p_uid: user.id, p_mission: mission.id, p_counter: mission.counter, p_goal: mission.goal, p_coins: mission.coins, p_xp: mission.xp });
      if (!got) throw new UserError('That mission isn\'t finished yet.');
      return got;
    }

    case 'gift': {
      const got = UUID.test(String(req.id)) ? await rpc('mp_gift', { p_uid: user.id, p_event: req.id }) : null;
      if (!got) throw new UserError('This gift has already been collected, or the event is over.');
      return got;
    }

    case 'house': {
      const bet = Object.hasOwn(HOUSE_BET, String(req.level)) ? HOUSE_BET[req.level] : 0;
      if (!bet) throw new UserError('Unknown level.');
      await abandon();
      const opened = await openSolo({ mode: 'house', p0: user.id, bet, bot: { name: `The House (${req.level})`, avatar: 'house', cardBack: 'house', bot: true } }, req.level);
      if (!opened) throw new UserError('You don\'t have enough coins for this level.');
      return { matchId: opened.id, views: opened.views };
    }

    case 'create': {
      const v = venueOf(venue(req.venue));
      if ((await sync()).coins < v.entry) throw new UserError('You don\'t have enough coins for this venue.');
      const room = await rpc('mp_create_room', { p_uid: user.id, p_venue: v.id });
      if (req.friend && UUID.test(req.friend)) await rpc('mp_invite', { p_id: room.id, p_uid: user.id, p_friend: req.friend });
      return room;
    }

    // Lets a player see what a room costs before joining it.
    case 'find': {
      const room = await findRoom(req.code);
      return { venue: room.venue, host: room.host };
    }

    case 'join': {
      const room = await findRoom(req.code);
      const began = await start(room.id, venueOf(room.venue).entry);
      if (began === 'short') throw new UserError('You don\'t have enough coins for this room.');
      if (began === 'host short') throw new UserError('Your friend can\'t pay the entry any more, so the room closed.');
      if (began !== 'ok') throw new UserError('That room just filled up.');
      return { matchId: room.id };
    }

    case 'queue': {
      if (user.isGuest) throw new UserError('Sign in to play ranked.');
      const v = venueOf(venue(req.venue));
      const { active, candidate } = await rpc('mp_queue', { p_uid: user.id, p_venue: v.id });
      if (active) {
        const { m } = await load(active);
        if (!isExpired(m)) return { matchId: active };
        // Both players left. Whoever ran out of time loses, and the next poll queues normally.
        await commit(m, forfeit(m.state, other(m.state.turn)));
        return { matchId: null };
      }
      if (!candidate) {
        if ((await sync()).coins >= v.entry) return { matchId: null };
        await rpc('mp_cancel', { p_uid: user.id });
        throw new UserError('You don\'t have enough coins for this venue.');
      }
      const began = await start(candidate.id, v.entry);
      if (began === 'short') {
        await rpc('mp_cancel', { p_uid: user.id });
        throw new UserError('You don\'t have enough coins for this venue.');
      }
      return { matchId: began === 'ok' ? candidate.id : null };
    }

    case 'cancel':
      await rpc('mp_cancel', { p_uid: user.id });
      return {};

    case 'act': {
      const { m, seat } = await load(req.matchId);
      if (!req.action || !['play', 'swap', 'discard'].includes(req.action.type)) throw new UserError('Unknown action.');
      let steps: GameState[];
      try {
        const mine = applyAction(m.state, seat, req.action, rng);
        steps = [mine, ...(m.p1 ? [] : letHousePlay(mine, m.level ?? 'medium', rng))];
      } catch (e) {
        if (e instanceof IllegalMove) throw new UserError(e.message);
        throw e;
      }
      if (!(await commit(m, steps.at(-1)!))) throw new UserError('The table changed. Try again.');
      return m.p1 ? {} : { views: steps.map((s): PlayerView => viewFor(s, 0)) };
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

    case 'abandon':
      await abandon();
      return {};

    case 'rematch': {
      if (!UUID.test(String(req.matchId))) throw new UserError('Match not found.');
      const state = createGame(rng);
      const r = await rpc('mp_rematch', { p_id: req.matchId, p_uid: user.id, p_state: state, p_views: views(state), p_deadline: newDeadline() });
      if (r.gone) throw new UserError('It\'s too late for a rematch.');
      if (r.short) throw new UserError('One of you doesn\'t have enough coins for a rematch.');
      return { matchId: r.matchId ?? null };
    }

    case 'emote':
      if (!UUID.test(String(req.matchId)) || !Number.isInteger(req.emote) || req.emote < 0 || req.emote >= EMOTES) throw new UserError('Unknown emote.');
      await rpc('mp_emote', { p_id: req.matchId, p_uid: user.id, p_emote: req.emote });
      return {};

    case 'befriend': {
      const byMatch = req.matchId && UUID.test(req.matchId) ? req.matchId : null;
      const name = await rpc('mp_befriend', { p_uid: user.id, p_code: String(req.code ?? '').slice(0, 20), p_match: byMatch });
      if (!name) throw new UserError(byMatch ? 'Could not add this player.' : 'No player has that friend code.');
      return { name };
    }

    case 'answer':
      if (!UUID.test(String(req.id))) throw new UserError('Unknown player.');
      await rpc('mp_answer', { p_uid: user.id, p_other: req.id, p_yes: req.yes === true });
      return {};

    case 'tour_join': {
      const id = await rpc('mp_tour_join', { p_uid: user.id, p_entry: TOURNAMENT.entry, p_seats: TOURNAMENT.seats, p_seconds: TOURNAMENT.fillSeconds });
      if (!id) throw new UserError('You don\'t have enough coins for the tournament.');
      return { ...showTour((await tick(id))!) };
    }

    case 'tour': {
      const t = UUID.test(String(req.id)) ? await tick(req.id) : null;
      if (!t || !t.seats.some((s) => s.id === user.id)) throw new UserError('Tournament not found.');
      return { ...showTour(t) };
    }

    case 'tour_leave':
      await abandon();
      await rpc('mp_tour_leave', { p_uid: user.id });
      return {};

    default:
      throw new UserError('Unknown request.');
  }
}

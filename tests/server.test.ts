import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { closeAccount, gate, handle, type MatchRequest, type Rpc } from '../supabase/functions/_shared/service.ts';
import { totalsOf } from '@/game/totals';
import type { PlayerView } from '@engine';
import { chooseAction, levelAt, missionsFor, rankAt, today, xpAt, TOURNAMENT } from '@engine';

const db = new PGlite();
const [A, B, C, D] = [1, 2, 3, 4].map((n) => `00000000-0000-0000-0000-00000000000${n}`) as [string, string, string, string];

const rpc: Rpc = async (name, args) => {
  const keys = Object.keys(args);
  const values = Object.values(args).map((v) => (Array.isArray(v) && typeof v[0] === 'number' ? v : v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
  const { rows } = await db.query<{ r: unknown }>(
    `select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, values);
  return rows[0]?.r ?? null;
};
const send = (id: string, req: MatchRequest, isGuest = false) => handle(rpc, Math.random, { id, isGuest }, req) as Promise<any>;
const view = async (match: string, user: string) =>
  (await db.query<{ view: PlayerView }>('select view from match_views where match_id=$1 and user_id=$2', [match, user])).rows[0]!.view;

/** Runs SQL the way a signed-in browser client would. */
async function asUser<T>(id: string, sql: string) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role authenticated; set local request.uid = '${id}'`);
    return (await tx.query<T>(sql)).rows;
  });
}

beforeAll(async () => {
  await db.exec(readFileSync('tests/supabase-stub.sql', 'utf8'));
  for (const file of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  for (const [id, name] of [[A, 'Ada'], [B, 'Bo'], [C, 'A name that is far too long to fit'], [D, '']])
    await db.query('insert into auth.users values ($1, $2)', [id, JSON.stringify({ name })]);
  await db.query('update profiles set coins = 100000000');
});

async function playOut(match: string, players: [string, string]) {
  for (let i = 0; i < 500; i++) {
    const v = await view(match, players[0]);
    const w = await view(match, players[1]);
    // Both players must always see the same open hands, and never the deck.
    expect([v.opponentHand, w.opponentHand]).toEqual([w.hand, v.hand]);
    expect(v).not.toHaveProperty('deck');
    if (v.over) return v;
    const mover = players[v.turn];
    await send(mover, { op: 'act', matchId: match, action: chooseAction(await view(match, mover), 'medium', Math.random) });
  }
  throw new Error('match did not end');
}

it('creates profiles with usable names', async () => {
  const { rows } = await db.query<{ name: string }>('select name from profiles order by id');
  expect(rows.map((r) => r.name)).toEqual(['Ada', 'Bo', 'A name that is far t', 'Player 0000']);
});

it('replaces offensive and invisible names, and leaves ordinary ones alone', async () => {
  const rename = async (name: string) => {
    await asUser(A, `update profiles set name = '${name}' where id = '${A}'`);
    return (await db.query<{ name: string }>('select name from profiles where id=$1', [A])).rows[0]!.name;
  };
  for (const bad of ['Sh1tty', 'f u c k', 'The House', 'ADMIN', 'xX_Hitler_Xx', '\u200b\u200b']) expect(await rename(bad), bad).toBe('Player 0000');
  for (const good of ['Dickens', 'Grape', 'Zoë', '李雷', 'Player 7', 'Housemate', 'Ada']) expect(await rename(good)).toBe(good);
});

describe('private rooms', () => {
  it('plays a full match by code without touching ELO', async () => {
    const { id, code } = await send(A, { op: 'create' }, true);
    expect(code).toMatch(/^\d{4}$/);
    await expect(send(A, { op: 'join', code })).rejects.toThrow('your own room');
    expect(await send(B, { op: 'join', code }, true)).toEqual({ matchId: id });
    await expect(send(C, { op: 'join', code })).rejects.toThrow('No open room');
    await expect(send(C, { op: 'act', matchId: id, action: { type: 'discard' } })).rejects.toThrow('not found');
    const waiting = (await view(id, A)).turn === 0 ? B : A;
    await expect(send(waiting, { op: 'act', matchId: id, action: { type: 'discard' } })).rejects.toThrow('not your turn');
    await playOut(id, [A, B]);
    const { rows } = await db.query<{ elo: number }>('select elo from profiles where id in ($1,$2)', [A, B]);
    expect(rows.map((r) => r.elo)).toEqual([1000, 1000]);
  });
});

it('shows what a room costs before anyone joins', async () => {
  const { code } = await send(A, { op: 'create', venue: 'circuit' });
  expect(await send(B, { op: 'find', code })).toEqual({ venue: 'circuit', host: 'Ada' });
  await expect(send(A, { op: 'find', code })).rejects.toThrow('your own room');
  await send(A, { op: 'cancel' });
  await expect(send(B, { op: 'find', code })).rejects.toThrow('No open room');
});

it('lets players report only someone they played', async () => {
  const { id, code } = await send(A, { op: 'create' });
  await send(B, { op: 'join', code });
  for (const user of [A, A, C]) await asUser(user, `select report_opponent('${id}')`);
  expect((await db.query('select reporter, reported, name from reports')).rows).toEqual([{ reporter: A, reported: B, name: 'Bo' }]);
  await expect(asUser(A, 'select * from reports')).rejects.toThrow('permission denied');
  await send(A, { op: 'resign', matchId: id });
});

describe('ranked', () => {
  it('pairs two players, applies ELO once, and refuses guests', async () => {
    await expect(send(A, { op: 'queue' }, true)).rejects.toThrow('Sign in');
    expect(await send(A, { op: 'queue' })).toEqual({ matchId: null });
    const { matchId } = await send(B, { op: 'queue' });
    expect(matchId).toBeTruthy();
    expect(await send(A, { op: 'queue' })).toEqual({ matchId });
    const v = await playOut(matchId, [A, B]);
    const { rows } = await db.query<any>('select elo, ranked_wins w, ranked_losses l from profiles where id in ($1,$2) order by id', [A, B]);
    expect(rows[v.winner!]).toEqual({ elo: 1016, w: 1, l: 0 });
    expect(rows[1 - v.winner!]).toEqual({ elo: 1000, w: 0, l: 1 }) // a loss is free in Wood;
  });

  it('matches only players in the same venue, at that venue\'s table', async () => {
    expect(await send(C, { op: 'queue', venue: 'lotus' })).toEqual({ matchId: null });
    expect(await send(D, { op: 'queue', venue: 'midnight' })).toEqual({ matchId: null });
    // D moves on to where C is waiting.
    const { matchId } = await send(D, { op: 'queue', venue: 'lotus' });
    const { rows } = await db.query('select venue, tabletop from match_views where match_id = $1', [matchId]);
    expect(rows).toEqual([{ venue: 'lotus', tabletop: 'lotus' }, { venue: 'lotus', tabletop: 'lotus' }]);
    await send(C, { op: 'resign', matchId });
    await expect(send(C, { op: 'queue', venue: 'nowhere' })).rejects.toThrow('Unknown venue');
  });

  it('only lets a win be claimed after the clock runs out', async () => {
    await send(C, { op: 'queue' });
    const { matchId } = await send(D, { op: 'queue' });
    const players = [C, D] as const;
    const v = await view(matchId, C);
    const waiter = players[v.turn === 0 ? 1 : 0];
    await expect(send(waiter, { op: 'claim', matchId })).rejects.toThrow('still has time');
    await db.query(`update matches set deadline = now() - interval '1 minute' where id = $1`, [matchId]);
    await expect(send(players[v.turn], { op: 'claim', matchId })).rejects.toThrow('still has time');
    await send(waiter, { op: 'claim', matchId });
    expect(await view(matchId, C)).toMatchObject({ over: true, winner: v.turn === 0 ? 1 : 0 });
  });

  it('rejects a commit based on an old version', async () => {
    const { id, code } = await send(A, { op: 'create' });
    await send(B, { op: 'join', code });
    const m = await rpc('mp_load', { p_id: id });
    const args = { p_id: id, p_version: m.version, p_state: m.state, p_views: [{}, {}], p_deadline: null, p_winner: null };
    expect([await rpc('mp_commit', args), await rpc('mp_commit', args)]).toEqual([true, false]);
  });
});

describe('what a client can reach directly', () => {
  it('sees only its own view, never the full state', async () => {
    const rows = await asUser<{ user_id: string }>(A, 'select user_id from match_views');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.user_id === A)).toBe(true);
    await expect(asUser(A, 'select state from matches')).rejects.toThrow('permission denied');
  });
  it('cannot change ELO, other profiles, or call server functions', async () => {
    await expect(asUser(A, `update profiles set elo = 3000 where id = '${A}'`)).rejects.toThrow('permission denied');
    await asUser(A, `update profiles set name = 'Hacked'`);
    const { rows } = await db.query<{ name: string }>(`select name from profiles where name = 'Hacked'`);
    expect(rows).toHaveLength(1);
    await expect(asUser(A, `select mp_cancel('${B}')`)).rejects.toThrow('permission denied');
  });
  it('cannot touch coins, read private columns or write history', async () => {
    await expect(asUser(A, `update profiles set coins = 1000000 where id = '${A}'`)).rejects.toThrow('permission denied');
    await expect(asUser(A, 'select coins from profiles')).rejects.toThrow('permission denied');
    await expect(asUser(A, 'select friend_code from profiles')).rejects.toThrow('permission denied');
    await expect(asUser(A, `insert into match_history values ('${A}', gen_random_uuid(), 'ai', 'x', true, 1, 0, 0, now())`)).rejects.toThrow('permission denied');
    await expect(asUser(A, `select mp_give('${A}', 5, 5)`)).rejects.toThrow('permission denied');
    await expect(asUser(A, 'select * from friends')).rejects.toThrow('permission denied');
  });
});

describe('card decks, tables and numbers', () => {
  const look = (id: string, deck: string, avatar: string, tabletop: string, numbers: string, flame: string) => asUser(id, `update profiles set deck='${deck}', tabletop='${tabletop}', numbers='${numbers}', flame='${flame}', avatar='${avatar}' where id='${id}'`);
  const seen = async (match: string, user: string) =>
    (await db.query<any>('select deck, tabletop, numbers, opponent from match_views where match_id=$1 and user_id=$2', [match, user])).rows[0]!;

  it("both players get the host's deck and numbers, and the room's venue, and they stay put if the host changes them mid-match", async () => {
    await look(C, 'ember', 'frost-12', 'midnight', 'crystal', '#7c33eb');
    await look(D, 'jade', 'neon-11', 'lotus', 'petal', '#6af09c');
    const { code } = await send(C, { op: 'create', venue: 'hive' });
    const { matchId } = await send(D, { op: 'join', code });
    await look(C, 'neon', 'frost-12', 'circuit', 'visor', '#ff332b');
    const mover = [C, D][(await view(matchId, C)).turn]!;
    await send(mover, { op: 'act', matchId, action: { type: 'discard' } });
    const [c, d] = [await seen(matchId, C), await seen(matchId, D)];
    expect([c.deck, d.deck]).toEqual(['ember', 'ember']);
    expect([c.tabletop, d.tabletop]).toEqual(['hive', 'hive']);
    expect([c.numbers, d.numbers]).toEqual(['crystal', 'crystal']);
    expect([c.opponent.flame, d.opponent.flame]).toEqual(['#6af09c', '#7c33eb']);
    expect([c.opponent.avatar, d.opponent.avatar]).toEqual(['neon-11', 'frost-12']);
    await send(C, { op: 'resign', matchId });
  });
  it('falls back to defaults for players who never chose', async () => {
    await db.query('update profiles set deck=null, tabletop=null, numbers=null, flame=null, avatar=null where id in ($1,$2)', [C, D]);
    const { code } = await send(C, { op: 'create' });
    const { matchId } = await send(D, { op: 'join', code });
    const c = await seen(matchId, C);
    expect([c.deck, c.tabletop, c.numbers, c.opponent.avatar, c.opponent.flame]).toEqual(['classic', 'crimson', 'match', 'helm', null]);
    await send(C, { op: 'resign', matchId });
  });
});

const wallet = async (id: string) => send(id, { op: 'sync' });
const setCoins = (id: string, coins: number) => db.query('update profiles set coins = $2 where id = $1', [id, coins]);

describe('coins', () => {
  it('online, both pay the entry and the winner takes both', async () => {
    await setCoins(A, 3000); await setCoins(B, 5000);
    const { code, id } = await send(A, { op: 'create', venue: 'midnight' });
    await send(B, { op: 'join', code });
    expect([(await wallet(A)).coins, (await wallet(B)).coins]).toEqual([500, 2500]);
    await send(B, { op: 'resign', matchId: id });
    expect((await wallet(B)).coins).toBe(2500);
    expect((await wallet(A)).coins).toBeGreaterThanOrEqual(5500); // plus a bonus if it was a new level
  });
  it('nobody plays with coins they do not have', async () => {
    await setCoins(A, 3000); await setCoins(B, 1000);
    await expect(send(B, { op: 'create', venue: 'midnight' })).rejects.toThrow('enough coins');
    await expect(send(B, { op: 'house', level: 'hard' })).rejects.toThrow('enough coins');
    const { code } = await send(A, { op: 'create', venue: 'midnight' });
    await expect(send(B, { op: 'join', code })).rejects.toThrow('enough coins');
    await setCoins(A, 100); await setCoins(B, 9000);
    await expect(send(B, { op: 'join', code })).rejects.toThrow('friend can\'t pay');
    expect((await wallet(B)).coins).toBe(9000);
    expect((await wallet(A)).coins).toBe(2000); // topped up
  });
  it('imports old coins once, up to a limit', async () => {
    await setCoins(D, 10_000);
    expect((await send(D, { op: 'import', coins: 5_000_000 })).coins).toBe(100_000);
    await setCoins(D, 0);
    expect((await send(D, { op: 'import', coins: 50_000 })).coins).toBe(2000);
  });
});

describe('the House', () => {
  const play = async (id: string, level: 'easy' | 'hard') => {
    await setCoins(id, 20_000);
    const before = (await wallet(id)).xp;
    const first = await send(id, { op: 'house', level });
    let v = first.views.at(-1) as PlayerView;
    for (let i = 0; i < 300 && !v.over; i++) {
      const { views } = await send(id, { op: 'act', matchId: first.matchId, action: chooseAction(v, 'medium', Math.random) });
      expect(views.map((x: PlayerView) => x.seq)).toEqual(views.map((_: unknown, k: number) => v.seq + 1 + k));
      expect(JSON.stringify(views)).not.toContain('"deck":');
      v = views.at(-1);
    }
    const { rows } = await db.query<any>('select result from match_views where match_id = $1', [first.matchId]);
    return { v, result: rows[0].result, w: await wallet(id), before };
  };
  it('plays full matches and pays out', async () => {
    for (let i = 0; i < 4; i++) {
      const { v, result, w, before } = await play(C, 'easy');
      expect(v.over).toBe(true);
      expect(w.coins).toBe(20_000 - 500 + (v.winner === 0 ? 1000 : 0) + Number(result.bonus));
      expect(w.xp - before).toBe((v.winner === 0 ? 20 : 10) + v.midpoints[0] * 3);
    }
    const { rows } = await db.query<any>(`select opponent, mode from match_history where user_id = $1 and mode = 'ai' limit 1`, [C]);
    expect(rows[0]).toEqual({ opponent: 'The House (easy)', mode: 'ai' });
  });
  it('answers fast enough on Hard', async () => {
    const t = performance.now();
    await play(C, 'hard');
    expect(performance.now() - t).toBeLessThan(8000);
  });
  it('counts leaving as a loss, and earns nothing', async () => {
    await setCoins(C, 20_000);
    const { xp } = await wallet(C);
    await send(C, { op: 'house', level: 'hard' });
    await send(C, { op: 'abandon' });
    const w = await wallet(C);
    expect([w.coins, w.xp]).toEqual([15_000, xp]);
    expect(await rpc('mp_active', { p_uid: C })).toEqual([]);
  });
});

describe('daily rewards, missions and levels', () => {
  it('pays once a day and grows with the streak', async () => {
    await setCoins(A, 1000);
    expect((await wallet(A)).dailyReady).toBe(true);
    expect((await send(A, { op: 'daily' })).coins).toBe(500);
    await expect(send(A, { op: 'daily' })).rejects.toThrow('already');
    await db.query(`update profiles set daily_on = daily_on - 1 where id = $1`, [A]);
    expect((await send(A, { op: 'daily' })).coins).toBe(750);
    await db.query(`update profiles set daily_on = daily_on - 3 where id = $1`, [A]);
    expect((await wallet(A)).streak).toBe(0);
    expect((await send(A, { op: 'daily' })).coins).toBe(500);
  });
  it('pays a mission once, and only when it is done', async () => {
    const [m] = missionsFor(today());
    await db.query(`update profiles set counters = '{}', claimed = '{}' where id = $1`, [A]);
    await expect(send(A, { op: 'mission', id: m!.id })).rejects.toThrow('finished');
    await db.query('update profiles set counters = $2 where id = $1', [A, JSON.stringify({ [m!.counter]: m!.goal })]);
    expect((await send(A, { op: 'mission', id: m!.id })).coins).toBe(m!.coins);
    await expect(send(A, { op: 'mission', id: m!.id })).rejects.toThrow('finished');
    await db.query(`update profiles set counters_on = counters_on - 1 where id = $1`, [A]);
    expect(await wallet(A)).toMatchObject({ counters: {}, claimed: [] });
  });
  it('works out levels the same way in the app and the database', async () => {
    for (const xp of [0, 99, 100, 249, 250, 1234, 99_999]) {
      const { rows } = await db.query<{ l: number }>('select level_at($1) l', [xp]);
      expect(levelAt(xp)).toBe(rows[0]!.l);
    }
    for (let l = 1; l < 60; l++) expect([levelAt(xpAt(l)), levelAt(xpAt(l + 1) - 1)]).toEqual([l, l]);
  });
});

describe('friends, emotes and rematches', () => {
  it('makes friends by code, invites them, and only them', async () => {
    const { friendCode } = await wallet(B);
    expect(await send(A, { op: 'befriend', code: friendCode.toLowerCase() })).toEqual({ name: 'Bo' });
    expect((await wallet(B)).social.friends).toMatchObject([{ id: A, state: 'asks' }]);
    await setCoins(A, 5000);
    await send(A, { op: 'create', friend: B });
    expect((await wallet(B)).social.invites).toEqual([]); // not accepted yet
    await send(B, { op: 'answer', id: A, yes: true });
    const { code } = await send(A, { op: 'create', friend: B });
    expect((await wallet(B)).social.invites).toEqual([{ code, venue: 'crimson', from: expect.any(String) }]);
    await send(A, { op: 'cancel' });
    await send(B, { op: 'answer', id: A, yes: false });
    expect((await wallet(A)).social.friends).toEqual([]);
    await expect(send(A, { op: 'befriend', code: 'NOPE' })).rejects.toThrow('No player');
  });
  it('starts a rematch once both ask, and sends emotes to the other player only', async () => {
    await setCoins(A, 5000); await setCoins(B, 5000);
    const { code, id } = await send(A, { op: 'create' });
    await send(B, { op: 'join', code });
    await send(A, { op: 'emote', matchId: id, emote: 3 });
    await send(A, { op: 'emote', matchId: id, emote: 4 }); // too soon
    const emotes = await db.query<any>('select user_id, emote from match_views where match_id = $1 order by user_id', [id]);
    expect(emotes.rows.map((r) => r.emote?.id ?? null)).toEqual([null, 3]);
    await expect(send(A, { op: 'rematch', matchId: id })).rejects.toThrow('too late');
    await send(A, { op: 'resign', matchId: id });
    expect(await send(A, { op: 'rematch', matchId: id })).toEqual({ matchId: null });
    expect((await db.query<any>('select rematch from match_views where match_id = $1 and user_id = $2', [id, B])).rows[0].rematch).toBe(true);
    const { matchId } = await send(B, { op: 'rematch', matchId: id });
    expect(matchId).toBeTruthy();
    expect(await send(A, { op: 'rematch', matchId: id })).toEqual({ matchId });
    await send(B, { op: 'abandon' });
  });
});

it('starts a new season with a reward and a softer rating', async () => {
  await db.query(`update profiles set season = '2026-01', elo = 1300, ranked_wins = 5, coins = 1000 where id = $1`, [A]);
  const w = await wallet(A);
  expect(w).toMatchObject({ elo: 1150, wins: 0, coins: 13_000, lastSeason: { season: '2026-01', elo: 1300, coins: 12_000 } });
  expect((await wallet(A)).coins).toBe(13_000);
});

it('has the same ladder in the database as in the game', async () => {
  for (const elo of [1000, 1089, 1090, 1179, 1180, 1450, 1809, 1810, 1899, 5000]) {
    const { rows } = await db.query<any>('select rank_at($1) rank, rank_prize($1)::int prize', [elo]);
    expect(rows[0]).toEqual({ rank: rankAt(elo).index, prize: rankAt(elo).rank.reward });
  }
  expect([1000, 1029, 1030, 1089, 1090, 1899, 3000].map((e) => `${rankAt(e).rank.name} ${rankAt(e).division}`)).toEqual(['Wood 3', 'Wood 3', 'Wood 2', 'Wood 1', 'Bronze 3', 'Nightmare 1', 'Nightmare 1']);
});

it('takes nothing for a loss in Wood, half in Bronze, and the rest from Silver up', async () => {
  const after = async (elo: number, points: number) => (await db.query<any>('select rating_after_loss($1, $2) r', [elo, points])).rows[0].r;
  expect([await after(1060, 16), await after(1100, 16), await after(1200, 16)]).toEqual([1060, 1092, 1184]);
  await expect(db.query('update profiles set elo = 999 where id = $1', [A])).rejects.toThrow('elo_floor');
});

describe('tournaments', () => {
  const late = (id: string) => db.query(`update tournaments set created_at = now() - interval '1 minute' where id = $1`, [id]);
  it('refunds players who leave before it starts', async () => {
    await setCoins(A, 5000);
    const t = await send(A, { op: 'tour_join' });
    expect(t).toMatchObject({ status: 'filling', seats: [{ you: true, bot: false }] });
    expect((await wallet(A)).coins).toBe(5000 - TOURNAMENT.entry);
    await send(A, { op: 'tour_leave' });
    expect(await wallet(A)).toMatchObject({ coins: 5000, tournament: null });
  });
  it('fills with bots, plays to a winner, and pays the prizes', async () => {
    await setCoins(A, 5000); await setCoins(B, 5000);
    const { id } = await send(A, { op: 'tour_join' });
    expect((await send(B, { op: 'tour_join' })).id).toBe(id);
    await expect(send(C, { op: 'tour', id })).rejects.toThrow('not found');
    await late(id);
    let t = await send(A, { op: 'tour', id });
    expect(t.status).toBe('playing');
    expect([t.seats.length, t.seats.filter((s: any) => s.bot).length, JSON.stringify(t).includes(B)]).toEqual([8, 6, false]);
    const coins = { [A]: (await wallet(A)).coins, [B]: (await wallet(B)).coins };
    for (let round = 0; round < 5 && t.status !== 'done'; round++) {
      for (const p of [A, B]) {
        const { matchId } = await send(p, { op: 'tour', id });
        for (let i = 0; matchId && i < 300; i++) {
          const both = [];
          for (const q of [A, B]) { const r = (await db.query<any>('select view from match_views where match_id=$1 and user_id=$2', [matchId, q])).rows[0]; if (r) both.push([q, r.view]); }
          if (both[0]![1].over) break;
          const [q, v] = both.find(([, x]: any) => x.turn === x.you)! as [string, PlayerView];
          await send(q, { op: 'act', matchId, action: chooseAction(v, 'hard', Math.random) });
        }
      }
      t = await send(A, { op: 'tour', id });
    }
    expect(t.status).toBe('done');
    const [first, second] = [t.bracket[3][0], t.bracket[2].find((s: number) => s !== t.bracket[3][0])].map((s: number) => t.seats[s]);
    const { rows } = await db.query<any>('select status, count(*)::int n from matches where tournament = $1 group by status', [id]);
    expect(rows).toHaveLength(1);
    const gained = (await wallet(A)).coins - coins[A]!;
    if (first.you) expect(gained).toBeGreaterThanOrEqual(10_000);
    else if (second.you) expect(gained).toBeGreaterThanOrEqual(4_000);
    else expect(gained).toBeLessThan(10_000);
  });
  it('gives the seat of a deleted account to a bot', async () => {
    const E = '00000000-0000-0000-0000-000000000005';
    await db.query('insert into auth.users values ($1, $2)', [E, '{"name":"Eve"}']);
    await setCoins(B, 5000);
    await send(B, { op: 'tour_leave' });
    const { id } = await send(B, { op: 'tour_join' });
    await send(E, { op: 'tour_join' });
    await late(id);
    await send(B, { op: 'tour', id });
    await db.query('delete from auth.users where id = $1', [E]);
    const t = await send(B, { op: 'tour', id });
    expect(t.seats.filter((s: any) => !s.bot)).toHaveLength(1);
    expect(t.matchId).toBeTruthy();
    await send(B, { op: 'tour_leave' });
  });
  it('drops a player who stops answering', async () => {
    await setCoins(C, 5000);
    const { id } = await send(C, { op: 'tour_join' });
    await late(id);
    const { matchId } = await send(C, { op: 'tour', id });
    await db.query(`update matches set deadline = now() - interval '1 minute' where id = $1`, [matchId]);
    const t = await send(C, { op: 'tour', id });
    expect([t.status, t.matchId]).toEqual(['done', null]);
  });
});

it('counts every match for the profile, and the longest run of wins', async () => {
  const G = '00000000-0000-0000-0000-0000000000aa';
  await db.query('insert into auth.users values ($1, $2)', [G, '{"name":"Gus"}']);
  expect(await send(G, { op: 'stats' })).toEqual({ wins: 0, losses: 0, midpoints: 0, best: 0, streak: 0 });
  const games = [...'WWLWWWLLW'].map((x) => x === 'W');
  for (const [i, won] of games.entries())
    await db.query(`insert into match_history (user_id, id, mode, opponent, won, my_score, their_score, midpoints, played_at) values ($1, gen_random_uuid(), 'ranked', 'X', $2, $3, 1, 2, now() - make_interval(hours => $4))`, [G, won, 10 + i, 100 - i]);
  expect(await send(G, { op: 'stats' })).toEqual({ wins: 6, losses: 3, midpoints: 18, best: 18, streak: 3 });
  const here = games.map((won, i) => ({ id: `${i}`, mode: 'ranked' as const, opponent: 'X', won, my_score: 10 + i, their_score: 1, midpoints: 2, played_at: '' }));
  expect(totalsOf(here.reverse())).toEqual({ wins: 6, losses: 3, midpoints: 18, best: 18, streak: 3 });
  await expect(asUser(G, `select mp_stats('${A}')`)).rejects.toThrow('permission denied');
});

describe('protection', () => {
  it('slows down anyone guessing codes, and only them', async () => {
    for (let i = 0; i < 12; i++) await gate(rpc, C, 'find');
    await expect(gate(rpc, C, 'join')).rejects.toThrow('Too many tries');
    await gate(rpc, C, 'act'); await gate(rpc, D, 'find');
    await db.query(`update limits set minute = minute - interval '1 minute'`);
    await gate(rpc, C, 'join');
    await gate(rpc, C, 'constructor');
    await expect(asUser(C, 'delete from limits')).rejects.toThrow('permission denied');
    await expect(asUser(C, `select mp_gate('${C}', 'code', 9999)`)).rejects.toThrow('permission denied');
  });
  it('refuses made-up House levels', async () => {
    for (const level of ['constructor', 'toString', '__proto__', '', 5]) await expect(send(C, { op: 'house', level } as any), String(level)).rejects.toThrow('Unknown level');
  });
  it('gives new tables and functions to nobody', async () => {
    await db.exec('create table public.fresh (x int); create function public.fresh_fn() returns int language sql as $$ select 1 $$;');
    await expect(asUser(C, 'select * from fresh')).rejects.toThrow('permission denied');
    await expect(asUser(C, 'select fresh_fn()')).rejects.toThrow('permission denied');
    await db.exec('drop table public.fresh; drop function public.fresh_fn();');
  });
  it('pays the opponent when someone deletes their account in the middle of a match, and leaves nothing behind', async () => {
    const [E, F] = ['00000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000f'];
    for (const [id, name] of [[E, 'Eve'], [F, 'Finn']]) await db.query('insert into auth.users values ($1, $2)', [id, JSON.stringify({ name })]);
    const coins = async () => Number((await db.query<{ coins: string }>('select coins from profiles where id = $1', [F])).rows[0]!.coins);
    const before = await coins();
    const { code, id } = await send(E!, { op: 'create' });
    await send(F!, { op: 'join', code });
    const { rows: [m] } = await db.query<{ bet: string }>('select bet from matches where id = $1', [id]);
    expect(await coins()).toBe(before - Number(m!.bet));
    expect(await closeAccount(rpc, Math.random, { id: E!, isGuest: false })).toBe(true);
    expect((await db.query<any>('select status, winner from matches where id = $1', [id])).rows[0]).toEqual({ status: 'finished', winner: 1 });
    expect(await coins()).toBeGreaterThanOrEqual(before + Number(m!.bet));
    await db.query('delete from auth.users where id = $1', [E]);
    for (const [table, column] of [['profiles', 'id'], ['matches', 'p0'], ['match_views', 'user_id'], ['match_history', 'user_id'], ['limits', 'user_id']])
      expect((await db.query(`select 1 from ${table} where ${column} = $1`, [E])).rows, table).toHaveLength(0);
    await db.query('insert into admins values ($1)', [F]);
    await expect(closeAccount(rpc, Math.random, { id: F!, isGuest: false })).rejects.toThrow('Admin accounts');
  });
});

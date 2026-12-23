import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { handle, type MatchRequest, type Rpc } from '../supabase/functions/_shared/service.ts';
import type { PlayerView } from '@engine';
import { chooseAction } from '@/game/ai';

const db = new PGlite();
const [A, B, C, D] = [1, 2, 3, 4].map((n) => `00000000-0000-0000-0000-00000000000${n}`) as [string, string, string, string];

const rpc: Rpc = async (name, args) => {
  const keys = Object.keys(args);
  const values = Object.values(args).map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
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
    await send(mover, { op: 'act', matchId: match, action: chooseAction(await view(match, mover), 'medium') });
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
    expect(rows[1 - v.winner!]).toEqual({ elo: 984, w: 0, l: 1 });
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
  it('can only add history for itself', async () => {
    const add = (who: string) => asUser(A, `insert into match_history values ('${who}', gen_random_uuid(), 'ai', 'x', true, 1, 0, 0, now())`);
    await add(A);
    await expect(add(B)).rejects.toThrow('row-level security');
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

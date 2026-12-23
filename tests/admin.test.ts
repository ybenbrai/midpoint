import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { handleAdmin, type AdminRequest } from '../supabase/functions/_shared/admin.ts';
import { skippedCode } from '../supabase/functions/_shared/serve.ts';
import { handle, type Rpc } from '../supabase/functions/_shared/service.ts';

const db = new PGlite();
const [BOSS, ANN, BEN] = [1, 2, 3].map((n) => `00000000-0000-0000-0000-00000000000${n}`) as [string, string, string];
const rpc: Rpc = async (name, args) => {
  const keys = Object.keys(args);
  const values = Object.values(args).map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
  return (await db.query<{ r: unknown }>(`select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, values)).rows[0]?.r ?? null;
};
const admin = (req: AdminRequest, who = BOSS) => handleAdmin(rpc, who, req) as Promise<any>;
const play = (who: string, req: any) => handle(rpc, Math.random, { id: who, isGuest: false }, req) as Promise<any>;
const as = (role: 'anon' | 'authenticated', uid: string | null, sql: string) => db.transaction(async (tx) => {
  await tx.exec(`set local role ${role}; ${uid ? `set local request.uid = '${uid}'` : ''}`);
  return (await tx.query<any>(sql)).rows;
});
const beat = (visit: string, uid: string | null, visible = true) =>
  as(uid ? 'authenticated' : 'anon', uid, `select track_visit('${visit}', ${visible}, 'web', 'phone', 'fr-FR', '1.0.0')`);
const wait = (seconds: number) => db.query(`update visits set last_at = last_at - make_interval(secs => $1)`, [seconds]);

beforeAll(async () => {
  await db.exec(readFileSync('tests/supabase-stub.sql', 'utf8'));
  await db.exec(`create or replace function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.uid', true), '')::uuid $$`);
  for (const file of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  for (const [id, name] of [[BOSS, 'Boss'], [ANN, 'Ann'], [BEN, 'Ben']]) await db.query('insert into auth.users values ($1, $2, $3)', [id, JSON.stringify({ name }), `${name}@example.com`]);
  await db.query('insert into admins values ($1)', [BOSS]);
});

describe('who gets in', () => {
  it('refuses everyone who is not an admin, for every request', async () => {
    for (const op of ['overview', 'players', 'player', 'change', 'matches', 'events', 'save_event', 'delete_event', 'reports', 'handle_report', 'log'])
      await expect(admin({ op, id: ANN, coins: 5 } as any, ANN)).rejects.toThrow('not an admin');
  });
  it('keeps its tables and functions out of reach of players', async () => {
    for (const sql of ['select * from admins', 'select * from visits', 'select * from admin_log', 'select * from events', `insert into admins values ('${ANN}')`,
      `select ad_is_admin('${ANN}')`, 'select ad_overview(7)', `select ad_players('', '', 0)`, `select mp_gift('${ANN}', gen_random_uuid())`, `update profiles set banned_at = null where id = '${ANN}'`])
      for (const role of ['anon', 'authenticated'] as const) await expect(as(role, ANN, sql), `${role}: ${sql}`).rejects.toThrow('permission denied');
  });
});

it('notices a login that skipped the code from the phone', () => {
  const token = (aal: string) => `x.${Buffer.from(JSON.stringify({ aal, name: 'ÿþ?>' })).toString('base64url')}.x`;
  expect(skippedCode(token('aal1'))).toBe(false);
  expect(skippedCode(token('aal1'), [{ status: 'unverified' }])).toBe(false);
  expect(skippedCode(token('aal1'), [{ status: 'verified' }])).toBe(true);
  expect(skippedCode(token('aal2'), [{ status: 'verified' }])).toBe(false);
});

describe('visits and time', () => {
  const [v1, v2] = ['10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002'];
  it('adds up time on screen only, and links the visit once the player is known', async () => {
    await beat(v1, null);
    await wait(30); await beat(v1, null);
    await wait(30); await beat(v1, ANN);
    await wait(600); await beat(v1, ANN, false); // in the background
    await wait(9000); await beat(v1, ANN); // a sleeping laptop counts for no more than one beat
    const { rows } = await db.query<any>('select user_id, seconds, language from visits where id = $1', [v1]);
    expect(rows[0]).toEqual({ user_id: ANN, seconds: 105, language: 'fr' });
  });
  it('ignores someone else using the same visit, and floods', async () => {
    await wait(30); await beat(v1, BEN);
    expect((await db.query<any>('select user_id, seconds from visits where id = $1', [v1])).rows[0]).toEqual({ user_id: ANN, seconds: 105 });
    await db.query(`insert into visits (id, platform, device, language, version) select gen_random_uuid(), 'web', 'phone', 'en', '1' from generate_series(1, 299)`);
    await beat(v2, null);
    expect((await db.query('select 1 from visits where id = $1', [v2])).rows).toHaveLength(0);
    await db.query('delete from visits where user_id is null');
  });
  it('shows up in the dashboard and on the player', async () => {
    const { matchId } = await play(ANN, { op: 'house', level: 'easy' });
    await db.query(`update matches set created_at = now() - interval '4 minutes' where id = $1`, [matchId]);
    expect((await admin({ op: 'matches' }))[0]).toMatchObject({ status: 'active', name0: 'Ann', name1: 'The House (easy)' });
    await play(ANN, { op: 'abandon' });
    // Opened and closed at once: not worth counting.
    await db.query(`insert into visits (id, last_at, platform, device, language, version) values (gen_random_uuid(), now() - interval '5 minutes', 'web', 'desktop', 'sr', '1')`);
    const o = await admin({ op: 'overview', days: 7 });
    expect(Object.keys(o.languages)).toEqual(['fr']);
    expect(o).toMatchObject({ now: 1, players: 3, current: { visits: 1, active: 1, seconds: 105, new: 3, matches: 1 }, previous: { visits: 0 }, platforms: { web: 1 }, languages: { fr: 1 } });
    expect(o.days).toHaveLength(7);
    expect(o.days[6]).toMatchObject({ visits: 1, seconds: 105, house: 1, ranked: 0 });
    expect(o.hours).toHaveLength(24);
    const p = await admin({ op: 'player', id: ANN });
    expect(p).toMatchObject({ name: 'Ann', email: 'Ann@example.com', guest: false, seconds: 105, matchSeconds: 240, visitCount: 1, modes: { ai: { played: 1, won: 0 } } });
    expect([p.visits.length, p.matches[0].bet, p.days.length]).toEqual([1, 500, 30]);
    expect((await admin({ op: 'matches', mode: 'house' }))[0]).toMatchObject({ status: 'finished', abandoned: true });
  });
  it('counts players who come back on a later day', async () => {
    await db.query(`update profiles set created_at = now() - interval '2 days' where id in ($1, $2)`, [ANN, BEN]);
    expect(await admin({ op: 'overview', days: 7 })).toMatchObject({ joined: 2, returned: 1 });
  });
});

describe('players', () => {
  it('searches by name, email and friend code, and sorts', async () => {
    expect((await admin({ op: 'players', search: 'ann@' })).rows.map((r: any) => r.name)).toEqual(['Ann']);
    const code = (await play(BEN, { op: 'sync' })).friendCode;
    expect((await admin({ op: 'players', search: code })).rows.map((r: any) => r.name)).toEqual(['Ben']);
    expect((await admin({ op: 'players', search: '%' })).total).toBe(0);
    expect((await admin({ op: 'players', sort: 'time' })).rows[0].name).toBe('Ann');
  });
  it('changes coins and names, blocks, and writes it all down', async () => {
    const { coins } = await play(BEN, { op: 'sync' });
    await admin({ op: 'change', id: BEN, coins: 2500 });
    expect((await play(BEN, { op: 'sync' })).coins).toBe(coins + 2500);
    await admin({ op: 'change', id: BEN, name: 'Benny' });
    await admin({ op: 'change', id: BEN, banned: true });
    expect((await play(BEN, { op: 'sync' })).banned).toBe(true);
    for (const req of [{ op: 'house', level: 'easy' }, { op: 'create' }, { op: 'queue' }, { op: 'tour_join' }]) await expect(play(BEN, req)).rejects.toThrow('blocked');
    await admin({ op: 'change', id: BEN, banned: false });
    await play(BEN, { op: 'create' });
    await expect(admin({ op: 'change', id: BOSS, banned: true })).rejects.toThrow('yourself');
    expect((await admin({ op: 'log' })).map((l: any) => `${l.admin}: ${l.action}, ${l.target}`)).toEqual(['Boss: Unblocked, Benny', 'Boss: Blocked, Benny', 'Boss: Renamed to Benny, Ben', 'Boss: Gave 2,500 coins, Ben']);
  });
  it('groups reports and closes them', async () => {
    await db.query(`insert into reports (match_id, reporter, reported, name) values (gen_random_uuid(), $1, $2, 'Benny'), (gen_random_uuid(), $3, $2, 'Benny')`, [ANN, BEN, BOSS]);
    expect(await admin({ op: 'reports' })).toMatchObject([{ id: BEN, reports: 2, handled: false }]);
    await admin({ op: 'handle_report', id: BEN });
    expect((await admin({ op: 'reports' }))[0].handled).toBe(true);
    expect((await admin({ op: 'overview', days: 7 })).reports).toBe(0);
  });
});

describe('events', () => {
  const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
  const event = { title: 'Winter week', message: 'Double XP', starts_at: at(-1), ends_at: at(24), xp: 2, coins: 50, cup: 3, gift: 1000 };
  it('checks what is typed in', async () => {
    await expect(admin({ op: 'save_event', event: { ...event, title: ' ' } })).rejects.toThrow('title');
    await expect(admin({ op: 'save_event', event: { ...event, ends_at: at(-2) } })).rejects.toThrow('end after');
    await expect(admin({ op: 'save_event', event: { ...event, xp: 50 } })).rejects.toThrow('between 1 and 5');
  });
  it('reaches players, pays the gift once, and boosts XP, wins and prizes only while it runs', async () => {
    await admin({ op: 'save_event', event });
    const before = await play(ANN, { op: 'sync' });
    expect(before.events).toMatchObject([{ title: 'Winter week', live: true, xp: 2, coins: 50, collected: false }]);
    const { id } = before.events[0];
    expect((await play(ANN, { op: 'gift', id })).coins).toBe(1000);
    await expect(play(ANN, { op: 'gift', id })).rejects.toThrow('already');
    const win = async () => {
      const { matchId } = await play(ANN, { op: 'house', level: 'easy' });
      const m = await rpc('mp_load', { p_id: matchId });
      const state = { ...m.state, over: true, winner: 0, last: { type: 'discard', player: 0 } };
      await rpc('mp_commit', { p_id: matchId, p_version: m.version, p_state: state, p_views: [state, state], p_deadline: null, p_winner: 0, p_results: [{ xp: 20, counters: {} }, null] });
      return (await db.query<any>('select result from match_views where match_id = $1', [matchId])).rows[0].result;
    };
    expect(await win()).toMatchObject({ xp: 40, coins: 1250 });
    expect((await db.query<any>('select cup::float from event_boost()')).rows[0].cup).toBe(3);
    await admin({ op: 'save_event', event: { ...event, id, starts_at: at(-3), ends_at: at(-1) } });
    expect(await win()).toMatchObject({ xp: 20, coins: 1000 });
    expect((await play(ANN, { op: 'sync' })).events).toEqual([]);
    await expect(play(BEN, { op: 'gift', id })).rejects.toThrow('over');
    expect((await admin({ op: 'events' }))[0]).toMatchObject({ collected: 1 });
    await admin({ op: 'delete_event', id });
    expect(await admin({ op: 'events' })).toEqual([]);
  });
});

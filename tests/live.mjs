// Checks the real Supabase project named in .env.local with throwaway accounts, which it deletes again.
// Usage: node tests/live.mjs
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(readFileSync('.env.local', 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/).slice(0, 2)));
const connect = () => createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const problems = [];
const check = (name, ok, detail = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : detail); if (!ok) problems.push(name); };
const call = async (db, body) => {
  const { data, error } = await db.functions.invoke('match', { body });
  return error ? { error: (await error.context?.json?.().catch(() => null))?.error ?? error.message } : data;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const made = [];

async function register(name) {
  const db = connect(), email = `midpoint-test-${randomUUID().slice(0, 8)}@example.com`, password = randomUUID();
  const { data, error } = await db.auth.signUp({ email, password, options: { data: { name } } });
  if (error || !data.session) throw new Error(`register: ${error?.message ?? 'no session, is email confirmation on?'}`);
  made.push(db);
  return { db, email, password, id: data.user.id };
}

try {
  const [a, b] = await Promise.all([register('Test Ann'), register('Test Ben')]);
  check('register', true);
  const profile = async (p) => (await p.db.from('profiles').select('id, name, elo, xp, ranked_wins').eq('id', p.id).single()).data;
  check('registering creates a profile', (await profile(a))?.name === 'Test Ann');
  check('wrong password is refused', !!(await connect().auth.signInWithPassword({ email: a.email, password: 'not-the-password' })).error);
  check('log in', !(await a.db.auth.signInWithPassword(a)).error);
  check('short password is refused', !!(await connect().auth.signUp({ email: `midpoint-test-${randomUUID()}@example.com`, password: 'short' })).error);

  // What players must not be able to do.
  await a.db.from('profiles').update({ name: 'Ann' }).eq('id', a.id);
  check('can change own name', (await profile(a)).name === 'Ann');
  await a.db.from('profiles').update({ name: 'Hacked' }).eq('id', b.id);
  check("can't change someone else's name", (await profile(b)).name === 'Test Ben');
  check("can't set own rating", !!(await a.db.from('profiles').update({ elo: 9999 }).eq('id', a.id)).error && (await profile(a)).elo === 1000);
  check("can't read the hidden deck", !!(await a.db.from('matches').select('state')).error);
  check("can't call server functions directly", !!(await a.db.rpc('mp_load', { p_id: randomUUID() })).error);
  check('needs a login to see players', !(await connect().from('profiles').select('id')).data?.length);
  check('needs a login to play', !!(await call(connect(), { op: 'create' })).error);

  check("can't give myself coins", !!(await a.db.from('profiles').update({ coins: 1e6 }).eq('id', a.id)).error);
  check("can't read balances directly", !!(await a.db.from('profiles').select('coins')).error);
  const wallet = (db) => call(db, { op: 'sync' });
  check('starts with 10,000 coins', (await wallet(a.db)).coins === 10000);
  check('daily reward pays', (await call(a.db, { op: 'daily' })).coins === 500);
  check('daily reward pays once', !!(await call(a.db, { op: 'daily' })).error);

  // Visits and the admin page.
  const visit = { p_id: randomUUID(), p_visible: false, p_platform: 'web', p_device: 'desktop', p_language: 'en', p_version: 'test' };
  check('a visit is counted', !(await a.db.rpc('track_visit', visit)).error);
  check("players can't read visits", !!(await a.db.from('visits').select('id')).error);
  const { error: shut } = await a.db.functions.invoke('admin', { body: { op: 'players' } });
  check('the admin page refuses players', /not an admin/.test((await shut?.context?.json?.())?.error ?? ''));
  check('the admin page refuses strangers', !!(await connect().functions.invoke('admin', { body: { op: 'overview', days: 7 } })).error);
  check("can't become admin", !!(await a.db.from('admins').insert({ user_id: a.id })).error);

  // The House, dealt by the server.
  const house = await call(a.db, { op: 'house', level: 'hard' });
  let v = house.views?.at(-1), slowest = 0, turns = 0;
  for (; v && !v.over && turns < 60; turns++) {
    const t = Date.now(), r = await call(a.db, { op: 'act', matchId: house.matchId, action: turns % 2 ? { type: 'discard' } : (() => { for (const c of v.hand) for (let slot = 0; slot < 13; slot++) if (!v.board[slot] && (c.rank === 0 || c.rank === slot + 1)) return { type: 'play', cardId: c.id, slot }; return { type: 'discard' }; })() });
    slowest = Math.max(slowest, Date.now() - t);
    if (r.error) { if (/deck is empty/.test(r.error)) break; check('House move', false, r.error); break; }
    v = r.views.at(-1);
  }
  check(`the House plays (${turns} turns, slowest answer ${slowest} ms)`, turns > 2 && slowest < 6000);
  await call(a.db, { op: 'abandon' });
  check('the House match is paid for', (await wallet(a.db)).coins !== 10500);

  // Friends and a tournament.
  const { friendCode } = await wallet(b.db);
  check('add a friend by code', (await call(a.db, { op: 'befriend', code: friendCode })).name === 'Test Ben');
  await call(b.db, { op: 'answer', id: a.id, yes: true });
  check('friends see each other online', (await wallet(a.db)).social.friends[0]?.online === true);
  const cup = await call(b.db, { op: 'tour_join' });
  check('join a tournament', cup.status === 'filling' || cup.status === 'playing', cup.error);
  await call(b.db, { op: 'tour_leave' });

  // Private room between a guest and a player, with a live update.
  const guest = connect();
  const joined = await guest.auth.signInAnonymously({ options: { data: { name: 'Test Guest' } } });
  check('guest sign-in', !joined.error, joined.error?.message);
  made.push(guest);
  check("guests can't play ranked", !!(await call(guest, { op: 'queue' })).error);
  const room = await call(a.db, { op: 'create', venue: 'midnight' });
  check('create a room', /^\d{4}$/.test(room.code), room.error);
  const price = await call(guest, { op: 'find', code: room.code });
  check('a room shows its venue', price.venue === 'midnight' && price.host === 'Ann', price.error);
  const match = await call(guest, { op: 'join', code: room.code });
  check('join by code', match.matchId === room.id, match.error);
  const view = async (db) => (await db.from('match_views').select('view, opponent, venue, tabletop').eq('match_id', room.id).single()).data;
  const [va, vg] = await Promise.all([view(a.db), view(guest)]);
  check('both see the match, not the deck', va?.view.hand.length === 4 && vg?.view.deckCount > 0 && !JSON.stringify(va).includes('"deck":'));
  check('the venue decides the table', va?.venue === 'midnight' && vg?.tabletop === 'midnight');
  check('names are shown', va?.opponent.name === 'Test Guest' && vg?.opponent.name === 'Ann');
  check("others can't see the match", (await b.db.from('match_views').select('view').eq('match_id', room.id)).data?.length === 0);

  let live = false;
  await new Promise((done) => {
    guest.channel('t').on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'match_views', filter: `match_id=eq.${room.id}` }, () => { live = true; })
      .subscribe((s) => { if (s === 'SUBSCRIBED') done(); });
    setTimeout(done, 8000);
  });
  await sleep(2000);
  const mover = va.view.turn === va.view.you ? a.db : guest, waiter = mover === guest ? a.db : guest;
  check("can't move out of turn", !!(await call(waiter, { op: 'act', matchId: room.id, action: { type: 'discard' } })).error);
  const moved = await call(mover, { op: 'act', matchId: room.id, action: { type: 'discard' } });
  check('make a move', !moved.error, moved.error);
  for (let i = 0; i < 20 && !live; i++) await sleep(250);
  check('the move arrives live', live);
  check('report a player', !(await a.db.rpc('report_opponent', { p_match: room.id })).error);
  await b.db.from('profiles').update({ name: 'Hitler' }).eq('id', b.id);
  check('offensive names are replaced', (await profile(b)).name.startsWith('Player '));
  check('emotes', !(await call(guest, { op: 'emote', matchId: room.id, emote: 1 })).error);
  check('resign', !(await call(guest, { op: 'resign', matchId: room.id })).error);
  const before = await wallet(guest);
  check('the loser paid the entry', before.coins === 7500, `${before.coins}`);
  await call(guest, { op: 'rematch', matchId: room.id });
  const second = await call(a.db, { op: 'rematch', matchId: room.id });
  check('rematch', !!second.matchId, second.error);
  await call(a.db, { op: 'abandon' });
  const { data: upgraded, error: refused } = await guest.auth.updateUser({ email: `midpoint-test-${randomUUID().slice(0, 8)}@example.com`, password: randomUUID() });
  await guest.auth.refreshSession();
  const after = await wallet(guest);
  check('a guest who registers keeps coins and friends', !!upgraded?.user?.email && after.friendCode === before.friendCode && after.coins === 10000, refused?.message ?? `${upgraded?.user?.email} ${after.coins}`);

  // Ranked: two accounts find each other, and the rating follows the result.
  await call(a.db, { op: 'queue', venue: 'midnight' });
  check('different venues are not matched', !(await call(b.db, { op: 'queue' })).matchId);
  check("can't queue for more than you have", /enough coins/.test((await call(b.db, { op: 'queue', venue: 'hive' })).error ?? ''));
  let ranked = null;
  for (let i = 0; i < 6 && !ranked; i++) for (const p of [a, b]) ranked ??= (await call(p.db, { op: 'queue' })).matchId ?? null;
  check('ranked finds an opponent', !!ranked);
  await call(b.db, { op: 'resign', matchId: ranked });
  const [ea, eb] = [await profile(a), await profile(b)];
  check('ratings change', ea.elo === 1016 && eb.elo === 1000 && ea.ranked_wins === 1, `${ea.elo} ${eb.elo}`);

  check('history is saved', (await a.db.from('match_history').select('id')).data?.length >= 3);
  const entry = { id: randomUUID(), mode: 'ranked', opponent: 'Test Ben', won: true, my_score: 9, their_score: 4, midpoints: 1, played_at: new Date().toISOString() };
  check("can't make up results", !!(await a.db.from('match_history').insert(entry)).error);
  check('history is private', (await b.db.from('match_history').select('user_id')).data?.every((r) => r.user_id === b.id));

  // Attacks, with accounts of their own so the limits don't disturb the checks above.
  const [c, d] = await Promise.all([register('Test Cat'), register('Test Dan')]);
  await Promise.all([
    (async () => {
      const room = await call(c.db, { op: 'create' }), joined = await call(d.db, { op: 'join', code: room.code });
      const left = (await wallet(d.db)).coins;
      const seen = new Promise((r) => { const t = setInterval(async () => { const { data } = await d.db.from('match_views').select('view').eq('match_id', room.id).maybeSingle(); if (data?.view.over) { clearInterval(t); r(data.view.winner === data.view.you); } }, 700); setTimeout(() => { clearInterval(t); r(false); }, 15_000); });
      const gone = await call(c.db, { op: 'delete_account' });
      made.splice(made.indexOf(c.db), 1);
      check('deleting an account in the middle of a match works', !!joined.matchId && !gone.error, JSON.stringify([joined, gone]));
      check('the opponent sees that they won', await seen);
      check('the opponent is paid', (await wallet(d.db)).coins > left);
      check('the deleted account is gone', !(await d.db.from('profiles').select('id').eq('id', c.id)).data.length);
      check('the deleted account can\'t log in', !!(await connect().auth.signInWithPassword(c)).error);
    })(),
    (async () => {
      const tries = []; for (let i = 0; i < 14; i++) tries.push((await call(b.db, { op: 'find', code: String(1000 + i) })).error ?? '');
      check('guessing room codes is stopped', /Too many/.test(tries.at(-1)), tries.at(-1));
      check("can't raise the limit", !!(await b.db.rpc('mp_gate', { p_uid: b.id, p_kind: 'code', p_max: 9999 })).error);
      check('a made-up level is refused', (await call(a.db, { op: 'house', level: 'constructor' })).error === 'Unknown level.');
      check('a huge request is refused', !!(await call(a.db, { op: 'sync', x: 'x'.repeat(20_000) })).error);
    })(),
    (async () => {
      // A code from a phone, worked out here the way an authenticator app does.
      const { data: f } = await a.db.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'test' });
      const bits = [...f.totp.secret].map((x) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(x).toString(2).padStart(5, '0')).join('');
      const secret = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2))), at = Buffer.alloc(8); at.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
      const h = createHmac('sha1', secret).update(at).digest(), o = h[19] & 15, code = String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
      const { error } = await a.db.auth.mfa.challengeAndVerify({ factorId: f.id, code });
      check('a phone code can be switched on', !error, error?.message);
      const why = async (db) => (await (await db.functions.invoke('admin', { body: { op: 'log' } })).error?.context?.json?.())?.error ?? '';
      const thief = connect(); await thief.auth.signInWithPassword(a);
      check('a password alone is stopped at the admin page', /code from your phone/.test(await why(thief)), await why(thief));
      check('with the code, the normal check follows', /not an admin/.test(await why(a.db)), await why(a.db));
      check('a password alone can\'t switch the code off', !!(await thief.auth.mfa.unenroll({ factorId: f.id })).error);
      check('a password alone can\'t change the password', !!(await thief.auth.updateUser({ password: randomUUID() })).error);
    })(),
  ]);

  for (const db of made.splice(0)) check('delete account', !(await call(db, { op: 'delete_account' })).error);
  check("a deleted account can't log in", !!(await connect().auth.signInWithPassword(a)).error);
} catch (e) {
  check('finished', false, e.message);
} finally {
  for (const db of made) await call(db, { op: 'delete_account' });
}
console.log(problems.length ? `PROBLEMS: ${problems.join(', ')}` : 'live: all ok');
process.exit(problems.length ? 1 : 0);

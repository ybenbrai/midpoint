// Checks the real Supabase project named in .env.local with throwaway accounts, which it deletes again.
// Usage: node tests/live.mjs
import { randomUUID } from 'node:crypto';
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
  const profile = async (p) => (await p.db.from('profiles').select('*').eq('id', p.id).single()).data;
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
  check('resign', !(await call(guest, { op: 'resign', matchId: room.id })).error);

  // Ranked: two accounts find each other, and the rating follows the result.
  await call(a.db, { op: 'queue', venue: 'tidewater' });
  check('different venues are not matched', !(await call(b.db, { op: 'queue', venue: 'lotus' })).matchId);
  let ranked = null;
  for (let i = 0; i < 6 && !ranked; i++) for (const p of [a, b]) ranked ??= (await call(p.db, { op: 'queue' })).matchId ?? null;
  check('ranked finds an opponent', !!ranked);
  await call(b.db, { op: 'resign', matchId: ranked });
  const [ea, eb] = [await profile(a), await profile(b)];
  check('ratings change', ea.elo === 1016 && eb.elo === 984 && ea.ranked_wins === 1, `${ea.elo} ${eb.elo}`);

  const entry = { id: randomUUID(), mode: 'ranked', opponent: 'Test Ben', won: true, my_score: 9, their_score: 4, midpoints: 1, played_at: new Date().toISOString() };
  check('history is saved', !(await a.db.from('match_history').insert(entry)).error);
  check('history is private', (await b.db.from('match_history').select('id')).data?.length === 0);

  for (const db of made.splice(0)) check('delete account', !(await call(db, { op: 'delete_account' })).error);
  check("a deleted account can't log in", !!(await connect().auth.signInWithPassword(a)).error);
} catch (e) {
  check('finished', false, e.message);
} finally {
  for (const db of made) await call(db, { op: 'delete_account' });
}
console.log(problems.length ? `PROBLEMS: ${problems.join(', ')}` : 'live: all ok');
process.exit(problems.length ? 1 : 0);

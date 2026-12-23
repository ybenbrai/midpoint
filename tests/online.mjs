// Two browsers play each other online. The match service and SQL are the real ones;
// this file only stands in for Supabase's HTTP layer. Realtime is absent, so it also
// proves that the polling fallback works.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import puppeteer from 'puppeteer-core';
import { build, preview } from 'vite';
import { handle, UserError } from '../supabase/functions/_shared/service.ts';

const outDir = process.env.OUT ?? 'node_modules/.online-test';
const shots = process.env.SHOTS ?? 'test-shots';
mkdirSync(shots, { recursive: true });
process.env.VITE_SUPABASE_URL = 'http://localhost:4181';
process.env.VITE_SUPABASE_ANON_KEY = 'test';

const db = new PGlite();
await db.exec(readFileSync('tests/supabase-stub.sql', 'utf8'));
for (const file of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
const rpc = async (name, args) => {
  const keys = Object.keys(args);
  const values = Object.values(args).map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
  return (await db.query(`select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`)}) as r`, values)).rows[0]?.r ?? null;
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const userOf = (req) => { try { return JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url')).sub; } catch { return null; } };

const emails = {};
const api = createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'OPTIONS') return send(200, {});
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const url = new URL(req.url, 'http://x');
  try {
    const session = (id, user) => {
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return {
        access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, exp, role: 'authenticated' })}.c2ln`,
        refresh_token: id, token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id, user_metadata: {}, email: emails[id] ?? '', is_anonymous: !emails[id], ...user },
      };
    };
    if (url.pathname === '/auth/v1/signup') {
      const id = randomUUID();
      await db.query('insert into auth.users values ($1, $2)', [id, JSON.stringify(JSON.parse(raw).data)]);
      return send(200, session(id));
    }
    if (url.pathname === '/auth/v1/user' && req.method === 'PUT') { emails[userOf(req)] = JSON.parse(raw).email; return send(200, session(userOf(req)).user); }
    if (url.pathname === '/auth/v1/token') return send(200, session(JSON.parse(raw).refresh_token));
    if (url.pathname === '/auth/v1/settings') return send(200, { external: {} });
    if (url.pathname === '/rest/v1/match_history') return send(200, (await db.query('select id, mode, opponent, won, my_score, their_score, midpoints, played_at from match_history where user_id=$1', [userOf(req)])).rows);
    if (url.pathname === '/rest/v1/match_views') {
      const { rows } = await db.query(`select ${url.searchParams.get('select')} from match_views where match_id=$1 and user_id=$2`,
        [url.searchParams.get('match_id').slice(3), userOf(req)]);
      return send(200, rows);
    }
    if (url.pathname === '/rest/v1/profiles' && req.method === 'PATCH') {
      const { name, card_back, deck, tabletop, numbers, flame, avatar } = JSON.parse(raw);
      await db.query('update profiles set name=$2, card_back=$3, deck=$4, avatar=$5, tabletop=$6, numbers=$7, flame=$8 where id=$1', [userOf(req), name, card_back, deck, avatar, tabletop, numbers, flame]);
      return send(200, []);
    }
    if (url.pathname === '/rest/v1/profiles') {
      const id = url.searchParams.get('id')?.slice(3);
      const { rows } = await db.query(`select ${url.searchParams.get('select')} from profiles where ${id ? 'id = $1' : '$1::text is null and ranked_wins + ranked_losses > 0'}`, [id ?? null]);
      return send(200, id ? rows[0] : rows);
    }
    if (url.pathname === '/functions/v1/match') return send(200, await handle(rpc, Math.random, { id: userOf(req), isGuest: !emails[userOf(req)] }, JSON.parse(raw)));
    send(404, {});
  } catch (e) {
    if (!(e instanceof UserError)) console.error(e);
    send(e instanceof UserError ? 400 : 500, { error: e.message });
  }
}).listen(4181);

await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
const web = await preview({ logLevel: 'error', preview: { port: 4180 }, build: { outDir } });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
async function player() {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 390, height: 844 });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://localhost:4180');
  await page.waitForSelector('h1');
  return page;
}
const click = (page, text) => page.evaluate((t) => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(t) && !x.disabled);
  b?.click();
  return !!b;
}, text);
const text = (page, sel) => page.$eval(sel, (e) => e.textContent).catch(() => '');

try {
  const [a, b] = await Promise.all([player(), player()]);
  const id = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('CapacitorStorage.midpoint.profile')).owner);
  const see = (p, words, timeout = 9000) => p.waitForFunction((w) => document.body.textContent.includes(w), { timeout }, words).catch(() => { errors.push(`never saw "${words}"`); });
  const balance = (p, n) => p.waitForSelector(`[aria-label="Balance ${n.toLocaleString('en')}"]`, { timeout: 8000 }).catch(async () => { errors.push(`balance should be ${n}, not ${await p.$eval('.balance', (e) => e.textContent).catch(() => 'hidden')}`); });
  const shot = (p, name) => p.screenshot({ path: `${shots}/online-${name}.png` });
  const reload = async (p) => { await p.reload(); await p.waitForSelector('h1'); };
  const sql = (q, ...v) => db.query(q, v);
  /** Every size a screen has to fit, with a picture of each. */
  const fits = async (p, name) => {
    for (const [size, width, height] of [['phone', 390, 844], ['small', 320, 568], ['sideways', 844, 390], ['desktop', 1366, 800]]) {
      await p.setViewport({ width, height }); await sleep(250); await shot(p, `${name}-${size}`);
      const wide = await p.evaluate(() => [...document.querySelectorAll('main *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && !e.closest('[aria-hidden]') && !e.matches('img[alt=""], main > div') && (r.right > innerWidth + 2 || r.left < -2); }).slice(0, 3).map((e) => `${e.tagName} ${e.textContent.slice(0, 30)}`));
      if (wide.length) errors.push(`${name} does not fit ${size}: ${wide.join(' | ')}`);
    }
    await p.setViewport({ width: 390, height: 844 });
  };

  // The first daily reward makes a guest account.
  for (const p of [a, b]) { await click(p, 'Rewards'); await click(p, 'Collect today'); await see(p, 'You got 500 coins'); }
  await fits(a, 'rewards');
  if (await click(a, 'Collect today')) errors.push('the daily reward could be collected twice');
  await a.click('[aria-label=Back]'); await b.click('[aria-label=Back]');
  await balance(a, 10_500);
  await fits(a, 'home');
  // Looks are locked until their level.
  await click(a, 'Settings'); await a.waitForSelector('#name');
  for (const [label, locked] of [['Ember', true], ['Classic', false], ['Tidewater', true], ['Ivory', false]])
    if (await a.$eval(`[role=radio][aria-label="${label}"]`, (e) => e.disabled) !== locked) errors.push(`${label} should ${locked ? '' : 'not '}be locked at level 1`);
  await a.$eval('[aria-label="Ember"]', (e) => e.scrollIntoView({ block: 'center' })); await shot(a, 'locked');
  await a.click('[aria-label=Back]');
  await sql('update profiles set coins = 11000000, xp = 10000');
  await Promise.all([a, b].map(reload));
  await Promise.all([a, b].map((p) => balance(p, 11_000_000)));

  const look = async (p, deck, table, numbers, flame, avatar, name) => {
    await click(p, 'Settings');
    await p.waitForSelector('[aria-label="Change avatar"]');
    await p.click('[aria-label="Change avatar"]');
    for (const label of [avatar, deck, table, numbers, flame]) await p.$eval(`[role=radio][aria-label="${label}"]`, (e) => e.click());
    await p.$eval('#name', (e) => e.select());
    await p.type('#name', name);
    await p.keyboard.press('Enter');
    await p.click('[aria-label=Back]');
  };
  await look(a, 'Ember', 'Hive', 'Crystal', 'Classic violet 3', 'Frostbound Queen', 'Hosty');
  await look(b, 'Celestial', 'Lotus', 'Cogwork', 'Classic green 2', 'Neon Jack', 'Joiner');
  await sleep(300);

  // B asks A to be friends, A accepts and invites B with one tap.
  await click(a, 'Friends'); await click(b, 'Friends');
  const friendCode = await (await a.waitForSelector('[data-code]')).evaluate((e) => e.textContent);
  await b.type('[aria-label="Friend code"]', friendCode.toLowerCase()); await sleep(300);
  await click(b, 'Add friend'); await see(b, 'Request sent to Hosty');
  await a.click('[aria-label=Back]'); await click(a, 'Friends'); await see(a, 'Wants to be your friend');
  await sleep(200); await click(a, 'Accept'); await see(a, 'Online'); await fits(a, 'friends');
  await b.click('[aria-label=Back]');
  await click(a, 'Invite'); await see(a, 'Pick a table to play Joiner');
  await a.click('[aria-label^="The Hive"]');
  const code = await (await a.waitForFunction(() => document.body.innerText.match(/\b\d{4}\b/)?.[0], { timeout: 8000 })).jsonValue();
  await shot(a, 'room');
  await see(b, 'Hosty invites you to The Hive', 18_000); await fits(b, 'banner');
  await click(b, 'See room');
  await see(b, 'Hosty invites you to'); await shot(b, 'invite');
  await sleep(200); await click(b, 'Pay and play');
  await Promise.all([a, b].map((p) => p.waitForSelector('[data-track]', { timeout: 10000 })));

  // Both play with the host's cards at the host's table, and each sees the other's name and avatar.
  for (const [p, name, face, flame] of [[a, 'Joiner', 'neon/face-11', 'green 2'], [b, 'Hosty', 'frost/face-12', 'violet 3']]) {
    const seen = await p.evaluate(() => ({
      art: [...document.querySelectorAll('.card-art img')].map((i) => i.getAttribute('src')),
      flame: document.querySelector('.area-them .portrait').style.getPropertyValue('--flame'), numbers: document.querySelector('.star').getAttribute('src'),
      table: document.querySelector('img.plate').getAttribute('src'),
      face: document.querySelector('.area-them .portrait-box img').getAttribute('src'), name: document.querySelector('.area-them .portrait-name').textContent,
    }));
    if (seen.art.length < 8 || !seen.art.every((s) => s.startsWith('/decks/ember/'))) errors.push(`not everyone has the host's cards: ${seen.art}`);
    if (seen.table !== '/tables/hive.webp') errors.push(`not at the host's table: ${seen.table}`);
    if (!seen.numbers.startsWith('/numbers/crystal/')) errors.push(`not the host's numbers: ${seen.numbers}`);
    if (seen.flame !== { 'green 2': '#6af09c', 'violet 3': '#7c33eb' }[flame]) errors.push(`wrong opponent flame, ${flame}: ${seen.flame}`);
    if (seen.name !== name || !seen.face.includes(face)) errors.push(`wrong opponent look: ${seen.name} ${seen.face}`);
  }

  let moves = 0;
  const until = Date.now() + 40_000;
  while (moves < 6 && Date.now() < until) {
    for (const p of [a, b]) {
      if (!/^Your turn/.test(await text(p, '[role=status]'))) continue;
      const status = await text(p, '[role=status]');
      let played = false;
      for (const card of await p.$$('[aria-label="Your hand"] button')) {
        await card.evaluate((c) => { if (c.getAttribute('aria-pressed') !== 'true') c.click(); });
        await sleep(50);
        if ((played = await p.evaluate(() => { const s = document.querySelector('[data-slot]:not(:disabled)'); s?.click(); return !!s; }))) break;
      }
      if (!played) await click(p, 'TRADE ALL');
      await p.waitForFunction((s) => document.querySelector('[role=status]').textContent !== s, { timeout: 5000 }, status);
      moves++;
    }
    await sleep(100);
  }
  if (moves < 6) errors.push(`only ${moves} moves were played`);
  await sleep(4500);
  const boards = await Promise.all([a, b].map((p) => p.$$eval('[data-slot]', (s) => s.map((x) => x.getAttribute('aria-label').replace(/\. (Play|Steal|Take).*/, '')).join())));
  if (boards[0] !== boards[1]) errors.push('the two players see different boards');
  const hands = await Promise.all([a, b].map((p) => p.evaluate(() => {
    const labels = (q) => [...document.querySelectorAll(q)].map((e) => e.getAttribute('aria-label')).join();
    return { mine: labels('[aria-label="Your hand"] button'), theirs: labels('[role=img][data-card-id]') };
  })));
  if (!hands[0].mine || hands[0].mine !== hands[1].theirs || hands[1].mine !== hands[0].theirs) errors.push('open hands are out of sync');
  await a.screenshot({ path: `${shots}/online-table.png` });
  await a.click('[aria-label=Emotes]'); await sleep(100); await shot(a, 'emotes'); await click(a, 'Good luck');
  await b.waitForFunction(() => document.querySelector('.area-them .said')?.textContent === 'Good luck', { timeout: 8000 }).catch(() => errors.push('the emote never arrived')); await shot(b, 'emote');
  const leave = async (p) => { await click(p, 'LEAVE'); await sleep(100); await p.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].find((x) => x.textContent === 'Leave').click()); };
  const outcome = (p, words) => p.waitForFunction((w) => document.querySelector('[role=dialog]')?.textContent.includes(w), { timeout: 12000 }, words);
  await leave(b);
  await outcome(a, 'YOU WIN'); await outcome(b, 'YOU LOSE');
  await sleep(1500); await fits(a, 'result');

  // Rematch: one asks, the other accepts. Then A closes the game, which loses it.
  await click(b, 'Rematch'); await see(a, 'Joiner wants a rematch'); await click(a, 'Accept rematch');
  await Promise.all([a, b].map((p) => p.waitForFunction(() => !document.querySelector('[role=dialog]') && document.querySelector('[data-track]'), { timeout: 12000 })));
  await reload(a);
  await outcome(b, 'YOU WIN');
  await balance(a, 11_000_000);
  await sleep(300); await click(b, 'Leave table'); await balance(b, 11_000_000);

  // These two don't need each other, so they run side by side.
  let turns = 0;
  const house = async () => {
  // The House, for coins, on the server.
  await click(b, 'Hard'); await click(b, 'BET5,000'); await b.waitForSelector('[data-track]', { timeout: 8000 });
  for (const end = Date.now() + 50_000; Date.now() < end && !(await b.$('[role=dialog]'));) {
    if (!/^Your turn/.test(await text(b, '[role=status]'))) { await sleep(100); continue; }
    let played = false;
    for (const card of await b.$$('[aria-label="Your hand"] button')) {
      await card.evaluate((c) => { if (c.getAttribute('aria-pressed') !== 'true') c.click(); }).catch(() => {});
      await sleep(40);
      if ((played = await b.evaluate(() => { const s = document.querySelector('[data-slot]:not(:disabled)'); s?.click(); return !!s; }))) break;
    }
    if (!played) await click(b, 'TRADE ALL');
    turns++; await sleep(400);
  }
  if (turns < 3 || !(await b.$('[role=dialog]'))) errors.push(`the House match stopped after ${turns} turns`);
  await sleep(3500); await shot(b, 'house-result');
  const beat = (await text(b, '[role=dialog]')).includes('YOU WIN');
  const { coins } = (await sql('select coins::int from profiles where id = $1', await id(b))).rows[0];
  if (beat ? coins < 11_005_000 : coins !== 10_995_000) errors.push(`${coins} coins after ${beat ? 'beating' : 'losing to'} the House`);
  await click(b, 'Leave table'); await balance(b, coins);
  };

  const cup = async () => {
  // A tournament against computer players.
  await click(a, 'Tournament'); await fits(a, 'tournament'); await sleep(100); await click(a, 'Join for'); await see(a, 'seats taken');
  await sql(`update tournaments set created_at = now() - interval '1 minute'`);
  await see(a, 'Your match is starting'); await fits(a, 'bracket');
  await a.waitForSelector('[data-track]', { timeout: 9000 }); await sleep(800);
  await leave(a); await outcome(a, 'YOU LOSE'); await sleep(300); await click(a, 'See the bracket');
  await see(a, 'won the tournament'); await shot(a, 'tournament-end'); await click(a, 'Done'); await balance(a, 10_998_000);

  // A guest who registers keeps everything.
  await a.click('.me'); await a.type('[type=email]', 'a@example.com'); await a.type('[aria-label=Password]', 'long-enough'); await click(a, 'Create account');
  await see(a, 'Logged in as a@example.com'); await see(a, '10,998,000'); await see(a, 'Joiner'); await fits(a, 'profile');
  await a.click('[aria-label=Back]'); await click(a, 'Ranks'); await see(a, 'Nobody has finished'); await fits(a, 'ranks');
  };
  for (const r of await Promise.allSettled([house(), cup()])) if (r.status === 'rejected') errors.push(r.reason.stack);
  console.log(`online: room ${code}, ${moves} moves, ${turns} against the House`);
} catch (e) {
  errors.push(e.stack);
}
if (errors.length) console.log('PROBLEMS\n ', errors.join('\n  '));
await browser.close();
await web.close();
api.close();
process.exit(errors.length ? 1 : 0);

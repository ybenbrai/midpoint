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
    if (url.pathname === '/auth/v1/signup') {
      const id = randomUUID();
      await db.query('insert into auth.users values ($1, $2)', [id, JSON.stringify(JSON.parse(raw).data)]);
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return send(200, {
        access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, exp, role: 'authenticated' })}.c2ln`,
        refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id, is_anonymous: true, user_metadata: {} },
      });
    }
    if (url.pathname === '/rest/v1/match_views') {
      if (!url.searchParams.has('match_id')) return send(200, []); // looking for an unfinished match
      const { rows } = await db.query('select mode, venue, deck, tabletop, numbers, view, opponent, deadline from match_views where match_id=$1 and user_id=$2',
        [url.searchParams.get('match_id').slice(3), userOf(req)]);
      return send(200, rows);
    }
    if (url.pathname === '/rest/v1/profiles' && req.method === 'PATCH') {
      const { name, card_back, deck, tabletop, numbers, flame, avatar } = JSON.parse(raw);
      await db.query('update profiles set name=$2, card_back=$3, deck=$4, avatar=$5, tabletop=$6, numbers=$7, flame=$8 where id=$1', [userOf(req), name, card_back, deck, avatar, tabletop, numbers, flame]);
      return send(200, []);
    }
    if (url.pathname === '/functions/v1/match') return send(200, await handle(rpc, Math.random, { id: userOf(req), isGuest: true }, JSON.parse(raw)));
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

let failed = true;
try {
  const [a, b] = await Promise.all([player(), player()]);
  const look = async (p, deck, table, numbers, flame, avatar, name) => {
    await click(p, 'SETTINGS');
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
  for (const p of [a, b]) await p.evaluate(() => { const k = 'CapacitorStorage.midpoint.profile'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), coins: 6_000_000 })); });
  await Promise.all([a, b].map(async (p) => { await p.reload(); await p.waitForSelector('h1'); }));
  await click(a, 'CHOOSE A TABLE'); await click(b, 'CHOOSE A TABLE');
  await sleep(100);
  await b.type('#code', '9'); // too short, so joining must stay disabled
  if (await click(b, 'Find room')) errors.push('could join with a 1-digit code');
  await a.click('[aria-label^="The Hive"]');
  const code = await (await a.waitForFunction(() => document.body.innerText.match(/\b\d{4}\b/)?.[0], { timeout: 8000 })).jsonValue();
  await a.screenshot({ path: `${shots}/online-room.png` });
  await b.$eval('#code', (e) => e.select());
  await b.type('#code', code);
  await click(b, 'Find room');
  await b.waitForFunction(() => document.body.innerText.includes('Hosty invites you'), { timeout: 8000 });
  await b.screenshot({ path: `${shots}/online-invite.png` });
  await click(b, 'Pay and play');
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
  const boards = await Promise.all([a, b].map((p) => p.$$eval('[data-slot]', (s) => s.map((x) => x.getAttribute('aria-label').replace(/\. (Play|Steal).*/, '')).join())));
  if (boards[0] !== boards[1]) errors.push('the two players see different boards');
  const hands = await Promise.all([a, b].map((p) => p.evaluate(() => {
    const labels = (q) => [...document.querySelectorAll(q)].map((e) => e.getAttribute('aria-label')).join();
    return { mine: labels('[aria-label="Your hand"] button'), theirs: labels('[role=img][data-card-id]') };
  })));
  if (!hands[0].mine || hands[0].mine !== hands[1].theirs || hands[1].mine !== hands[0].theirs) errors.push('open hands are out of sync');
  await a.screenshot({ path: `${shots}/online-table.png` });
  await click(b, 'LEAVE'); await sleep(100); await click(b, 'Resign');
  await a.waitForFunction(() => document.querySelector('[role=dialog]')?.textContent.includes('YOU WIN'), { timeout: 8000 });
  await b.waitForFunction(() => document.querySelector('[role=dialog]')?.textContent.includes('YOU LOSE'), { timeout: 8000 });
  for (const [p, coins] of [[a, '11,000,000'], [b, '1,000,000']]) { await click(p, 'Leave table'); await sleep(300); if (!(await p.$(`[aria-label="Balance ${coins}"]`))) errors.push(`balance should be ${coins}`); }
  failed = errors.length > 0;
  console.log(`online: room ${code}, ${moves} moves, resignation seen by both`);
} catch (e) {
  errors.push(e.message);
}
if (errors.length) console.log('PROBLEMS\n ', errors.join('\n  '));
await browser.close();
await web.close();
api.close();
process.exit(failed ? 1 : 0);

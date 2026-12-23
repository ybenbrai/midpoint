// Drives the admin page in Chrome with three months of made-up data, and checks that an event made there reaches a player.
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { build, preview } from 'vite';
import { startStub } from './stub.mjs';

const shots = process.env.SHOTS ?? 'test-shots', outDir = 'node_modules/.admin-test';
mkdirSync(shots, { recursive: true });
process.env.VITE_SUPABASE_URL = 'http://localhost:4185';
process.env.VITE_SUPABASE_ANON_KEY = 'test';
const { db, api, emails } = await startStub(4185);
const ids = Array.from({ length: 60 }, () => randomUUID());
for (const [i, id] of ids.entries()) {
  const email = i % 3 ? null : `player${i}@example.com`;
  if (email) emails[id] = email;
  await db.query('insert into auth.users values ($1, $2, $3, $4)', [id, JSON.stringify({ name: i ? `Player ${i}` : 'Boss' }), email, !email]);
  await db.query(`update profiles set created_at = now() - make_interval(days => $2), last_seen = now() - make_interval(hours => $3), xp = $4 where id = $1`, [id, Math.floor(i * 1.4), i * 3, i * 40]);
}
await db.query('insert into admins values ($1)', [ids[0]]);
await db.exec(`
  insert into visits (id, user_id, started_at, last_at, seconds, platform, device, language, version)
  select gen_random_uuid(), case when random() < 0.7 then p.id end, t, t + interval '9 minutes', (60 + random() * 900)::int,
    (array['web','web','web','android','ios'])[1 + floor(random() * 5)], (array['phone','phone','desktop','tablet'])[1 + floor(random() * 4)], (array['en','en','fr','es','ar'])[1 + floor(random() * 5)], '1.0.0'
  from profiles p, lateral (select greatest(p.created_at, now() - random() * interval '88 days') t from generate_series(1, 25)) x where t < now() - interval '10 minutes';
  insert into matches (mode, status, p0, bet, bot, state, winner, created_at, updated_at)
  select (array['house','house','house','tournament'])[1 + floor(random() * 4)], 'finished', p.id, 500, '{"name":"The House (easy)"}', '{"scores":[21,14],"seq":18,"last":{}}', (random() < 0.5)::int, t, t + interval '4 minutes'
  from profiles p, lateral (select greatest(p.created_at, now() - random() * interval '88 days') t from generate_series(1, 9)) x where t < now() - interval '10 minutes';
  insert into match_history select p0, id, 'ai', 'The House (easy)', winner = 0, 21, 14, 2, updated_at from matches;`);
await db.query(`insert into reports values (gen_random_uuid(), $1, $2, 'Rude name')`, [ids[1], ids[2]]);

await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
const web = await preview({ logLevel: 'error', preview: { port: 4184 }, build: { outDir } });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const errors = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const open = async (path) => {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1366, height: 900 });
  page.on('pageerror', (e) => errors.push(e.message));
  // Visits by automatic browsers aren't counted, and this test is about counting them.
  await page.evaluateOnNewDocument(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  await page.goto(`http://localhost:4184/${path}`);
  return page;
};
const click = async (p, t) => { if (!(await p.evaluate((t) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(t) && !x.disabled); b?.click(); return !!b; }, t))) errors.push(`no button "${t}"`); await sleep(150); };
const see = (p, words) => p.waitForFunction((w) => document.body.textContent.includes(w), { timeout: 8000 }, words).catch(() => errors.push(`never saw "${words}"`));
const shot = async (p, name) => {
  await sleep(300); await p.screenshot({ path: `${shots}/admin-${name}.png`, fullPage: true });
  await p.setViewport({ width: 390, height: 844 }); await sleep(250);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth); if (wide > 392) errors.push(`${name} is ${wide} wide on a phone`);
  await p.screenshot({ path: `${shots}/admin-${name}-phone.png` }); await p.setViewport({ width: 1366, height: 900 });
};
const login = async (p, email) => { await p.waitForSelector('[type=email]'); await p.type('[type=email]', email); await p.type('[type=password]', 'whatever'); await click(p, 'Log in'); };
try {
  const [player, stranger, a] = await Promise.all([open(''), open('admin.html'), open('admin.html')]);
  await login(stranger, 'player3@example.com'); await see(stranger, 'not an admin');
  await login(a, 'player0@example.com'); await see(a, 'Online now'); await see(a, 'Came back another day'); await shot(a, 'dashboard');
  const flat = await a.$$eval('.panel', (all) => all.filter((e) => e.clientHeight < 90 || e.scrollHeight > e.clientHeight + 2).length); if (flat) errors.push(`${flat} panels are cut off`);
  await a.$eval('.plot svg', (e) => e.focus()); await a.keyboard.press('ArrowRight'); if (!(await a.$('.tip'))) errors.push('no readout on the chart');
  await click(a, '90 days'); await sleep(500); await click(a, 'Table'); if (await a.$$eval('.plot tbody tr', (r) => r.length) !== 90) errors.push('the table should have 90 days');
  await click(a, 'Players'); await see(a, 'Player 1'); await shot(a, 'players');
  await a.type('[type=search]', 'player 7'); await a.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1, { timeout: 5000 }); await click(a, 'Player 7');
  await see(a, 'Time in matches'); await a.type('[aria-label="Coins to give"]', '2500'); await click(a, 'Give'); await see(a, '12,500');
  await click(a, 'Block player'); await a.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Block').click()); await see(a, 'Blocked.'); await shot(a, 'player');
  await click(a, 'Matches'); await see(a, 'Played out'); await shot(a, 'matches');
  await click(a, 'Reports'); await see(a, 'Rude name'); await click(a, 'Close'); await see(a, 'Closed');
  await click(a, 'Events'); await click(a, 'New event'); await click(a, 'Gift for everyone'); await shot(a, 'event-form'); await click(a, 'Save event'); await see(a, 'Gift of 5,000'); await see(a, 'running'); await shot(a, 'events');
  await click(a, 'Log'); await see(a, 'Saved event'); await see(a, 'Gave 2,500 coins');

  // The code from a phone: a wrong one is refused, and the password alone no longer opens the panel.
  await click(a, 'Security'); await click(a, 'Set up'); await see(a, 'Scan this'); await shot(a, 'security');
  const typeCode = async (p, code, button) => { await p.waitForSelector('[autocomplete=one-time-code]'); await p.type('[autocomplete=one-time-code]', code); await click(p, button); };
  await typeCode(a, '999999', 'Turn on'); await see(a, 'That code isn'); await typeCode(a, '123456', 'Turn on'); await see(a, 'On. Logging in');
  const b = await open('admin.html'); await login(b, 'player0@example.com'); await see(b, 'Code from your phone'); await shot(b, 'code');
  if (await b.evaluate(() => document.body.textContent.includes('Online now'))) errors.push('the panel opened without the code');
  await typeCode(b, '123456', 'Continue'); await see(b, 'Online now');
  await click(a, 'Security'); await click(a, 'Turn off'); await see(a, 'Off. Anyone');

  // The player sees the event and collects the gift once.
  await click(player, 'Rewards'); await click(player, 'Collect today'); await see(player, 'You got 500 coins'); await see(player, 'A gift for you');
  await player.setViewport({ width: 390, height: 844 }); await sleep(200); await player.screenshot({ path: `${shots}/event-rewards.png` });
  await player.click('[aria-label=Back]'); await sleep(200); await see(player, 'Your gift is waiting'); await player.screenshot({ path: `${shots}/event-home.png` });
  await player.click('.event'); await sleep(200); await player.click('.event-card .btn-main'); await see(player, 'You got 5,000 coins'); await see(player, 'Gift collected');
  const { rows } = await db.query(`select count(*)::int n from visits where started_at > now() - interval '3 minutes'`);
  if (rows[0].n !== 1) errors.push(`${rows[0].n} visits counted for one player`);
} catch (e) { errors.push(e.stack); }
console.log(errors.length ? `PROBLEMS\n  ${errors.join('\n  ')}` : 'admin: ok');
await browser.close(); await web.close(); api.close();
process.exit(errors.length ? 1 : 0);

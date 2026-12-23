// Two throwaway guests play each other on the published website, then their accounts are deleted.
// Usage: SITE=https://… node tests/site.mjs
import { mkdirSync, readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const site = process.env.SITE ?? 'https://midpoint.yoben.workers.dev';
const shots = process.env.SHOTS ?? 'test-shots';
mkdirSync(shots, { recursive: true });
const env = Object.fromEntries(readFileSync('.env.local', 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/).slice(0, 2)));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const players = [];
const ok = (what) => console.log('ok  ', what);
const text = (p, sel) => p.$eval(sel, (e) => e.textContent).catch(() => '');
/** Waits for the button, then presses it. */
const press = async (p, words) => {
  await p.waitForFunction((t) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(t) && !x.disabled); b?.click(); return !!b; }, { timeout: 15_000, polling: 200 }, words)
    .catch(() => { throw new Error(`no button "${words}"`); });
  await sleep(300);
};
const see = (p, words, timeout = 15_000) => p.waitForFunction((w) => document.body.textContent.includes(w), { timeout }, words).catch(() => { throw new Error(`never saw "${words}"`); });

try {
  for (const name of ['a', 'b']) {
    const p = await (await browser.createBrowserContext()).newPage();
    players.push(p);
    p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    p.on('response', (r) => { if (r.status() >= 400) errors.push(`${name}: ${r.status()} ${r.url().split('?')[0]}`); });
    await p.setViewport({ width: 844, height: 390 });
    await p.goto(site);
    await p.waitForSelector('h1');
  }
  const [a, b] = players;
  await press(players[0], 'Log in / Register'); await players[0].waitForSelector('[type=email]'); await players[0].screenshot({ path: `${shots}/site-login.png` }); await players[0].click('[aria-label=Back]');
  ok('the login form opens from the home screen');
  await Promise.all(players.map(async (p) => { await press(p, 'Rewards'); await press(p, 'Collect today'); await see(p, 'You got 500 coins'); await p.click('[aria-label=Back]'); }));
  ok('both got an account and the daily reward');
  await press(a, 'Friends'); await press(b, 'Friends');
  const code = await (await a.waitForSelector('[data-code]')).evaluate((e) => e.textContent);
  await b.type('[aria-label="Friend code"]', code); await press(b, 'Add friend'); await see(b, 'Request sent');
  await a.click('[aria-label=Back]'); await press(a, 'Friends'); await press(a, 'Accept'); await see(a, 'Online');
  await b.click('[aria-label=Back]');
  ok('they became friends');
  await press(a, 'Invite'); await see(a, 'Pick a table'); await a.click('[aria-label^="The Crimson Lounge"], [aria-label^="Crimson Lounge"]');
  await press(b, 'See room'); await press(b, 'Pay and play');
  await Promise.all(players.map((p) => p.waitForSelector('[data-track]', { timeout: 15_000 })));
  ok('the invite opened the same table for both');
  let moves = 0;
  for (const until = Date.now() + 45_000; moves < 4 && Date.now() < until; await sleep(100)) for (const p of players) {
    const status = await text(p, '[role=status]');
    if (!status.startsWith('Your turn')) continue;
    let played = false;
    for (const card of await p.$$('[aria-label="Your hand"] button')) {
      await card.evaluate((c) => { if (c.getAttribute('aria-pressed') !== 'true') c.click(); });
      await sleep(60);
      if ((played = await p.evaluate(() => { const s = document.querySelector('[data-slot]:not(:disabled)'); s?.click(); return !!s; }))) break;
    }
    // The turn may have passed in the meantime.
    if (!played && !(await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.startsWith('TRADE ALL') && !x.disabled); b?.click(); return !!b; }))) continue;
    await p.waitForFunction((s) => document.querySelector('[role=status]').textContent !== s, { timeout: 10_000 }, status);
    moves++;
  }
  if (moves < 4) throw new Error(`only ${moves} moves were played`);
  ok(`${moves} moves arrived on both sides`);
  await Promise.all(players.map((p, i) => p.screenshot({ path: `${shots}/site-table-${i}.png` })));
  const c = await a.browserContext().newPage();
  await c.setViewport({ width: 844, height: 390 });
  await c.goto(site); await press(c, 'Ranks'); await c.waitForSelector('.rank-bar'); await sleep(1500);
  await c.screenshot({ path: `${shots}/site-ranks.png` });
  await c.goto(`${site}/admin`); await sleep(2500); await c.screenshot({ path: `${shots}/site-admin.png` });
  ok('ranks and admin pages open');
} catch (e) {
  errors.push(e.message);
  await Promise.all(players.map((p, i) => p.screenshot({ path: `${shots}/site-fail-${i}.png` })));
} finally {
  for (const p of players) {
    const token = await p.evaluate(() => { for (const v of Object.values(localStorage)) { const m = /"access_token":"([^"]+)"/.exec(v); if (m) return m[1]; } }).catch(() => null);
    if (!token) { errors.push('no session found, so an account may be left over'); continue; }
    const r = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/match`, { method: 'POST', headers: { apikey: env.VITE_SUPABASE_ANON_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{"op":"delete_account"}' });
    if (r.ok) ok('account deleted'); else errors.push(`could not delete an account: ${await r.text()}`);
  }
  await browser.close();
}
console.log(errors.length ? `FAIL\n${errors.join('\n')}` : 'site: ok');
process.exit(errors.length ? 1 : 0);

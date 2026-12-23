// Collects rewards, wins a match and gains a level against tests/stub.mjs, and checks that each one is celebrated.
// Pictures are taken in the middle of the animations. Set CHROME and SHOTS to override.
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { build, preview } from 'vite';
import { xpAt } from '../supabase/functions/_shared/engine/index.ts';
import { startStub } from './stub.mjs';

const outDir = 'node_modules/.celebrate-test', shots = process.env.SHOTS ?? 'test-shots';
mkdirSync(shots, { recursive: true });
process.env.VITE_SUPABASE_URL = 'http://localhost:4191';
process.env.VITE_SUPABASE_ANON_KEY = 'test';
const { db, api } = await startStub(4191);
await build({ logLevel: 'error', build: { outDir, emptyOutDir: false } });
const web = await preview({ logLevel: 'error', preview: { port: 4190 }, build: { outDir } });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
  args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
async function player(size, calm) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: size[0], height: size[1] });
  if (calm) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://localhost:4190');
  await page.waitForSelector('h1');
  return page;
}
const click = (p, text) => p.evaluate((t) => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(t) && !x.disabled);
  b?.click();
  return !!b;
}, text);
const until = (p, what, test, timeout = 12_000) => p.waitForFunction(test, { timeout, polling: 30 }).catch(() => errors.push(`never happened: ${what}`));
const shot = (p, name) => p.screenshot({ path: `${shots}/celebrate-${name}.png` });
const shown = (p) => p.$eval('[data-balance]', (e) => Number(e.textContent.replace(/\D/g, '')));
const idOf = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('CapacitorStorage.midpoint.profile')).owner);

try {
  const [a, b, calm] = await Promise.all([player([844, 390]), player([1366, 800]), player([844, 390], true)]);
  // Coins fly to the balance, which only then counts up.
  await Promise.all([[a, 'phone'], [b, 'desktop']].map(async ([p, size]) => {
    await click(p, 'Rewards'); await sleep(400); await shot(p, `rewards-${size}`);
    await click(p, 'Collect today');
    await until(p, 'coins flying', () => document.querySelectorAll('.celebrate .fly-coin').length > 5);
    if (await shown(p) !== 10_000) errors.push('the balance went up before the coins arrived');
    await sleep(300); await shot(p, `coins-${size}`);
    await until(p, 'the balance reaching 10,500', () => document.querySelector('[data-balance]').textContent.includes('10,500'));
    await until(p, 'the coins being cleared away', () => !document.querySelector('.celebrate').children.length);
    await shot(p, `collected-${size}`);
  }));
  // Someone who asked their device for less motion gets the result at once.
  await click(calm, 'Rewards'); await sleep(300); await click(calm, 'Collect today');
  await until(calm, 'the calm balance', () => document.querySelector('[data-balance]').textContent.includes('10,500'));
  if (await calm.$('.celebrate > i')) errors.push('coins fly although less motion was asked for');

  await db.query('update profiles set xp = $1, coins = 50000', [xpAt(5) - 10]);
  await Promise.all([a, b].map(async (p) => { await p.reload(); await p.waitForSelector('h1'); }));
  await until(b, 'the new balance', () => document.querySelector('[data-balance]').textContent.includes('50,000'));
  await click(a, 'CHOOSE A TABLE'); await a.waitForSelector('.venue:not(:disabled)');
  await a.$eval('.venue:not(:disabled)', (e) => e.click());
  const code = await (await a.waitForFunction(() => document.body.innerText.match(/\b\d{4}\b/)?.[0], { timeout: 8000 })).jsonValue();
  await b.goto(`http://localhost:4190/?room=${code}`);
  await until(b, 'the invitation', () => document.body.textContent.includes('Pay and play'));
  await click(b, 'Pay and play');
  await Promise.all([[a, 'phone'], [b, 'desktop']].map(async ([p, size]) => {
    await until(p, 'the introduction', () => document.querySelector('.intro'));
    await sleep(900); await shot(p, `intro-${size}`);
    await until(p, 'the introduction ending', () => !document.querySelector('.intro'));
  }));

  // Points fly to the portrait before the score changes.
  await sleep(600);
  let scored = false;
  for (let i = 0; i < 12 && !scored; i++) {
    for (const p of [a, b]) {
      if (scored || !(await p.$eval('[role=status]', (e) => /^Your turn/.test(e.textContent)))) continue;
      let played = false;
      for (const card of await p.$$('[aria-label="Your hand"] button')) {
        await card.evaluate((c) => { if (c.getAttribute('aria-pressed') !== 'true') c.click(); });
        await sleep(50);
        if ((played = await p.evaluate(() => { const s = document.querySelector('[data-slot]:not(:disabled)'); s?.click(); return !!s; }))) break;
      }
      if (!played) { await click(p, 'TRADE ALL'); await sleep(1500); continue; }
      scored = true;
      await until(p, 'points flying', () => document.querySelector('.celebrate .fly-point'));
      await sleep(200); await shot(p, 'points');
      await until(p, 'the score going up', () => Number(document.querySelector('.portrait-you .score').textContent) > 0);
    }
    await sleep(300);
  }
  if (!scored) errors.push('nobody could play a card');

  await b.click('[aria-label=Menu]'); await sleep(100); await click(b, 'LEAVE'); await sleep(200);
  await b.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].find((x) => x.textContent === 'Leave').click());
  await until(a, 'the win', () => document.querySelector('[role=dialog]')?.textContent.includes('YOU WIN'));
  await until(a, 'gold falling', () => document.querySelectorAll('.fleck').length > 20);
  await sleep(700); await shot(a, 'win');
  await until(b, 'the loss', () => document.querySelector('[role=dialog]')?.textContent.includes('YOU LOSE'));
  await sleep(300);
  if (await b.$('.fleck')) errors.push('gold falls for the loser');

  await until(a, 'the level', () => document.querySelector('.level-up'));
  await sleep(1900); await shot(a, 'level-phone');
  for (const [size, width, height] of [['narrow', 390, 844], ['desktop', 1366, 800], ['small', 640, 360]]) {
    await a.setViewport({ width, height }); await sleep(250); await shot(a, `level-${size}`);
    const cut = await a.evaluate(() => [...document.querySelectorAll('.level-number, .level-new li, .level-up button, .level-up p')].some((e) => {
      const r = e.getBoundingClientRect();
      return r.top < 0 || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight;
    }));
    if (cut) errors.push(`the level does not fit ${size}`);
  }
  await click(a, 'Continue');
  await until(a, 'the level closing', () => !document.querySelector('.level-up'));
  await click(a, 'Leave table'); await sleep(200);
  const { coins } = (await db.query('select coins::int from profiles where id = $1', [await idOf(a)])).rows[0];
  await a.waitForFunction((n) => document.querySelector('[data-balance]')?.textContent === n, { timeout: 5000 }, coins.toLocaleString('en'))
    .catch(() => errors.push(`home should count up to ${coins}`));
  await shot(a, 'home');
} catch (e) {
  errors.push(e.stack);
}
console.log(errors.length ? `celebrate: PROBLEMS\n  ${errors.join('\n  ')}` : 'celebrate: ok');
await browser.close();
await web.close();
api.close();
process.exit(errors.length ? 1 : 0);

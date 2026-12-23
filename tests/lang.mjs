// Goes through the screens in every language, and through a tied match. Uses the real match service and SQL. Set CHROME and SHOTS to override.
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { build, preview } from 'vite';
import { SIZES, clashes } from './fit.mjs';
import { startStub } from './stub.mjs';

const shots = process.env.SHOTS ?? 'test-shots';
mkdirSync(shots, { recursive: true });
process.env.VITE_SUPABASE_URL = 'http://localhost:4187';
process.env.VITE_SUPABASE_ANON_KEY = 'test';
const { db, api } = await startStub(4187);
const outDir = 'node_modules/.lang-test';
await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
const web = await preview({ logLevel: 'error', preview: { port: 4186 }, build: { outDir } });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
  args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const NAMES = { fr: 'Français', ar: 'العربية', es: 'Español', de: 'Deutsch', pt: 'Português' };

async function open(size, accept) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${accept}: ${e.message}`));
  await page.evaluateOnNewDocument((l) => Object.defineProperty(navigator, 'languages', { get: () => [l, 'en'] }), accept);
  await page.setViewport({ width: size[0], height: size[1] });
  await page.goto('http://localhost:4186');
  await page.waitForSelector('.dock');
  await sleep(500);
  return page;
}
/** Text that leaves the screen, is cut off, or spills out of its button. */
const spills = (page) => page.evaluate(() => [...document.querySelectorAll('main *')].filter((e) => {
  const r = e.getBoundingClientRect();
  if (!r.width || e.closest('[aria-hidden]') || e.closest('.sr-only') || e.matches('.plane, .track, main > div, img, svg, svg *')) return false;
  if (r.right > innerWidth + 2 || r.left < -2) return true;
  if (!e.matches('button, .portrait-name, .portrait-state')) return false;
  // Measured on the letters themselves, because decoration may stick out.
  const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), range = document.createRange();
  while (walk.nextNode()) {
    range.selectNodeContents(walk.currentNode);
    for (const l of range.getClientRects()) if (l.width && !walk.currentNode.parentElement.closest('[aria-hidden], .deck-fan') && (l.right > r.right + 1 || l.left < r.left - 1 || l.bottom > r.bottom + 3 || l.top < r.top - 3)) return true;
  }
  return false;
}).slice(0, 4).map((e) => `${e.className?.toString().slice(0, 20)} "${e.textContent.slice(0, 40)}"`));

async function language(id) {
  const words = (await import(`../src/lang/${id}.ts`)).default;
  for (const [size, box] of Object.entries(SIZES)) {
    const page = await open(box, `${id}-XX`);
    const where = `${id} ${size}`;
    const look = async (name) => {
      await sleep(250);
      if (['phone', 'narrow', 'small'].includes(size)) await page.screenshot({ path: `${shots}/${id}-${size}-${name}.png` });
      const bad = [...await spills(page), ...await clashes(page)];
      // Side by side, both bets keep their title, choices and button at the same height, inside the card.
      bad.push(...await page.evaluate(() => {
        const [a, b] = [...document.querySelectorAll('.bet')];
        if (!b || Math.abs(a.getBoundingClientRect().top - b.getBoundingClientRect().top) > 2) return [];
        const out = ['.versus', '.choice', '.neon'].filter((q) => Math.abs(a.querySelector(q).getBoundingClientRect().top - b.querySelector(q).getBoundingClientRect().top) > 1.5).map((q) => `${q} is not level`);
        for (const c of [a, b]) for (const s of c.querySelectorAll('.versus svg')) { const r = s.getBoundingClientRect(), k = c.getBoundingClientRect(), w = c.querySelector('.versus > span').getBoundingClientRect(); if (r.left < k.left || r.right > k.right || (r.right > w.left && r.left < w.right)) out.push('a title is too wide'); }
        return out;
      }));
      if (bad.length) problems.push(`${where} ${name}: ${bad.join(' | ')}`);
    };
    const [lang, dir] = await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir]);
    if (lang !== id || dir !== (id === 'ar' ? 'rtl' : 'ltr')) problems.push(`${where}: started as ${lang} ${dir}`);
    await look('home');
    for (const s of ['Rules', 'Settings', 'Rewards', 'Friends', 'Tournament', 'Ranks']) {
      const found = await page.evaluate((t) => { const b = [...document.querySelectorAll('.dock button')].find((e) => e.textContent.trim().startsWith(t)); b?.click(); return !!b; }, words[s]);
      if (!found) { problems.push(`${where}: no ${s}`); continue; }
      await look(s.toLowerCase());
      if (s === 'Settings') {
        const chosen = await page.$eval('[role=radio][lang][aria-checked=true]', (e) => e.textContent);
        if (chosen !== NAMES[id]) problems.push(`${where}: the picker shows ${chosen}`);
      }
      await page.click(`[aria-label="${words.Back}"]`); await sleep(100);
    }
    // The table itself.
    await page.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith(t)).click(), words.BET);
    await page.waitForSelector('[data-track]', { timeout: 15000 }); await sleep(1500);
    await look('table');
    await page.click(`[aria-label="${words.Menu}"]`); await sleep(100); await look('menu');
    await page.evaluate((t) => [...document.querySelectorAll('.corner button')].find((b) => b.textContent === t).click(), words.LEAVE); await sleep(400);
    await look('leave');
    await page.browserContext().close();
  }
}

async function tie() {
  const page = await open(SIZES.phone, 'en');
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('BET')).click());
  await page.waitForSelector('[data-track]', { timeout: 15000 });
  await page.waitForFunction(() => /^Your turn/.test(document.querySelector('[role=status]').textContent), { timeout: 15000 });
  await sleep(500);
  // Everything but the last slot is filled, and the House holds only Kings: its King makes it 12 all, with 1 midpoint each.
  const owner = await page.evaluate(() => JSON.parse(localStorage.getItem('CapacitorStorage.midpoint.profile')).owner);
  const { rows: [match] } = await db.query(`select id, state from matches where p0 = $1 and status = 'active'`, [owner]);
  const s = match.state;
  const card = (id, rank) => ({ id, rank, suit: id % 4 });
  s.board = Array.from({ length: 13 }, (_, i) => (i < 12 ? { card: card(i, i + 1), by: i % 2 } : null));
  s.hands[1] = [13, 14, 15, 16].map((id) => card(id, 13));
  s.deck = Array.from({ length: 12 }, (_, i) => card(20 + i, 1 + (i % 12)));
  Object.assign(s, { scores: [12, 10], midpoints: [1, 1], turn: 0, stealable: [] });
  await db.query('update matches set state = $2 where id = $1', [match.id, JSON.stringify(s)]);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('TRADE ALL')).click());
  await page.waitForSelector('[role=dialog][aria-label="Sudden Death"]', { timeout: 15000 });
  await sleep(1800);
  await page.screenshot({ path: `${shots}/tie.png` });
  const text = await page.$eval('[role=dialog]', (e) => e.textContent);
  if (!/Points: 12 each. Midpoints: 1 each/.test(text)) problems.push(`tie: ${text}`);
  const cards = () => page.$$eval('[data-slot] [data-card-id]', (c) => c.length);
  await sleep(4000);
  if (await cards()) problems.push('the House played while the tie was being explained');
  await page.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].at(-1).click());
  await page.waitForFunction(() => !document.querySelector('[role=dialog]') && /^Your turn/.test(document.querySelector('[role=status]').textContent), { timeout: 10000 })
    .catch(() => problems.push('the match did not go on after the tie'));
  await page.screenshot({ path: `${shots}/tie-after.png` });
  await page.browserContext().close();
}

await Promise.all([tie().catch((e) => problems.push(`tie: ${e.message}`)), ...Object.keys(NAMES).map((id) => language(id).catch((e) => problems.push(`${id}: ${e.message}`)))]);
await browser.close();
await web.close();
api.close();
console.log(problems.length ? `PROBLEMS\n${problems.join('\n')}` : 'languages and tie: ok');
process.exit(problems.length ? 1 : 0);

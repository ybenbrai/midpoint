// Plays practice matches in Chrome at several sizes, by tapping and dragging.
// It builds the game without a server, so nothing here can touch the live project. Set CHROME and SHOTS to override.
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { build, preview } from 'vite';
import { SIZES, clashes } from './fit.mjs';

const port = Number(process.env.PORT ?? 4179);
const shots = process.env.SHOTS ?? 'test-shots';
mkdirSync(shots, { recursive: true });
process.env.VITE_SUPABASE_URL = '';
process.env.VITE_SUPABASE_ANON_KEY = '';
const outDir = `node_modules/.play-test-${port}`;
await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
const server = await preview({ preview: { port }, logLevel: 'error', build: { outDir } });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: [...(process.env.NO_GPU ? ['--disable-gpu'] : ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']), '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
// SIZES=phone,desktop runs only those.
const sizes = Object.fromEntries(Object.entries(SIZES).filter(([n]) => !process.env.SIZES || process.env.SIZES.split(',').includes(n)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(name, [width, height]) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const touch = name === 'phone' || name === 'small';
  await page.setViewport({ width, height, isMobile: touch, hasTouch: touch });
  const cdp = await page.createCDPSession();
  const finger = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await page.goto(`http://localhost:${port}`);
  const shot = (s) => page.screenshot({ path: `${shots}/${name}-${s.replaceAll(' ', '-')}.png` });
  const button = (text) => page.evaluateHandle((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(t)) ?? null, text);
  const click = async (text) => { const b = (await button(text)).asElement(); if (!b) throw new Error(`${name}: no "${text}" button`); await b.evaluate((e) => e.click()); };
  const overflow = async (where) => {
    const look = () => page.evaluate(() => [...document.querySelectorAll('main *')].filter((e) => {
      const r = e.getBoundingClientRect();
      // The track surface, decorative art and a mid-shake camera may cross the edges. Everything else is checked.
      return r.width && !e.matches('.plane, .track, main > div, img[alt=""]') && !e.closest('[aria-hidden]') && (r.right > innerWidth + 2 || r.left < -2 || (document.querySelector('[data-track]') && !e.closest('[role=dialog]') && r.bottom > innerHeight + 2));
    }).slice(0, 3).map((e) => `${e.tagName} ${e.textContent.slice(0, 30)}`));
    // A card springing back from a drag can dip past the edge for a moment, so only what stays there counts.
    let wide = await look();
    if (wide.length) { await sleep(600); wide = await look(); }
    if (wide.length) errors.push(`off screen on ${where}: ${wide.join(' | ')}`);
    const over = await clashes(page);
    if (over.length) errors.push(`${where}: ${over.join(' | ')}`);
  };
  await page.waitForSelector('h1');
  await sleep(400);
  if (name === 'small') {
    // Held upright, the game asks to be turned, and it carries on once it is.
    const asked = () => page.$eval('.turn', (e) => getComputedStyle(e).display !== 'none');
    await page.setViewport({ width: height, height: width, isMobile: true, hasTouch: true }); await sleep(300); await shot('turn');
    if (!(await asked())) errors.push('an upright phone is not asked to turn');
    await page.setViewport({ width, height, isMobile: true, hasTouch: true }); await sleep(300);
    if (await asked()) errors.push('a phone on its side is still asked to turn');
  }
  await shot('home'); await overflow('home');
  for (const s of ['Rules', 'Guest', 'Settings', 'Rewards', 'Friends', 'Tournament', 'Ranks']) { await click(s); await sleep(250); await shot(s.toLowerCase()); await overflow(s); await page.click('[aria-label=Back]'); }
  // Each size plays with a different deck, table and numbers, and the choices survive a reload.
  const deck = { phone: 'Cathedral', small: 'Frostbound', narrow: 'Pharaoh', desktop: 'Wildwood' }[name];
  const table = { phone: 'Tidewater', small: 'Hive', narrow: 'Midnight', desktop: 'Lotus' }[name];
  const numbers = { phone: 'Crystal', small: 'Console', narrow: 'Thorn', desktop: 'Petal' }[name];
  await click('Settings');
  await page.click('[aria-label="Change avatar"]'); await sleep(300); await shot('avatars'); await overflow('avatars');
  for (const label of [`${deck} King`, deck, table, numbers]) await page.$eval(`[role=radio][aria-label="${label}"]`, (e) => e.click());
  await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].find((e) => e.textContent === 'Vivid').click()); await sleep(100);
  await page.$eval('[aria-label="Vivid violet 3"]', (e) => e.click());
  await page.reload(); await page.waitForSelector('h1'); await click('Settings');
  if (await page.$$eval('[role=radio][aria-checked=true]', (r) => r.map((e) => e.getAttribute('aria-label') ?? e.textContent).join()) !== `English,${deck},${table},${numbers},Vivid violet 3,Match cardsIn use,Hollow Choir`) errors.push('settings were not remembered');
  await page.click('[aria-label=Back]');
  await click('Easy'); await click('PLAY');
  await sleep(900);
  await page.waitForFunction(() => !document.querySelector('.invisible'), { timeout: 8000 });
  const open = await page.$$eval('[aria-label$="hand"]:not([aria-label="Your hand"]) [role=img]', (c) => c.map((e) => e.getAttribute('aria-label')));
  if (open.length !== 4 || !open.every((l) => /^Joker$| of /.test(l))) errors.push(`opponent hand is not open: ${open}`);
  let moves = 0, drags = 0, jokerDrags = 0, midShot = false, jokerShot = false, popShot = false, tradeTested = false, putDownTested = false;
  const until = Date.now() + 120_000;
  while (Date.now() < until) {
    const s = await page.evaluate(() => ({
      over: !!document.querySelector('[role=dialog]'), tied: !!document.querySelector('[role=dialog][aria-label="Sudden Death"]'),
      status: document.querySelector('[role=status]')?.textContent ?? '',
      cards: [...document.querySelectorAll('[aria-label="Your hand"] button')].map((b) => b.getAttribute('aria-label')),
      filled: document.querySelectorAll('[data-slot] [data-card-id]').length,
      board: [...document.querySelectorAll('[data-slot] [data-card-id]')].map((e) => e.dataset.cardId).join(),
    }));
    if (s.tied) { await click('Play on'); await sleep(600); continue; }
    if (s.over) break;
    if (!/^Your turn|Go again/.test(s.status)) { await sleep(100); continue; }
    if (!tradeTested) {
      // Trade the first card, then make sure its replacement is refused.
      const first = async () => (await page.$$('[aria-label="Your hand"] button'))[0].evaluate((b) => { if (b.getAttribute('aria-pressed') !== 'true') b.click(); });
      await first(); await sleep(60);
      if (await page.$('[data-swap]:not(:disabled)')) {
        tradeTested = true;
        await page.$eval('[data-swap]', (b) => b.click()); await sleep(1300);
        await first(); await sleep(60);
        if (await page.$('[data-swap]:not(:disabled)')) errors.push('a just-traded card could be traded again');
        await shot('locked');
        continue;
      }
    }
    if (!putDownTested) {
      // Playable cards burn, and the flames move.
      const pixels = () => page.$$eval('[aria-label="Your hand"] .fire canvas', (all) => all.map((c) => {
        if (!c.width) return '';
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let lit = 0, sum = 0;
        for (let i = 3; i < d.length; i += 4) { if (d[i] > 40) lit++; sum = (sum * 31 + d[i]) % 1e9; }
        return lit > 50 ? String(sum) : '';
      }));
      await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="Your hand"] .fire canvas')].some((c) => c.width > 2), { timeout: 3000 }).catch(() => {});
      await sleep(500);
      const before = await pixels(); await sleep(250); const after = await pixels();
      if (process.env.NO_GPU) {
        const glows = await page.$$eval('[aria-label="Your hand"] .fire', (all) => all.some((f) => f.style.boxShadow));
        if (!glows) errors.push('playable cards have no glow without a GPU');
      } else if (!before.some((v, i) => v && after[i] && v !== after[i])) errors.push('the fire on playable cards is missing or frozen');
      // Right-clicking the selected card, or the table, puts it back without playing it.
      putDownTested = true;
      const selected = () => page.$$eval('[aria-label="Your hand"] button[aria-pressed="true"]', (b) => b.length);
      for (const where of ['[aria-label="Your hand"] button', '[data-track]']) {
        const first = (await page.$$('[aria-label="Your hand"] button'))[0];
        await first.evaluate((b) => { if (b.getAttribute('aria-pressed') !== 'true') b.click(); }); await sleep(100);
        if (await selected() !== 1) errors.push('card was not selected');
        await (await page.$(where)).click({ button: 'right' }); await sleep(100);
        if (await selected() !== 0) errors.push(`right-click on ${where} did not deselect`);
      }
      // A second click on any card puts it back too, and never plays it.
      const board = () => page.$$eval('[data-slot] [data-card-id]', (c) => c.length);
      const full = await board();
      for (let i = 0; i < s.cards.length; i++) {
        const card = (await page.$$('[aria-label="Your hand"] button'))[i];
        for (const want of [1, 0]) {
          await card.evaluate((b) => b.click()); await sleep(80);
          if (await selected() !== want) errors.push(`click on ${s.cards[i]}: ${want ? 'not selected' : 'not put back'}`);
        }
      }
      if (await board() !== full) errors.push('a second click played the card');
    }
    let played = false;
    for (let i = 0; i < s.cards.length && !played; i++) {
      const handles = await page.$$('[aria-label="Your hand"] button');
      await handles[i].evaluate((b) => { if (b.getAttribute('aria-pressed') !== 'true') b.click(); });
      await sleep(60);
      const target = await page.$('[data-slot]:not(:disabled)');
      if (!target) continue;
      if (s.cards[i] === 'Joker' && !jokerShot) { jokerShot = true; await sleep(300); await shot('joker'); }
      else if (s.filled >= 5 && !midShot) { midShot = true; await sleep(400); await shot('table'); await overflow('table'); }
      if (moves % 2) {
        await sleep(700); // let the card settle before grabbing it
        const a = await handles[i].boundingBox(), b = await target.boundingBox();
        const from = [a.x + a.width / 2, a.y + a.height / 2], to = [b.x + b.width / 2, b.y + b.height / 2];
        // Under a finger the card floats higher, so the finger stays below the place it aims for.
        if (touch) { to[1] += a.height * 0.6; await finger('touchStart', ...from); }
        else { await page.mouse.move(...from); await page.mouse.down(); }
        for (let k = 1; k <= 8; k++) {
          const at = from.map((v, n) => v + ((to[n] - v) * k) / 8);
          if (touch) { await finger('touchMove', ...at); await sleep(16); } else await page.mouse.move(...at);
        }
        // The guide shows once the drag has registered, which can take a few frames on a busy machine.
        await page.waitForSelector('.guide', { timeout: 3000 }).catch(() => errors.push(`${s.cards[i]} never lifted`));
        if (touch) await finger('touchMove', to[0] + 1, to[1]); else await page.mouse.move(to[0] + 1, to[1]);
        await page.waitForSelector('.ghost', { timeout: 2000 }).catch(async () => {
          const seen = await page.evaluate(() => ({ status: document.querySelector('[role=status]')?.textContent, guide: !!document.querySelector('.guide'), aimed: document.querySelector('.slot-aimed')?.dataset.slot, trade: !!document.querySelector('.area-trade-over') }));
          errors.push(`no ghost preview for ${s.cards[i]}, from ${from.map(Math.round)} to ${to.map(Math.round)}: ${JSON.stringify(seen)}`);
          await shot('no-ghost');
        });
        if (drags === 0) { await sleep(250); await shot('drag'); }
        if (touch) await finger('touchEnd'); else await page.mouse.up();
        // Which cards lie there, not how many: a Joker that is stolen or taken back leaves the number the same.
        await page.waitForFunction((was) => [...document.querySelectorAll('[data-slot] [data-card-id]')].map((e) => e.dataset.cardId).join() !== was, { timeout: 4000 }, s.board)
          .catch(() => errors.push(`drag of ${s.cards[i]} did not land. Before: ${s.status}`));
        if (/the Joker on/.test(s.status)) jokerDrags++;
        drags++;
      } else await target.evaluate((b) => b.click());
      if (!popShot && moves > 2) { popShot = true; await sleep(650); await shot('score'); }
      played = true;
      moves++;
    }
    if (!played) await click('TRADE ALL');
    await sleep(80);
  }
  await sleep(3000);
  if (await page.$('.invisible')) errors.push('a card never landed');
  await shot('end');
  const ended = !!(await page.$('[role=dialog]'));
  if (!ended) errors.push('match did not end in time');
  else {
    await click('Leave table'); await sleep(200);
    await click('Guest'); await sleep(200); if (!(await page.$('main li'))) errors.push('match missing from history');
    await page.reload(); await page.waitForSelector('h1'); await sleep(200); await click('Guest'); await sleep(200); if (!(await page.$('main li'))) errors.push('history lost on reload'); }
  await context.close();
  console.log(`${name}: ended=${ended} moves=${moves} traded=${tradeTested} drags=${drags} (${jokerDrags} with a Joker to win) ${errors.length ? `PROBLEMS\n  ${errors.join('\n  ')}` : 'ok'}`);
  return errors.length;
}
const results = await Promise.allSettled(Object.entries(sizes).map(([n, s]) => run(n, s)));
for (const r of results) if (r.status === 'rejected') console.log('FAILED', r.reason);
await browser.close();
await server.close();
process.exit(results.some((r) => r.status === 'rejected' || r.value) ? 1 : 0);

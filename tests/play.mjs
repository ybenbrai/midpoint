// Plays the built game in Chrome at several sizes, by tapping and dragging.
// Usage: npm run build && npm run test:browser   (set CHROME and SHOTS to override)
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';

const port = Number(process.env.PORT ?? 4179);
const shots = process.env.SHOTS ?? 'test-shots';
mkdirSync(shots, { recursive: true });
const server = await preview({ preview: { port }, logLevel: 'error' });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: [...(process.env.NO_GPU ? ['--disable-gpu'] : ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']), '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
const all = { phone: [390, 844], small: [320, 568], sideways: [844, 390], desktop: [1366, 800] };
// SIZES=phone,desktop runs only those.
const sizes = Object.fromEntries(Object.entries(all).filter(([n]) => !process.env.SIZES || process.env.SIZES.split(',').includes(n)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(name, [width, height]) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.setViewport({ width, height });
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
  };
  await page.waitForSelector('h1');
  await sleep(400);
  await shot('home'); await overflow('home');
  for (const s of ['HOW TO PLAY', 'Guest', 'SETTINGS']) { await click(s); await sleep(250); await shot(s.toLowerCase()); await overflow(s); await page.click('[aria-label=Back]'); }
  // Each size plays with a different deck, table and numbers, and the choices survive a reload.
  const deck = { phone: 'Cathedral', small: 'Frostbound', sideways: 'Pharaoh', desktop: 'Wildwood' }[name];
  const table = { phone: 'Tidewater', small: 'Hive', sideways: 'Midnight', desktop: 'Lotus' }[name];
  const numbers = { phone: 'Crystal', small: 'Console', sideways: 'Thorn', desktop: 'Petal' }[name];
  await click('SETTINGS');
  await page.click('[aria-label="Change avatar"]'); await sleep(300); await shot('avatars'); await overflow('avatars');
  for (const label of [`${deck} King`, deck, table, numbers]) await page.$eval(`[role=radio][aria-label="${label}"]`, (e) => e.click());
  await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].find((e) => e.textContent === 'Vivid').click()); await sleep(100);
  await page.$eval('[aria-label="Vivid violet 3"]', (e) => e.click());
  await page.reload(); await page.waitForSelector('h1'); await click('SETTINGS');
  if (await page.$$eval('[role=radio][aria-checked=true]', (r) => r.map((e) => e.getAttribute('aria-label') ?? e.textContent).join()) !== `${deck},${table},${numbers},Vivid violet 3,Match cardsIn use,Hollow Choir`) errors.push('settings were not remembered');
  await page.click('[aria-label=Back]');
  await click('Easy');
  // Each level has its own price, and richer venues stay shut until the balance covers them.
  for (const [level, bet] of [['Medium', '2,000'], ['Hard', '5,000'], ['Easy', '500']]) { await click(level); await sleep(30); if (!(await page.$(`[aria-label="Bet ${bet} against house"]`))) errors.push(`${level} does not cost ${bet}`); }
  await click('CHOOSE A TABLE'); await sleep(400); await shot('venues'); await overflow('venues');
  if (await page.$('.venue')) {
    const open = await page.$$eval('.venue:not(:disabled)', (v) => v.length);
    if (open !== 3) errors.push(`${open} venues are open with 10,000 coins`);
  }
  await page.click('[aria-label=Back]');
  await click('BET500');
  await sleep(900);
  await page.waitForFunction(() => !document.querySelector('.invisible'), { timeout: 8000 });
  const open = await page.$$eval('[aria-label$="hand"]:not([aria-label="Your hand"]) [role=img]', (c) => c.map((e) => e.getAttribute('aria-label')));
  if (open.length !== 4 || !open.every((l) => /^Joker$| of /.test(l))) errors.push(`opponent hand is not open: ${open}`);
  let resumed = false;
  let moves = 0, drags = 0, midShot = false, jokerShot = false, popShot = false, tradeTested = false, putDownTested = false;
  const until = Date.now() + 120_000;
  while (Date.now() < until) {
    const s = await page.evaluate(() => ({
      over: !!document.querySelector('[role=dialog]'),
      status: document.querySelector('[role=status]')?.textContent ?? '',
      cards: [...document.querySelectorAll('[aria-label="Your hand"] button')].map((b) => b.getAttribute('aria-label')),
      filled: document.querySelectorAll('[data-slot] [data-card-id]').length,
    }));
    if (s.over) break;
    if (!/^Your turn|Go again/.test(s.status)) { await sleep(100); continue; }
    if (moves === 1 && !resumed) {
      // The app is closed mid-match. The match must still be there afterwards.
      const table = () => page.evaluate(() => [...document.querySelectorAll('[data-slot], [aria-label="Your hand"] button')].map((e) => e.getAttribute('aria-label').replace(/\. (Play|Steal).*/, '')).join());
      const before = await table();
      await page.reload(); await page.waitForSelector('h1'); await shot('continue');
      if (!(await page.$('[aria-label="Balance 9,500"]'))) errors.push('the bet did not leave the balance'); await overflow('continue');
      await click('Continue your match'); await page.waitForSelector('[aria-label="Your hand"]'); await sleep(900);
      if ((await table()) !== before) errors.push(`the match changed after a restart: ${before} / ${await table()}`);
      resumed = true;
      continue;
    }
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
        await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
        await page.mouse.down();
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
        // The guide shows once the drag has registered, which can take a few frames on a busy machine.
        await page.waitForSelector('.guide', { timeout: 3000 }).catch(() => errors.push(`${s.cards[i]} never lifted`));
        await page.mouse.move(b.x + b.width / 2 + 1, b.y + b.height / 2);
        await page.waitForSelector('.ghost', { timeout: 2000 }).catch(() => errors.push(`no ghost preview for ${s.cards[i]}`));
        if (drags === 0) { await sleep(250); await shot('drag'); }
        await page.mouse.up();
        if (!s.status.includes('steal the Joker')) {
          await page.waitForFunction((n) => document.querySelectorAll('[data-slot] [data-card-id]').length !== n, { timeout: 4000 }, s.filled)
            .catch(() => errors.push(`drag of ${s.cards[i]} did not land`));
        }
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
    const won = (await page.$eval('[role=dialog]', (d) => d.textContent)).includes('YOU WIN');
    await click('Leave table'); await sleep(200);
    if (!(await page.$(`[aria-label="Balance ${won ? '10,500' : '9,500'}"]`))) errors.push(`wrong balance after a ${won ? 'win' : 'loss'}`);
    await click('Guest'); await sleep(200); if (!(await page.$('main li'))) errors.push('match missing from history');
    await page.reload(); await page.waitForSelector('h1'); await sleep(200); await click('Guest'); await sleep(200); if (!(await page.$('main li'))) errors.push('history lost on reload'); }
  await context.close();
  console.log(`${name}: ended=${ended} moves=${moves} traded=${tradeTested} drags=${drags} ${errors.length ? `PROBLEMS\n  ${errors.join('\n  ')}` : 'ok'}`);
  return errors.length;
}
const results = await Promise.allSettled(Object.entries(sizes).map(([n, s]) => run(n, s)));
for (const r of results) if (r.status === 'rejected') console.log('FAILED', r.reason);
await browser.close();
await server.close();
process.exit(results.some((r) => r.status === 'rejected' || r.value) ? 1 : 0);

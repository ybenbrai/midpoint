// Takes the store screenshots and draws the Play Store banner into store/images. Usage: npm run build && node art/store.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';

mkdirSync('store/images', { recursive: true });
const server = await preview({ preview: { port: 4195 }, logLevel: 'error' });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Sizes the stores ask for: CSS size, then how many real pixels per CSS pixel.
const DEVICES = { 'iphone-6.9': [440, 956, 3], 'ipad-13': [1032, 1376, 2], 'android-phone': [412, 732, 2.625], 'android-tablet': [800, 1280, 2] };
const LOOKS = [
  { deck: 'classic', tabletop: 'crimson', numbers: 'match', avatar: 'helm', flame: '#35d6f5' },
  { deck: 'ember', tabletop: 'dragonbone', numbers: 'match', avatar: 'helm', flame: '#ff7a2a' },
  { deck: 'frost', tabletop: 'lotus', numbers: 'match', avatar: 'helm', flame: '#7c33eb' },
];

async function shoot(device, [width, height, deviceScaleFactor]) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width, height, deviceScaleFactor });
  const save = (name) => page.screenshot({ path: `store/images/${device}-${name}.jpg`, type: 'jpeg', quality: 92 });
  const click = (text) => page.evaluate((t) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(t)); b?.click(); return !!b; }, text);
  await page.goto('http://localhost:4195'); await page.waitForSelector('h1');
  for (const [i, look] of LOOKS.entries()) {
    await page.evaluate((look) => {
      localStorage.clear();
      localStorage.setItem('CapacitorStorage.midpoint.profile', JSON.stringify({ name: 'Ace', coins: 185000, history: [], tips: ['pick', 'place', 'joker', 'midpoint', 'steal', 'trade'], difficulty: 'medium', music: false, sound: false, ...look }));
    }, look);
    await page.reload(); await page.waitForSelector('h1'); await sleep(900);
    if (i === 0) await save('1-home');
    await click('BET10,000');
    // Play until the table looks interesting, then hold a card so its slot lights up.
    for (let moves = 0, tries = 0; moves < 3 && tries < 120; tries++) {
      await sleep(250);
      if (!/^Your turn/.test(await page.$eval('[role=status]', (e) => e.textContent)) || await page.$('.invisible')) continue;
      const played = await page.evaluate(async () => {
        for (const c of document.querySelectorAll('[aria-label="Your hand"] button')) {
          if (c.getAttribute('aria-pressed') !== 'true') c.click();
          await new Promise((r) => setTimeout(r, 80));
          const slot = document.querySelector('[data-slot]:not(:disabled)');
          if (slot) { slot.click(); return true; }
        }
        return false;
      });
      if (!played) await click('TRADE ALL');
      moves++;
    }
    for (let k = 0; k < 40 && !/^Your turn/.test(await page.$eval('[role=status]', (e) => e.textContent)); k++) await sleep(250);
    await sleep(1800);
    await page.evaluate(async () => {
      for (const c of document.querySelectorAll('[aria-label="Your hand"] button')) { c.click(); await new Promise((r) => setTimeout(r, 80)); if (document.querySelector('[data-slot]:not(:disabled)')) return; }
      dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await sleep(900);
    await save(`${i + 2}-table`);
  }
  await page.evaluate(() => localStorage.removeItem('CapacitorStorage.midpoint.table'));
  await page.reload(); await page.waitForSelector('h1'); await click('SETTINGS'); await sleep(500);
  await page.evaluate(() => [...document.querySelectorAll('h2')].find((h) => h.textContent === 'Cards').scrollIntoView()); await sleep(1200);
  await save('5-designs');
  await page.close();
}
await Promise.all(Object.entries(DEVICES).map(([d, size]) => shoot(d, size)));

const banner = await browser.newPage();
await banner.setViewport({ width: 1024, height: 500 });
await banner.goto('http://localhost:4195'); await banner.waitForSelector('h1');
await banner.evaluate(() => {
  document.body.innerHTML = `<div style="position:relative;width:1024px;height:500px;overflow:hidden;background:linear-gradient(90deg,rgb(4 6 11/.88),rgb(4 6 11/.25)),url(/tables/dragonbone.webp) center/cover">
    <div style="position:absolute;left:64px;top:140px"><p style="font:400 84px/1 'Poiret One';letter-spacing:.12em;color:#d9bd6c;-webkit-text-stroke:2px #d9bd6c">MIDPOINT</p>
    <p style="margin-top:26px;font:500 30px/1.35 'Roboto Variable';color:#f2f4f6">Land exactly halfway.<br>Score seven.</p></div>
    ${[['ember', 12, -14, 600], ['frost', 13, 0, 716], ['jade', 0, 14, 832]].map(([d, r, a, x]) => `<img src="/decks/${d}/face-${r}.webp" style="position:absolute;left:${x - 40}px;top:120px;width:176px;border-radius:12px;rotate:${a}deg;box-shadow:0 20px 40px #000a">`).join('')}
  </div>`;
});
await sleep(800);
await banner.screenshot({ path: 'store/images/play-banner.png' });
await browser.close();
process.exit(0);

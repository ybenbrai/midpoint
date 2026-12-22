// Records the pieces in score.ts into public/music. Usage: node art/music.mjs [id ...]   (needs Chrome and macOS's afconvert, takes about two minutes)
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';

const vite = await createServer({ server: { port: 4196, hmr: false, watch: null }, logLevel: 'error' });
await vite.listen();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage();
await page.goto('http://localhost:4196');
const work = mkdtempSync(join(tmpdir(), 'music-'));
mkdirSync('public/music', { recursive: true });

const ids = process.argv.length > 2 ? process.argv.slice(2) : ['lounge', 'orbit', 'clock', 'stakes', 'choir'];
await Promise.all(ids.map(async (id) => {
  const { pcm, rate } = await page.evaluate(async (id) => {
    const { record, RATE } = await import('/art/score.ts');
    const { EDGE } = await import('/src/lib/pieces.ts');
    const loop = await record(id);
    const edge = Math.round(EDGE * RATE), n = loop.length;
    const sides = [loop.getChannelData(0), loop.getChannelData(1)];
    const out = new Int16Array((n + edge * 2) * 2);
    for (let i = 0; i < n + edge * 2; i++) for (const side of [0, 1]) out[i * 2 + side] = sides[side][(i - edge + n) % n] * 32767;
    const blob = new Blob([out]);
    return { rate: RATE, pcm: await new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result.split(',')[1]); r.readAsDataURL(blob); }) };
  }, id);
  const data = Buffer.from(pcm, 'base64');
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 4, 28);
  head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  writeFileSync(join(work, `${id}.wav`), Buffer.concat([head, data]));
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '112000', join(work, `${id}.wav`), `public/music/${id}.m4a`]);
  console.log(id);
}));
rmSync(work, { recursive: true });
await browser.close();
await vite.close();
process.exit(0);

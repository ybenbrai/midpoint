import { sfx } from '@/lib/audio';
import { buzz } from '@/lib/haptics';

/** Short-lived pictures above everything else: flying coins, points on their way to a score, falling gold. */
const GOLD = ['#fffbe8', '#ffe08a', '#f2b63c', '#b99a4a', '#5fd0ff'];
let layer: HTMLElement | null = null;

const quiet = () => document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches;
const between = (a: number, b: number) => a + Math.random() * (b - a);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface Point { x: number; y: number }
const middle = (r: { x: number; y: number; width: number; height: number }): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

function piece(className: string, frames: Keyframe[], timing: KeyframeAnimationOptions) {
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'celebrate';
    layer.ariaHidden = 'true';
    document.body.append(layer);
  }
  const el = document.createElement('i');
  el.className = className;
  layer.append(el);
  const run = el.animate(frames, { fill: 'both', ...timing });
  run.onfinish = () => el.remove();
  return el;
}

/** Throws coins out of one thing and into another. Resolves when the first one arrives, which is the time to raise the number. */
export async function flyCoins(from: Element | null | undefined, to: Element | null | undefined, count = 14) {
  if (!from || !to || quiet()) return;
  const a = middle(from.getBoundingClientRect()), b = middle(to.getBoundingClientRect());
  const reach = Math.min(90, innerHeight * 0.16);
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + between(-0.3, 0.3), far = between(0.45, 1) * reach;
    const out = { x: a.x + Math.cos(angle) * far, y: a.y + Math.sin(angle) * far };
    const delay = i * 38, duration = 720;
    piece('fly-coin', [
      { transform: `translate(${a.x}px, ${a.y}px) scale(0.2)`, opacity: 0, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' },
      { transform: `translate(${out.x}px, ${out.y}px) scale(1.15) rotateY(200deg)`, opacity: 1, offset: 0.4, easing: 'cubic-bezier(0.6, 0, 0.9, 0.5)' },
      { transform: `translate(${b.x}px, ${b.y}px) scale(0.6) rotateY(720deg)`, opacity: 1 },
    ], { duration, delay });
    setTimeout(() => {
      sfx.coin(i);
      if (i % 3 === 0) buzz.snap();
      if (to.isConnected) to.animate([{ scale: 1 }, { scale: 1.1 }, { scale: 1 }], 170);
    }, delay + duration);
  }
  await wait(720);
}

/** How long points take to reach the score. */
export const POINTS_TRAVEL = 0.52;
/** The points a card just earned, flying to the player who earned them. */
export function flyPoints(from: { x: number; y: number; w: number; h: number }, to: Element | null, count: number, color: string) {
  if (!to || quiet()) return;
  const a = { x: from.x + from.w / 2, y: from.y + from.h / 2 }, b = middle(to.getBoundingClientRect());
  for (let i = 0; i < count; i++) {
    // Each takes its own curve, so they spread out like a comet's tail.
    const side = between(-60, 60);
    const via = { x: (a.x + b.x) / 2 + side, y: (a.y + b.y) / 2 - Math.abs(side) };
    piece('fly-point', [
      { transform: `translate(${a.x}px, ${a.y}px) scale(0.4)`, opacity: 0 },
      { transform: `translate(${via.x}px, ${via.y}px) scale(1.2)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${b.x}px, ${b.y}px) scale(0.5)`, opacity: 0.9 },
    ], { duration: POINTS_TRAVEL * 1000 - 60, delay: i * 22, easing: 'ease-in' }).style.setProperty('--c', color);
  }
}

/** Gold falling over the whole screen. */
export function shower(count = 60) {
  if (quiet()) return;
  for (let i = 0; i < count; i++) {
    const x = between(0, innerWidth), drift = between(-90, 90), turn = between(400, 1300), coin = i % 9 === 0;
    const el = piece(coin ? 'fly-coin' : 'fleck', [
      { transform: `translate(${x}px, -30px) rotate3d(1, 0.6, 0.2, 0deg)`, opacity: 1 },
      { transform: `translate(${x + drift}px, ${innerHeight * 0.75}px) rotate3d(1, 0.6, 0.2, ${turn * 0.75}deg)`, opacity: 1, offset: 0.75 },
      { transform: `translate(${x + drift * 1.3}px, ${innerHeight + 30}px) rotate3d(1, 0.6, 0.2, ${turn}deg)`, opacity: 0 },
    ], { duration: between(1700, 3200), delay: between(0, 900), easing: 'cubic-bezier(0.3, 0.2, 0.7, 0.9)' });
    if (!coin) el.style.background = GOLD[i % GOLD.length]!;
  }
}

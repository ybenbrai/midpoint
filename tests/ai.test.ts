import { expect, it } from 'vitest';
import { applyAction, createGame, viewFor, type Rng } from '@engine';
import { chooseAction, type Difficulty } from '@/game/ai';

function seeded(seed: number): Rng {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function winRate(a: Difficulty, b: Difficulty, games: number) {
  let wins = 0;
  let slowest = 0;
  for (let g = 0; g < games; g++) {
    const rng = seeded(g + 1);
    let s = createGame(rng);
    let moves = 0;
    while (!s.over) {
      const t = performance.now();
      const action = chooseAction(viewFor(s, s.turn), s.turn === 0 ? a : b, rng);
      slowest = Math.max(slowest, performance.now() - t);
      s = applyAction(s, s.turn, action, rng);
      if (++moves > 500) throw new Error('match did not end');
    }
    if (s.winner === 0) wins++;
  }
  console.log(`${a} beats ${b}: ${((100 * wins) / games).toFixed(1)}%  slowest move ${slowest.toFixed(0)}ms`);
  return wins / games;
}

it('each tier beats the one below, using only legal moves', () => {
  expect(winRate('medium', 'easy', 400)).toBeGreaterThan(0.6);
  expect(winRate('hard', 'medium', 200)).toBeGreaterThan(0.53);
  expect(winRate('hard', 'easy', 200)).toBeGreaterThan(0.7);
});

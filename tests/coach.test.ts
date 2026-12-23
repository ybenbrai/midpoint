import { expect, it } from 'vitest';
import type { Card, PlayerView } from '@engine';
import { tipFor } from '@/game/coach';

const card = (rank: number, id = rank + 100): Card => ({ id, rank, suit: 0 });
const view = (rest: Partial<PlayerView> = {}): PlayerView => ({
  you: 0, turn: 0, hand: [card(2), card(7)], opponentHand: [], deckCount: 30, board: Array(13).fill(null), scores: [0, 0], midpoints: [0, 0], steals: [0, 0],
  stealable: [], justTraded: [], over: false, winner: null, suddenDeath: 0, last: null, seq: 0, ...rest,
});
const board = (...ranks: number[]) => Array.from({ length: 13 }, (_, i) => (ranks.includes(i + 1) ? { card: card(i + 1, i), by: 1 as const } : null));

it('teaches each move when it first becomes possible, then stays quiet', () => {
  expect(tipFor(view(), null, [])).toBe('pick');
  expect(tipFor(view(), card(2), [])).toBe('place');
  expect(tipFor(view(), card(0), [])).toBe('joker');
  expect(tipFor(view({ board: board(6, 8) }), null, [])).toBe('midpoint');
  const joker = board(); joker[6] = { card: card(0), by: 1 };
  expect(tipFor(view({ board: joker, stealable: [6] }), null, [])).toBe('steal');
  expect(tipFor(view({ scores: [2, 4] }), null, ['pick'])).toBe('trade');
  expect(tipFor(view(), null, ['pick'])).toBeNull();
  expect(tipFor(view({ turn: 1 }), null, [])).toBeNull();
});

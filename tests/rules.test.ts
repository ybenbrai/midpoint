import { describe, expect, it } from 'vitest';
import {
  IllegalMove, applyAction, createDeck, createGame, scorePlacement, viewFor,
  type Card, type GameState, type Placed,
} from '@engine';

let nextId = 1000;
const card = (rank: number): Card => ({ id: nextId++, rank, suit: 0 });
const board = (...ranks: number[]): (Placed | null)[] =>
  Array.from({ length: 13 }, (_, i) => (ranks.includes(i + 1) ? { card: card(i + 1), by: 0 as const } : null));
const game = (over: Partial<GameState> = {}): GameState => ({
  ...createGame(Math.random), turn: 0, board: board(),
  hands: [[card(7), card(3), card(0), card(9)], [card(7), card(1), card(2), card(12)]],
  deck: [card(5), card(6), card(8), card(10), card(11)], ...over,
});
const play = (s: GameState, p: 0 | 1, rank: number, slot = rank) =>
  applyAction(s, p, { type: 'play', cardId: s.hands[p].find((c) => c.rank === rank)!.id, slot: slot - 1 }, Math.random);

describe('setup', () => {
  it('has 4 of each rank and 4 Jokers', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(56);
    for (let r = 0; r <= 13; r++) expect(deck.filter((c) => c.rank === r)).toHaveLength(4);
    expect(new Set(deck.map((c) => c.id)).size).toBe(56);
  });
  it('deals 4 each', () => {
    const s = createGame(Math.random);
    expect([s.hands[0].length, s.hands[1].length, s.deck.length]).toEqual([4, 4, 48]);
  });
});

describe('scoring', () => {
  it.each([
    ['empty board', [], 7, 2],
    ['only a card on the left', [3], 7, 2],
    ['only a card on the right', [9], 7, 2],
    ['the Ace end', [2, 9], 1, 2],
    ['the King end', [2, 9], 13, 2],
    ['uneven gap', [3, 9], 7, 4],
    ['even gap', [4, 10], 7, 7],
    ['single gap', [6, 8], 7, 7],
    ['nearest cards only', [1, 6, 8, 9], 7, 7],
  ])('%s', (_n, filled, slot, pts) => expect(scorePlacement(board(...filled), slot - 1)).toBe(pts));
});

describe('playing a card', () => {
  it('scores, refills to 4 and passes the turn', () => {
    const s = play(game({ board: board(4, 10) }), 0, 7);
    expect(s.scores).toEqual([7, 0]);
    expect(s.midpoints).toEqual([1, 0]);
    expect(s.hands[0]).toHaveLength(4);
    expect(s.deck).toHaveLength(4);
    expect(s.turn).toBe(1);
  });
  it('rejects the wrong slot, a filled slot, and the wrong player', () => {
    expect(() => play(game(), 0, 7, 8)).toThrow(IllegalMove);
    expect(() => play(game({ board: board(7) }), 0, 7)).toThrow(IllegalMove);
    expect(() => play(game(), 1, 1)).toThrow(IllegalMove);
  });
  it('does not mutate its input', () => {
    const s = game();
    const before = structuredClone(s);
    play(s, 0, 7);
    expect(s).toEqual(before);
  });
});

describe('Jokers', () => {
  it('score in any open slot and can be stolen next turn for 0 points', () => {
    let s = play(game({ board: board(6, 8) }), 0, 0, 7);
    expect(s.scores).toEqual([7, 0]);
    expect(s.stealable).toEqual([6]);
    s = play(s, 1, 7);
    expect(s.scores).toEqual([7, 0]);
    expect(s.board[6]!.card.rank).toBe(7);
    expect(s.hands[1].map((c) => c.rank).sort()).toEqual([0, 1, 12, 2]);
    expect(s.turn).toBe(0);
  });
  it('can be taken at any time, however long ago they were played', () => {
    let s = play(game({ deck: Array.from({ length: 24 }, () => card(5)) }), 0, 0, 7);
    s = applyAction(s, 1, { type: 'discard' }, Math.random);
    s = applyAction(s, 0, { type: 'discard' }, Math.random);
    s = { ...s, hands: [s.hands[0], [card(7), ...s.hands[1].slice(1)]] };
    expect(s.stealable).toEqual([6]);
    s = play(s, 1, 7);
    expect([s.last!.type, s.steals, s.stealable]).toEqual(['steal', [0, 1], []]);
  });
  it('can be taken in a match that was dealt under the old rule', () => {
    const s = { ...play(game(), 0, 0, 7), stealable: [] };
    expect(play(s, 1, 7).last!.type).toBe('steal');
  });
  it('stay stealable while the opponent swaps', () => {
    const s = play(game({ scores: [0, 5] }), 0, 0, 7);
    const swapped = applyAction(s, 1, { type: 'swap', cardId: s.hands[1][1]!.id }, Math.random);
    expect(play(swapped, 1, 7).last!.type).toBe('steal');
  });
});

describe('swap and discard', () => {
  it('swap costs a point, keeps the turn, and is limited only by points', () => {
    let s = game({ scores: [9, 0], deck: Array.from({ length: 12 }, () => card(5)) });
    for (let i = 0; i < 4; i++) s = applyAction(s, 0, { type: 'swap', cardId: s.hands[0][i]!.id }, Math.random);
    expect([s.scores[0], s.turn, s.hands[0].length]).toEqual([5, 0, 4]);
    // A later turn: five more trades are fine until the score runs out.
    s = { ...s, justTraded: [] };
    for (let i = 0; i < 4; i++) s = applyAction(s, 0, { type: 'swap', cardId: s.hands[0][i]!.id }, Math.random);
    s = applyAction({ ...s, justTraded: [] }, 0, { type: 'swap', cardId: s.hands[0][0]!.id }, Math.random);
    expect(s.scores[0]).toBe(0);
    s = { ...s, justTraded: [] };
    expect(() => applyAction(s, 0, { type: 'swap', cardId: s.hands[0][0]!.id }, Math.random)).toThrow(IllegalMove);
  });
  it('a card drawn by trading is locked until the next turn', () => {
    const trade = (s: GameState, i: number) => applyAction(s, 0, { type: 'swap', cardId: s.hands[0][i]!.id }, Math.random);
    let s = trade(game({ scores: [9, 0] }), 0);
    expect(() => trade(s, 0)).toThrow('next turn');
    s = trade(s, 1);
    expect(s.justTraded).toEqual([s.hands[0][0]!.id, s.hands[0][1]!.id]);
    expect(viewFor(s, 0).justTraded).toEqual(s.justTraded);
    const locked = s.hands[0][0]!.id;
    s = applyAction(play(s, 0, 9), 1, { type: 'discard' }, Math.random);
    expect(s.hands[0][0]!.id).toBe(locked);
    expect(trade({ ...s, deck: [card(4)] }, 0).scores[0]).toBe(s.scores[0] - 1);
  });
  it('trading is paid from the match score and nothing else', () => {
    const s = game({ scores: [1, 0] });
    const n = applyAction(s, 0, { type: 'swap', cardId: s.hands[0][0]!.id }, Math.random);
    expect(n.scores).toEqual([0, 0]);
    expect(() => applyAction(n, 0, { type: 'swap', cardId: n.hands[0][1]!.id }, Math.random)).toThrow(IllegalMove);
  });
  it('you can take your own Joker back if the opponent passed it up', () => {
    let s = play(game({ deck: Array.from({ length: 16 }, () => card(5)) }), 0, 0, 7);
    s = applyAction(s, 1, { type: 'discard' }, Math.random);
    expect(s.stealable).toEqual([6]);
    const back = play(s, 0, 7);
    expect(back.last!.type).toBe('steal');
    expect(back.steals).toEqual([0, 0]); // not a theft
    expect(back.hands[0].some((c) => c.rank === 0)).toBe(true);
    expect(back.stealable).toEqual([]);
  });
  it('both players can have a Joker open at once', () => {
    const joker = { id: 900, rank: 0, suit: 1 as const };
    let s = play(game({ deck: Array.from({ length: 16 }, () => card(5)) }), 0, 0, 7);
    s = { ...s, hands: [s.hands[0], [joker, ...s.hands[1].slice(1)]] };
    s = applyAction(s, 1, { type: 'play', cardId: 900, slot: 10 }, Math.random);
    expect([...s.stealable].sort()).toEqual([10, 6]);
    s = applyAction(s, 0, { type: 'discard' }, Math.random);
    expect([...s.stealable].sort()).toEqual([10, 6]);
  });
  it('swap needs a point to spend', () => {
    const s = game();
    expect(() => applyAction(s, 0, { type: 'swap', cardId: s.hands[0][0]!.id }, Math.random)).toThrow(IllegalMove);
  });
  it('discard replaces the hand for free and ends the turn', () => {
    const s = game();
    const n = applyAction(s, 0, { type: 'discard' }, Math.random);
    expect(n.hands[0].map((c) => c.rank)).toEqual([5, 6, 8, 10]);
    expect([n.turn, n.scores[0]]).toEqual([1, 0]);
  });
});

describe('ending', () => {
  const almost = board(1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13);
  it('ends when the board is full', () => {
    expect(play(game({ board: almost }), 0, 7)).toMatchObject({ over: true, winner: 0 });
  });
  it('breaks a tie on midpoints', () => {
    expect(play(game({ board: almost, scores: [3, 10], midpoints: [0, 0] }), 0, 7)).toMatchObject({ over: true, winner: 0 });
  });
  it('goes to Sudden Death on a full tie, where the first midpoint wins', () => {
    let s = play(game({ board: almost, scores: [3, 10], midpoints: [0, 1] }), 0, 7);
    expect(s).toMatchObject({ over: false, suddenDeath: 1, scores: [10, 10] });
    expect(s.board.every((x) => x === null)).toBe(true);
    s = { ...s, turn: 1, board: board(6, 8), hands: [[card(1)], [card(7)]] };
    expect(play(s, 1, 7)).toMatchObject({ over: true, winner: 1 });
  });
  it('skips a stuck player, then ends when both are stuck', () => {
    const s = game({ board: board(1, 2), deck: [], hands: [[card(7), card(9)], [card(1)]] });
    const a = play(s, 0, 7);
    expect(a).toMatchObject({ turn: 0, over: false, last: { skipped: true } });
    expect(play(a, 0, 9)).toMatchObject({ over: true, winner: 0 });
  });
});

it('a view shows both hands but hides the deck', () => {
  const s = game();
  const v = viewFor(s, 0);
  expect(v.hand).toEqual(s.hands[0]);
  expect(v.opponentHand).toEqual(s.hands[1]);
  expect(viewFor(s, 1).opponentHand).toEqual(s.hands[0]);
  expect(v).not.toHaveProperty('hands');
  expect(v).not.toHaveProperty('deck');
});

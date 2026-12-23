import type { Action, Card, GameState, LastMove, Placed, Player, PlayerView, Points, Suit } from './types.ts';

export const SLOTS = 13;
export const HAND_SIZE = 4;
export const SWAP_COST = 1;
export const JOKER = 0;

export type Rng = () => number;

export class IllegalMove extends Error {}

export const other = (p: Player): Player => (p === 0 ? 1 : 0);

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (let suit = 0; suit < 4; suit++) {
    for (let rank = 1; rank <= SLOTS; rank++) deck.push({ id: deck.length, rank, suit: suit as Suit });
  }
  for (let i = 0; i < 4; i++) deck.push({ id: deck.length, rank: JOKER, suit: i as Suit });
  return deck;
}

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

function deal(rng: Rng) {
  const deck = shuffle(createDeck(), rng);
  const hands: [Card[], Card[]] = [deck.splice(0, HAND_SIZE), deck.splice(0, HAND_SIZE)];
  return {
    deck,
    hands,
    board: Array<Placed | null>(SLOTS).fill(null),
    turn: (rng() < 0.5 ? 0 : 1) as Player,
    stealable: [] as number[],
    justTraded: [] as number[],
  };
}

export function createGame(rng: Rng): GameState {
  return {
    ...deal(rng),
    scores: [0, 0],
    midpoints: [0, 0],
    steals: [0, 0],
    over: false,
    winner: null,
    suddenDeath: 0,
    last: null,
    seq: 0,
  };
}

/** Nearest filled slot on each side of `slot`, or null when that side is empty. */
export function neighbours(filled: (slot: number) => boolean, slot: number) {
  let left: number | null = null;
  let right: number | null = null;
  for (let i = slot - 1; i >= 0; i--) if (filled(i)) { left = i; break; }
  for (let i = slot + 1; i < SLOTS; i++) if (filled(i)) { right = i; break; }
  return { left, right };
}

export function scoreAt(filled: (slot: number) => boolean, slot: number): 2 | 4 | 7 {
  const { left, right } = neighbours(filled, slot);
  if (left === null || right === null) return 2;
  return slot - left === right - slot ? 7 : 4;
}

export const scorePlacement = (board: GameState['board'], slot: number) => scoreAt((i) => board[i] !== null, slot);

type Table = Pick<GameState, 'board' | 'stealable'>;

/** Slots this card may go to right now, including a steal. */
export function targetsFor(table: Table, card: Card): number[] {
  if (card.rank === JOKER) return table.board.flatMap((p, i) => (p ? [] : [i]));
  const slot = card.rank - 1;
  return !table.board[slot] || table.stealable.includes(slot) ? [slot] : [];
}

const canPlay = (table: Table, hand: Card[]) => hand.some((c) => targetsFor(table, c).length > 0);

/** Whether this player can trade at all. It costs match points, so a score of 0 rules it out. */
export function canSwap(s: { scores: number[] }, player: Player, deckCount: number): boolean {
  return deckCount > 0 && s.scores[player]! >= SWAP_COST;
}

/** Whether this particular card can be traded right now. */
export const canSwapCard = (s: Parameters<typeof canSwap>[0] & { justTraded: number[] }, player: Player, deckCount: number, cardId: number) =>
  canSwap(s, player, deckCount) && !s.justTraded.includes(cardId);

const withAt = (pair: [number, number], p: Player, delta: number): [number, number] =>
  p === 0 ? [pair[0] + delta, pair[1]] : [pair[0], pair[1] + delta];

const withHand = (hands: GameState['hands'], p: Player, hand: Card[]): GameState['hands'] =>
  p === 0 ? [hand, hands[1]] : [hands[0], hand];

/** Applies one action and returns the new state. Throws IllegalMove and never mutates its input. */
export function applyAction(state: GameState, player: Player, action: Action, rng: Rng): GameState {
  if (state.over) throw new IllegalMove('The match is over.');
  if (state.turn !== player) throw new IllegalMove('It is not your turn.');
  const base = { ...state, seq: state.seq + 1 };
  const hand = state.hands[player];

  if (action.type === 'discard') {
    if (state.deck.length === 0) throw new IllegalMove('The deck is empty.');
    return endTurn(
      {
        ...base,
        hands: withHand(state.hands, player, state.deck.slice(0, HAND_SIZE)),
        deck: state.deck.slice(HAND_SIZE),
        last: { type: 'discard', player },
      },
      rng,
    );
  }

  const index = hand.findIndex((c) => c.id === action.cardId);
  const card = hand[index];
  if (!card) throw new IllegalMove('That card is not in your hand.');

  if (action.type === 'swap') {
    if (!canSwap(state, player, state.deck.length)) throw new IllegalMove('You cannot trade right now.');
    if (state.justTraded.includes(card.id)) throw new IllegalMove('You just drew that card. You can trade it next turn.');
    return {
      ...base,
      hands: withHand(state.hands, player, hand.with(index, state.deck[0]!)),
      deck: state.deck.slice(1),
      scores: withAt(state.scores, player, -SWAP_COST),
      justTraded: [...state.justTraded, state.deck[0]!.id],
      last: { type: 'swap', player },
    };
  }

  const { slot } = action;
  if (!targetsFor(state, card).includes(slot)) throw new IllegalMove('That card cannot go there.');
  const board = state.board.with(slot, { card, by: player });
  const occupant = state.board[slot];

  if (occupant) {
    // Steal: the Joker takes the played card's place in hand, so nothing is drawn.
    return endTurn(
      {
        ...base,
        board,
        hands: withHand(state.hands, player, hand.with(index, occupant.card)),
        // Taking your own Joker back is fair play, but it isn't a theft.
        steals: withAt(state.steals, player, occupant.by === player ? 0 : 1),
        last: { type: 'steal', player, slot, card, points: 0 },
      },
      rng,
    );
  }

  const points: Points = scorePlacement(state.board, slot);
  const need = Math.max(0, HAND_SIZE - (hand.length - 1));
  const drawn = state.deck.slice(0, need);
  // Keep the refill in the same position so the rest of the hand does not shift.
  const refilled = [...hand.slice(0, index), ...drawn, ...hand.slice(index + 1)];
  const next: GameState = {
    ...base,
    board,
    hands: withHand(state.hands, player, refilled),
    deck: state.deck.slice(need),
    scores: withAt(state.scores, player, points),
    midpoints: withAt(state.midpoints, player, points === 7 ? 1 : 0),
    stealable: card.rank === JOKER ? [...state.stealable, slot] : state.stealable,
    last: { type: 'play', player, slot, card, points },
  };
  // Sudden Death: the first midpoint wins outright.
  if (state.suddenDeath > 0 && points === 7) return { ...next, stealable: [], over: true, winner: player };
  return endTurn(next, rng);
}

function endTurn(played: GameState, rng: Rng): GameState {
  const mover = played.turn;
  // The mover's older Joker has had both chances. The one just played, and the opponent's, stay open for the next turn.
  const placed = played.last?.type === 'play' ? played.last.slot : undefined;
  const open = played.stealable.filter((i) => played.board[i]?.card.rank === JOKER && (played.board[i].by !== mover || i === placed));
  const s: GameState = { ...played, justTraded: [], stealable: open };
  if (s.board.every(Boolean)) return finish(s, rng);
  const next = other(mover);
  if (s.deck.length > 0 || canPlay(s, s.hands[next])) return { ...s, turn: next };
  const skipped: GameState = { ...s, last: { ...(s.last as LastMove), skipped: true } };
  return canPlay(skipped, s.hands[mover]) ? skipped : finish(skipped, rng);
}

function leader(s: GameState): Player | null {
  for (const [a, b] of [s.scores, s.midpoints]) if (a !== b) return a > b ? 0 : 1;
  return null;
}

function finish(s: GameState, rng: Rng): GameState {
  const winner = leader(s);
  if (winner !== null) return { ...s, stealable: [], over: true, winner };
  return {
    ...s,
    ...deal(rng),
    suddenDeath: s.suddenDeath + 1,
    last: { ...(s.last as LastMove), startedSuddenDeath: true },
  };
}

export function viewFor(state: GameState, you: Player): PlayerView {
  const { hands, deck, ...shared } = state;
  return { ...shared, you, hand: hands[you], opponentHand: hands[other(you)], deckCount: deck.length };
}

/** Ends a match early in `winner`'s favour (resignation or timeout). */
export const forfeit = (state: GameState, winner: Player): GameState => ({
  ...state,
  seq: state.seq + 1,
  over: true,
  winner,
  stealable: [],
  last: null,
});

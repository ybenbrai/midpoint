export type Player = 0 | 1;
/** 0 is a Joker, 1 (Ace) to 13 (King) are standard ranks. */
export type Rank = number;
/** Cosmetic only: 0 Blooms, 1 Cores, 2 Moons, 3 Suns. */
export type Suit = 0 | 1 | 2 | 3;

export interface Card {
  id: number;
  rank: Rank;
  suit: Suit;
}

export interface Placed {
  card: Card;
  by: Player;
}

export type Points = 0 | 2 | 4 | 7;

export type Action =
  | { type: 'play'; cardId: number; slot: number }
  | { type: 'swap'; cardId: number }
  | { type: 'discard' };

/** The most recent thing that happened. Safe to show to both players. */
export interface LastMove {
  type: 'play' | 'steal' | 'swap' | 'discard';
  player: Player;
  slot?: number;
  card?: Card;
  points?: Points;
  /** The other player had no move and an empty deck, so their turn was skipped. */
  skipped?: boolean;
  /** This move tied the match and a fresh Sudden Death board was dealt. */
  startedSuddenDeath?: boolean;
}

interface Shared {
  /** Slot index 0 to 12 holds rank 1 to 13. */
  board: (Placed | null)[];
  scores: [number, number];
  midpoints: [number, number];
  steals: [number, number];
  turn: Player;
  /** Slots of Jokers that the matching card can take. The opponent gets the first chance, then whoever played it. */
  stealable: number[];
  /** Cards drawn by trading this turn. They cannot be traded again until the next turn. */
  justTraded: number[];
  over: boolean;
  winner: Player | null;
  /** 0 in regular play, then the Sudden Death round number. */
  suddenDeath: number;
  last: LastMove | null;
  /** Increases by one with every action. */
  seq: number;
}

/** Full state. Contains the deck order: never send this to a client. */
export interface GameState extends Shared {
  hands: [Card[], Card[]];
  deck: Card[];
}

/** What one player is allowed to know. Hands are open; only the deck is hidden. */
export interface PlayerView extends Shared {
  you: Player;
  hand: Card[];
  opponentHand: Card[];
  deckCount: number;
}

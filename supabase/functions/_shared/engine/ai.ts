import {
  JOKER, SLOTS, SWAP_COST, canSwap, canSwapCard, createDeck, scoreAt, shuffle, targetsFor, type Rng,
} from './rules.ts';
import type { Action, PlayerView } from './types.ts';

export type Difficulty = 'easy' | 'medium' | 'hard';

type Play = Extract<Action, { type: 'play' }>;

const FULL = (1 << SLOTS) - 1;
const points = (mask: number, slot: number) => scoreAt((i) => (mask & (1 << i)) !== 0, slot);
const maskOf = (v: PlayerView) => v.board.reduce((m, p, i) => (p ? m | (1 << i) : m), 0);

function plays(v: PlayerView): Play[] {
  return v.hand.flatMap((c) => targetsFor(v, c).map((slot): Play => ({ type: 'play', cardId: c.id, slot })));
}

const tradableCards = (v: PlayerView) => v.hand.filter((c) => canSwapCard(v, v.you, v.deckCount, c.id));

const pick = <T,>(items: T[], rng: Rng): T => items[Math.floor(rng() * items.length)]!;

/** The House only ever sees a PlayerView: both open hands, but never the deck. */
export function chooseAction(view: PlayerView, difficulty: Difficulty, rng: Rng): Action {
  const options = plays(view);
  if (difficulty === 'easy') return easy(view, options, rng);
  if (difficulty === 'medium') return medium(view, options, rng);
  return hard(view, options, rng);
}

function easy(view: PlayerView, options: Play[], rng: Rng): Action {
  const tradable = tradableCards(view);
  if (tradable.length && rng() < 0.05) return { type: 'swap', cardId: pick(tradable, rng).id };
  if (!options.length) return { type: 'discard' };
  // Choose the card first so a Joker's many slots don't make it more likely.
  const cardId = pick([...new Set(options.map((o) => o.cardId))], rng);
  return pick(options.filter((o) => o.cardId === cardId), rng);
}

/** Whether the opponent, whose hand is open, could score 7 on this board. */
function givesMidpoint(mask: number, theirs: number[]): boolean {
  for (let i = 0; i < SLOTS; i++) {
    if (!(mask & (1 << i)) && points(mask, i) === 7 && (theirs.includes(i + 1) || theirs.includes(JOKER))) return true;
  }
  return false;
}

function medium(view: PlayerView, options: Play[], rng: Rng): Action {
  const mask = maskOf(view);
  const theirs = view.opponentHand.map((c) => c.rank);
  const rated = options.map((o) => {
    const card = view.hand.find((c) => c.id === o.cardId)!;
    const steal = view.board[o.slot] !== null;
    const gain = steal ? 3 : points(mask, o.slot);
    const trap = givesMidpoint(mask | (1 << o.slot), theirs) ? 3 : 0;
    const jokerCost = card.rank !== JOKER ? 0 : theirs.includes(o.slot + 1) ? 6 : 3;
    return { o, value: gain - trap - jokerCost + rng() * 0.5 };
  });
  rated.sort((a, b) => b.value - a.value);
  if (rated[0]) return rated[0].o;
  const tradable = tradableCards(view);
  if (tradable[0] && rng() < 0.5) return { type: 'swap', cardId: tradable[0].id };
  return { type: 'discard' };
}

/** What an unplayed Joker is worth. Fades to nothing as the board fills. */
function jokerValue(mask: number): number {
  let open = 0;
  for (let i = 0; i < SLOTS; i++) if (!(mask & (1 << i))) open++;
  return 4 * Math.min(1, (open - 1) / 5);
}

/** `jokers` marks the slots that hold one, which the matching card can take. Best point swing for the player holding `mine`, searching `depth` turns ahead. */
function search(mask: number, jokers: number, mine: number[], theirs: number[], depth: number): number {
  if (depth === 0 || mask === FULL) return 0;
  let best = -search(mask, jokers, theirs, mine, depth - 1);
  mine.forEach((rank, i) => {
    if (mine.indexOf(rank) !== i) return;
    const value = (m: number, s: number, gain: number, rest: number[]) => {
      best = Math.max(best, gain - search(m, s, theirs, rest, depth - 1));
    };
    if (rank === JOKER) {
      const cost = jokerValue(mask);
      const rest = mine.toSpliced(i, 1);
      for (let s = 0; s < SLOTS; s++) if (!(mask & (1 << s))) value(mask | (1 << s), jokers | (1 << s), points(mask, s) - cost, rest);
    } else if (!(mask & (1 << (rank - 1)))) {
      value(mask | (1 << (rank - 1)), jokers, points(mask, rank - 1), mine.toSpliced(i, 1));
    } else if (jokers & (1 << (rank - 1))) {
      value(mask, jokers & ~(1 << (rank - 1)), jokerValue(mask), mine.with(i, JOKER));
    }
  });
  return best;
}

const SAMPLES = 16;
/** The search knows which card each sample draws, which flatters swaps. This corrects for it. */
const SWAP_MARGIN = 0.75;

/**
 * Minimax over both open hands, three turns deep. Only the next draws are unknown,
 * so those are sampled and the action with the best average swing wins.
 */
function hard(view: PlayerView, options: Play[], rng: Rng): Action {
  const mask = maskOf(view);
  const jokers = view.board.reduce((m, p, i) => (p?.card.rank === JOKER ? m | (1 << i) : m), 0);
  const seen = new Set([...view.hand, ...view.opponentHand, ...view.board.flatMap((p) => (p ? [p.card] : []))].map((c) => c.id));
  const unseen = createDeck().filter((c) => !seen.has(c.id)).map((c) => c.rank);
  const theirs = view.opponentHand.map((c) => c.rank);
  const draws = Array.from({ length: SAMPLES }, () => shuffle(unseen, rng).slice(0, Math.min(4, view.deckCount)));
  const average = (f: (drawn: number[]) => number) => draws.reduce((sum, d) => sum + f(d), 0) / SAMPLES;
  const ranks = view.hand.map((c) => c.rank);

  const rated: { action: Action; value: number }[] = options.map((o) => {
    const i = view.hand.findIndex((c) => c.id === o.cardId);
    const isJoker = ranks[i] === JOKER;
    const isSteal = view.board[o.slot] !== null;
    const nextMask = mask | (1 << o.slot);
    const rest = isSteal ? ranks.with(i, JOKER) : ranks.toSpliced(i, 1);
    const gain = isSteal ? jokerValue(mask) : points(mask, o.slot) - (isJoker ? jokerValue(mask) : 0);
    return { action: o, value: gain - average((d) => search(nextMask, isJoker ? jokers | (1 << o.slot) : jokers & ~(1 << o.slot), theirs, isSteal ? rest : [...rest, ...d.slice(0, 1)], 2)) };
  });

  if (view.deckCount > 0) {
    const held = ranks.filter((r) => r === JOKER).length * jokerValue(mask);
    rated.push({
      action: { type: 'discard' },
      value: average((d) => -search(mask, jokers, theirs, d, 2)) - held,
    });
  }
  if (canSwap(view, view.you, view.deckCount)) {
    // Only a card with nowhere to go is worth paying to replace.
    const dead = view.hand.findIndex((c) => targetsFor(view, c).length === 0 && !view.justTraded.includes(c.id));
    if (dead >= 0) {
      rated.push({
        action: { type: 'swap', cardId: view.hand[dead]!.id },
        value:
          average((d) => search(mask, jokers, ranks.with(dead, d[0] ?? ranks[dead]!), theirs, 3)) -
          SWAP_COST - SWAP_MARGIN,
      });
    }
  }
  return rated.reduce((a, b) => (b.value > a.value ? b : a)).action;
}


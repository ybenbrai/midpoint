/**
 * Turns one table state into the next as a sequence of card flights.
 *
 * Flights are drawn in screen space above the tilted table. While a card is in the
 * air, its resting place stays hidden, then it appears the moment the flight lands.
 */
import { create } from 'zustand';
import type { Card, LastMove, PlayerView } from '@engine';
import { sfx } from '@/lib/audio';
import { buzz } from '@/lib/haptics';
import { burst } from '@/ui/Sparks';

export interface Box { x: number; y: number; w: number; h: number }

export interface Flight {
  key: number;
  card: Card;
  from: Box;
  to: Box;
  delay: number;
  duration: number;
  /** Starts face down and turns over on the way. */
  flip?: boolean;
  /** Peak height above a straight line, in pixels. */
  arc: number;
  /** Full rotation picked up on the way, in degrees. */
  spin: number;
  /** What happens on landing. */
  lands: 'slot' | 'hand' | 'discard';
}

export interface Landing { seq: number; move: LastMove; mine: boolean; box: Box }

interface Stage {
  flights: Flight[];
  /** The last play to touch down. Drives every impact effect. */
  landing: Landing | null;
}

export const useStage = create<Stage>(() => ({ flights: [], landing: null }));
export const useInFlight = (id: number) => useStage((s) => s.flights.some((f) => f.card.id === id && f.lands !== 'discard'));

let nextKey = 1;
let pending: { key: number; landing: Landing } | null = null;
let rects = new Map<number, Box>();

const boxOf = (el: Element | null | undefined): Box | null => {
  const r = el?.getBoundingClientRect();
  return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
};
const cardBox = (id: number) => boxOf(document.querySelector(`[data-card-id="${id}"]`));
const zoneBox = (zone: 'deck' | 'discard') => boxOf(document.querySelector(`[data-zone="${zone}"]`));

/** Call just before the table changes, so cards know where they are leaving from. */
export function snapshotCards() {
  rects = new Map(
    [...document.querySelectorAll<HTMLElement>('[data-card-id]')].map((el) => [Number(el.dataset.cardId), boxOf(el)!]),
  );
}

export function clearStage() {
  pending = null;
  useStage.setState({ flights: [], landing: null });
}

/** Call after the new table is in the DOM and before it is painted. */
export function choreograph(prev: PlayerView | null, next: PlayerView, still: boolean) {
  const { last } = next;
  const fresh = !prev || prev.suddenDeath !== next.suddenDeath;
  if (fresh) useStage.setState({ flights: [], landing: null });
  const landing = !fresh && last?.card && last.slot !== undefined
    ? { seq: next.seq, move: last, mine: last.player === next.you, box: boxOf(document.querySelector(`[data-slot="${last.slot}"]`))! }
    : null;
  if (still || document.hidden) {
    if (landing) impact(landing, true);
    return;
  }

  const flights: Flight[] = [];
  const add = (card: Card, from: Box | null | undefined, to: Box | null, rest: Partial<Flight> & Pick<Flight, 'lands'>) => {
    if (!from || !to) return null;
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const flight: Flight = {
      key: nextKey++, card, from, to, delay: 0,
      duration: Math.min(0.62, 0.3 + distance / 1500),
      arc: Math.min(110, distance * 0.28), spin: 0, ...rest,
    };
    flights.push(flight);
    return flight;
  };

  const before = new Set(fresh ? [] : [...prev!.hand, ...prev!.opponentHand].map((c) => c.id));
  const after = new Set([...next.hand, ...next.opponentHand, ...next.board.flatMap((p) => (p ? [p.card] : []))].map((c) => c.id));
  let t = fresh ? 0.15 : 0;

  if (landing) {
    const card = last!.card!;
    const play = add(card, rects.get(card.id), cardBox(card.id), { lands: 'slot', spin: landing.mine ? -10 : 10 });
    if (play) {
      t = play.duration;
      pending = { key: play.key, landing };
    } else impact(landing, true);
    const joker = last!.type === 'steal' ? prev!.board[last!.slot!]?.card : null;
    if (joker) {
      const pop = add(joker, rects.get(joker.id), cardBox(joker.id), { lands: 'hand', delay: t, duration: 0.85, arc: 130, spin: 360 });
      if (pop) t += 0.3;
    }
  }

  if (!fresh) {
    const gone = [...prev!.hand, ...prev!.opponentHand].filter((c) => !after.has(c.id));
    gone.forEach((card, i) => add(card, rects.get(card.id), zoneBox('discard'), { lands: 'discard', delay: i * 0.06, spin: 14 }));
    if (gone.length) t = 0.12 + gone.length * 0.06;
  }

  // Deal to alternate sides, like a dealer would.
  const deck = zoneBox('deck');
  const dealt: Card[] = [];
  for (let i = 0; i < Math.max(next.hand.length, next.opponentHand.length); i++) {
    for (const card of [next.hand[i], next.opponentHand[i]]) {
      const known = card && (before.has(card.id) || flights.some((f) => f.card.id === card.id));
      if (card && !known) dealt.push(card);
    }
  }
  dealt.forEach((card, i) => add(card, deck, cardBox(card.id), { lands: 'hand', flip: true, delay: t + i * 0.09, duration: 0.5 }));

  const moving = new Set(flights.map((f) => f.card.id));
  useStage.setState((s) => ({ flights: [...s.flights.filter((f) => !moving.has(f.card.id)), ...flights] }));
}

export function land(flight: Flight) {
  useStage.setState((s) => ({ flights: s.flights.filter((f) => f.key !== flight.key) }));
  if (pending?.key === flight.key) {
    const { landing } = pending;
    pending = null;
    impact(landing, false);
  } else if (flight.lands === 'hand') sfx.flip();
}

const GOLD = ['#fffbe8', '#ffe08a', '#f2b63c', '#d98f1e'];
const CRIMSON = ['#ffb3ba', '#ff3d50', '#8fe6ff'];

function impact(landing: Landing, still: boolean) {
  useStage.setState({ landing });
  const { move, box } = landing;
  const midpoint = move.points === 7;
  const steal = move.type === 'steal';
  sfx.slam();
  (midpoint || steal ? buzz.big : buzz.land)();
  if (midpoint) sfx.midpoint();
  if (steal) sfx.steal();
  if (still) return;
  const x = box.x + box.w / 2;
  // Dust kicked out from under the card's near edge, then the big moments.
  burst(x, box.y + box.h, { count: 12, colors: ['#d9f6ff', '#4cc3ff'], speed: 130, flat: true });
  if (midpoint) burst(x, box.y + box.h / 2, { count: 70, colors: GOLD, speed: 520 });
  if (steal) burst(x, box.y + box.h / 2, { count: 46, colors: CRIMSON, speed: 420 });
}

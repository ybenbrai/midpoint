import { JOKER, other, scorePlacement, targetsFor, type Card, type PlayerView } from '@engine';

/** Short lessons for a player's first matches. Each is shown until the moment it describes has passed. */
export const TIPS = {
  steal: 'Steal that Joker with the matching card',
  back: 'Your Joker is still there. Take it back with the matching card',
  midpoint: '7 points! A card of yours fits right between two',
  place: 'Tap the glowing slot, or drag the card',
  joker: 'A Joker fits any open slot. Tap one',
  pick: 'Tap a card to see where it goes',
  trade: 'Bad cards? Trade one for 1 point, keep your turn',
} as const;
export type Tip = keyof typeof TIPS;

export function tipFor(view: PlayerView, held: Card | null, seen: readonly string[]): Tip | null {
  if (view.over || view.turn !== view.you) return null;
  const fresh = (tip: Tip, when: boolean) => when && !seen.includes(tip);
  const fits = held ? targetsFor(view, held).length > 0 : false;
  const jokers = view.stealable.filter((i) => view.hand.some((c) => c.rank === i + 1));
  if (fresh('steal', jokers.some((i) => view.board[i]?.by !== view.you))) return 'steal';
  if (fresh('back', jokers.some((i) => view.board[i]?.by === view.you))) return 'back';
  if (fresh('joker', fits && held!.rank === JOKER)) return 'joker';
  if (fresh('place', fits && held!.rank !== JOKER)) return 'place';
  if (held) return null;
  if (fresh('midpoint', view.hand.some((c) => c.rank !== JOKER && targetsFor(view, c).some((s) => !view.board[s] && scorePlacement(view.board, s) === 7)))) return 'midpoint';
  if (fresh('pick', true)) return 'pick';
  if (fresh('trade', view.scores[view.you] > 0 && view.scores[view.you] <= view.scores[other(view.you)] && view.deckCount > 0)) return 'trade';
  return null;
}

import type { Difficulty } from './ai.ts';
import type { Rng } from './rules.ts';

/** Eight seats, three rounds, one winner. */
export const TOURNAMENT = { entry: 2_000, prizes: [10_000, 4_000], seats: 8, fillSeconds: 20 } as const;
export const ROUNDS = ['Quarter-finals', 'Semi-finals', 'Final'] as const;
export const BOT_LEVELS: Difficulty[] = ['easy', 'medium', 'hard'];

export interface Seat { id: string | null; name: string; avatar: string }
/** bracket[0] is the eight seats in order. Each later list holds the winners so far, or null. */
export type Bracket = (number | null)[][];

const BOTS: [string, string][] = [
  ['Vesper', 'celestial-12'], ['Korrin', 'clockwork-13'], ['Isolde', 'frost-12'], ['Bram', 'wildwood-13'],
  ['Nyx', 'cathedral-12'], ['Orrin', 'pharaoh-13'], ['Tamsin', 'jade-12'],
];
/** Empty seats go to bots, and everyone is shuffled so friends don't always meet at once. */
export function seatEveryone(players: Seat[], rng: Rng): Seat[] {
  const seats = [...players, ...BOTS.slice(0, TOURNAMENT.seats - players.length).map(([name, avatar]) => ({ id: null, name, avatar }))];
  for (let i = seats.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [seats[i], seats[j]] = [seats[j]!, seats[i]!];
  }
  return seats;
}
export const newBracket = (): Bracket => [[0, 1, 2, 3, 4, 5, 6, 7], Array(4).fill(null), Array(2).fill(null), [null]];

/** Pairs that are ready to play and have no winner yet. */
export function openPairs(b: Bracket) {
  return [0, 1, 2].flatMap((round) => b[round + 1]!.flatMap((winner, pair) => {
    const [x, y] = [b[round]![pair * 2]!, b[round]![pair * 2 + 1]!];
    return winner === null && x !== null && y !== null ? [{ round, pair, x, y }] : [];
  }));
}
export const withWinner = (b: Bracket, round: number, pair: number, seat: number): Bracket => b.with(round + 1, b[round + 1]!.with(pair, seat));
/** Who lost the final, once it has been played. */
export const runnerUp = (b: Bracket) => (b[3]![0] === null ? null : b[2]!.find((s) => s !== b[3]![0])!);

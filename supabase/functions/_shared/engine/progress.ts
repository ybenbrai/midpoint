import type { Difficulty } from './ai.ts';
import { other } from './rules.ts';
import type { GameState, Player } from './types.ts';

/** What a match against the House costs. The winner gets double. Online, the venue sets the price. */
export const HOUSE_BET: Record<Difficulty, number> = { easy: 500, medium: 2_000, hard: 5_000 };
export const START_COINS = 10_000;
export type Mode = 'house' | 'private' | 'ranked' | 'tournament';

// ---- Levels. The database works out levels with the same formula, in level_at().
export const levelAt = (xp: number) => 1 + Math.floor((Math.sqrt(5625 + 100 * xp) - 75) / 50);
/** All the experience needed to reach a level: 100 for level 2, and 50 more for each level after that. */
export const xpAt = (level: number) => 25 * (level - 1) * (level + 2);

// ---- Daily reward and missions. Days change at midnight UTC.
export const DAILY = [500, 750, 1_000, 1_500, 2_000, 3_000, 5_000];
export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

export type Counter = 'plays' | 'wins' | 'midpoints' | 'steals' | 'online' | 'points' | 'hard';
export type Counters = Partial<Record<Counter, number>>;
export interface Mission { id: string; text: string; counter: Counter; goal: number; coins: number; xp: number }
export const allMissions: Mission[] = [
  { id: 'win', text: 'Win 2 matches', counter: 'wins', goal: 2, coins: 1_000, xp: 60 },
  { id: 'midpoint', text: 'Score 5 midpoints', counter: 'midpoints', goal: 5, coins: 1_000, xp: 60 },
  { id: 'online', text: 'Play a match against a player', counter: 'online', goal: 1, coins: 1_000, xp: 60 },
  { id: 'play', text: 'Finish 4 matches', counter: 'plays', goal: 4, coins: 800, xp: 50 },
  { id: 'steal', text: 'Steal a Joker', counter: 'steals', goal: 1, coins: 1_200, xp: 70 },
  { id: 'points', text: 'Score 60 points in total', counter: 'points', goal: 60, coins: 1_000, xp: 60 },
  { id: 'hard', text: 'Beat the House on Hard', counter: 'hard', goal: 1, coins: 2_000, xp: 100 },
];
/** Three missions a day, the same for everyone. */
export function missionsFor(day: string): Mission[] {
  const n = Math.floor(Date.parse(day) / 86_400_000);
  return [0, 1, 2].map((i) => allMissions[(n * 3 + i) % allMissions.length]!);
}

/** What one player takes away from a finished match, apart from coins. Leaving early earns nothing. */
export function earnings(s: GameState, seat: Player, mode: Mode, level: Difficulty | null): { xp: number; counters: Counters } {
  const won = s.winner === seat;
  const quit = s.last === null && !won;
  if (quit) return { xp: 0, counters: {} };
  const online = mode !== 'house';
  const win = online ? 60 : { easy: 20, medium: 30, hard: 45 }[level ?? 'easy'];
  return {
    xp: (won ? win : online ? 25 : 10) + s.midpoints[seat] * 3,
    counters: {
      plays: 1, wins: won ? 1 : 0, midpoints: s.midpoints[seat], steals: s.steals?.[seat] ?? 0, points: s.scores[seat],
      online: online && s.seq > 6 ? 1 : 0, hard: won && level === 'hard' && mode === 'house' && s.last !== null ? 1 : 0,
    },
  };
}
export const scoreLine = (s: GameState, seat: Player) => ({ mine: s.scores[seat], theirs: s.scores[other(seat)], midpoints: s.midpoints[seat] });

// ---- Ranked seasons, one per calendar month. The database pays the same rewards, in roll_season().
export const TIERS = [
  { name: 'Diamond', from: 1400, reward: 50_000, color: '#8fe3ff' },
  { name: 'Platinum', from: 1250, reward: 25_000, color: '#9ff0d0' },
  { name: 'Gold', from: 1150, reward: 10_000, color: '#f2c14e' },
  { name: 'Silver', from: 1050, reward: 5_000, color: '#cfd6de' },
  { name: 'Bronze', from: 0, reward: 2_000, color: '#cd8a52' },
] as const;
export const tierOf = (elo: number) => TIERS.find((t) => elo >= t.from)!;
export const seasonOf = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);

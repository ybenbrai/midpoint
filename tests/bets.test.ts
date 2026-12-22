import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/lib/storage', () => ({ storage: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } }));
vi.mock('@/lib/backend', () => ({ supabase: null }));
vi.mock('@/lib/audio', () => ({ setSoundEnabled: () => {} }));
vi.mock('@/lib/music', () => ({ setMusic: () => {} }));
vi.mock('@/lib/haptics', () => ({ setHapticsEnabled: () => {} }));
vi.mock('@/game/fire', () => ({ setFireEnabled: () => {} }));
const { TOP_UP, affordable, useProfile } = await import('@/store/profile');

const result = (won: boolean) => ({ id: crypto.randomUUID(), mode: 'ai' as const, opponent: 'The House (easy)', won, my_score: 1, their_score: 0, midpoints: 0, played_at: '' });
const coins = () => useProfile.getState().coins;
beforeEach(() => useProfile.setState({ coins: 100_000, bets: { house: 50_000, player: 15_000 }, history: [] }));

it('offers only bets the balance covers', () => {
  expect(affordable(1_000_000, 100_000)).toBe(100_000);
  expect(affordable(1_000_000, 99_999)).toBe(50_000);
  expect(affordable(10_000, 5_000_000)).toBe(10_000);
  expect(affordable(10_000, 4_999)).toBe(0);
});

it('takes the bet when the match starts and pays it back doubled after a win', () => {
  const { placeBet, record } = useProfile.getState();
  const bet = placeBet('house');
  expect([bet, coins()]).toEqual([50_000, 50_000]);
  record(result(true), bet);
  expect(coins()).toBe(150_000);
  record(result(false), placeBet('house'));
  expect(coins()).toBe(100_000);
  expect(useProfile.getState().rescued).toBe(false);
});

it('stakes a player who lost everything', () => {
  useProfile.setState({ coins: 50_000 });
  const { placeBet, record } = useProfile.getState();
  record(result(false), placeBet('house'));
  expect(coins()).toBe(TOP_UP);
  expect(useProfile.getState().rescued).toBe(true);
});

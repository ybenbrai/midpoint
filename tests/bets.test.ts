import { beforeEach, expect, it, vi } from 'vitest';
import { VENUES } from '@engine';
import { tableOf } from '@/game/tables';

vi.mock('@/lib/storage', () => ({ storage: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } }));
vi.mock('@/lib/backend', () => ({ supabase: null }));
vi.mock('@/lib/audio', () => ({ setSoundEnabled: () => {} }));
vi.mock('@/lib/music', () => ({ setMusic: () => {} }));
vi.mock('@/lib/haptics', () => ({ setHapticsEnabled: () => {} }));
vi.mock('@/game/fire', () => ({ setFireEnabled: () => {} }));
const { HOUSE_BET, TOP_UP, useProfile } = await import('@/store/profile');

const result = (won: boolean) => ({ id: crypto.randomUUID(), mode: 'ai' as const, opponent: 'The House (easy)', won, my_score: 1, their_score: 0, midpoints: 0, played_at: '' });
const coins = () => useProfile.getState().coins;
beforeEach(() => useProfile.setState({ coins: 10_000, history: [] }));

it('takes the entry when the match starts and pays it back doubled after a win', () => {
  const { placeBet, record } = useProfile.getState();
  const bet = placeBet(HOUSE_BET.hard);
  expect([bet, coins()]).toEqual([5_000, 5_000]);
  record(result(true), bet);
  expect(coins()).toBe(15_000);
  record(result(false), placeBet(HOUSE_BET.medium));
  expect(coins()).toBe(13_000);
  expect(useProfile.getState().rescued).toBe(false);
});

it('stakes a player who lost everything', () => {
  useProfile.setState({ coins: 500 });
  const { placeBet, record } = useProfile.getState();
  record(result(false), placeBet(HOUSE_BET.easy));
  expect(coins()).toBe(TOP_UP);
  expect(useProfile.getState().rescued).toBe(true);
});

it('has a table design for every venue, each dearer than the last', () => {
  expect(VENUES.map((v) => tableOf(v.id).id)).toEqual(VENUES.map((v) => v.id));
  expect(VENUES.every((v, i) => !i || v.entry > VENUES[i - 1]!.entry)).toBe(true);
});

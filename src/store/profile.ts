import { create } from 'zustand';
import type { Difficulty } from '@/game/ai';
import { DEFAULT_AVATAR, DEFAULT_DECK } from '@/game/decks';
import { DEFAULT_FLAME } from '@/game/flames';
import { MATCH_TABLE } from '@/game/numbers';
import { DEFAULT_TABLE } from '@/game/tables';
import { setFireEnabled } from '@/game/fire';
import { setSoundEnabled } from '@/lib/audio';
import { setHapticsEnabled } from '@/lib/haptics';
import { setMusic } from '@/lib/music';
import { DEFAULT_MUSIC } from '@/lib/pieces';
import { supabase } from '@/lib/backend';
import { storage } from '@/lib/storage';

export interface MatchRecord {
  id: string;
  mode: 'ai' | 'private' | 'ranked';
  opponent: string;
  won: boolean;
  my_score: number;
  their_score: number;
  midpoints: number;
  played_at: string;
}

export interface Account {
  id: string;
  email: string;
  elo: number;
  ranked_wins: number;
  ranked_losses: number;
}

interface Saved {
  name: string;
  /** The deck, table and numbers used when this player hosts. */
  deck: string;
  tabletop: string;
  numbers: string;
  flame: string;
  avatar: string;
  cardBack: string;
  sound: boolean;
  music: boolean;
  piece: string;
  /** 0 to 1. */
  musicVolume: number;
  /** Animated flames. Off means a steady glow. */
  fire: boolean;
  vibration: boolean;
  /** First-match tips this player has already been shown. */
  tips: string[];
  difficulty: Difficulty;
  history: MatchRecord[];
  /** Play money. It can't be bought, sold or cashed out. */
  coins: number;
  /** The bet last chosen against each kind of opponent. */
  bets: Record<Rival, number>;
}

interface ProfileState extends Saved {
  loaded: boolean;
  account: Account | null;
  /** The last loss emptied the balance, so it was topped up. */
  rescued: boolean;
  /** They followed a reset link from an email and still have to choose a new password. */
  recovering: boolean;
  update: (patch: Partial<Pick<Saved, 'name' | 'deck' | 'tabletop' | 'numbers' | 'flame' | 'avatar' | 'cardBack' | 'sound' | 'music' | 'piece' | 'musicVolume' | 'fire' | 'vibration' | 'bets' | 'tips' | 'difficulty'>>) => void;
  /** Puts coins on the table when a match starts. Walking away from the match forfeits them. */
  placeBet: (rival: Rival) => number;
  takeBack: (bet: number) => void;
  topUp: () => void;
  /** Saves a finished match. The winner gets the bet back, doubled. */
  record: (r: MatchRecord, bet: number) => void;
  /** Sends name, avatar and cards to the server, so the other player sees them. */
  publish: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  signOut: () => Promise<void>;
}

const KEY = 'midpoint.profile';
const HISTORY_LIMIT = 500;
const START_COINS = 100_000;
/** The bets on offer. A bigger balance opens up bigger bets. */
export const BETS = [5_000, 10_000, 15_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000, 2_500_000, 5_000_000, 10_000_000];
/** Players who can't cover the smallest bet are staked back up to this, so nobody gets locked out. */
export const TOP_UP = 50_000;
const toppedUp = (coins: number) => (coins < BETS[0]! ? TOP_UP : coins);
export type Rival = 'house' | 'player';
/** The chosen bet, or the biggest one the balance still covers. Zero when it covers none. */
export const affordable = (wanted: number, coins: number) => BETS.findLast((b) => b <= wanted && b <= coins) ?? 0;
export const HARD_HOUSE = 'The House (hard)';

export const statsOf = (history: MatchRecord[]) => ({
  wins: history.filter((r) => r.won).length,
  losses: history.filter((r) => !r.won).length,
  midpoints: history.reduce((n, r) => n + r.midpoints, 0),
  beatHard: history.some((r) => r.won && r.opponent === HARD_HOUSE),
});
export type Stats = ReturnType<typeof statsOf>;

/** The card back that takes its colours from the deck in play. */
export const MATCH_DECK = 'match';

/** Unlocks are worked out from history, so syncing history also syncs unlocks. */
export const CARD_BACKS: { id: string; name: string; goal: string; unlocked: (s: Stats) => boolean }[] = [
  { id: 'brass', name: 'Brass', goal: 'Yours from the start', unlocked: () => true },
  { id: 'moonlit', name: 'Moonlit', goal: 'Win 3 matches', unlocked: (s) => s.wins >= 3 },
  { id: 'bloom', name: 'Night Bloom', goal: 'Score 25 midpoints', unlocked: (s) => s.midpoints >= 25 },
  { id: 'reactor', name: 'Reactor', goal: 'Win 10 matches', unlocked: (s) => s.wins >= 10 },
  { id: 'house', name: 'House Red', goal: 'Beat the House on Hard', unlocked: (s) => s.beatHard },
];

const guest = (): Saved => ({
  name: `Guest ${Math.floor(1000 + Math.random() * 9000)}`,
  deck: DEFAULT_DECK, tabletop: DEFAULT_TABLE, numbers: MATCH_TABLE, flame: DEFAULT_FLAME, avatar: DEFAULT_AVATAR, cardBack: MATCH_DECK, sound: true, music: true, piece: DEFAULT_MUSIC, musicVolume: 0.5, fire: true, vibration: true, tips: [], difficulty: 'medium', history: [], coins: START_COINS, bets: { house: 10_000, player: 15_000 },
});

const report = (what: string) => ({ error }: { error: unknown }) => {
  if (error) console.warn(`Could not save ${what}. It will be retried at the next sign-in.`, error);
};

export const useProfile = create<ProfileState>((set, get) => ({
  ...guest(),
  loaded: false,
  account: null,
  rescued: false,
  recovering: false,

  update: (patch) => {
    set(patch);
    if (patch.name || patch.cardBack || patch.deck || patch.tabletop || patch.numbers || patch.flame || patch.avatar) void get().publish();
  },

  publish: async () => {
    const id = (await supabase?.auth.getSession())?.data.session?.user.id;
    if (!supabase || !id) return;
    const { name, cardBack, deck, tabletop, numbers, flame, avatar } = get();
    await supabase.from('profiles').update({ name, card_back: cardBack, deck, tabletop, numbers, flame, avatar }).eq('id', id).select('name').maybeSingle()
      .then((saved) => {
        report('your profile')(saved);
        // The server replaces names that aren't allowed.
        if (saved.data && saved.data.name !== name && get().name === name) set({ name: saved.data.name });
      });
  },

  placeBet: (rival) => {
    const { bets, coins } = get();
    const bet = affordable(bets[rival], coins);
    set({ coins: coins - bet });
    return bet;
  },
  takeBack: (bet) => set((s) => ({ coins: s.coins + bet })),
  topUp: () => set((s) => ({ coins: toppedUp(s.coins) })),

  record: (r, bet) => {
    set((s) => {
      const coins = s.coins + (r.won ? bet * 2 : 0);
      return { history: [r, ...s.history].slice(0, HISTORY_LIMIT), coins: toppedUp(coins), rescued: toppedUp(coins) !== coins };
    });
    if (supabase && get().account) void supabase.from('match_history').insert(r).then(report('this match'));
  },

  refreshAccount: async () => {
    const user = (await supabase?.auth.getSession())?.data.session?.user;
    if (!supabase || !user || user.is_anonymous) return set({ account: null });

    const profile = await supabase.from('profiles').select('*').eq('id', user.id).single();
    if (profile.error) return console.warn('Could not load your profile', profile.error);
    const { name, card_back, deck, tabletop, numbers, flame, avatar, elo, ranked_wins, ranked_losses } = profile.data;
    // A new account has no look yet, so it takes over the one chosen on this device.
    const look = get();
    set({
      name, cardBack: card_back ?? look.cardBack, deck: deck ?? look.deck, tabletop: tabletop ?? look.tabletop,
      numbers: numbers ?? look.numbers, flame: flame ?? look.flame, avatar: avatar ?? look.avatar,
      account: { id: user.id, email: user.email ?? '', elo, ranked_wins, ranked_losses },
    });
    if (!deck || !tabletop || !numbers || !flame || !avatar || !card_back) await get().publish();

    const local = get().history;
    if (local.length) {
      await supabase.from('match_history')
        .upsert(local, { onConflict: 'user_id,id', ignoreDuplicates: true }).then(report('your match history'));
    }
    const remote = await supabase.from('match_history')
      .select('id, mode, opponent, won, my_score, their_score, midpoints, played_at')
      .order('played_at', { ascending: false }).limit(HISTORY_LIMIT);
    if (remote.error) return console.warn('Could not load your match history', remote.error);
    const merged = new Map([...get().history, ...(remote.data as MatchRecord[])].map((r) => [r.id, r]));
    set({
      history: [...merged.values()]
        .sort((a, b) => Date.parse(b.played_at) - Date.parse(a.played_at)).slice(0, HISTORY_LIMIT),
    });
  },

  signOut: async () => {
    await supabase?.auth.signOut();
    const { sound, music, piece, musicVolume, fire, vibration, tips, difficulty } = get();
    set({ ...guest(), sound, music, piece, musicVolume, fire, vibration, tips, difficulty, account: null, recovering: false });
  },
}));

export async function loadProfile() {
  const raw = await storage.getItem(KEY).catch(() => null);
  try {
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Saved>;
      // Profiles from before decks existed: the old default back becomes the new default.
      if (!saved.deck && saved.cardBack === 'brass') saved.cardBack = MATCH_DECK;
      useProfile.setState(saved);
    }
  } catch {
    console.warn('Saved profile was unreadable, starting a new one.');
  }
  useProfile.setState({ loaded: true });
  const save = ({ name, deck, tabletop, numbers, flame, avatar, cardBack, sound, music, piece, musicVolume, fire, vibration, tips, difficulty, history, coins, bets }: ProfileState) => {
    setSoundEnabled(sound);
    setMusic({ on: music, piece, volume: musicVolume });
    setFireEnabled(fire);
    setHapticsEnabled(vibration);
    void storage.setItem(KEY, JSON.stringify({ name, deck, tabletop, numbers, flame, avatar, cardBack, sound, music, piece, musicVolume, fire, vibration, tips, difficulty, history, coins, bets } satisfies Saved));
  };
  save(useProfile.getState());
  useProfile.subscribe(save);
  supabase?.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') useProfile.setState({ recovering: true });
    // Supabase calls made inside this callback deadlock, so defer them.
    if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'PASSWORD_RECOVERY') setTimeout(() => void useProfile.getState().refreshAccount(), 0);
  });
}

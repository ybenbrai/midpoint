import { create } from 'zustand';
import { deviceLang, setLang, t, type Lang } from '@/lib/i18n';
import { START_COINS, levelAt, type Difficulty } from '@engine';
import { DEFAULT_AVATAR, DEFAULT_DECK } from '@/game/decks';
import { DEFAULT_FLAME } from '@/game/flames';
import { MATCH_TABLE } from '@/game/numbers';
import { DEFAULT_TABLE } from '@/game/tables';
import { setFireEnabled } from '@/game/fire';
import { setSoundEnabled } from '@/lib/audio';
import { setHapticsEnabled } from '@/lib/haptics';
import { setMusic } from '@/lib/music';
import { DEFAULT_MUSIC } from '@/lib/pieces';
import { callMatch, ensureSession, supabase, type Wallet } from '@/lib/backend';
import { storage } from '@/lib/storage';

export interface MatchRecord {
  id: string;
  mode: 'ai' | 'private' | 'ranked' | 'tournament';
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
  /** Play money. It can't be bought, sold or cashed out. The server keeps the real balance, this is the last one seen. */
  coins: number;
  xp: number;
  /** Coins earned before the server kept them, waiting for an account to move to. */
  deviceCoins: number | null;
  /** Whose history this is. */
  owner: string | null;
  /** Show the other player's emotes. */
  emotes: boolean;
  /** Null follows the device. */
  lang: Lang | null;
}

interface ProfileState extends Saved {
  loaded: boolean;
  account: Account | null;
  /** Known to have no account, not just still loading. */
  noAccount: boolean;
  /** Null until the server has answered. Players get one the first time they play for coins. */
  wallet: Wallet | null;
  /** They followed a reset link from an email and still have to choose a new password. */
  recovering: boolean;
  update: (patch: Partial<Pick<Saved, 'name' | 'deck' | 'tabletop' | 'numbers' | 'flame' | 'avatar' | 'cardBack' | 'sound' | 'music' | 'piece' | 'musicVolume' | 'fire' | 'vibration' | 'tips' | 'difficulty' | 'emotes' | 'lang'>>) => void;
  /** Makes sure this player exists on the server, as a guest if need be. Throws if that fails. */
  connect: () => Promise<void>;
  refreshWallet: () => Promise<void>;
  refreshHistory: () => Promise<void>;
  /** Saves a practice match on this device. The server records the others. */
  record: (r: MatchRecord) => void;
  /** Sends name, avatar and cards to the server, so the other player sees them. */
  publish: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  signOut: () => Promise<void>;
}

const KEY = 'midpoint.profile';
const HISTORY_LIMIT = 500;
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
  deck: DEFAULT_DECK, tabletop: DEFAULT_TABLE, numbers: MATCH_TABLE, flame: DEFAULT_FLAME, avatar: DEFAULT_AVATAR, cardBack: MATCH_DECK, sound: true, music: true, piece: DEFAULT_MUSIC, musicVolume: 0.5, fire: true, vibration: true, tips: [], difficulty: 'medium', history: [], coins: START_COINS, xp: 0, deviceCoins: null, owner: null, emotes: true, lang: null,
});

const report = (what: string) => ({ error }: { error: unknown }) => {
  if (error) console.warn(`Could not save ${what}. It will be retried at the next sign-in.`, error);
};

export const useProfile = create<ProfileState>((set, get) => ({
  ...guest(),
  loaded: false,
  account: null,
  noAccount: false,
  wallet: null,
  recovering: false,

  update: (patch) => {
    set(patch);
    if (patch.lang) void setLang(patch.lang);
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

  connect: async () => {
    await ensureSession(get().name);
    if (!get().wallet) await get().refreshAccount();
    if (!get().wallet) throw new Error(t('Could not reach the server. Check your connection.'));
  },

  refreshWallet: async () => {
    if (!supabase || !(await supabase.auth.getSession()).data.session) return;
    const show = (wallet: Wallet) => set((s) => ({
      wallet, coins: wallet.coins, xp: wallet.xp,
      account: s.account && { ...s.account, elo: wallet.elo, ranked_wins: wallet.wins, ranked_losses: wallet.losses },
    }));
    const wallet = await callMatch<Wallet>({ op: 'sync' });
    const { account, deviceCoins } = get();
    if (!account || deviceCoins === null) return show(wallet);
    // Coins from before balances lived on the server move over once.
    show(wallet.imported ? wallet : await callMatch<Wallet>({ op: 'import', coins: deviceCoins }));
    set({ deviceCoins: null });
  },

  refreshHistory: async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('match_history')
      .select('id, mode, opponent, won, my_score, their_score, midpoints, played_at')
      .order('played_at', { ascending: false }).limit(HISTORY_LIMIT);
    if (error) return console.warn('Could not load your match history', error);
    const merged = new Map([...get().history, ...(data as MatchRecord[])].map((r) => [r.id, r]));
    set({
      history: [...merged.values()]
        .sort((a, b) => Date.parse(b.played_at) - Date.parse(a.played_at)).slice(0, HISTORY_LIMIT),
    });
  },

  record: (r) => set((s) => ({ history: [r, ...s.history].slice(0, HISTORY_LIMIT) })),

  refreshAccount: async () => {
    const user = (await supabase?.auth.getSession())?.data.session?.user;
    if (!supabase || !user) return set({ account: null, noAccount: true, wallet: null });

    const profile = await supabase.from('profiles')
      .select('name, card_back, deck, tabletop, numbers, flame, avatar, elo, ranked_wins, ranked_losses').eq('id', user.id).single();
    if (profile.error) {
      set({ noAccount: !!user.is_anonymous });
      return console.warn('Could not load your profile', profile.error);
    }
    const { name, card_back, deck, tabletop, numbers, flame, avatar, elo, ranked_wins, ranked_losses } = profile.data;
    // A new account has no look yet, so it takes over the one chosen on this device.
    const look = get();
    const someoneElse = look.owner !== null && look.owner !== user.id;
    set({
      name, cardBack: card_back ?? look.cardBack, deck: deck ?? look.deck, tabletop: tabletop ?? look.tabletop,
      numbers: numbers ?? look.numbers, flame: flame ?? look.flame, avatar: avatar ?? look.avatar,
      noAccount: !!user.is_anonymous,
      account: user.is_anonymous ? null : { id: user.id, email: user.email ?? '', elo, ranked_wins, ranked_losses },
      owner: user.id, ...(someoneElse ? { history: [], wallet: null } : {}),
    });
    if (!deck || !tabletop || !numbers || !flame || !avatar || !card_back) await get().publish();
    await Promise.all([get().refreshHistory(), get().refreshWallet().catch((e) => console.warn('Could not load your coins', e))]);
  },

  signOut: async () => {
    await supabase?.auth.signOut();
    const { sound, music, piece, musicVolume, fire, vibration, tips, difficulty, emotes, lang } = get();
    set({ ...guest(), sound, music, piece, musicVolume, fire, vibration, tips, difficulty, emotes, lang, account: null, noAccount: true, wallet: null, recovering: false });
  },
}));

export async function loadProfile() {
  const raw = await storage.getItem(KEY).catch(() => null);
  try {
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Saved>;
      // Profiles from before decks existed: the old default back becomes the new default.
      if (!saved.deck && saved.cardBack === 'brass') saved.cardBack = MATCH_DECK;
      // Saved before the server kept coins.
      if (saved.xp === undefined && saved.coins !== undefined) saved.deviceCoins = saved.coins;
      useProfile.setState(saved);
    }
  } catch {
    console.warn('Saved profile was unreadable, starting a new one.');
  }
  await setLang(useProfile.getState().lang ?? deviceLang()).catch(() => {});
  // A device that never logged in offers it at once, without waiting for the login service.
  useProfile.setState((s) => ({ loaded: true, noAccount: s.owner === null }));
  const save = ({ name, deck, tabletop, numbers, flame, avatar, cardBack, sound, music, piece, musicVolume, fire, vibration, tips, difficulty, history, coins, xp, deviceCoins, owner, emotes, lang }: ProfileState) => {
    setSoundEnabled(sound);
    setMusic({ on: music, piece, volume: musicVolume });
    setFireEnabled(fire);
    setHapticsEnabled(vibration);
    void storage.setItem(KEY, JSON.stringify({ name, deck, tabletop, numbers, flame, avatar, cardBack, sound, music, piece, musicVolume, fire, vibration, tips, difficulty, history, coins, xp, deviceCoins, owner, emotes, lang } satisfies Saved));
  };
  save(useProfile.getState());
  useProfile.subscribe(save);
  supabase?.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') useProfile.setState({ recovering: true });
    // Supabase calls made inside this callback deadlock, so defer them.
    if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'PASSWORD_RECOVERY') setTimeout(async () => {
      // Whatever was being played when the app closed is lost.
      if (event === 'INITIAL_SESSION' && session) await callMatch({ op: 'tour_leave' }).catch(() => {});
      await useProfile.getState().refreshAccount();
    }, 0);
  });
}

/** This player's level. Without a server there is nothing to earn, so nothing is locked. */
export const useLevel = () => useProfile((s) => (supabase ? levelAt(s.xp) : Infinity));

/** Keeps coins, friends and invitations up to date while the app is on screen. */
export function keepInTouch() {
  const look = () => { if (!document.hidden && useProfile.getState().wallet) void useProfile.getState().refreshWallet().catch(() => {}); };
  const timer = setInterval(look, 15_000);
  document.addEventListener('visibilitychange', look);
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); };
}

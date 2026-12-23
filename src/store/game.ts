import { create } from 'zustand';
import {
  HOUSE_BET, applyAction, chooseAction, createGame, forfeit, other, viewFor,
  type Action, type Difficulty, type GameState, type Mode, type PlayerView,
} from '@engine';
import { DEFAULT_DECK, HOUSE_AVATAR, preloadDeck } from '@/game/decks';
import { snapshotCards } from '@/game/stage';
import { sfx } from '@/lib/audio';
import { buzz } from '@/lib/haptics';
import { callMatch, fetchMatch, reportOpponent, watchMatch, type Earned, type MatchRow, type Opponent } from '@/lib/backend';
import { MATCH_TABLE, preloadNumbers } from '@/game/numbers';
import { DEFAULT_TABLE, preloadTable } from '@/game/tables';
import { useProfile } from './profile';

interface TableState {
  /** Practice runs on this device, for no coins. Everything else is dealt and scored by the server. */
  mode: Mode | 'practice';
  level: Difficulty;
  view: PlayerView | null;
  opponent: Opponent;
  /** The cards, table and numbers in play: yours against the House, the host's online. */
  deck: string;
  tabletop: string;
  numbers: string;
  deadline: string | null;
  selected: number | null;
  /** A move is on its way to the server. */
  pending: boolean;
  /** What each player paid to play. */
  bet: number;
  result: Earned | null;
  /** Counts the matches dealt on this device, and the XP this one started with. */
  deal: number;
  xpBefore: number;
  /** The last loss emptied the balance, so the House topped it up. */
  rescued: boolean;
  rematch: { asked: boolean; offered: boolean };
  /** The latest emote from each side. `key` changes every time, so the same one can be shown twice. */
  emote: { mine: { id: number; key: number } | null; theirs: { id: number; key: number } | null };
  error: string | null;
  /** The board filled up with everything equal. The computer waits until the player has read what happens next. */
  tied: boolean;
  playOn: () => void;
  /** The match on the server, if there is one. */
  matchId: () => string | null;
  report: () => Promise<void>;
  practice: (level: Difficulty) => void;
  /** Throws if the match can't start. */
  playHouse: (level: Difficulty) => Promise<void>;
  playOnline: (matchId: string) => void;
  askRematch: () => void;
  sendEmote: (id: number) => void;
  act: (action: Action) => void;
  select: (cardId: number | null) => void;
  resign: () => void;
  /** Leaves the table. If the match is still running, that loses it. */
  leave: () => void;
}

/** The full practice state stays out of the store so the UI can only render a view. */
let local: { state: GameState; level: Difficulty } | null = null;
let matchId: string | null = null;
let stop = () => {};
/** Fetches the online table now instead of waiting for the realtime message. */
let refresh = async () => {};
let emotes = 0;

const pause = () => 1500 + Math.random() * 500;

export const useTable = create<TableState>((set, get) => {
  function receive(view: PlayerView, rest: Partial<TableState> = {}) {
    const before = get().view;
    if (before && view.seq <= before.seq) return;
    snapshotCards();
    const keep = view.hand.some((c) => c.id === get().selected);
    set({ ...rest, view, selected: keep ? get().selected : null, tied: !view.over && (get().tied || (!!before && view.suddenDeath > before.suddenDeath)) });
    if (!before) return sfx.slide();
    playSounds(view);
    if (view.over && !before.over) void finish(view);
  }

  async function finish(view: PlayerView) {
    const { mode, opponent } = get();
    const me = view.you, id = matchId, won = view.winner === me;
    const profile = useProfile.getState();
    if (mode === 'practice') {
      return profile.record({
        id: crypto.randomUUID(), mode: 'ai', opponent: opponent.name, won,
        my_score: view.scores[me], their_score: view.scores[other(me)], midpoints: view.midpoints[me], played_at: new Date().toISOString(),
      });
    }
    const had = profile.coins;
    await profile.refreshWallet().catch(() => {});
    if (matchId === id && !won && had < HOUSE_BET.easy && useProfile.getState().coins > had) set({ rescued: true });
    await profile.refreshHistory();
  }

  function reset() {
    stop();
    stop = () => {};
    refresh = async () => {};
    local = null;
    matchId = null;
    set({
      view: null, selected: null, pending: false, error: null, deadline: null, result: null, rescued: false, bet: 0, tied: false,
      rematch: { asked: false, offered: false }, emote: { mine: null, theirs: null },
    });
  }

  function sitDown(look: Pick<TableState, 'mode' | 'deck' | 'tabletop' | 'numbers' | 'opponent' | 'bet'>) {
    preloadDeck(look.deck);
    preloadTable(look.tabletop);
    preloadNumbers(look.numbers, look.tabletop);
    set((s) => ({ ...look, deal: s.deal + 1, xpBefore: useProfile.getState().xp }));
  }
  const ownLook = () => { const { deck, tabletop, numbers } = useProfile.getState(); return { deck, tabletop, numbers }; };
  const theHouse = (level: Difficulty): Opponent => ({ name: `The House (${level})`, cardBack: 'house', avatar: HOUSE_AVATAR, bot: true });

  function runPractice() {
    if (!local || local.state.over || local.state.turn !== 1) return;
    const table = local;
    const timer = setTimeout(() => {
      if (get().tied) return runPractice();
      table.state = applyAction(table.state, 1, chooseAction(viewFor(table.state, 1), table.level, Math.random), Math.random);
      receive(viewFor(table.state, 0));
      runPractice();
    }, pause());
    stop = () => clearTimeout(timer);
  }

  /** Shows the player's move at once, then the computer's moves one by one at a pace that can be followed. */
  function replay(views: PlayerView[]) {
    const id = matchId;
    const [next, ...later] = views;
    if (next) receive(next);
    if (later.length) {
      const wait = () => {
        const timer = setTimeout(() => (get().tied ? wait() : replay(later)), pause());
        stop = () => clearTimeout(timer);
      };
      wait();
    } else if (get().mode === 'tournament' || get().view?.over) {
      void fetchMatch(id!).then((row) => { if (row && matchId === id) set({ deadline: row.deadline, result: row.result }); }, () => {});
    }
  }

  async function send(request: () => Promise<{ views?: PlayerView[] }>) {
    const id = matchId;
    set({ pending: true, error: null });
    try {
      const { views } = await request();
      if (matchId !== id) return;
      if (views) replay(views);
      else await refresh();
    } catch (e) {
      if (matchId === id) { set({ error: (e as Error).message }); await refresh(); }
    }
    if (matchId === id) set({ pending: false });
  }

  return {
    mode: 'practice', level: 'medium', view: null, opponent: { name: '', cardBack: 'house', avatar: HOUSE_AVATAR }, deck: DEFAULT_DECK, tabletop: DEFAULT_TABLE, numbers: MATCH_TABLE,
    deadline: null, selected: null, pending: false, error: null, tied: false, bet: 0, result: null, deal: 0, xpBefore: 0, rescued: false,
    rematch: { asked: false, offered: false }, emote: { mine: null, theirs: null },

    practice: (level) => {
      reset();
      local = { state: createGame(Math.random), level };
      sitDown({ ...ownLook(), mode: 'practice', opponent: theHouse(level), bet: 0 });
      set({ level });
      receive(viewFor(local.state, 0));
      runPractice();
    },

    playHouse: async (level) => {
      await useProfile.getState().connect();
      const { matchId: id, views } = await callMatch<{ matchId: string; views: PlayerView[] }>({ op: 'house', level });
      reset();
      matchId = id;
      refresh = async () => { const row = await fetchMatch(id).catch(() => null); if (row && matchId === id) receive(row.view, { result: row.result }); };
      useProfile.setState((s) => ({ coins: Math.max(0, s.coins - HOUSE_BET[level]) }));
      sitDown({ ...ownLook(), mode: 'house', opponent: theHouse(level), bet: HOUSE_BET[level] });
      set({ level });
      replay(views);
    },

    playOnline: (id) => {
      reset();
      matchId = id;
      let lastEmote: string | null | undefined;
      const onRow = (row: MatchRow) => {
        if (matchId !== id) return;
        const { view, mode, deck, tabletop, numbers, opponent, deadline, bet, rematch, emote, result } = row;
        if (!get().view) {
          sitDown({ mode, deck, tabletop, numbers, opponent, bet });
          // Moves by a computer player arrive with ours, to be shown one at a time, so there is nothing to watch for.
          if (opponent.bot) stop();
          else void useProfile.getState().refreshWallet().catch(() => {});
        }
        if (lastEmote !== undefined && emote && emote.at !== lastEmote && useProfile.getState().emotes) {
          set((s) => ({ emote: { ...s.emote, theirs: { id: emote.id, key: ++emotes } } }));
          sfx.flip();
        }
        lastEmote = emote?.at ?? null;
        if (rematch !== get().rematch.offered) set((s) => ({ rematch: { ...s.rematch, offered: rematch } }));
        receive(view, { deadline, result });
      };
      const watch = watchMatch(id, onRow);
      const clock = setInterval(() => {
        const { view, deadline } = get();
        if (!view || view.over || view.turn === view.you || !deadline) return;
        // The server decides whether time is really up, so a wrong local clock is harmless.
        if (Date.now() > Date.parse(deadline) + 4000) void callMatch({ op: 'claim', matchId: id }).catch(() => {});
      }, 5000);
      refresh = watch.refresh;
      stop = () => { watch.stop(); clearInterval(clock); };
    },

    askRematch: () => {
      const id = matchId;
      if (!id || get().rematch.asked) return;
      set((s) => ({ rematch: { ...s.rematch, asked: true }, error: null }));
      const ask = async () => {
        if (matchId !== id) return;
        try {
          const { matchId: next } = await callMatch<{ matchId: string | null }>({ op: 'rematch', matchId: id });
          if (matchId !== id) return;
          if (next) return get().playOnline(next);
          setTimeout(ask, 2000);
        } catch (e) {
          if (matchId === id) set((s) => ({ error: (e as Error).message, rematch: { ...s.rematch, asked: false } }));
        }
      };
      void ask();
    },

    sendEmote: (id) => {
      if (!matchId) return;
      set((s) => ({ emote: { ...s.emote, mine: { id, key: ++emotes } } }));
      void callMatch({ op: 'emote', matchId, emote: id }).catch(() => {});
    },

    act: (action) => {
      const { view, pending } = get();
      if (!view || view.over || view.turn !== view.you || pending) return;
      if (local) {
        local.state = applyAction(local.state, 0, action, Math.random);
        receive(viewFor(local.state, 0));
        runPractice();
      } else if (matchId) {
        const id = matchId;
        void send(() => callMatch({ op: 'act', matchId: id, action }));
      }
    },

    playOn: () => set({ tied: false }),

    select: (selected) => {
      if (selected !== null) sfx.flip();
      set({ selected, error: null });
    },

    resign: () => {
      const view = get().view;
      if (!view || view.over) return;
      if (local) {
        stop();
        local.state = forfeit(local.state, 1);
        receive(viewFor(local.state, 0));
      } else if (matchId) {
        const id = matchId;
        if (get().opponent.bot) stop(); // nothing left to replay
        void send(() => callMatch({ op: 'resign', matchId: id }));
      }
    },

    matchId: () => matchId,
    report: async () => { if (matchId) await reportOpponent(matchId); },

    leave: () => {
      if (matchId && !get().view?.over) void callMatch({ op: 'resign', matchId }).catch(() => {}).then(() => useProfile.getState().refreshWallet()).catch(() => {});
      reset();
    },
  };
});

/** Launch sounds only. Impacts are played by the stage when a card lands. */
function playSounds(view: PlayerView) {
  sfx.slide();
  if (view.over) buzz.end(view.winner === view.you);
  if (view.over) (view.winner === view.you ? sfx.win : sfx.lose)();
}

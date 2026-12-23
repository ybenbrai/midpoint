import { create } from 'zustand';
import {
  applyAction, createGame, forfeit, other, venueOf, viewFor,
  type Action, type GameState, type PlayerView,
} from '@engine';
import { chooseAction, type Difficulty } from '@/game/ai';
import { DEFAULT_DECK, HOUSE_AVATAR, preloadDeck } from '@/game/decks';
import { snapshotCards } from '@/game/stage';
import { sfx } from '@/lib/audio';
import { buzz } from '@/lib/haptics';
import { storage } from '@/lib/storage';
import { callMatch, findUnfinished, reportOpponent, watchMatch, type Opponent } from '@/lib/backend';
import { MATCH_TABLE, preloadNumbers } from '@/game/numbers';
import { DEFAULT_TABLE, preloadTable } from '@/game/tables';
import { HOUSE_BET, useProfile } from './profile';

type Mode = 'ai' | 'private' | 'ranked';

interface TableState {
  mode: Mode;
  view: PlayerView | null;
  opponent: Opponent;
  /** The cards, table and numbers in play: yours against the House, the host's online. */
  deck: string;
  tabletop: string;
  numbers: string;
  deadline: string | null;
  selected: number | null;
  /** An online move is on its way to the server. */
  pending: boolean;
  /** Coins riding on this match. They already left the balance. */
  bet: number;
  error: string | null;
  /** A match that was cut short, for example because the phone closed the app. */
  unfinished: Unfinished | null;
  /** Looks for an online match to go back to. */
  checkOnline: () => Promise<void>;
  resume: () => void;
  report: () => Promise<void>;
  playHouse: (difficulty: Difficulty) => void;
  playOnline: (matchId: string) => void;
  act: (action: Action) => void;
  select: (cardId: number | null) => void;
  resign: () => void;
  leave: () => void;
}

// The full local state stays out of the store so the UI can only render a view.
interface HouseGame { state: GameState; difficulty: Difficulty; bet: number }
type Unfinished = { house: HouseGame } | { online: string };
const SAVED = 'midpoint.table';
const SAVED_BET = 'midpoint.bet';
/** The bet already placed on an online match, so going back to it doesn't cost another one. */
let placed: { matchId: string; bet: number } | null = null;

let house: HouseGame | null = null;
let matchId: string | null = null;
let stop = () => {};
/** Fetches the online table now instead of waiting for the realtime message. */
let refresh = async () => {};

export const useTable = create<TableState>((set, get) => {
  function receive(view: PlayerView, rest: Partial<TableState> = {}) {
    const before = get().view;
    if (before && view.seq <= before.seq) return;
    snapshotCards();
    const keep = view.hand.some((c) => c.id === get().selected);
    set({ ...rest, view, selected: keep ? get().selected : null });
    if (!before) return sfx.slide();
    playSounds(view);
    if (view.over && !before.over) finish(view);
  }

  function finish(view: PlayerView) {
    const { mode, opponent } = get();
    const me = view.you;
    useProfile.getState().record({
      id: crypto.randomUUID(), mode, opponent: opponent.name, won: view.winner === me,
      my_score: view.scores[me], their_score: view.scores[other(me)],
      midpoints: view.midpoints[me], played_at: new Date().toISOString(),
    }, get().bet);
    if (mode === 'ranked') setTimeout(() => void useProfile.getState().refreshAccount(), 500);
  }

  /** Keeps the match on the device, so closing the app doesn't lose it. */
  function saveHouse() {
    void (house && !house.state.over ? storage.setItem(SAVED, JSON.stringify(house)) : storage.removeItem(SAVED));
  }

  function sitWithHouse(game: HouseGame) {
    reset();
    house = game;
    const { deck, tabletop, numbers } = useProfile.getState();
    preloadDeck(deck);
    preloadTable(tabletop);
    preloadNumbers(numbers, tabletop);
    set({ mode: 'ai', bet: game.bet, deck, tabletop, numbers, opponent: { name: `The House (${game.difficulty})`, cardBack: 'house', avatar: HOUSE_AVATAR } });
    saveHouse();
    receive(viewFor(game.state, 0));
    runHouse();
  }

  function runHouse() {
    if (!house || house.state.over || house.state.turn !== 1) return;
    const table = house;
    const timer = setTimeout(() => {
      table.state = applyAction(table.state, 1, chooseAction(viewFor(table.state, 1), table.difficulty), Math.random);
      saveHouse();
      receive(viewFor(table.state, 0));
      runHouse();
    }, 1500 + Math.random() * 500);
    stop = () => clearTimeout(timer);
  }

  function reset() {
    stop();
    stop = () => {};
    house = null;
    matchId = null;
    set({ view: null, selected: null, pending: false, error: null, deadline: null, unfinished: null });
  }

  async function sendOnline(request: () => Promise<unknown>) {
    const id = matchId;
    set({ pending: true, error: null });
    try {
      await request();
      if (matchId === id) await refresh();
    } catch (e) {
      if (matchId === id) set({ error: (e as Error).message });
    }
    if (matchId === id) set({ pending: false });
  }

  return {
    mode: 'ai', view: null, opponent: { name: '', cardBack: 'house', avatar: HOUSE_AVATAR }, deck: DEFAULT_DECK, tabletop: DEFAULT_TABLE, numbers: MATCH_TABLE,
    deadline: null, selected: null, pending: false, error: null, unfinished: null, bet: 0,

    playHouse: (difficulty) => sitWithHouse({ state: createGame(Math.random), difficulty, bet: useProfile.getState().placeBet(HOUSE_BET[difficulty]) }),

    playOnline: (id) => {
      reset();
      matchId = id;
      const watch = watchMatch(id, ({ view, mode, venue, deck, tabletop, numbers, opponent, deadline }) => {
        if (matchId !== id) return;
        if (!get().view) {
          if (placed?.matchId !== id) {
            placed = { matchId: id, bet: useProfile.getState().placeBet(venueOf(venue).entry) };
            void storage.setItem(SAVED_BET, JSON.stringify(placed));
          }
          set({ bet: placed.bet });
          preloadDeck(deck); preloadTable(tabletop); preloadNumbers(numbers, tabletop);
        }
        receive(view, { mode, deck, tabletop, numbers, opponent, deadline });
      });
      const clock = setInterval(() => {
        const { view, deadline } = get();
        if (!view || view.over || view.turn === view.you || !deadline) return;
        // The server decides whether time is really up, so a wrong local clock is harmless.
        if (Date.now() > Date.parse(deadline) + 4000) void callMatch({ op: 'claim', matchId: id }).catch(() => {});
      }, 5000);
      refresh = watch.refresh;
      stop = () => { watch.stop(); clearInterval(clock); };
    },

    act: (action) => {
      const { view, pending } = get();
      if (!view || view.over || view.turn !== view.you || pending) return;
      if (house) {
        house.state = applyAction(house.state, 0, action, Math.random);
        saveHouse();
        receive(viewFor(house.state, 0));
        runHouse();
      } else if (matchId) {
        const id = matchId;
        void sendOnline(() => callMatch({ op: 'act', matchId: id, action }));
      }
    },

    select: (selected) => {
      if (selected !== null) sfx.flip();
      set({ selected, error: null });
    },

    resign: () => {
      const view = get().view;
      if (!view || view.over) return;
      if (house) {
        stop();
        house.state = forfeit(house.state, 1);
        saveHouse();
        receive(viewFor(house.state, 0));
      } else if (matchId) {
        const id = matchId;
        void sendOnline(() => callMatch({ op: 'resign', matchId: id }));
      }
    },

    checkOnline: async () => {
      const id = await findUnfinished().catch(() => null);
      if (id && !matchId && !house) set({ unfinished: { online: id } });
    },

    resume: () => {
      const { unfinished } = get();
      if (!unfinished) return;
      if ('online' in unfinished) get().playOnline(unfinished.online);
      else sitWithHouse(unfinished.house);
    },

    report: async () => { if (matchId) await reportOpponent(matchId); },

    leave: () => {
      // Getting up before the first card is played costs nothing.
      if (house && house.state.seq === 0 && !house.state.over) useProfile.getState().takeBack(house.bet);
      if (house) void storage.removeItem(SAVED);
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

/** Offers the match against the House that was running when the app last closed. */
export async function loadUnfinished() {
  try {
    placed = JSON.parse((await storage.getItem(SAVED_BET)) ?? 'null');
    const saved = JSON.parse((await storage.getItem(SAVED)) ?? 'null') as HouseGame | null;
    if (saved && !saved.state.over && !house) useTable.setState({ unfinished: { house: { ...saved, bet: saved.bet ?? 0 } } });
  } catch {
    void storage.removeItem(SAVED);
  }
}

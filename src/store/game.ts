import { create } from 'zustand';
import {
  applyAction, createGame, forfeit, other, viewFor,
  type Action, type GameState, type PlayerView,
} from '@engine';
import { chooseAction, type Difficulty } from '@/game/ai';
import { DEFAULT_DECK, HOUSE_AVATAR, preloadDeck } from '@/game/decks';
import { snapshotCards } from '@/game/stage';
import { sfx } from '@/lib/audio';
import { callMatch, watchMatch, type Opponent } from '@/lib/backend';
import { MATCH_TABLE, preloadNumbers } from '@/game/numbers';
import { DEFAULT_TABLE, preloadTable } from '@/game/tables';
import { useProfile } from './profile';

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
  error: string | null;
  playHouse: (difficulty: Difficulty) => void;
  playOnline: (matchId: string) => void;
  act: (action: Action) => void;
  select: (cardId: number | null) => void;
  resign: () => void;
  leave: () => void;
}

// The full local state stays out of the store so the UI can only render a view.
let house: { state: GameState; difficulty: Difficulty } | null = null;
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
    });
    if (mode === 'ranked') setTimeout(() => void useProfile.getState().refreshAccount(), 500);
  }

  function runHouse() {
    if (!house || house.state.over || house.state.turn !== 1) return;
    const table = house;
    const timer = setTimeout(() => {
      table.state = applyAction(table.state, 1, chooseAction(viewFor(table.state, 1), table.difficulty), Math.random);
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
    set({ view: null, selected: null, pending: false, error: null, deadline: null });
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
    deadline: null, selected: null, pending: false, error: null,

    playHouse: (difficulty) => {
      reset();
      house = { state: createGame(Math.random), difficulty };
      const { deck, tabletop, numbers } = useProfile.getState();
      preloadDeck(deck);
      preloadTable(tabletop);
      preloadNumbers(numbers, tabletop);
      set({ mode: 'ai', deck, tabletop, numbers, opponent: { name: `The House (${difficulty})`, cardBack: 'house', avatar: HOUSE_AVATAR } });
      receive(viewFor(house.state, 0));
      runHouse();
    },

    playOnline: (id) => {
      reset();
      matchId = id;
      const watch = watchMatch(id, ({ view, mode, deck, tabletop, numbers, opponent, deadline }) => {
        if (matchId !== id) return;
        if (!get().view) { preloadDeck(deck); preloadTable(tabletop); preloadNumbers(numbers, tabletop); }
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
        receive(viewFor(house.state, 0));
      } else if (matchId) {
        const id = matchId;
        void sendOnline(() => callMatch({ op: 'resign', matchId: id }));
      }
    },

    leave: reset,
  };
});

/** Launch sounds only. Impacts are played by the stage when a card lands. */
function playSounds(view: PlayerView) {
  sfx.slide();
  if (view.over) (view.winner === view.you ? sfx.win : sfx.lose)();
}

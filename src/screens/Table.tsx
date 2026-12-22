import { AnimatePresence, motion, useAnimate, useMotionValue, useReducedMotion } from 'framer-motion';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  JOKER, SWAP_COST, canSwapCard, other, targetsFor,
  type Card, type PlayerView,
} from '@engine';
import { choreograph, clearStage, useStage } from '@/game/stage';
import { STAKE, TOP_UP, useProfile } from '@/store/profile';
import { useTable } from '@/store/game';
import { rankLabel } from '@/ui/Card';
import { DEFAULT_DECK, DeckProvider, deckOf } from '@/game/decks';
import { GOLD, theirFlame } from '@/game/flames';
import { TIPS, tipFor } from '@/game/coach';
import { NumbersProvider, numbersFor } from '@/game/numbers';
import { tableOf } from '@/game/tables';
import { Fire, TableLight } from '@/ui/Fire';
import { DragGuide } from '@/ui/DragGuide';
import { Effects } from '@/ui/Effects';
import { Hand, OpenHand, type Point } from '@/ui/Hand';
import { Coin, Frame, NeonButton, Portrait } from '@/ui/Hud';
import { Track } from '@/ui/Track';

const inside = (el: Element | null, p: Point, margin = 0) => {
  const r = el?.getBoundingClientRect();
  return !!r && p.x > r.left - margin && p.x < r.right + margin && p.y > r.top - margin && p.y < r.bottom + margin;
};

const overSwapZone = (p: Point) => [...document.querySelectorAll('[data-swap]')].some((el) => inside(el, p, 6));

/** The open slot closest to a point. This is where the guide leads while a card is in the air. */
function nearestSlot(p: Point, targets: number[]): number | null {
  const x = (slot: number) => {
    const r = document.querySelector(`[data-slot="${slot}"]`)!.getBoundingClientRect();
    return Math.abs(r.left + r.width / 2 - p.x);
  };
  return targets.length ? targets.reduce((a, b) => (x(b) < x(a) ? b : a)) : null;
}

/** The slot a dragged card would land in. Number cards have only one, so the whole track accepts them. */
function slotUnder(p: Point, targets: number[]): number | null {
  if (!inside(document.querySelector('[data-track]'), p, 40)) return null;
  return nearestSlot(p, targets);
}

export function Table({ onLeave }: { onLeave: () => void }) {
  const t = useTable();
  const { name, avatar, flame, sound, music, tips, update } = useProfile();
  const [aimed, setAimed] = useState<number | null>(null);
  const [overSwap, setOverSwap] = useState(false);
  const [dragging, setDragging] = useState<{ card: Card; toward: number | null } | null>(null);
  const at = { x: useMotionValue(0), y: useMotionValue(0) };
  const [confirming, setConfirming] = useState(false);
  const { view } = t;
  const seconds = useCountdown(view?.over ? null : t.deadline);
  const shaker = useChoreography(view);
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    const look = () => setOffline(!navigator.onLine);
    const keys = (e: KeyboardEvent) => { if (e.key === 'Escape') { setConfirming(false); useTable.getState().select(null); } };
    addEventListener('online', look); addEventListener('offline', look); addEventListener('keydown', keys);
    return () => { removeEventListener('online', look); removeEventListener('offline', look); removeEventListener('keydown', keys); };
  }, []);
  // A tip has done its job once the moment it describes has passed.
  const tip = view && tipFor(view, view.hand.find((c) => c.id === t.selected) ?? null, tips);
  const lastTip = useRef<{ tip: string; seq: number } | null>(null);
  useEffect(() => {
    const shown = lastTip.current, seq = view?.seq ?? 0;
    if (shown && (shown.seq !== seq || (shown.tip === 'pick' && t.selected !== null))) {
      lastTip.current = null;
      if (!tips.includes(shown.tip)) update({ tips: [...tips, shown.tip] });
    } else if (tip) lastTip.current = { tip, seq };
  }, [tip, view?.seq, t.selected, tips, update, view]);

  if (!view) {
    return (
      <main className="room screen grid place-items-center text-lg text-muted">
        <div className="text-center">Joining the table<br /><button className="btn-quiet mt-4" onClick={onLeave}>Leave</button></div>
      </main>
    );
  }

  const me = view.you;
  const them = other(me);
  const myTurn = view.turn === me && !view.over;
  const active = myTurn && !t.pending;
  const card = view.hand.find((c) => c.id === t.selected) ?? null;
  const targets = active && card ? targetsFor(view, card) : [];
  const onlySlot = card && card.rank !== JOKER ? (targets[0] ?? null) : null;
  const locked = (c: Card) => view.turn === me && view.justTraded.includes(c.id);
  const canTrade = (c: Card) => active && canSwapCard(view, me, view.deckCount, c.id);
  const tradeOpen = card !== null && canTrade(card);

  const clear = () => { setAimed(null); setOverSwap(false); setDragging(null); };
  const follow = (c: Card, p: Point) => {
    at.x.set(p.x);
    at.y.set(p.y);
    const targets = active ? targetsFor(view, c) : [];
    const swap = overSwapZone(p);
    const toward = swap ? null : nearestSlot(p, targets);
    setOverSwap(swap);
    setAimed(swap ? null : slotUnder(p, targets));
    setDragging((d) => (d && d.card.id === c.id && d.toward === toward ? d : { card: c, toward }));
  };
  const play = (c: Card, slot: number) => { clear(); t.act({ type: 'play', cardId: c.id, slot }); };
  const tap = (c: Card) => {
    if (c.id !== t.selected) return t.select(c.id);
    if (onlySlot !== null) return play(c, onlySlot);
    t.select(null);
  };
  const drop = (c: Card, p: Point) => {
    const overTrade = overSwapZone(p);
    const slot = overTrade ? null : slotUnder(p, targetsFor(view, c));
    clear();
    if (overTrade && canTrade(c)) t.act({ type: 'swap', cardId: c.id });
    else if (slot !== null) play(c, slot);
    else t.select(null);
  };

  const table = tableOf(t.tabletop);
  const canLeaveFreely = view.over || view.seq === 0 && t.mode === 'ai';

  // Right-click anywhere on the table puts the selected card back.
  const putDown = (e: React.MouseEvent) => {
    e.preventDefault();
    // A long press on a touch screen also arrives here, and that must not drop the card being held.
    const touch = (e.nativeEvent as PointerEvent).pointerType === 'touch';
    if (!touch && !dragging && t.selected !== null) t.select(null);
  };

  return (
    <DeckProvider value={t.deck}>
    <NumbersProvider value={numbersFor(t.numbers, t.tabletop)}>
    <main style={{ '--rail': `${-100 * table.rail}%`, '--flame': flame } as React.CSSProperties} className={`room relative h-dvh overflow-hidden ${deckOf(t.deck).id === DEFAULT_DECK ? '' : 'room-art'}`} onContextMenu={putDown}>
      {/* Full-bleed, so the light and glow layers don't move when a shake makes this their containing block. */}
      <div ref={shaker} className="absolute inset-0">
        <img src={table.src} alt="" draggable={false} className="plate" />
        <TableLight table={table} />

        <div className="corner">
          <button className="link" aria-pressed={music} onClick={() => update({ music: !music })}>MUSIC {music ? 'ON' : 'OFF'}</button>
          <button className="link" aria-pressed={sound} onClick={() => update({ sound: !sound })}>SOUND {sound ? 'ON' : 'OFF'}</button>
          <button className="link" onClick={() => (canLeaveFreely ? onLeave() : setConfirming(true))}>LEAVE</button>
        </div>

        <section className="area-them"><Portrait who="house" flame={theirFlame(t.opponent.flame, flame)} avatar={t.opponent.avatar} name={t.opponent.name} points={view.scores[them]} playing={!view.over && view.turn === them} seconds={seconds} /></section>
        <section className="area-open"><OpenHand cards={view.opponentHand} name={t.opponent.name} /></section>
        <section className="area-track">
          <div className="plane"><Track view={view} targets={targets} choosing={active && card !== null} ghost={dragging?.card ?? null} aimed={dragging ? aimed : (aimed ?? onlySlot)} onAim={setAimed} onSlot={(s) => card && play(card, s)} /></div>
        </section>
        <section className="area-you"><Portrait who="you" flame={flame} avatar={avatar} name={name} points={view.scores[me]} playing={myTurn} seconds={seconds} /></section>

        <section className={`area-trade ${overSwap ? 'area-trade-over' : ''}`}>
          <div className="deck-spot" data-zone="deck" aria-hidden />
          <button
            data-swap data-zone="discard"
            className={`trade-card ${tradeOpen ? 'trade-ready' : ''} ${overSwap ? (tradeOpen ? 'trade-armed' : 'trade-refused') : ''}`}
            disabled={!tradeOpen}
            onClick={() => card && t.act({ type: 'swap', cardId: card.id })}
          >
            <Fire on={overSwap && tradeOpen} color={GOLD} power={1.2} />
            {overSwap && tradeOpen ? (
              <><Chevrons /><strong key="cost">−{SWAP_COST} pt</strong><span>RELEASE TO TRADE</span></>
            ) : card && locked(card) ? (
              <span>JUST DRAWN. TRADE IT NEXT TURN</span>
            ) : view.scores[me] < SWAP_COST && view.turn === me ? (
              <><span>TRADING COSTS {SWAP_COST} POINT</span><small>Your score is 0</small></>
            ) : view.deckCount === 0 ? (
              <span>NO CARDS LEFT TO DRAW</span>
            ) : (
              <><span>DRAG HERE TO TRADE A CARD</span><span>−{SWAP_COST} POINT</span></>
            )}
          </button>
          <NeonButton className="trade-all" disabled={!active || view.deckCount === 0} onClick={() => t.act({ type: 'discard' })}>TRADE ALL &amp; END TURN</NeonButton>
        </section>

        <section className="area-hand">
          <Hand
            cards={view.hand} active={active} selected={t.selected} snapped={aimed !== null || overSwap} locked={locked}
            playable={(c) => targetsFor(view, c).length > 0} onTap={tap} onDrop={drop} onDragMove={follow}
            onDragStart={(c, p) => { t.select(c.id); follow(c, p); }}
          />
        </section>

        {dragging && dragging.toward !== null && <DragGuide at={at} slot={dragging.toward} />}

        <Status view={view} opponent={t.opponent.name} error={t.error ?? (offline && t.mode !== 'ai' ? 'No connection. Trying to reconnect' : null)} tip={tip && !dragging && !confirming ? TIPS[tip] : null} hint={active && card && targets.length === 0 && !overSwap ? whyNot(view, card) : null} />
      </div>

      <Effects />

      <AnimatePresence>
        {confirming && !view.over && (
          <Dialog key="confirm" label="Leave this match?">
            <h2 className="text-2xl font-medium">Leave this match?</h2>
            <p className="mt-2 text-muted">It will count as a loss.</p>
            <div className="mt-6 flex gap-2">
              <button className="btn-line flex-1" onClick={() => setConfirming(false)}>Keep playing</button>
              <button className="btn-main flex-1" onClick={() => { setConfirming(false); t.resign(); }}>Resign</button>
            </div>
          </Dialog>
        )}
        {view.over && <Result key="result" view={view} onLeave={onLeave} />}
      </AnimatePresence>
    </main>
    </NumbersProvider>
    </DeckProvider>
  );
}

/** Launches card flights whenever the table changes, and shakes the camera on big hits. */
function useChoreography(view: PlayerView | null) {
  const [shaker, animate] = useAnimate<HTMLDivElement>();
  const still = useReducedMotion() ?? false;
  const shown = useRef<PlayerView | null>(null);
  const landing = useStage((s) => s.landing);

  useLayoutEffect(() => {
    if (!view || view === shown.current) return;
    choreograph(shown.current, view, still);
    shown.current = view;
  }, [view, still]);

  useLayoutEffect(() => () => { shown.current = null; clearStage(); }, []);

  useEffect(() => {
    if (!landing || still || !shaker.current) return;
    const power = landing.move.points === 7 ? 7 : landing.move.type === 'steal' ? 5 : 0;
    if (power) void animate(shaker.current, { x: [0, -power, power * 0.8, -power * 0.4, 0], y: [0, power * 0.6, -power * 0.4, 0, 0] }, { duration: 0.32 });
  }, [landing, still, animate, shaker]);
  return shaker;
}

/** Seconds left in an online turn, once it is running short. */
function useCountdown(deadline: string | null): number | null {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deadline]);
  if (!deadline) return null;
  const left = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000));
  return left <= 30 ? left : null;
}

/** Explains a card that has nowhere to go, since the Joker rules in particular are easy to misread. */
function whyNot(view: PlayerView, card: Card): string {
  const there = view.board[card.rank - 1];
  if (there?.card.rank !== JOKER) return `Slot ${rankLabel(card.rank)} is already filled`;
  return there.by === view.you
    ? 'You played that Joker, so you can\'t steal it'
    : 'Too late: a Joker can only be stolen the turn after it\'s played';
}

/** Arrows running inward from every side of the trade box. */
const Chevrons = () => (
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="chevrons" aria-hidden>
    {[0, 90, 180, 270].map((a) => (
      <g key={a} transform={`rotate(${a} 50 50)`}>{[0, 1].map((i) => <path key={i} d={`M42 ${5 + i * 8} 50 ${12 + i * 8} 58 ${5 + i * 8}`} style={{ animationDelay: `${i * 0.15}s` }} />)}</g>
    ))}
  </svg>
);

/** Always read out. Only shown when the table itself doesn't make it obvious. */
function Status({ view, opponent, error, tip, hint }: { view: PlayerView; opponent: string; error: string | null; tip: string | null; hint: string | null }) {
  const mine = view.turn === view.you;
  const skipped = view.last?.skipped ? (mine ? 'They have no move. Go again.' : 'You have no move.') : null;
  const sudden = view.suddenDeath > 0 ? 'Sudden Death: first midpoint wins' : null;
  const shown = error ?? hint ?? skipped ?? sudden ?? tip;
  const canSteal = mine && view.stealable !== null && view.hand.some((c) => c.rank === view.stealable! + 1);
  return (
    <>
      <p role="status" className="sr-only left-8 top-8">{mine ? 'Your turn' : `${opponent} is playing`}. {canSteal && `You can steal the Joker on ${rankLabel(view.stealable! + 1)}. `}{shown}</p>
      {shown && <p className={`notice ${error ? 'text-crimson' : shown === tip ? 'coach' : ''}`} aria-hidden>{shown}</p>}
    </>
  );
}

function Dialog({ label, delay = 0, children }: { label: string; delay?: number; children: React.ReactNode }) {
  return (
    <motion.div
      className="absolute inset-0 z-50 grid place-items-center overflow-y-auto bg-black/70 p-4"
      initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay } }} exit={{ opacity: 0 }}
    >
      <motion.div
        role="dialog" aria-modal aria-label={label}
        className="w-full max-w-sm"
        initial={{ y: 30 }} animate={{ y: 0, transition: { delay } }}
      >
        <Frame className="bg-felt/95 p-6">{children}</Frame>
      </motion.div>
    </motion.div>
  );
}

function Result({ view, onLeave }: { view: PlayerView; onLeave: () => void }) {
  const { mode, playHouse, opponent, report } = useTable();
  const [reported, setReported] = useState<string | null>(null);
  const { difficulty, coins } = useProfile();
  const me = view.you;
  const them = other(me);
  const won = view.winner === me;
  const tied = view.scores[0] === view.scores[1];
  const behind = view.scores[view.winner!]! < view.scores[other(view.winner!)]!;
  const reason =
    view.last === null ? (won ? 'Your opponent left or ran out of time.' : 'You left or ran out of time.')
    : view.suddenDeath > 0 && (view.last.points === 7 || behind) ? 'Decided by a Sudden Death midpoint.'
    : tied ? 'Scores tied, so midpoints decided it.'
    : null;
  return (
    <Dialog label="Match result" delay={view.last ? 2.3 : 0}>
      <h2 className="title !text-5xl">{won ? 'YOU WIN' : 'YOU LOSE'}</h2>
      <p className={`mt-1 text-center text-lg ${won ? 'text-neon' : 'text-crimson'}`}>{won ? '+' : '−'}<Coin />{STAKE[mode].toLocaleString()}</p>
      {reason && <p className="mt-1 text-center text-muted">{reason}</p>}
      {!won && coins === TOP_UP && <p className="mt-1 text-center text-muted">You ran low, so the House staked you back to {TOP_UP.toLocaleString()}.</p>}
      <table className="mt-5 w-full text-left tabular-nums">
        <thead className="text-sm text-muted"><tr><th /><th className="text-right font-normal">Points</th><th className="text-right font-normal">Midpoints</th></tr></thead>
        <tbody className="text-lg">
          {[{ who: 'You', p: me }, { who: opponent.name, p: them }].map(({ who, p }) => (
            <tr key={p} className="border-t border-line">
              <td className="py-2">{who}</td>
              <td className="text-right">{view.scores[p]}</td>
              <td className="text-right">{view.midpoints[p]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-6 flex gap-2">
        <button className="btn-line flex-1" onClick={onLeave}>Leave table</button>
        {mode === 'ai' && <button className="btn-main flex-1" onClick={() => playHouse(difficulty)}>Play again</button>}
      </div>
      {mode !== 'ai' && (reported ? <p role="status" className="mt-3 text-center text-sm text-muted">{reported}</p> : (
        <button className="btn-quiet mx-auto mt-2 !flex text-sm" onClick={() => void report().then(() => setReported('Thanks. We\'ll look at this name.'), (e: Error) => setReported(e.message))}>Report this player's name</button>
      ))}
    </Dialog>
  );
}

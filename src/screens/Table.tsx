import { AnimatePresence, motion, useAnimate, useMotionValue, useReducedMotion } from 'framer-motion';
import { locale, nameOf, t as say, useLang } from '@/lib/i18n';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  JOKER, SWAP_COST, canSwapCard, other, rankAt, targetsFor,
  type Card, type PlayerView,
} from '@engine';
import { choreograph, clearStage, useStage } from '@/game/stage';
import { useProfile } from '@/store/profile';
import { useTable } from '@/store/game';
import { sfx } from '@/lib/audio';
import { buzz } from '@/lib/haptics';
import { canFill, toggleFull } from '@/lib/screen';
import { rankLabel } from '@/ui/Card';
import { DEFAULT_DECK, DeckProvider, deckOf } from '@/game/decks';
import { GOLD, theirFlame } from '@/game/flames';
import { EMOTES } from '@/game/emotes';
import { opened } from '@/game/unlocks';
import { callMatch } from '@/lib/backend';
import { Icon, LevelBar, Mask, RankCard, rankName } from '@/ui/Progress';
import { TIPS, tipFor } from '@/game/coach';
import { NumbersProvider, numbersFor } from '@/game/numbers';
import { tableOf } from '@/game/tables';
import { Fire, TableLight } from '@/ui/Fire';
import { DragGuide } from '@/ui/DragGuide';
import { Effects } from '@/ui/Effects';
import { Count } from '@/ui/Count';
import { Intro } from '@/ui/Intro';
import { showLevelUp } from '@/ui/LevelUp';
import { POINTS_TRAVEL, flyPoints, shower } from '@/ui/celebrate';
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
  const myElo = useProfile((s) => s.account?.elo);
  const seconds = useCountdown(view?.over ? null : t.deadline);
  const shaker = useChoreography(view);
  const scores = useArrivedScores(view, { mine: flame, theirs: theirFlame(t.opponent.flame, flame) });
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

  // Against another player the clock keeps running, so the message can't stay in the way for long.
  const { tied, playOn } = t, timed = t.deadline !== null;
  useEffect(() => {
    if (!tied || !timed) return;
    const timer = setTimeout(playOn, 12_000);
    return () => clearTimeout(timer);
  }, [tied, timed, playOn]);

  if (!view) {
    return (
      <main className="room screen grid place-items-center text-lg text-muted">
        <div className="text-center">{say('Joining the table')}<br /><button className="btn-quiet mt-4" onClick={onLeave}>{say('Leave')}</button></div>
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
    const slot = swap ? null : slotUnder(p, targets);
    if (slot !== null && slot !== aimed) buzz.snap();
    setAimed(slot);
    setDragging((d) => (d && d.card.id === c.id && d.toward === toward ? d : { card: c, toward }));
  };
  const play = (c: Card, slot: number) => { clear(); t.act({ type: 'play', cardId: c.id, slot }); };
  // The first tap picks a card up, the second puts it back. Only a slot or a drag plays it.
  const tap = (c: Card) => t.select(c.id === t.selected ? null : c.id);
  const drop = (c: Card, p: Point) => {
    const overTrade = overSwapZone(p);
    const slot = overTrade ? null : slotUnder(p, targetsFor(view, c));
    clear();
    if (overTrade && canTrade(c)) t.act({ type: 'swap', cardId: c.id });
    else if (slot !== null) play(c, slot);
    else t.select(null);
  };

  const table = tableOf(t.tabletop);
  const canLeaveFreely = view.over || t.mode === 'practice';
  const canEmote = !t.opponent.bot && !view.over;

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
    <main dir="ltr" style={{ '--rail': `${-100 * table.rail}%`, '--flame': flame } as React.CSSProperties} className={`room relative h-dvh overflow-hidden ${deckOf(t.deck).id === DEFAULT_DECK ? '' : 'room-art'}`} onContextMenu={putDown}>
      {/* Full-bleed, so the light and glow layers don't move when a shake makes this their containing block. */}
      <div ref={shaker} className="absolute inset-0">
        <img src={table.src} alt="" draggable={false} className="plate" />
        <TableLight table={table} />

        <div className="corner">
          {canEmote && <Emotes onSend={t.sendEmote} />}
          <Pop icon="menu" label={say('Menu')}>
            {(close) => (
              <>
                <button aria-pressed={music} onClick={() => update({ music: !music })}>{say('MUSIC {0}', music ? say('ON') : say('OFF'))}</button>
                <button aria-pressed={sound} onClick={() => update({ sound: !sound })}>{say('SOUND {0}', sound ? say('ON') : say('OFF'))}</button>
                {canFill && <button onClick={() => { close(); void toggleFull().catch(() => {}); }}>{say('FULL SCREEN')}</button>}
                <button onClick={() => { close(); if (canLeaveFreely) onLeave(); else setConfirming(true); }}>{say('LEAVE')}</button>
              </>
            )}
          </Pop>
        </div>

        <section className="area-them"><Portrait who="house" flame={theirFlame(t.opponent.flame, flame)} avatar={t.opponent.avatar} name={t.opponent.name} points={scores[them]} playing={!view.over && view.turn === them} seconds={seconds} elo={t.mode === 'ranked' ? t.opponent.elo : undefined} /><Said emote={t.emote.theirs} /></section>
        <section className="area-open"><OpenHand cards={view.opponentHand} name={t.opponent.name} /></section>
        <section className="area-track">
          <div className="plane"><Track view={view} targets={targets} choosing={active && card !== null} ghost={dragging?.card ?? null} aimed={dragging ? aimed : (aimed ?? onlySlot)} onAim={setAimed} onSlot={(s) => card && play(card, s)} /></div>
        </section>
        <section className="area-you"><Portrait who="you" flame={flame} avatar={avatar} name={name} points={scores[me]} playing={myTurn} seconds={seconds} elo={t.mode === 'ranked' ? myElo : undefined} /><Said emote={t.emote.mine} /></section>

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
              <><Chevrons /><strong key="cost">{say('−{0} pt', SWAP_COST)}</strong><span>{say('RELEASE TO TRADE')}</span></>
            ) : card && locked(card) ? (
              <span>{say('JUST DRAWN. TRADE IT NEXT TURN')}</span>
            ) : view.scores[me] < SWAP_COST && view.turn === me ? (
              <><span>{say('TRADING COSTS {0} POINT', SWAP_COST)}</span><small>{say('Your score is 0')}</small></>
            ) : view.deckCount === 0 ? (
              <span>{say('NO CARDS LEFT TO DRAW')}</span>
            ) : (
              <><span>{say('DRAG HERE TO TRADE A CARD')}</span><span>{say('−{0} POINT', SWAP_COST)}</span></>
            )}
          </button>
          <NeonButton className="trade-all" disabled={!active || view.deckCount === 0} onClick={() => t.act({ type: 'discard' })}>{say('TRADE ALL & END TURN')}</NeonButton>
        </section>

        <section className="area-hand">
          <Hand
            cards={view.hand} active={active} selected={t.selected} snapped={aimed !== null || overSwap} locked={locked}
            playable={(c) => targetsFor(view, c).length > 0} onTap={tap} onDrop={drop} onDragMove={follow}
            onDragStart={(c, p) => { t.select(c.id); follow(c, p); }}
          />
        </section>

        {dragging && dragging.toward !== null && <DragGuide at={at} slot={dragging.toward} />}

        <Status view={view} opponent={t.opponent.name} error={t.error ?? (offline && t.mode !== 'practice' ? say('No connection. Trying to reconnect') : null)} tip={tip && !dragging && !confirming ? say(TIPS[tip]) : null} hint={active && card && targets.length === 0 && !overSwap ? say('Slot {0} is already filled', rankLabel(card.rank)) : null} />
      </div>

      <Effects />
      <Intro key={t.deal} you={{ name, avatar, flame }} them={{ ...t.opponent, flame: theirFlame(t.opponent.flame, flame) }} pot={t.bet * 2} />

      <AnimatePresence>
        {confirming && !view.over && (
          <Dialog key="confirm" label={say('Leave this match?')}>
            <h2 className="text-2xl font-medium">{say('Leave this match?')}</h2>
            <p className="mt-2 text-muted">{t.bet > 0 ? say('You lose the match and your {0} coins.', t.bet.toLocaleString(locale())) : say('You lose the match.')}</p>
            <div className="mt-6 flex gap-2">
              <button className="btn-line flex-1" onClick={() => setConfirming(false)}>{say('Keep playing')}</button>
              <button className="btn-main flex-1" onClick={() => { setConfirming(false); t.resign(); }}>{say('Leave')}</button>
            </div>
          </Dialog>
        )}
        {t.tied && !confirming && (
          <Dialog key="tied" label={say('Sudden Death')} delay={1.2}>
            <h2 className="title !text-5xl">{say('IT\'S A TIE')}</h2>
            <p className="mt-2 text-center text-lg text-glow">{say('Sudden Death')}</p>
            <p className="mt-3">{view.last?.startedSuddenDeath ? say('The board is full. Points: {0} each. Midpoints: {1} each.', view.scores[me], view.midpoints[me]) : say('The board is full, and you were equal on points and midpoints.')}</p>
            <p className="mt-3">{say('You play on with a new board. The first midpoint on it wins the match, whatever the score.')}</p>
            <button className="btn-main mt-6 w-full" autoFocus onClick={t.playOn}>{say('Play on')}</button>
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

/** The scores as shown: a point counts once its card has landed and it has flown to the player. */
function useArrivedScores(view: PlayerView | null, flames: { mine: string; theirs: string }): readonly [number, number] {
  const flying = useStage((s) => s.flights.some((f) => f.lands === 'slot'));
  const landing = useStage((s) => s.landing);
  const still = useReducedMotion() ?? false;
  const [shown, setShown] = useState<readonly [number, number]>([0, 0]);
  useEffect(() => {
    const points = landing?.move.points ?? 0;
    if (!landing || points <= 0) return;
    flyPoints(landing.box, document.querySelector(`.portrait-${landing.mine ? 'you' : 'house'} .portrait-points`), Math.min(9, points + 2), landing.mine ? flames.mine : flames.theirs);
  }, [landing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!view || flying) return;
    const travels = !still && landing?.seq === view.seq && (landing.move.points ?? 0) > 0;
    const timer = setTimeout(() => setShown(view.scores), travels ? POINTS_TRAVEL * 1000 : 0);
    return () => clearTimeout(timer);
  }, [view, flying, landing, still]);
  return shown;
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
  const skipped = view.last?.skipped ? (mine ? say('They have no move. Go again.') : say('You have no move.')) : null;
  const sudden = view.suddenDeath > 0 ? say('Sudden Death: first midpoint wins') : null;
  const shown = error ?? hint ?? skipped ?? sudden ?? tip;
  const jokers = mine ? view.stealable.filter((i) => view.hand.some((c) => c.rank === i + 1)) : [];
  return (
    <>
      <p role="status" className="sr-only left-8 top-8">{mine ? say('Your turn') : say('{0} is playing', opponent)}. {jokers.map((i) => `${view.board[i]?.by === view.you ? say('You can take back the Joker on {0}.', rankLabel(i + 1)) : say('You can steal the Joker on {0}.', rankLabel(i + 1))} `)}{shown}</p>
      {shown && <p className={`notice ${error ? 'text-crimson' : shown === tip ? 'coach' : ''}`} aria-hidden>{shown}</p>}
    </>
  );
}

function Dialog({ label, delay = 0, wide, children }: { label: string; delay?: number; /** Two columns on a phone. */ wide?: boolean; children: React.ReactNode }) {
  return (
    <motion.div
      className="absolute inset-0 z-50 grid place-items-center overflow-y-auto bg-black/70 p-4"
      initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay } }} exit={{ opacity: 0 }}
    >
      <motion.div
        dir={useLang.getState().lang === 'ar' ? 'rtl' : 'ltr'} role="dialog" aria-modal aria-label={label}
        className={`w-full max-w-sm ${wide ? 'dialog-wide' : ''}`}
        initial={{ y: 30 }} animate={{ y: 0, transition: { delay } }}
      >
        <Frame className="bg-felt/95 p-6 dialog-frame">{children}</Frame>
      </motion.div>
    </motion.div>
  );
}

/** A reaction next to the player who sent it. It fades by itself. */
const Said = ({ emote }: { emote: { id: number; key: number } | null }) => (emote ? <span key={emote.key} className="said" role="status">{say(EMOTES[emote.id]!)}</span> : null);

/** A round button in the corner that opens a small list. A tap anywhere else closes it. */
function Pop({ icon, label, disabled, children }: { icon: 'menu' | 'smile'; label: string; disabled?: boolean; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <div className="pop">
      {open && <div className="fixed inset-0" onPointerDown={close} />}
      <button className="pop-open" aria-label={label} aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}><Icon name={icon} /></button>
      {open && <div className={`pop-list pop-${icon}`}>{children(close)}</div>}
    </div>
  );
}

function Emotes({ onSend }: { onSend: (id: number) => void }) {
  const [resting, setResting] = useState(false);
  const send = (id: number) => { onSend(id); setResting(true); setTimeout(() => setResting(false), 2500); };
  return (
    <Pop icon="smile" label={say('Emotes')} disabled={resting}>
      {(close) => EMOTES.map((e, id) => <button key={e} onClick={() => { close(); send(id); }}>{say(e)}</button>)}
    </Pop>
  );
}

/** What a ranked match did to your rank. Going up a step is worth a show. */
function RankChange({ change, rating, delay }: { change: number; rating: number; delay: number }) {
  const now = rankAt(rating), before = rankAt(rating - change);
  const up = now.step > before.step, down = now.step < before.step;
  useEffect(() => {
    if (!up) return;
    const timer = setTimeout(() => { sfx.level(); buzz.big(); shower(40); }, delay * 1000 + 500);
    return () => clearTimeout(timer);
  }, [up, delay]);
  return (
    <div className="my-3">
      {up && (
        <div className="rank-up" style={{ '--rank': now.rank.color } as React.CSSProperties}>
          <motion.div className="rank-rays" aria-hidden initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: delay + 0.4, duration: 0.6 }} />
          <motion.div initial={{ scale: 0, rotate: -25 }} animate={{ scale: 1, rotate: 0 }} transition={{ delay: delay + 0.4, type: 'spring', stiffness: 260, damping: 14 }}><Mask rank={now.rank} /></motion.div>
          <p className="text-2xl font-semibold" style={{ color: now.rank.color }}>{say('RANK UP!')}</p>
        </div>
      )}
      <RankCard elo={rating} from={rating - change} delay={delay + 0.3} />
      <p className={`mt-1 text-center text-sm ${change > 0 ? 'text-neon' : change < 0 ? 'text-crimson' : 'text-muted'}`}>{change === 0 ? say('No rating lost') : say('Rating {0}{1}', change > 0 ? '+' : '−', Math.abs(change))}{down && `. ${say('You dropped to {0}', rankName(rating))}`}</p>
    </div>
  );
}

function Result({ view, onLeave }: { view: PlayerView; onLeave: () => void }) {
  const { mode, level, practice, playHouse, opponent, report, bet, result, rescued, xpBefore, rematch, askRematch, error } = useTable();
  const [note, setNote] = useState<string | null>(null);
  const [dealing, setDealing] = useState(false);
  const [added, setAdded] = useState(false);
  const coins = useProfile((s) => s.coins);
  const me = view.you;
  const them = other(me);
  const won = view.winner === me;
  const tied = view.scores[0] === view.scores[1];
  const behind = view.scores[view.winner!]! < view.scores[other(view.winner!)]!;
  const reason =
    view.last === null ? (won ? say('Your opponent left or ran out of time.') : say('You left or ran out of time.'))
    : view.suddenDeath > 0 && (view.last.points === 7 || behind) ? (won ? say('It was a tie, and you got the first Sudden Death midpoint.') : say('It was a tie, and your opponent got the first Sudden Death midpoint.'))
    : tied ? say('Scores tied, so midpoints decided it.')
    : null;
  const again = async () => {
    if (mode === 'practice') return practice(level);
    setDealing(true);
    setNote(null);
    try { await playHouse(level); } catch (e) { setNote((e as Error).message); setDealing(false); }
  };
  const tell = (job: Promise<unknown>, done: string) => void job.then(() => setNote(done), (e: Error) => setNote(e.message));
  const befriend = () => { setAdded(true); tell(callMatch({ op: 'befriend', matchId: useTable.getState().matchId() ?? undefined }), say('Friend request sent to {0}.', opponent.name)); };
  const start = view.last ? 2.3 : 0;
  useEffect(() => {
    if (!won) return;
    const timer = setTimeout(() => shower(), start * 1000 + 200);
    return () => clearTimeout(timer);
  }, [won, start]);
  // Once the bar has filled up.
  useEffect(() => {
    if (!result?.levelUp) return;
    const timer = setTimeout(() => showLevelUp(result.level, result.bonus), start * 1000 + 2400);
    return () => clearTimeout(timer);
  }, [result?.levelUp]); // eslint-disable-line react-hooks/exhaustive-deps
  const news = result?.levelUp ? opened(result.level) : [];
  return (
    <Dialog label={say('Match result')} delay={start} wide>
      <div className="result">
      <div>
      <motion.div initial={won ? { scale: 2.4, opacity: 0 } : { y: -24, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} transition={{ delay: start + 0.1, ...(won ? { type: 'spring', stiffness: 300, damping: 16 } : { duration: 0.6 }) }}><h2 className="title !text-5xl">{won ? say('YOU WIN') : say('YOU LOSE')}</h2></motion.div>
      {bet > 0 && <p className={`mt-1 text-center text-lg ${won ? 'text-neon' : 'text-crimson'}`}>{won ? '+' : '−'}<Coin /><Count value={won && result ? result.coins - bet : bet} from={0} delay={start + 0.5} /></p>}
      {result?.elo !== undefined && result.rating !== undefined && <RankChange change={result.elo} rating={result.rating} delay={start + 0.3} />}
      {reason && <p className="mt-1 text-center text-muted">{reason}</p>}
      {rescued && <p className="mt-1 text-center text-muted">{say('You ran low, so the House staked you back to {0}.', coins.toLocaleString(locale()))}</p>}
      </div>
      <div>
      <table className="mt-4 w-full text-start tabular-nums">
        <thead className="text-sm text-muted"><tr><th /><th className="text-end font-normal">{say('Points')}</th><th className="text-end font-normal">{say('Midpoints')}</th></tr></thead>
        <tbody className="text-lg">
          {[{ who: say('You'), p: me }, { who: nameOf(opponent.name), p: them }].map(({ who, p }) => (
            <tr key={p} className="border-t border-line">
              <td className="py-1.5">{who}</td>
              <td className="text-end">{view.scores[p]}</td>
              <td className="text-end">{view.midpoints[p]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {result && (
        <div className="mt-3">
          {result.levelUp && <p className="mb-2 text-center text-glow">{say('Level')}{' '}{result.level}! +<Coin />{result.bonus.toLocaleString(locale())}{news.length > 0 && <span className="block text-sm">{say('New in Settings: {0}', news.join(', '))}</span>}</p>}
          <LevelBar from={xpBefore} delay={start + 0.7} /><p className="mt-1 text-sm text-muted">+{result.xp} XP</p>
        </div>
      )}
      <div className="mt-5 flex gap-2">
        <button className={`${mode === 'tournament' ? 'btn-main' : 'btn-line'} flex-1`} onClick={onLeave}>{mode === 'tournament' ? say('See the bracket') : say('Leave table')}</button>
        {(mode === 'practice' || mode === 'house') && <button className="btn-main flex-1" disabled={dealing || (mode === 'house' && coins < bet)} onClick={again}>{say('Play again')}</button>}
        {mode === 'private' && <button className="btn-main flex-1" disabled={rematch.asked || coins < bet} onClick={askRematch}>{rematch.asked ? say('Waiting') : rematch.offered ? say('Accept rematch') : say('Rematch')}</button>}
      </div>
      {mode === 'private' && rematch.offered && !rematch.asked && <p role="status" className="mt-2 text-center text-glow">{say('{0} wants a rematch', opponent.name)}</p>}
      {mode === 'private' && rematch.asked && <p role="status" className="mt-2 text-center text-muted">{say('Waiting for {0}', opponent.name)}</p>}
      {mode === 'private' && !rematch.asked && coins < bet && <p className="mt-2 text-center text-muted">{say('You need {0} coins for a rematch.', bet.toLocaleString(locale()))}</p>}
      {(note ?? error) && <p role="status" className="mt-2 text-center text-sm">{note ?? error}</p>}
      {!opponent.bot && (
        <div className="mt-1 flex justify-center text-sm">
          <button className="btn-quiet !text-sm" disabled={added} onClick={befriend}>{say('Add friend')}</button>
          <button className="btn-quiet !text-sm" onClick={() => tell(report(), say('Thanks. We\'ll look at this name.'))}>{say('Report name')}</button>
        </div>
      )}
      </div>
      </div>
    </Dialog>
  );
}

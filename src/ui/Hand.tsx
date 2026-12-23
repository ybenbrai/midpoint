import { motion, useMotionTemplate, useSpring, useTransform, type PanInfo } from 'framer-motion';
import { t } from '@/lib/i18n';
import { useCallback, useRef, useState } from 'react';
import type { Card } from '@engine';
import { useInFlight } from '@/game/stage';
import { CardFace, cardName } from './Card';
import { Fire } from './Fire';

export type Point = { x: number; y: number };

interface HandProps {
  cards: Card[];
  active: boolean;
  selected: number | null;
  /** Whether a card has somewhere to go right now. */
  playable: (card: Card) => boolean;
  /** Drawn by trading this turn, so it can't be traded again yet. */
  locked: (card: Card) => boolean;
  /** The dragged card is over a slot or the trade box, which now shows the result, so it steps back. */
  snapped: boolean;
  onTap: (card: Card) => void;
  onDragStart: (card: Card, at: Point) => void;
  onDragMove: (card: Card, at: Point) => void;
  onDrop: (card: Card, at: Point) => void;
}

export function Hand({ cards, ...rest }: HandProps) {
  return (
    <div className="flex items-end justify-center" role="group" aria-label={t('Your hand')}>
      {cards.map((card, i) => {
        const tilt = i - (cards.length - 1) / 2;
        return (
          <div key={card.id} className="hand-card" style={{ transform: `translateY(${tilt * tilt * 3.5}%) rotate(${tilt * 2.6}deg)` }}>
            <HeldCard card={card} {...rest} />
          </div>
        );
      })}
    </div>
  );
}

const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));

function HeldCard({ card, active, selected, playable, locked, snapped, onTap, onDragStart, onDragMove, onDrop }: Omit<HandProps, 'cards'> & { card: Card }) {
  // A drag ends with a click event, which must not also count as a tap.
  const dragged = useRef(false);
  const [dragging, setDragging] = useState(false);
  // A finger hides what is under it, so a card dragged by touch floats above the finger, and that is also where it lands.
  const [lift, setLift] = useState(0);
  const above = useRef(0);
  const at = ({ point }: PanInfo): Point => ({ x: point.x, y: point.y - above.current });
  const inFlight = useInFlight(card.id);
  const chosen = selected === card.id;
  const live = active && playable(card);

  const spring = { stiffness: 300, damping: 22 };
  const rotateX = useSpring(0, spring);
  const rotateY = useSpring(0, spring);
  const rotateZ = useSpring(0, { stiffness: 220, damping: 14 });
  // The highlight slides across the card as the card turns.
  const sheen = useMotionTemplate`${useTransform(rotateY, [-30, 30], [120, -20])}%`;
  const level = () => { rotateX.set(0); rotateY.set(0); rotateZ.set(0); };
  // Flames stream away from the direction the card is moving in.
  const wind = useCallback((): [number, number] => (dragged.current ? [-rotateY.get() / 24, -rotateX.get() / 26] : [0, 0]), [rotateX, rotateY]);
  const lean = (e: React.PointerEvent<HTMLElement>) => {
    if (dragged.current || e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    rotateY.set(((e.clientX - r.left) / r.width - 0.5) * 26);
    rotateX.set(((e.clientY - r.top) / r.height - 0.5) * -20);
  };
  const swing = (info: PanInfo) => {
    // Heavy cards lag behind the finger, so they lean away from the direction of travel.
    rotateY.set(clamp(info.velocity.x / 28, 32));
    rotateX.set(clamp(-info.velocity.y / 34, 28));
    rotateZ.set(clamp(info.velocity.x / 90, 12));
  };

  return (
    <motion.button
      data-card-id={card.id}
      aria-label={cardName(card)}
      aria-pressed={chosen}
      className={`relative block h-full w-full touch-none ${inFlight ? 'invisible' : ''}`}
      drag={active}
      dragSnapToOrigin
      dragMomentum={false}
      dragElastic={1}
      dragTransition={{ bounceStiffness: 420, bounceDamping: 26 }}
      aria-description={locked(card) ? t('Just drawn by trading. You can trade it again next turn.') : undefined}
      animate={{ y: chosen && !dragging ? -12 : 0, opacity: dragging && snapped ? 0.2 : 1 }}
      whileHover={live ? { scale: 1.07 } : undefined}
      whileDrag={{ scale: snapped ? 0.7 : 1.12, zIndex: 50 }}
      transition={{ type: 'spring', stiffness: 420, damping: 28 }}
      onPointerMove={lean}
      onPointerLeave={level}
      onPointerDown={(e) => { above.current = e.pointerType === 'mouse' ? 0 : e.currentTarget.offsetHeight * 0.6; }}
      onDragStart={(_, info) => { dragged.current = true; setDragging(true); setLift(above.current); onDragStart(card, at(info)); }}
      onDrag={(_, info) => { swing(info); onDragMove(card, at(info)); }}
      onDragEnd={(_, info) => {
        level();
        setDragging(false);
        setLift(0);
        onDrop(card, at(info));
        // Clear after that click, so keyboard and screen reader taps still work.
        setTimeout(() => { dragged.current = false; }, 50);
      }}
      onClick={() => { if (!dragged.current && active) onTap(card); }}
    >
      <span className="held" style={{ translate: `0 ${-lift}px` }}>
      {dragging && <span className="lifted-shadow" aria-hidden />}
      <Fire on={live && !inFlight} power={dragging || chosen ? 1.35 : 1} wind={wind} />
      <motion.div
        className={`relative h-full w-full ${chosen ? 'held-chosen' : ''}`}
        style={{ rotateX, rotateY, rotateZ, transformPerspective: 500, '--sheen': sheen } as React.ComponentProps<typeof motion.div>['style']}
      >
        <CardFace card={card} />
        {locked(card) && (
          <span className="lock" aria-hidden>
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" /><path d="M5 7V5a3 3 0 0 1 6 0v2" /></svg>
          </span>
        )}
      </motion.div>
      </span>
    </motion.button>
  );
}

/** The opponent's open hand, lying on the far side of the table. */
export function OpenHand({ cards, name }: { cards: Card[]; name: string }) {
  return (
    <div className="open-hand" role="group" aria-label={t('{0}\'s hand', name)}>
      {cards.map((card) => <OpenCard key={card.id} card={card} />)}
    </div>
  );
}

function OpenCard({ card }: { card: Card }) {
  const inFlight = useInFlight(card.id);
  return (
    <div role="img" aria-label={cardName(card)} data-card-id={card.id} className={`open-card ${inFlight ? 'invisible' : ''}`}>
      <CardFace card={card} />
    </div>
  );
}

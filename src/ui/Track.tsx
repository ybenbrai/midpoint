import { AnimatePresence, motion } from 'framer-motion';
import { t } from '@/lib/i18n';
import { SLOTS, neighbours, scorePlacement, type Card, type PlayerView } from '@engine';
import { GOLD, RED } from '@/game/flames';
import { markerFire, numberArt, useNumbers } from '@/game/numbers';
import { useInFlight, useStage, type Landing } from '@/game/stage';
import { CardFace, cardName, rankLabel } from './Card';
import { Fire } from './Fire';

const center = (slot: number) => ((slot + 0.5) / SLOTS) * 100;

/** A slot marker. It lights up when a card there would score a midpoint. */
export function Star({ rank, lit }: { rank: number; lit: boolean }) {
  const set = useNumbers();
  if (set !== 'original') {
    const src = numberArt(set, rank);
    return (
      <>
        <img src={src} alt="" draggable={false} className="star star-art" />
        <img src={src} alt="" draggable={false} className={`star star-art star-lit ${lit ? 'opacity-100' : 'opacity-0'}`} />
      </>
    );
  }
  return (
    <>
      <img src="/art/star.webp" alt="" draggable={false} className="star" />
      <img src="/art/star-lit.webp" alt="" draggable={false} className={`star star-lit ${lit ? 'opacity-100' : 'opacity-0'}`} />
      <span className="star-mark">{rankLabel(rank)}</span>
    </>
  );
}

export function Track({ view, targets, choosing, ghost, aimed, onSlot, onAim }: {
  view: PlayerView;
  /** A card is picked up or selected, so only its valid slots should stand out. */
  choosing: boolean;
  /** The dragged card, shown in the aimed slot before it is released. */
  ghost: Card | null;
  targets: number[];
  aimed: number | null;
  onSlot: (slot: number) => void;
  onAim: (slot: number | null) => void;
}) {
  const { board } = view;
  const set = useNumbers();
  const landing = useStage((s) => s.landing);
  // A Sudden Death deal clears the board, so the last slot no longer means anything.
  const settled = landing !== null && board[landing.move.slot!] !== null;
  // A Joker burns only when the player whose turn it is holds the card that takes it.
  const holds = view.over ? [] : view.turn === view.you ? view.hand : view.opponentHand;
  const takeable = (slot: number) => view.stealable.includes(slot) && holds.some((c) => c.rank === slot + 1);
  return (
    <div className={`track ${choosing ? 'track-choosing' : ''}`} data-track>
      {board.map((placed, i) => {
        const valid = targets.includes(i);
        const steal = valid && placed !== null;
        const label = placed ? t('Slot {0}: {1}', rankLabel(i + 1), cardName(placed.card)) : t('Slot {0}: empty', rankLabel(i + 1));
        return (
          <button
            key={i}
            data-slot={i}
            aria-label={steal ? placed.by === view.you ? t('{0}. Take it back.', label) : t('{0}. Steal it.', label) : valid ? t('{0}. Play here for {1}.', label, scorePlacement(board, i)) : label}
            disabled={!valid}
            onClick={() => onSlot(i)}
            onPointerEnter={() => valid && onAim(i)}
            onPointerLeave={() => onAim(null)}
            onFocus={() => valid && onAim(i)}
            onBlur={() => onAim(null)}
            className={`slot ${steal ? 'slot-steal' : valid ? 'slot-valid' : ''} ${aimed === i && valid ? 'slot-aimed' : ''} ${takeable(i) ? 'slot-open' : ''}`}
          >
            {valid && <span className="beacon" aria-hidden />}
            <Fire kind={markerFire(set)} on={!placed && (choosing ? valid : scorePlacement(board, i) === 7)} power={aimed === i && valid ? 1.5 : 1} />
            <Star rank={i + 1} lit={!placed && (choosing ? valid : scorePlacement(board, i) === 7)} />
            {placed && takeable(i) && <div className="slot-card"><Fire color={RED} power={steal ? 1.4 : 1} /></div>}
            {placed && <SlotCard key={placed.card.id} card={placed.card} slam={landing?.move.card?.id === placed.card.id} />}
            <AnimatePresence>
              {ghost && valid && aimed === i && (
                <motion.div
                  key="ghost" className="ghost" aria-hidden
                  initial={{ opacity: 0, scale: 1.5, y: 24 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 1.2 }}
                  transition={{ type: 'spring', stiffness: 520, damping: 26 }}
                >
                  <div className="slot-card"><CardFace card={ghost} /></div>
                  <span className="ghost-points">{steal ? (placed.by === view.you ? t('TAKE BACK') : t('STEAL')) : `+${scorePlacement(board, i)}`}</span>
                </motion.div>
              )}
            </AnimatePresence>
          </button>
        );
      })}
      {landing && settled && <Impact key={landing.seq} landing={landing} board={board} />}
    </div>
  );
}

function SlotCard({ card, slam }: { card: NonNullable<PlayerView['board'][number]>['card']; slam: boolean }) {
  const inFlight = useInFlight(card.id);
  return (
    <div data-card-id={card.id} className={`slot-card ${inFlight ? 'invisible' : slam ? 'slam' : ''}`}>
      <CardFace card={card} />
    </div>
  );
}

/** Marks left on the table by a landing: a ripple, and for midpoints the beam. */
function Impact({ landing, board }: { landing: Landing; board: PlayerView['board'] }) {
  const slot = landing.move.slot!;
  const { left, right } = neighbours((i) => board[i] !== null, slot);
  const steal = landing.move.type === 'steal';
  const beam = landing.move.points === 7 && left !== null && right !== null;
  return (
    <div className="pointer-events-none absolute inset-0 z-20" aria-hidden>
      {[0, 0.1].map((delay) => (
        <motion.div
          key={delay}
          className={`absolute top-1/2 aspect-square w-[9%] rounded-full border-2 ${steal ? 'border-crimson' : beam ? 'border-glow' : 'border-neon'}`}
          style={{ left: `${center(slot)}%`, x: '-50%', y: '-50%' }}
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: beam || steal ? 4 : 2.2, opacity: [0, 0.8, 0] }}
          transition={{ duration: 0.7, delay, ease: 'easeOut' }}
        />
      ))}
      {beam && (
        <>
          <motion.div
            className="beam"
            style={{ left: `${center(left)}%`, right: `${100 - center(right)}%`, y: '-50%' }}
            initial={{ scaleX: 0, opacity: 0 }}
            animate={{ scaleX: [0, 1, 1, 1], opacity: [0, 1, 1, 0] }}
            transition={{ duration: 1.5, times: [0, 0.18, 0.7, 1], ease: 'easeOut' }}
          />
          {[left, slot, right].map((i) => (
            <motion.div
              key={i}
              className="beam-ring"
              style={{ left: `${center(i)}%`, x: '-50%', y: '-50%' }}
              initial={{ opacity: 0, scale: 1.3 }}
              animate={{ opacity: [0, 1, 1, 0], scale: [1.3, 1.02, 1.02, 1.08] }}
              transition={{ duration: 1.5, times: [0, 0.2, 0.75, 1], delay: i === slot ? 0 : 0.12 }}
            ><Fire color={GOLD} power={1.5} /></motion.div>
          ))}
        </>
      )}
    </div>
  );
}

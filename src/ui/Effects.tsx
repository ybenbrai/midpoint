import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { t } from '@/lib/i18n';
import { useEffect } from 'react';
import { useDeck } from '@/game/decks';
import { land, useStage, type Flight, type Landing } from '@/game/stage';
import { useProfile } from '@/store/profile';
import { CardBack, CardFace } from './Card';
import { Sparks } from './Sparks';

/** Everything that happens above the table, in screen space. */
export function Effects() {
  const flights = useStage((s) => s.flights);
  const landing = useStage((s) => s.landing);
  return (
    <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden>
      {landing && <Flash key={`flash${landing.seq}`} landing={landing} />}
      {flights.map((f) => <FlyingCard key={f.key} flight={f} />)}
      <Sparks />
      {landing && <Callout key={landing.seq} landing={landing} />}
    </div>
  );
}

const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

function FlyingCard({ flight }: { flight: Flight }) {
  const { from, to, arc, spin, flip } = flight;
  const back = useProfile((s) => s.cardBack);
  const deck = useDeck();
  const p = useMotionValue(0);
  const height = (v: number) => 4 * v * (1 - v);

  const x = useTransform(p, (v) => lerp(from.x, to.x, v));
  const y = useTransform(p, (v) => lerp(from.y, to.y, v) - arc * height(v));
  const w = useTransform(p, (v) => lerp(from.w, to.w, v));
  const h = useTransform(p, (v) => lerp(from.h, to.h, v));
  const scale = useTransform(p, (v) => 1 + 0.28 * height(v));
  const rotateZ = useTransform(p, (v) => (Math.abs(spin) >= 360 ? spin * v : spin * height(v)));
  const rotateX = useTransform(p, (v) => 26 * height(v));
  const rotateY = useTransform(p, (v) => (flip ? 180 * (1 - Math.min(1, v * 1.25)) : 0));
  // The shadow drops away and softens as the card rises.
  const shadowY = useTransform(p, (v) => 8 + 60 * height(v));
  const shadowOpacity = useTransform(p, (v) => 0.55 - 0.3 * height(v));

  useEffect(() => {
    const run = animate(p, 1, {
      duration: flight.duration, delay: flight.delay,
      // Cards headed for a slot speed up into the table. The rest glide to a stop.
      ease: flight.lands === 'slot' ? [0.4, 0, 0.8, 0.7] : [0.3, 0, 0.3, 1],
      onComplete: () => land(flight),
    });
    return () => run.stop();
  }, [flight, p]);

  return (
    <motion.div
      className="absolute top-0 left-0"
      // A played card must land on top of the Joker it is stealing.
      style={{ x, y, width: w, height: h, zIndex: flight.lands === 'slot' ? 1 : 0 }}
    >
      <motion.div className="absolute inset-0 rounded-[6%] bg-black blur-md" style={{ y: shadowY, opacity: shadowOpacity }} />
      <motion.div className="absolute inset-0" style={{ scale, rotateX, rotateY, rotateZ, transformPerspective: 900, transformStyle: 'preserve-3d' }}>
        <div className="absolute inset-0 backface-hidden"><CardFace card={flight.card} /></div>
        {flip && <div className="absolute inset-0 rotate-y-180 backface-hidden"><CardBack design={back} deck={deck} /></div>}
      </motion.div>
    </motion.div>
  );
}

function Flash({ landing: { move, box } }: { landing: Landing }) {
  const steal = move.type === 'steal';
  if (!steal && move.points !== 7) return null;
  const at = `${box.x + box.w / 2}px ${box.y + box.h / 2}px`;
  return (
    <motion.div
      className="absolute inset-0"
      style={{ background: `radial-gradient(circle at ${at}, ${steal ? 'rgb(240 60 85 / .6), rgb(255 80 90 / .16) 28%' : 'rgb(255 226 150 / .5), rgb(240 180 70 / .16) 28%'}, transparent 62%)` }}
      initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 0] }} transition={{ duration: 0.75, times: [0, 0.12, 1] }}
    />
  );
}

function Callout({ landing: { move, mine, box } }: { landing: Landing }) {
  const x = ((box.x + box.w / 2) / innerWidth) * 100;
  const steal = move.type === 'steal';
  if (steal || move.points === 7) {
    return (
      // Shifting by the same percentage as `left` keeps the text on screen at both ends.
      <div className="absolute" style={{ left: `${x}%`, top: box.y, transform: `translate(-${x}%, -50%)` }}>
        <motion.div
          className={`callout ${steal ? 'callout-steal' : ''}`}
          initial={{ opacity: 0, scale: 1.9 }}
          animate={{ opacity: [0, 1, 1, 0], scale: [1.9, 0.94, 1, 1.03], y: [0, 0, 0, -16] }}
          transition={{ duration: 1.7, times: [0, 0.13, 0.78, 1] }}
        >
          <span>{steal ? t('JOKER STEAL!') : t('+7 MIDPOINT!')}</span>
        </motion.div>
      </div>
    );
  }
  return (
    <motion.div
      className={`absolute text-5xl leading-none font-semibold ${mine ? 'text-neon' : 'text-crimson'}`}
      style={{ left: `${x}%`, top: box.y, x: `-${x}%`, textShadow: '0 3px 14px #000, 0 0 3px #000' }}
      initial={{ opacity: 0, y: 0, scale: 0.5 }}
      animate={{ opacity: [0, 1, 1, 0], y: [0, -44, -50, -72], scale: [0.5, 1.15, 1, 1] }}
      transition={{ duration: 1.3, times: [0, 0.18, 0.7, 1] }}
    >
      +{move.points}
    </motion.div>
  );
}

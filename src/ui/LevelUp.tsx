import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, type CSSProperties } from 'react';
import { create } from 'zustand';
import { DeckProvider } from '@/game/decks';
import { PALETTES } from '@/game/flames';
import { NumbersProvider, numbersFor } from '@/game/numbers';
import { TABLES } from '@/game/tables';
import { unlocksAt, unlockName, type Unlock } from '@/game/unlocks';
import { t } from '@/lib/i18n';
import { sfx } from '@/lib/audio';
import { buzz } from '@/lib/haptics';
import { CardFace } from './Card';
import { Count } from './Count';
import { Coin } from './Hud';
import { Star } from './Track';
import { shower } from './celebrate';

const useLevelUp = create<{ now: { level: number; bonus: number } | null }>(() => ({ now: null }));
export const showLevelUp = (level: number, bonus: number) => useLevelUp.setState({ now: { level, bonus } });
const close = () => useLevelUp.setState({ now: null });

/** Fills the screen when a level is reached, with everything it opens. */
export function LevelUp() {
  const now = useLevelUp((s) => s.now);
  useEffect(() => {
    if (!now) return;
    sfx.level(); buzz.big(); shower();
    const keys = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', keys);
    return () => removeEventListener('keydown', keys);
  }, [now]);
  return (
    <AnimatePresence>
      {now && (
        <motion.div
          key={now.level} className="level-up" role="dialog" aria-modal aria-label={`${t('LEVEL UP!')} ${t('Level {0}', now.level)}`}
          onClick={close} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
        >
          <div className="level-medal" style={{ '--rank': '#ecd58c' } as CSSProperties}>
            <motion.div className="level-rays" aria-hidden initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ duration: 0.6 }}><div className="rank-rays" /></motion.div>
            <motion.b className="level-number" initial={{ scale: 3.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.12, type: 'spring', stiffness: 320, damping: 17 }}>{now.level}</motion.b>
            <motion.p className="relative text-2xl font-semibold text-glow" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.4 }}>{t('LEVEL UP!')}</motion.p>
          </div>
          <div className="level-gifts">
            <motion.p className="text-3xl font-semibold tabular-nums" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.6 }}>+<Coin /><Count value={now.bonus} from={0} delay={0.65} /></motion.p>
            {unlocksAt(now.level).length > 0 && (
              <ul className="level-new" aria-label={t('New in Settings: {0}', unlocksAt(now.level).map(unlockName).join(', '))}>
                {unlocksAt(now.level).map((u, i) => (
                  <motion.li key={u.kind} initial={{ rotateY: 180, scale: 0.4, opacity: 0 }} animate={{ rotateY: 0, scale: 1, opacity: 1 }} transition={{ delay: 0.95 + i * 0.22, duration: 0.55 }}>
                    <span aria-hidden><Picture {...u} /></span>{unlockName(u)}
                  </motion.li>
                ))}
              </ul>
            )}
            <button className="btn-main" autoFocus>{t('Continue')}</button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Picture({ kind, id }: Unlock) {
  if (kind === 'deck') return <DeckProvider value={id}><i className="level-card"><CardFace card={{ id: -1, rank: 13, suit: 0 }} /></i></DeckProvider>;
  if (kind === 'table') return <img src={TABLES.find((x) => x.id === id)?.small} alt="" className="level-table" />;
  if (kind === 'numbers') return <NumbersProvider value={numbersFor(id, 'lotus')}><i className="slot"><Star rank={7} lit={false} /></i></NumbersProvider>;
  return <i className="level-flames">{PALETTES.find((p) => p.id === id)?.swatches.slice(0, 16).map((s) => <i key={s.name} style={{ background: s.color }} />)}</i>;
}

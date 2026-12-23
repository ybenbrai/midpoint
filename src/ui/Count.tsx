import { useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { locale, t } from '@/lib/i18n';
import { useProfile } from '@/store/profile';
import { Coin, brief } from './Hud';

interface Rise { /** Where to start the first time. Without it the number is simply there. */ from?: number; /** Seconds. */ delay?: number; ms?: number }

/** Follows a number by running up or down to it. */
export function useRise(target: number, { from = target, delay = 0, ms = 900 }: Rise = {}) {
  const still = useReducedMotion() ?? false;
  const [shown, setShown] = useState(still ? target : from);
  const at = useRef(shown);
  useEffect(() => {
    const start = at.current;
    if (start === target) return;
    const show = (n: number) => { at.current = n; setShown(n); };
    if (still) return show(target);
    let frame = 0;
    const begin = performance.now() + delay * 1000;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - begin) / ms));
      show(p === 1 ? target : Math.round(start + (target - start) * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, still]); // eslint-disable-line react-hooks/exhaustive-deps
  return shown;
}

export const Count = ({ value, ...rise }: { value: number } & Rise) => <>{useRise(value, rise).toLocaleString(locale())}</>;

/** The balance last seen on screen, so coins won since then are counted up on the next one. */
let seen: number | null = null;

export function Balance({ className = '' }: { className?: string }) {
  const coins = useProfile((s) => s.coins);
  const shown = useRise(coins, { from: seen ?? coins, delay: 0.15 });
  useEffect(() => { seen = shown; }, [shown]);
  return (
    <div data-balance className={`balance ${shown < coins ? 'balance-up' : ''} ${className}`} role="img" aria-label={t('Balance {0}', coins.toLocaleString(locale()))}>
      <Coin />{coins < 1e7 ? shown.toLocaleString(locale()) : brief(shown)}
    </div>
  );
}

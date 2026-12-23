import { useReducedMotion } from 'framer-motion';
import { useEffect, useState, type CSSProperties } from 'react';
import { avatarSrc } from '@/game/decks';
import { nameOf, t } from '@/lib/i18n';
import { sfx } from '@/lib/audio';
import { Count } from './Count';
import { Coin, Spark } from './Hud';

interface Side { name: string; avatar: string; flame: string }

/** Both players come in from the sides while the cards are dealt. It never blocks the table. */
export function Intro({ you, them, pot }: { you: Side; them: Side; /** What the winner takes. */ pot: number }) {
  const still = useReducedMotion() ?? false;
  const [on, setOn] = useState(!still);
  useEffect(() => {
    if (still) return;
    const clash = setTimeout(sfx.slam, 330), end = setTimeout(() => setOn(false), 2000);
    return () => { clearTimeout(clash); clearTimeout(end); };
  }, [still]);
  if (!on) return null;
  const face = ({ name, avatar, flame }: Side, side: string) => (
    <div className={`intro-side intro-${side}`} style={{ '--flame': flame } as CSSProperties}>
      <img src={avatarSrc(avatar)} alt="" draggable={false} /><span>{nameOf(name)}</span>
    </div>
  );
  return (
    <div className="intro" aria-hidden>
      <div className="intro-band" />
      {face(you, 'you')}
      <div className="intro-middle">
        <b><Spark className="h-5 w-5" />{t('VS')}<Spark className="h-5 w-5" /></b>
        {pot > 0 && <p><Coin /><Count value={pot} from={0} delay={0.4} ms={700} /></p>}
      </div>
      {face(them, 'them')}
    </div>
  );
}

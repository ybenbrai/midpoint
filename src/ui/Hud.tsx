import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import { locale, nameOf, t } from '@/lib/i18n';
import { avatarSrc } from '@/game/decks';
import { rankAt } from '@engine';
import { Fire } from './Fire';
import { Mask, rankName } from './Progress';

/** Four-point spark used as an ornament at the ends and corners of frames. */
export const Spark = ({ className }: { className?: string }) => (
  <svg viewBox="-10 -10 20 20" className={className} aria-hidden>
    <path d="M0-10Q1-1 10 0 1 1 0 10-1 1-10 0-1-1 0-10Z" fill="#f3e6bd" />
  </svg>
);

/** The long six-sided neon button. */
export function NeonButton({ children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} className={`neon ${className}`}>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="neon-frame" aria-hidden>
        <path d="M7 2H93L99 20 93 38H7L1 20Z" className="neon-outer" />
        <path d="M8 6H92L96.5 20 92 34H8L3.5 20Z" className="neon-inner" />
        <path d="M7 2H93L99 20 93 38H7L1 20Z" className="neon-run" />
      </svg>
      <Spark className="neon-tip left-0 -translate-x-1/2" /><Spark className="neon-tip right-0 translate-x-1/2" />
      <span className="relative">{children}</span>
    </button>
  );
}

/** Thin frame with a spark at each corner. */
export function Frame({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`frame ${className}`}>
      {['-top-2 -left-2', '-top-2 -right-2', '-bottom-2 -left-2', '-bottom-2 -right-2'].map((at) => <Spark key={at} className={`absolute h-4 w-4 ${at}`} />)}
      {children}
    </div>
  );
}

/** Play-money mark: a cut shard. */
export const Coin = () => <img src="/art/coin.webp" alt="" draggable={false} className="coin" />;

/** 2500000 becomes 2.5M. */
export const brief = (n: number) => (n >= 1e6 ? `${n / 1e6}M` : n >= 1e5 ? `${n / 1e3}K` : n.toLocaleString(locale()));

export const Logo = () => (
  <div className="logo"><Spark className="h-5 w-5" /><span>MIDPOINT</span><Spark className="h-5 w-5" /></div>
);

/** A player's corner of the table: score, portrait and whose turn it is. */
export function Portrait({ who, flame, avatar, name, points, playing, seconds, elo }: {
  who: 'you' | 'house'; flame: string; avatar: string; name: string; points: number; playing: boolean; seconds: number | null; /** Shows their rank. */ elo?: number;
}) {
  return (
    <div style={{ '--flame': flame } as CSSProperties} className={`portrait portrait-${who} ${playing ? 'portrait-on' : ''}`}>
      <div className="portrait-points"><b key={points} className="score tabular-nums">{points}</b> {points === 1 ? t('POINT') : t('POINTS')}</div>
      <div className="portrait-box">
        <Fire on={playing} color={flame} power={0.8} />
        <img src={avatarSrc(avatar)} alt="" draggable={false} />
        <svg viewBox="0 0 100 100" className="portrait-frame" aria-hidden>
          <rect x="2" y="2" width="96" height="96" rx="4" />
          <path d="M7 22V7H22M78 7H93V22M93 78V93H78M22 93H7V78" strokeWidth="1.6" />
          {playing && <path className="portrait-star" d="M-6 50Q14 44 14 14 44 14 50-10 56 14 86 14 86 44 106 50 86 56 86 86 56 86 50 110 44 86 14 86 14 56-6 50Z" />}
        </svg>
        {elo !== undefined && <span className="portrait-rank" role="img" aria-label={rankName(elo)}><Mask rank={rankAt(elo).rank} /></span>}
        {['left', 'right'].map((side) => <Fire key={side} on={playing} kind="torch" color={flame} className={`flame-${side}`} />)}
      </div>
      <div className="portrait-state">{playing ? t('PLAYING') : t('WAITING')}{playing && seconds !== null && <span className="tabular-nums"> {seconds}</span>}</div>
      <div className="portrait-name">{nameOf(name)}</div>
    </div>
  );
}

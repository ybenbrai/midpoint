import { RANKS, STEP, levelAt, rankAt, xpAt, type RankInfo } from '@engine';
import type { CSSProperties } from 'react';
import { t } from '@/lib/i18n';
import { useProfile } from '@/store/profile';
import { useRise } from './Count';
import { RankBar } from './RankBar';

/** How far this player is from the next level. */
export function LevelBar({ className = '', from: start, delay }: { className?: string; /** XP to fill up from. */ from?: number; delay?: number }) {
  const target = useProfile((s) => s.xp), xp = useRise(target, { from: start, delay, ms: 1200 });
  const level = levelAt(xp), from = xpAt(level), to = xpAt(level + 1);
  return (
    <div className={className}>
      <div className="flex justify-between text-sm"><span>{t('Level {0}', level)}</span><span dir="ltr" className="text-muted tabular-nums">{xp - from} / {to - from} XP</span></div>
      <Bar value={(xp - from) / (to - from)} rising={xp < target} />
    </div>
  );
}

export const Bar = ({ value, rising = false }: { value: number; rising?: boolean }) => <div className={`bar ${rising ? 'bar-rising' : ''}`} aria-hidden><span style={{ width: `${Math.min(1, value) * 100}%` }} /></div>;

export const Mask = ({ rank, className = '' }: { rank: RankInfo; className?: string }) => <img src={`/ranks/${rank.id}.webp`} alt="" draggable={false} className={`mask ${className}`} />;
export const rankName = (elo: number) => { const { rank, division } = rankAt(elo); return `${t(rank.name)} ${division}`; };

/** A small mask with the name of the rank. */
export const Tier = ({ elo }: { elo: number }) => { const { rank } = rankAt(elo); return <span className="tier" style={{ color: rank.color }}><Mask rank={rank} />{rankName(elo)}</span>; };

/** The rank, its bar, and how far the next step is. */
export function RankCard({ elo: target, from, delay }: { elo: number; /** Rating to move from. */ from?: number; delay?: number }) {
  const elo = useRise(target, { from, delay, ms: 1000 });
  const { rank, index, division, points, top } = rankAt(elo);
  return (
    <div className="rank-card" style={{ '--rank': rank.color } as CSSProperties}>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <p className="text-2xl font-semibold" style={{ color: rank.color }}>{rankName(elo)}</p>
        <Steps division={division} />
      </div>
      <RankBar elo={elo} />
      <p className="text-sm text-muted">{top ? t('The highest rank there is') : t('{0} more points for {1}', STEP - points, division > 1 ? `${t(rank.name)} ${division - 1}` : `${t(RANKS[index + 1]!.name)} 3`)}</p>
    </div>
  );
}
/** Three marks: one lit at step 3, all of them at step 1. */
const Steps = ({ division }: { division: number }) => <div className="steps" aria-hidden>{[3, 2, 1].map((d) => <i key={d} className={d >= division ? 'on' : ''} />)}</div>;

const ICONS = {
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7C9 7 7 6 7 4.500S10 2.500 12 7c2-4.500 5-4 5-2.500S15 7 12 7',
  friends: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7M2.500 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2.300.8 3.500 2.700 3.500 5.500',
  cup: 'M7 4h10v5a5 5 0 0 1-10 0zM7 5H3.500c0 4 1.500 6 4 6M17 5h3.500c0 4-1.500 6-4 6M12 14v4M8 20.500h8M9.500 18h5',
  ranks: 'M3 20.500V13h6v7.500M9 20.500V7h6v13.500M15 20.500V10.500h6v10M12 2v2.500',
  book: 'M12 6c-2-1.500-5-2-8.500-2v14.500c3.500 0 6.500.500 8.500 2 2-1.500 5-2 8.500-2V4C17 4 14 4.500 12 6zM12 6v14.500',
  gear: 'M12 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100',
  menu: 'M4 7h16M4 12h16M4 17h16',
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M8 14c1 1.700 2.400 2.500 4 2.500s3-.8 4-2.500M9 9v1M15 9v1',
};
export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="icon" aria-hidden><path d={ICONS[name]} /></svg>
);

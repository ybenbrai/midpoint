import { STEP, rankAt, type RankInfo } from '@engine';
import { useReducedMotion } from 'framer-motion';
import { useEffect, useRef, type CSSProperties } from 'react';
import { ignite } from '@/game/fire';
import { DEFAULT_FLAME } from '@/game/flames';

/** Where the channel sits on each frame: left, top, width and height in %. Printed by art/bars.py. */
const CHANNELS: Record<RankInfo['id'], [number, number, number, number]> = {
  wood: [19.42, 46.33, 72.58, 19.67],
  bronze: [17.5, 45.33, 74.33, 21.67],
  silver: [17.17, 47.33, 72.92, 18.0],
  gold: [17.67, 46.0, 72.83, 20.0],
  platinum: [18.17, 46.0, 71.33, 20.33],
  diamond: [17.33, 46.33, 73.42, 19.67],
  master: [17.75, 46.0, 74.75, 20.0],
  grandmaster: [18.67, 46.33, 72.17, 19.0],
  legend: [16.67, 45.67, 74.83, 20.67],
  nightmare: [17.58, 44.67, 73.83, 23.0],
};

/** The rank's own frame, filled up to the next step with its own moving material. */
export function RankBar({ elo }: { elo: number }) {
  const { rank, index, points, top } = rankAt(elo);
  const ref = useRef<HTMLCanvasElement>(null);
  const flame = useRef<ReturnType<typeof ignite> | null>(null);
  const reduced = useReducedMotion() ?? false;
  const value = top ? 1 : points / STEP;
  useEffect(() => {
    flame.current = ignite({ canvas: ref.current!, kind: 'liquid', color: DEFAULT_FLAME, material: index, target: 0 }, reduced);
    return () => flame.current!.out();
  }, [index, reduced]);
  useEffect(() => { flame.current!.set({ target: value }); }, [value, index, reduced]);
  const [left, y, width, height] = CHANNELS[rank.id];
  const mask = `url(/ranks/${rank.id}-fill.webp)`;
  return (
    <div className="rank-bar" aria-hidden>
      <img src={`/ranks/${rank.id}-bar.webp`} alt="" width={1200} height={300} draggable={false} />
      <div style={{ left: `${left}%`, top: `${y}%`, width: `${width}%`, height: `${height}%`, maskImage: mask, WebkitMaskImage: mask } as CSSProperties}>
        <canvas ref={ref} key={index} />
        <span style={{ width: `${value * 100}%` }} />
      </div>
    </div>
  );
}

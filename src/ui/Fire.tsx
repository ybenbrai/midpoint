import { useReducedMotion } from 'framer-motion';
import { useEffect, useRef } from 'react';
import { DEFAULT_FLAME } from '@/game/flames';
import { useProfile } from '@/store/profile';
import type { TableDesign } from '@/game/tables';
import { ignite, type FireKind, type Flame } from '@/game/fire';

/** Fire around its parent, in the player's own colour unless told otherwise. It stays mounted and is switched with `on`, so it can catch and die down. */
export function Fire({ on = true, kind = 'box', color: given, power = 1, wind, className = '' }: {
  on?: boolean; kind?: Exclude<FireKind, 'lines'>; color?: string; power?: number; wind?: Flame['wind']; className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const flame = useRef<ReturnType<typeof ignite> | null>(null);
  const reduced = useReducedMotion() ?? false;
  const own = useProfile((s) => s.flame);
  const color = given ?? own;
  const target = on ? power : 0;
  useEffect(() => {
    flame.current = ignite({ canvas: ref.current!, kind, color: DEFAULT_FLAME, target: 0 }, reduced);
    return () => flame.current!.out();
  }, [kind, reduced]);
  useEffect(() => { flame.current!.set({ target, wind, color }); }, [target, wind, color, kind, reduced]);
  return <span className={`fire fire-${kind} ${className}`} aria-hidden><canvas ref={ref} /></span>;
}

/** Light running along the glowing lines of the table. */
export function TableLight({ table }: { table: TableDesign }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion() ?? false;
  useEffect(() => ignite({ canvas: ref.current!, kind: 'lines', color: DEFAULT_FLAME, target: 1, light: table.light }, reduced).out, [table, reduced]);
  return <canvas ref={ref} width={800} height={Math.round(800 / table.shape)} className="plate plate-light" aria-hidden />;
}

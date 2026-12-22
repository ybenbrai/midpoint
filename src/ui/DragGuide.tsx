import { motion, useTransform, type MotionValue } from 'framer-motion';
import { useMemo } from 'react';

export interface DragPoint { x: MotionValue<number>; y: MotionValue<number> }

/** A curved ribbon of light from the card in hand to the star it would land in. */
export function DragGuide({ at, slot }: { at: DragPoint; slot: number }) {
  // Slots don't move during a drag, so one measurement per target is enough.
  const end = useMemo(() => {
    const r = document.querySelector(`[data-slot="${slot}"]`)!.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, [slot]);
  const path = useTransform([at.x, at.y], ([x, y]: number[]) => {
    const dx = end.x - x!;
    const dy = end.y - y!;
    // Leave the card upwards, then sweep across and into the star.
    // Bow towards the middle of the screen, so it never leaves it and even a straight-up drag reads as a sweep.
    const bow = Math.min(120, Math.hypot(dx, dy) * 0.32) * (x! + end.x < innerWidth ? 1 : -1);
    return `M${x} ${y}C${x! + dx * 0.1 + bow} ${y! + dy * 0.35} ${end.x - dx * 0.15 + bow} ${end.y - dy * 0.25} ${end.x} ${end.y}`;
  });
  // The ribbon fades as the card arrives, where the ghost takes over.
  const opacity = useTransform([at.x, at.y], ([x, y]: number[]) => Math.min(1, Math.max(0, (Math.hypot(end.x - x!, end.y - y!) - 30) / 60)));
  return (
    <motion.svg className="guide" style={{ opacity }} aria-hidden>
      <motion.path d={path} className="guide-glow" />
      <motion.path d={path} className="guide-core" />
      <motion.path d={path} className="guide-flow" />
    </motion.svg>
  );
}

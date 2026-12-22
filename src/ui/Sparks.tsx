import { useEffect, useRef } from 'react';

interface Spark { x: number; y: number; vx: number; vy: number; life: number; span: number; size: number; color: string }
interface Burst { count: number; colors: string[]; speed: number; /** Spreads sideways along the table. */ flat?: boolean }

const GRAVITY = 620;
let sparks: Spark[] = [];
let wake = () => {};

export function burst(x: number, y: number, { count, colors, speed, flat }: Burst) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const v = speed * (0.25 + Math.random() * 0.75);
    const span = flat ? 0.45 : 0.6 + Math.random() * 0.6;
    sparks.push({
      x, y, vx: Math.cos(angle) * v * (flat ? 1.4 : 1), vy: flat ? -Math.random() * 60 : Math.sin(angle) * v - speed * 0.3,
      life: span, span, size: 1 + Math.random() * 2, color: colors[i % colors.length]!,
    });
  }
  wake();
}

/** One canvas for all particles. It only runs while something is in the air. */
export function Sparks() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const g = canvas.getContext('2d')!;
    let frame = 0;
    let then = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.04, (now - then) / 1000);
      then = now;
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.lineCap = 'round';
      sparks = sparks.filter((s) => (s.life -= dt) > 0);
      for (const s of sparks) {
        s.vx *= 1 - 1.6 * dt;
        s.vy += GRAVITY * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        g.globalAlpha = Math.min(1, (s.life / s.span) * 1.6);
        g.strokeStyle = s.color;
        g.lineWidth = s.size;
        g.beginPath();
        g.moveTo(s.x, s.y);
        g.lineTo(s.x - s.vx * 0.022, s.y - s.vy * 0.022);
        g.stroke();
      }
      frame = sparks.length ? requestAnimationFrame(tick) : 0;
    };
    wake = () => {
      if (frame) return;
      const ratio = Math.min(devicePixelRatio, 1.5);
      canvas.width = innerWidth * ratio;
      canvas.height = innerHeight * ratio;
      g.scale(ratio, ratio);
      then = performance.now();
      frame = requestAnimationFrame(tick);
    };
    return () => {
      cancelAnimationFrame(frame);
      sparks = [];
      wake = () => {};
    };
  }, []);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" />;
}

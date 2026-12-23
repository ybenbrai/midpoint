import { useId, useLayoutEffect, useRef, useState } from 'react';

export interface Series { name: string; color: string; values: number[] }
export const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'];

const H = 190, TOP = 12, BOTTOM = 24, LEFT = 44;

/** Clean steps for the axis: 1, 2 or 5 times a power of ten. */
function steps(max: number, whole: boolean) {
  const raw = Math.max(max, whole ? 1 : 0.1) / 4, p = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 5, 10].map((n) => n * p).find((n) => n >= raw)!;
  if (whole) step = Math.max(1, step);
  const top = Math.ceil(Math.max(max, step) / step - 1e-9);
  return Array.from({ length: top + 1 }, (_, i) => +(i * step).toFixed(6));
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useLayoutEffect(() => {
    const look = new ResizeObserver(([e]) => setWidth(Math.max(240, e!.contentRect.width)));
    look.observe(ref.current!);
    return () => look.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Columns (stacked when there is more than one series) or lines over a shared axis, with a readout and the same numbers as a table. */
export function Chart({ title, note, labels, series, kind, format = (n) => n.toLocaleString('en'), whole = true, unit = 'Day' }: {
  title: string; note?: string; labels: string[]; series: Series[]; kind: 'columns' | 'lines'; format?: (n: number) => string; whole?: boolean; unit?: string;
}) {
  const [box, width] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const id = useId();
  const n = labels.length, sum = (i: number) => series.reduce((t, s) => t + s.values[i]!, 0);
  const ticks = steps(Math.max(0, ...labels.map((_, i) => (kind === 'columns' ? sum(i) : Math.max(...series.map((s) => s.values[i]!))))), whole);
  const max = ticks.at(-1)!;
  const slot = (width - LEFT - 20) / n, x = (i: number) => LEFT + slot * (i + 0.5), y = (v: number) => TOP + (H - TOP - BOTTOM) * (1 - v / max);
  const every = Math.ceil(n / Math.max(2, Math.floor((width - LEFT) / 70)));
  const thick = Math.max(2, Math.min(24, slot * 0.7));
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const i = Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - LEFT) / slot);
    setAt(i >= 0 && i < n ? i : null);
  };
  const keys = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); setAt((i) => Math.min(n - 1, Math.max(0, (i ?? (step > 0 ? -1 : n)) + step))); }
  };
  return (
    <section className="panel" aria-labelledby={id}>
      <header><div><h2 id={id}>{title}</h2>{note && <p>{note}</p>}</div><button className="plain" aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Chart' : 'Table'}</button></header>
      {series.length > 1 && !table && <ul className="legend">{series.map((s) => <li key={s.name}><i className={kind} style={{ background: s.color }} />{s.name}</li>)}</ul>}
      <div ref={box} className="plot">
        {table ? (
          <div className="scroll"><table><thead><tr><th>{unit}</th>{series.map((s) => <th key={s.name} className="r">{s.name}</th>)}</tr></thead>
            <tbody>{labels.map((l, i) => <tr key={i}><td>{l}</td>{series.map((s) => <td key={s.name} className="r">{format(s.values[i]!)}</td>)}</tr>).reverse()}</tbody></table></div>
        ) : (
          <>
            <svg width={width} height={H} role="img" aria-label={`${title}. Use the arrow keys to read each value, or switch to the table.`} tabIndex={0}
              onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onKeyDown={keys} onBlur={() => setAt(null)}>
              {ticks.map((t) => <g key={t}><line x1={LEFT} x2={width - 14} y1={y(t)} y2={y(t)} className="grid" /><text x={LEFT - 8} y={y(t) + 4} textAnchor="end">{format(t)}</text></g>)}
              {labels.map((l, i) => (n - 1 - i) % every === 0 && <text key={i} x={x(i)} y={H - 6} textAnchor="middle">{l}</text>)}
              {at !== null && kind === 'lines' && <line x1={x(at)} x2={x(at)} y1={TOP} y2={H - BOTTOM} className="cross" />}
              {kind === 'columns' ? labels.map((_, i) => {
                let base = 0;
                const parts = series.filter((s) => s.values[i]! > 0);
                return <g key={i} opacity={at === null || at === i ? 1 : 0.55}>{parts.map((s, k) => {
                  const from = y(base), to = y(base += s.values[i]!), last = k === parts.length - 1;
                  const h = Math.max(1, from - to - (last ? 0 : 2)), r = last ? Math.min(4, h, thick / 2) : 0, l = x(i) - thick / 2;
                  return <path key={s.name} fill={s.color} d={`M${l} ${from}v${-(h - r)}q0 ${-r} ${r} ${-r}h${thick - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`} />;
                })}</g>;
              }) : series.map((s) => (
                <g key={s.name}>
                  <path d={s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i)} ${y(v)}`).join('')} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                  <circle cx={x(at ?? n - 1)} cy={y(s.values[at ?? n - 1]!)} r="4" fill={s.color} stroke="var(--card)" strokeWidth="2" />
                </g>
              ))}
            </svg>
            {at !== null && (
              <div className="tip" role="status" style={x(at) > width / 2 ? { right: width - x(at) + 12 } : { left: x(at) + 12 }}>
                <span>{labels[at]}</span>
                {series.map((s) => <p key={s.name}><i style={{ background: s.color }} /><b>{format(s.values[at]!)}</b> {s.name}</p>)}
                {series.length > 1 && kind === 'columns' && <p><i /><b>{format(sum(at))}</b> in total</p>}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

/** One bar per name, longest first, with its value beside it. */
export function Shares({ title, values, name = (k) => k }: { title: string; values: Record<string, number>; name?: (key: string) => string }) {
  const rows = Object.entries(values).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((t, [, v]) => t + v, 0);
  return (
    <section className="panel">
      <header><h2>{title}</h2></header>
      {!rows.length && <p>Nothing yet</p>}
      <ul className="shares">{rows.map(([k, v]) => (
        <li key={k} title={`${name(k)}: ${Math.round((v / total) * 100)}% of visits`}><span>{name(k)}</span><div><i style={{ width: `${(v / rows[0]![1]) * 100}%` }} /></div><b>{v.toLocaleString('en')}</b></li>
      ))}</ul>
    </section>
  );
}

import { useState } from 'react';
import type { EventInput } from '../../supabase/functions/_shared/admin.ts';
import { ask, num, useData, when } from './api';

type Row = EventInput & { id: string; collected: number };
/** The date field wants local time without a zone. */
const local = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const hour = () => Math.floor(Date.now() / 3_600_000) * 3_600_000;
const blank = (): EventInput => ({ title: '', message: '', starts_at: local(hour()), ends_at: local(hour() + 2 * 86_400_000), xp: 1, coins: 0, cup: 1, gift: 0 });
const IDEAS: [string, Partial<EventInput>][] = [
  ['Double XP weekend', { title: 'Double XP weekend', message: 'Every match gives twice the XP.', xp: 2 }],
  ['Gift for everyone', { title: 'A gift for you', message: 'Thank you for playing Midpoint.', gift: 5_000 }],
  ['Golden tables', { title: 'Golden tables', message: 'Win 50% more against the House and in ranked.', coins: 50 }],
  ['Big tournament', { title: 'The big tournament', message: 'Tournament prizes are three times as big.', cup: 3 }],
  ['Announcement', { title: '', message: '' }],
];
export const perks = (e: Pick<EventInput, 'xp' | 'coins' | 'cup' | 'gift'>) =>
  [e.xp > 1 && `XP ×${e.xp}`, e.coins > 0 && `+${e.coins}% coins`, e.cup > 1 && `Tournament prizes ×${e.cup}`, e.gift > 0 && `Gift of ${num(e.gift)}`].filter(Boolean).join(', ') || 'Announcement only';

export function Events() {
  const { data, error, reload } = useData<Row[]>({ op: 'events' });
  const [e, setE] = useState<EventInput | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (job: () => Promise<unknown>) => { setProblem(null); try { await job(); setE(null); setRemoving(null); await reload(); } catch (x) { setProblem((x as Error).message); } };
  const save = (event: EventInput) => run(() => ask({ op: 'save_event', event: { ...event, starts_at: new Date(event.starts_at).toISOString(), ends_at: new Date(event.ends_at).toISOString() } }));
  const field = (key: keyof EventInput, label: string, props: React.InputHTMLAttributes<HTMLInputElement>, className = '') => (
    <label className={className}>{label}<input className="field" {...props} value={e![key]} onChange={(x) => setE({ ...e!, [key]: x.target.value })} /></label>
  );
  return (
    <>
      <div className="bar-row"><h1>Events</h1>{!e && <button className="btn-main" onClick={() => setE(blank())}>New event</button>}</div>
      {(error ?? problem) && <p role="alert" className="mb-3 text-crimson">{error ?? problem}</p>}
      {e && (
        <form className="panel mb-4" onSubmit={(x) => { x.preventDefault(); void save(e); }}>
          <header><h2>{e.id ? 'Edit event' : 'New event'}</h2></header>
          {!e.id && <div className="mb-4 flex flex-wrap items-center gap-2"><span className="text-muted">Start from</span>{IDEAS.map(([name, idea]) => <button type="button" key={name} className="btn-line !min-h-10" onClick={() => setE({ ...blank(), starts_at: e.starts_at, ends_at: e.ends_at, ...idea })}>{name}</button>)}</div>}
          <div className="form">
            {field('title', 'Title', { required: true, maxLength: 60 }, 'all')}
            {field('message', 'Message players see', { maxLength: 200 }, 'all')}
            {field('starts_at', 'Starts (your time)', { type: 'datetime-local', required: true })}
            {field('ends_at', 'Ends (your time)', { type: 'datetime-local', required: true })}
            {field('xp', 'XP multiplied by (1 is normal)', { type: 'number', min: 1, max: 5, step: 0.5, required: true })}
            {field('coins', 'Extra coins on House and ranked wins, in %', { type: 'number', min: 0, max: 200, step: 5, required: true })}
            {field('cup', 'Tournament prizes multiplied by (1 is normal)', { type: 'number', min: 1, max: 10, step: 0.5, required: true })}
            {field('gift', 'Gift of coins, once per player', { type: 'number', min: 0, max: 1_000_000, step: 1, required: true })}
          </div>
          <div className="mt-4 flex gap-2"><button className="btn-main">Save event</button><button type="button" className="btn-line" onClick={() => setE(null)}>Cancel</button></div>
        </form>
      )}
      <div className="panel wide"><table><thead><tr><th>Event</th><th>Gives</th><th>Starts</th><th>Ends</th><th className="r">Gifts collected</th><th /></tr></thead>
        <tbody>{data?.map((r) => {
          const now = Date.now(), live = Date.parse(r.starts_at) <= now && Date.parse(r.ends_at) > now, over = Date.parse(r.ends_at) <= now;
          return (
            <tr key={r.id}><td>{r.title}<span className={`mark ${live ? 'live' : ''}`}>{live ? 'running' : over ? 'over' : 'planned'}</span></td><td>{perks(r)}</td><td>{when(r.starts_at)}</td><td>{when(r.ends_at)}</td><td className="r">{r.gift ? num(r.collected) : ''}</td>
              <td className="r">{removing === r.id ? <><button className="plain" onClick={() => setRemoving(null)}>Keep</button><button className="plain !text-crimson" onClick={() => void run(() => ask({ op: 'delete_event', id: r.id }))}>Delete</button></> : <>
                {live && <button className="plain" onClick={() => void save({ ...r, ends_at: new Date().toISOString() })}>End now</button>}
                <button className="plain" onClick={() => { setE({ ...r, starts_at: local(Date.parse(r.starts_at)), ends_at: local(Date.parse(r.ends_at)) }); scrollTo(0, 0); }}>Edit</button>
                <button className="plain" onClick={() => setRemoving(r.id)}>Delete</button></>}</td></tr>
          );
        })}</tbody></table>{data?.length === 0 && <p>No events yet. Players see planned events three days before they start.</p>}</div>
    </>
  );
}

import { useState } from 'react';
import { venueOf } from '@engine';
import { ago, ask, num, time, useData, when } from './api';
import { MODES, Pages } from './Players';

interface Match { id: string; mode: string; status: string; bet: number; venue: string; winner: 0 | 1 | null; created_at: string; p0: string; p1: string | null; name0: string; name1: string; score0: number; score1: number; moves: number; abandoned: boolean; seconds: number }

export function Matches({ onOpen }: { onOpen: (id: string) => void }) {
  const [mode, setMode] = useState('');
  const [offset, setOffset] = useState(0);
  const { data, error, busy } = useData<Match[]>({ op: 'matches', mode, offset }, 15_000);
  const who = (id: string | null, name: string, won: boolean) => { const label = won ? <b>{name}</b> : name; return id ? <button className="hover:underline" onClick={() => onOpen(id)}>{label}</button> : label; };
  return (
    <>
      <div className="bar-row"><h1>Matches</h1>
        <select className="field" aria-label="Type" value={mode} onChange={(e) => { setMode(e.target.value); setOffset(0); }}><option value="">All types</option>{['house', 'private', 'ranked', 'tournament'].map((m) => <option key={m} value={m}>{MODES[m]}</option>)}</select></div>
      {error && <p role="alert" className="text-crimson">{error}</p>}
      <div className={`panel wide ${busy && !data ? 'stale' : ''}`}><table>
        <thead><tr><th>Started</th><th>Type</th><th>Players, winner in bold</th><th>Score</th><th>Table</th><th className="r">Bet</th><th className="r">Moves</th><th className="r">Lasted</th><th>Ended</th></tr></thead>
        <tbody>{data?.map((m) => (
          <tr key={m.id}><td>{when(m.created_at)}</td><td>{MODES[m.mode]}</td><td>{who(m.p0, m.name0, m.winner === 0)} vs {who(m.p1, m.name1, m.winner === 1)}</td><td>{m.score0}–{m.score1}</td>
            <td>{m.mode === 'private' || m.mode === 'ranked' ? venueOf(m.venue).name : ''}</td><td className="r">{m.bet ? num(m.bet) : ''}</td><td className="r">{m.moves}</td><td className="r">{time(m.seconds)}</td>
            <td>{m.status === 'active' ? <span className="mark live !ml-0">playing</span> : m.abandoned ? 'Someone left' : 'Played out'}</td></tr>
        ))}</tbody></table>{data?.length === 0 && <p>No matches yet.</p>}</div>
      <Pages offset={offset} more={data?.length === 50} onMove={setOffset} />
    </>
  );
}

export function Reports({ onOpen, onChange }: { onOpen: (id: string) => void; onChange: () => void }) {
  const { data, error, reload } = useData<{ id: string; reported_name: string; name: string; reports: number; last: string; handled: boolean }[]>({ op: 'reports' });
  const close = async (id: string) => { await ask({ op: 'handle_report', id }).catch(() => {}); await reload(); onChange(); };
  return (
    <>
      <div className="bar-row"><h1>Reported names</h1></div>
      {error && <p role="alert" className="text-crimson">{error}</p>}
      <div className="panel wide"><table><thead><tr><th>Reported name</th><th>Name now</th><th className="r">Reports</th><th>Last one</th><th /></tr></thead>
        <tbody>{data?.map((r) => <tr key={r.id + r.reported_name}><td>{r.reported_name}</td><td><button className="hover:underline" onClick={() => onOpen(r.id)}>{r.name}</button></td><td className="r">{r.reports}</td><td>{ago(r.last)}</td>
          <td className="r">{r.handled ? <span className="text-muted">Closed</span> : <button className="btn-line" onClick={() => void close(r.id)}>Close</button>}</td></tr>)}</tbody></table>
        {data?.length === 0 && <p>Nobody has been reported.</p>}</div>
      <p className="mt-3 text-muted">Open the player to rename or block them.</p>
    </>
  );
}

export function Log() {
  const { data, error } = useData<{ id: number; at: string; admin: string | null; action: string; target: string }[]>({ op: 'log' });
  return (
    <>
      <div className="bar-row"><h1>What admins did</h1></div>
      {error && <p role="alert" className="text-crimson">{error}</p>}
      <div className="panel wide"><table><thead><tr><th>When</th><th>Admin</th><th>Did</th><th>To</th></tr></thead>
        <tbody>{data?.map((l) => <tr key={l.id}><td>{when(l.at)}</td><td>{l.admin ?? 'Deleted account'}</td><td>{l.action}</td><td>{l.target}</td></tr>)}</tbody></table>{data?.length === 0 && <p>Nothing yet.</p>}</div>
    </>
  );
}

import { useEffect, useState } from 'react';
import { levelAt, rankAt } from '@engine';
import { avatarSrc } from '@/game/decks';
import { ago, ask, num, time, useData, when } from './api';
import { COLORS, Chart } from './charts';

interface Row { id: string; name: string; email: string | null; guest: boolean; avatar: string; coins: number; xp: number; elo: number; created_at: string; last_seen: string; banned: boolean; visits: number; seconds: number; matches: number; wins: number }
const SORTS = [['seen', 'Last seen'], ['time', 'Time played'], ['matches', 'Matches'], ['coins', 'Coins'], ['level', 'Level'], ['rating', 'Rating'], ['new', 'Newest']] as const;

export function Pages({ offset, more, onMove }: { offset: number; more: boolean; onMove: (offset: number) => void }) {
  if (!offset && !more) return null;
  return <div className="bar-row mt-3"><button className="btn-line" disabled={!offset} onClick={() => onMove(offset - 50)}>Previous</button><button className="btn-line" disabled={!more} onClick={() => onMove(offset + 50)}>Next</button></div>;
}

export function Players({ onOpen }: { onOpen: (id: string) => void }) {
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('seen');
  const [offset, setOffset] = useState(0);
  useEffect(() => { const t = setTimeout(() => { setSearch(typed); setOffset(0); }, 300); return () => clearTimeout(t); }, [typed]);
  const { data, error, busy } = useData<{ total: number; rows: Row[] }>({ op: 'players', search, sort, offset });
  return (
    <>
      <div className="bar-row">
        <h1>Players{data && <span className="text-muted"> {num(data.total)}</span>}</h1>
        <input className="field" type="search" aria-label="Search players" placeholder="Name, email or friend code" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <select className="field" aria-label="Sort by" value={sort} onChange={(e) => { setSort(e.target.value); setOffset(0); }}>{SORTS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      </div>
      {error && <p role="alert" className="text-crimson">{error}</p>}
      <div className={`panel wide ${busy ? 'stale' : ''}`}>
        <table>
          <thead><tr><th>Player</th><th>Last seen</th><th className="r">Time played</th><th className="r">Visits</th><th className="r">Matches</th><th className="r">Won</th><th className="r">Level</th><th className="r">Coins</th><th className="r">Rating</th><th>Joined</th></tr></thead>
          <tbody>{data?.rows.map((p) => (
            <tr key={p.id} className="row-link" onClick={() => onOpen(p.id)}>
              <td><img src={avatarSrc(p.avatar)} alt="" className="face-s" /><button className="hover:underline">{p.name}</button>{p.guest ? <span className="mark">guest</span> : <span className="text-muted"> {p.email}</span>}{p.banned && <span className="mark bad">blocked</span>}</td>
              <td>{ago(p.last_seen)}</td><td className="r">{time(p.seconds)}</td><td className="r">{num(p.visits)}</td><td className="r">{num(p.matches)}</td><td className="r">{p.matches ? `${Math.round((p.wins / p.matches) * 100)}%` : ''}</td>
              <td className="r">{levelAt(p.xp)}</td><td className="r">{num(p.coins)}</td><td className="r">{p.elo}</td><td>{when(p.created_at)}</td>
            </tr>
          ))}</tbody>
        </table>
        {data && !data.rows.length && <p>No player found.</p>}
      </div>
      <Pages offset={offset} more={!!data && offset + 50 < data.total} onMove={setOffset} />
    </>
  );
}

interface Detail {
  id: string; name: string; email: string | null; guest: boolean; avatar: string; coins: number; xp: number; elo: number; rankedWins: number; rankedLosses: number; streak: number; friendCode: string; created: string; seen: string; banned: string | null;
  friends: number; reports: number; seconds: number; visitCount: number; matchSeconds: number; modes: Record<string, { played: number; won: number }>; days: { day: string; seconds: number }[];
  visits: { started_at: string; seconds: number; platform: string; device: string; language: string; version: string }[];
  matches: { id: string; mode: string; opponent: string; won: boolean; my_score: number; their_score: number; midpoints: number; played_at: string; bet: number | null; seconds: number | null }[];
}
export const MODES: Record<string, string> = { ai: 'House', house: 'House', private: 'Private room', ranked: 'Ranked', tournament: 'Tournament' };

export function Player({ id, onBack }: { id: string; onBack: () => void }) {
  const { data: p, error, reload } = useData<Detail>({ op: 'player', id });
  const [coins, setCoins] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [blocking, setBlocking] = useState(false);
  const change = async (what: { coins?: number; name?: string; banned?: boolean }, done: string) => {
    setNote(null);
    try { await ask({ op: 'change', id, ...what }); setNote({ text: done }); setCoins(''); setName(''); setBlocking(false); await reload(); } catch (e) { setNote({ text: (e as Error).message, bad: true }); }
  };
  if (!p) return <><button className="plain" onClick={onBack}>All players</button><p role={error ? 'alert' : undefined}>{error ?? 'Loading'}</p></>;
  const played = Object.values(p.modes).reduce((n, m) => n + m.played, 0), won = Object.values(p.modes).reduce((n, m) => n + m.won, 0);
  const amount = Math.trunc(Number(coins));
  const facts: [string, string][] = [
    ['Time in the game', time(p.seconds)], ['Time in matches', time(p.matchSeconds)], ['Visits', num(p.visitCount)], ['Average visit', time(p.visitCount ? p.seconds / p.visitCount : 0)],
    ['Matches', num(played)], ['Won', played ? `${Math.round((won / played) * 100)}%` : 'None'], ['Coins', num(p.coins)], ['Level', `${levelAt(p.xp)} (${num(p.xp)} XP)`],
    ['Rank', `${rankAt(p.elo).rank.name} ${rankAt(p.elo).division} (${p.elo})`], ['Ranked this season', `${p.rankedWins} won, ${p.rankedLosses} lost`], ['Daily streak', num(p.streak)], ['Friends', num(p.friends)],
  ];
  return (
    <>
      <button className="plain -ml-2" onClick={onBack}>All players</button>
      <div className="bar-row mt-1">
        <img src={avatarSrc(p.avatar)} alt="" className="face-s !h-14 !w-14 !mr-1" />
        <div className="mr-auto"><h1>{p.name}{p.guest && <span className="mark">guest</span>}{p.banned && <span className="mark bad">blocked</span>}</h1>
          <p className="text-muted">{p.email ?? 'No email'}, joined {when(p.created)}, last seen {ago(p.seen)}, friend code {p.friendCode}{p.reports > 0 && `, reported ${p.reports} times`}</p></div>
      </div>
      <dl className="tiles">{facts.map(([k, v]) => <div key={k} className="tile"><dt>{k}</dt><dd className="!text-xl">{v}</dd></div>)}</dl>

      <section className="panel mb-3">
        <header><h2>Change this player</h2></header>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (amount) void change({ coins: amount }, `${amount > 0 ? 'Gave' : 'Took'} ${num(Math.abs(amount))} coins.`); }}>
            <input className="field !w-40" inputMode="numeric" aria-label="Coins to give" placeholder="Coins, or -coins" value={coins} onChange={(e) => setCoins(e.target.value.replace(/[^\d-]/g, ''))} />
            <button className="btn-line" disabled={!amount}>{amount < 0 ? 'Take' : 'Give'}</button>
          </form>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void change({ name }, 'Renamed.'); }}>
            <input className="field !w-40" aria-label="New name" placeholder="New name" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} /><button className="btn-line" disabled={!name.trim()}>Rename</button>
          </form>
          {p.banned ? <button className="btn-line" onClick={() => change({ banned: false }, 'Unblocked.')}>Unblock</button>
            : blocking ? <span className="flex items-center gap-2">Stop {p.name} from playing? <button className="btn-line" onClick={() => setBlocking(false)}>No</button><button className="btn-line !text-crimson" onClick={() => change({ banned: true }, 'Blocked.')}>Block</button></span>
            : <button className="btn-line" onClick={() => setBlocking(true)}>Block player</button>}
        </div>
        {note && <p role={note.bad ? 'alert' : 'status'} className={`mt-2 ${note.bad ? '!text-crimson' : '!text-glow'}`}>{note.text}</p>}
      </section>

      <Chart title="Minutes played per day" note="The last 30 days" kind="columns" labels={p.days.map((d) => new Date(`${d.day}T12:00Z`).toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: 'UTC' }))} series={[{ name: 'Minutes', color: COLORS[0]!, values: p.days.map((d) => Math.round(d.seconds / 60)) }]} />
      <div className="cards mt-3">
        <section className="panel"><header><div><h2>Visits</h2><p>The latest 50</p></div></header><div className="scroll"><table>
          <thead><tr><th>Started</th><th className="r">Stayed</th><th>On</th><th>Language</th><th>Version</th></tr></thead>
          <tbody>{p.visits.map((v) => <tr key={v.started_at}><td>{when(v.started_at)}</td><td className="r">{time(v.seconds)}</td><td>{v.platform}, {v.device}</td><td>{v.language}</td><td>{v.version}</td></tr>)}</tbody></table></div></section>
        <section className="panel"><header><div><h2>Matches</h2><p>The latest 50</p></div></header><div className="scroll"><table>
          <thead><tr><th>Played</th><th>Type</th><th>Against</th><th>Result</th><th className="r">Bet</th><th className="r">Lasted</th></tr></thead>
          <tbody>{p.matches.map((m) => <tr key={m.id}><td>{when(m.played_at)}</td><td>{MODES[m.mode]}</td><td>{m.opponent}</td><td>{m.won ? 'Won' : 'Lost'} {m.my_score}–{m.their_score}</td><td className="r">{m.bet ? num(m.bet) : ''}</td><td className="r">{m.seconds === null ? '' : time(m.seconds)}</td></tr>)}</tbody></table></div></section>
      </div>
    </>
  );
}

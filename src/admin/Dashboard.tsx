import { COLORS, Chart, Shares } from './charts';
import { compact, num, time } from './api';

interface Totals { visits: number; active: number; seconds: number; new: number; matches: number }
interface Day { day: string; visits: number; active: number; seconds: number; new: number; house: number; private: number; ranked: number; tournament: number }
export interface Overview {
  now: number; playing: number; players: number; coins: number; reports: number; current: Totals; previous: Totals; joined: number; returned: number;
  days: Day[]; hours: number[]; platforms: Record<string, number>; devices: Record<string, number>; languages: Record<string, number>;
}

const language = (code: string) => { try { return new Intl.DisplayNames('en', { type: 'language' }).of(code) ?? code; } catch { return code; } };
const NAMES: Record<string, string> = { web: 'Website', ios: 'iPhone, iPad', android: 'Android', phone: 'Phone', tablet: 'Tablet', desktop: 'Computer' };

export function Dashboard({ data: d, error, busy, days, onDays }: { data: Overview | null; error: string | null; busy: boolean; days: number; onDays: (d: number) => void }) {
  const change = (key: keyof Totals) => {
    const a = d!.current[key], b = d!.previous[key];
    return b ? `${a >= b ? '+' : '−'}${Math.abs(Math.round((a / b - 1) * 100))}% vs the ${days} days before` : `None in the ${days} days before`;
  };
  const labels = d?.days.map((x) => new Date(`${x.day}T12:00Z`).toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: 'UTC' })) ?? [];
  const one = (key: keyof Day, name: string) => [{ name, color: COLORS[0]!, values: d!.days.map((x) => Number(x[key])) }];
  return (
    <>
      <div className="bar-row">
        <h1>Dashboard</h1>
        <div className="seg" role="group" aria-label="Period">{[7, 30, 90].map((n) => <button key={n} aria-pressed={n === days} onClick={() => onDays(n)}>{n} days</button>)}</div>
      </div>
      {error && <p role="alert" className="mb-3 text-crimson">{error}</p>}
      {!d ? <p className="text-muted">Loading</p> : (
        <div className={busy && d.days.length !== days ? 'stale' : ''}>
          <dl className="tiles">
            <Tile name="Online now" value={num(d.now)} note={`${num(d.playing)} ${d.playing === 1 ? 'match' : 'matches'} being played`} />
            <Tile name="Visits" value={compact(d.current.visits)} note={change('visits')} />
            <Tile name="Active players" value={compact(d.current.active)} note={change('active')} />
            <Tile name="New players" value={compact(d.current.new)} note={change('new')} />
            <Tile name="Time in the game" value={time(d.current.seconds)} note={change('seconds')} />
            <Tile name="Average visit" value={time(d.current.visits ? d.current.seconds / d.current.visits : 0)} note="Time on screen" />
            <Tile name="Matches finished" value={compact(d.current.matches)} note={change('matches')} />
            <Tile name="Came back another day" value={d.joined ? `${Math.round((d.returned / d.joined) * 100)}%` : 'No data'} note={`${num(d.returned)} of ${num(d.joined)} new players`} />
            <Tile name="All players" value={compact(d.players)} note="Guests and accounts" />
            <Tile name="Coins held by players" value={compact(d.coins)} note={`${compact(d.players ? d.coins / d.players : 0)} each on average`} />
          </dl>
          <div className="cards">
            <Chart title="Visits and players per day" note="One player can visit many times. Visitors who never play for coins have no name." kind="lines" labels={labels} series={[
              { name: 'Visits', color: COLORS[0]!, values: d.days.map((x) => x.visits) }, { name: 'Active players', color: COLORS[1]!, values: d.days.map((x) => x.active) }]} />
            <Chart title="Hours in the game per day" kind="columns" whole={false} format={(n) => (n % 1 ? n.toFixed(n < 1 ? 2 : 1) : num(n))} labels={labels} series={[{ name: 'Hours', color: COLORS[0]!, values: d.days.map((x) => x.seconds / 3600) }]} />
            <Chart title="Finished matches per day" kind="columns" labels={labels} series={(['house', 'private', 'ranked', 'tournament'] as const).map((m, i) => ({ name: { house: 'House', private: 'Private room', ranked: 'Ranked', tournament: 'Tournament' }[m], color: COLORS[i]!, values: d.days.map((x) => x[m]) }))} />
            <Chart title="New players per day" kind="columns" labels={labels} series={one('new', 'New players')} />
          </div>
          <div className="cards three">
            <Shares title="Where they play" values={d.platforms} name={(k) => NAMES[k] ?? k} />
            <Shares title="Devices" values={d.devices} name={(k) => NAMES[k] ?? k} />
            <Shares title="Languages" values={d.languages} name={language} />
          </div>
          <div className="mt-3"><Chart title="Visits by hour of the day" note="Days and hours are in UTC" unit="Hour" kind="columns" labels={d.hours.map((_, h) => `${String(h).padStart(2, '0')}:00`)} series={[{ name: 'Visits', color: COLORS[0]!, values: d.hours }]} /></div>
        </div>
      )}
    </>
  );
}

const Tile = ({ name, value, note }: { name: string; value: string; note: string }) => <div className="tile"><dt>{name}</dt><dd>{value}</dd><small>{note}</small></div>;

import { useState } from 'react';
import { DAILY, missionsFor, today } from '@engine';
import { callMatch, supabase, type Earned, type Wallet } from '@/lib/backend';
import { sfx } from '@/lib/audio';
import { useProfile } from '@/store/profile';
import { Coin } from '@/ui/Hud';
import { Bar, LevelBar } from '@/ui/Progress';
import { Sheet } from '@/ui/Sheet';

/** How many rewards can be collected right now. New players have their first daily one waiting. */
export function rewardsWaiting(w: Wallet | null) {
  if (!w) return 1;
  return (w.dailyReady ? 1 : 0) + w.events.filter((e) => e.live && e.gift > 0 && !e.collected).length + missionsFor(today()).filter((m) => !w.claimed.includes(m.id) && (w.counters[m.counter] ?? 0) >= m.goal).length;
}

export function timeLeft(until: string) {
  const hours = Math.ceil((Date.parse(until) - Date.now()) / 3_600_000);
  return hours > 48 ? `${Math.ceil(hours / 24)} days` : hours > 1 ? `${hours} hours` : 'Less than an hour';
}

export function Rewards({ onBack }: { onBack: () => void }) {
  const wallet = useProfile((s) => s.wallet);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const collect = async (req: { op: 'daily' } | { op: 'gift'; id: string } | { op: 'mission'; id: string }) => {
    setBusy(true);
    setNote(null);
    const { connect, refreshWallet } = useProfile.getState();
    try {
      await connect();
      const got = await callMatch<Earned>(req);
      sfx.win();
      setNote({ text: `You got ${got.coins.toLocaleString()} coins${got.xp ? ` and ${got.xp} XP` : ''}.${got.levelUp ? ` Level ${got.level}! ${got.bonus.toLocaleString()} more coins.` : ''}` });
    } catch (e) {
      setNote({ text: (e as Error).message, bad: true });
    }
    await refreshWallet().catch(() => {});
    setBusy(false);
  };
  const ready = wallet?.dailyReady ?? true;
  // The day waiting to be collected, or the last one that was.
  const day = ((wallet?.streak ?? 0) + (ready ? 0 : -1)) % DAILY.length;
  const hours = Math.ceil((86_400_000 - (Date.now() % 86_400_000)) / 3_600_000);

  return (
    <Sheet title="Rewards" onBack={onBack}>
      {!supabase ? <p className="text-muted">Rewards need an online build of the game.</p> : (
        <>
          <LevelBar />
          {wallet?.events.map((e) => (
            <section key={e.id} className="event-card">
              <div className="flex items-baseline justify-between gap-3"><h2 className="text-xl font-medium text-glow">{e.title}</h2><span className="shrink-0 text-sm text-muted">{e.live ? `${timeLeft(e.ends)} left` : `Starts in ${timeLeft(e.starts)}`}</span></div>
              {e.message && <p className="mt-1">{e.message}</p>}
              <ul className="perks">
                {e.xp > 1 && <li>XP ×{e.xp}</li>}{e.coins > 0 && <li>+{e.coins}% coins on House and ranked wins</li>}{e.cup > 1 && <li>Tournament prizes ×{e.cup}</li>}
              </ul>
              {e.gift > 0 && <button className="btn-main mt-3 w-full" disabled={!e.live || e.collected || busy} onClick={() => collect({ op: 'gift', id: e.id })}>{e.collected ? 'Gift collected' : <>Collect<Coin />{e.gift.toLocaleString()}</>}</button>}
            </section>
          ))}
          <h2 className="mt-8 mb-1 text-xl font-medium">Daily reward</h2>
          <p className="mb-3 text-muted">Come back every day and it grows. Miss a day and it starts again.</p>
          <ol className="days">
            {DAILY.map((coins, i) => (
              <li key={i} className={i === day && ready ? 'day-now' : i < day || (i === day && !ready) ? 'day-done' : ''}>
                <span className="text-xs text-muted">Day {i + 1}</span><Coin /><b className="tabular-nums">{coins.toLocaleString()}</b>
              </li>
            ))}
          </ol>
          <button className="btn-main mt-4 w-full" disabled={!ready || busy} onClick={() => collect({ op: 'daily' })}>
            {ready ? 'Collect today\'s reward' : 'Collected. Come back tomorrow'}
          </button>
          {note && <p role={note.bad ? 'alert' : 'status'} className={`mt-3 text-center ${note.bad ? 'text-crimson' : 'text-glow'}`}>{note.text}</p>}

          <h2 className="mt-8 mb-1 text-xl font-medium">Today's missions</h2>
          <p className="mb-3 text-muted">New ones in {hours} {hours === 1 ? 'hour' : 'hours'}.</p>
          <ul>
            {missionsFor(today()).map((m) => {
              const done = Math.min(m.goal, wallet?.counters[m.counter] ?? 0), claimed = wallet?.claimed.includes(m.id);
              return (
                <li key={m.id} className="flex items-center gap-4 border-t border-line py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-lg">{m.text}</p>
                    <p className="text-muted"><Coin />{m.coins.toLocaleString()} and {m.xp} XP</p>
                    <Bar value={done / m.goal} />
                  </div>
                  {claimed ? <span className="text-muted">Collected</span>
                    : done >= m.goal ? <button className="btn-main" disabled={busy} onClick={() => collect({ op: 'mission', id: m.id })}>Collect</button>
                    : <span className="text-lg tabular-nums">{done} / {m.goal}</span>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Sheet>
  );
}

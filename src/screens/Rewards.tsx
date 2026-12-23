import { useState } from 'react';
import { locale, t } from '@/lib/i18n';
import { DAILY, missionsFor, today } from '@engine';
import { callMatch, supabase, type Earned, type Wallet } from '@/lib/backend';
import { buzz } from '@/lib/haptics';
import { useProfile } from '@/store/profile';
import { Balance } from '@/ui/Count';
import { Coin } from '@/ui/Hud';
import { showLevelUp } from '@/ui/LevelUp';
import { flyCoins } from '@/ui/celebrate';
import { Bar, LevelBar } from '@/ui/Progress';
import { Sheet } from '@/ui/Sheet';

/** How many rewards can be collected right now. New players have their first daily one waiting. */
export function rewardsWaiting(w: Wallet | null) {
  if (!w) return 1;
  return (w.dailyReady ? 1 : 0) + w.events.filter((e) => e.live && e.gift > 0 && !e.collected).length + missionsFor(today()).filter((m) => !w.claimed.includes(m.id) && (w.counters[m.counter] ?? 0) >= m.goal).length;
}

export function timeLeft(until: string) {
  const hours = Math.ceil((Date.parse(until) - Date.now()) / 3_600_000);
  return hours > 48 ? t('{0} days', Math.ceil(hours / 24)) : hours > 1 ? t('{0} hours', hours) : t('Less than an hour');
}

export function Rewards({ onBack }: { onBack: () => void }) {
  const wallet = useProfile((s) => s.wallet);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const collect = async (req: { op: 'daily' } | { op: 'gift'; id: string } | { op: 'mission'; id: string }, from: Element | null) => {
    setBusy(true);
    setNote(null);
    const { connect, refreshWallet } = useProfile.getState();
    try {
      await connect();
      const got = await callMatch<Earned>(req);
      buzz.end(true);
      setNote({ text: [
        got.xp ? t('You got {0} coins and {1} XP.', got.coins.toLocaleString(locale()), got.xp) : t('You got {0} coins.', got.coins.toLocaleString(locale())),
        got.levelUp && t('Level {0}! {1} more coins.', got.level, got.bonus.toLocaleString(locale())),
      ].filter(Boolean).join(' ') });
      // The numbers go up as the coins arrive.
      await flyCoins(from, document.querySelector('[data-balance]'));
      if (got.levelUp) setTimeout(() => showLevelUp(got.level, got.bonus), 900);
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
    <Sheet title={t('Rewards')} onBack={onBack} aside={supabase && <Balance className="balance-aside" />}>
      {!supabase ? <p className="text-muted">{t('Rewards need an online build of the game.')}</p> : (
        <>
          <LevelBar />
          {wallet?.events.map((e) => (
            <section key={e.id} className="event-card">
              <div className="flex items-baseline justify-between gap-3"><h2 className="text-xl font-medium text-glow">{e.title}</h2><span className="shrink-0 text-sm text-muted">{e.live ? t('{0} left', timeLeft(e.ends)) : t('Starts in {0}', timeLeft(e.starts))}</span></div>
              {e.message && <p className="mt-1">{e.message}</p>}
              <ul className="perks">
                {e.xp > 1 && <li>{t('XP ×{0}', e.xp)}</li>}{e.coins > 0 && <li>{t('+{0}% coins on House and ranked wins', e.coins)}</li>}{e.cup > 1 && <li>{t('Tournament prizes ×{0}', e.cup)}</li>}
              </ul>
              {e.gift > 0 && <button className="btn-main mt-3 w-full" disabled={!e.live || e.collected || busy} onClick={(click) => collect({ op: 'gift', id: e.id }, click.currentTarget)}>{e.collected ? t('Gift collected') : <>{t('Collect')}<Coin />{e.gift.toLocaleString(locale())}</>}</button>}
            </section>
          ))}
          <h2 className="mt-8 mb-1 text-xl font-medium">{t('Daily reward')}</h2>
          <p className="mb-3 text-muted">{t('Come back every day and it grows. Miss a day and it starts again.')}</p>
          <ol className="days">
            {DAILY.map((coins, i) => (
              <li key={i} className={i === day && ready ? 'day-now' : i < day || (i === day && !ready) ? 'day-done' : ''}>
                <span className="text-xs text-muted">{t('Day {0}', i + 1)}</span><Coin /><b className="tabular-nums">{coins.toLocaleString(locale())}</b>
              </li>
            ))}
          </ol>
          <button className={`btn-main mt-4 w-full ${ready ? 'ready' : ''}`} disabled={!ready || busy} onClick={() => collect({ op: 'daily' }, document.querySelector('.day-now'))}>
            {ready ? t('Collect today\'s reward') : t('Collected. Come back tomorrow')}
          </button>
          {note && <p key={note.text} role={note.bad ? 'alert' : 'status'} className={`mt-3 text-center ${note.bad ? 'text-crimson' : 'collected !text-glow'}`}>{note.text}</p>}

          <h2 className="mt-8 mb-1 text-xl font-medium">{t('Today\'s missions')}</h2>
          <p className="mb-3 text-muted">{t('Hours until new ones: {0}', hours)}</p>
          <ul>
            {missionsFor(today()).map((m) => {
              const done = Math.min(m.goal, wallet?.counters[m.counter] ?? 0), claimed = wallet?.claimed.includes(m.id);
              return (
                <li key={m.id} className="flex items-center gap-4 border-t border-line py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-lg">{t(m.text)}</p>
                    <p className="text-muted"><Coin />{m.coins.toLocaleString(locale())} + {m.xp} XP</p>
                    <Bar value={done / m.goal} />
                  </div>
                  {claimed ? <span className="collected">{t('Collected')}</span>
                    : done >= m.goal ? <button className="btn-main ready" disabled={busy} onClick={(click) => collect({ op: 'mission', id: m.id }, click.currentTarget)}>{t('Collect')}</button>
                    : <span dir="ltr" className="text-lg tabular-nums">{done} / {m.goal}</span>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Sheet>
  );
}

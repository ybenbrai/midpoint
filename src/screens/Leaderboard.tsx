import { useEffect, useState } from 'react';
import { locale, t as say } from '@/lib/i18n';
import { RANKS, START_RATING, STEP, rankAt, seasonOf } from '@engine';
import { supabase } from '@/lib/backend';
import { useProfile } from '@/store/profile';
import { Coin } from '@/ui/Hud';
import { Mask, RankCard, Tier, rankName } from '@/ui/Progress';
import { Sheet } from '@/ui/Sheet';

interface Row { id: string; name: string; elo: number; ranked_wins: number; ranked_losses: number }

export function Leaderboard({ onBack }: { onBack: () => void }) {
  const { account, wallet } = useProfile();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    void (async () => {
      try {
        await useProfile.getState().connect();
        const { data, error } = await supabase!.from('profiles').select('id, name, elo, ranked_wins, ranked_losses')
          .eq('season', seasonOf()).or('ranked_wins.gt.0,ranked_losses.gt.0').order('elo', { ascending: false }).limit(100);
        if (error) throw error;
        setRows(data);
      } catch {
        setError(true);
      }
    })();
    // Load once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Sheet title={say('Ranks')} onBack={onBack}>
      {supabase && <Season last={wallet?.lastSeason ?? null} elo={account?.elo} />}
      {!supabase ? <p className="text-muted">{say('Ranks need an online build of the game.')}</p>
        : error ? <p role="alert" className="text-crimson">{say('Could not load the leaderboard. Check your connection and come back.')}</p>
        : !rows ? <p className="text-muted">{say('Loading')}</p>
        : rows.length === 0 ? <p className="text-muted">{say('Nobody has finished a ranked match this season. Be the first.')}</p>
        : (
          <ol>
            {rows.map((r, i) => (
              <li key={r.id} className={`flex items-center gap-3 border-t border-line py-2.5 ${r.id === account?.id ? 'text-glow' : ''}`}>
                <span className="w-7 text-end text-muted tabular-nums">{i + 1}</span>
                <span className="flex-1 truncate text-lg">{r.name}</span>
                <Tier elo={r.elo} />
                <span className="text-muted tabular-nums">{r.ranked_wins}–{r.ranked_losses}</span>
                <span className="w-12 text-end text-lg font-medium tabular-nums">{r.elo}</span>
              </li>
            ))}
          </ol>
        )}
    </Sheet>
  );
}

function Season({ last, elo }: { last: { season: string; elo: number; coins: number } | null; elo?: number }) {
  const now = new Date();
  const days = Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1) - now.getTime()) / 86_400_000);
  const month = (s: string) => new Date(`${s}-15`).toLocaleDateString(locale(), { month: 'long' });
  return (
    <div className="mb-6">
      <p className="text-lg">{say('{0} season, days left: {1}', month(seasonOf()), days)}</p>
      <div className="my-3"><RankCard elo={elo ?? START_RATING} /></div>
      <p className="mt-1 mb-3 text-muted">{say('Play ranked at least once and you\'re paid for the rank you hold when the season ends.')}</p>
      <ul className="tiers">
        {RANKS.map((r, i) => {
          const mine = rankAt(elo ?? START_RATING).index;
          return (
            <li key={r.id} className={i === mine ? 'tier-mine' : i > mine ? 'tier-ahead' : ''} aria-current={i === mine || undefined} style={{ '--rank': r.color } as React.CSSProperties}>
              <Mask rank={r} /><b style={{ color: r.color }}>{say(r.name)}</b>
              <span className="text-xs text-muted tabular-nums">{START_RATING + i * 3 * STEP}+</span>
              <span className="text-sm tabular-nums"><Coin />{r.reward.toLocaleString(locale())}</span>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-sm text-muted">{say('Every rank has three steps: 3, 2, 1, then the next rank. A loss costs nothing in Wood and half in Bronze.')}</p>
      {last && <p className="mt-3 text-glow">{say('You finished {0} as {1} and got {2} coins.', month(last.season), rankName(last.elo), last.coins.toLocaleString(locale()))}</p>}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { ensureSession, supabase } from '@/lib/backend';
import { useProfile } from '@/store/profile';
import { Sheet } from '@/ui/Sheet';

interface Row { id: string; name: string; elo: number; ranked_wins: number; ranked_losses: number }

export function Leaderboard({ onBack }: { onBack: () => void }) {
  const { account, name } = useProfile();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    void (async () => {
      try {
        await ensureSession(name);
        const { data, error } = await supabase!.from('profiles').select('id, name, elo, ranked_wins, ranked_losses')
          .or('ranked_wins.gt.0,ranked_losses.gt.0').order('elo', { ascending: false }).limit(100);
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
    <Sheet title="Leaderboard" onBack={onBack}>
      {!supabase ? <p className="text-muted">The leaderboard needs a Supabase project. See the README to set one up.</p>
        : error ? <p role="alert" className="text-crimson">Could not load the leaderboard. Check your connection and come back.</p>
        : !rows ? <p className="text-muted">Loading</p>
        : rows.length === 0 ? <p className="text-muted">Nobody has finished a ranked match yet.</p>
        : (
          <ol>
            {rows.map((r, i) => (
              <li key={r.id} className={`flex items-baseline gap-4 border-t border-line py-2.5 ${r.id === account?.id ? 'text-glow' : ''}`}>
                <span className="w-7 text-right text-muted tabular-nums">{i + 1}</span>
                <span className="flex-1 truncate text-lg">{r.name}</span>
                <span className="text-muted tabular-nums">{r.ranked_wins}–{r.ranked_losses}</span>
                <span className="w-12 text-right text-lg font-medium tabular-nums">{r.elo}</span>
              </li>
            ))}
          </ol>
        )}
    </Sheet>
  );
}

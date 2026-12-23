/** What the profile shows. The server counts every match, this device only knows the latest ones. */
export interface Totals { wins: number; losses: number; midpoints: number; best: number; streak: number }

export function totalsOf(history: { won: boolean; my_score: number; midpoints: number }[]): Totals {
  const total: Totals = { wins: 0, losses: 0, midpoints: 0, best: 0, streak: 0 };
  let run = 0;
  for (const r of history) {
    if (r.won) total.wins++; else total.losses++;
    run = r.won ? run + 1 : 0;
    total.streak = Math.max(total.streak, run);
    total.best = Math.max(total.best, r.my_score);
    total.midpoints += r.midpoints;
  }
  return total;
}

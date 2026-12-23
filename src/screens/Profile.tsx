import { avatarSrc } from '@/game/decks';
import { supabase } from '@/lib/backend';
import { statsOf, useProfile } from '@/store/profile';
import { DeleteGuest, NewPassword, SignIn, SignedIn } from './Account';
import { LevelBar } from '@/ui/Progress';
import { Sheet } from '@/ui/Sheet';

export function Profile({ onBack, onSettings }: { onBack: () => void; onSettings: () => void }) {
  const { name, avatar, history, account, coins, recovering, deviceCoins, wallet } = useProfile();
  const stats = statsOf(history);
  return (
    <Sheet title="Profile" onBack={onBack}>
      <div className="flex items-center gap-4">
        <div className="avatar h-20 w-20 shrink-0"><img src={avatarSrc(avatar)} alt="" draggable={false} /></div>
        <div className="min-w-0">
          <p className="truncate text-2xl font-medium">{name}</p>
          <button className="btn-quiet -ml-3" onClick={onSettings}>Edit profile</button>
        </div>
      </div>

      {supabase && <LevelBar className="mt-6" />}
      <dl className="mt-6 flex flex-wrap gap-x-8 gap-y-3">
        {([['Wins', stats.wins], ['Losses', stats.losses], ['Midpoints', stats.midpoints], ...(supabase ? [['Balance', coins.toLocaleString()]] : []),
          ...(account ? [['Rating', account.elo], ['Ranked', `${account.ranked_wins}–${account.ranked_losses}`]] : [])] as [string, string | number][])
          .map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-muted">{label}</dt>
              <dd className="text-3xl font-medium tabular-nums">{value}</dd>
            </div>
          ))}
      </dl>

      <h2 className="mt-8 mb-3 text-xl font-medium">Account</h2>
      {!supabase ? <p className="text-muted">This build has no server, so there are no accounts.</p>
        : recovering ? <NewPassword /> : account ? <SignedIn email={account.email} /> : <><SignIn name={name} />{deviceCoins !== null && deviceCoins > coins && <p className="mt-3 text-glow">Your {deviceCoins.toLocaleString()} coins from before move into your account when you log in, up to 100,000.</p>}{wallet && <DeleteGuest />}</>}

      <h2 className="mt-8 mb-2 text-xl font-medium">Recent matches</h2>
      {history.length === 0 ? <p className="text-muted">Finished matches will show up here.</p> : (
        <ul>
          {history.slice(0, 15).map((r) => (
            <li key={r.id} className="flex items-baseline justify-between gap-3 border-t border-line py-2">
              <span className="truncate">{r.opponent}</span>
              <span className={`shrink-0 tabular-nums ${r.won ? 'text-glow' : 'text-muted'}`}>{r.won ? 'Won' : 'Lost'} {r.my_score}–{r.their_score}</span>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

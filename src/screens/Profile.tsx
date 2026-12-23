import { useEffect, useState } from 'react';
import { avatarSrc } from '@/game/decks';
import { locale, nameOf, t } from '@/lib/i18n';
import { callMatch, supabase } from '@/lib/backend';
import { totalsOf, type Totals } from '@/game/totals';
import { useProfile } from '@/store/profile';
import { DeleteGuest, NewPassword, SignIn, SignedIn } from './Account';
import { LevelBar, RankCard } from '@/ui/Progress';
import { Sheet } from '@/ui/Sheet';

export function Profile({ onBack, onSettings }: { onBack: () => void; onSettings: () => void }) {
  const { name, avatar, history, account, coins, recovering, deviceCoins, wallet, noAccount } = useProfile();
  const [counted, setCounted] = useState<Totals | null>(null);
  const known = wallet !== null;
  useEffect(() => { if (known) void callMatch<Totals>({ op: 'stats' }).then(setCounted, () => {}); else setCounted(null); }, [known, account?.id]);
  const stats = counted ?? totalsOf(history), played = stats.wins + stats.losses;
  const show = (n: number) => n.toLocaleString(locale());
  // Someone without an account came here to log in, so for them it goes first.
  const accountPart = (
    <>
      <h2 className="mt-8 mb-3 text-xl font-medium">{t('Account')}</h2>
      {!supabase ? <p className="text-muted">{t('This build has no server, so there are no accounts.')}</p>
        : recovering ? <NewPassword /> : account ? <SignedIn email={account.email} /> : <><SignIn name={name} />{deviceCoins !== null && deviceCoins > coins && <p className="mt-3 text-glow">{t('Your {0} coins from before move into your account when you log in, up to 100,000.', deviceCoins.toLocaleString(locale()))}</p>}{wallet && <DeleteGuest />}</>}
    </>
  );
  return (
    <Sheet title={t('Profile')} onBack={onBack}>
      <div className="flex items-center gap-4">
        <div className="avatar h-20 w-20 shrink-0"><img src={avatarSrc(avatar)} alt="" draggable={false} /></div>
        <div className="min-w-0">
          <p className="truncate text-2xl font-medium">{name}</p>
          <button className="btn-quiet -ms-3" onClick={onSettings}>{t('Edit profile')}</button>
        </div>
      </div>

      {noAccount && accountPart}
      {supabase && <LevelBar className="mt-6" />}
      {account && <div className="mt-5"><RankCard elo={account.elo} /></div>}
      <dl className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-4 gap-y-3">
        {([['Wins', show(stats.wins)], ['Losses', show(stats.losses)], ['Win rate', played ? (stats.wins / played).toLocaleString(locale(), { style: 'percent' }) : '–'], ['Best streak', show(stats.streak)], ['Best score', show(stats.best)], ['Midpoints', show(stats.midpoints)], ...(supabase ? [['Balance', coins.toLocaleString(locale())]] : []),
          ...(account ? [['Rating', account.elo], ['Ranked', `${account.ranked_wins}–${account.ranked_losses}`]] : [])] as [string, string | number][])
          .map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-muted">{t(label)}</dt>
              <dd className="text-3xl font-medium tabular-nums">{value}</dd>
            </div>
          ))}
      </dl>

      {!noAccount && accountPart}

      <h2 className="mt-8 mb-2 text-xl font-medium">{t('Recent matches')}</h2>
      {history.length === 0 ? <p className="text-muted">{t('Finished matches will show up here.')}</p> : (
        <ul>
          {history.slice(0, 15).map((r) => (
            <li key={r.id} className="flex items-baseline justify-between gap-3 border-t border-line py-2">
              <span className="truncate">{nameOf(r.opponent)}</span>
              <span className={`shrink-0 tabular-nums ${r.won ? 'text-glow' : 'text-muted'}`}>{r.won ? t('Won') : t('Lost')} {r.my_score}–{r.their_score}</span>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

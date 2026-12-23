import { useState, type CSSProperties, type ReactNode } from 'react';
import { locale, t } from '@/lib/i18n';
import { HOUSE_BET, levelAt, venueOf, xpAt, type Difficulty } from '@engine';
import type { Invite, Screen } from '@/App';
import { avatarSrc } from '@/game/decks';
import { supabase } from '@/lib/backend';
import { useProfile } from '@/store/profile';
import { Coin, Frame, Logo, NeonButton, Spark } from '@/ui/Hud';
import { Balance } from '@/ui/Count';
import { flyCoins } from '@/ui/celebrate';
import { Tier, Bar, Icon } from '@/ui/Progress';
import { rewardsWaiting, timeLeft } from './Rewards';

const TIERS: { id: Difficulty; name: string }[] = [{ id: 'easy', name: 'Easy' }, { id: 'medium', name: 'Medium' }, { id: 'hard', name: 'Hard' }];
const RIVALS: { id: 'room' | 'ranked'; name: string }[] = [{ id: 'room', name: 'Private room' }, { id: 'ranked', name: 'Ranked' }];

export function Home({ go, playHouse, practice, openRoom }: {
  go: (s: Screen) => void; playHouse: () => Promise<void>; practice: () => void; openRoom: (invite: Invite) => void;
}) {
  const { difficulty, update, coins, wallet, noAccount } = useProfile();
  const [rival, setRival] = useState<'room' | 'ranked'>('room');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async (button: Element) => {
    void flyCoins(document.querySelector('[data-balance]'), button, 9);
    setBusy(true);
    setError(null);
    try { await playHouse(); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const invite = wallet?.social.invites[0];
  const running = wallet?.events.filter((e) => e.live) ?? [];
  const event = running.find((e) => e.gift > 0 && !e.collected) ?? running[0];
  const asking = wallet?.social.friends.filter((f) => f.state === 'asks').length ?? 0;
  const bet = supabase ? HOUSE_BET[difficulty] : 0;
  return (
    <main className="backdrop screen flex flex-col overflow-y-auto">
      <header className="top">
        <Me onClick={() => go('profile')} />
        <div className="top-logo"><Logo /></div>
        {supabase && <Balance />}
        {supabase && noAccount && <button className="btn-main top-account" onClick={() => go('profile')}>{t('Log in')} / {t('Register')}</button>}
      </header>

      {invite && (
        <div className="banner" role="status">
          <span className="min-w-0 flex-1">{t('{0} invites you to {1}', invite.from, venueOf(invite.venue).name)}</span>
          <button className="btn-main" onClick={() => openRoom({ code: invite.code })}>{t('See room')}</button>
        </div>
      )}

      {wallet?.banned && <div className="banner" role="alert">{t('This account has been blocked, so it can\'t play for coins or online.')}</div>}
      {event && !invite && (
        <button className="banner event" onClick={() => go('rewards')}>
          <span className="min-w-0 flex-1 text-start"><b className="block truncate text-glow">{event.title}</b><span className="block truncate text-sm">{event.gift > 0 && !event.collected ? t('Your gift is waiting') : event.message}</span></span>
          <span className="text-sm text-muted">{t('{0} left', timeLeft(event.ends))}</span>
        </button>
      )}

      <div className="my-auto py-2 sm:py-4">
        <h1 className="title">{t('CHOOSE YOUR BET')}</h1>
        <div className="bets">
          <Bet
            art="coins-stack" versus={t('HOUSE')} about={busy ? t('Dealing the cards') : coins < bet ? t('Not enough coins for this level') : t('Challenge the dealer')}
            choice={<Choice label={t('House difficulty')} options={TIERS} value={difficulty} onChange={(id) => update({ difficulty: id })} />}
          >
            {supabase ? (
              <NeonButton onClick={(e) => start(e.currentTarget)} disabled={busy || coins < bet} aria-label={t('Bet {0} against house', bet.toLocaleString(locale()))}>{t('BET')}<Coin />{bet.toLocaleString(locale())}</NeonButton>
            ) : <NeonButton onClick={practice}>{t('PLAY')}</NeonButton>}
          </Bet>
          <Bet
            art="coins-pile" versus={t('PLAYER')} about={t('Challenge another player')}
            choice={<Choice label={t('Match type')} options={RIVALS} value={rival} onChange={setRival} />}
          ><NeonButton onClick={() => go(rival)}>{t('CHOOSE A TABLE')}</NeonButton></Bet>
        </div>
        {error && (
          <p role="alert" className="mt-4 text-center"><span className="text-crimson">{error}</span> <button className="btn-quiet !text-ivory underline" onClick={practice}>{t('Practice without coins')}</button></p>
        )}
      </div>

      <nav className="dock" aria-label={t('Menu')}>
        <Item icon="gift" name="Rewards" badge={supabase ? rewardsWaiting(wallet) : 0} onClick={() => go('rewards')} />
        <Item icon="friends" name="Friends" badge={asking} onClick={() => go('friends')} />
        <Item icon="cup" name="Tournament" onClick={() => go('tournament')} />
        <Item icon="ranks" name="Ranks" onClick={() => go('leaderboard')} />
        <Item icon="book" name="Rules" onClick={() => go('rules')} />
        <Item icon="gear" name="Settings" onClick={() => go('settings')} />
      </nav>
    </main>
  );
}

function Me({ onClick }: { onClick: () => void }) {
  const { name, avatar, xp, account } = useProfile();
  const level = levelAt(xp);
  return (
    <button className="me" onClick={onClick} aria-label={t('Profile: {0}, level {1}', name, level)}>
      <img src={avatarSrc(avatar)} alt="" draggable={false} />
      <span className="min-w-0">
        <span className="block truncate font-medium">{name}</span>
        {supabase && <><span className="block text-xs text-muted">{t('Level {0}', level)}{account && <Tier elo={account.elo} />}</span><Bar value={(xp - xpAt(level)) / (xpAt(level + 1) - xpAt(level))} /></>}
      </span>
    </button>
  );
}

const Item = ({ icon, name, badge = 0, onClick }: { icon: Parameters<typeof Icon>[0]['name']; name: string; badge?: number; onClick: () => void }) => (
  <button onClick={onClick} aria-label={badge ? t('{0}, {1} waiting', t(name), badge) : t(name)}>
    <span className={badge ? 'icon-calls' : ''}><Icon name={icon} /></span>{t(name)}{badge > 0 && <b key={badge} className="badge" aria-hidden>{badge}</b>}
  </button>
);

function Bet({ art, versus, about, choice, children }: { art: string; versus: string; about: string; choice: ReactNode; children: ReactNode }) {
  return (
    <Frame className="bet">
      <svg viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid slice" className="bet-lines" fill="none" stroke="#b99a4a" strokeWidth=".5" aria-hidden>
        {[62, 66, 92, 96, 100, 128, 132, 136, 140].map((r) => <path key={r} d={`M0-${r} ${r} 0 0 ${r}-${r} 0Z`} />)}
      </svg>
      <img src={`/art/${art}.webp`} alt="" draggable={false} className="bet-art" />
      <h2 className="versus"><Spark className="h-3 w-3" /><span style={{ '--n': t('VS').length + versus.length } as CSSProperties}><small>{t('VS')}</small> {versus}</span><Spark className="h-3 w-3" /></h2>
      <p className="bet-about">{about}</p>
      {choice}
      {children}
    </Frame>
  );
}

function Choice<T extends string>({ label, options, value, onChange }: {
  label: string; options: { id: T; name: string }[]; value: T; onChange: (id: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="choice">
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}>{t(o.name)}</button>
      ))}
    </div>
  );
}

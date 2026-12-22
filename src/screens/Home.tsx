import { useEffect, useState, type ReactNode } from 'react';
import type { Difficulty } from '@/game/ai';
import type { Screen } from '@/App';
import { supabase } from '@/lib/backend';
import { useTable } from '@/store/game';
import { BETS, affordable, useProfile, type Rival } from '@/store/profile';
import { Coin, Frame, Logo, NeonButton, Spark } from '@/ui/Hud';

const TIERS: { id: Difficulty; name: string }[] = [{ id: 'easy', name: 'Easy' }, { id: 'medium', name: 'Medium' }, { id: 'hard', name: 'Hard' }];
const RIVALS: { id: 'room' | 'ranked'; name: string }[] = [{ id: 'room', name: 'Private room' }, { id: 'ranked', name: 'Ranked' }];

export function Home({ go, playHouse, resume }: { go: (s: Screen) => void; playHouse: () => void; resume: () => void }) {
  const { difficulty, update, name, account, coins, topUp } = useProfile();
  const [rival, setRival] = useState<'room' | 'ranked'>('room');
  const { unfinished, checkOnline } = useTable();
  useEffect(() => { void checkOnline(); }, [checkOnline, account]);
  // With everything riding on an unfinished match, that match comes first.
  useEffect(() => { if (!unfinished) topUp(); }, [unfinished, topUp]);
  return (
    <main className="backdrop screen flex flex-col overflow-y-auto">
      <header className="flex items-center justify-between gap-3">
        <Logo />
        <div className="balance" aria-label={`Balance ${coins.toLocaleString()}`}><Coin />{coins.toLocaleString()}</div>
      </header>

      {unfinished && <button className="btn-main mx-auto mt-3" onClick={resume}>Continue your {'online' in unfinished ? 'online match' : 'match'}</button>}

      <div className="my-auto py-2 sm:py-4">
        <h1 className="title">CHOOSE YOUR BET</h1>
        <div className="bets">
          <Bet
            art="coins-stack" versus="HOUSE" about="Challenge the dealer" rival="house" onBet={playHouse}
            choice={<Choice label="House difficulty" options={TIERS} value={difficulty} onChange={(id) => update({ difficulty: id })} />}
          />
          <Bet
            art="coins-pile" versus="PLAYER" about="Challenge another player" rival="player" onBet={() => go(rival)}
            choice={<Choice label="Match type" options={RIVALS} value={rival} onChange={setRival} />}
          />
        </div>
      </div>

      <nav className="flex flex-wrap justify-end gap-x-3 gap-y-1">
        <button className="link min-w-0" onClick={() => go('profile')}><span className="truncate">{name}{account && ` ${account.elo}`}</span></button>
        {supabase && !account && <button className="link" onClick={() => go('profile')}>LOG IN</button>}
        <button className="link" onClick={() => go('settings')}>SETTINGS</button>
        <button className="link" onClick={() => go('leaderboard')}>LEADERBOARD</button>
        <button className="link" onClick={() => go('rules')}>HOW TO PLAY</button>
      </nav>
    </main>
  );
}

/** 250,000 becomes 250K, so every bet fits its button. */
const short = (n: number) => (n >= 1e6 ? `${n / 1e6}M` : n >= 1e5 ? `${n / 1e3}K` : n.toLocaleString());

function Bet({ art, versus, about, rival, choice, onBet }: {
  art: string; versus: string; about: string; rival: Rival; choice: ReactNode; onBet: () => void;
}) {
  const { bets, coins, update } = useProfile();
  const bet = affordable(bets[rival], coins);
  const at = BETS.indexOf(bet);
  const step = (by: number) => update({ bets: { ...bets, [rival]: BETS[at + by]! } });
  return (
    <Frame className="bet">
      <svg viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid slice" className="bet-lines" fill="none" stroke="#b99a4a" strokeWidth=".5" aria-hidden>
        {[62, 66, 92, 96, 100, 128, 132, 136, 140].map((r) => <path key={r} d={`M0-${r} ${r} 0 0 ${r}-${r} 0Z`} />)}
      </svg>
      <img src={`/art/${art}.webp`} alt="" draggable={false} className="bet-art" />
      <h2 className="versus"><Spark className="h-3 w-3" /><span><small>VS</small> {versus}</span><Spark className="h-3 w-3" /></h2>
      <p className="bet-about">{about}</p>
      {choice}
      <div className="bet-size">
        <button aria-label={`Smaller bet against ${versus.toLowerCase()}`} disabled={at <= 0} onClick={() => step(-1)}>−</button>
        <NeonButton onClick={onBet} disabled={!bet} aria-label={`Bet ${bet.toLocaleString()} against ${versus.toLowerCase()}`}>BET<Coin />{short(bet)}</NeonButton>
        <button aria-label={`Bigger bet against ${versus.toLowerCase()}`} disabled={at < 0 || !(BETS[at + 1]! <= coins)} onClick={() => step(1)}>+</button>
      </div>
    </Frame>
  );
}

function Choice<T extends string>({ label, options, value, onChange }: {
  label: string; options: { id: T; name: string }[]; value: T; onChange: (id: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="choice">
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}>{o.name}</button>
      ))}
    </div>
  );
}

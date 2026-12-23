import { useEffect, useRef, useState } from 'react';
import { locale, t as say } from '@/lib/i18n';
import { ROUNDS, TOURNAMENT } from '@engine';
import type { TourView } from '../../supabase/functions/_shared/service.ts';
import { avatarSrc } from '@/game/decks';
import { callMatch, supabase } from '@/lib/backend';
import { useProfile } from '@/store/profile';
import { Count } from '@/ui/Count';
import { Coin } from '@/ui/Hud';
import { shower } from '@/ui/celebrate';
import { sfx } from '@/lib/audio';
import { Sheet } from '@/ui/Sheet';

export function Tournament({ id, onEnter, onBack, onMatch }: { id: string | null; onEnter: (id: string | null) => void; onBack: () => void; onMatch: (id: string) => void }) {
  const { coins, wallet } = useProfile();
  const boost = Math.max(1, ...(wallet?.events ?? []).filter((e) => e.live).map((e) => e.cup));
  const prizes = TOURNAMENT.prizes.map((p) => p * boost);
  const [t, setT] = useState<TourView | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const play = useRef(onMatch);
  play.current = onMatch;

  useEffect(() => {
    if (!id) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      try {
        const now = await callMatch<TourView & Record<string, never>>({ op: 'tour', id });
        if (!live) return;
        setT(now);
        setError(null);
        if (now.status === 'done') return void useProfile.getState().refreshWallet().catch(() => {});
        // A moment to see who is next before sitting down.
        if (now.matchId) { timer = setTimeout(() => play.current(now.matchId!), 3000); return; }
      } catch (e) {
        if (live) setError((e as Error).message);
      }
      if (live) timer = setTimeout(look, 2500);
    };
    void look();
    return () => { live = false; clearTimeout(timer); };
  }, [id]);

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      await useProfile.getState().connect();
      const joined = await callMatch<TourView & Record<string, never>>({ op: 'tour_join' });
      void useProfile.getState().refreshWallet().catch(() => {});
      setT(joined);
      onEnter(joined.id);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const leave = () => {
    void callMatch({ op: 'tour_leave' }).then(() => useProfile.getState().refreshWallet()).catch(() => {});
    onEnter(null);
    onBack();
  };

  const you = t?.seats.findIndex((s) => s.you) ?? -1;
  const b = t?.bracket;
  // Out once somebody else has the place this player was competing for.
  const out = !!b && b.slice(1).some((round, r) => b[r]!.some((s, i) => s === you && round[i >> 1] !== null && round[i >> 1] !== you));
  const champion = b?.[3]?.[0] ?? null;
  const triumph = champion !== null && champion === you;
  useEffect(() => { if (triumph) { sfx.level(); shower(110); } }, [triumph]);
  const inIt = id !== null && t?.status !== 'done' && !out;
  return (
    <Sheet title={say('Tournament')} onBack={inIt ? () => setLeaving(true) : leave}>
      {!supabase ? <p className="text-muted">{say('Tournaments need an online build of the game.')}</p> : !id ? (
        <>
          <p className="text-lg">{say('Eight players, three rounds, one winner. Lose once and you\'re out.')}</p>
          <dl className="mt-5 grid grid-cols-3 gap-3 text-center">
            {[['Entry', TOURNAMENT.entry], ['Winner', prizes[0]], ['Finalist', prizes[1]]].map(([label, n]) => (
              <div key={label} className="border border-line bg-raised py-3"><dt className="text-muted">{say(String(label))}</dt><dd className="mt-1 text-lg font-medium"><Coin />{Number(n).toLocaleString(locale())}</dd></div>
            ))}
          </dl>
          <p className="mt-4 text-muted">{say('It starts after {0} seconds. Seats nobody has taken by then go to computer players, marked "bot".', TOURNAMENT.fillSeconds)}</p>
          <button className="btn-main mt-6 w-full" disabled={busy || coins < TOURNAMENT.entry} onClick={join}>{coins < TOURNAMENT.entry ? say('Not enough coins') : <>{say('Join for')}<Coin />{TOURNAMENT.entry.toLocaleString(locale())}</>}</button>
        </>
      ) : !t ? <p className="text-muted">{say('Loading')}</p> : leaving ? (
        <div className="text-center">
          <p className="text-xl">{say('Leave the tournament?')}</p>
          <p className="mt-2 text-muted">{t.status === 'filling' ? say('You get your entry back.') : say('You\'re out, and you don\'t get your entry back.')}</p>
          <div className="mt-5 flex justify-center gap-2"><button className="btn-line" onClick={() => setLeaving(false)}>{say('Stay')}</button><button className="btn-main" onClick={leave}>{say('Leave')}</button></div>
        </div>
      ) : (
        <>
          <p role="status" className="mb-5 text-center text-xl">
            {t.status === 'filling' ? say('{0} of {1} seats taken. Starting in {2}', t.seats.length, TOURNAMENT.seats, t.startsIn)
              : champion !== null ? (champion === you ? say('You won the tournament!') : say('{0} won the tournament', t.seats[champion]!.name))
              : out ? say('You\'re out. Well played.') : t.matchId ? say('Your match is starting') : say('Waiting for the other matches')}
          </p>
          {champion !== null && (champion === you || (b![2]!.includes(you))) && <p className="mb-5 text-center text-glow">+<Coin /><Count value={prizes[champion === you ? 0 : 1]!} from={0} delay={0.3} ms={1200} /></p>}
          <div className="bracket">
            {(b ?? [t.seats.map((_, i) => i)]).slice(0, 3).map((round, r) => (
              <section key={r}>
                <h2>{b ? say(ROUNDS[r]!) : say('Players')}</h2>
                <ol>
                  {round.map((s, i) => {
                    const seat = s === null ? null : t.seats[s]!;
                    const next = b?.[r + 1]?.[i >> 1] ?? null;
                    return (
                      <li key={`${i} ${s}`} style={{ animationDelay: `${i * 50}ms` }} className={`${seat?.you ? 'seat-you' : ''} ${next !== null && next !== s ? 'seat-out' : ''}`}>
                        {seat ? <><img src={avatarSrc(seat.avatar)} alt="" draggable={false} /><span className="truncate">{seat.name}</span>{seat.bot && <small>{say('bot')}</small>}</> : <span className="text-muted">{say('Waiting')}</span>}
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
          {!inIt && <button className="btn-main mt-6 w-full" onClick={leave}>{say('Done')}</button>}
        </>
      )}
      {error && <p role="alert" className="mt-4 text-center text-crimson">{error}</p>}
    </Sheet>
  );
}

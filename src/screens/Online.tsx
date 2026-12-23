import { useEffect, useRef, useState } from 'react';
import { locale, rich, t } from '@/lib/i18n';
import { venueOf, type Venue } from '@engine';
import type { Invite } from '@/App';
import { callMatch, fetchMatch, supabase } from '@/lib/backend';
import { canShare, shareLink } from '@/lib/links';
import { useProfile } from '@/store/profile';
import { Coin, brief } from '@/ui/Hud';
import { RankCard } from '@/ui/Progress';
import { Sheet } from '@/ui/Sheet';
import { Venues } from '@/ui/Venues';

const Prize = ({ venue }: { venue: Venue }) => <p className="my-3">{rich('Entry {0}, winner takes {1}', <><Coin />{brief(venue.entry)}</>, <><Coin />{brief(venue.entry * 2)}</>)}</p>;

const Dots = () => <span className="dots" aria-hidden><i /><i /><i /></span>;

const message = (e: unknown) => (e instanceof Error ? e.message : t('Something went wrong. Try again.'));

function Offline() {
  return (
    <p className="text-muted">{t('This build has no server, so only practice against the House works. The README explains how to connect one.')}</p>
  );
}

/** Repeats `check` until it returns a match id. Stops and cancels on unmount. */
function usePoll(check: (() => Promise<string | null>) | null, every: number, onFound: (id: string) => void, onError: (m: string) => void) {
  const latest = useRef({ check, onFound, onError });
  latest.current = { check, onFound, onError };
  const running = check !== null;
  useEffect(() => {
    if (!running) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const id = await latest.current.check?.();
        if (!live) return;
        if (id) { live = false; return latest.current.onFound(id); }
      } catch (e) {
        if (live) latest.current.onError(message(e));
      }
      if (live) timer = setTimeout(tick, every);
    };
    void tick();
    return () => {
      clearTimeout(timer);
      if (live) void callMatch({ op: 'cancel' }).catch(() => {});
      live = false;
    };
  }, [running, every]);
}

export function Room({ invite, onBack, onMatch }: { invite: Invite | null; onBack: () => void; onMatch: (id: string) => void }) {
  const coins = useProfile((s) => s.coins);
  const [room, setRoom] = useState<{ id: string; code: string; venue: Venue } | null>(null);
  /** The room behind the code, so its price is clear before joining. */
  const [found, setFound] = useState<{ venue: Venue; host: string } | null>(null);
  const [code, setCode] = useState(invite?.code ?? '');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  usePoll(room && (async () => ((await fetchMatch(room.id)) ? room.id : null)), 2000, onMatch, setError);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await useProfile.getState().connect();
      await job();
    } catch (e) {
      setError(message(e));
    }
    setBusy(false);
  };
  const create = (venue: Venue) => run(async () => setRoom({ ...(await callMatch<{ id: string; code: string }>({ op: 'create', venue: venue.id, friend: invite?.friend?.id })), venue }));
  const find = () => run(async () => {
    const { venue, host } = await callMatch<{ venue: string; host: string }>({ op: 'find', code });
    setFound({ venue: venueOf(venue), host });
  });
  // Coming from an invitation, the code is already known.
  useEffect(() => { if (invite?.code) void find(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const join = () => run(async () => onMatch((await callMatch<{ matchId: string }>({ op: 'join', code })).matchId));

  return (
    <Sheet title={t('Private room')} onBack={onBack}>
      {!supabase ? <Offline /> : room ? (
        <div className="text-center">
          <p className="text-muted">{invite?.friend ? t('{0} can see your invitation now. The code also works', invite.friend.name) : t('Share this code with your opponent')}</p>
          <p className="my-4 text-7xl font-medium tracking-widest text-glow tabular-nums select-text">{room.code}</p>
          <p className="text-xl text-glow">{room.venue.name}</p>
          <Prize venue={room.venue} />
          <p role="status">{t('Waiting for them to join')}<Dots /></p>
          <button className="btn-main mt-6" onClick={() => void shareLink(t('Join my Midpoint room: {0}', room.code), { room: room.code }).then(setCopied)}>{canShare ? t('Share link') : t('Copy link')}</button>
          {copied && <p role="status" className="mt-2 text-glow">{t('Link copied.')}</p>}
        </div>
      ) : found ? (
        <div className="text-center">
          <p className="text-muted">{t('{0} invites you to', found.host)}</p>
          <p className="title my-3">{found.venue.name}</p>
          <Prize venue={found.venue} />
          {coins < found.venue.entry && <p className="text-crimson">{t('You have {0} coins, so you can\'t join this one.', coins.toLocaleString(locale()))}</p>}
          <div className="mt-5 flex justify-center gap-2">
            <button className="btn-line" onClick={() => setFound(null)}>{t('Not now')}</button>
            <button className="btn-main" disabled={busy || coins < found.venue.entry} onClick={join}>{t('Pay and play')}</button>
          </div>
        </div>
      ) : invite?.friend ? (
        <><h2 className="mb-1 text-xl font-medium">{t('Pick a table to play {0}', invite.friend.name)}</h2><Venues disabled={busy} onPick={create} /></>
      ) : (
        <>
          <form onSubmit={(e) => { e.preventDefault(); void find(); }}>
            <label htmlFor="code" className="mb-2 block text-xl font-medium">{t('Join a friend')}</label>
            <div className="flex gap-2">
              <input
                id="code" className="field tracking-widest tabular-nums" inputMode="numeric" autoComplete="off" maxLength={4} placeholder="0000"
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
              <button className="btn-line" disabled={busy || code.length !== 4}>{t('Find room')}</button>
            </div>
          </form>
          <h2 className="mt-8 mb-1 text-xl font-medium">{t('Or open a room')}</h2>
          <Venues disabled={busy} onPick={create} />
        </>
      )}
      {error && <p role="alert" className="mt-4 text-crimson">{error}</p>}
    </Sheet>
  );
}

export function Ranked({ onBack, onMatch, onSignIn }: { onBack: () => void; onMatch: (id: string) => void; onSignIn: () => void }) {
  const account = useProfile((s) => s.account);
  const [venue, setVenue] = useState<Venue | null>(null);
  const [error, setError] = useState<string | null>(null);
  usePoll(
    account && venue && (async () => {
      const { matchId } = await callMatch<{ matchId: string | null }>({ op: 'queue', venue: venue.id });
      setError(null);
      return matchId;
    }),
    3000, onMatch, setError,
  );
  return (
    <Sheet title={t('Ranked')} onBack={onBack}>
      {!supabase ? <Offline /> : !account ? (
        <>
          <p className="text-muted">{t('Ranked matches change your rating, so they need an account. Your coins, level and friends come with you.')}</p>
          <button className="btn-main mt-6 w-full" onClick={onSignIn}>{t('Sign in or create an account')}</button>
        </>
      ) : !venue ? <Venues onPick={setVenue} /> : (
        <div className="py-10 text-center">
          <p className="title mb-3">{venue.name}</p>
          <Prize venue={venue} />
          <p role="status" className="mt-6 text-2xl">{t('Finding an opponent')}<Dots /></p>
          <div className="mx-auto mt-5 max-w-sm text-start"><RankCard elo={account.elo} /></div>
          <p className="mt-3 text-muted">{t('Turns are limited to 60 seconds.')}</p>
          <button className="btn-line mt-8" onClick={() => setVenue(null)}>{t('Stop searching')}</button>
        </div>
      )}
      {error && <p role="alert" className="mt-4 text-center text-crimson">{error}</p>}
    </Sheet>
  );
}

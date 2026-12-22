import { useEffect, useRef, useState } from 'react';
import { callMatch, ensureSession, fetchMatch, supabase } from '@/lib/backend';
import { useProfile } from '@/store/profile';
import { Sheet } from '@/ui/Sheet';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

function Offline() {
  return (
    <p className="text-muted">
      Online play needs a Supabase project. Follow the steps in the README, then restart the app. Games against the House work without one.
    </p>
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

export function Room({ onBack, onMatch }: { onBack: () => void; onMatch: (id: string) => void }) {
  const name = useProfile((s) => s.name);
  const [room, setRoom] = useState<{ id: string; code: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  usePoll(room && (async () => ((await fetchMatch(room.id)) ? room.id : null)), 2000, onMatch, setError);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await ensureSession(name);
      await useProfile.getState().publish();
      await job();
    } catch (e) {
      setError(message(e));
    }
    setBusy(false);
  };
  const create = () => run(async () => setRoom(await callMatch<{ id: string; code: string }>({ op: 'create' })));
  const join = () => run(async () => onMatch((await callMatch<{ matchId: string }>({ op: 'join', code })).matchId));

  return (
    <Sheet title="Private room" onBack={onBack}>
      {!supabase ? <Offline /> : room ? (
        <div className="text-center">
          <p className="text-muted">Share this code with your opponent</p>
          <p className="my-4 text-7xl font-medium tracking-widest text-glow tabular-nums select-text">{room.code}</p>
          <p role="status">Waiting for them to join</p>
          {'share' in navigator && (
            <button className="btn-line mt-6" onClick={() => void navigator.share({ text: `Join my Midpoint room: ${room.code}` }).catch(() => {})}>
              Share code
            </button>
          )}
        </div>
      ) : (
        <>
          <button className="btn-main w-full" disabled={busy} onClick={create}>Create a room</button>
          <form className="mt-8" onSubmit={(e) => { e.preventDefault(); void join(); }}>
            <label htmlFor="code" className="mb-2 block">Have a code?</label>
            <div className="flex gap-2">
              <input
                id="code" className="field tracking-widest tabular-nums" inputMode="numeric" autoComplete="off" maxLength={4} placeholder="0000"
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
              <button className="btn-line" disabled={busy || code.length !== 4}>Join room</button>
            </div>
          </form>
        </>
      )}
      {error && <p role="alert" className="mt-4 text-crimson">{error}</p>}
    </Sheet>
  );
}

export function Ranked({ onBack, onMatch, onSignIn }: { onBack: () => void; onMatch: (id: string) => void; onSignIn: () => void }) {
  const account = useProfile((s) => s.account);
  const [error, setError] = useState<string | null>(null);
  usePoll(
    account && (async () => {
      const { matchId } = await callMatch<{ matchId: string | null }>({ op: 'queue' });
      setError(null);
      return matchId;
    }),
    3000, onMatch, setError,
  );
  return (
    <Sheet title="Ranked" onBack={onBack}>
      {!supabase ? <Offline /> : !account ? (
        <>
          <p className="text-muted">Ranked matches change your rating, so they need an account. Your guest history comes with you.</p>
          <button className="btn-main mt-6 w-full" onClick={onSignIn}>Sign in or create an account</button>
        </>
      ) : (
        <div className="py-10 text-center">
          <p role="status" className="text-2xl">Finding an opponent</p>
          <p className="mt-2 text-muted">Your rating is {account.elo}. Turns are limited to 60 seconds.</p>
          <button className="btn-line mt-8" onClick={onBack}>Stop searching</button>
        </div>
      )}
      {error && <p role="alert" className="mt-4 text-center text-crimson">{error}</p>}
    </Sheet>
  );
}

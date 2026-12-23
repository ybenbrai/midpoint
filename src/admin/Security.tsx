import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/backend';
import { Logo } from '@/ui/Hud';

const mfa = () => supabase!.auth.mfa;
/** The phone app that is switched on for this account, if any. */
const current = async () => (await mfa().listFactors()).data?.totp[0]?.id ?? null;

/** Six digits from an authenticator app. Answers with an error to show, or null. */
function CodeForm({ label, onCode }: { label: string; onCode: (code: string) => Promise<string | null> }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const problem = await onCode(code);
    setBusy(false); setError(problem); if (problem) setCode('');
  };
  return (
    <form className="grid max-w-sm gap-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <input className="field !w-full" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required aria-label="6-digit code" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
      <button className="btn-line" disabled={busy || code.length !== 6}>{label}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
const check = async (factorId: string | null, code: string) => {
  if (!factorId) return 'Could not reach the server. Try again.';
  return (await mfa().challengeAndVerify({ factorId, code })).error ? 'That code isn\'t right. Try the newest one.' : null;
};

/** The second step of logging in. */
export function Code() {
  return (
    <div className="mx-auto grid max-w-sm gap-3 pt-24">
      <div className="mb-4 text-center"><Logo /></div>
      <h1>Code from your phone</h1>
      <p className="text-muted">Open your authenticator app and type the code for Midpoint.</p>
      <CodeForm label="Continue" onCode={async (code) => check(await current(), code)} />
      <button className="plain" onClick={() => void supabase!.auth.signOut()}>Log out</button>
    </div>
  );
}

export function Security() {
  const [on, setOn] = useState<string | null | undefined>(undefined);
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => setOn(await current()), []);
  useEffect(() => void load(), [load]);

  const start = async () => {
    setError(null);
    // Left over from a setup that was never finished.
    for (const f of (await mfa().listFactors()).data?.all ?? []) if (f.status !== 'verified') await mfa().unenroll({ factorId: f.id });
    const { data, error } = await mfa().enroll({ factorType: 'totp', friendlyName: 'Authenticator app', issuer: 'Midpoint' });
    if (error) return setError('That didn\'t work. Try again.');
    setSetup({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  };
  const stop = async () => {
    const { error } = await mfa().unenroll({ factorId: on! });
    setError(error && 'That didn\'t work. Log out, log in again and retry.');
    await load();
  };
  if (on === undefined) return null;
  return (
    <section className="grid max-w-xl gap-4">
      <h1>Security</h1>
      <h2>Code from your phone</h2>
      {on ? <><p>On. Logging in here needs your password and a code from your authenticator app.</p><button className="btn-line justify-self-start" onClick={() => void stop()}>Turn off</button></>
        : setup ? (
          <>
            <p>Scan this with an authenticator app, such as Google Authenticator, Microsoft Authenticator or Apple Passwords. Then type the code it shows.</p>
            <img src={setup.qr} alt="QR code for your authenticator app" width={200} height={200} className="bg-white p-2" />
            <p className="text-muted">Can't scan it? Type this key into the app: <span className="break-all select-all">{setup.secret}</span></p>
            <CodeForm label="Turn on" onCode={async (code) => { const problem = await check(setup.id, code); if (!problem) { setSetup(null); await load(); } return problem; }} />
          </>
        ) : <><p>Off. Anyone who learns your password can open this panel. With this on, they also need your phone.</p><button className="btn-line justify-self-start" onClick={() => void start()}>Set up</button></>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

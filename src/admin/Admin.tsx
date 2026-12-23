import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { authMessage, supabase } from '@/lib/backend';
import { Logo } from '@/ui/Hud';
import { useData } from './api';
import { Dashboard, type Overview } from './Dashboard';
import { Events } from './Events';
import { Log, Matches, Reports } from './Lists';
import { Player, Players } from './Players';
import { Code, Security } from './Security';

const PAGES = ['Dashboard', 'Players', 'Matches', 'Events', 'Reports', 'Log', 'Security'] as const;

export function Admin() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    if (!supabase) return setSession(null);
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  // Accounts that asked for it need a code from their phone after the password.
  const [needsCode, setNeedsCode] = useState<boolean | null>(null);
  useEffect(() => {
    if (!session) return setNeedsCode(null);
    let live = true;
    void supabase!.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data }) => { if (live) setNeedsCode(!!data && data.nextLevel === 'aal2' && data.currentLevel !== 'aal2'); });
    return () => { live = false; };
  }, [session]);
  if (session === undefined || (session && needsCode === null)) return null;
  return <main className="admin">{!supabase ? <p className="py-20 text-center">This build has no server.</p> : session && !session.user.is_anonymous ? needsCode ? <Code /> : <Panel email={session.user.email ?? ''} /> : <Login />}</main>;
}

function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const enter = async () => {
    setBusy(true);
    const { error } = await supabase!.auth.signInWithPassword({ email, password });
    setError(error && authMessage(error));
    setBusy(false);
  };
  return (
    <form className="mx-auto grid max-w-sm gap-3 pt-24" onSubmit={(e) => { e.preventDefault(); void enter(); }}>
      <div className="mb-4 text-center"><Logo /></div>
      <h1>Admin</h1>
      <input className="field !w-full" type="email" required autoComplete="email" aria-label="Email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input className="field !w-full" type="password" required autoComplete="current-password" aria-label="Password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <button className="btn-main" disabled={busy}>Log in</button>
      {error && <p role="alert" className="text-crimson">{error}</p>}
    </form>
  );
}

function Panel({ email }: { email: string }) {
  const [page, setPage] = useState<(typeof PAGES)[number]>('Dashboard');
  const [player, setPlayer] = useState<string | null>(null);
  const [days, setDays] = useState(30);
  const overview = useData<Overview>({ op: 'overview', days }, 30_000);
  const out = <button className="plain" onClick={() => void supabase!.auth.signOut()}>Log out</button>;
  if (overview.error && !overview.data) return <div className="pt-24 text-center"><p role="alert">{overview.error}</p><p className="mt-2 text-muted">Logged in as {email}</p>{out}</div>;
  const open = (id: string) => { setPlayer(id); setPage('Players'); scrollTo(0, 0); };
  return (
    <>
      <div className="admin-top">
        <Logo />
        <nav aria-label="Pages">{PAGES.map((p) => <button key={p} aria-current={p === page || undefined} onClick={() => { setPage(p); setPlayer(null); }}>{p}{p === 'Reports' && !!overview.data?.reports && <span className="count">{overview.data.reports}</span>}</button>)}</nav>
        {out}
      </div>
      {page === 'Dashboard' && <Dashboard {...overview} days={days} onDays={setDays} />}
      {page === 'Players' && (player ? <Player id={player} onBack={() => setPlayer(null)} /> : <Players onOpen={open} />)}
      {page === 'Matches' && <Matches onOpen={open} />}
      {page === 'Events' && <Events />}
      {page === 'Reports' && <Reports onOpen={open} onChange={overview.reload} />}
      {page === 'Log' && <Log />}
      {page === 'Security' && <Security />}
    </>
  );
}

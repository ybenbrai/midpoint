import { useState } from 'react';
import { avatarSrc } from '@/game/decks';
import { callMatch, signInWith, supabase } from '@/lib/backend';
import { statsOf, useProfile } from '@/store/profile';
import { Sheet } from '@/ui/Sheet';

export function Profile({ onBack, onSettings }: { onBack: () => void; onSettings: () => void }) {
  const { name, avatar, history, account, coins } = useProfile();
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

      <dl className="mt-6 flex flex-wrap gap-x-8 gap-y-3">
        {([['Wins', stats.wins], ['Losses', stats.losses], ['Midpoints', stats.midpoints], ['Balance', coins.toLocaleString()],
          ...(account ? [['Rating', account.elo], ['Ranked', `${account.ranked_wins}–${account.ranked_losses}`]] : [])] as [string, string | number][])
          .map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-muted">{label}</dt>
              <dd className="text-3xl font-medium tabular-nums">{value}</dd>
            </div>
          ))}
      </dl>

      <h2 className="mt-8 mb-3 text-xl font-medium">Account</h2>
      {!supabase ? <p className="text-muted">Sign-in needs a Supabase project. Your progress is saved on this device.</p>
        : account ? <SignedIn email={account.email} /> : <SignIn name={name} />}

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

function SignedIn({ email }: { email: string }) {
  const signOut = useProfile((s) => s.signOut);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    try {
      await callMatch({ op: 'delete_account' });
      await signOut();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div>
      <p className="text-muted">Signed in{email && ` as ${email}`}</p>
      {deleting ? (
        <div className="mt-3">
          <p>Delete your account, rating and match history? This can't be undone.</p>
          <div className="mt-3 flex gap-2">
            <button className="btn-line" onClick={() => setDeleting(false)}>Keep account</button>
            <button className="btn-line !text-crimson" onClick={remove}>Delete account</button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex gap-2">
          <button className="btn-line" onClick={() => void signOut()}>Sign out</button>
          <button className="btn-quiet" onClick={() => setDeleting(true)}>Delete account</button>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-crimson">{error}</p>}
    </div>
  );
}

function SignIn({ name }: { name: string }) {
  const [creating, setCreating] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    try {
      await job();
    } catch (e) {
      setNote({ text: (e as Error).message, bad: true });
    }
    setBusy(false);
  };
  const submit = () => run(async () => {
    if (creating) {
      const { data, error } = await supabase!.auth.signUp({
        email, password, options: { data: { name }, emailRedirectTo: window.location.origin },
      });
      if (error) throw error;
      if (!data.session) setNote({ text: 'Check your email for a confirmation link, then sign in.' });
    } else {
      const { error } = await supabase!.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  });

  return (
    <div>
      <p className="mb-4 text-muted">Sign in to play ranked and keep your progress across devices.</p>
      <div className="grid grid-cols-2 gap-2">
        <button className="btn-line" disabled={busy} onClick={() => run(() => signInWith('apple'))}>Use Apple</button>
        <button className="btn-line" disabled={busy} onClick={() => run(() => signInWith('google'))}>Use Google</button>
      </div>
      <form className="mt-4 grid gap-2" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <input className="field" type="email" required autoComplete="email" aria-label="Email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input
          className="field" type="password" required minLength={8} aria-label="Password" placeholder="Password, 8 or more characters"
          autoComplete={creating ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)}
        />
        <button className="btn-main" disabled={busy}>{creating ? 'Create account' : 'Sign in'}</button>
      </form>
      <button className="btn-quiet mt-1 -ml-3" onClick={() => { setCreating(!creating); setNote(null); }}>
        {creating ? 'I already have an account' : 'I need an account'}
      </button>
      {note && <p role={note.bad ? 'alert' : 'status'} className={note.bad ? 'text-crimson' : 'text-glow'}>{note.text}</p>}
    </div>
  );
}

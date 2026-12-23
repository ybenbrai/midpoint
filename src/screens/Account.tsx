import { useEffect, useState } from 'react';
import { t } from '@/lib/i18n';
import type { Provider } from '@supabase/supabase-js';
import { authMessage, callMatch, providers, register, returnTo, signInWith, supabase } from '@/lib/backend';
import { useProfile } from '@/store/profile';

/** Runs one request at a time and shows how it went. */
function useJob() {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const run = async (job: () => Promise<string | void>, explain: (e: unknown) => string = authMessage) => {
    setBusy(true);
    setNote(null);
    try {
      const text = await job();
      if (text) setNote({ text });
    } catch (e) {
      setNote({ text: explain(e), bad: true });
    }
    setBusy(false);
  };
  const shown = note && <p role={note.bad ? 'alert' : 'status'} className={`mt-3 ${note.bad ? 'text-crimson' : 'text-glow'}`}>{note.text}</p>;
  return { busy, run, shown, clear: () => setNote(null) };
}

function Password({ fresh, value, onChange }: { fresh: boolean; value: string; onChange: (v: string) => void }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        className="field w-full !pr-16" type={visible ? 'text' : 'password'} required minLength={fresh ? 8 : undefined} autoCapitalize="none" aria-label={t('Password')}
        placeholder={fresh ? t('Password, 8 or more characters') : t('Password')} autoComplete={fresh ? 'new-password' : 'current-password'}
        value={value} onChange={(e) => onChange(e.target.value)}
      />
      <button type="button" className="btn-quiet absolute inset-y-0 right-0" aria-label={visible ? t('Hide password') : t('Show password')} onClick={() => setVisible(!visible)}>{visible ? t('Hide') : t('Show')}</button>
    </div>
  );
}

export function NewPassword({ onDone }: { onDone?: () => void }) {
  const [password, setPassword] = useState('');
  const { busy, run, shown } = useJob();
  const save = () => run(async () => {
    const { error } = await supabase!.auth.updateUser({ password });
    if (error) throw error;
    useProfile.setState({ recovering: false });
    onDone?.();
  });
  return (
    <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <p className="text-muted">{t('Choose a new password.')}</p>
      <Password fresh value={password} onChange={setPassword} />
      <button className="btn-main" disabled={busy}>{t('Save password')}</button>
      {shown}
    </form>
  );
}

export function SignedIn({ email }: { email: string }) {
  const signOut = useProfile((s) => s.signOut);
  const [open, setOpen] = useState<'password' | 'delete' | null>(null);
  const { busy, run, shown } = useJob();
  const remove = () => run(async () => {
    await callMatch({ op: 'delete_account' });
    await signOut();
  }, (e) => (e as Error).message);
  return (
    <div>
      <p className="mb-3 text-muted">{email ? t('Logged in as {0}', email) : t('Logged in')}</p>
      {open === 'password' ? <NewPassword onDone={() => setOpen(null)} /> : open === 'delete' ? (
        <>
          <p>{t('Delete your account, coins, rating, friends and match history? This can\'t be undone.')}</p>
          <div className="mt-3 flex gap-2">
            <button className="btn-line" onClick={() => setOpen(null)}>{t('Keep account')}</button>
            <button className="btn-line !text-crimson" disabled={busy} onClick={remove}>{t('Delete account')}</button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button className="btn-line" onClick={() => void signOut()}>{t('Log out')}</button>
          <button className="btn-quiet" onClick={() => setOpen('password')}>{t('Change password')}</button>
          <button className="btn-quiet" onClick={() => setOpen('delete')}>{t('Delete account')}</button>
        </div>
      )}
      {shown}
    </div>
  );
}

/** Guests have data on the server too, so they can delete it without making an account first. */
export function DeleteGuest() {
  const signOut = useProfile((s) => s.signOut);
  const [sure, setSure] = useState(false);
  const { busy, run, shown } = useJob();
  const remove = () => run(async () => { await callMatch({ op: 'delete_account' }); await signOut(); }, (e) => (e as Error).message);
  return (
    <div className="mt-3">
      {sure ? <><p>{t('Delete your guest coins, level, friends and match history? This can\'t be undone.')}</p><div className="mt-2 flex gap-2"><button className="btn-line" onClick={() => setSure(false)}>{t('Keep them')}</button><button className="btn-line !text-crimson" disabled={busy} onClick={remove}>{t('Delete')}</button></div></>
        : <button className="btn-quiet -ms-3" onClick={() => setSure(true)}>{t('Delete my guest data')}</button>}
      {shown}
    </div>
  );
}

const TITLES = { register: 'Create account', login: 'Log in', forgot: 'Email me a link' };

export function SignIn({ name }: { name: string }) {
  const [mode, setMode] = useState<keyof typeof TITLES>('register');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [others, setOthers] = useState<Provider[]>([]);
  const { busy, run, shown, clear } = useJob();
  useEffect(() => { void providers().then(setOthers); }, []);

  const submit = () => run(async () => {
    const { auth } = supabase!;
    if (mode === 'forgot') {
      const { error } = await auth.resetPasswordForEmail(email, { redirectTo: returnTo });
      if (error) throw error;
      return t('If that email has an account, a link is on its way. Open it on this device.');
    }
    if (mode === 'login') {
      const { error } = await auth.signInWithPassword({ email, password });
      if (error) throw error;
      return;
    }
    if (!(await register(email, password, name))) return t('Check your email for a confirmation link, then log in.');
    await useProfile.getState().refreshAccount();
  });
  const go = (to: typeof mode) => { setMode(to); clear(); };

  return (
    <div>
      <p className="mb-4 text-muted">{mode === 'forgot' ? t('We\'ll email you a link to choose a new password.') : t('With an account you can play ranked and keep your progress on every device.')}</p>
      <div className="choice mb-4 flex" role="radiogroup" aria-label={t('Account')}>
        {(['register', 'login'] as const).map((m) => <button key={m} role="radio" aria-checked={mode === m} onClick={() => go(m)}>{m === 'register' ? t('Register') : t('Log in')}</button>)}
      </div>
      <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <input className="field" type="email" required autoComplete="email" autoCapitalize="none" aria-label={t('Email')} placeholder={t('Email')} value={email} onChange={(e) => setEmail(e.target.value)} />
        {mode !== 'forgot' && <Password fresh={mode === 'register'} value={password} onChange={setPassword} />}
        <button className="btn-main" disabled={busy}>{t(TITLES[mode])}</button>
      </form>
      {mode === 'login' && <button className="btn-quiet mt-1 -ms-3" onClick={() => go('forgot')}>{t('Forgot your password?')}</button>}
      {shown}
      {others.length > 0 && mode !== 'forgot' && (
        <div className="mt-4 flex gap-2">
          {others.map((p) => <button key={p} className="btn-line flex-1" disabled={busy} onClick={() => run(() => signInWith(p))}>{p === 'apple' ? t('Continue with Apple') : t('Continue with Google')}</button>)}
        </div>
      )}
    </div>
  );
}

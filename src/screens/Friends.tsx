import { useEffect, useState } from 'react';
import { t } from '@/lib/i18n';
import { levelAt } from '@engine';
import type { Invite } from '@/App';
import { avatarSrc } from '@/game/decks';
import { callMatch, supabase, type Friend } from '@/lib/backend';
import { useProfile } from '@/store/profile';
import { Tier } from '@/ui/Progress';
import { Sheet } from '@/ui/Sheet';

export function Friends({ onBack, onInvite }: { onBack: () => void; onInvite: (invite: Invite) => void }) {
  const wallet = useProfile((s) => s.wallet);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(true);
  const [removing, setRemoving] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const run = async (job: () => Promise<string | void>) => {
    setBusy(true);
    setNote(null);
    try {
      const text = await job();
      await useProfile.getState().refreshWallet();
      if (text) setNote({ text });
    } catch (e) {
      setNote({ text: (e as Error).message, bad: true });
    }
    setBusy(false);
  };
  useEffect(() => { if (supabase) void run(() => useProfile.getState().connect()); }, []);

  const add = () => run(async () => {
    const { name } = await callMatch<{ name: string }>({ op: 'befriend', code });
    setCode('');
    return t('Request sent to {0}.', name);
  });
  const answer = (f: Friend, yes: boolean) => run(async () => { setRemoving(null); await callMatch({ op: 'answer', id: f.id, yes }); });
  const share = () => {
    const text = t('Add me on Midpoint. My friend code is {0}', wallet!.friendCode);
    if ('share' in navigator) void navigator.share({ text }).catch(() => {});
    else void (navigator as Navigator).clipboard.writeText(wallet!.friendCode).then(() => setNote({ text: t('Code copied.') }), () => {});
  };

  if (!supabase) return <Sheet title={t('Friends')} onBack={onBack}><p className="text-muted">{t('Friends need an online build of the game.')}</p></Sheet>;
  const { friends } = wallet?.social ?? { friends: [] };
  return (
    <Sheet title={t('Friends')} onBack={onBack}>
      {wallet && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex-1"><p className="text-muted">{t('Your friend code')}</p><p className="text-3xl font-medium tracking-wider text-glow select-text" data-code>{wallet.friendCode}</p></div>
          <button className="btn-line" onClick={share}>{'share' in navigator ? t('Share code') : t('Copy code')}</button>
        </div>
      )}
      <form className="mt-6 flex gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <input className="field tracking-wider uppercase placeholder:normal-case placeholder:tracking-normal" aria-label={t('Friend code')} placeholder={t('A friend\'s code')} autoComplete="off" autoCapitalize="characters" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.trim())} />
        <button className="btn-line" disabled={busy || code.length !== 8}>{t('Add friend')}</button>
      </form>
      {note && <p role={note.bad ? 'alert' : 'status'} className={`mt-3 ${note.bad ? 'text-crimson' : 'text-glow'}`}>{note.text}</p>}

      <ul className="mt-6">
        {friends.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-3 border-t border-line py-3">
            <span className="relative"><img src={avatarSrc(f.avatar)} alt="" draggable={false} className="face" />{f.state === 'friend' && f.online && <i className="online" />}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-lg">{f.name}</span>
              <span className="block text-sm text-muted">{f.state === 'asks' ? t('Wants to be your friend') : f.state === 'asked' ? t('Hasn\'t answered yet') : <>{f.online ? t('Online') : t('Offline')}, {t('Level {0}', levelAt(f.xp))}, <Tier elo={f.elo} /></>}</span>
            </span>
            {f.state === 'asks' ? (
              <span className="flex"><button className="btn-quiet" disabled={busy} onClick={() => answer(f, false)}>{t('No')}</button><button className="btn-main" disabled={busy} onClick={() => answer(f, true)}>{t('Accept')}</button></span>
            ) : removing === f.id ? (
              <span className="flex"><button className="btn-quiet" onClick={() => setRemoving(null)}>{t('Keep')}</button><button className="btn-line !text-crimson" disabled={busy} onClick={() => answer(f, false)}>{t('Remove')}</button></span>
            ) : (
              <span className="flex">
                <button className="btn-quiet" aria-label={t('Remove {0}', f.name)} onClick={() => setRemoving(f.id)}>{t('Remove')}</button>
                {f.state === 'friend' && <button className="btn-main" onClick={() => onInvite({ friend: { id: f.id, name: f.name } })}>{t('Invite')}</button>}
              </span>
            )}
          </li>
        ))}
      </ul>
      {friends.length === 0 && !busy && <p className="text-muted">{t('Nobody here yet. Share your code, or add someone after you play them.')}</p>}
    </Sheet>
  );
}

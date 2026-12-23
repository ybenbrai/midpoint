import { useEffect, useState } from 'react';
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
    return `Request sent to ${name}.`;
  });
  const answer = (f: Friend, yes: boolean) => run(async () => { setRemoving(null); await callMatch({ op: 'answer', id: f.id, yes }); });
  const share = () => {
    const text = `Add me on Midpoint. My friend code is ${wallet!.friendCode}`;
    if ('share' in navigator) void navigator.share({ text }).catch(() => {});
    else void (navigator as Navigator).clipboard.writeText(wallet!.friendCode).then(() => setNote({ text: 'Code copied.' }), () => {});
  };

  if (!supabase) return <Sheet title="Friends" onBack={onBack}><p className="text-muted">Friends need an online build of the game.</p></Sheet>;
  const { friends } = wallet?.social ?? { friends: [] };
  return (
    <Sheet title="Friends" onBack={onBack}>
      {wallet && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex-1"><p className="text-muted">Your friend code</p><p className="text-3xl font-medium tracking-wider text-glow select-text" data-code>{wallet.friendCode}</p></div>
          <button className="btn-line" onClick={share}>{'share' in navigator ? 'Share code' : 'Copy code'}</button>
        </div>
      )}
      <form className="mt-6 flex gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <input className="field tracking-wider uppercase placeholder:normal-case placeholder:tracking-normal" aria-label="Friend code" placeholder="A friend's code" autoComplete="off" autoCapitalize="characters" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.trim())} />
        <button className="btn-line" disabled={busy || code.length !== 8}>Add friend</button>
      </form>
      {note && <p role={note.bad ? 'alert' : 'status'} className={`mt-3 ${note.bad ? 'text-crimson' : 'text-glow'}`}>{note.text}</p>}

      <ul className="mt-6">
        {friends.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-3 border-t border-line py-3">
            <span className="relative"><img src={avatarSrc(f.avatar)} alt="" draggable={false} className="face" />{f.state === 'friend' && f.online && <i className="online" />}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-lg">{f.name}</span>
              <span className="block text-sm text-muted">{f.state === 'asks' ? 'Wants to be your friend' : f.state === 'asked' ? 'Hasn\'t answered yet' : <>{f.online ? 'Online' : 'Offline'}, level {levelAt(f.xp)}, <Tier elo={f.elo} /></>}</span>
            </span>
            {f.state === 'asks' ? (
              <span className="flex"><button className="btn-quiet" disabled={busy} onClick={() => answer(f, false)}>No</button><button className="btn-main" disabled={busy} onClick={() => answer(f, true)}>Accept</button></span>
            ) : removing === f.id ? (
              <span className="flex"><button className="btn-quiet" onClick={() => setRemoving(null)}>Keep</button><button className="btn-line !text-crimson" disabled={busy} onClick={() => answer(f, false)}>Remove</button></span>
            ) : (
              <span className="flex">
                <button className="btn-quiet" aria-label={`Remove ${f.name}`} onClick={() => setRemoving(f.id)}>Remove</button>
                {f.state === 'friend' && <button className="btn-main" onClick={() => onInvite({ friend: { id: f.id, name: f.name } })}>Invite</button>}
              </span>
            )}
          </li>
        ))}
      </ul>
      {friends.length === 0 && !busy && <p className="text-muted">Nobody here yet. Share your code, or add someone after you play them.</p>}
    </Sheet>
  );
}

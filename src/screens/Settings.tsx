import { useState, type ReactNode } from 'react';
import { LANGUAGES, t, useLang } from '@/lib/i18n';
import type { Card } from '@engine';
import type { Screen } from '@/App';
import { canVibrate } from '@/lib/haptics';
import { AVATARS, DECKS, DeckProvider, avatarSrc, deckOf } from '@/game/decks';
import { COLUMNS, PALETTES, isLocked } from '@/game/flames';
import { MATCH_TABLE, NUMBERS, markerFire, NumbersProvider, numbersFor } from '@/game/numbers';
import { TABLES } from '@/game/tables';
import { avatarOpensAt, opensAt } from '@/game/unlocks';
import { PIECES } from '@/lib/pieces';
import { CARD_BACKS, MATCH_DECK, statsOf, useLevel, useProfile } from '@/store/profile';
import { CardBack, CardFace } from '@/ui/Card';
import { Fire } from '@/ui/Fire';
import { Star } from '@/ui/Track';
import { Sheet } from '@/ui/Sheet';

const SAMPLE: Card[] = [{ id: 1, rank: 7, suit: 0 }, { id: 2, rank: 12, suit: 3 }, { id: 3, rank: 0, suit: 0 }];

export function Settings({ onBack, go }: { onBack: () => void; go: (s: Screen) => void }) {
  const { name, avatar, deck, tabletop, numbers, flame, cardBack, sound, music, piece, musicVolume, fire, vibration, tips, history, emotes, update } = useProfile();
  const [draft, setDraft] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const stats = statsOf(history);
  const lang = useLang((s) => s.lang);
  const level = useLevel();
  /** What is already in use stays available, whatever the level. */
  const shut = (at: number, chosen: boolean) => !chosen && level < at;
  const saveName = () => {
    if (draft?.trim()) update({ name: draft.trim().slice(0, 20) });
    setDraft(null);
  };
  return (
    <Sheet title={t('Settings')} onBack={onBack}>
      <div className="flex items-end gap-4">
        <button className="avatar h-24 w-24 shrink-0" aria-expanded={picking} aria-label={t('Change avatar')} onClick={() => setPicking(!picking)}>
          <img src={avatarSrc(avatar)} alt="" draggable={false} />
          <span className="avatar-edit">{picking ? t('Close') : t('Change')}</span>
        </button>
        <div className="min-w-0 flex-1">
          <label htmlFor="name" className="mb-2 block text-muted">{t('Display name')}</label>
          <input
            id="name" className="field" maxLength={20} value={draft ?? name}
            onChange={(e) => setDraft(e.target.value)} onBlur={saveName}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </div>
      </div>
      {picking && (
        <div role="radiogroup" aria-label={t('Avatar')} className="mt-4 grid grid-cols-5 gap-2 sm:grid-cols-8">
          {AVATARS.map((a) => (
            <button key={a.id} role="radio" aria-checked={avatar === a.id} aria-label={a.name} disabled={shut(avatarOpensAt(a.id), avatar === a.id)} className="avatar aspect-square" onClick={() => update({ avatar: a.id })}>
              <img src={a.src} alt="" loading="lazy" draggable={false} />
              {shut(avatarOpensAt(a.id), avatar === a.id) && <Lock at={avatarOpensAt(a.id)} />}
            </button>
          ))}
        </div>
      )}

      <Heading>{t('Language')}</Heading>
      <div role="radiogroup" aria-label={t('Language')} className="flex flex-wrap gap-2">
        {LANGUAGES.map((l) => <button key={l.id} role="radio" lang={l.id} aria-checked={lang === l.id} className="deck-option !block !px-4 !py-2.5" onClick={() => update({ lang: l.id })}>{l.name}</button>)}
      </div>

      <Heading>{t('Cards')}</Heading>
      <p className="-mt-1 mb-3 text-muted">{t('Used against the House and in rooms you create. When you join someone else\'s room, you play with their cards and numbers. Online, the venue decides the table.')}</p>
      <div role="radiogroup" aria-label={t('Cards')} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {DECKS.map((d) => (
          <button key={d.id} role="radio" aria-checked={deck === d.id} aria-label={d.name} disabled={shut(opensAt('deck', d.id), deck === d.id)} className="deck-option" onClick={() => update({ deck: d.id })}>
            <DeckProvider value={d.id}>
              <span className="deck-fan">{SAMPLE.map((c) => <span key={c.id}><CardFace card={c} /></span>)}</span>
            </DeckProvider>
            <span className="font-medium">{d.name}</span>{shut(opensAt('deck', d.id), deck === d.id) && <Lock at={opensAt('deck', d.id)} />}
          </button>
        ))}
      </div>

      <Heading>{t('Table')}</Heading>
      <div role="radiogroup" aria-label={t('Table')} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {TABLES.map((d) => (
          <button key={d.id} role="radio" aria-checked={tabletop === d.id} aria-label={d.name} disabled={shut(opensAt('table', d.id), tabletop === d.id)} className="deck-option table-option" onClick={() => update({ tabletop: d.id })}>
            <img src={d.small} alt="" loading="lazy" draggable={false} />
            <span className="font-medium">{d.name}</span>{shut(opensAt('table', d.id), tabletop === d.id) && <Lock at={opensAt('table', d.id)} />}
          </button>
        ))}
      </div>

      <Heading>{t('Numbers')}</Heading>
      <div role="radiogroup" aria-label={t('Numbers')} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[{ id: MATCH_TABLE, name: t('Match table') }, ...NUMBERS].map((n) => (
          <button key={n.id} role="radio" aria-checked={numbers === n.id} aria-label={n.name} disabled={shut(opensAt('numbers', n.id), numbers === n.id)} className="deck-option" onClick={() => update({ numbers: n.id })}>
            <NumbersProvider value={numbersFor(n.id, tabletop)}>
              <span className="number-row">{[1, 7, 13].map((rank) => <span key={rank} className="slot"><Star rank={rank} lit={false} /></span>)}</span>
            </NumbersProvider>
            <span className="font-medium">{n.name}</span>{shut(opensAt('numbers', n.id), numbers === n.id) && <Lock at={opensAt('numbers', n.id)} />}
          </button>
        ))}
      </div>

      <Heading>{t('Flames')}</Heading>
      <p className="-mt-1 mb-3 text-muted">{t('Burns around your cards, your picture and the open slots. Your opponent sees it around your picture.')}</p>
      <div className="flame-preview" aria-hidden>
        <DeckProvider value={deck}><div className="relative w-20 aspect-[5/7.8]"><Fire /><CardFace card={SAMPLE[1]!} /></div></DeckProvider>
        <NumbersProvider value={numbersFor(numbers, tabletop)}><div className="slot"><Fire kind={markerFire(numbersFor(numbers, tabletop))} /><Star rank={7} lit /></div></NumbersProvider>
      </div>
      <FlamePalette flame={flame} onPick={(color) => update({ flame: color })} />

      <Heading>{t('Card back')}</Heading>
      <div role="radiogroup" aria-label={t('Card back')} className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        {[{ id: MATCH_DECK, name: t('Match cards'), goal: '', unlocked: () => true }, ...CARD_BACKS].map((b) => {
          const open = b.unlocked(stats);
          const chosen = cardBack === b.id;
          return (
            <button key={b.id} role="radio" disabled={!open} aria-checked={chosen} onClick={() => update({ cardBack: b.id })} className="grid grid-cols-1 content-start text-start leading-tight hyphens-auto break-words">
              <div className={`aspect-[5/7] w-full rounded-[6%] ${chosen ? 'ring-2 ring-glow ring-offset-4 ring-offset-felt' : ''} ${open ? '' : 'opacity-30'}`}>
                <CardBack design={b.id} deck={deckOf(deck)} />
              </div>
              <div className="mt-3 font-medium">{t(b.name)}</div>
              <div className="text-sm text-muted">{chosen ? t('In use') : open ? '' : t(b.goal)}</div>
            </button>
          );
        })}
      </div>

      <Heading>{t('Music')}</Heading>
      <Switch label={t('Music')} on={music} onChange={(v) => update({ music: v })} />
      <label className="switch" style={{ opacity: music ? 1 : 0.45 }}>
        <span>{t('Volume')}</span>
        <input
          type="range" min={0} max={100} value={Math.round(musicVolume * 100)} disabled={!music} aria-label={t('Music volume')} className="slider"
          onChange={(e) => update({ musicVolume: Number(e.target.value) / 100 })}
        />
      </label>
      <div role="radiogroup" aria-label={t('Music')} className="mt-1 grid gap-3 sm:grid-cols-2">
        {PIECES.map((p) => (
          <button key={p.id} role="radio" aria-checked={piece === p.id} aria-label={p.name} className="deck-option piece-option" onClick={() => update({ piece: p.id, music: true })}>
            <span className="font-medium">{p.name}</span><span className="text-sm text-muted">{t(p.mood)}</span>
          </button>
        ))}
      </div>

      <Heading>{t('Sound and effects')}</Heading>
      <Switch label={t('Sound effects')} on={sound} onChange={(v) => update({ sound: v })} />
      <Switch label={t('Live fire')} note={t('Turn off for a steady glow on slower devices')} on={fire} onChange={(v) => update({ fire: v })} />
      {canVibrate && <Switch label={t('Vibration')} on={vibration} onChange={(v) => update({ vibration: v })} />}

      <Switch label={t('Emotes')} note={t('Show the short reactions other players send')} on={emotes} onChange={(v) => update({ emotes: v })} />

      <Heading>{t('Help and information')}</Heading>
      <div className="-ms-3 flex flex-wrap">
        {tips.length > 0 && <button className="btn-quiet" onClick={() => update({ tips: [] })}>{t('Show the first-match tips again')}</button>}
        <button className="btn-quiet" onClick={() => go('privacy')}>{t('Privacy')}</button>
        <button className="btn-quiet" onClick={() => go('terms')}>{t('Terms')}</button>
      </div>
      <p className="mt-2 text-sm text-muted">{t('Midpoint {0}. Coins are play money: they can\'t be bought, sold or cashed out.', __VERSION__)}</p>
    </Sheet>
  );
}

function FlamePalette({ flame, onPick }: { flame: string; onPick: (color: string) => void }) {
  const level = useLevel();
  const [open, setOpen] = useState(() => PALETTES.find((p) => p.swatches.some((s) => s.color === flame)) ?? PALETTES[0]!);
  return (
    <>
      <div role="tablist" aria-label={t('Palettes')} className="palette-tabs mb-3">
        {PALETTES.map((p) => <button key={p.id} role="tab" aria-selected={p === open} onClick={() => setOpen(p)}>{p.name}</button>)}
      </div>
      {level < opensAt('flames', open.id) && <p className="mb-3 text-glow">{t('Opens at level {0}', opensAt('flames', open.id))}</p>}
      <div role="radiogroup" aria-label={t('Flame colour')} className="palette" style={{ gridTemplateColumns: `repeat(${COLUMNS}, 1fr)` }}>
        {open.swatches.map((s) => {
          const locked = isLocked(open, s) || (level < opensAt('flames', open.id) && s.color !== flame);
          return (
            <button
              key={s.name} role="radio" aria-checked={s.color === flame} aria-label={locked ? t('{0}, locked', s.name) : s.name} disabled={locked}
              className="swatch" style={{ background: s.color }} onClick={() => onPick(s.color)}
            >
              {locked && <svg viewBox="0 0 16 16" width="14" fill="#fff" aria-hidden><path d="M4 7V5a4 4 0 0 1 8 0v2h1v7H3V7Zm2 0h4V5a2 2 0 0 0-4 0Z" /></svg>}
            </button>
          );
        })}
      </div>
    </>
  );
}

const Lock = ({ at }: { at: number }) => <span className="needs">{t('Level {0}', at)}</span>;
const Heading = ({ children }: { children: ReactNode }) => <h2 className="mt-8 mb-3 text-xl font-medium">{children}</h2>;

function Switch({ label, note, on, onChange }: { label: string; note?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} className="switch" onClick={() => onChange(!on)}>
      <span className="text-start">{label}{note && <span className="block text-sm text-muted">{note}</span>}</span>
      <span className="switch-track" aria-hidden />
    </button>
  );
}

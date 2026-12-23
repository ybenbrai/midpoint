import { VENUES, type Venue } from '@engine';
import { locale, t } from '@/lib/i18n';
import { tableOf } from '@/game/tables';
import { useProfile } from '@/store/profile';
import { Coin, brief } from './Hud';

/** The places to play online. A venue opens once the balance covers its entry. */
export function Venues({ disabled = false, onPick }: { disabled?: boolean; onPick: (venue: Venue) => void }) {
  const coins = useProfile((s) => s.coins);
  return (
    <>
      <p className="mb-3 flex items-center text-muted">{t('You have')}<Coin /><b className="text-ivory tabular-nums">{coins.toLocaleString(locale())}</b></p>
      <div className="grid gap-3 sm:grid-cols-2">
        {VENUES.map((v) => {
          const open = coins >= v.entry;
          return (
            <button
              key={v.id} className="venue" disabled={!open || disabled} onClick={() => onPick(v)}
              aria-label={open ? t('{0}, entry {1}, winner takes {2}', v.name, v.entry.toLocaleString(locale()), (v.entry * 2).toLocaleString(locale())) : t('{0}, needs {1} coins', v.name, v.entry.toLocaleString(locale()))}
            >
              <img src={tableOf(v.id).small} alt="" loading="lazy" draggable={false} />
              <span className="venue-name">{v.name}</span>
              <span className="flex flex-wrap items-center justify-between gap-x-1">
                {open ? <><span>{t('Entry')}<Coin />{brief(v.entry)}</span><b className="text-glow">{t('Win')}<Coin />{brief(v.entry * 2)}</b></>
                  : <span className="text-muted">{t('Opens at')}<Coin />{brief(v.entry)}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

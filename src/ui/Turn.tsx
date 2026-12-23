import { t } from '@/lib/i18n';
import { canFill, toggleFull } from '@/lib/screen';
import { Logo } from './Hud';

/** Covers the game while a phone or tablet is held upright. The styles decide when, and the game goes on underneath. */
export const Turn = () => (
  <div className="turn" role="alert">
    <Logo />
    <svg viewBox="0 0 100 100" className="turn-phone" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden>
      <rect x="29" y="10" width="42" height="80" rx="7" /><path d="M44 17H56" strokeLinecap="round" /><path d="M50 40 57 50 50 60 43 50Z" fill="currentColor" />
    </svg>
    <p className="text-2xl font-medium">{t('Turn your phone')}</p>
    <p className="text-muted">{t('Midpoint is played sideways.')}</p>
    {canFill && <button className="btn-main mt-2" onClick={() => void toggleFull().catch(() => {})}>{t('Play in full screen')}</button>}
  </div>
);

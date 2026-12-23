import type { ReactNode } from 'react';
import { t } from '@/lib/i18n';

/** Shared frame for every screen that isn't the table. */
export function Sheet({ title, onBack, aside, children }: { title: string; onBack: () => void; /** Next to the title. */ aside?: ReactNode; children: ReactNode }) {
  return (
    <main className="backdrop screen overflow-y-auto">
      <div className="sheet mx-auto max-w-lg pb-8">
        <header className="mb-6 flex items-center gap-1">
          <button className="btn-quiet -ms-3" onClick={onBack} aria-label={t('Back')}>
            <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M13 3 6 10l7 7" /></svg>
          </button>
          <h1 className="title title-left">{title}</h1>
          {aside}
        </header>
        <div className="min-w-0">{children}</div>
      </div>
    </main>
  );
}

import { Component, type ReactNode } from 'react';
import { t } from '@/lib/i18n';

/** Shown instead of a blank screen if something breaks. Saved games and profiles are kept. */
export class Crash extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="backdrop screen grid place-items-center text-center">
        <div role="alert">
          <h1 className="title">{t('SOMETHING BROKE')}</h1>
          <p className="my-4 text-muted">{t('Your profile and match are saved.')}</p>
          <button className="btn-main" onClick={() => window.location.reload()}>{t('Restart the game')}</button>
        </div>
      </main>
    );
  }
}

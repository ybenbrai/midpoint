import { Component, type ReactNode } from 'react';

/** Shown instead of a blank screen if something breaks. Saved games and profiles are kept. */
export class Crash extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="backdrop screen grid place-items-center text-center">
        <div role="alert">
          <h1 className="title">SOMETHING BROKE</h1>
          <p className="my-4 text-muted">Your profile and match are saved.</p>
          <button className="btn-main" onClick={() => window.location.reload()}>Restart the game</button>
        </div>
      </main>
    );
  }
}

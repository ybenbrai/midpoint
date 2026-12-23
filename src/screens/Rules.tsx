import type { ReactNode } from 'react';
import { t } from '@/lib/i18n';
import type { Card, Suit } from '@engine';
import { CardFace } from '@/ui/Card';
import { Logo } from '@/ui/Hud';
import { Star } from '@/ui/Track';

const card = (rank: number, suit: Suit): Card => ({ id: -rank, rank, suit });

/** A close-up of the real table, built from the same pieces as the game. */
function Demo({ first, placed, held, lit, over, far }: {
  first: number; placed: Record<number, Card>; held: Card; lit?: number; over: number; far: Card[];
}) {
  return (
    <div className="demo" dir="ltr" aria-hidden>
      <div className="demo-far">{far.map((c, i) => <div key={i}><CardFace card={c} /></div>)}</div>
      <div className="demo-track">
        {Array.from({ length: 5 }, (_, i) => first + i).map((rank) => (
          <div key={rank} className="slot">
            <Star rank={rank} lit={lit === rank} />
            {placed[rank] && <div className="slot-card"><CardFace card={placed[rank]} /></div>}
          </div>
        ))}
      </div>
      <div className="demo-held" style={{ left: `${50 + (over - first - 2) * 27}%` }}><CardFace card={held} /></div>
      <svg viewBox="0 0 100 100" className="absolute inset-0" fill="none" stroke="#c9a94f" strokeWidth=".5">
        <path d="M2 14V2H14M86 2H98V14M98 86V98H86M14 98H2V86" /><path d="M14 2H34M66 2H86M14 98H34M66 98H86" opacity=".5" />
      </svg>
    </div>
  );
}

function Panel({ demo, children }: { demo: ReactNode; children: ReactNode }) {
  return <section className="grid content-start gap-3">{demo}{children}</section>;
}

export function Rules({ onBack }: { onBack: () => void }) {
  return (
    <main className="backdrop screen overflow-y-auto">
      <header className="relative flex items-center justify-center border-b border-line pb-3">
        <button className="link absolute left-0" onClick={onBack} aria-label={t('Back')}>{t('BACK')}</button>
        <h1 aria-label={t('How to play')}><Logo /></h1>
      </header>
      <div className="mx-auto grid max-w-5xl gap-8 py-8 sm:grid-cols-3 sm:gap-6 lg:gap-16">
        <Panel demo={<Demo first={6} placed={{}} held={card(9, 2)} over={8.7} far={[card(0, 0), card(5, 1), card(12, 0)]} />}>
          <p>{t('Play a card on the slot that matches it. You score, then draw back up to four.')}</p>
          <p>{t('Hands are open, so watch what your opponent could play next.')}</p>
        </Panel>
        <Panel demo={<Demo first={6} placed={{ 6: card(6, 1), 10: card(10, 1) }} held={card(8, 0)} lit={8} over={8.2} far={[card(4, 1), card(8, 2), card(2, 3)]} />}>
          <dl className="grid gap-3">
            <div><dt>{t('Not between two cards')}</dt><dd>{t('2 points')}</dd></div>
            <div><dt>{t('Between two cards, off centre')}</dt><dd>{t('4 points')}</dd></div>
            <div><dt>{t('Exactly halfway between two cards')}</dt><dd>{t('7 points, a midpoint')}</dd></div>
          </dl>
          <p>{t('Slots that would score a midpoint light up.')}</p>
        </Panel>
        <Panel demo={<Demo first={5} placed={{ 6: card(6, 3), 7: card(0, 0), 8: card(8, 0) }} held={card(7, 2)} over={7} far={[card(4, 2), card(2, 3), card(5, 3)]} />}>
          <p>{t('Jokers fit any open slot.')}</p>
          <p>{t('The matching card can take a Joker off the table. Your opponent gets the first chance at yours. If they pass it up, you can take it back on your next turn. It scores nothing, but the Joker is yours.')}</p>
        </Panel>
      </div>
      <div className="mx-auto grid max-w-5xl gap-6 border-t border-line py-6 sm:grid-cols-2 lg:gap-16">
        <p><b>{t('Trading.')}</b>{' '}{t('Swap one card for 1 point and keep your turn. The point comes off your score, so you can trade as long as you have points, but the card you draw can\'t be traded again until your next turn. Or trade your whole hand for free and end your turn.')}</p>
        <p><b>{t('Winning.')}</b>{' '}{t('When all 13 slots are full, the higher score wins. Ties go to whoever has more midpoints, then to Sudden Death on a new board, where the first midpoint wins.')}</p>
      </div>
    </main>
  );
}

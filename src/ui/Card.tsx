import { t } from '@/lib/i18n';
import type { Card as CardModel, Suit } from '@engine';
import { DEFAULT_DECK, cardArt, useDeck, type Deck } from '@/game/decks';

export const rankLabel = (rank: number) => ({ 0: 'Joker', 1: 'A', 11: 'J', 12: 'Q', 13: 'K' })[rank] ?? String(rank);

const BLUE = '#1c7db4';
const RED = '#d3203c';
export const SUITS: Record<Suit, { name: string; color: string }> = {
  0: { name: 'Blooms', color: BLUE },
  1: { name: 'Cores', color: BLUE },
  2: { name: 'Moons', color: RED },
  3: { name: 'Suns', color: RED },
};

export const cardName = (c: CardModel) => (c.rank === 0 ? t('Joker') : t('{0} of {1}', rankLabel(c.rank), t(SUITS[c.suit].name)));

const spin = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + (360 / n) * i);

export function SuitIcon({ suit, className }: { suit: Suit; className?: string }) {
  return (
    <svg viewBox="-12 -12 24 24" className={className} fill="currentColor" aria-hidden>
      {suit === 0 && (
        // Seven blades opening from a short stem
        <>
          {[-102, -66, -32, 0, 32, 66, 102].map((a, i) => (
            <path key={a} d={`M0 3-2.3-3.2 0-${[8.6, 10, 11.2, 12.8, 11.2, 10, 8.6][i]} 2.3-3.2Z`} transform={`translate(0 1.4) rotate(${a})`} />
          ))}
          <path d="M-1 3h2l.7 8.4h-3.4Z" />
        </>
      )}
      {suit === 1 && (
        // A quartered ring around a cross
        <>
          {spin(4, 45).map((a) => <path key={a} d="M-6.1-9.6A11.4 11.4 0 0 1 6.1-9.6L4.5-7A8.4 8.4 0 0 0-4.5-7Z" transform={`rotate(${a})`} />)}
          <path d="M-2.7-7.4H2.7V-2.7H7.4V2.7H2.7V7.4H-2.7V2.7H-7.4V-2.7H-2.7Z" />
        </>
      )}
      {suit === 2 && <path d="M-3.6-11.4A11.4 11.4 0 1 1-6.6 9.9 10.6 10.6 0 0 0-3.6-11.4Z" />}
      {suit === 3 && spin(8).map((a, i) => <path key={a} d={`M-3.2 0 0-${i % 2 ? 8.6 : 11.9} 3.2 0Z`} transform={`rotate(${a})`} />)}
    </svg>
  );
}

const NAVY = '#1b2c3a';
const OLIVE = '#99952c';
const PALE = '#e4e3bd';

/** Original court figures: a masked bust, mirrored top to bottom like any playing card. */
function Court({ rank, className }: { rank: number; className?: string }) {
  const half = (
    <>
      {rank === 12 && <path d="M37 27C27 40 33 52 24 66H40ZM63 27C73 40 67 52 76 66H60Z" fill={OLIVE} />}
      <path d="M12 72C15 56 28 51 40 49L50 58 60 49C72 51 85 56 88 72Z" fill={NAVY} />
      <path d="M40 49 50 72 60 49 50 58Z" fill={PALE} />
      <path d="M20 72 32 53 42 72ZM80 72 68 53 58 72Z" fill={OLIVE} />
      <path d="M26 72 33 60 39 72M74 72 67 60 61 72" fill="none" stroke={PALE} strokeWidth="1.6" />
      <path d="M40 24C40 14 60 14 60 24V37L50 50 40 37Z" fill="#fff" stroke={NAVY} strokeWidth="1.6" />
      <path d="M38 27 50 31 62 27 59 35 50 33.5 41 35Z" fill={NAVY} />
      <path d="M50 34v7M46.5 43.5h7" stroke={NAVY} strokeWidth="1.2" />
      {rank === 11 && (
        <>
          <path d="M34 24C36 10 58 6 66 20L62 25 50 20Z" fill={NAVY} />
          <path d="M60 14C68 2 82 2 90 8 80 9 72 14 65 21Z" fill={OLIVE} />
          <path d="M14 14V72M8 20 14 6 20 20 14 26Z" stroke={NAVY} strokeWidth="2" fill={OLIVE} />
        </>
      )}
      {rank === 12 && (
        <>
          <path d="M36 23 32 8 43 15 50 3 57 15 68 8 64 23 50 18Z" fill={OLIVE} stroke={NAVY} strokeWidth="1.4" />
          <circle cx="50" cy="3.5" r="2.6" fill={NAVY} />
          <path d="M86 28V62" stroke={NAVY} strokeWidth="1.8" />
          {spin(6).map((a) => <ellipse key={a} cx="86" cy="15" rx="2.6" ry="6" fill={a % 120 ? NAVY : OLIVE} transform={`rotate(${a} 86 22)`} />)}
        </>
      )}
      {rank === 13 && (
        <>
          <path d="M33 24V6L41 14 50 1 59 14 67 6V24L50 19Z" fill={NAVY} />
          <path d="M33 24 50 19 67 24V19L50 14 33 19Z" fill={OLIVE} />
          <path d="M42 39 50 62 58 39 50 45Z" fill={NAVY} />
          <path d="M84 72 90 10 93 5 95 11 91 72ZM80 58 98 60" fill={OLIVE} stroke={NAVY} strokeWidth="1.8" />
        </>
      )}
      {rank === 0 && (
        <>
          <path d="M39 26C34 12 24 8 12 20 14 4 36 0 50 16 64 0 86 4 88 20 76 8 66 12 61 26L50 21Z" fill={NAVY} />
          <path d="M50 16C64 0 86 4 88 20 76 8 66 12 61 26L50 21Z" fill={OLIVE} />
          <circle cx="12" cy="23" r="4" fill={OLIVE} stroke={NAVY} strokeWidth="1.4" /><circle cx="88" cy="23" r="4" fill={NAVY} />
          <path d="M44 41Q50 47 56 41" fill="none" stroke={RED} strokeWidth="1.8" />
          <path d="M26 72 50 58 74 72" fill={PALE} stroke={NAVY} strokeWidth="1.4" />
        </>
      )}
    </>
  );
  return (
    <svg viewBox="0 0 100 144" className={className} aria-hidden>
      {half}
      <g transform="rotate(180 50 72)">{half}</g>
      <path d="M12 72H88" stroke={PALE} strokeWidth="1.6" />
    </svg>
  );
}

function Corner({ card, flipped }: { card: CardModel; flipped?: boolean }) {
  return (
    <span className={`card-corner ${flipped ? 'card-corner-end' : ''}`}>
      {card.rank === 0 ? <span className="card-word">JOKER</span> : <>{rankLabel(card.rank)}<SuitIcon suit={card.suit} /></>}
    </span>
  );
}

/** A card in the current deck. */
export function CardFace({ card }: { card: CardModel }) {
  const deck = useDeck();
  if (deck.id === DEFAULT_DECK) return <ClassicFace card={card} />;
  return (
    <div className="card card-art h-full w-full" style={{ '--ground': deck.ground } as React.CSSProperties}>
      <img src={cardArt(deck.id, card.rank)} alt="" draggable={false} />
    </div>
  );
}

function ClassicFace({ card }: { card: CardModel }) {
  const court = card.rank === 0 || card.rank > 10;
  return (
    <div
      className="card h-full w-full"
      style={{ '--suit': card.rank === 0 ? NAVY : SUITS[card.suit].color } as React.CSSProperties}
    >
      <Corner card={card} />
      <Corner card={card} flipped />
      {court && <Court rank={card.rank} className={`card-court ${card.rank === 0 ? 'card-court-joker' : ''}`} />}
      {card.rank !== 0 && (
        <div className={`card-pip ${court ? 'card-pip-court' : ''}`}>
          <span>{rankLabel(card.rank)}</span><SuitIcon suit={card.suit} />
        </div>
      )}
    </div>
  );
}

const BACKS: Record<string, { ink: string; ground: string }> = {
  brass: { ink: '#e4e3bd', ground: '#7f7f22' },
  moonlit: { ink: '#c9d4ff', ground: '#2c3a80' },
  bloom: { ink: '#ffd0dc', ground: '#a23457' },
  reactor: { ink: '#c4fff8', ground: '#12707a' },
  house: { ink: '#ffc9cd', ground: '#8c1626' },
};

/** Every back shows the same three marks: left, right, and the exact middle. */
export function CardBack({ design, deck }: { design: string; deck: Deck }) {
  const { ink, ground } = BACKS[design] ?? deck; // 'match' has no colours of its own
  return (
    <svg viewBox="0 0 50 70" preserveAspectRatio="none" className="card-back" aria-hidden>
      <rect width="50" height="70" rx="4" fill="#f3f4f0" />
      <rect x="3" y="3" width="44" height="64" rx="2" fill={ground} />
      <g fill="none" stroke={ink}>
        <rect x="5" y="5" width="40" height="60" rx="1.5" strokeWidth=".6" />
        {[18, 13.5, 9].map((r) => <path key={r} d={`M25 ${35 - r * 1.5}Q${27} ${33} ${25 + r} 35 27 37 25 ${35 + r * 1.5} 23 37 ${25 - r} 35 23 33 25 ${35 - r * 1.5}Z`} strokeWidth=".9" />)}
        <path d="M6 35H44" strokeWidth=".6" />
      </g>
      <circle cx="25" cy="35" r="2.4" fill={ink} />
    </svg>
  );
}

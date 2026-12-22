import { createContext, useContext } from 'react';

export interface Deck {
  id: string;
  name: string;
  /** Colours for the matching card back. */
  ink: string;
  ground: string;
}

/** Files are in public/decks/<id>, cut from the supplied sheets by art/decks.py. */
export const DECKS: Deck[] = [
  { id: 'classic', name: 'Classic', ink: '#e4e3bd', ground: '#1b3a52' },
  { id: 'gilded', name: 'Gilded', ink: '#ffffff', ground: '#14120d' },
  { id: 'wildwood', name: 'Wildwood', ink: '#f6e2a4', ground: '#3b2616' },
  { id: 'pharaoh', name: 'Pharaoh', ink: '#f7dc94', ground: '#14205c' },
  { id: 'frost', name: 'Frostbound', ink: '#1d3a52', ground: '#dcecf5' },
  { id: 'clockwork', name: 'Clockwork', ink: '#4a2712', ground: '#ecd9b0' },
  { id: 'cathedral', name: 'Cathedral', ink: '#f7e7bb', ground: '#0c0b0d' },
  { id: 'jade', name: 'Jade Dynasty', ink: '#f8df9c', ground: '#24453b' },
  { id: 'celestial', name: 'Celestial', ink: '#f6da93', ground: '#0b1a3a' },
  { id: 'neon', name: 'Neon', ink: '#ffffff', ground: '#25203c' },
  { id: 'ember', name: 'Ember', ink: '#ffa04a', ground: '#191615' },
  { id: 'luminary', name: 'Luminary', ink: '#2e2a26', ground: '#efeade' },
];
export const DEFAULT_DECK = 'classic';
/** Unknown ids, for example from a newer version of the app, fall back to Classic. */
export const deckOf = (id: string) => DECKS.find((d) => d.id === id) ?? DECKS[0]!;

export const cardArt = (deck: string, rank: number) => `/decks/${deck}/${rank}.webp`;

/** The deck every card below this point is drawn with. At the table that is the host's. */
const DeckContext = createContext(DEFAULT_DECK);
export const DeckProvider = DeckContext.Provider;
export const useDeck = () => deckOf(useContext(DeckContext));

/** Loads a deck before it is dealt, so cards never flash in blank. */
export function preloadDeck(id: string) {
  if (deckOf(id).id === DEFAULT_DECK) return;
  for (let rank = 0; rank < 14; rank++) new Image().src = cardArt(id, rank);
}

export interface Avatar { id: string; name: string; src: string }

const FACES: [number, string][] = [[11, 'Jack'], [12, 'Queen'], [13, 'King'], [0, 'Joker']];
export const AVATARS: Avatar[] = [
  { id: 'helm', name: 'Bronze helm', src: '/art/mask-you.webp' },
  ...DECKS.slice(1).flatMap((d) => FACES.map(([rank, name]) => ({
    id: `${d.id}-${rank}`, name: `${d.name} ${name}`, src: `/decks/${d.id}/face-${rank}.webp`,
  }))),
];
export const DEFAULT_AVATAR = 'helm';
export const HOUSE_AVATAR = 'house';
export const avatarSrc = (id: string) =>
  id === HOUSE_AVATAR ? '/art/mask-house.webp' : (AVATARS.find((a) => a.id === id) ?? AVATARS[0]!).src;

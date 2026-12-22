import { createContext, useContext } from 'react';

/** The 13 slot markers. Files are in public/numbers/<id>, cut from the supplied sheets by art/slots.py. */
export const NUMBERS = [
  { id: 'starlight', name: 'Starlight' },
  { id: 'ivory', name: 'Ivory' },
  { id: 'sapphire', name: 'Sapphire' },
  { id: 'visor', name: 'Visor' },
  { id: 'console', name: 'Console' },
  { id: 'petal', name: 'Petal' },
  { id: 'vortex', name: 'Vortex' },
  { id: 'crystal', name: 'Crystal' },
  { id: 'cogwork', name: 'Cogwork' },
  { id: 'thorn', name: 'Thorn' },
  { id: 'original', name: 'Original' },
];
/** Slim sets burn like a star. The others are wider and need a fuller flame to show around them. */
export const markerFire = (id: string) => (['starlight', 'ivory', 'sapphire', 'original'].includes(id) ? 'star' : 'gem');

/** Uses the set that suits the table in play. */
export const MATCH_TABLE = 'match';

const SUITS_TABLE: Record<string, string> = {
  crimson: 'starlight', midnight: 'ivory', circuit: 'visor', lotus: 'petal',
  tidewater: 'vortex', brassworks: 'cogwork', dragonbone: 'thorn', hive: 'thorn',
};

/** Unknown ids, for example from a newer version of the app, also match the table. */
export const numbersFor = (id: string, table: string) =>
  NUMBERS.some((n) => n.id === id) ? id : (SUITS_TABLE[table] ?? 'starlight');

export const numberArt = (id: string, rank: number) => `/numbers/${id}/${rank}.webp`;

const NumbersContext = createContext('starlight');
export const NumbersProvider = NumbersContext.Provider;
export const useNumbers = () => useContext(NumbersContext);

export function preloadNumbers(id: string, table: string) {
  const set = numbersFor(id, table);
  if (set !== 'original') for (let rank = 1; rank <= 13; rank++) new Image().src = numberArt(set, rank);
}

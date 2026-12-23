import { t } from '@/lib/i18n';

/** The level each look opens at. Anything not listed is open from the start. */
const LEVELS: Record<'deck' | 'table' | 'numbers' | 'flames', Record<string, number>> = {
  deck: { gilded: 2, frost: 3, wildwood: 4, pharaoh: 5, clockwork: 6, cathedral: 7, jade: 8, celestial: 9, neon: 10, ember: 12, luminary: 14 },
  table: { midnight: 2, lotus: 3, tidewater: 4, brassworks: 6, circuit: 8, hive: 10, dragonbone: 12 },
  numbers: { sapphire: 2, visor: 3, console: 4, petal: 5, vortex: 6, crystal: 7, cogwork: 8, thorn: 9 },
  flames: { vivid: 3, pastel: 6, royal: 10 },
};
export const opensAt = (kind: keyof typeof LEVELS, id: string) => LEVELS[kind][id] ?? 1;
/** Pictures open together with the deck they come from. */
export const avatarOpensAt = (id: string) => opensAt('deck', id.split('-')[0]!);

const NAMES = { deck: '{0} cards', table: '{0} table', numbers: '{0} numbers', flames: '{0} flames' };
export interface Unlock { kind: keyof typeof LEVELS; id: string }
/** What reaching this level gives you. */
export const unlocksAt = (level: number): Unlock[] =>
  (Object.keys(LEVELS) as (keyof typeof LEVELS)[]).flatMap((kind) => Object.entries(LEVELS[kind]).filter(([, l]) => l === level).map(([id]) => ({ kind, id })));
export const unlockName = ({ kind, id }: Unlock) => t(NAMES[kind], `${id[0]!.toUpperCase()}${id.slice(1)}`);
export const opened = (level: number) => unlocksAt(level).map(unlockName);

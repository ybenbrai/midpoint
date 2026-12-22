/** Flame colours. Each player picks one from the palettes in Settings, and the opponent sees it too. */
export const TEAL = '#0acce0';
export const GOLD = '#ff9e1f';
export const RED = '#ff332b';
export const DEFAULT_FLAME = TEAL;

export interface Swatch { color: string; name: string }
export interface Palette { id: string; name: string; swatches: Swatch[] }

const HUES: [string, number][] = [
  ['red', 2], ['orange', 24], ['gold', 44], ['lime', 82], ['green', 142], ['teal', 186], ['blue', 214], ['violet', 264], ['pink', 322], ['silver', 210],
];
export const COLUMNS = HUES.length;

function hex(h: number, s: number, l: number) {
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** One column per hue, one row per shade, light to dark. */
const palette = (name: string, saturation: number, shades: number[], own: Record<string, string> = {}): Palette => ({
  id: name.toLowerCase(), name,
  swatches: shades.flatMap((light, row) => HUES.map(([hue, h]) => ({
    name: `${name} ${hue} ${row + 1}`,
    color: own[`${hue} ${row + 1}`] ?? hex(h, hue === 'silver' ? 0.08 : saturation, light),
  }))),
});

export const PALETTES: Palette[] = [
  palette('Classic', 0.82, [0.8, 0.68, 0.56, 0.46, 0.37], { 'teal 3': TEAL, 'gold 3': GOLD, 'red 3': RED }),
  palette('Vivid', 1, [0.74, 0.65, 0.57, 0.5, 0.42]),
  palette('Pastel', 0.62, [0.91, 0.86, 0.8, 0.74, 0.68]),
  palette('Royal', 0.52, [0.62, 0.53, 0.45, 0.38, 0.31]),
];

/** Premium colours show a lock and can't be picked. Put palette ids or single colours here. */
const PREMIUM: string[] = [];
export const isLocked = (p: Palette, s: Swatch) => PREMIUM.includes(p.id) || PREMIUM.includes(s.color);

/** The other player's flames, always told apart from yours. The House and players who never chose burn red. */
export const theirFlame = (theirs: string | null | undefined, mine: string) => [theirs || RED, RED, TEAL].find((c) => c !== mine)!;

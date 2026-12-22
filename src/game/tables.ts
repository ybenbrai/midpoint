export interface TableDesign { id: string; name: string; src: string; small: string; light: string; shape: number; rail: number }

const design = (id: string, name: string, rail = 0.429, src = `/tables/${id}.webp`, shape = 16 / 9): TableDesign =>
  ({ id, name, src, small: `/tables/${id}-small.webp`, light: `/tables/${id}-light.webp`, shape, rail });

/** `rail` is how far down the picture the middle of the rail is, so the 13 slots always sit on it. Made by art/tables.py. */
export const TABLES: TableDesign[] = [
  design('crimson', 'Crimson', 0.5, '/art/table.webp', 1.6),
  design('midnight', 'Midnight', 0.493),
  design('circuit', 'Circuit'),
  design('lotus', 'Lotus'),
  design('tidewater', 'Tidewater'),
  design('brassworks', 'Brassworks'),
  design('dragonbone', 'Dragonbone'),
  design('hive', 'Hive'),
];
export const DEFAULT_TABLE = 'crimson';
/** Unknown ids, for example from a newer version of the app, fall back to the first table. */
export const tableOf = (id: string) => TABLES.find((t) => t.id === id) ?? TABLES[0]!;

export function preloadTable(id: string) {
  new Image().src = tableOf(id).src;
}

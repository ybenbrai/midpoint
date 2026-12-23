import { expect, it } from 'vitest';
import { VENUES } from '@engine';
import { AVATARS, DECKS } from '@/game/decks';
import { PALETTES } from '@/game/flames';
import { NUMBERS } from '@/game/numbers';
import { TABLES, tableOf } from '@/game/tables';
import { avatarOpensAt, opened, opensAt } from '@/game/unlocks';

it('has a table design for every venue, each dearer than the last', () => {
  expect(VENUES.map((v) => tableOf(v.id).id)).toEqual(VENUES.map((v) => v.id));
  expect(VENUES.every((v, i) => !i || v.entry > VENUES[i - 1]!.entry)).toBe(true);
});

it('opens every look by level 14, and announces each one', () => {
  const at = [
    ...DECKS.map((d) => opensAt('deck', d.id)), ...TABLES.map((t) => opensAt('table', t.id)),
    ...NUMBERS.map((n) => opensAt('numbers', n.id)), ...PALETTES.map((p) => opensAt('flames', p.id)),
  ];
  expect(Math.max(...at)).toBe(14);
  const announced = Array.from({ length: 13 }, (_, i) => opened(i + 2)).flat();
  expect(announced).toHaveLength(at.filter((l) => l > 1).length);
  expect(avatarOpensAt(AVATARS[0]!.id)).toBe(1);
  expect(avatarOpensAt('neon-11')).toBe(opensAt('deck', 'neon'));
});

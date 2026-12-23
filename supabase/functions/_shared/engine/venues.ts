/** Where online matches are played. Both players pay the entry, and the winner takes both. Each id is also the id of the table design. */
export const VENUES = [
  { id: 'crimson', name: 'Crimson Lounge', entry: 500 },
  { id: 'midnight', name: 'Midnight Club', entry: 2_500 },
  { id: 'tidewater', name: 'Tidewater Pier', entry: 10_000 },
  { id: 'lotus', name: 'Lotus Garden', entry: 50_000 },
  { id: 'brassworks', name: 'Brass Foundry', entry: 200_000 },
  { id: 'circuit', name: 'Circuit Hall', entry: 1_000_000 },
  { id: 'hive', name: 'The Hive', entry: 5_000_000 },
  { id: 'dragonbone', name: 'Dragonbone Throne', entry: 25_000_000 },
] as const;
export type Venue = (typeof VENUES)[number];
export const venueOf = (id: string): Venue => VENUES.find((v) => v.id === id) ?? VENUES[0];

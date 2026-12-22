/** The music, recorded by art/music.mjs from the notes in art/score.ts. `seconds` is the length of one loop. */
export const PIECES = [
  { id: 'choir', name: 'Hollow Choir', mood: 'Dark voices in a cathedral', seconds: (24 * 4 * 60) / 60 },
  { id: 'lounge', name: 'High Table', mood: 'Late-night casino lounge', seconds: (24 * 4 * 60) / 84 },
  { id: 'orbit', name: 'Deep Orbit', mood: 'Slow and spacious', seconds: (16 * 4 * 60) / 60 },
  { id: 'clock', name: 'Brass Clock', mood: 'Ticking and curious', seconds: (24 * 4 * 60) / 92 },
  { id: 'stakes', name: 'High Stakes', mood: 'Tense and driving', seconds: (24 * 4 * 60) / 104 },
];
export const DEFAULT_MUSIC = 'choir';
/** Each file starts and ends with this much extra music, so the loop never touches the silence encoders add at the edges. */
export const EDGE = 0.5;

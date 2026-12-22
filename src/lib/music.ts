import { audioContext, onAudioReady } from './audio';
import { EDGE, PIECES } from './pieces';

interface Wish { on: boolean; piece: string; volume: number }

let wish: Wish = { on: false, piece: '', volume: 0 };
let playing: { piece: string; source: AudioBufferSourceNode; gain: GainNode } | null = null;
let loading = '';
/** The last piece played, so switching music back on is instant. Only one is kept, as each takes about 25 MB. */
let kept: { id: string; buffer: AudioBuffer } | null = null;

/** Plays what the player chose. Safe to call as often as anything changes. */
export function setMusic(next: Wish) {
  wish = next;
  void sync();
}

// The ear hears quiet steps better than loud ones.
const loudness = () => wish.volume ** 1.7;

function fade(gain: GainNode, to: number, seconds: number) {
  const { currentTime: now } = gain.context;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(to, now + seconds);
}

function stop() {
  if (!playing) return;
  fade(playing.gain, 0, 0.8);
  playing.source.stop(playing.gain.context.currentTime + 0.9);
  playing = null;
}

async function load(ctx: AudioContext, id: string) {
  if (kept?.id === id) return kept.buffer;
  const file = await fetch(`/music/${id}.m4a`);
  if (!file.ok) throw new Error(`Music file ${id}: ${file.status}`);
  kept = { id, buffer: await ctx.decodeAudioData(await file.arrayBuffer()) };
  return kept.buffer;
}

async function sync() {
  const ctx = audioContext();
  if (!ctx) return; // nothing may play before the first tap, which calls this again
  if (!wish.on || wish.volume === 0) return stop();
  if (playing?.piece === wish.piece) return fade(playing.gain, loudness(), 0.15);
  // An unknown piece, for example from a newer version of the app, falls back to the first.
  const { id, seconds } = PIECES.find((p) => p.id === wish.piece) ?? PIECES[0]!;
  const { piece } = wish;
  if (loading === piece) return;
  loading = piece;
  const buffer = await load(ctx, id).catch((e: unknown) => { console.warn('Could not load the music', e); return null; });
  if (loading === piece) loading = '';
  // The player may have changed their mind meanwhile.
  if (!buffer || !wish.on || wish.volume === 0 || wish.piece !== piece || playing?.piece === piece) return;
  stop();
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  source.buffer = buffer;
  source.loop = true;
  source.loopStart = EDGE;
  source.loopEnd = EDGE + seconds;
  gain.gain.value = 0;
  source.connect(gain).connect(ctx.destination);
  source.start(0, EDGE);
  playing = { piece, source, gain };
  fade(gain, loudness(), 1.8);
}
onAudioReady(() => void sync());

/** For the tests. */
export const nowPlaying = () => playing && { piece: playing.piece, volume: playing.gain.gain.value, state: playing.gain.context.state };

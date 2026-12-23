/** Every sound is synthesised, so there are no audio files to load. */
let ctx: AudioContext | null = null;
let enabled = true;

export const setSoundEnabled = (on: boolean) => { enabled = on; };

/** Null until the player first touches the screen, because browsers don't allow sound before that. */
export const audioContext = () => ctx;
const waiting: (() => void)[] = [];
export const onAudioReady = (f: () => void) => { waiting.push(f); };

const GESTURES = ['pointerdown', 'pointerup', 'keydown'] as const;
function unlock() {
  const first = !ctx;
  ctx ??= new AudioContext();
  if (first) for (const f of waiting) f();
  void ctx.resume().then(() => { for (const g of GESTURES) removeEventListener(g, unlock); });
}
for (const g of GESTURES) addEventListener(g, unlock);

// Everything goes quiet while the app is in the background.
document.addEventListener('visibilitychange', () => void (document.hidden ? ctx?.suspend() : ctx?.resume()));

function ready(): AudioContext | null {
  if (!enabled || !ctx || document.hidden) return null;
  // A phone call can also pause it.
  if (ctx.state !== 'running') void ctx.resume();
  return ctx;
}

function tone(freq: number, at: number, length: number, volume: number, type: OscillatorType = 'sine', slideTo?: number) {
  const c = ready();
  if (!c) return;
  const t = c.currentTime + at;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + length);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(volume, t + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(c.destination);
  osc.start(t);
  osc.stop(t + length);
}

function noise(at: number, length: number, volume: number, from: number, to: number) {
  const c = ready();
  if (!c) return;
  const t = c.currentTime + at;
  const buffer = c.createBuffer(1, Math.ceil(c.sampleRate * length), c.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = c.createBufferSource();
  source.buffer = buffer;
  const filter = c.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(from, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + length);
  const gain = c.createGain();
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  source.connect(filter).connect(gain).connect(c.destination);
  source.start(t);
}

export const sfx = {
  flip: () => noise(0, 0.06, 0.25, 3000, 5000),
  slide: () => noise(0, 0.18, 0.18, 900, 2600),
  slam: () => {
    noise(0, 0.09, 0.35, 1400, 300);
    tone(130, 0, 0.16, 0.35, 'sine', 55);
  },
  midpoint: () => [659, 880, 1109, 1319, 1760].forEach((f, i) => tone(f, 0.05 + i * 0.07, 0.7, 0.12, 'triangle')),
  steal: () => {
    tone(622, 0, 0.3, 0.09, 'sawtooth', 311);
    tone(233, 0.2, 0.5, 0.11, 'sawtooth', 110);
  },
  /** One of a handful dropping in, each a little higher than the last. */
  coin: (i = 0) => { tone(1320 + i * 45, 0, 0.09, 0.05, 'triangle'); tone(1980 + i * 60, 0.03, 0.16, 0.035); },
  level: () => { [392, 523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.09, 0.9, 0.11, 'triangle')); noise(0, 0.5, 0.08, 500, 4000); },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 1 + i * 0.13, 0.9, 0.12, 'triangle')),
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, 1 + i * 0.2, 0.8, 0.1, 'triangle')),
};

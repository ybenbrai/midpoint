/** The game's music: original pieces, written as notes. art/music.mjs records them into public/music. */

type Note = [beat: number, midi: number, beats: number];
interface Chord { bass: number; notes: number[] }
interface Piece { id: string; bpm: number; bars: number; play: (s: Studio) => void }

export const RATE = 44100;
/** Room for the last echoes. They are folded back over the start, so the loop has no seam. */
const TAIL = 8;

/** The mix. Phone speakers barely play low notes, so the melody and chords lead and the bass only supports. */
const MIX = { pad: 1.9, keys: 1.5, bell: 2, pluck: 1.7, bass: 0.3, drum: 0.5, brush: 2.2, voices: 1, toll: 1 };

/** How the mouth shapes each vowel: the frequencies it lets through, and how strongly. */
const VOWELS = {
  ah: [[720, 1], [1180, 0.7], [2700, 0.4], [3400, 0.3], [4900, 0.1]],
  oh: [[460, 1], [830, 0.55], [2650, 0.2], [3300, 0.15], [4800, 0.04]],
  oo: [[330, 1], [700, 0.3], [2500, 0.08], [3200, 0.06], [4700, 0.01]],
} as const;
type Vowel = keyof typeof VOWELS;

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

class Studio {
  readonly beat: number;
  private room: AudioNode;
  private echo: AudioNode;
  private hiss: AudioBuffer;
  constructor(private ctx: OfflineAudioContext, bpm: number) {
    this.beat = 60 / bpm;
    // A gentle compressor over everything holds the mix together.
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -20; glue.ratio.value = 3; glue.attack.value = 0.02; glue.release.value = 0.3;
    glue.connect(ctx.destination);
    this.out = glue;

    this.hiss = ctx.createBuffer(1, RATE, RATE);
    this.fill(this.hiss.getChannelData(0), () => 1);
    const impulse = ctx.createBuffer(2, RATE * 3, RATE);
    for (const side of [0, 1]) this.fill(impulse.getChannelData(side), (t) => Math.exp(-t * 2.4) * Math.min(1, t * 60));
    const hall = ctx.createConvolver();
    hall.buffer = impulse;
    const warm = this.filter('lowpass', 3200);
    this.room = this.gain(0.5);
    this.room.connect(warm).connect(hall).connect(this.out);

    const delay = ctx.createDelay(2);
    delay.delayTime.value = this.beat * 0.75;
    const again = this.gain(0.38), dull = this.filter('lowpass', 2200);
    this.echo = this.gain(0.4);
    this.echo.connect(delay).connect(dull).connect(again).connect(delay);
    dull.connect(this.out);
    dull.connect(this.room);
  }
  private out: AudioNode;
  private seed = 7;

  /** Repeatable, so a piece always sounds the same. */
  random() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  private fill(data: Float32Array, shape: (t: number) => number) {
    for (let i = 0; i < data.length; i++) data[i] = (this.random() * 2 - 1) * shape(i / RATE);
  }
  private gain(value: number) { const g = this.ctx.createGain(); g.gain.value = value; return g; }
  private filter(type: BiquadFilterType, frequency: number, q = 0.7) {
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = frequency; f.Q.value = q;
    return f;
  }
  /** Routes a sound to the speakers, the hall and the echo. */
  private send(node: AudioNode, pan: number, room: number, echo = 0) {
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    node.connect(p).connect(this.out);
    for (const [bus, amount] of [[this.room, room], [this.echo, echo]] as const) if (amount) { const g = this.gain(amount); p.connect(g).connect(bus); }
  }
  private osc(type: OscillatorType, frequency: number, from: number, to: number, cents = 0) {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = frequency; o.detune.value = cents;
    o.start(from); o.stop(to);
    return o;
  }

  private stone?: AudioNode;
  /** A huge stone church: a long, dark echo that starts a moment late. */
  private cathedral() {
    if (this.stone) return this.stone;
    const impulse = this.ctx.createBuffer(2, RATE * 5.5, RATE);
    for (const side of [0, 1]) {
      const data = impulse.getChannelData(side);
      this.fill(data, (t) => (t < 0.03 ? 0 : Math.exp(-(t - 0.03) * 1.15) * Math.min(1, (5.5 - t) * 2)));
      // High notes die first, as they do between stone walls.
      let soft = 0;
      for (let i = 0; i < data.length; i++) { soft += (data[i]! - soft) * (0.08 + 0.45 * Math.exp((-i / RATE) * 1.5)); data[i] = soft; }
    }
    const walls = this.ctx.createConvolver();
    walls.buffer = impulse;
    this.stone = this.gain(0.9);
    this.stone.connect(walls).connect(this.out);
    return this.stone;
  }

  /** People singing one note together, sliding from one vowel to another and back. Each is a little late, a little off and wavers in their own way. */
  voices(beat: number, midi: number, beats: number, volume: number, from: Vowel = 'oo', to: Vowel = 'ah', pan = 0, singers = 3) {
    volume *= MIX.voices;
    const t = beat * this.beat, end = t + beats * this.beat, slow = Math.min(1.8, (end - t) * 0.35), stop = end + 1.3, f = hz(midi);
    const mouth = this.gain(1), g = this.gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume * 0.55, t + slow * 0.6);
    g.gain.linearRampToValueAtTime(volume, (t + end) / 2);
    g.gain.linearRampToValueAtTime(volume * 0.6, end);
    g.gain.linearRampToValueAtTime(0, stop);
    for (let i = 0; i < singers; i++) {
      const late = t + this.random() * 0.12, v = this.osc('sawtooth', f, late, stop, (this.random() - 0.5) * 22);
      // They slide up into the note, and the waver only comes once it is held.
      v.frequency.setValueAtTime(f * 0.975, late);
      v.frequency.linearRampToValueAtTime(f, late + 0.18);
      const waver = this.gain(0);
      waver.gain.setValueAtTime(3, late);
      waver.gain.linearRampToValueAtTime(13 + this.random() * 12, late + 1.4);
      this.osc('sine', 4.7 + this.random() * 1.3, late, stop).connect(waver).connect(v.detune);
      const drift = this.gain(7);
      this.osc('sine', 0.3 + this.random() * 0.7, late, stop).connect(drift).connect(v.detune);
      v.connect(mouth);
    }
    const breath = this.ctx.createBufferSource(), air = this.gain(0.07);
    breath.buffer = this.hiss; breath.loop = true;
    breath.start(t, this.random() * 0.8); breath.stop(stop);
    breath.connect(air).connect(mouth);
    VOWELS[from].forEach(([start, quiet], i) => {
      const [open, loud] = VOWELS[to][i]!, q = [7, 9, 14, 16, 18][i]!;
      // Singers open their mouth further when the note itself is higher than the vowel.
      const at = (x: number) => (i ? x : Math.max(x, f * 1.05));
      const shape = this.filter('bandpass', at(start), q), level = this.gain(quiet);
      for (const [param, a, b] of [[shape.frequency, at(start), at(open)], [level.gain, quiet, loud]] as const) {
        param.setValueAtTime(a, t);
        param.linearRampToValueAtTime(b, t + (end - t) * 0.45);
        param.setValueAtTime(b, t + (end - t) * 0.65);
        param.linearRampToValueAtTime(a, stop);
      }
      mouth.connect(shape).connect(level).connect(g);
    });
    const p = this.ctx.createStereoPanner(), dry = this.gain(0.45);
    p.pan.value = pan;
    g.connect(p);
    p.connect(dry).connect(this.out);
    p.connect(this.cathedral());
  }

  /** A great church bell, far away. */
  toll(beat: number, midi: number, volume: number) {
    volume *= MIX.toll;
    const t = beat * this.beat, f = hz(midi);
    for (const [ratio, level, life] of [[0.5, 0.5, 6], [1, 1, 5], [1.19, 0.6, 4], [1.5, 0.35, 3], [2, 0.5, 2.5], [2.52, 0.25, 1.6], [3.01, 0.2, 1.2], [4.17, 0.12, 0.7]] as const) {
      const g = this.gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(volume * level, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + life);
      this.osc('sine', f * ratio, t, t + life).connect(g);
      g.connect(this.cathedral());
    }
  }

  /** Slow strings that swell in and out. */
  pad(beat: number, notes: number[], beats: number, volume: number, bright = 900) {
    volume *= MIX.pad;
    bright *= 1.5;
    const t = beat * this.beat, end = t + beats * this.beat, slow = Math.min(1.6, (end - t) * 0.35);
    const g = this.gain(0), f = this.filter('lowpass', bright * 0.6);
    f.frequency.setValueAtTime(bright * 0.55, t);
    f.frequency.linearRampToValueAtTime(bright, (t + end) / 2);
    f.frequency.linearRampToValueAtTime(bright * 0.5, end + slow);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + slow);
    g.gain.setValueAtTime(volume, Math.max(t + slow, end - 0.2));
    g.gain.linearRampToValueAtTime(0, end + slow);
    for (const n of notes) for (const cents of [-7, 6]) this.osc('sawtooth', hz(n), t, end + slow, cents).connect(f);
    f.connect(g);
    this.send(g, 0, 0.7);
  }

  /** Electric piano: a sine whose colour fades faster than its volume. */
  keys(beat: number, midi: number, beats: number, volume: number, pan = 0) {
    volume *= MIX.keys;
    const t = beat * this.beat + this.random() * 0.012, end = t + beats * this.beat + 0.5, f = hz(midi);
    const g = this.gain(0), colour = this.gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.008);
    g.gain.exponentialRampToValueAtTime(volume * 0.35, t + 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    colour.gain.setValueAtTime(f * 1.3, t);
    colour.gain.exponentialRampToValueAtTime(f * 0.12, t + 0.45);
    const body = this.osc('sine', f, t, end);
    this.osc('sine', f, t, end).connect(colour).connect(body.frequency);
    body.connect(g);
    this.send(g, pan, 0.35);
  }

  /** Glassy bell for melodies. */
  bell(beat: number, midi: number, beats: number, volume: number, pan = 0.15) {
    volume *= MIX.bell;
    const t = beat * this.beat, end = t + beats * this.beat + 1.6, f = hz(midi);
    for (const [ratio, level, life] of [[1, 1, 1], [2.01, 0.28, 0.5], [3.98, 0.1, 0.22]] as const) {
      const g = this.gain(0), stop = t + (end - t) * life;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(volume * level, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, stop);
      this.osc('sine', f * ratio, t, stop).connect(g);
      this.send(g, pan, 0.6, 0.5);
    }
  }

  /** Short plucked string. */
  pluck(beat: number, midi: number, volume: number, pan = 0) {
    volume *= MIX.pluck;
    const t = beat * this.beat, g = this.gain(0), f = this.filter('lowpass', 2600, 2);
    f.frequency.setValueAtTime(2600, t);
    f.frequency.exponentialRampToValueAtTime(420, t + 0.25);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    this.osc('triangle', hz(midi), t, t + 0.5).connect(f);
    this.osc('sawtooth', hz(midi), t, t + 0.5, 4).connect(f);
    f.connect(g);
    this.send(g, pan, 0.3, 0.35);
  }

  bass(beat: number, midi: number, beats: number, volume: number) {
    volume *= MIX.bass;
    const t = beat * this.beat, end = t + beats * this.beat, g = this.gain(0), f = this.filter('lowpass', 900);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.015);
    g.gain.exponentialRampToValueAtTime(volume * 0.5, end);
    g.gain.linearRampToValueAtTime(0, end + 0.08);
    this.osc('sine', hz(midi), t, end + 0.1).connect(f);
    this.osc('triangle', hz(midi), t, end + 0.1).connect(f);
    f.connect(g);
    this.send(g, 0, 0.05);
  }

  /** A soft drum: a sine that drops in pitch. */
  drum(beat: number, volume: number, from = 110, to = 46, length = 0.32, pan = 0) {
    volume *= MIX.drum;
    const t = beat * this.beat, g = this.gain(0), o = this.osc('sine', from, t, t + length);
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + length * 0.6);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g);
    this.send(g, pan, 0.12);
  }

  /** Brushes, shakers and ticks. */
  brush(beat: number, volume: number, pitch = 6500, length = 0.09, pan = 0.2) {
    volume *= MIX.brush;
    const t = beat * this.beat, g = this.gain(0), s = this.ctx.createBufferSource();
    s.buffer = this.hiss;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    s.connect(this.filter('bandpass', pitch, 1.1)).connect(g);
    s.start(t, this.random() * 0.8, length);
    this.send(g, pan, 0.15);
  }
}

const c = (bass: number, ...notes: number[]): Chord => ({ bass, notes });
const melody = (from: number, notes: Note[], play: (...n: Note) => void) => notes.forEach(([b, m, l]) => play(from + b, m, l));

function highTable(s: Studio) {
  const dm = c(38, 53, 57, 60, 64), g = c(43, 53, 57, 59, 64), cm = c(36, 52, 55, 59, 62), a = c(33, 55, 58, 61, 64);
  const verse = [dm, g, cm, a, dm, g, cm, a];
  const bridge = [c(41, 52, 57, 60, 67), c(34, 56, 60, 62, 67), c(40, 55, 59, 62, 67), a, dm, g, cm, a];
  const bars = [...verse, ...verse, ...bridge];
  const swing = 0.64;
  bars.forEach(({ bass, notes }, i) => {
    const at = i * 4, next = bars[(i + 1) % bars.length]!.bass;
    const comp = i % 2 ? [[0, 1.2], [2 + swing, 1]] : [[0, 1.6], [1 + swing, 0.6], [3, 0.8]];
    for (const [b, l] of comp) notes.forEach((n, k) => s.keys(at + b!, n, l!, 0.055, (k - 1.5) * 0.18));
    s.bass(at, bass, 1.4, 0.26);
    s.bass(at + 1 + swing, bass, 0.3, 0.15);
    s.bass(at + 2, bass + 7, 1.2, 0.22);
    s.bass(at + 3 + swing, next + (next > bass ? -1 : 1), 0.32, 0.17);
    s.drum(at, 0.2); s.drum(at + 2 + swing, 0.11);
    for (const b of [0, 1, 1 + swing, 2, 3, 3 + swing]) s.brush(at + b, b % 1 ? 0.028 : 0.045, 7200, 0.07, 0.3);
    for (const b of [1, 3]) s.brush(at + b, 0.07, 2300, 0.2, -0.2);
  });
  const ask: Note[] = [[1, 76, 1], [2, 77, 0.6], [2.64, 76, 0.4], [3, 72, 1.6], [5, 74, 1.2], [6.64, 71, 0.4], [7, 67, 1.8], [9, 71, 1], [10, 74, 0.6], [10.64, 76, 1.6], [13, 73, 1], [14, 76, 0.6], [14.64, 79, 1.4]];
  const answer: Note[] = [[1, 81, 1], [2, 79, 0.6], [2.64, 77, 0.4], [3, 76, 1.6], [5, 74, 1], [6, 77, 0.6], [6.64, 76, 0.4], [7, 74, 1.2], [8.64, 76, 3.2]];
  const lift: Note[] = [[0, 84, 1.6], [2, 81, 0.6], [2.64, 79, 1.2], [4, 80, 1.6], [6, 79, 0.6], [6.64, 74, 1.2], [8, 79, 1], [9, 76, 0.6], [9.64, 74, 1.6], [12, 73, 1], [13, 76, 1], [14, 82, 1.6]];
  const sing = (b: number, m: number, l: number) => s.bell(b, m, l, 0.075);
  melody(32, ask, sing); melody(48, answer, sing); melody(64, lift, sing); melody(80, answer, sing);
}

function deepOrbit(s: Studio) {
  const chords = [
    c(38, 50, 57, 60, 64, 65), c(34, 53, 57, 62, 65), c(31, 50, 55, 58, 69), c(33, 52, 57, 62, 64),
    c(29, 53, 60, 64, 67), c(28, 52, 55, 60, 67), c(31, 50, 55, 58, 65), c(33, 52, 57, 61, 64),
  ];
  chords.forEach(({ bass, notes }, i) => {
    const at = i * 8;
    s.pad(at, notes, 8, 0.03, i < 4 ? 850 : 1200);
    s.bass(at, bass + 12, 7, 0.12);
    s.bass(at, bass, 7.5, 0.16);
    for (const b of [0, 0.75, 4]) s.drum(at + b, b ? 0.09 : 0.15, 70, 38, 0.6);
    for (let b = 0; b < 8; b++) s.brush(at + b + 0.5, 0.012, 4200, 0.5, b % 2 ? 0.7 : -0.7);
  });
  const far: Note[] = [[2, 81, 2], [4, 76, 2], [5.5, 77, 2], [10, 74, 3], [13, 77, 2], [18, 82, 2], [20, 81, 2], [21.5, 74, 3], [26, 76, 2], [28, 81, 3]];
  const near: Note[] = [[1, 84, 2], [3, 79, 2], [5, 76, 2], [9, 79, 2], [11, 76, 2], [13, 72, 3], [17, 77, 2], [19, 74, 2], [21, 82, 3], [25, 81, 2], [27, 76, 2], [29, 73, 3]];
  melody(0, far, (b, m, l) => s.bell(b, m, l, 0.06, Math.sin(b) * 0.6));
  melody(32, near, (b, m, l) => s.bell(b, m, l, 0.06, Math.sin(b) * 0.6));
}

function brassClock(s: Studio) {
  const f = c(30, 54, 57, 61, 66), d = c(38, 54, 57, 62, 66), a = c(33, 52, 57, 61, 64), e = c(28, 52, 56, 59, 64);
  const first = [f, d, a, e, f, d, a, e], second = [c(35, 54, 59, 62, 66), d, f, c(37, 53, 56, 61, 65), c(35, 54, 59, 62, 66), d, a, c(37, 53, 56, 61, 65)];
  [...first, ...first, ...second].forEach(({ bass, notes }, i) => {
    const at = i * 4, up = [0, 1, 2, 3, 2, 1, 3, 2, 0, 2, 1, 3, 2, 3, 1, 2];
    up.forEach((n, k) => s.pluck(at + k / 4, notes[n]! + (k % 8 === 6 ? 12 : 0), k % 4 ? 0.045 : 0.075, k % 2 ? 0.45 : -0.45));
    s.pad(at, notes, 4, i < 8 ? 0.012 : 0.02, 1000);
    for (const [b, l] of [[0, 1.4], [1.5, 0.4], [2.5, 1.2]]) s.bass(at + b!, bass + 12, l!, 0.2);
    s.drum(at, 0.22); s.drum(at + 2.5, 0.14);
    for (let k = 0; k < 8; k++) s.brush(at + k / 2, k % 2 ? 0.05 : 0.03, k % 2 ? 5200 : 3600, 0.035, k % 2 ? 0.35 : -0.35);
    if (i >= 8) for (const b of [1, 3]) s.brush(at + b, 0.075, 1900, 0.14, 0);
  });
  const chime: Note[] = [[0, 85, 1.5], [1.5, 81, 1], [3, 78, 1], [4, 81, 1.5], [5.5, 78, 2], [8, 76, 1.5], [9.5, 81, 1], [11, 85, 1], [12, 83, 1.5], [13.5, 80, 2]];
  const rise: Note[] = [[0, 83, 1.5], [1.5, 86, 1], [3, 90, 1], [4, 88, 1.5], [5.5, 86, 2], [8, 85, 1.5], [9.5, 81, 1], [11, 78, 1], [12, 80, 1.5], [13.5, 77, 2]];
  for (const from of [32, 48]) melody(from, chime, (b, m, l) => s.bell(b, m, l, 0.055));
  for (const from of [64, 80]) melody(from, rise, (b, m, l) => s.bell(b, m, l, 0.05));
}

function highStakes(s: Studio) {
  const em = c(28, 52, 55, 59, 64), cc = c(36, 52, 55, 60, 64), am = c(33, 52, 57, 60, 64), b7 = c(35, 51, 57, 59, 66);
  const first = [em, em, cc, cc, am, am, b7, b7], second = [cc, c(38, 54, 57, 62, 66), em, em, am, c(38, 54, 57, 62, 66), b7, b7];
  [...first, ...first, ...second].forEach(({ bass, notes }, i) => {
    const at = i * 4;
    s.pad(at, notes, 4, 0.024, i < 8 ? 700 : 1300);
    for (let k = 0; k < 8; k++) s.bass(at + k / 2, bass + 12, 0.34, k % 4 === 0 ? 0.24 : 0.15);
    s.drum(at, 0.3, 120, 44); s.drum(at + 2, 0.24, 120, 44);
    for (const [b, v, p] of [[1.5, 0.1, -0.5], [2.75, 0.09, 0.5], [3.25, 0.12, -0.3], [3.5, 0.13, 0.3]]) s.drum(at + b!, v!, 190, 95, 0.22, p!);
    for (let k = 0; k < 16; k++) s.brush(at + k / 4, k % 4 === 2 ? 0.045 : 0.018, 7800, 0.045, 0.25);
    if (i >= 8) for (const b of [1, 3]) s.brush(at + b, 0.09, 1700, 0.17, 0);
    if (i >= 8) for (const k of [0, 3, 6, 10, 12]) notes.slice(1).forEach((n, j) => s.pluck(at + k / 4, n + 12, 0.026, (j - 1) * 0.4));
  });
  const threat: Note[] = [[0, 76, 3], [3, 78, 1], [4, 79, 3], [8, 76, 2], [10, 72, 2], [12, 74, 1], [13, 76, 3], [16, 81, 3], [19, 79, 1], [20, 76, 3], [24, 78, 2], [26, 75, 2], [28, 71, 3]];
  const chase: Note[] = [[0, 79, 2], [2, 76, 2], [4, 81, 2], [6, 78, 2], [8, 83, 4], [13, 79, 2], [16, 84, 2], [18, 81, 2], [20, 81, 1], [21, 78, 3], [24, 83, 3], [28, 87, 2]];
  melody(32, threat, (b, m, l) => s.bell(b, m, l, 0.06, -0.2));
  melody(64, chase, (b, m, l) => s.bell(b, m, l, 0.06, -0.2));
}

function hollowChoir(s: Studio) {
  // Minor chords that have no key in common, over a low D that hardly moves.
  const dm = c(38, 50, 57, 62, 65), bbm = c(34, 49, 58, 61, 65), ebm = c(39, 51, 58, 63, 66), abm = c(32, 51, 56, 59, 63);
  const gm = c(31, 50, 58, 62, 67), eb = c(39, 51, 58, 62, 67), sus = c(33, 52, 57, 58, 62), a = c(33, 49, 57, 61, 64);
  const chords = [dm, bbm, dm, ebm, dm, bbm, gm, abm, dm, ebm, sus, a];
  chords.forEach(({ bass, notes }, i) => {
    const at = i * 8, full = i >= 8, awake = i >= 4;
    s.voices(at, bass < 36 ? bass + 12 : bass, 8, full ? 0.3 : 0.24, 'oo', 'oh', 0, 4);
    notes.forEach((n, k) => s.voices(at + k * 0.12, n, 7.6, (full ? 0.2 : awake ? 0.16 : 0.13) - k * 0.012, 'oo', awake ? 'ah' : i % 2 ? 'oh' : 'oo', (k - 1.5) * 0.45, 3));
    // The women answer an octave above.
    if (full) for (const k of [2, 3]) s.voices(at + 2, notes[k]! + 12, 5.5, 0.07, 'oh', 'ah', k === 2 ? -0.7 : 0.7, 3);
    s.pad(at, [bass + 12, bass + 19], 8, 0.01, 420);
    s.bass(at, bass, 7.5, 0.14);
    if (i % 2 === 0) s.toll(at, 50, full ? 0.07 : 0.05);
    const hits = full ? [0, 1.5, 3, 4, 5.5, 6.5, 7, 7.5] : awake ? [0, 0.75, 4, 4.75] : [0, 0.75];
    hits.forEach((b, k) => s.drum(at + b, (k ? 0.26 : 0.5) * (full ? 1.2 : 0.8), 92, 36, 0.75, k % 2 ? 0.3 : -0.3));
  });
  const lament: Note[] = [[34, 69, 3], [37, 74, 2.5], [41, 73, 3], [44.5, 70, 3], [50, 74, 2], [52, 77, 2], [54, 74, 2], [57, 75, 3], [60.5, 71, 3]];
  const plea: Note[] = [[65, 77, 3], [68.5, 81, 3], [73, 78, 3], [76.5, 75, 3], [81, 74, 2], [83, 76, 2], [85, 77, 2.5], [88.5, 76, 2.5], [91, 73, 4]];
  melody(0, lament, (b, m, l) => s.voices(b, m, l, 0.13, 'oh', 'ah', 0.12, 1));
  melody(0, plea, (b, m, l) => s.voices(b, m, l, 0.16, 'oh', 'ah', 0.12, 2));
}

export const PIECES: Piece[] = [
  { id: 'lounge', bpm: 84, bars: 24, play: highTable },
  { id: 'orbit', bpm: 60, bars: 16, play: deepOrbit },
  { id: 'clock', bpm: 92, bars: 24, play: brassClock },
  { id: 'stakes', bpm: 104, bars: 24, play: highStakes },
  { id: 'choir', bpm: 60, bars: 24, play: hollowChoir },
];

/** Turns a piece into a recording that loops without a seam, at the same loudness as the others. */
export async function record(id: string): Promise<AudioBuffer> {
  const { bpm, bars, play } = PIECES.find((p) => p.id === id) ?? PIECES[0]!;
  const length = Math.round((bars * 4 * 60 * RATE) / bpm);
  const ctx = new OfflineAudioContext(2, length + TAIL * RATE, RATE);
  // Notes are added shortly before they are heard. All of them at once would take far longer to record.
  const studio = new Studio(ctx, bpm);
  const notes: { beat: number; add: () => void }[] = [];
  play(new Proxy(studio, {
    get: (_, key: 'keys') => (beat: number, ...rest: unknown[]) => notes.push({ beat, add: () => (studio[key] as (...a: unknown[]) => void)(beat, ...rest) }),
  }));
  notes.sort((a, b) => a.beat - b.beat);
  const addUntil = (time: number) => { while (notes.length && notes[0]!.beat * studio.beat < time) notes.shift()!.add(); };
  addUntil(2.5);
  for (let t = 2; t < length / RATE; t += 2) void ctx.suspend(t).then(() => { addUntil(t + 2.5); return ctx.resume(); });
  const raw = await ctx.startRendering();
  const loop = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: RATE });
  const sides = [0, 1].map((side) => {
    const from = raw.getChannelData(side), to = loop.getChannelData(side);
    to.set(from.subarray(0, length));
    for (let i = length; i < from.length; i++) to[i - length]! += from[i]!;
    return to;
  });
  let power = 0, peak = 0;
  for (const side of sides) for (const v of side) { power += v * v; peak = Math.max(peak, Math.abs(v)); }
  const level = Math.min(0.12 / Math.sqrt(power / (2 * length)), 0.95 / peak);
  for (const side of sides) for (let i = 0; i < length; i++) side[i]! *= level;
  return loop;
}

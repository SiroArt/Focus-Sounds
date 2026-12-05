// Club and retro styles, kept soft on top so they can sit behind work.
import { voice, drums, melody, arp, bass, chordBars, stackCode, bar, bars, fmt } from '../engine/compose.js';
import { noteName } from '../engine/theory.js';

// ---------- shared helpers ----------
/** One grid per bar: `fill` on every 4th bar, `big` on every 8th. */
const phrase = (ctx, base, fill = base, big = fill) =>
  Array.from({ length: ctx.bars }, (_, i) => (i % 8 === 7 ? big : i % 4 === 3 ? fill : base));

/** A drum groove is { k, s, h } with optional fk/Fk, fs/Fs, fh (fill and big-fill variants). */
const groove = (ctx, g, part) => {
  const f = g['f' + part] ?? g[part];
  return phrase(ctx, g[part], f, g['F' + part] ?? f);
};

/** Hats thin out at low energy: keeps only every `n`th step. */
const thin = (grid, n) => [...grid].map((c, i) => (i % n === 0 ? c : '.')).join('');
const hatsFor = (list, energy) => (energy < 0.25 ? list.map((g) => thin(g, 4)) : energy < 0.45 ? list.map((g) => thin(g, 2)) : list);

/** Continuous panning cannot go through fx(), so it is appended as code. */
const sway = (code, cycles) => `${code}.pan(sine.range(0.3, 0.7).slow(${cycles}))`;

const cut = (lo, hi, energy) => Math.round(lo + (hi - lo) * energy);
const dotted = (ctx) => fmt((60 / ctx.bpm) * 0.75);

/** Gain per step as mini notation: a fake sidechain that ducks on each beat. */
const duck = (level, shape = [0.3, 0.75, 1, 0.85]) => `[${shape.map((x) => fmt(x * level)).join(' ')}]*4`;

/** Held pad with a slow swell (no pump). */
const pad = (ctx, pattern, opts) =>
  voice(chordBars(ctx, pattern), 'supersaw', { decay: 0.5, sustain: 0.8, release: 0.12, ...opts });

/**
 * Gain is only read when a note starts, so a held pad cannot duck. This one retriggers in 8ths
 * with a gain step on each, which gives an audible sidechain pump.
 */
const pumpPad = (ctx, level, shape, opts) =>
  voice(chordBars(ctx, 'xxxxxxxx'), 'supersaw', {
    gain: `[${shape.map((x) => fmt(x * level)).join(' ')}]*${8 / shape.length}`,
    attack: 0.03,
    decay: 0.3,
    sustain: 0.8,
    release: 0.05,
    ...opts,
  });

/** 16th arpeggio with a chosen shape (indices into the chord plus its octave) and rests. */
const sequence = (ctx, shape, { octaveShift = 0 } = {}) =>
  ctx.chords.map(({ notes }) => {
    const pool = [...notes, ...notes.map((n) => n + 12)];
    return bar([...shape].map((c) => (c === '.' ? '~' : noteName(pool[+c % pool.length] + 12 * octaveShift))));
  });

// ---------- Electro ----------
const electro = {
  id: 'electro',
  name: 'Electro',
  group: 'Electronic',
  blurb: 'Broken machine funk, rubbery bass, cool synths.',
  bpm: [112, 126],
  modes: ['minor', 'dorian'],
  progressions: {
    minor: [[0, 0, 5, 6], [0, 3, 0, 6], [0, 5, 2, 6]],
    dorian: [[0, 3, 0, 3], [0, 6, 3, 0], [0, 2, 3, 3]],
  },
  chordSize: 4,
  trim: 1.27,
  build(ctx) {
    const { rng, energy } = ctx;
    const g = rng.pick([
      { k: 'x.....x...x.....', fk: 'x.....x...x..x..', s: '....x.......x...', fs: '....x.......x.oo', Fs: '....x...o.o.xoox', h: 'x.x.x.x.x.x.x.x.' },
      { k: 'x..x......x..x..', fk: 'x..x......x.x.x.', s: '....x..o....x...', fs: '....x..o....x.xo', Fs: '....x..o..o.xxxx', h: 'xoxoxoxoxoxoxoxo' },
      { k: 'x......x.x......', fk: 'x......x.x....x.', s: '....x.......x..o', fs: '....x....o..x.o.', Fs: '....x..o.o..xoxo', h: 'x.xox.x.x.xox.x.' },
      { k: 'x.x.......xx....', fk: 'x.x.......xx..x.', s: '....x.......x...', fs: '....x.......xo.o', Fs: '....x.o...o.x.xx', h: 'o.x.o.x.o.x.o.xo' },
    ]);
    const snare = groove(ctx, g, 's').map((s) => (energy < 0.35 ? s.replace(/o/g, '.') : s));
    const bassLine = rng.pick(['r..r..o...r.r...', 'r.r...r..o..f.r.', 'r..o..r.r...o.f.', 'r...r.o...r..fo.']);
    const bassSound = rng.pick(['square', 'sawtooth']);
    const shape = rng.pick(['0.2.4.2.1.3.5.3.', '0..2..4..1..3...', '4.2.0...5.3.1...']);
    return {
      drums: stackCode([
        drums.kick(groove(ctx, g, 'k'), { level: 0.8, punch: 22 }),
        rng.chance(0.5)
          ? drums.clap(snare, { level: 0.26 })
          : drums.snare(snare, { level: 0.32, color: 1700 }),
        drums.hat(hatsFor(groove(ctx, g, 'h'), energy), { level: 0.05 + energy * 0.05 }),
        energy > 0.65 ? drums.rim(phrase(ctx, '..........o.....', '...x......o..o..'), { level: 0.08, tone: 'e5' }) : null,
      ]),
      bass: voice(bass(ctx, bassLine), bassSound, {
        gain: bassSound === 'square' ? 0.3 : 0.38,
        lpf: cut(350, 900, energy),
        lpq: 4,
        lpenv: 2,
        lpdecay: 0.12,
        decay: 0.2,
        sustain: 0.4,
        release: 0.05,
      }),
      chords: pad(ctx, 'x_______x_______', {
        gain: 0.11,
        lpf: cut(800, 2200, energy),
        attack: 0.25,
        room: 0.4,
      }),
      melody:
        energy > 0.2
          ? voice(sequence(ctx, shape, { octaveShift: energy > 0.8 ? 1 : 0 }), rng.pick(['triangle', 'square']), {
              gain: 0.1,
              lpf: cut(1000, 2600, energy),
              decay: 0.12,
              sustain: 0,
              delay: 0.3,
              delaytime: dotted(ctx),
              delayfeedback: 0.35,
            })
          : null,
      extra: null,
    };
  },
};

// ---------- Deep / melodic house ----------
const house = {
  id: 'house',
  name: 'Deep House',
  group: 'Electronic',
  blurb: 'Warm sevenths, soft four-on-the-floor, melodic drift.',
  bpm: [118, 124],
  modes: ['minor', 'dorian', 'major'],
  progressions: {
    minor: [[0, 5, 2, 6], [0, 3, 5, 6], [5, 6, 0, 0], [3, 0, 6, 2]],
    dorian: [[0, 3, 0, 3], [0, 2, 3, 1], [0, 6, 3, 3]],
    major: [[3, 2, 1, 0], [1, 2, 3, 4], [3, 4, 2, 5]],
  },
  chordSize: 4,
  trim: 1.07,
  build(ctx) {
    const { rng, energy } = ctx;
    const g = rng.pick([
      { k: 'x...x...x...x...', Fk: 'x...x...x.......', s: '....x.......x...', fs: '....x.......x..o', Fs: '....x.......x.oo', h: 'o.o.o.o.o.o.o.o.' },
      { k: 'x...x...x...x...', fk: 'x...x...x...x.o.', s: '....x.......x...', fs: '....x..o....x...', Fs: '....x..o.o..x.ox', h: 'oo.ooo.ooo.ooo.o' },
      { k: 'x...x...x...x...', Fk: 'x...x...x...x..x', s: '....x.......x..o', fs: '....x....o..x.o.', Fs: '....x...o...xoox', h: '.o.x.o.o.o.x.o.o' },
    ]);
    const bassLine = rng.pick(['..r...r...r...r.', '..r_..r_..r_..o.', 'r..r..r_....f.r.', '...r..r....r..f.']);
    const keys = rng.pick(['..x...x...x...x.', '...x..x....x..x.', 'x..x..x.........']);
    return {
      drums: stackCode([
        drums.kick(groove(ctx, g, 'k'), { level: 0.8, punch: 20, tone: 'b1' }),
        energy > 0.2 ? drums.clap(groove(ctx, g, 's'), { level: 0.2 }) : null,
        drums.hat(hatsFor(groove(ctx, g, 'h'), energy), { level: 0.04 + energy * 0.05 }),
        energy > 0.35 ? drums.openHat('..x...x...x...x.', { level: 0.04 + energy * 0.04, len: 0.14 }) : null,
        energy > 0.7 ? drums.rim(phrase(ctx, '...x......x.....', '...x......x..x.x'), { level: 0.07, tone: 'd5' }) : null,
      ]),
      bass: voice(bass(ctx, bassLine), rng.pick(['triangle', 'sine']), {
        gain: 0.5,
        lpf: cut(400, 800, energy),
        decay: 0.3,
        sustain: 0.6,
        release: 0.06,
      }),
      chords: pumpPad(ctx, 0.13, [0.2, 1], {
        lpf: cut(700, 2400, energy),
        room: 0.5,
        roomsize: 4,
      }),
      melody: voice(melody(ctx, { density: 0.2 + energy * 0.3, rest: 0.5, range: 7 }), rng.pick(['sine', 'triangle']), {
        gain: 0.18,
        attack: 0.01,
        decay: 0.35,
        sustain: 0.2,
        release: 0.25,
        room: 0.4,
        delay: 0.35,
        delaytime: dotted(ctx),
        delayfeedback: 0.4,
      }),
      extra:
        energy > 0.4
          ? voice(chordBars(ctx, keys), 'triangle', { gain: 0.07, lpf: cut(1200, 2400, energy), decay: 0.18, sustain: 0, room: 0.3 })
          : null,
    };
  },
};

// ---------- Minimal techno ----------
const techno = {
  id: 'techno',
  name: 'Minimal Techno',
  group: 'Electronic',
  blurb: 'Hypnotic pulse, tiny changes, deep low end.',
  bpm: [124, 130],
  modes: ['minor', 'phrygian', 'dorian'],
  progressions: {
    minor: [[0, 0, 0, 0], [0, 0, 5, 5], [0, 0, 3, 0]],
    phrygian: [[0, 0, 0, 0], [0, 0, 1, 1], [0, 0, 0, 6]],
    dorian: [[0, 0, 0, 0], [0, 0, 3, 3]],
  },
  chordSize: 3,
  trim: 1.35,
  build(ctx) {
    const { rng, energy } = ctx;
    const g = rng.pick([
      { k: 'x...x...x...x...', Fk: 'x...x...x.......', s: '....x.......x...', fs: '....x.......x.o.', h: '..x...x...x...x.', fh: '..x...x...x...xx' },
      { k: 'x...x...x...x...', fk: 'x...x...x...x..o', s: '............x...', fs: '.......o....x..o', h: '..xo..x...xo..x.' },
      { k: 'x...x...x...x...', Fk: 'x...x...x...x.x.', s: '....o.......o...', fs: '....o.....o.o..o', h: 'o.x.o.x.o.x.o.xo' },
      { k: 'x...x...x...x..o', Fk: 'x...x...x.....o.', s: '....x.......x...', Fs: '....x.......x.xx', h: '.ox..ox..ox..ox.' },
    ]);
    const bassLine = rng.pick(['.rr..rr..rr..rr.', '..r...r...r..rr.', '.r.r.r.r.r.r.r.o', '...r..r...r..r..']);
    // 3 against 4 percussion: the pattern drifts against the bar
    const blip = rng.pick(['x..x..x..x..x..x', '..x..x....x..x..', '...x.....x....x.']);
    const shape = rng.pick(['0..1..2..0..1...', '0.....2...1.....', '..0..0.3...0..2.']);
    return {
      drums: stackCode([
        drums.kick(groove(ctx, g, 'k'), { level: 0.8, punch: 18, tone: 'a1' }),
        energy > 0.25 ? drums.clap(groove(ctx, g, 's'), { level: 0.16 }) : null,
        drums.hat(hatsFor(groove(ctx, g, 'h'), energy < 0.25 ? 0.4 : energy), { level: 0.05 + energy * 0.05 }),
        energy > 0.6 ? drums.hat('o.oo.o.oo.oo.o.o', { level: 0.025, color: 8000, len: 0.02 }) : null,
        energy > 0.35 ? drums.rim(phrase(ctx, blip, blip, 'x..x..x..xx.xxx.'), { level: 0.06, tone: rng.pick(['a4', 'e5', 'c5']) }) : null,
      ]),
      bass: voice(bass(ctx, bassLine), 'sawtooth', {
        gain: duck(0.34, [0.5, 0.8, 1, 0.8]),
        lpf: cut(220, 600, energy),
        lpq: 3,
        decay: 0.14,
        sustain: 0.3,
        release: 0.04,
      }),
      chords: pumpPad(ctx, 0.08, [0.15, 1], {
        lpf: cut(500, 1400, energy),
        room: 0.6,
        roomsize: 5,
      }),
      melody: `${voice(sequence(ctx, shape), rng.pick(['square', 'triangle']), {
        gain: 0.11,
        lpq: 6,
        decay: 0.1,
        sustain: 0,
        delay: 0.4,
        delaytime: dotted(ctx),
        delayfeedback: 0.45,
      })}.lpf(sine.range(500, ${cut(1100, 2600, energy)}).slow(8))`,
      extra: null,
    };
  },
};

// ---------- Liquid drum and bass ----------
const dnb = {
  id: 'dnb',
  name: 'Liquid Drum & Bass',
  group: 'Electronic',
  blurb: 'Fast rolling breaks under slow, lush chords.',
  bpm: [170, 174],
  modes: ['minor', 'dorian', 'major'],
  progressions: {
    minor: [[0, 5, 2, 6], [5, 6, 0, 0], [3, 4, 0, 0], [0, 3, 5, 6]],
    dorian: [[0, 3, 0, 3], [0, 2, 3, 1]],
    major: [[3, 2, 5, 5], [1, 2, 3, 3], [3, 4, 2, 5]],
  },
  chordSize: 4,
  trim: 1.12,
  build(ctx) {
    const { rng, energy } = ctx;
    const g = rng.pick([
      { k: 'x.........x.....', fk: 'x.x.......x.....', s: '....x.......x...', fs: '....x..o.o..x..o', Fs: '....x..o.o..x.xx', h: 'x.x.x.x.x.x.x.x.' },
      { k: 'x.........xx....', fk: 'x......x..x.....', s: '....x..o.o..x...', fs: '....x..o.o..x.o.', Fs: '....x..o.o..xoxx', h: 'x.xox.x.x.xox.xo' },
      { k: 'x.x.......x.....', fk: 'x.x.......x..x..', s: '....x..o....x..o', fs: '....x....o..x.oo', Fs: '....x..o..x.x.xx', h: 'xoxoxoxoxoxoxoxo' },
      { k: 'x.........x.....', fk: 'x..x......x.....', s: '....x....o..x...', fs: '....x.......xo.o', Fs: '....x...x...xxxx', h: 'o.x.o.x.o.x.o.x.' },
    ]);
    const snare = groove(ctx, g, 's').map((s) => (energy < 0.35 ? s.replace(/o/g, '.') : s));
    const sub = rng.pick(['r_________r_____', 'r_______..r___f_', 'r_____r___r_____', 'r_________o___r_']);
    return {
      drums: stackCode([
        drums.kick(groove(ctx, g, 'k'), { level: 0.72, punch: 20, len: 0.16 }),
        drums.snare(snare, { level: 0.2 + energy * 0.14, color: rng.pick([1500, 1800, 2200]) }),
        drums.hat(hatsFor(groove(ctx, g, 'h'), energy), { level: 0.035 + energy * 0.05 }),
        energy > 0.55 ? drums.openHat(phrase(ctx, '..............x.', '......x.......x.'), { level: 0.045 }) : null,
      ]),
      bass: stackCode([
        voice(bass(ctx, sub), 'sine', { gain: 0.32, attack: 0.01, decay: 0.6, sustain: 0.7, release: 0.08 }),
        energy > 0.35
          ? voice(bass(ctx, sub, { octaveShift: 1 }), 'sawtooth', {
              gain: 0.09,
              lpf: cut(250, 650, energy),
              attack: 0.03,
              sustain: 0.9,
              release: 0.08,
            })
          : null,
      ]),
      chords: pumpPad(ctx, 0.12, [0.2, 0.65, 0.95, 1], {
        lpf: cut(900, 2300, energy),
        room: 0.6,
        roomsize: 5,
      }),
      melody: voice(melody(ctx, { density: 0.2 + energy * 0.25, rest: 0.45, range: 8 }), rng.pick(['sine', 'triangle']), {
        gain: 0.18,
        attack: 0.02,
        decay: 0.5,
        sustain: 0.25,
        release: 0.4,
        room: 0.5,
        delay: 0.4,
        delaytime: dotted(ctx),
        delayfeedback: 0.4,
      }),
      extra:
        energy > 0.3
          ? sway(
              voice(arp(ctx, { steps: energy > 0.7 ? 16 : 8, order: rng.pick(['up', 'updown', 'alberti']), span: 6 }), 'triangle', {
                gain: 0.065,
                lpf: 2400,
                decay: 0.15,
                sustain: 0,
                room: 0.4,
              }),
              4,
            )
          : null,
    };
  },
};

// ---------- Retrowave / synthwave ----------
const retrowave = {
  id: 'retrowave',
  name: 'Retrowave',
  group: 'Retro',
  blurb: 'Neon pads, steady eighth bass, big gated snare.',
  bpm: [86, 104],
  modes: ['minor', 'major', 'dorian'],
  progressions: {
    minor: [[0, 5, 2, 6], [5, 6, 0, 0], [0, 6, 5, 6], [0, 3, 5, 4]],
    major: [[0, 4, 5, 3], [3, 4, 5, 5], [0, 2, 3, 4]],
    dorian: [[0, 3, 6, 3], [0, 6, 3, 0]],
  },
  chordSize: 3,
  trim: 1.48,
  build(ctx) {
    const { rng, energy } = ctx;
    const g = rng.pick([
      { k: 'x.......x.......', fk: 'x.......x.x.....', s: '....x.......x...', fs: '....x.......x.oo', h: 'x.o.x.o.x.o.x.o.' },
      { k: 'x...x...x...x...', Fk: 'x...x...x.......', s: '....x.......x...', fs: '....x.......x..x', h: '..x...x...x...x.' },
      { k: 'x.......x.x.....', fk: 'x......xx.x.....', s: '....x.......x..o', fs: '....x.......x.o.', h: 'xoxoxoxoxoxoxoxo' },
    ]);
    const tomFill = rng.pick(['............x.xx', '..........x.x.x.', '............xxx.']);
    const bassLine = rng.pick(['r.r.r.r.r.r.r.r.', 'r.r.o.r.r.r.o.r.', 'r.o.r.o.r.o.r.o.', 'r.rrr.r.r.rrr.f.']);
    const order = rng.pick(['up', 'updown', 'down']);
    const lead = rng.pick(['triangle', 'sawtooth']);
    return {
      drums: stackCode([
        drums.kick(groove(ctx, g, 'k'), { level: 0.75, punch: 22 }),
        // layered body and noise give the wide retro snare
        drums.snare(groove(ctx, g, 's'), { level: 0.3, color: 1400, len: 0.24 }),
        drums.tom(phrase(ctx, '....x.......x...'), { level: 0.18, tone: 'g2' }),
        drums.hat(hatsFor(groove(ctx, g, 'h'), energy), { level: 0.04 + energy * 0.05 }),
        energy > 0.4 ? drums.tom(phrase(ctx, '................', '................', tomFill), { level: 0.35, tone: 'c3' }) : null,
        energy > 0.7 ? drums.openHat('..............x.', { level: 0.05 }) : null,
      ]),
      bass: voice(bass(ctx, bassLine), 'sawtooth', {
        gain: duck(0.32),
        lpf: cut(350, 900, energy),
        decay: 0.2,
        sustain: 0.5,
        release: 0.05,
      }),
      chords: pumpPad(ctx, 0.15, [0.35, 1], {
        lpf: cut(1000, 2800, energy),
        room: 0.55,
        roomsize: 4,
      }),
      melody: voice(melody(ctx, { density: 0.25 + energy * 0.2, rest: 0.25, range: 7, octave: 4 }), lead, {
        gain: lead === 'sawtooth' ? 0.12 : 0.2,
        lpf: cut(1200, 2200, energy),
        attack: 0.03,
        decay: 0.4,
        sustain: 0.5,
        release: 0.25,
        vib: 4,
        vibmod: 0.12,
        room: 0.45,
        delay: 0.3,
        delaytime: dotted(ctx),
        delayfeedback: 0.35,
      }),
      extra:
        energy > 0.25
          ? sway(
              voice(arp(ctx, { steps: energy > 0.55 ? 16 : 8, order, octaveShift: 0, span: 6 }), rng.pick(['square', 'sawtooth']), {
                gain: duck(0.07),
                lpf: cut(900, 2400, energy),
                decay: 0.12,
                sustain: 0,
                room: 0.25,
              }),
              8,
            )
          : null,
    };
  },
};

// ---------- Darker outrun ----------
const outrun = {
  id: 'outrun',
  name: 'Night Outrun',
  group: 'Retro',
  blurb: 'Darker synthwave: driving bass, cold pads, night road.',
  bpm: [96, 112],
  modes: ['minor', 'phrygian', 'harmonicMinor'],
  progressions: {
    minor: [[0, 0, 5, 6], [0, 5, 3, 4], [0, 6, 5, 4]],
    phrygian: [[0, 1, 0, 6], [0, 0, 1, 1], [0, 5, 1, 0]],
    harmonicMinor: [[0, 5, 3, 4], [0, 0, 3, 4], [0, 3, 5, 4]],
  },
  chordSize: 3,
  chordCenter: 57,
  trim: 1.24,
  build(ctx) {
    const { rng, energy } = ctx;
    const g = rng.pick([
      { k: 'x...x...x...x...', Fk: 'x...x...x...x.xx', s: '....x.......x...', fs: '....x.......x.o.', Fs: '....x...o.o.xoxx', h: 'o.x.o.x.o.x.o.x.' },
      { k: 'x.......x.x.....', fk: 'x.x.....x.x.....', s: '....x.......x...', fs: '....x..o....x..o', Fs: '....x..o....xxxx', h: 'xooxxooxxooxxoox' },
      { k: 'x.....x.x.......', fk: 'x.....x.x.....x.', s: '....x.......x..o', fs: '....x.....o.x.o.', Fs: '....x.o.....x.xx', h: 'x.x.x.x.x.x.x.xx' },
    ]);
    // the bass is the engine of this one: rolling 16ths or galloping figures
    const bassLine = rng.pick(['rrrrrrrrrrrrrrrr', 'r.rrr.rrr.rrr.rr', 'rrorrrorrrorrror', 'rrrorrrorrfrrrfr']);
    const shape = rng.pick(['0123210301232103', '0.3.2.3.1.3.2.3.', '0..3..2..3..1.2.']);
    return {
      drums: stackCode([
        drums.kick(groove(ctx, g, 'k'), { level: 0.78, punch: 24 }),
        drums.snare(groove(ctx, g, 's'), { level: 0.28, color: 1200, len: 0.22 }),
        energy > 0.5 ? drums.clap('....x.......x...', { level: 0.12 }) : null,
        drums.hat(hatsFor(groove(ctx, g, 'h'), energy), { level: 0.035 + energy * 0.05 }),
        energy > 0.35 ? drums.tom(phrase(ctx, '................', '..............x.', '..........x.x.xx'), { level: 0.32, tone: 'a2' }) : null,
      ]),
      bass: voice(bass(ctx, energy < 0.3 ? 'r.r.r.r.r.r.r.r.' : bassLine), 'sawtooth', {
        gain: duck(0.34, [0.25, 0.7, 1, 0.8]),
        lpf: cut(300, 750, energy),
        lpq: 3,
        lpenv: 1.5,
        lpdecay: 0.08,
        decay: 0.12,
        sustain: 0.4,
        release: 0.03,
      }),
      chords: pumpPad(ctx, 0.15, [0.25, 1], {
        lpf: cut(600, 1800, energy),
        room: 0.6,
        roomsize: 5,
      }),
      melody: voice(melody(ctx, { density: 0.12 + energy * 0.2, rest: 0.35, range: 6, octave: 4, leap: 0.1 }), rng.pick(['triangle', 'sine']), {
        gain: 0.17,
        attack: 0.08,
        decay: 0.6,
        sustain: 0.6,
        release: 0.5,
        vib: 4,
        vibmod: 0.15,
        room: 0.6,
        delay: 0.35,
        delaytime: dotted(ctx),
        delayfeedback: 0.4,
      }),
      extra:
        energy > 0.45
          ? voice(sequence(ctx, shape), 'square', {
              gain: 0.06,
              lpf: cut(800, 2000, energy),
              decay: 0.09,
              sustain: 0,
              delay: 0.25,
              delaytime: dotted(ctx),
              delayfeedback: 0.3,
            })
          : null,
    };
  },
};

export default [electro, house, techno, dnb, retrowave, outrun];

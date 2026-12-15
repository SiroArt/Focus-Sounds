// Dark, sub-heavy night-drive electronics. Settings come from an offline analysis of the
// maker's reference albums (tempo ~118-123, minor/modal, low spectral centroid, almost nothing
// above 6 kHz, offbeat eighth bass, sixteenth arps in the mids). All material is original.
import { voice, drums, melody, bass, chordBars, stackCode, bar, fmt } from '../engine/compose.js';
import { noteName } from '../engine/theory.js';

const phrase = (ctx, base, fill = base, big = fill) =>
  Array.from({ length: ctx.bars }, (_, i) => (i % 8 === 7 ? big : i % 4 === 3 ? fill : base));
const groove = (ctx, g, part) => {
  const f = g['f' + part] ?? g[part];
  return phrase(ctx, g[part], f, g['F' + part] ?? f);
};
const thin = (grid, n) => [...grid].map((c, i) => (i % n === 0 ? c : '.')).join('');
const cut = (lo, hi, energy) => Math.round(lo + (hi - lo) * energy);
const dotted = (ctx) => fmt((60 / ctx.bpm) * 0.75);
const duck = (level, shape = [0.35, 0.8, 1, 0.9]) => `[${shape.map((x) => fmt(x * level)).join(' ')}]*4`;

/** Sixteenth arpeggio over the chord tones; `shape` indexes into the chord plus its octave, '.' rests. */
const sequence = (ctx, shape) =>
  ctx.chords.map(({ notes }) => {
    const pool = [...notes, ...notes.map((n) => n + 12)];
    return bar([...shape].map((c) => (c === '.' ? '~' : noteName(pool[+c % pool.length]))));
  });

/** Chord pad retriggered in 8ths with a gain step so it breathes against the kick. */
const pumpPad = (ctx, level, shape, opts) =>
  voice(chordBars(ctx, 'xxxxxxxx'), 'supersaw', {
    gain: `[${shape.map((x) => fmt(x * level)).join(' ')}]*${8 / shape.length}`,
    attack: 0.04,
    decay: 0.3,
    sustain: 0.85,
    release: 0.06,
    ...opts,
  });

// ---------- Neon Grid: four on the floor, offbeat bass, mid arps ----------
const neonGrid = {
  id: 'neon-grid',
  name: 'β Neon Grid',
  group: 'Retro',
  blurb: 'Dark night-drive pulse: sub bass, offbeat eighths, cold arps.',
  bpm: [114, 124],
  modes: ['minor', 'dorian', 'major'],
  progressions: {
    minor: [[0, 0, 5, 6], [0, 5, 2, 6], [0, 3, 5, 4], [0, 6, 5, 6]],
    dorian: [[0, 3, 0, 6], [0, 0, 3, 6]],
    major: [[0, 4, 5, 3], [5, 3, 0, 4]],
  },
  chordSize: 3,
  chordCenter: 55,
  trim: 1,
  build(ctx) {
    const { rng, energy } = ctx;
    const g = rng.pick([
      { k: 'x...x...x...x...', Fk: 'x...x...x...x.xx', s: '....x.......x...', fs: '....x.......x.oo', h: '..x...x...x...x.' },
      { k: 'x...x...x...x...', fk: 'x...x...x..xx...', s: '....x.......x...', fs: '....x.......x..x', h: '..x...x...x.o.x.' },
      { k: 'x...x...x...x...', Fk: 'x...x...x.......', s: '....x.......x...', fs: '....x.......x.o.', h: 'o.x.o.x.o.x.o.x.' },
    ]);
    // bass mostly on the offbeat eighths; the busier ones roll
    const bassLine = rng.pick(['..r...r...r...r.', '..r...r...r...o.', '.rr..rr..rr..rr.', '..rr..r...rr..o.']);
    const shape = rng.pick(['0123210301232103', '0.2.3.2.1.2.3.2.', '0.12.3.2.1.23.2.']);
    const hats = energy < 0.3 ? thin(g.h, 4) : g.h;
    return {
      drums: stackCode([
        drums.kick(groove(ctx, g, 'k'), { level: 0.8, punch: 26, len: 0.24 }),
        drums.snare(groove(ctx, g, 's'), { level: 0.22, color: 1100, len: 0.2 }),
        energy > 0.45 ? drums.clap('....x.......x...', { level: 0.1 }) : null,
        drums.hat(phrase(ctx, hats), { level: 0.03 + energy * 0.04, color: 5500 }),
      ]),
      bass: stackCode([
        voice(bass(ctx, bassLine, { octaveShift: -1 }), 'sine', {
          gain: duck(0.3, [0.3, 0.8, 1, 1]),
          decay: 0.22,
          sustain: 0.7,
          release: 0.04,
        }),
        voice(bass(ctx, bassLine), 'sawtooth', {
          gain: duck(0.27, [0.3, 0.8, 1, 0.9]),
          lpf: cut(220, 520, energy),
          lpq: 2,
          lpenv: 1.2,
          lpdecay: 0.1,
          decay: 0.16,
          sustain: 0.5,
          release: 0.03,
        }),
      ]),
      chords: pumpPad(ctx, 0.14, [0.3, 1], {
        lpf: cut(500, 1300, energy),
        room: 0.65,
        roomsize: 6,
      }),
      melody: voice(melody(ctx, { density: 0.1 + energy * 0.15, rest: 0.45, range: 6, octave: 4, leap: 0.1 }), 'triangle', {
        gain: 0.16,
        attack: 0.1,
        decay: 0.7,
        sustain: 0.6,
        release: 0.6,
        vib: 4,
        vibmod: 0.12,
        room: 0.7,
        delay: 0.35,
        delaytime: dotted(ctx),
        delayfeedback: 0.45,
      }),
      extra:
        energy > 0.3
          ? voice(sequence(ctx, shape), 'sawtooth', {
              gain: 0.05,
              lpf: cut(600, 1500, energy),
              decay: 0.09,
              sustain: 0,
              pan: 0.4,
              delay: 0.3,
              delaytime: dotted(ctx),
              delayfeedback: 0.35,
            })
          : null,
    };
  },
};

// ---------- Grid Strings: slow, wide, a low pulsing eighth ostinato ----------
const gridStrings = {
  id: 'grid-strings',
  name: 'β Grid Strings',
  group: 'Retro',
  blurb: 'Slow cinematic pads over a low pulsing eighth line.',
  bpm: [90, 104],
  modes: ['minor', 'dorian'],
  progressions: {
    minor: [[0, 5, 2, 6], [0, 3, 5, 4], [0, 0, 5, 3]],
    dorian: [[0, 3, 0, 6], [0, 6, 3, 0]],
  },
  chordSize: 4,
  chordCenter: 52,
  trim: 1.3,
  build(ctx) {
    const { rng, energy } = ctx;
    const pulse = rng.pick(['rrrrrrrr', 'rrrorrrr', 'rrrrrrro']);
    return {
      drums: stackCode([
        energy > 0.2 ? drums.kick('x...............', { level: 0.55, punch: 20, len: 0.3 }) : null,
        energy > 0.5 ? drums.kick(phrase(ctx, '........x.......'), { level: 0.45, punch: 20, len: 0.3 }) : null,
        energy > 0.4 ? drums.snare(phrase(ctx, '........x.......'), { level: 0.2, color: 900, len: 0.3 }) : null,
        energy > 0.6 ? drums.hat('..x...x...x...x.', { level: 0.03, color: 5000 }) : null,
      ]),
      bass: voice(bass(ctx, pulse), 'sawtooth', {
        gain: 0.28,
        lpf: cut(250, 600, energy),
        lpq: 1,
        decay: 0.14,
        sustain: 0.55,
        release: 0.04,
      }),
      chords: voice(chordBars(ctx, 'x'), 'supersaw', {
        gain: 0.17,
        attack: 0.9,
        decay: 0.5,
        sustain: 0.9,
        release: 0.8,
        lpf: cut(700, 1700, energy),
        room: 0.75,
        roomsize: 7,
      }),
      melody: voice(melody(ctx, { density: 0.08 + energy * 0.1, rest: 0.5, range: 6, octave: 4, leap: 0.12 }), 'triangle', {
        gain: 0.17,
        attack: 0.15,
        decay: 0.9,
        sustain: 0.6,
        release: 0.9,
        vib: 4.5,
        vibmod: 0.15,
        room: 0.8,
        delay: 0.4,
        delaytime: dotted(ctx),
        delayfeedback: 0.45,
      }),
      extra: null,
    };
  },
};

export default [neonGrid, gridStrings];

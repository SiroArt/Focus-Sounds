// Calm, low-surprise music meant to sit behind concentration work.
import { voice, drums, melody, arp, bass, chordBars, stackCode, bars } from '../engine/compose.js';

const lofi = {
  id: 'lofi',
  name: 'Lo-Fi Focus',
  group: 'Focus',
  blurb: 'Mellow sevenths, dusty half-asleep drums.',
  bpm: [70, 84],
  modes: ['major', 'dorian', 'minor'],
  progressions: {
    major: [[1, 4, 0, 5], [3, 2, 1, 0], [0, 5, 1, 4]],
    dorian: [[0, 3, 0, 3], [0, 3, 6, 2]],
    minor: [[0, 3, 6, 2], [0, 5, 3, 4], [5, 4, 0, 0]],
  },
  chordSize: 4,
  trim: 1,
  build(ctx) {
    const { rng, energy } = ctx;
    const kick = rng.pick(['x......x..x.....', 'x.........x.....', 'x.....x...x.....']);
    const hats = energy > 0.55 ? 'x.o.x.o.x.o.x.oo' : 'x...x...x...x...';
    return {
      drums: stackCode([
        drums.kick(kick, { level: 0.7, punch: 18 }),
        drums.snare('....x.......x...', { level: 0.28, color: 1500 }),
        drums.hat(hats, { level: 0.1 }),
      ]),
      bass: voice(bass(ctx, rng.pick(['r___.._r..f_....', 'r_______..r_f___', 'r__.r___....f_..'])), 'triangle', {
        gain: 0.55,
        lpf: 500,
        release: 0.08,
      }),
      chords: voice(chordBars(ctx, rng.pick(['x___..x_', 'x_______', 'x__x__..'])), 'triangle', {
        gain: 0.22,
        lpf: 1600,
        attack: 0.02,
        decay: 0.6,
        sustain: 0.5,
        release: 0.3,
        room: 0.35,
      }),
      melody: voice(melody(ctx, { density: 0.3 + energy * 0.25, rest: 0.4, range: 7 }), 'sine', {
        gain: 0.26,
        attack: 0.01,
        decay: 0.4,
        sustain: 0.3,
        release: 0.2,
        delay: 0.25,
        delaytime: 60 / ctx.bpm * 0.75,
        delayfeedback: 0.3,
        room: 0.3,
      }),
      extra: `s("pink*8").hpf(5000).lpf(9000).decay(0.2).sustain(0).gain("${bars(['[.012 .02 .008 .016]'])}")`,
    };
  },
};

const ambient = {
  id: 'ambient',
  name: 'Deep Ambient',
  group: 'Focus',
  blurb: 'No drums. Slow pads that barely move.',
  bpm: [56, 66],
  modes: ['lydian', 'major', 'dorian'],
  progressions: {
    lydian: [[0, 1, 0, 1], [0, 4, 1, 0]],
    major: [[0, 3, 0, 3], [0, 5, 3, 3]],
    dorian: [[0, 3, 0, 6]],
  },
  chordSize: 5,
  trim: 1,
  build(ctx) {
    const { energy } = ctx;
    const hold = ctx.chords.map((c) => c);
    return {
      drums: null,
      bass: voice(bass(ctx, 'r_______', { octaveShift: 0 }), 'sine', { gain: 0.35, attack: 0.8, sustain: 1, release: 1.5 }),
      chords: voice(chordBars({ chords: hold }, 'x'), 'sawtooth', {
        gain: 0.1,
        lpf: 700 + Math.round(energy * 500),
        attack: 1.2,
        sustain: 1,
        release: 2.5,
        room: 0.8,
        roomsize: 6,
      }),
      melody: voice(melody(ctx, { density: 0.15, rest: 0.8, steps: 8, range: 8 }), 'sine', {
        gain: 0.16,
        attack: 0.05,
        decay: 1.2,
        sustain: 0.2,
        release: 1.5,
        room: 0.8,
        roomsize: 6,
        delay: 0.4,
        delaytime: 0.5,
        delayfeedback: 0.45,
      }),
      extra: voice(arp(ctx, { steps: 4, order: 'random', octaveShift: 1 }), 'triangle', {
        gain: 0.05,
        attack: 0.3,
        release: 1,
        room: 0.9,
        roomsize: 6,
        pan: 'sine',
      }).replace('.pan("sine")', '.pan(sine.range(0.2, 0.8).slow(7))'),
    };
  },
};

export default [lofi, ambient];

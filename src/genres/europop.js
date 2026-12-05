// Dance-pop styles: bright and driving, but rounded off on top so they can sit behind work.
import { voice, drums, arp, bass, chordBars, stackCode, bar, fmt } from '../engine/compose.js';
import { noteName, degreeToMidi } from '../engine/theory.js';

// ---------- shared helpers ----------
/** One grid per bar: `fill` on every 4th bar, `big` on every 8th. */
const phrase = (ctx, base, fill = base, big = fill) =>
  Array.from({ length: ctx.bars }, (_, i) => (i % 8 === 7 ? big : i % 4 === 3 ? fill : base));

const cut = (lo, hi, energy) => Math.round(lo + (hi - lo) * energy);
const dotted = (ctx) => fmt((60 / ctx.bpm) * 0.75);

/** Gain per step as mini notation: a fake sidechain that ducks on each beat. */
const duck = (level, shape) => `[${shape.map((x) => fmt(x * level)).join(' ')}]*4`;

/**
 * Hook: a short written rhythm and shape that follows each chord, arranged A A' A B.
 * A rhythm is 16 steps: n = new note, _ = hold, . = rest. A shape lists scale steps above the chord root.
 */
function hook(ctx, rhythms, shapes) {
  const { rng, chords, mode, keyPc } = ctx;
  const [ra, rb] = [rng.pick(rhythms), rng.pick(rhythms)];
  const a = rng.pick(shapes);
  const b = rng.pick(shapes.filter((x) => x !== a));
  const tail = rng.pick([1, -1, 2]);
  return chords.map(({ degree }, i) => {
    const place = i % 4;
    const rhythm = place === 3 ? rb : ra;
    const shape = place === 3 ? b : a;
    const count = [...rhythm].filter((c) => c === 'n').length;
    // keep every bar's anchor between E4 and D#5 so the lead never gets shrill
    let base = 60 + keyPc;
    const root = degreeToMidi(base, mode, degree);
    base -= 12 * Math.floor((root - 64) / 12);
    let k = 0;
    const steps = [...rhythm].map((c) => {
      if (c === '_') return '_';
      if (c !== 'n') return '~';
      let offset = shape[k % shape.length];
      if (place === 1 && k === count - 1) offset += tail; // answer phrase ends differently
      k++;
      return noteName(degreeToMidi(base, mode, degree + offset));
    });
    // the section closes by holding the chord root
    if (i === chords.length - 1) steps.splice(8, 8, noteName(degreeToMidi(base, mode, degree)), '_', '_', '_', '_', '_', '~', '~');
    return bar(steps);
  });
}

// ---------- Eurodance ----------
const eurodance = {
  id: 'eurodance',
  name: 'Eurodance',
  group: 'Pop',
  blurb: 'Four on the floor, offbeat bass, soft stabs and a bright hook.',
  bpm: [134, 140],
  modes: ['minor'],
  // i-VI-III-VII and its rotations
  progressions: {
    minor: [[0, 5, 2, 6], [0, 5, 2, 6], [0, 5, 2, 6], [5, 2, 6, 0], [5, 6, 0, 0]],
  },
  chordSize: 3,
  chordCenter: 60,
  trim: 1.13,
  build(ctx) {
    const { rng, energy } = ctx;
    const g = rng.pick([
      { h: '..x...x...x...x.', t: 'o..oo..oo..oo..o', fk: 'x...x...x...x.x.', fs: '....x.......x..o', big: '....x...o.o.xoxx' },
      { h: '..x...x...x...x.', t: 'oo.ooo.ooo.ooo.o', fk: 'x...x...x...x...', fs: '....x.......x.oo', big: '....x.......xxxx' },
      { h: '..x...x...x...xo', t: '.o.o.o.o.o.o.o.o', fk: 'x...x...x...x..x', fs: '....x..o....x...', big: '....x..o.o..x.xx' },
      { h: '..x..ox...x..ox.', t: 'o...o...o...o...', fk: 'x...x...x...x.o.', fs: '....x.......xo.o', big: '....o...o.o.oxxx' },
    ]);
    // bass sits on steps 2, 6, 10, 14; some variants add a pickup or hold
    const bassLine = rng.pick(['..r...r...r...r.', '..r_..r_..r_..r_', '..r...r...r...o.', '..r...ro..r...ro', '..rr..r...rr..r.']);
    const stabRhythm = rng.pick(['..x...x...x...x.', 'x..x..x...x..x..', '...x..x....x..x.', 'x..x..x..x..x.x.']);
    const piano = rng.chance(0.5);
    const lead = rng.pick(['triangle', 'square', 'pulse']);
    const order = rng.pick(['up', 'updown', 'alberti']);
    const rhythms = [
      'n__n__n_n_n_n___',
      'n_n_..n_n__n__n_',
      'n__n__n___n_n_n_',
      '..n_n_n_n__n____',
      'n_nn..n_n_nn..n_',
      'n___n_n_.n_n__n_',
    ];
    const shapes = [
      [4, 4, 2, 4, 5, 4, 2],
      [0, 2, 4, 2, 4, 5, 4],
      [7, 6, 4, 4, 2, 4, 2],
      [2, 4, 4, 7, 6, 4, 2],
      [4, 2, 0, 2, 4, 7, 4],
    ];
    const stabs = chordBars(ctx, stabRhythm);
    return {
      drums: stackCode([
        drums.kick(phrase(ctx, 'x...x...x...x...', g.fk, energy > 0.4 ? 'x...x...x.......' : g.fk), { level: 0.76, punch: 22 }),
        energy > 0.25 ? drums.clap(phrase(ctx, '....x.......x...', g.fs, energy > 0.6 ? g.big : g.fs), { level: 0.19 }) : null,
        drums.openHat(g.h, { level: 0.025 + energy * 0.045, len: 0.09 + energy * 0.06 }),
        energy > 0.4 ? drums.hat(g.t, { level: 0.025 + energy * 0.035 }) : null,
        energy > 0.75 ? drums.snare('....x.......x...', { level: 0.1, color: 1700 }) : null,
      ]),
      bass: stackCode([
        voice(bass(ctx, bassLine), 'sawtooth', {
          gain: 0.34,
          lpf: cut(350, 1000, energy),
          lpq: 3,
          lpenv: 1.5,
          lpdecay: 0.1,
          decay: 0.18,
          sustain: 0.55,
          release: 0.04,
        }),
        voice(bass(ctx, bassLine), 'sine', { gain: 0.24, decay: 0.2, sustain: 0.6, release: 0.04 }),
      ]),
      chords: stackCode([
        piano
          ? voice(stabs, 'triangle', {
              gain: 0.1,
              fmi: fmt(0.6 + energy * 0.7),
              fmh: 1,
              lpf: cut(1200, 2800, energy),
              decay: 0.22,
              sustain: 0.1,
              release: 0.08,
              room: 0.3,
            })
          : voice(stabs, 'supersaw', {
              gain: 0.12,
              lpf: cut(900, 2500, energy),
              attack: 0.01,
              decay: 0.16,
              sustain: 0.25,
              release: 0.08,
              room: 0.3,
            }),
        // quiet bed underneath so the harmony never drops out between stabs
        voice(chordBars(ctx, 'x_______x_______'), 'supersaw', {
          gain: fmt(0.075 - energy * 0.025),
          lpf: cut(700, 1500, energy),
          attack: 0.12,
          sustain: 0.8,
          release: 0.12,
          room: 0.4,
        }),
      ]),
      melody: voice(hook(ctx, rhythms, shapes), lead, {
        gain: lead === 'triangle' ? 0.2 : 0.085,
        lpf: cut(1300, 2300, energy),
        attack: 0.015,
        decay: 0.25,
        sustain: 0.45,
        release: 0.12,
        room: 0.3,
        delay: 0.22,
        delaytime: dotted(ctx),
        delayfeedback: 0.3,
      }),
      extra:
        energy > 0.55
          ? voice(arp(ctx, { steps: 16, order, span: 6 }), 'triangle', {
              gain: 0.06,
              lpf: cut(1200, 2400, energy),
              decay: 0.09,
              sustain: 0,
              room: 0.25,
            })
          : null,
    };
  },
};

// ---------- Italo disco ----------
const italo = {
  id: 'italo-disco',
  name: 'Italo Disco',
  group: 'Pop',
  blurb: 'Bubbling octave bass, glassy arps, warm machine romance.',
  bpm: [115, 125],
  modes: ['minor', 'dorian'],
  progressions: {
    minor: [[0, 5, 2, 6], [0, 0, 5, 6], [0, 3, 6, 2], [5, 6, 0, 0], [0, 6, 5, 6]],
    dorian: [[0, 3, 0, 3], [0, 6, 3, 0], [0, 2, 3, 6]],
  },
  chordSize: 3,
  chordCenter: 60,
  trim: 1.27,
  build(ctx) {
    const { rng, energy } = ctx;
    const g = rng.pick([
      { h: '..x...x...x...x.', t: 'xoxoxoxoxoxoxoxo', fk: 'x...x...x...x...', fs: '....x.......x..o', toms: '............x.x.' },
      { h: '..x...x...x...x.', t: 'o.o.o.o.o.o.o.o.', fk: 'x...x...x...x.x.', fs: '....x.......x...', toms: '..........x.x.xx' },
      { h: '......x.......x.', t: 'x.oox.oox.oox.oo', fk: 'x...x...x...x..x', fs: '....x.......x.o.', toms: '........x..x..x.' },
      { h: '..x...x...x...x.', t: '.ooo.ooo.ooo.ooo', fk: 'x...x...x.x.x...', fs: '....x..o....x...', toms: '.............xxx' },
    ]);
    const bassLine = rng.pick(['rorororororororo', 'rorororororororo', 'rrorrrorrrorrror', 'rororororororofo', 'rorororofofororo']);
    const bassSound = rng.pick(['sawtooth', 'square']);
    const tom = rng.pick(['a2', 'c3', 'e3']);
    const order = rng.pick(['up', 'updown', 'down', 'alberti']);
    const arpSound = rng.pick(['triangle', 'square']);
    const lead = rng.pick(['triangle', 'sine', 'sawtooth']);
    const comp = rng.pick(['x_______x_______', 'x_____x_____x___', 'x_______________']);
    const rhythms = [
      'n_____n_n___n___',
      'n___n___n_n_n___',
      '..n_n___n_____n_',
      'n_____n_____n_n_',
      'n__n__n_____....',
    ];
    const shapes = [
      [4, 2, 4, 0],
      [0, 4, 2, 1],
      [7, 4, 6, 4],
      [2, 4, 7, 6],
      [4, 5, 4, 2],
    ];
    return {
      drums: stackCode([
        drums.kick(phrase(ctx, 'x...x...x...x...', g.fk), { level: 0.74, punch: 20, tone: 'b1' }),
        energy > 0.2 ? drums.clap(phrase(ctx, '....x.......x...', g.fs), { level: 0.17 }) : null,
        energy > 0.2 ? drums.openHat(g.h, { level: 0.02 + energy * 0.035, len: 0.1 }) : null,
        drums.hat(energy > 0.45 ? g.t : '..x...x...x...x.', { level: 0.025 + energy * 0.03, color: 6500 }),
        energy > 0.35
          ? drums.tom(phrase(ctx, '................', energy > 0.7 ? g.toms : '................', g.toms), { level: 0.25, tone: tom })
          : null,
      ]),
      bass: voice(bass(ctx, energy < 0.2 ? 'r.o.r.o.r.o.r.o.' : bassLine), bassSound, {
        gain: duck(bassSound === 'square' ? 0.28 : 0.37, [0.55, 0.85, 1, 0.85]),
        lpf: cut(350, 1100, energy),
        lpq: 3,
        lpenv: 2,
        lpdecay: 0.08,
        decay: 0.11,
        sustain: 0.35,
        release: 0.03,
      }),
      chords: voice(chordBars(ctx, comp), 'supersaw', {
        gain: 0.11,
        lpf: cut(800, 2000, energy),
        attack: 0.08,
        decay: 0.5,
        sustain: 0.75,
        release: 0.15,
        room: 0.45,
        roomsize: 4,
      }),
      melody:
        energy > 0.15
          ? voice(hook(ctx, rhythms, shapes), lead, {
              gain: lead === 'sawtooth' ? 0.1 : 0.18,
              lpf: cut(1200, 2100, energy),
              attack: 0.025,
              decay: 0.4,
              sustain: 0.45,
              release: 0.2,
              vib: 4.5,
              vibmod: 0.1,
              room: 0.4,
              delay: 0.3,
              delaytime: dotted(ctx),
              delayfeedback: 0.35,
            })
          : null,
      extra: voice(arp(ctx, { steps: energy > 0.3 ? 16 : 8, order, span: 6 }), arpSound, {
        gain: fmt((arpSound === 'square' ? 0.045 : 0.1) * (0.8 + energy * 0.4)),
        lpf: cut(900, 2600, energy),
        decay: 0.1,
        sustain: 0,
        delay: 0.2,
        delaytime: dotted(ctx),
        delayfeedback: 0.3,
        room: 0.25,
      }),
    };
  },
};

export default [eurodance, italo];

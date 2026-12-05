// Original music in the style of video game soundtracks. All melodies are generated here.
import { voice, drums, arp, chordBars, stackCode, bar } from '../engine/compose.js';
import { noteName, degreeToMidi } from '../engine/theory.js';

const mod7 = (d) => ((d % 7) + 7) % 7;

/** Nearest scale degree to `d` that belongs to the chord. */
function snap(chord, d) {
  const tones = chord.degrees.slice(0, 3).map(mod7);
  for (let off = 0; off < 7; off++) {
    for (const c of [d + off, d - off]) if (tones.includes(mod7(c))) return c;
  }
  return d;
}

/**
 * Hook-based melody. `rhythms` are step strings (x onset, _ hold, . rest), `beat` = steps per beat.
 * Two motifs are drawn once and arranged A A' A B, so the tune repeats and then answers itself.
 */
function hook(ctx, rhythms, { octave = 5, beat = 4, range = [-3, 8] } = {}) {
  const { rng, chords, mode, keyPc } = ctx;
  const base = 12 * (octave + 1) + keyPc - (keyPc > 6 ? 12 : 0); // keep every key in a soft register
  const makeMotif = () => {
    const rhythm = rng.pick(rhythms);
    let dir = rng.pick([-1, 1]);
    const moves = [...rhythm].map(() => {
      if (rng.chance(0.25)) dir = -dir;
      return dir * rng.weighted([[1, 6], [2, 3], [0, 1], [3, 1]]);
    });
    return { rhythm, moves, start: rng.pick([0, 2, 4]) };
  };
  const A = makeMotif();
  const B = makeMotif();
  const tail = rng.pick([-2, -1, 1, 2]);

  return chords.map((chord, i) => {
    const phrase = i % 4;
    const motif = phrase === 3 ? B : A;
    const last = i === chords.length - 1;
    let pos = snap(chord, motif.start);
    let seen = 0;
    const out = [...motif.rhythm].map((r, s) => {
      if (r === '_') return '_';
      if (r !== 'x') return '~';
      if (seen++) pos += motif.moves[s];
      if (phrase === 1 && s >= motif.rhythm.length - beat) pos += tail; // A': new ending
      if (pos > range[1]) pos -= 4;
      if (pos < range[0]) pos += 4;
      if (s % beat === 0) pos = snap(chord, pos);
      return noteName(degreeToMidi(base, mode, pos));
    });
    if (last) {
      // cadence: settle on the chord tone closest to the tonic and hold
      const half = out.length / 2;
      out[half] = noteName(degreeToMidi(base, mode, snap(chord, 0)));
      for (let s = half + 1; s < out.length; s++) out[s] = s < out.length - beat / 2 ? '_' : '~';
    }
    if (out[0] === '_') out[0] = '~';
    return bar(out);
  });
}

/**
 * Bass from step patterns. r root, t third, f fifth, s sixth, b seventh, o octave,
 * a = half step below the next bar's root, _ hold, . rest.
 */
function line(ctx, pattern) {
  const { chords, mode, keyPc } = ctx;
  return chords.map((chord, i) => {
    const base = 36 + keyPc;
    const iv = (n) => degreeToMidi(base, mode, chord.degree + n) - degreeToMidi(base, mode, chord.degree);
    const next = chords[(i + 1) % chords.length].root;
    const offs = { r: 0, t: iv(2), f: iv(4), s: iv(5), b: iv(6), o: 12 };
    return bar(
      [...pattern].map((c) =>
        c === '_' ? '_' : c === 'a' ? noteName(next - 1) : c in offs ? noteName(chord.root + offs[c]) : '~',
      ),
    );
  });
}

const echo = (ctx, amount = 0.2, beats = 0.75) => ({
  delay: amount,
  delaytime: +((60 / ctx.bpm) * beats).toFixed(3),
  delayfeedback: 0.28,
});

const chip8 = {
  id: 'chip8',
  name: '8-Bit Console',
  group: 'Game',
  blurb: 'Soft pulse leads, triangle bass, noise drums and quick arpeggios.',
  bpm: [100, 120],
  modes: ['major', 'minor', 'dorian'],
  progressions: {
    major: [[0, 4, 5, 3], [0, 3, 4, 3], [0, 5, 3, 4]],
    minor: [[0, 5, 6, 0], [0, 3, 6, 2], [0, 6, 5, 6]],
    dorian: [[0, 3, 0, 6], [0, 2, 3, 3]],
  },
  trim: 1,
  build(ctx) {
    const { rng, energy } = ctx;
    const lead = hook(ctx, [
      'x_x_x___x_x_x___', 'x___x_x_x_____..', 'x__x__x_x___x_x_', 'x_xxx___x___..x_', 'x_____x_x_x_x___',
    ]);
    const duty = rng.pick([0.25, 0.5, 0.75]);
    const arpBars = arp(ctx, { steps: energy > 0.35 ? 16 : 8, order: rng.pick(['up', 'updown', 'down']), span: 4 });
    return {
      drums: stackCode([
        drums.kick(rng.pick(['x.......x.......', 'x.....x.x.......', 'x.......x.x.....']), { level: 0.6 }),
        energy > 0.15 && drums.snare('....x.......x...', { level: 0.2, color: 1600, len: 0.1 }),
        drums.hat(energy > 0.65 ? 'x.o.x.o.x.o.x.oo' : rng.pick(['x...x...x...x...', '..x...x...x...x.']), {
          level: 0.07,
          len: 0.025,
          color: 6000,
        }),
      ]),
      bass: voice(line(ctx, rng.pick(['r_..r_o.r_..f_o.', 'r_r_..r_f_f_..f_', 'r___o_r_f___o_f_'])), 'triangle', {
        gain: 0.5,
        lpf: 900,
        release: 0.05,
      }),
      chords: `${voice(arpBars, 'pulse', {
        gain: 0.065,
        decay: 0.09,
        sustain: 0.2,
        release: 0.04,
        lpf: 1400 + Math.round(energy * 900),
        pan: 0.35,
      })}.pw(${rng.pick([0.2, 0.35])})`,
      melody: `${voice(lead, 'pulse', {
        gain: 0.12,
        attack: 0.01,
        decay: 0.2,
        sustain: 0.55,
        release: 0.08,
        lpf: 2000 + Math.round(energy * 600),
        pan: 0.58,
      })}.pw(${duty})`,
      // second pulse channel: a thinner, quieter copy a dotted eighth behind (classic console echo)
      extra: `${voice(lead, 'pulse', {
        gain: 0.05,
        attack: 0.01,
        decay: 0.15,
        sustain: 0.4,
        release: 0.06,
        lpf: 1500,
        pan: 0.25,
      })}.pw(0.6).late(0.1875)`,
    };
  },
};

const bit16 = {
  id: 'bit16',
  name: '16-Bit Era',
  group: 'Game',
  blurb: 'Warm FM keys, slapped bass and a roomy console sheen.',
  bpm: [92, 112],
  modes: ['dorian', 'major', 'minor'],
  progressions: {
    dorian: [[0, 3, 0, 3], [0, 6, 3, 4]],
    major: [[3, 4, 2, 5], [0, 5, 1, 4], [0, 2, 3, 4]],
    minor: [[0, 5, 2, 6], [0, 3, 5, 4]],
  },
  chordSize: 4,
  trim: 1.12,
  build(ctx) {
    const { rng, energy } = ctx;
    const lead = hook(ctx, [
      'x_____x_x___x___', 'x__x__x_____x_x_', '..x_x_x___x_____', 'x___x__x__x_____', 'x_x___x_x_______',
    ]);
    const keys = rng.pick([{ fmh: 1, fmi: 1.2 }, { fmh: 2, fmi: 0.9 }, { fmh: 4, fmi: 0.5 }]);
    return {
      drums: stackCode([
        drums.kick(rng.pick(['x.....x.x.......', 'x..x....x.x.....', 'x.......x..x....']), { level: 0.65 }),
        drums.snare('....x.......x...', { level: 0.28, color: 1500, len: 0.16 }),
        drums.hat(energy > 0.5 ? 'x.o.x.o.x.o.x.o.' : 'x...x...x...x...', { level: 0.08 }),
        energy > 0.7 && drums.openHat('..............x.', { level: 0.06 }),
      ]),
      bass: voice(line(ctx, rng.pick(['r_.r..o.r_.f..b.', 'r..or_..f.r..ob.', 'r_..o.r_..r.f_o.'])), 'triangle', {
        gain: 0.48,
        fmh: 1,
        fmi: 2,
        lpf: 800 + Math.round(energy * 500),
        decay: 0.22,
        sustain: 0.3,
        release: 0.06,
      }),
      chords: voice(chordBars(ctx, rng.pick(['x_____x_________', 'x_______x_______', 'x__x__x_________'])), 'sine', {
        gain: 0.13,
        ...keys,
        lpf: 2400,
        attack: 0.01,
        decay: 0.7,
        sustain: 0.4,
        release: 0.3,
        room: 0.4,
      }),
      melody: voice(lead, rng.pick(['sine', 'triangle']), {
        gain: 0.23,
        fmh: rng.pick([1, 2, 3]),
        fmi: 0.9,
        lpf: 2300 + Math.round(energy * 700),
        attack: 0.015,
        decay: 0.4,
        sustain: 0.5,
        release: 0.2,
        vib: 4.5,
        vibmod: 0.12,
        room: 0.4,
        ...echo(ctx, 0.2),
      }),
      extra:
        energy > 0.3
          ? voice(arp(ctx, { steps: 8, order: rng.pick(['up', 'alberti']), octaveShift: 1 }), 'sine', {
              gain: 0.06,
              fmh: 3,
              fmi: 0.8,
              decay: 0.18,
              sustain: 0,
              room: 0.5,
              pan: 0.7,
            })
          : null,
    };
  },
};

const adventure = {
  id: 'adventure',
  name: 'Overworld Adventure',
  group: 'Game',
  blurb: 'Breathy flute and harp over wide, wondrous country.',
  bpm: [86, 104],
  modes: ['lydian', 'mixolydian', 'major'],
  progressions: {
    lydian: [[0, 1, 0, 1], [0, 1, 6, 0], [0, 4, 1, 0]],
    mixolydian: [[0, 6, 3, 0], [0, 3, 6, 3], [0, 4, 6, 3]],
    major: [[0, 4, 5, 3], [0, 2, 3, 4]],
  },
  trim: 1,
  build(ctx) {
    const { rng, energy } = ctx;
    const lead = hook(ctx, [
      'x_______x___x___', 'x_____x_x_______', 'x___x___x_______', 'x_________x_x___', 'x_____x_____x_x_',
    ]);
    const harp = arp(ctx, { steps: energy > 0.4 ? 12 : 6, order: rng.pick(['up', 'updown']), span: 6 });
    return {
      drums: stackCode([
        drums.tom(rng.pick(['x...............', 'x.........o.....', 'x.......o.o.....']), { level: 0.4, tone: 'c2' }),
        energy > 0.35 && drums.snare(rng.pick(['....o.......o.oo', '............o.o.']), { level: 0.1, len: 0.08 }),
        energy > 0.6 && drums.hat('x.o.x.o.x.o.x.o.', { level: 0.05 }),
      ]),
      bass: voice(line(ctx, rng.pick(['r_______f_______', 'r_____r_f_______', 'r___________f___'])), 'triangle', {
        gain: 0.45,
        lpf: 600,
        attack: 0.02,
        release: 0.2,
      }),
      chords: voice(chordBars(ctx, 'x'), 'sawtooth', {
        gain: 0.065,
        lpf: 800 + Math.round(energy * 700),
        attack: 0.35,
        sustain: 1,
        release: 0.8,
        room: 0.6,
        roomsize: 4,
      }),
      melody: voice(lead, rng.pick(['sine', 'sine', 'triangle']), {
        gain: 0.25,
        lpf: 2400,
        attack: 0.06,
        decay: 0.3,
        sustain: 0.75,
        release: 0.3,
        vib: 5,
        vibmod: 0.18,
        room: 0.55,
        roomsize: 4,
        ...echo(ctx, 0.22, 1.5),
      }),
      extra: voice(harp, 'triangle', {
        gain: 0.13,
        lpf: 2600,
        decay: 0.5,
        sustain: 0,
        release: 0.4,
        room: 0.55,
        roomsize: 4,
        pan: 0.3,
      }),
    };
  },
};

const village = {
  id: 'village',
  name: 'Cozy Village',
  group: 'Game',
  blurb: 'A calm little town: plucked strings and a whistled tune.',
  bpm: [76, 92],
  modes: ['major', 'lydian', 'mixolydian'],
  progressions: {
    major: [[0, 5, 1, 4], [0, 2, 3, 4], [0, 3, 0, 4]],
    lydian: [[0, 1, 0, 4], [0, 4, 1, 0]],
    mixolydian: [[0, 3, 6, 0], [0, 4, 3, 0]],
  },
  trim: 1.52,
  build(ctx) {
    const { rng, energy } = ctx;
    const lead = hook(ctx, [
      'x___x_x_x___....', 'x_x_x___x_______', 'x_____x_x___x___', '..x_x___x_x_x___', 'x__xx___x___x___',
    ]);
    const comp = rng.pick(['..x...x...x...x.', '....x.......x...', '..x...x...x..x..']);
    return {
      drums: stackCode([
        drums.kick('x.......x.......', { level: 0.4, punch: 14 }),
        energy > 0.25 && drums.rim(rng.pick(['....x.......x...', '....x.......x.o.']), { level: 0.1, tone: 'a4' }),
        energy > 0.55 && drums.hat('..o...x...o...x.', { level: 0.05 }),
      ]),
      bass: voice(line(ctx, rng.pick(['r___....f___....', 'r___....f___..t_', 'r_____t_f___....'])), 'triangle', {
        gain: 0.5,
        lpf: 650,
        decay: 0.5,
        sustain: 0.4,
        release: 0.1,
      }),
      chords: voice(chordBars(ctx, comp), 'triangle', {
        gain: 0.13,
        lpf: 2000,
        decay: 0.25,
        sustain: 0.1,
        release: 0.15,
        room: 0.3,
      }),
      melody: voice(lead, rng.pick(['sine', 'triangle']), {
        gain: 0.23,
        lpf: 2200,
        attack: 0.03,
        decay: 0.3,
        sustain: 0.6,
        release: 0.2,
        vib: 5,
        vibmod: 0.1,
        room: 0.35,
      }),
      extra:
        energy > 0.2
          ? voice(arp(ctx, { steps: 8, order: rng.pick(['alberti', 'updown']), octaveShift: 1 }), 'sine', {
              gain: 0.075,
              fmh: 4,
              fmi: 0.4,
              decay: 0.22,
              sustain: 0,
              release: 0.2,
              room: 0.45,
              pan: 0.68,
            })
          : null,
    };
  },
};

// Swung genres use 12 steps per bar (triplet eighths).
const platformer = {
  id: 'platformer',
  noFill: true, // swung 12-step grid; the straight 16-step fill would trip it
  name: 'Jump & Run',
  group: 'Game',
  blurb: 'Bouncy swung hops, inspired by classic platform games.',
  bpm: [100, 118],
  modes: ['major', 'mixolydian'],
  progressions: {
    major: [[0, 3, 4, 0], [0, 5, 1, 4], [0, 0, 3, 4]],
    mixolydian: [[0, 3, 0, 6], [0, 6, 3, 0]],
  },
  trim: 1.38,
  build(ctx) {
    const { rng, energy } = ctx;
    const lead = hook(
      ctx,
      ['x.xx.x..xx..', 'x_x..x_xx...', '..xx.xx_x...', 'x.x..xx.x.x.', 'xxx..x..x_..'],
      { beat: 3 },
    );
    return {
      drums: stackCode([
        drums.kick(rng.pick(['x.....x.....', 'x.....x....x', 'x....xx.....']), { level: 0.6 }),
        drums.snare('...x.....x..', { level: 0.2, len: 0.1 }),
        drums.hat(energy > 0.5 ? 'x.ox.ox.ox.o' : 'x..x..x..x..', { level: 0.08 }),
        energy > 0.7 && drums.rim('..x.....x.x.', { level: 0.08, tone: 'e5' }),
      ]),
      bass: voice(line(ctx, rng.pick(['r..f.ro..f..', 'r.of..r.of.a', 'r.tf.sb.sf.t'])), 'triangle', {
        gain: 0.52,
        lpf: 900,
        decay: 0.2,
        sustain: 0.45,
        release: 0.05,
      }),
      chords: `${voice(chordBars(ctx, rng.pick(['..x..x..x..x', '..x..x..x.x.', '...x.x...x.x'])), 'pulse', {
        gain: 0.05,
        lpf: 1500 + Math.round(energy * 500),
        decay: 0.1,
        sustain: 0.15,
        release: 0.05,
      })}.pw(0.3)`,
      melody: `${voice(lead, 'pulse', {
        gain: 0.12,
        attack: 0.008,
        decay: 0.18,
        sustain: 0.45,
        release: 0.07,
        lpf: 1900 + Math.round(energy * 600),
        room: 0.2,
      })}.pw(${rng.pick([0.5, 0.6, 0.75])})`,
      extra:
        energy > 0.4
          ? voice(arp(ctx, { steps: 12, order: rng.pick(['up', 'updown']), octaveShift: 1 }), 'sine', {
              gain: 0.05,
              decay: 0.1,
              sustain: 0,
              pan: 0.7,
              room: 0.25,
            })
          : null,
    };
  },
};

const kart = {
  id: 'kart',
  name: 'Kart Racing',
  group: 'Game',
  blurb: 'Upbeat racing funk: busy bass and mellow brass stabs.',
  bpm: [112, 128],
  modes: ['mixolydian', 'dorian', 'major'],
  progressions: {
    mixolydian: [[0, 3, 0, 6], [0, 6, 3, 0]],
    dorian: [[0, 3, 0, 3], [0, 2, 3, 4]],
    major: [[3, 4, 2, 5], [0, 5, 1, 4]],
  },
  chordSize: 4,
  trim: 1.55,
  build(ctx) {
    const { rng, energy } = ctx;
    const lead = hook(ctx, [
      'x__x__x_____x_x_', '..x_x__x__x_____', 'x_x__x__x___....', 'x_____..x_xx__x_', '...xx_x___x_x___',
    ]);
    const walk = rng.pick([
      'r_t_f_s_o_s_f_a_', // walking
      'r.o.r.o.r.o.f.a.', // octaves
      'r..or.o..rf.o.ba', // funk
    ]);
    const stabs = rng.pick(['...x..x.........', '..x.....x.x.....', 'x..x......x.....', '......x.......x.']);
    return {
      drums: stackCode([
        drums.kick(rng.pick(['x.....x.x.......', 'x...x...x...x...', 'x......xx.x.....']), { level: 0.65 }),
        drums.snare('....x.......x...', { level: 0.25, len: 0.12 }),
        drums.hat(energy > 0.45 ? 'x.o.x.o.x.o.x.o.' : '..x...x...x...x.', { level: 0.08 }),
        energy > 0.7 && drums.clap('....x.......x...', { level: 0.12 }),
      ]),
      bass: voice(line(ctx, walk), 'sawtooth', {
        gain: 0.3,
        lpf: 550 + Math.round(energy * 400),
        lpq: 3,
        decay: 0.2,
        sustain: 0.5,
        release: 0.05,
      }),
      chords: voice(chordBars(ctx, stabs), 'sawtooth', {
        gain: 0.09,
        lpf: 1300 + Math.round(energy * 800),
        attack: 0.025,
        decay: 0.18,
        sustain: 0.25,
        release: 0.08,
        room: 0.25,
      }),
      melody: voice(lead, rng.pick(['square', 'sawtooth']), {
        gain: 0.095,
        lpf: 1600 + Math.round(energy * 600),
        attack: 0.025,
        decay: 0.25,
        sustain: 0.6,
        release: 0.1,
        vib: 5,
        vibmod: 0.1,
        room: 0.25,
        ...echo(ctx, 0.15),
      }),
      extra:
        energy > 0.25
          ? voice(chordBars(ctx, '..x...x...x...x.', { octaveShift: 1 }), 'triangle', {
              gain: 0.05,
              decay: 0.08,
              sustain: 0,
              pan: 0.3,
            })
          : null,
    };
  },
};

export default [chip8, bit16, adventure, village, platformer, kart];

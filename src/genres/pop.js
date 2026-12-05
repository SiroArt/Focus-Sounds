// Pop styles with soft synth leads, written to sit behind work.
import { voice, drums, bass, chordBars, stackCode, bar, fmt } from '../engine/compose.js';
import { noteName, degreeToMidi } from '../engine/theory.js';

// ---------- shared helpers ----------
const cut = (lo, hi, energy) => Math.round(lo + (hi - lo) * energy);
const dotted = (ctx) => fmt((60 / ctx.bpm) * 0.75);

/** Keeps only every `n`th step of a grid. */
const thin = (grid, n) => [...grid].map((c, i) => (i % n === 0 ? c : '.')).join('');
const hatsFor = (grid, energy) => (energy < 0.25 ? thin(grid, 4) : energy < 0.45 ? thin(grid, 2) : grid);

/**
 * Grooves are { k, s, h } plus fill variants fk/fs. The first half of a section plays groove `a`,
 * the second half groove `b`; bars 4 and 8 get the fills.
 */
const arrange = (ctx, a, b, part) =>
  Array.from({ length: ctx.bars }, (_, i) => {
    const g = i % 8 < 4 ? a : b;
    return i % 4 === 3 ? (g['f' + part] ?? g[part]) : g[part];
  });

/** Ghost notes only appear once there is some energy. */
const ghosts = (grids, energy) => (energy < 0.35 ? grids.map((g) => g.replace(/o/g, '.')) : grids);

const pickTwo = (rng, list) => {
  const i = rng.int(0, list.length - 1);
  const j = (i + rng.int(1, list.length - 1)) % list.length;
  return [list[i], list[j]];
};

// ---------- Modern pop ----------
/**
 * A one-bar hook that is repeated over the changes (A A A' B), so it sticks in the ear.
 * Notes on the beat move to the nearest chord tone; the rest stays put.
 */
function hook(ctx) {
  const { rng, chords, mode, keyPc } = ctx;
  const base = 60 + keyPc - (keyPc > 6 ? 12 : 0);
  const rhythms = [
    'x..x..x...x.x...',
    'x.x...x..x..x...',
    '..x.x..x..x.....',
    'x..x..x.x.......',
    'x.....x.x.x..x..',
    '..x..x..x...x.x.',
  ];
  const make = () => {
    let pos = rng.pick([0, 2, 4]);
    return [...rng.pick(rhythms)].map((c) => {
      if (c !== 'x') return null;
      pos += rng.weighted([[-2, 2], [-1, 4], [0, 2], [1, 4], [2, 2]]);
      if (pos > 6) pos -= 2;
      if (pos < -1) pos += 2;
      return pos;
    });
  };
  const A = make();
  const B = make();
  const last = A.reduce((m, d, i) => (d === null ? m : i), 0);
  const A2 = A.map((d, i) => (i === last ? d + rng.pick([-2, -1, 1, 2]) : d));

  return chords.map((chord, i) => {
    const motif = [A, A, A2, B][i % 4];
    const tones = chord.degrees.slice(0, 3).map((d) => d % 7);
    const snap = (d) => [0, 1, -1, 2, -2, 3].map((o) => d + o).find((c) => tones.includes(((c % 7) + 7) % 7)) ?? d;
    let sounding = false;
    return bar(
      motif.map((d, s) => {
        if (d !== null) {
          sounding = true;
          return noteName(degreeToMidi(base, mode, s % 4 === 0 ? snap(d) : d));
        }
        // let each note ring for one extra step, then rest
        if (sounding && motif[s - 1] !== null) return '_';
        sounding = false;
        return '~';
      }),
    );
  });
}

const modernPop = {
  id: 'modern-pop',
  name: 'Modern Pop',
  group: 'Pop',
  blurb: 'Bright plucks, round bass and a hummable hook.',
  bpm: [96, 116],
  modes: ['major', 'minor'],
  progressions: {
    major: [[0, 4, 5, 3], [5, 3, 0, 4], [0, 5, 3, 4], [3, 0, 4, 5]],
    minor: [[0, 5, 2, 6], [5, 6, 0, 2], [0, 2, 6, 5]],
  },
  chordSize: 3,
  trim: 1.32,
  build(ctx) {
    const { rng, energy } = ctx;
    const [a, b] = pickTwo(rng, [
      { k: 'x.......x.x.....', fk: 'x.......x.x...x.', s: '....x.......x...', fs: '....x.......x.oo', h: 'x.o.x.o.x.o.x.o.' },
      { k: 'x...x...x...x...', fk: 'x...x...x...x.x.', s: '....x.......x...', fs: '....x.......x..o', h: '..x...x...x...x.' },
      { k: 'x.....x...x.....', fk: 'x.....x...x..x..', s: '....x.......x..o', fs: '....x.....o.x.o.', h: 'xoxoxoxoxoxoxoxo' },
      { k: 'x......x..x.....', fk: 'x......x..x.x...', s: '........x.......', fs: '........x.....oo', h: 'x.x.x.x.x.x.xox.' },
    ]);
    const quiet = energy < 0.25;
    const backbeat = ghosts(arrange(ctx, a, b, 's'), energy);
    const hats = arrange(ctx, a, b, 'h').map((h) => hatsFor(h, energy));
    const bassLine = quiet
      ? 'r_______r_______'
      : rng.pick(['r.r.r.r.r.r.r.r.', 'r__r__r_r__r__r_', 'r_____r.r___f_o.', 'r..r..r...r.o.r.']);
    const pluckShape = rng.pick(['x..x..x...x..x..', 'x.x.x.x.x.x.x.x.', '..x..x....x..x..', 'x..x..x.x..x..x.']);
    const pluckSound = rng.pick(['sawtooth', 'triangle']);
    const hookSound = rng.pick(['triangle', 'sine']);
    return {
      drums: stackCode([
        drums.kick(arrange(ctx, a, b, 'k'), { level: 0.74, punch: 20, tone: 'b1' }),
        quiet
          ? drums.rim(backbeat, { level: 0.08, tone: 'e5' })
          : rng.chance(0.5)
            ? drums.clap(backbeat, { level: 0.2 })
            : drums.snare(backbeat, { level: 0.28, color: rng.pick([1500, 1900]) }),
        drums.hat(hats, { level: 0.035 + energy * 0.045 }),
        energy > 0.65 ? drums.openHat('..............x.', { level: 0.04 }) : null,
        energy > 0.75 ? drums.rim('...x......x.....', { level: 0.05, tone: 'a4' }) : null,
      ]),
      bass: voice(bass(ctx, bassLine), rng.pick(['sawtooth', 'square']), {
        gain: 0.3,
        lpf: cut(300, 750, energy),
        decay: 0.25,
        sustain: 0.55,
        release: 0.05,
      }),
      chords: stackCode([
        voice(chordBars(ctx, 'x_______'), 'supersaw', {
          gain: 0.065,
          lpf: cut(700, 1800, energy),
          attack: 0.15,
          sustain: 0.8,
          release: 0.15,
          room: 0.45,
        }),
        voice(chordBars(ctx, quiet ? 'x.......x.......' : pluckShape), pluckSound, {
          gain: pluckSound === 'sawtooth' ? 0.09 : 0.14,
          lpf: cut(600, 1500, energy),
          lpenv: 2,
          lpdecay: 0.1,
          decay: 0.18,
          sustain: 0,
          room: 0.25,
        }),
      ]),
      melody:
        energy > 0.15
          ? voice(hook(ctx), hookSound, {
              gain: hookSound === 'sine' ? 0.22 : 0.19,
              lpf: cut(1400, 2400, energy),
              attack: 0.012,
              decay: 0.3,
              sustain: 0.25,
              release: 0.15,
              room: 0.35,
              delay: 0.22,
              delaytime: dotted(ctx),
              delayfeedback: 0.3,
            })
          : null,
      extra:
        energy > 0.55
          ? voice(chordBars(ctx, '..x...x...x...x.', { octaveShift: 1 }), 'triangle', {
              gain: 0.035,
              lpf: cut(1400, 2600, energy),
              decay: 0.08,
              sustain: 0,
              room: 0.3,
            })
          : null,
    };
  },
};

// ---------- City pop ----------
/**
 * Rootless keyboard voicing (3-5-7-9, or 7-9-3-5 when that sits better); the bass has the root.
 * A flat ninth is swapped for the eleventh so no chord turns sour.
 */
function rootless({ keyPc, mode, chords }) {
  const base = 48 + keyPc;
  return chords.map((chord) => {
    const at = (steps) => degreeToMidi(base, mode, chord.degree + steps);
    const ninth = (at(8) - at(0)) % 12 === 1 ? 10 : 8;
    const pcs = [2, 4, 6, ninth].map((s) => at(s) % 12);
    // stack upwards from a given lowest pitch class
    const stackFrom = (order) => {
      let prev = 51;
      return order.map((i) => (prev += ((pcs[i] - prev) % 12 + 12) % 12 || 12));
    };
    const a = stackFrom([0, 1, 2, 3]);
    const b = stackFrom([2, 3, 0, 1]);
    return { ...chord, notes: Math.abs(a[0] - 55) <= Math.abs(b[0] - 55) ? a : b };
  });
}

const cityPop = {
  id: 'city-pop',
  name: 'City Pop',
  group: 'Pop',
  blurb: 'Glossy ninths, electric piano and bouncing octave bass.',
  bpm: [98, 112],
  modes: ['major', 'dorian'],
  progressions: {
    major: [[3, 2, 5, 0], [3, 2, 1, 4], [1, 4, 0, 5], [3, 4, 2, 5]],
    dorian: [[0, 3, 0, 3], [0, 1, 2, 3], [3, 2, 1, 0]],
  },
  chordSize: 5,
  trim: 1.33,
  build(ctx) {
    const { rng, energy } = ctx;
    const [a, b] = pickTwo(rng, [
      { k: 'x......x..x.....', fk: 'x......x..x..x..', s: '....x..o.o..x..o', fs: '....x..o.o..x.oo', h: 'x.o.x.o.x.o.x.o.' },
      { k: 'x.....x.x.......', fk: 'x.....x.x.....x.', s: '....x.......x..o', fs: '....x....o..x.o.', h: 'xoxoxoxoxoxoxoxo' },
      { k: 'x...x...x...x...', fk: 'x...x...x...x..x', s: '....x..o....x...', fs: '....x..o....xo.o', h: 'ooxoooxoooxoooxo' },
      { k: 'x.x.......x..x..', fk: 'x.x.......x.x...', s: '....x....o..x...', fs: '....x....o..x.xo', h: 'x.xox.xox.xox.xo' },
    ]);
    const quiet = energy < 0.25;
    const backbeat = ghosts(arrange(ctx, a, b, 's'), energy);
    const hats = arrange(ctx, a, b, 'h').map((h) => hatsFor(h, energy));
    // r/f are thumbed, o is the popped octave
    const line = quiet
      ? 'r_____o.r_______'
      : rng.pick(['r..or.o...r.o.f.', 'r.o...ror.o..of.', 'r_.o..r.r.o.f.o.', 'r.ro..o.r..or.fo', 'r..r..o.f..o..o.']);
    const only = (keep) => [...line].map((c, i) => (keep.includes(c) || (c === '_' && keep.includes('r')) ? c : '.')).join('');
    const comps = [
      'x_....x_..x_....',
      '..x_...x_.....x_',
      'x__...x___..x_..',
      'x_.x_.....x_.x_.',
      '...x__....x__...',
    ];
    const comp = quiet ? 'x_______x_______' : rng.pick(comps);
    const keys = { ...ctx, chords: rootless(ctx) };
    const index = rng.pick([1.4, 1.9, 2.4]);
    const glint = rng.pick(['0..2..3...1.....', '......3.2.1.....', '3...1.....2..0..']);
    // chord-tone figure that answers the keys, every other bar
    const answer = keys.chords.map(({ notes }, i) =>
      bar([...(i % 2 ? glint : '................')].map((c) => (c === '.' ? '~' : noteName(notes[+c] + 12)))),
    );
    return {
      drums: stackCode([
        drums.kick(arrange(ctx, a, b, 'k'), { level: 0.7, punch: 18, tone: 'b1' }),
        quiet
          ? drums.rim(backbeat, { level: 0.08, tone: 'd5' })
          : drums.snare(backbeat, { level: 0.27, color: rng.pick([1600, 2000]) }),
        energy > 0.65 ? drums.clap('....x.......x...', { level: 0.08 }) : null,
        drums.hat(hats, { level: 0.035 + energy * 0.04 }),
        energy > 0.5 ? drums.openHat(rng.pick(['..............x.', '......x.......x.']), { level: 0.04 }) : null,
      ]),
      bass: stackCode([
        voice(bass(ctx, only('rf')), 'sawtooth', {
          gain: 0.3,
          lpf: cut(350, 650, energy),
          lpq: 3,
          lpenv: 2,
          lpdecay: 0.1,
          decay: 0.3,
          sustain: 0.5,
          release: 0.04,
        }),
        voice(bass(ctx, only('o')), 'square', {
          gain: 0.15,
          lpf: cut(600, 1100, energy),
          lpq: 5,
          lpenv: 2,
          lpdecay: 0.07,
          decay: 0.13,
          sustain: 0.1,
          release: 0.04,
        }),
        // sine under the downbeat keeps the low end solid
        voice(bass(ctx, 'r_______........'), 'sine', { gain: 0.22, decay: 0.8, sustain: 0.5, release: 0.08 }),
      ]),
      // FM electric piano
      chords: `${voice(chordBars(keys, comp), 'sine', {
        gain: 0.13,
        fmh: 1,
        fmi: index,
        fmdecay: 0.35,
        fmsustain: 0.15,
        lpf: cut(1500, 2800, energy),
        attack: 0.005,
        decay: 0.9,
        sustain: 0.3,
        release: 0.2,
        room: 0.3,
      })}.pan(sine.range(0.35, 0.65).slow(2))`,
      melody:
        energy > 0.2
          ? voice(cityPhrases(ctx), rng.pick(['triangle', 'sine']), {
              gain: 0.16,
              lpf: cut(1300, 2200, energy),
              attack: 0.04,
              decay: 0.5,
              sustain: 0.5,
              release: 0.25,
              vib: 4.5,
              vibmod: 0.12,
              room: 0.4,
              delay: 0.2,
              delaytime: dotted(ctx),
              delayfeedback: 0.3,
            })
          : null,
      extra:
        energy > 0.45
          ? voice(answer, 'triangle', {
              gain: 0.06,
              lpf: 2400,
              decay: 0.2,
              sustain: 0,
              room: 0.35,
              delay: 0.3,
              delaytime: dotted(ctx),
              delayfeedback: 0.3,
            })
          : null,
    };
  },
};

/** Call-and-rest phrases: a short line in odd bars, a held colour note in the even ones. */
function cityPhrases(ctx) {
  const { rng, chords, mode, keyPc } = ctx;
  const base = 60 + keyPc - (keyPc > 6 ? 12 : 0);
  const shape = rng.pick(['..x.x_x___x_____', '....x__x_x______', '..x_.x_.x___x___', 'x__x__x_____....']);
  const steps = Array.from({ length: 6 }, () => rng.pick([-1, -1, 1, 1, 2, -2]));
  return chords.map((chord, i) => {
    // 9th, 3rd, 5th or 7th of the chord, folded into one octave
    const target = (((chord.degree + rng.pick([2, 4, 6, 1])) % 7) + 7) % 7;
    if (i % 2) return bar([noteName(degreeToMidi(base, mode, target)), '_', '_', '~']);
    let n = 0;
    const count = [...shape].filter((c) => c === 'x').length;
    let pos = target - steps.slice(0, count - 1).reduce((s, x) => s + x, 0);
    return bar(
      [...shape].map((c) => {
        if (c === '_') return '_';
        if (c !== 'x') return '~';
        if (n) pos += steps[n - 1];
        n++;
        return noteName(degreeToMidi(base, mode, pos));
      }),
    );
  });
}

export default [modernPop, cityPop];

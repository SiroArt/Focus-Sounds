// Guitar-band styles. The "guitars" are sawtooth waves: filtered for clean tones, lightly shaped
// for crunch. Distorted parts only play root, fifth and octave.
import { voice, drums, melody, bass, chordBars, stackCode, bar, bars, fmt } from '../engine/compose.js';
import { noteName } from '../engine/theory.js';

// ---------- shared helpers ----------
/** One grid per bar: `fill` on every 4th bar, `big` on every 8th. */
const phrase = (ctx, base, fill = base, big = fill) =>
  Array.from({ length: ctx.bars }, (_, i) => (i % 8 === 7 ? big : i % 4 === 3 ? fill : base));

const cut = (lo, hi, energy) => Math.round(lo + (hi - lo) * energy);
const dotted = (ctx) => fmt((60 / ctx.bpm) * 0.75);

/** Gain that rises (or breathes) bar by bar, from `from` x level up to level. */
const swell = (ctx, level, from) =>
  bars(Array.from({ length: ctx.bars }, (_, i) => String(fmt(level * (from + (1 - from) * (i / Math.max(1, ctx.bars - 1)))))));

/**
 * Picked figure per bar. Shape digits index the chord tones plus their octaves, '.' rests, '_' holds.
 * `shapes` alternate bar by bar so a riff has a question and an answer.
 */
const picked = (ctx, shapes) =>
  ctx.chords.map(({ notes }, i) => {
    const pool = [...notes, ...notes.map((n) => n + 12)];
    return bar([...shapes[i % shapes.length]].map((c) => (c === '.' ? '~' : c === '_' ? '_' : noteName(pool[+c % pool.length]))));
  });

/** Power chords. pattern: x root+fifth+octave, p root+fifth (muted chug), _ hold, . rest */
const power = (ctx, patterns) =>
  ctx.chords.map(({ root }, i) => {
    const r = root + 12;
    const full = `[${[r, r + 7, r + 12].map(noteName).join(',')}]`;
    const low = `[${[r, r + 7].map(noteName).join(',')}]`;
    return bar([...patterns[i % patterns.length]].map((c) => (c === 'x' ? full : c === 'p' ? low : c === '_' ? '_' : '~')));
  });

/** Rapid repeated picking on one chord tone per bar. */
const tremolo = (ctx, tone, steps) =>
  ctx.chords.map(({ root }) => {
    let m = root + tone;
    while (m < 62) m += 12;
    while (m > 74) m -= 12;
    return bar(Array(steps).fill(noteName(m)));
  });

/** Soft, dark cymbal. Used sparingly. */
const crash = (ctx, level) =>
  `s("<white ${Array(ctx.bars - 1).fill('~').join(' ')}>").hpf(3500).lpf(8000).attack(0.005).decay(1.1).sustain(0).gain(${fmt(level)}).room(0.3)`;

// ---------- Post-rock ----------
const postRock = {
  id: 'post-rock',
  name: 'Post-Rock',
  group: 'Rock',
  blurb: 'Clean echoing guitars, tremolo shimmer, slow patient builds.',
  bpm: [72, 92],
  modes: ['major', 'minor', 'dorian', 'lydian'],
  progressions: {
    major: [[0, 0, 3, 3], [0, 2, 3, 3], [5, 3, 0, 4], [3, 3, 0, 0]],
    minor: [[0, 0, 5, 5], [0, 2, 6, 6], [5, 6, 0, 0], [0, 5, 2, 6]],
    dorian: [[0, 0, 3, 3], [0, 2, 3, 3], [0, 6, 3, 3]],
    lydian: [[0, 0, 1, 1], [0, 1, 4, 4], [0, 4, 1, 1]],
  },
  chordSize: 3,
  trim: 1.26,
  build(ctx) {
    const { rng, energy } = ctx;
    const riff = rng.pick([
      ['02132132', '02143214'],
      ['0.213.21', '0.214.3_'],
      ['03_21_32', '04_31_2_'],
      ['0123_2_1', '0134_3_2'],
      ['2.1.30.2', '2.1.4_3_'],
    ]);
    const g = rng.pick([
      { k: 'x.........x.....', K: 'x.....x...x.....', s: '........x.......', S: '....x.......x...' },
      { k: 'x.......x.......', K: 'x..x....x.x.....', s: '............x...', S: '....x.......x...' },
      { k: 'x......x........', K: 'x......xx.....x.', s: '........x.......', S: '....x.......x..o' },
    ]);
    const full = energy > 0.65;
    const ride = full ? 'x.o.x.o.x.o.x.o.' : 'x...o...x...o...';
    const bassLine =
      energy < 0.3 ? 'r_______________' : energy < 0.65 ? rng.pick(['r_______r___f___', 'r_____r_r_______', 'r___________f_o_']) : rng.pick(['r.r.r.r.r.r.r.r.', 'r_r.r.r.r_r.f.o.', 'r.r.o.r.r.r.f.r.']);
    const tremTone = rng.pick([0, 7, 12]);
    const sound = rng.pick(['sawtooth', 'triangle']);
    return {
      drums:
        energy < 0.2
          ? drums.kick('x...............', { level: 0.35, punch: 14, len: 0.3 })
          : stackCode([
              drums.kick(phrase(ctx, full ? g.K : g.k), { level: 0.6, punch: 18 }),
              energy > 0.35
                ? drums.snare(phrase(ctx, full ? g.S : g.s), { level: 0.2 + energy * 0.08, color: 1500, len: 0.2 })
                : drums.rim(phrase(ctx, g.s), { level: 0.08, tone: 'd5' }),
              drums.hat(ride, { level: 0.025 + energy * 0.03, color: 6000, len: 0.06 }),
              full ? drums.tom(phrase(ctx, '................', '..............x.', '........x.x.xxxx'), { level: 0.25, tone: 'a2' }) : null,
              full ? crash(ctx, 0.04) : null,
            ]),
      bass: voice(bass(ctx, bassLine), 'triangle', {
        gain: 0.42,
        lpf: cut(350, 800, energy),
        attack: 0.01,
        decay: 0.5,
        sustain: 0.7,
        release: 0.1,
      }),
      // the clean picked guitar that carries the piece
      chords: voice(picked(ctx, riff), sound, {
        gain: sound === 'sawtooth' ? 0.17 : 0.28,
        lpf: cut(1400, 2800, energy),
        attack: 0.004,
        decay: 0.7,
        sustain: 0.15,
        release: 0.35,
        room: 0.45,
        roomsize: 5,
        delay: 0.4,
        delaytime: dotted(ctx),
        delayfeedback: 0.4,
        pan: 0.4,
      }),
      melody:
        energy > 0.25
          ? voice(melody(ctx, { density: 0.1 + energy * 0.15, rest: 0.3, range: 6, octave: 4, leap: 0.08 }), 'triangle', {
              gain: 0.125,
              lpf: 2000,
              attack: 0.08,
              decay: 0.8,
              sustain: 0.6,
              release: 0.6,
              vib: 4,
              vibmod: 0.12,
              room: 0.6,
              roomsize: 5,
              delay: 0.3,
              delaytime: dotted(ctx),
              delayfeedback: 0.35,
            })
          : null,
      extra: stackCode([
        // low pad keeps the quiet passages from feeling empty
        voice(chordBars(ctx, 'x'), 'sawtooth', { gain: 0.05, lpf: cut(600, 1200, energy), attack: 0.6, sustain: 0.9, release: 0.8, room: 0.5, roomsize: 5 }),
        energy > 0.4
          ? `${voice(tremolo(ctx, tremTone, energy > 0.7 ? 16 : 12), 'sawtooth', {
              lpf: cut(1800, 2800, energy),
              attack: 0.008,
              decay: 0.12,
              sustain: 0.4,
              release: 0.08,
              room: 0.5,
              roomsize: 5,
              pan: 0.65,
            })}.gain("${swell(ctx, 0.04 + energy * 0.04, 0.35)}")`
          : null,
        energy > 0.75
          ? `${voice(power(ctx, ['x_______']), 'sawtooth', {
              lpf: 1800,
              shape: 0.4,
              attack: 0.15,
              decay: 0.8,
              sustain: 0.8,
              release: 0.25,
              room: 0.5,
              roomsize: 5,
            })}.gain("${swell(ctx, 0.055, 0.4)}")`
          : null,
      ]),
    };
  },
};

// ---------- Indie rock ----------
const indieRock = {
  id: 'indie-rock',
  name: 'Indie Rock',
  group: 'Rock',
  blurb: 'Driving eighth-note bass, steady backbeat, muted chugs.',
  bpm: [108, 128],
  modes: ['major', 'mixolydian', 'minor', 'dorian'],
  progressions: {
    major: [[0, 4, 5, 3], [0, 3, 4, 3], [5, 3, 0, 4], [0, 0, 3, 3]],
    mixolydian: [[0, 6, 3, 0], [0, 0, 6, 3], [0, 3, 6, 3]],
    minor: [[0, 5, 2, 6], [0, 0, 5, 6], [0, 6, 5, 6], [0, 3, 6, 2]],
    dorian: [[0, 3, 0, 3], [0, 2, 3, 0], [0, 6, 3, 3]],
  },
  chordSize: 3,
  trim: 1.45,
  build(ctx) {
    const { rng, energy } = ctx;
    const g = rng.pick([
      { k: 'x.......x.x.....', fk: 'x.......x.x...x.', s: '....x.......x...', fs: '....x.......x.oo' },
      { k: 'x.....x.x.......', fk: 'x.....x.x.....x.', s: '....x.......x...', fs: '....x.......x..x' },
      { k: 'x.x.......xx....', fk: 'x.x.......xx..x.', s: '....x.......x...', fs: '....x..o....x.o.' },
      { k: 'x...x...x...x...', fk: 'x...x...x...x.x.', s: '....x.......x...', fs: '....x.......xo.o' },
    ]);
    const hats = energy < 0.3 ? 'x...x...x...x...' : energy < 0.8 ? 'x.o.x.o.x.o.x.o.' : rng.pick(['x.o.x.o.x.o.x.o.', 'xoooxoooxoooxooo']);
    const bassLine =
      energy < 0.25
        ? 'r___r___r___r___'
        : rng.pick(['r.r.r.r.r.r.r.r.', 'r.r.r.r.r.r.f.f.', 'r.r.r.r.r.r.o.f.', 'r.r.r.o.r.r.r.f.', 'r_r.r.r.f.r.o.r.']);
    // chugs in eighths; the second half of the section opens up
    const chug = rng.pick([
      ['pppppppp', 'pppppppp'],
      ['pppppppp', 'pppppp.p'],
      ['pp.pp.pp', 'pp.pp.p.'],
      ['p.pppp.p', 'p.ppp.pp'],
    ]);
    const open = rng.pick([['x__x__x_', 'x__x__xx'], ['x_.x_x_.', 'x_.x_xx_'], ['x___x_x_', 'x___x___']]);
    const riff = Array.from({ length: ctx.bars }, (_, i) => (i >= ctx.bars / 2 && energy > 0.55 ? open : chug)[i % 2]);
    const jangle = rng.pick([['01230123', '01240124'], ['0.21.3.2', '0.21.4.2'], ['32103210', '42104210'], ['0_2_1_3_', '0_2_4_3_']]);
    const muted = energy <= 0.55;
    return {
      drums: stackCode([
        drums.kick(phrase(ctx, g.k, g.fk), { level: 0.7, punch: 20 }),
        energy > 0.2
          ? drums.snare(phrase(ctx, g.s, g.fs), { level: 0.22 + energy * 0.1, color: rng.pick([1400, 1700, 2000]), len: 0.18 })
          : drums.rim(g.s, { level: 0.1, tone: 'e5' }),
        drums.hat(hats, { level: 0.03 + energy * 0.035, color: 6500, len: 0.04 }),
        energy > 0.7 ? drums.tom(phrase(ctx, '................', '................', '............x.xx'), { level: 0.28, tone: 'b2' }) : null,
        energy > 0.6 ? crash(ctx, 0.035) : null,
      ]),
      bass: voice(bass(ctx, bassLine), 'sawtooth', {
        gain: 0.3,
        lpf: cut(350, 800, energy),
        lpq: 2,
        decay: 0.2,
        sustain: 0.55,
        release: 0.05,
      }),
      chords: `${voice(power(ctx, riff), 'sawtooth', {
        lpf: cut(900, 2500, energy),
        shape: fmt(0.25 + energy * 0.2),
        attack: 0.004,
        decay: muted ? 0.11 : 0.3,
        sustain: muted ? 0.1 : 0.4,
        release: 0.04,
        room: 0.15,
        pan: 0.35,
      })}.gain("[${muted ? '0.12 0.085' : '0.095 0.075'}]*4")`,
      melody:
        energy > 0.3
          ? voice(melody(ctx, { density: 0.15 + energy * 0.15, rest: 0.45, range: 6, octave: 4, leap: 0.08 }), 'triangle', {
              gain: 0.115,
              lpf: 2000,
              attack: 0.03,
              decay: 0.4,
              sustain: 0.45,
              release: 0.3,
              vib: 4,
              vibmod: 0.1,
              room: 0.35,
              delay: 0.25,
              delaytime: dotted(ctx),
              delayfeedback: 0.3,
            })
          : null,
      // clean second guitar
      extra: voice(picked(ctx, jangle), 'sawtooth', {
        gain: 0.065,
        lpf: cut(1500, 2800, energy),
        hpf: 250,
        attack: 0.004,
        decay: 0.3,
        sustain: 0.15,
        release: 0.15,
        room: 0.3,
        delay: 0.2,
        delaytime: dotted(ctx),
        delayfeedback: 0.25,
        pan: 0.7,
      }),
    };
  },
};

export default [postRock, indieRock];

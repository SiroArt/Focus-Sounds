// Latin styles: a quiet bossa nova and a son-style salsa. Synths only.
// Both claves take two bars, so every clave-bound part is written as an [A, B] pair that alternates per cycle.
import { voice, drums, melody, bass, bar, bars, chordToken, stackCode } from '../engine/compose.js';
import { noteName } from '../engine/theory.js';

/** 16-step grids (one per bar) -> bar strings with `token` on every x. */
const hits = (grids, token) => bars(grids.map((g) => bar([...g].map((c) => (c === 'x' ? token : '~')))));

/** In plain minor the dominant gets its leading tone (the other modes already fit their progressions). */
function dominantFix(ctx) {
  if (ctx.mode !== 'minor') return ctx;
  const seventh = (ctx.keyPc + 10) % 12;
  const chords = ctx.chords.map((c) =>
    c.degree === 4 ? { ...c, notes: c.notes.map((n) => (n % 12 === seventh ? n + 1 : n)) } : c,
  );
  return { ...ctx, chords };
}

/** The shared melody uses the natural scale: raise its seventh in the bars where the harmony does. */
function leadLine(ctx, opts) {
  const lines = melody(ctx, opts);
  if (ctx.mode !== 'minor') return lines;
  const pc = (ctx.keyPc + 10) % 12;
  const natural = noteName(60 + pc).slice(0, -1);
  const find = new RegExp(`(?<![a-g])${natural}(\\d)`, 'g');
  return lines.map((line, i) =>
    ctx.chords[i].degree === 4 ? line.replace(find, (_, oct) => noteName(12 * (Number(oct) + 1) + pc + 1)) : line,
  );
}

// ---------- Bossa Nova ----------

const bossa = {
  id: 'bossa-nova',
  name: 'Bossa Nova',
  group: 'Latin',
  blurb: 'Soft rim clave, nylon-string comping, easy ii-V-I.',
  bpm: [118, 136],
  modes: ['major', 'minor'],
  progressions: {
    major: [[1, 4, 0, 0], [1, 4, 0, 5], [2, 5, 1, 4], [0, 0, 1, 4]],
    minor: [[1, 4, 0, 0], [0, 3, 1, 4], [0, 0, 1, 4]],
  },
  chordSize: 4,
  chordCenter: 60,
  noFill: true, // the straight 16th fill does not belong here
  trim: 1,
  build(raw) {
    const ctx = dominantFix(raw);
    const { rng, energy } = ctx;

    const clave = rng.pick([
      ['x.....x.....x...', '....x.....x.....'],
      ['x.....x.....x...', '....x.....x...x.'],
      ['....x.....x.....', 'x.....x.....x...'],
    ]);
    const kick = energy < 0.35 ? 'x.......x.......' : 'x.....x.x.....x.';
    const shaker = energy > 0.65 ? 'xoxxxoxxxoxxxoxx' : energy > 0.3 ? 'x.o.x.o.x.o.x.o.' : 'o...o...o...o...';

    // guitar fingers: two-bar syncopations
    const comp = rng.pick([
      ['x_.x__.x__.x__x_', '...x__x_.x__x___'],
      ['x__x__x___x__x__', '..x___x__x__x___'],
      ['..x__.x_..x__x__', 'x__.x_..x__.x___'],
      ['x_x___x__x__x___', '..x__x__x___x_x_'],
    ]);
    const chordBar = (notes, pattern) =>
      bar([...pattern].map((c) => (c === 'x' ? chordToken(notes) : c === '_' ? '_' : '~')));
    const guitar = ctx.chords.map(({ notes }, i) => chordBar(notes, comp[i % 2]));
    const nylon = rng.pick([
      { sound: 'triangle', fmi: 0.9, fmh: 1, lpf: 1900 },
      { sound: 'triangle', fmi: 0.6, fmh: 2, lpf: 1700 },
      { sound: 'sawtooth', lpf: 900 },
    ]);
    const { sound, ...tone } = nylon;

    const bassLine = rng.pick(['r_____r_f_____f_', 'r_____r_f_______', 'r_____.rf_____.f']);
    const lead = rng.pick([
      { sound: 'sine', attack: 0.04, decay: 0.5, sustain: 0.6, release: 0.2, vib: 4.5, vibmod: 0.12 }, // flute
      { sound: 'sine', attack: 0.005, decay: 0.9, sustain: 0.1, release: 0.4, fmi: 0.5, fmh: 4 }, // vibes
      { sound: 'triangle', attack: 0.05, decay: 0.4, sustain: 0.5, release: 0.2, lpf: 1400 },
    ]);
    const { sound: leadSound, ...leadOpts } = lead;

    return {
      drums: stackCode([
        drums.rim(clave, { level: 0.11 + energy * 0.05, tone: 'e5' }),
        drums.kick(kick, { level: 0.28 + energy * 0.2, punch: 12, len: 0.2 }),
        drums.hat(shaker, { level: 0.035 + energy * 0.035, len: 0.045, color: 5500 }),
      ]),
      bass: voice(bass(ctx, bassLine), 'triangle', { gain: 0.5, lpf: 480, decay: 0.7, sustain: 0.4, release: 0.08 }),
      chords: voice(guitar, sound, {
        gain: sound === 'sawtooth' ? 0.17 : 0.2,
        ...tone,
        attack: 0.004,
        decay: 0.35 + (1 - energy) * 0.2,
        sustain: 0.12,
        release: 0.15,
        room: 0.25,
      }),
      melody: voice(leadLine(ctx, { octave: 4, density: 0.22 + energy * 0.25, rest: 0.4, range: 8, leap: 0.12 }), leadSound, {
        gain: 0.2,
        ...leadOpts,
        room: 0.4,
        delay: 0.15,
        delaytime: 60 / ctx.bpm,
        delayfeedback: 0.25,
      }),
      extra:
        energy > 0.45
          ? voice(ctx.chords.map((c) => bar([chordToken(c.notes.slice(1, 3))])), 'sine', {
              gain: 0.045,
              attack: 0.3,
              sustain: 1,
              release: 0.5,
              room: 0.5,
            })
          : null,
    };
  },
};

// ---------- Salsa (son) ----------
// One cycle = one 4/4 bar. 3-2 clave x..x..x...x.x... in eighth notes therefore spans two bars:
const CLAVE = ['x.....x.....x...', '....x...x.......'];

// Montuno: eighth-note guajeos. Digits index the chord tones, o = octave pair, - = rest.
// The last eighth of each bar already plays the next chord.
const MONTUNOS = [
  ['o-23-1-2', '-1-3-2-o'],
  ['o-12-3-1', '-2-1-3-o'],
  ['0-o2-3-2', '-o-12-3o'],
  ['o-31-2o-', '-3-2-1-o'],
];

function montunoBars(ctx, shapes) {
  const n = ctx.chords.length;
  return ctx.chords.map((chord, i) => {
    const steps = [...shapes[i % 2]].map((c, s) => {
      if (c === '-') return '~';
      const notes = (s === 7 ? ctx.chords[(i + 1) % n] : chord).notes;
      if (c === 'o') return chordToken([notes[0], notes[0] + 12]);
      // 3 = the root an octave up
      return noteName(c === '3' ? notes[0] + 12 : notes[Number(c)]);
    });
    return bar(steps);
  });
}

const salsa = {
  id: 'salsa',
  name: 'Salsa',
  group: 'Latin',
  blurb: '3-2 clave, piano montuno, tumbao bass and congas.',
  bpm: [162, 184],
  modes: ['minor', 'major', 'dorian', 'harmonicMinor'],
  progressions: {
    minor: [[0, 3, 4, 3], [0, 0, 4, 4], [1, 4, 0, 0]],
    major: [[0, 3, 4, 3], [1, 4, 1, 4], [1, 4, 0, 0]],
    dorian: [[0, 3, 0, 3], [0, 3, 4, 3]],
    harmonicMinor: [[0, 3, 4, 3], [0, 0, 4, 4]],
  },
  chordSize: 3,
  chordCenter: 63,
  noFill: true, // a straight fill would break the clave
  trim: 0.97,
  build(raw) {
    const ctx = dominantFix(raw);
    const { rng, energy } = ctx;
    const n = ctx.chords.length;

    // tumbao: fifth on step 6, then the NEXT chord's root on step 12, ringing over the bar line
    const ponche = ctx.chords.map((c) => noteName(c.root + 7));
    const anticipation = ctx.chords.map((_, i) => noteName(ctx.chords[(i + 1) % n].root));
    const bassSound = rng.pick(['triangle', 'triangle', 'sine']);
    const bassOpts = { gain: bassSound === 'sine' ? 0.6 : 0.52, lpf: 520, decay: 1.2, sustain: 0.45, release: 0.07 };
    const tumbao = stackCode([
      voice(ponche.map((p) => `[~@6 ${p}@5 ~@5]`), bassSound, bassOpts),
      // 4 steps long, stretched to about 9.4 so it holds until just before the next bar's ponche
      `${voice(anticipation.map((p) => `[~@12 ${p}@4]`), bassSound, bassOpts)}.clip(2.35)`,
    ]);

    const piano = rng.pick([
      { sound: 'triangle', fmi: 1.1, fmh: 1, lpf: 2600 },
      { sound: 'triangle', fmi: 0.7, fmh: 3, lpf: 2300 },
      { sound: 'square', lpf: 1200 },
    ]);
    const { sound: pianoSound, ...pianoOpts } = piano;

    // congas: open tones are pitched sines with a short drop, the slap is a click of band noise
    const open = rng.pick([
      ['............x.x.', '............x.x.'],
      ['............x.x.', '......xx....x.x.'],
      ['..........x.x.x.', '............x.x.'],
    ]);
    const [lowDrum, highDrum] = rng.pick([['e3', 'a3'], ['f3', 'a3'], ['e3', 'g3']]);
    const conga = (grids, pitchName, level) =>
      `note("${hits(grids, pitchName)}").s("sine").penv(4).pdecay(0.03).decay(0.2).sustain(0).gain(${level})`;
    const slap = `s("${hits(['....x...........', '....x...........'], 'white')}").bpf(2100).bpq(2).decay(0.06).sustain(0).gain(0.3)`;
    const heel =
      energy > 0.35 ? `s("${hits(['x.x...x.x.x.....'], 'pink')}").bpf(700).bpq(1.5).decay(0.035).sustain(0).gain(0.14)` : null;

    // cowbell: two detuned squares (about 540 and 800 Hz) through a bandpass
    const bellGrid =
      energy > 0.7
        ? rng.pick([['x...x.x.x...x.x.', 'x.x.x...x.x.x.x.'], ['x...x.x.x.x.x...', 'x.x.x.x.x...x.x.']])
        : ['x...x...x...x...'];
    const cowbell =
      energy > 0.4
        ? `note("${hits(bellGrid, '[72.55,79.35]')}").s("square").bpf(800).bpq(2).attack(0.002).decay(0.09).sustain(0).gain(${(0.07 + energy * 0.05).toFixed(3)})`
        : null;

    const lead = rng.pick([
      { sound: 'triangle', attack: 0.03, decay: 0.4, sustain: 0.55, release: 0.15, lpf: 1500 }, // muted horn
      { sound: 'sine', attack: 0.03, decay: 0.5, sustain: 0.5, release: 0.2, vib: 5, vibmod: 0.12 }, // flute
      { sound: 'sine', attack: 0.005, decay: 0.7, sustain: 0.1, release: 0.3, fmi: 0.5, fmh: 4 }, // vibes
    ]);
    const { sound: leadSound, ...leadOpts } = lead;

    return {
      drums: stackCode([
        drums.rim(CLAVE, { level: 0.14, tone: 'c6' }),
        conga(open, lowDrum, 0.36),
        conga(['..x...........x.', '..x.......x.....'], highDrum, energy > 0.55 ? 0.17 : 0.08),
        slap,
        heel,
        cowbell,
        energy > 0.55 ? drums.kick(['......x.........', '................'], { level: 0.3, punch: 10 }) : null,
        drums.hat(energy > 0.55 ? 'x.o.x.o.x.o.x.o.' : 'o...o...o...o...', { level: 0.04 + energy * 0.03, color: 6000 }),
      ]),
      bass: tumbao,
      chords: voice(montunoBars(ctx, rng.pick(MONTUNOS)), pianoSound, {
        gain: pianoSound === 'square' ? 0.11 : 0.2,
        ...pianoOpts,
        attack: 0.003,
        decay: 0.22 + energy * 0.08,
        sustain: 0.15,
        release: 0.1,
        room: 0.2,
      }),
      melody: voice(leadLine(ctx, { octave: 4, density: 0.15 + energy * 0.25, rest: 0.5, range: 7, leap: 0.12 }), leadSound, {
        gain: 0.17,
        ...leadOpts,
        room: 0.35,
      }),
      extra: null,
    };
  },
};

export default [bossa, salsa];

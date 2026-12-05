// Helpers that genre files use to turn musical ideas into Strudel code strings.
import { noteName, degreeToMidi } from './theory.js';

export const fmt = (x) => (typeof x === 'number' ? +x.toFixed(3) : x);

/** One bar from step tokens: ['c3','~','e3','~'] -> "[c3 ~ e3 ~]". "_" extends the previous note. */
export const bar = (steps) => `[${steps.join(' ')}]`;
/** One bar per cycle: ["[..]","[..]"] -> "<[..] [..]>" */
export const bars = (list) => `<${list.join(' ')}>`;
/** A simultaneous chord: [60,64,67] -> "[c4,e4,g4]" */
export const chordToken = (midis) => `[${midis.map(noteName).join(',')}]`;

/** Chain of method calls from an object: {gain:0.4, room:0.2} -> ".gain(0.4).room(0.2)" */
export const fx = (opts = {}) =>
  Object.entries(opts)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `.${k}(${typeof v === 'string' ? `"${v}"` : fmt(v)})`)
    .join('');

/** Pitched voice. `barList` = bar strings, `sound` = synth name, `opts` = effects. */
export const voice = (barList, sound, opts) => `note("${bars(barList)}").s("${sound}")${fx(opts)}`;

export const stackCode = (parts) => {
  const p = parts.filter(Boolean);
  if (!p.length) return null;
  return p.length === 1 ? p[0] : `stack(\n    ${p.join(',\n    ')}\n  )`;
};

// ---------- Synth drum kit (no samples, nothing is downloaded) ----------
// Grid strings: 16 chars per bar (any length works). x = hit, o = soft hit, . = rest
const grid = (g, token) => bar([...g].map((c) => (c === '.' ? '~' : token)));
const accents = (g) => bar([...g].map((c) => (c === 'o' ? '0.45' : '1')));

function drumVoice(grids, token, body, level) {
  const list = Array.isArray(grids) ? grids : [grids];
  if (list.every((g) => /^\.*$/.test(g))) return null;
  const vel = list.some((g) => g.includes('o')) ? `.velocity("${bars(list.map(accents))}")` : '';
  return `${body(bars(list.map((g) => grid(g, token))))}.gain(${fmt(level)})${vel}`;
}

export const drums = {
  kick: (g, { level = 0.9, tone = 'c2', punch = 24, len = 0.22 } = {}) =>
    drumVoice(g, tone, (p) => `note("${p}").s("sine").penv(${punch}).pdecay(0.06).decay(${len}).sustain(0)`, level),
  snare: (g, { level = 0.5, len = 0.14, color = 1800 } = {}) =>
    drumVoice(g, 'white', (p) => `s("${p}").bpf(${color}).bpq(0.8).decay(${len}).sustain(0)`, level),
  clap: (g, { level = 0.45 } = {}) =>
    drumVoice(g, 'pink', (p) => `s("${p}").bpf(1200).bpq(1.5).attack(0.008).decay(0.16).sustain(0)`, level * 1.6),
  hat: (g, { level = 0.22, len = 0.035, color = 7000 } = {}) =>
    drumVoice(g, 'white', (p) => `s("${p}").hpf(${color}).lpf(12000).decay(${len}).sustain(0)`, level),
  openHat: (g, { level = 0.18, len = 0.18 } = {}) =>
    drumVoice(g, 'white', (p) => `s("${p}").hpf(6000).lpf(11000).decay(${len}).sustain(0)`, level),
  rim: (g, { level = 0.25, tone = 'a5' } = {}) =>
    drumVoice(g, tone, (p) => `note("${p}").s("triangle").decay(0.03).sustain(0)`, level),
  tom: (g, { level = 0.5, tone = 'g2' } = {}) =>
    drumVoice(g, tone, (p) => `note("${p}").s("sine").penv(8).pdecay(0.1).decay(0.2).sustain(0)`, level),
};

// ---------- Melody generator ----------
/**
 * Motif-based melody that follows the chords: chord tones on strong beats, small steps between,
 * phrases repeat as A A' A B so it sounds composed rather than random.
 * Returns an array of bar strings (one per chord).
 */
export function melody(ctx, { octave = 5, steps = 8, density = 0.6, leap = 0.15, rest = 0, range = 9 } = {}) {
  const { rng, chords, mode, keyPc } = ctx;
  const base = 12 * (octave + 1) + keyPc;
  const strong = steps / 4 >= 1 ? steps / 4 : 1;

  const makeRhythm = () =>
    Array.from({ length: steps }, (_, i) => {
      if (i === 0) return 'n';
      const p = i % strong === 0 ? Math.min(1, density + 0.2) : density * 0.75;
      if (rng.chance(p)) return 'n';
      return rng.chance(rest) ? '~' : '_';
    });
  const makeContour = () =>
    Array.from({ length: steps }, () =>
      rng.chance(leap) ? rng.pick([-4, -3, 3, 4]) : rng.weighted([[-1, 4], [1, 4], [-2, 1], [2, 1], [0, 1]]),
    );

  const A = { rhythm: makeRhythm(), contour: makeContour() };
  const B = { rhythm: makeRhythm(), contour: makeContour() };
  let pos = rng.pick([0, 2, 4]); // scale degree relative to base

  return chords.map((chord, i) => {
    const phrase = i % 4;
    const motif = phrase === 3 ? B : A;
    const rhythm = [...motif.rhythm];
    if (phrase === 1) rhythm[steps - 1] = rng.chance(0.5) ? 'n' : rhythm[steps - 1]; // small variation
    const chordPcs = chord.degrees.slice(0, 3).map((d) => ((d % 7) + 7) % 7);
    const snap = (d) => {
      for (let off = 0; off < 7; off++) {
        for (const c of [d + off, d - off]) if (chordPcs.includes(((c % 7) + 7) % 7)) return c;
      }
      return d;
    };
    const out = rhythm.map((r, s) => {
      if (r !== 'n') return r;
      pos += motif.contour[s];
      if (pos > range) pos -= 3;
      if (pos < -2) pos += 3;
      if (s % strong === 0) pos = snap(pos);
      return noteName(degreeToMidi(base, mode, pos));
    });
    // cadence: last bar of the section lands on the tonic and holds
    if (i === chords.length - 1) {
      const half = Math.floor(steps / 2);
      pos = 0;
      out[half] = noteName(base);
      for (let s = half + 1; s < steps; s++) out[s] = '_';
    }
    if (out[0] === '_') out[0] = '~';
    return bar(out);
  });
}

/** Arpeggio over the chord of each bar. order: 'up' | 'down' | 'updown' | 'alberti' | 'random' */
export function arp(ctx, { steps = 8, order = 'up', octaveShift = 0, span = 4 } = {}) {
  return ctx.chords.map(({ notes }) => {
    const pool = [...notes, notes[0] + 12, notes[1] + 12, notes[2] + 12].slice(0, Math.max(3, span));
    let seq;
    if (order === 'down') seq = [...pool].reverse();
    else if (order === 'updown') seq = [...pool, ...pool.slice(1, -1).reverse()];
    else if (order === 'alberti') seq = [pool[0], pool[2], pool[1], pool[2]];
    else seq = pool;
    return bar(
      Array.from({ length: steps }, (_, i) =>
        noteName((order === 'random' ? ctx.rng.pick(pool) : seq[i % seq.length]) + 12 * octaveShift),
      ),
    );
  });
}

/** Bass line from chord roots. `pattern` chars: r root, f fifth, o octave, _ hold, . rest */
export function bass(ctx, pattern, { octaveShift = 0 } = {}) {
  return ctx.chords.map(({ root }) => {
    const m = root + 12 * octaveShift;
    return bar(
      [...pattern].map((c) =>
        c === 'r' ? noteName(m) : c === 'f' ? noteName(m + 7) : c === 'o' ? noteName(m + 12) : c === '_' ? '_' : '~',
      ),
    );
  });
}

/** Chord pads/stabs. pattern chars: x chord, _ hold, . rest */
export function chordBars(ctx, pattern = 'x', { octaveShift = 0 } = {}) {
  return ctx.chords.map(({ notes }) =>
    bar([...pattern].map((c) => (c === 'x' ? chordToken(notes.map((n) => n + 12 * octaveShift)) : c === '_' ? '_' : '~'))),
  );
}

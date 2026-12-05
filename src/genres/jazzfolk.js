// Acoustic-leaning styles on synths: a swung piano trio, a 6/8 session tune and one-drop dub.
// All lines are generated here from the chord plan; nothing quotes an existing tune.
import { voice, drums, bar, stackCode, chordToken } from '../engine/compose.js';
import { noteName, degreeToMidi, voiceNear } from '../engine/theory.js';

/** Scale degree -> MIDI, with degree 0 = tonic in the octave starting at `base`. */
const pitch = (ctx, deg, base) => degreeToMidi(base + ctx.keyPc, ctx.mode, deg);
const mod7 = (d) => ((d % 7) + 7) % 7;

/** Scale degree of a chord tone (root, third or fifth of `chordDeg`) closest to `from`, but not equal. */
function nextTone(from, chordDeg, dir) {
  for (let d = from + dir; Math.abs(d - from) < 8; d += dir) if ([0, 2, 4].includes(mod7(d - chordDeg))) return d;
  return from;
}

// ---------- Jazz trio (4 beats x 3 triplet steps) ----------

/** The shared hat is open up to 12 kHz; a long cymbal wash needs a much darker band. */
const cymbal = (grid, opts) =>
  drums.hat(grid, opts).replace(/\.hpf\(\d+\)\.lpf\(12000\)/, '.bpf(3500).bpq(1).lpf(6500)');

/** Swung eighth i (0..7) -> step on the 12-step grid. */
const swung = (i) => Math.floor(i / 2) * 3 + (i % 2 ? 2 : 0);

/** Quarter-note walk: root, two moves through the scale, then a half step into the next root. */
function walkingBass(ctx, two) {
  const { rng, chords } = ctx;
  const fit = (m, prev) => {
    while (m - prev > 6) m -= 12;
    while (prev - m > 6) m += 12;
    if (m < 33) m += 12;
    if (m > 52) m -= 12;
    return m;
  };
  let prev = 40;
  return chords.map((c, b) => {
    const root = fit(c.root, prev);
    const fifth = fit(pitch(ctx, c.degree + 4, 36), root);
    if (two) {
      prev = fifth;
      const pickup = rng.chance(ctx.energy) ? noteName(fifth) : '_';
      return bar([noteName(root), '_', '_', '_', '_', '_', noteName(fifth), '_', '_', '_', '_', pickup]);
    }
    const target = fit(chords[(b + 1) % chords.length].root, fifth);
    const shape = rng.pick([[1, 2], [2, 4], [4, 2], [2, 1], [4, 5]]);
    const line = [root];
    for (const step of shape) line.push(fit(pitch(ctx, c.degree + step, 36), line[line.length - 1]));
    let approach = target + rng.pick([-1, 1]);
    if (approach === line[2]) approach = 2 * target - approach;
    line.push(approach);
    prev = approach;
    return bar(line.flatMap((m, i) => {
      // an occasional swung skip note before the next beat
      const skip = i % 2 === 1 && rng.chance(ctx.energy * 0.2);
      return [noteName(m), '_', skip ? noteName(m) : '_'];
    }));
  });
}

/** Rootless left hand: 3, 5, 7, 9 (or 3, 7, 9), moved as little as possible. */
function rootless(ctx, tones) {
  return ctx.chords.map((c) => voiceNear(tones.map((t) => pitch(ctx, c.degree + t, 48)), 60));
}

/** Sparse eighth-note phrases that move by step, turn around and land on chord tones. */
function jazzLine(ctx) {
  const { rng, chords, energy } = ctx;
  const cells = [
    [1, 2, 3, 4], [3, 4, 5], [0, 1, 2], [5, 6, 7], [2, 3], [4, 6, 7], [1, 3, 4, 5, 6], [0, 3],
  ];
  const busy = [[0, 1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6, 7], [2, 3, 4, 5, 6]];
  const motif = rng.pick(cells);
  let deg = rng.pick([2, 4, 7]);
  let dir = rng.pick([-1, 1]);
  return chords.map((c, b) => {
    const slots = Array(12).fill('~');
    // call and response: odd bars often stay empty
    const silent = b > 0 && b % 2 === 1 && rng.chance(0.65 - energy * 0.4);
    if (!silent) {
      const cell = b % 4 === 0 ? motif : rng.chance(energy * 0.5) ? rng.pick(busy) : rng.pick(cells);
      cell.forEach((eighth, i) => {
        if (i === 0 || i === cell.length - 1) deg = nextTone(deg, c.degree, dir);
        else deg += rng.weighted([[dir, 6], [-dir, 1], [2 * dir, 2]]);
        if (deg > 8) dir = -1;
        else if (deg < 0) dir = 1;
        else if (rng.chance(0.2)) dir = -dir;
        const at = swung(eighth);
        slots[at] = noteName(pitch(ctx, deg, 60));
        if (i === cell.length - 1) {
          for (let s = at + 1; s < Math.min(12, at + 4); s++) slots[s] = '_';
        } else {
          for (let s = at + 1; s < swung(cell[i + 1]); s++) slots[s] = '_';
        }
      });
    }
    return bar(slots);
  });
}

const jazzTrio = {
  id: 'jazz-trio',
  name: 'Jazz Trio',
  group: 'Jazz & Folk',
  blurb: 'Walking bass, brushed swing and quiet piano.',
  bpm: [96, 124],
  modes: ['major', 'dorian', 'minor'],
  progressions: {
    major: [[1, 4, 0, 5], [1, 4, 0, 0], [2, 5, 1, 4], [0, 5, 1, 4, 2, 5, 1, 4]],
    dorian: [[0, 3, 0, 3], [0, 1, 2, 1], [0, 0, 3, 3]],
    minor: [[0, 3, 6, 2], [3, 6, 0, 0], [0, 5, 3, 6]],
  },
  chordSize: 4,
  noFill: true,
  trim: 1.15,
  build(ctx) {
    const { rng, energy } = ctx;
    const ride =
      energy < 0.3 ? 'x..x..x..x..' : rng.pick(['x..x.ox..x.o', 'x..x.ox..x..', 'x..x..x..x.o']);
    const comps =
      energy > 0.6
        ? ['x_...x_..x_.', '..x_.x_...x_', 'x_...x_.x_..']
        : ['x____x__....', '...x__......', '..x___...x__'];
    const compA = rng.pick(comps);
    const compB = rng.pick(comps);
    const voicing = rootless(ctx, rng.pick([[2, 4, 6, 8], [2, 6, 8]]));
    const comp = voicing.map((v, i) =>
      bar([...(i % 2 ? compB : compA)].map((ch) => (ch === 'x' ? chordToken(v) : ch === '_' ? '_' : '~'))),
    );
    const lead = rng.pick([
      { sound: 'sine', fmh: 1, fmi: 1.1, gain: 0.3 },
      { sound: 'triangle', fmh: 1, fmi: 0.4, gain: 0.27 },
      { sound: 'sine', fmh: 4, fmi: 0.35, gain: 0.28 }, // vibraphone-like
    ]);
    return {
      drums: stackCode([
        cymbal(ride, { level: 0.09 + energy * 0.05, len: 0.16 }),
        cymbal('...x.....x..', { level: 0.09, len: 0.04 }),
        drums.kick(energy > 0.4 ? 'o..o..o..o..' : 'o.....o.....', { level: 0.22, punch: 8 }),
        energy > 0.35
          ? drums.snare(rng.pick(['.....o.....o', '..o.....o...', '...........o']), { level: 0.1 + energy * 0.08 })
          : null,
        // brush swirl
        `s("pink*4").hpf(1500).lpf(5000).attack(0.12).decay(0.25).sustain(0).gain(${(0.035 + (1 - energy) * 0.02).toFixed(3)})`,
      ]),
      bass: voice(walkingBass(ctx, energy < 0.3), 'triangle', {
        gain: 0.62,
        lpf: 650 + Math.round(energy * 300),
        attack: 0.008,
        decay: 0.6,
        sustain: 0.35,
        release: 0.08,
        fmh: 1,
        fmi: 0.6,
        fmdecay: 0.1,
        fmsustain: 0,
      }),
      chords: voice(comp, 'triangle', {
        gain: 0.13,
        fmh: 1,
        fmi: 0.7,
        fmdecay: 0.3,
        fmsustain: 0.1,
        lpf: 1400 + Math.round(energy * 900),
        attack: 0.006,
        decay: 0.9,
        sustain: 0.2,
        release: 0.2,
        room: 0.3,
        pan: 0.4,
      }),
      melody: voice(jazzLine(ctx), lead.sound, {
        gain: lead.gain,
        fmh: lead.fmh,
        fmi: lead.fmi,
        fmdecay: 0.25,
        fmsustain: 0.1,
        lpf: 2000 + Math.round(energy * 800),
        attack: 0.008,
        decay: 0.8,
        sustain: 0.22,
        release: 0.2,
        room: 0.3,
        pan: 0.57,
      }),
      extra: null,
    };
  },
};

// ---------- Celtic jig (6/8: two dotted beats per bar) ----------

/** Eight bars in A A' A B form: chord tones on both beats, running eighths between, long cadences. */
function jigTune(ctx) {
  const { rng, chords, energy } = ctx;
  // groups of three eighths: 'x' = new note, '_' = hold
  const cell = () =>
    rng.weighted([['xxx', 2 + energy * 5], ['x_x', 4 - energy * 2.5], ['x__', 1.4 - energy], ['xx_', 0.5]]);
  const A = [cell() + cell(), cell() + 'x_x'];
  const B = [cell() + cell(), 'xxx' + cell()];
  const shapes = [A, A, B, A];
  let deg = rng.pick([2, 4, 7]);
  let dir = 1;
  const written = [];
  const out = chords.map((c, b) => {
    // bars 4-5 restate bars 0-1 when the harmony agrees
    if ((b === 4 || b === 5) && chords[b - 4].degree === c.degree) {
      deg = written[b - 4].end;
      return written[b - 4].text;
    }
    let rhythm = shapes[Math.floor(b / 2) % 4][b % 2];
    if (b === chords.length - 1) rhythm = 'xxxx__';
    else if (b === 3) rhythm = rhythm.slice(0, 3) + 'x__';
    const slots = [...rhythm].map((r, i) => {
      if (r !== 'x') return '_';
      if (b === chords.length - 1 && i === 3) {
        deg = Math.round(deg / 7) * 7; // home
      } else if (i % 3 === 0) {
        deg = nextTone(deg, c.degree, dir);
      } else {
        deg += rng.weighted([[dir, 6], [-dir, 2], [2 * dir, 1]]);
      }
      if (deg >= 8) dir = -1;
      else if (deg <= 1) dir = 1;
      else if (i % 3 === 0 && rng.chance(0.4)) dir = -dir;
      deg = Math.max(-2, Math.min(9, deg));
      let m = pitch(ctx, deg, 72);
      while (m > 86) m -= 12;
      while (m < 69) m += 12;
      // a quick grace note on some beats
      if (i % 3 === 0 && m < 85 && rng.chance(energy * 0.18)) {
        let g = pitch(ctx, deg + 1, 72);
        while (g - m > 6) g -= 12;
        while (m - g > 6) g += 12;
        return `[${noteName(g)} ${noteName(m)}@5]`;
      }
      return noteName(m);
    });
    const text = bar(slots);
    written[b] = { text, end: deg };
    return text;
  });
  return out;
}

const celticJig = {
  id: 'celtic-jig',
  name: 'Celtic Jig',
  group: 'Jazz & Folk',
  blurb: 'Lilting 6/8 whistle over a drone and frame drum.',
  // bpm counts the dotted-quarter pulse, two per bar
  bpm: [92, 112],
  beatsPerBar: 2,
  modes: ['major', 'mixolydian', 'dorian'],
  progressions: {
    major: [[0, 0, 3, 4, 0, 0, 4, 0], [0, 3, 0, 4, 0, 3, 4, 0], [0, 5, 3, 4, 0, 5, 4, 0]],
    mixolydian: [[0, 0, 6, 6, 0, 0, 6, 0], [0, 6, 3, 0, 0, 6, 3, 0]],
    dorian: [[0, 0, 6, 6, 0, 0, 6, 0], [0, 3, 0, 6, 0, 3, 6, 0]],
  },
  chordCenter: 57,
  noFill: true,
  trim: 1.7,
  build(ctx) {
    const { rng, energy, chords, keyPc } = ctx;
    // 12 sixteenths per bar, beats on 0 and 6
    const frame =
      energy < 0.35
        ? rng.pick(['x.....o.....', 'x.....o...o.'])
        : energy < 0.7
          ? rng.pick(['x...o.x...o.', 'x.o.o.o.o.o.', 'x...o.o...o.'])
          : rng.pick(['x.o.ooo.o.oo', 'xoo.o.xoo.o.', 'x.o.o.x.oooo']);
    let low = 36 + keyPc;
    if (low < 40) low += 12;
    const drone = chords.map(() => bar([chordToken([low, low + 7])]));
    const style = rng.pick(['strum', 'strum', 'pick']);
    const accompaniment = chords.map(({ notes }) => {
      if (style === 'pick') {
        const n = notes.map(noteName);
        return bar(energy > 0.4 ? [n[0], n[1], n[2], n[1], n[2], n[1]] : [n[0], '_', n[1], n[2], '_', n[1]]);
      }
      const x = chordToken(notes);
      return bar(energy > 0.55 ? [x, '~', x, x, '~', x] : energy > 0.25 ? [x, '_', x, x, '_', '~'] : [x, '_', '_', x, '_', '_']);
    });
    const whistle = rng.pick([
      { sound: 'sine', fmh: 2, fmi: 0.25, gain: 0.23 },
      { sound: 'triangle', fmh: 1, fmi: 0, gain: 0.22 },
      { sound: 'sine', fmh: 1, fmi: 0.6, gain: 0.22 },
    ]);
    return {
      drums: stackCode([
        drums.tom(frame, { level: 0.2 + energy * 0.16, tone: rng.pick(['d2', 'e2', 'g2']) }),
        drums.snare(energy > 0.5 ? '...o.....o.o' : '......o.....', { level: 0.07 + energy * 0.05, color: 900, len: 0.06 }),
        energy > 0.75 ? drums.rim('...x.....x..', { level: 0.08, tone: 'd5' }) : null,
      ]),
      bass: voice(drone, 'sawtooth', {
        gain: 0.17,
        lpf: 380 + Math.round(energy * 250),
        attack: 0.15,
        sustain: 1,
        release: 0.4,
        room: 0.3,
      }),
      chords: voice(accompaniment, 'sawtooth', {
        gain: style === 'pick' ? 0.15 : 0.095,
        lpf: 1100 + Math.round(energy * 800),
        lpenv: 2,
        lpdecay: 0.12,
        attack: 0.004,
        decay: 0.35,
        sustain: 0.08,
        release: 0.12,
        room: 0.25,
        pan: 0.38,
      }),
      melody: voice(jigTune(ctx), whistle.sound, {
        gain: whistle.gain,
        fmh: whistle.fmh,
        fmi: whistle.fmi,
        lpf: 2400 + Math.round(energy * 600),
        attack: 0.025,
        decay: 0.2,
        sustain: 0.75,
        release: 0.09,
        vib: 5,
        vibmod: 0.12,
        room: 0.4,
        roomsize: 3,
        pan: 0.56,
      }),
      extra: null,
    };
  },
};

// ---------- Dub reggae ----------

/** Off-beat horn-like phrases, mostly silent so the echo can answer. */
function dubPhrase(ctx) {
  const { rng, chords, energy } = ctx;
  const rhythms = [
    '..x_x___........',
    '......x_x_x___..',
    'x__.x_______....',
    '....x_..x_x_____',
    '..........x_x___',
  ];
  const A = rng.pick(rhythms);
  const B = rng.pick(rhythms);
  const start = rng.pick([0, 2, 4]);
  return chords.map((c, b) => {
    const plays = b % 2 === 0 || rng.chance(energy * 0.6);
    if (!plays) return bar(['~']);
    let deg = nextTone(start + rng.pick([-1, 0, 1]), c.degree, 1);
    return bar(
      [...(b % 4 === 2 ? B : A)].map((r) => {
        if (r !== 'x') return r === '_' ? '_' : '~';
        const name = noteName(pitch(ctx, deg, 60));
        deg += rng.pick([-2, -1, -1, 1, 2]);
        deg = Math.max(-1, Math.min(7, deg));
        return name;
      }),
    );
  });
}

const dubReggae = {
  id: 'dub-reggae',
  name: 'Dub Reggae',
  group: 'Jazz & Folk',
  blurb: 'One-drop drums, deep bass and long echoes.',
  bpm: [68, 80],
  modes: ['minor', 'dorian', 'mixolydian'],
  progressions: {
    minor: [[0, 0, 3, 3], [0, 6, 0, 6], [0, 3, 4, 0]],
    dorian: [[0, 0, 3, 3], [0, 3, 0, 3]],
    mixolydian: [[0, 0, 6, 3], [0, 6, 3, 0]],
  },
  trim: 0.97,
  build(ctx) {
    const { rng, energy, chords, bpm } = ctx;
    const echo = (beats) => +Math.min(1, (60 / bpm) * beats).toFixed(3);
    const hats =
      energy < 0.35
        ? rng.pick(['..x...x...x...x.', 'x...x...x...x...'])
        : energy < 0.7
          ? rng.pick(['x.o.x.o.x.o.x.o.', 'o.x.o.x.o.x.o.x.'])
          : rng.pick(['x.oox.o.x.oox.o.', 'x.o.x.ooo.x.x.oo']);
    // letters: r root, f fifth, h the seventh, o octave
    const lines = rng.pick([
      ['r__.......r_f_..', 'r_____..f_h_f_..', 'r_.rr_..f_h_o_f_'],
      ['..r_r_f_r_______', '..r_r_f_h_f_r___', 'r.r_h_f_..r_f_h_'],
      ['r_____f_........', 'r___..r_f___h_f_', 'r__r..o_..h_f_r_'],
    ]);
    const line = lines[energy < 0.35 ? 0 : energy < 0.7 ? 1 : 2];
    const low = chords.map(({ degree, root }) => {
      const r = root > 43 ? root - 12 : root;
      const up = (steps) => r + pitch(ctx, degree + steps, 36) - pitch(ctx, degree, 36);
      const map = { r, f: up(4), h: up(6), o: r + 12 };
      return bar([...line].map((ch) => (map[ch] ? noteName(map[ch]) : ch === '_' ? '_' : '~')));
    });
    const skankShape =
      energy > 0.65 ? rng.pick(['....x.x.....x.x.', '..x...x...x...x.']) : rng.pick(['....x.......x...', '....x.......x.x.']);
    const skank = chords.map(({ notes }) => bar([...skankShape].map((c) => (c === 'x' ? chordToken(notes) : '~'))));
    const organ = chords.map(({ notes }) => {
      const x = chordToken(notes.map((n) => n - 12));
      return bar(['~', x, '~', x, '~', x, '~', x]);
    });
    const lead = rng.pick([
      { sound: 'square', gain: 0.1, lpf: 1300 },
      { sound: 'triangle', gain: 0.22, lpf: 1900 },
      { sound: 'sawtooth', gain: 0.1, lpf: 1200 },
    ]);
    return {
      drums: stackCode([
        // one drop: nothing on the one, everything lands on three
        drums.kick(energy > 0.75 ? '........x.....o.' : '........x.......', { level: 0.75, punch: 14 }),
        drums.rim('........x.......', { level: 0.2, tone: rng.pick(['g4', 'a4', 'c5']) }),
        drums.snare(energy > 0.6 ? '........x.....o.' : '........x.......', { level: 0.2, color: 1400, len: 0.1 }),
        drums.hat(hats, { level: 0.07 + energy * 0.04, color: 5500 }),
        energy > 0.5 && rng.chance(0.6) ? drums.openHat('..............x.', { level: 0.05 }) : null,
      ]),
      bass: voice(low, rng.pick(['sine', 'triangle']), {
        gain: 0.6,
        lpf: 300 + Math.round(energy * 120),
        attack: 0.012,
        decay: 0.5,
        sustain: 0.7,
        release: 0.1,
        fmh: 1,
        fmi: 0.5,
      }),
      chords: voice(skank, rng.pick(['sawtooth', 'square']), {
        gain: 0.11,
        hpf: 350,
        lpf: 1500 + Math.round(energy * 900),
        attack: 0.004,
        decay: 0.11,
        sustain: 0,
        release: 0.05,
        delay: 0.35,
        delaytime: echo(0.75),
        delayfeedback: 0.5,
        room: 0.25,
        pan: 0.42,
      }),
      melody: voice(dubPhrase(ctx), lead.sound, {
        gain: lead.gain,
        lpf: lead.lpf + Math.round(energy * 500),
        attack: 0.03,
        decay: 0.4,
        sustain: 0.55,
        release: 0.18,
        vib: 4,
        vibmod: 0.1,
        delay: 0.45,
        delaytime: echo(rng.pick([0.75, 1])),
        delayfeedback: 0.52,
        room: 0.35,
        pan: 0.57,
      }),
      // organ bubble on the off-beats, only once there is some energy
      extra:
        energy > 0.3
          ? voice(organ, 'sine', { gain: 0.07, fmh: 2, fmi: 0.5, lpf: 1100, attack: 0.008, decay: 0.12, sustain: 0.2, release: 0.05 })
          : null,
    };
  },
};

export default [jazzTrio, celticJig, dubReggae];

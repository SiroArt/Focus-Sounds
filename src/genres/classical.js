// Composed-sounding keyboard music: baroque, classical-era and a slow nocturne. No drums, synths only.
// The shared melody() is not used: these genres need real voice leading, so every line is built here
// from chord tones on the beats, stepwise motion between them, and phrases with half and full cadences.
import { voice, bar, stackCode, chordToken } from '../engine/compose.js';
import { noteName, degreeToMidi } from '../engine/theory.js';

// ---------- Pitch helpers (everything is a scale degree, 0 = tonic) ----------

const mod7 = (d) => ((d % 7) + 7) % 7;

/** Degree -> MIDI. In minor the 6th and 7th are raised over the dominant, giving a true cadence. */
function pitch(ctx, deg, chordDeg, base = 60) {
  const raise = ctx.mode === 'minor' && chordDeg === 4 && mod7(deg) >= 5 ? 1 : 0;
  return degreeToMidi(base + ctx.keyPc, ctx.mode, deg) + raise;
}

const isChordTone = (deg, chordDeg) => [0, 2, 4].includes(mod7(deg - chordDeg));

/** All degrees whose pitch lies in [lo, hi] and (optionally) belongs to the chord. */
function degreesIn(ctx, chordDeg, lo, hi, chordOnly = true) {
  const out = [];
  for (let d = -21; d <= 35; d++) {
    const m = pitch(ctx, d, chordDeg);
    if (m >= lo && m <= hi && (!chordOnly || isChordTone(d, chordDeg))) out.push(d);
  }
  return out;
}

/** Intervals a singer would avoid: the tritone, and the augmented second of the raised minor scale. */
function awkward(ctx, a, chordA, b, chordB) {
  const semis = Math.abs(pitch(ctx, a, chordA) - pitch(ctx, b, chordB));
  return semis === 6 || (semis === 3 && Math.abs(a - b) === 1);
}

/** Chord tone near the previous note that also leans towards `aim`. */
function target(ctx, chordDeg, prev, aim, lo, hi, avoid, prevChord = chordDeg) {
  const options = degreesIn(ctx, chordDeg, lo, hi).map((d) => {
    const move = Math.abs(d - prev);
    const cost = Math.abs(d - aim) * 0.7 + move * 0.5 + (move === 0 ? 1.6 : 0) + (move > 4 ? 6 : 0) +
      (awkward(ctx, prev, prevChord, d, chordDeg) ? 4 : 0) + (avoid?.(d) ? 4 : 0);
    return [d, Math.exp(-cost)];
  });
  return ctx.rng.weighted(options);
}

/** `n` passing notes leading from `from` to `to`, preferring steps and never leaping widely. */
function path(ctx, from, to, n, chords) {
  // chords[0] belongs to `from`, chords[1..n] to the passing notes, chords[n + 1] to `to`
  let best = null;
  let bestCost = Infinity;
  for (let attempt = 0; attempt < 60; attempt++) {
    const notes = [];
    let at = from;
    let cost = 0;
    for (let i = 0; i < n; i++) {
      const left = n - i; // moves still available after this one
      const towards = Math.sign(to - at) || ctx.rng.pick([-1, 1]);
      const step = ctx.rng.weighted([[towards, 6], [-towards, 2], [2 * towards, 1], [-2 * towards, 0.4]]);
      cost += awkward(ctx, at, chords[i], at + step, chords[i + 1]) ? 4 : 0;
      at += step;
      cost += Math.abs(step) - 1 + (Math.abs(to - at) > left * 1.5 ? 5 : 0);
      if (notes.length > 1 && notes[notes.length - 2] === at) cost += 0.6; // trill-like wobble
      notes.push(at);
    }
    cost += awkward(ctx, at, chords[n], to, chords[n + 1]) ? 4 : 0;
    const last = Math.abs(to - at);
    cost += last === 1 ? 0 : last === 0 ? 2 : last === 2 ? 1.2 : last * 3;
    if (cost < bestCost) [best, bestCost] = [notes, cost];
  }
  return best;
}

/**
 * Turn a plan into pitches. plan = per bar a list of {at, strong} onsets (in steps).
 * Strong onsets get chord tones, the others walk between them.
 */
function line(ctx, plan, { lo, hi, contour, start }) {
  const flat = plan.flatMap((onsets, b) => onsets.map((o) => ({ ...o, b, chord: ctx.chords[b].degree })));
  const room = degreesIn(ctx, 0, lo, hi, false);
  const low = room[0];
  const span = room[room.length - 1] - low;
  let prev = start ?? degreesIn(ctx, ctx.chords[0].degree, lo + 5, hi - 5)[0];
  let prevChord = ctx.chords[0].degree;
  flat.forEach((n, i) => {
    if (!n.strong && i > 0) return;
    // no parallel fifths or octaves against the bass from one downbeat to the next
    const above = (d, b) => (((pitch(ctx, d, ctx.chords[b].degree) - ctx.chords[b].root) % 12) + 12) % 12;
    const before = n.at === 0 && n.b > 0 ? flat.findLast((m) => m.b === n.b - 1 && m.at === 0) : null;
    const parallel = (d) =>
      before && [0, 7].includes(above(d, n.b)) && above(before.deg, before.b) === above(d, n.b) && d !== before.deg;
    n.deg =
      n.close !== undefined
        ? cadenceNote(ctx, n.chord, n.close, prev, lo, hi)
        : target(ctx, n.chord, prev, low + span * contour[n.b], lo, hi, parallel, prevChord);
    prev = n.deg;
    prevChord = n.chord;
  });
  for (let i = 0; i < flat.length; i++) {
    if (flat[i].deg !== undefined) continue;
    let j = i;
    while (j < flat.length && flat[j].deg === undefined) j++;
    const from = flat[i - 1].deg;
    const to = j < flat.length ? flat[j].deg : from;
    const around = flat.slice(i - 1, j + 1).map((m) => m.chord);
    if (j === flat.length) around.push(around[around.length - 1]);
    path(ctx, from, to, j - i, around).forEach((d, k) => (flat[i + k].deg = d));
    i = j - 1;
  }
  return flat;
}

/** Notes of a line -> bar strings with `steps` slots, each note held until the next one. */
function toBars(ctx, notes, bars, steps) {
  return Array.from({ length: bars }, (_, b) => {
    const slots = Array(steps).fill('_');
    slots[0] = '~';
    for (const n of notes) if (n.b === b) slots[n.at] = n.rest ? '~' : noteName(pitch(ctx, n.deg, n.chord));
    return bar(slots);
  });
}

const onsets = (list, beat) => list.map((at) => ({ at, strong: at % beat === 0 }));

/** The closing note of a phrase: the wanted chord member in the octave closest to the line so far. */
function cadenceNote(ctx, chordDeg, member, prev, lo, hi) {
  const all = degreesIn(ctx, chordDeg, lo, hi).filter((d) => mod7(d) === mod7(member));
  return all.reduce((a, b) => (Math.abs(b - prev) < Math.abs(a - prev) ? b : a));
}

/** Restate bar `src` at the pitch level of bar `dst`'s chord (a diatonic sequence). */
function sequence(ctx, notes, dst, src, lo, hi) {
  const model = notes.filter((n) => n.b === src);
  const copy = notes.filter((n) => n.b === dst);
  const before = notes[notes.indexOf(copy[0]) - 1].deg;
  const diff = mod7(ctx.chords[dst].degree - ctx.chords[src].degree);
  const fits = [-14, -7, 0, 7, 14]
    .map((o) => diff + o)
    .filter((shift) => model.every((n) => {
      const m = pitch(ctx, n.deg + shift, ctx.chords[dst].degree);
      return m >= lo && m <= hi;
    }));
  if (!fits.length || model.length !== copy.length) return;
  const gap = (shift) => Math.abs(model[0].deg + shift - before);
  const shift = fits.reduce((a, b) => (gap(b) < gap(a) ? b : a));
  // the copy must also lead on smoothly, unless the following bar is itself about to be restated
  const after = dst === 1 ? null : notes[notes.indexOf(copy[copy.length - 1]) + 1];
  const leaves = after ? Math.abs(model[model.length - 1].deg + shift - after.deg) : 0;
  const phrase = [notes[notes.indexOf(copy[0]) - 1], ...copy.map((n, i) => ({ ...n, deg: model[i].deg + shift })), after];
  const rough = phrase.some((n, i) => i && n && awkward(ctx, phrase[i - 1].deg, phrase[i - 1].chord, n.deg, n.chord));
  if (!rough && gap(shift) <= 4 && leaves <= 4) copy.forEach((n, i) => (n.deg = model[i].deg + shift));
}

/** Bass note of a chord, kept between D2 and D3. */
function bassMidi(ctx, deg, chordDeg) {
  let m = pitch(ctx, deg, chordDeg, 36);
  while (m > 49) m -= 12;
  while (m < 38) m += 12;
  return m;
}

/** Close-position triad inside the tenor register, moving as little as possible from `prev`. */
function closeChord(ctx, chordDeg, prev, lo, hi) {
  const pool = degreesIn(ctx, chordDeg, lo, hi).map((d) => pitch(ctx, d, chordDeg));
  const options = pool.slice(0, -2).map((_, i) => pool.slice(i, i + 3));
  const centre = (c) => (c[0] + c[1] + c[2]) / 3;
  const want = prev ? centre(prev) : (lo + hi) / 2;
  return options.reduce((a, b) => (Math.abs(centre(b) - want) < Math.abs(centre(a) - want) ? b : a));
}

function voicings(ctx, lo, hi) {
  let prev = null;
  return ctx.chords.map(({ degree }) => (prev = closeChord(ctx, degree, prev, lo, hi)));
}

// ---------- Synth keyboards ----------

const piano = (ctx, extra) => ({
  attack: 0.004,
  decay: 1.4,
  sustain: 0.12,
  release: 0.35,
  fmh: 1,
  fmi: 0.8 + ctx.energy * 0.7,
  fmdecay: 0.35,
  fmsustain: 0.15,
  lpf: Math.round(1900 + ctx.energy * 1600),
  ...extra,
});

// ---------- Baroque ----------

const baroque = {
  id: 'baroque',
  name: 'Baroque Invention',
  group: 'Classical',
  blurb: 'Running keyboard counterpoint over a walking bass.',
  bpm: [66, 82],
  modes: ['major', 'minor'],
  progressions: {
    major: [
      [0, 3, 6, 2, 5, 1, 4, 0],
      [0, 4, 5, 2, 3, 0, 4, 0],
      [0, 3, 4, 0, 5, 1, 4, 0],
    ],
    minor: [
      [0, 3, 6, 2, 5, 3, 4, 0],
      [0, 4, 0, 4, 5, 3, 4, 0],
      [0, 6, 5, 4, 0, 3, 4, 0],
    ],
  },
  trim: 1.7,
  build(ctx) {
    const { rng, energy, chords } = ctx;
    // one beat = 4 sixteenths
    const cells = [[0, 2], [0, 1, 2, 3], [0, 2, 3], [0, 1, 2]];
    const cell = () =>
      rng.weighted([
        [cells[0], 4 - energy * 3],
        [cells[1], 1 + energy * 4],
        [cells[2], 2],
        [cells[3], 1],
      ]);
    const rhythm = () => [0, 1, 2, 3].flatMap((beat) => cell().map((s) => beat * 4 + s));
    const A = rhythm();
    const B = rhythm();
    const plan = [A, A, A, [0, 4, 6, 8], A, A, B, [0]].map((r) => onsets(r, 4));
    plan[3][3].close = chords[3].degree + rng.pick([2, 4]);
    plan[3][3].strong = true;
    plan[7][0].close = 0;
    const rise = rng.pick([
      [0.5, 0.45, 0.4, 0.4, 0.55, 0.7, 0.55, 0.3],
      [0.4, 0.55, 0.65, 0.5, 0.45, 0.65, 0.5, 0.4],
      [0.7, 0.6, 0.5, 0.35, 0.6, 0.55, 0.45, 0.35],
    ]);
    const upper = line(ctx, plan, { lo: 67, hi: 83, contour: rise });
    for (const [dst, src] of [[1, 0], [2, 0], [5, 4]]) sequence(ctx, upper, dst, src, 67, 83);

    // walking bass: root, passing note, another chord tone, approach to the next root.
    // Each note takes the octave nearest the one before, so steps stay steps.
    const near = (deg, chordDeg, prev) => {
      const m = pitch(ctx, deg, chordDeg, 36);
      const options = [-24, -12, 0, 12, 24].map((o) => m + o).filter((x) => x >= 36 && x <= 52);
      return options.reduce((x, y) => (Math.abs(y - prev) < Math.abs(x - prev) ? y : x));
    };
    const melodyAt = (b, beat) => {
      const n = upper.findLast((m) => m.b === b && m.at <= beat * 4);
      return pitch(ctx, n.deg, n.chord);
    };
    // semitone-wise rating of a bass bar: leaps, repeats, clashes and parallels with the melody
    const rate = (midis, b, before) => {
      let cost = 0;
      let last = before;
      midis.forEach((m, beat) => {
        const top = melodyAt(b, beat);
        const above = (((top - m) % 12) + 12) % 12;
        if (last) {
          const move = Math.abs(m - last.m);
          cost += (move === 0 ? 4 : 0) + (move === 6 ? 5 : 0) + (move === 3 && beat % 2 ? 0.5 : 0) + Math.max(0, move - 4) * 0.7;
          if (move > 7) cost += 6;
          if ((above === 0 || above === 7) && above === last.above && top !== last.top && m !== last.m) cost += 4;
        }
        if ([1, 6, 11].includes(above)) cost += beat % 2 ? 2 : 5;
        last = { m, top, above };
      });
      return [cost, last];
    };
    let last = null;
    const bassBars = chords.map(({ degree }, b) => {
      if (b === 7) return bar([noteName(near(0, 0, last.m)), '_', '_', '_']);
      const next = chords[b + 1].degree;
      let best = null;
      for (const third of [2, 4, 0]) {
        for (const second of [-1, 1, 2, -2]) {
          for (const side of [-1, 1]) {
            const rootMidi = near(degree, degree, last?.m ?? 43);
            const two = near(degree + second, degree, rootMidi);
            const three = near(degree + third, degree, two);
            const four = near(next + side, degree, three);
            const arrival = near(next, next, four);
            const midis = [rootMidi, two, three, four];
            const [cost, end] = rate(midis, b, last);
            const lead = Math.abs(arrival - four);
            const total = cost + (lead > 2 ? lead : 0) + (Math.abs(two - rootMidi) > 4 ? 2 : 0) + rng.next() * 2;
            if (!best || total < best.total) best = { total, midis, end };
          }
        }
      }
      last = best.end;
      return bar(best.midis.map(noteName));
    });

    // inner voice: slower chord tones, held under the running line
    let alto = 4;
    const inner = chords.map(({ degree }, b) => {
      const count = b === 7 ? 1 : energy > 0.65 ? 4 : 2;
      const slots = Array.from({ length: count }, () => {
        alto = target(ctx, degree, alto, 2, 55, 66);
        return noteName(pitch(ctx, alto, degree));
      });
      return bar(slots);
    });

    const keys = rng.pick([
      { sound: 'sine', fmh: 3, fmi: 1.1 + energy * 0.5, lpf: 3000 },
      { sound: 'triangle', fmh: 2, fmi: 1 + energy * 0.6, lpf: 3200 },
      { sound: 'sawtooth', fmh: 1, fmi: 0.2, lpf: 1900 + Math.round(energy * 900), level: 0.7 },
    ]);
    return {
      drums: null,
      bass: voice(bassBars, 'triangle', { gain: 0.42, lpf: 800, attack: 0.008, decay: 0.7, sustain: 0.35, release: 0.12 }),
      chords: voice(inner, 'triangle', {
        gain: 0.17,
        lpf: 1700,
        attack: 0.012,
        decay: 0.9,
        sustain: 0.3,
        release: 0.2,
        room: 0.25,
        pan: 0.38,
      }),
      melody: voice(toBars(ctx, upper, 8, 16), keys.sound, {
        gain: 0.3 * (keys.level ?? 1),
        fmh: keys.fmh,
        fmi: keys.fmi,
        fmdecay: 0.18,
        fmsustain: 0.1,
        lpf: keys.lpf,
        attack: 0.003,
        decay: 0.55,
        sustain: 0.12,
        release: 0.12,
        room: 0.25,
        pan: 0.58,
      }),
      extra: null,
    };
  },
};

// ---------- Classical era ----------

const classical = {
  id: 'classical',
  name: 'Classical Sonatina',
  group: 'Classical',
  blurb: 'Alberti bass with calm question-and-answer phrases.',
  bpm: [76, 96],
  modes: ['major', 'minor'],
  progressions: {
    major: [
      [0, 3, 0, 4, 0, 3, 4, 0],
      [0, 4, 0, 4, 0, 1, 4, 0],
      [0, 5, 1, 4, 0, 3, 4, 0],
    ],
    minor: [
      [0, 3, 0, 4, 0, 3, 4, 0],
      [0, 4, 0, 4, 0, 5, 4, 0],
      [0, 5, 3, 4, 0, 3, 4, 0],
    ],
  },
  trim: 1.75,
  build(ctx) {
    const { rng, energy, chords } = ctx;
    // rhythms on an eighth-note grid
    const calm = [[0, 4, 6], [0, 2, 4], [0, 3, 4, 6], [0, 4]];
    const busy = [[0, 2, 3, 4, 6], [0, 1, 2, 4, 6], [0, 4, 5, 6, 7], [0, 2, 4, 5, 6, 7]];
    const pickRhythm = () => rng.pick(rng.chance(energy) ? busy : calm);
    const A = pickRhythm();
    const B = pickRhythm();
    const half = rng.pick([[0, 2, 4], [0, 4]]);
    const plan = [A, B, A, half, A, B, rng.pick(busy), [0]].map((r) => onsets(r, 4));
    const last = plan[3][plan[3].length - 1];
    last.close = rng.pick([1, 4]); // question: left open on the dominant
    last.strong = true;
    plan[7][0].close = 0; // answer: home
    const shape = rng.pick([
      [0.4, 0.55, 0.65, 0.45, 0.4, 0.55, 0.6, 0.35],
      [0.6, 0.45, 0.55, 0.5, 0.6, 0.7, 0.45, 0.35],
      [0.35, 0.5, 0.45, 0.6, 0.35, 0.6, 0.5, 0.4],
    ]);
    const tune = line(ctx, plan, { lo: 69, hi: 83, contour: shape });
    const tuneBars = toBars(ctx, tune, 8, 8);
    // the answer opens exactly like the question wherever the harmony allows it
    for (const b of [0, 1, 2]) if (chords[b].degree === chords[b + 4].degree) tuneBars[b + 4] = tuneBars[b];

    const chordsAt = voicings(ctx, 52, 67);
    const figure = rng.pick([
      [0, 2, 1, 2],
      [0, 2, 1, 2],
      [0, 1, 2, 1],
    ]);
    const alberti = chordsAt.map((c, b) =>
      b === 7
        ? bar([chordToken(c), '_', '_', '_'])
        : bar(Array.from({ length: 8 }, (_, i) => noteName(c[figure[i % 4]]))),
    );
    const low = chords.map(({ degree }, b) => {
      const root = noteName(bassMidi(ctx, degree, degree));
      return bar(b === 3 || b === 7 || energy < 0.6 ? [root, '_', '_', '~'] : [root, '_', root, '~']);
    });

    return {
      drums: null,
      bass: voice(low, 'sine', { gain: 0.34, attack: 0.01, decay: 1.2, sustain: 0.35, release: 0.2, fmh: 1, fmi: 0.5 }),
      chords: voice(alberti, 'triangle', {
        gain: 0.19,
        lpf: 1500 + Math.round(energy * 700),
        attack: 0.006,
        decay: 0.6,
        sustain: 0.2,
        release: 0.15,
        room: 0.25,
        pan: 0.4,
      }),
      melody: voice(tuneBars, rng.pick(['sine', 'sine', 'triangle']), piano(ctx, { gain: 0.34, room: 0.3, pan: 0.57 })),
      extra: null,
    };
  },
};

// ---------- Nocturne (3/4) ----------

const nocturne = {
  id: 'nocturne',
  name: 'Quiet Nocturne',
  group: 'Classical',
  blurb: 'Slow waltz-time piano, soft and spacious.',
  bpm: [66, 80],
  beatsPerBar: 3,
  modes: ['major', 'minor'],
  progressions: {
    major: [
      [0, 5, 3, 4, 0, 5, 4, 0],
      [0, 2, 3, 4, 5, 1, 4, 0],
      [0, 3, 0, 4, 5, 3, 4, 0],
    ],
    minor: [
      [0, 5, 3, 4, 0, 5, 4, 0],
      [0, 3, 6, 2, 5, 3, 4, 0],
      [0, 5, 2, 6, 5, 3, 4, 0],
    ],
  },
  trim: 1.45,
  build(ctx) {
    const { rng, energy, chords } = ctx;
    // 6 eighths per bar
    const slow = [[0], [0, 4], [0, 2]];
    const moving = [[0, 2, 4], [0, 4, 5], [0, 3, 4], [0, 2, 3, 4]];
    const pickRhythm = () => rng.pick(rng.chance(0.3 + energy * 0.6) ? moving : slow);
    const A = pickRhythm();
    const B = rng.pick(moving);
    const plan = [A, B, A, [0], A, B, rng.pick(moving), [0]].map((r) => onsets(r, 6));
    // beat 3 is also harmonic when it is held into the next bar
    for (const p of plan) for (const o of p) if (o.at === 4 && p[p.length - 1] === o) o.strong = rng.chance(0.5);
    plan[3][0].close = chords[3].degree + rng.pick([2, 4]);
    plan[7][0].close = rng.pick([0, 0, 2]);
    const shape = rng.pick([
      [0.35, 0.5, 0.65, 0.5, 0.55, 0.75, 0.5, 0.35],
      [0.6, 0.5, 0.45, 0.35, 0.6, 0.7, 0.5, 0.4],
    ]);
    const song = toBars(ctx, line(ctx, plan, { lo: 69, hi: 83, contour: shape }), 8, 6);

    const chordsAt = voicings(ctx, 54, 68);
    const style = rng.pick(['waltz', 'broken', 'rolling']);
    const roots = chords.map(({ degree }) => bar([noteName(bassMidi(ctx, degree, degree)), '_', '_']));
    const left = chordsAt.map((c, b) => {
      const n = c.map(noteName);
      if (b === 7) return bar(['~', chordToken(c), '_', '_', '_', '_']);
      if (style === 'waltz') {
        const soft = chordToken(c.slice(energy > 0.5 ? 0 : 1));
        return bar(['~', '_', soft, '_', soft, '_']);
      }
      if (style === 'broken') return bar(['~', n[0], n[1], n[2], n[1], energy > 0.35 ? n[0] : '_']);
      return bar(['~', n[0], n[2], '_', n[1], '_']);
    });
    const pad = chordsAt.map((c) => chordToken(c));

    return {
      drums: null,
      bass: voice(roots, 'sine', { gain: 0.3, attack: 0.012, decay: 2, sustain: 0.3, release: 0.5, fmh: 1, fmi: 0.4, room: 0.3 }),
      chords: voice(left, 'triangle', {
        gain: style === 'waltz' ? 0.1 : 0.19,
        lpf: 1300 + Math.round(energy * 700),
        attack: 0.01,
        decay: 1.2,
        sustain: 0.2,
        release: 0.6,
        room: 0.5,
        roomsize: 4,
        pan: 0.42,
      }),
      melody: voice(song, 'sine', piano(ctx, { gain: 0.33, decay: 2.2, sustain: 0.18, release: 0.8, room: 0.55, roomsize: 4, pan: 0.56 })),
      // a barely audible sustain-pedal halo
      extra: stackCode([voice(pad, 'sine', { gain: 0.045, attack: 0.5, sustain: 1, release: 1.2, room: 0.7, roomsize: 4 })]),
    };
  },
};

export default [baroque, classical, nocturne];

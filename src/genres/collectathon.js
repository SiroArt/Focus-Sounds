// Original music in the manner of late-90s cartoon platformer soundtracks. All tunes are generated here.
import { voice, drums, bar, stackCode, chordToken } from '../engine/compose.js';
import { MODES, noteName, voiceNear } from '../engine/theory.js';

// 12 steps per bar: four swung beats of three triplet eighths each.
const PASS = 8; // bars before the tune moves to the next instrument

const mod12 = (m) => ((m % 12) + 12) % 12;

/**
 * Own chord plan on top of the engine's: pitch classes per bar, so that an occasional secondary
 * dominant (major chord + flat seventh a fifth above the next root) is shared by all parts.
 */
function plan(ctx) {
  const { rng, chords, mode, keyPc } = ctx;
  const scale = MODES[mode].map((i) => mod12(keyPc + i));
  const own = chords.map(({ root, notes }) => ({ root, notes, pcs: notes.map(mod12), scale }));
  if (mode === 'major' || mode === 'mixolydian') {
    // the same spot in each 4-bar phrase, so the tune stays recognisable
    const spot = rng.pick([1, 2]);
    for (let i = spot; i < own.length - 1; i += 4) {
      if (i > 4 || rng.chance(0.7)) {
        const next = chords[i + 1];
        if (next.degree % 7 === 0) continue; // that would just be the ordinary V
        let root = next.root + 7;
        if (root > 47) root -= 12;
        const pcs = [0, 4, 7, 10].map((x) => mod12(root + x));
        // scale notes a half step away from a borrowed chord tone give way to it
        const local = [...scale.filter((p) => !pcs.some((c) => [1, 11].includes(mod12(p - c)))), ...pcs];
        own[i] = { root, notes: voiceNear([root + 12, root + 16, root + 22], 60), pcs, scale: [...new Set(local)] };
      }
    }
  }
  return own;
}

const pitches = (pcs, lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter((m) => pcs.includes(mod12(m)));
const nearest = (list, m) => list.reduce((best, x) => (Math.abs(x - m) < Math.abs(best - m) ? x : best), list[0]);

// x onset, _ hold, . rest
const RHYTHMS = [
  'x.xx.xx__x..',
  'x_xx_xx.x...',
  'x..x.xx.xx_.',
  'xxxx..x.x_..',
  'x_.x.xx_.x.x',
  'x.x.xxx__...',
  '..xx.xx.xx_.',
];

/** The tune as MIDI numbers (or '_' / '~'): motifs A A' A B, closing on the tonic. */
function tune(ctx, own) {
  const { rng, keyPc } = ctx;
  const LO = 64;
  const HI = 79;
  const makeMotif = () => {
    const rhythm = rng.pick(RHYTHMS);
    let dir = rng.pick([-1, 1]);
    const moves = [...rhythm].map(() => {
      if (rng.chance(0.3)) dir = -dir;
      return dir * rng.weighted([[1, 6], [2, 3], [0, 1], [3, 1]]);
    });
    const chromatic = [...rhythm].map(() => rng.chance(0.45));
    return { rhythm, moves, chromatic, start: rng.int(67, 74) };
  };
  const A = makeMotif();
  const B = makeMotif();
  const tail = rng.pick([-2, -1, 1, 2]);

  // draw one 8-bar period; longer sections repeat it
  return own.map((chord, i) => {
    const phrase = i % 4;
    const motif = phrase === 3 ? B : A;
    const ladder = pitches(chord.scale, LO, HI);
    const tones = pitches(chord.pcs, LO, HI);
    let at = ladder.indexOf(nearest(ladder, nearest(tones, motif.start)));
    let seen = 0;
    const out = [...motif.rhythm].map((r, s) => {
      if (r === '_') return '_';
      if (r !== 'x') return '~';
      if (seen++) at += motif.moves[s];
      if (phrase === 1 && s >= 6) at += tail;
      if (at >= ladder.length) at -= 4;
      if (at < 0) at += 4;
      const m = ladder[at];
      return s % 3 === 0 ? nearest(tones, m) : m;
    });
    // chromatic approach: a swung pickup slides up a half step into the next beat's note
    for (let s = 2; s < 11; s += 3) {
      if (typeof out[s] === 'number' && typeof out[s + 1] === 'number' && motif.chromatic[s]) out[s] = out[s + 1] - 1;
    }
    if (i % 8 === 7) {
      const home = nearest(pitches([mod12(keyPc)], LO, HI), 72);
      out.splice(6, 6, nearest(tones, home), '_', '_', '_', '~', '~');
    }
    if (out[0] === '_') out[0] = '~';
    return out;
  });
}

const toBars = (list, shift = 0) => list.map((b) => bar(b.map((x) => (typeof x === 'number' ? noteName(x + shift) : x))));

/** Tuba: root and fifth on the strong beats, with a half-step walk into the next chord. */
function tuba(own, pattern) {
  return own.map(({ root }, i) => {
    const next = own[(i + 1) % own.length].root;
    const low = root > 43 ? root - 12 : root;
    const nextLow = next > 43 ? next - 12 : next;
    const m = { r: low, f: low + 7 > 45 ? low - 5 : low + 7, o: low + 12, a: nextLow - 1 };
    return bar([...pattern].map((c) => (c in m ? noteName(m[c]) : c === '_' ? '_' : '~')));
  });
}

const comp = (own, pattern) =>
  own.map(({ notes }) => bar([...pattern].map((c) => (c === 'x' ? chordToken(notes) : c === '_' ? '_' : '~'))));

/** Rolling figure over the chord: digits index low-to-high chord tones. */
const roll = (own, figure, lo) =>
  own.map(({ pcs }) => {
    const pool = pitches(pcs, lo, lo + 19);
    return bar([...figure].map((c) => (c === '.' ? '~' : noteName(pool[+c % pool.length]))));
  });

// Lead instruments. `copy` is the same tune; only the timbre (and register) differs.
const LEADS = {
  kazoo: (t) =>
    `${voice(toBars(t, -12), 'sawtooth', {
      gain: 0.34,
      attack: 0.025,
      decay: 0.2,
      sustain: 0.8,
      release: 0.07,
      lpf: 2200,
      vib: 5.5,
      vibmod: 0.14,
      room: 0.2,
    })}.vowel("o")`,
  clarinet: (t) =>
    voice(toBars(t, -12), 'square', {
      gain: 0.14,
      attack: 0.035,
      decay: 0.2,
      sustain: 0.75,
      release: 0.08,
      lpf: 1300,
      hpf: 150,
      vib: 4.5,
      vibmod: 0.08,
      room: 0.25,
    }),
  marimba: (t) =>
    voice(toBars(t), 'sine', { gain: 0.29, fmh: 4, fmi: 0.9, fmdecay: 0.04, fmsustain: 0, decay: 0.24, sustain: 0, release: 0.12, lpf: 2600, room: 0.25 }),
  steel: (t) =>
    voice(toBars(t), 'sine', { gain: 0.21, fmh: 2, fmi: 1.6, fmdecay: 0.15, fmsustain: 0.2, attack: 0.008, decay: 0.45, sustain: 0.15, release: 0.2, lpf: 2500, room: 0.35 }),
  organ: (t) =>
    voice(toBars(t, -12), 'sine', { gain: 0.16, fmh: 2, fmi: 1.1, attack: 0.04, sustain: 1, release: 0.12, lpf: 1900, vib: 6, vibmod: 0.1, room: 0.6, roomsize: 4 }),
  glock: (t) =>
    voice(toBars(t, 12), 'sine', { gain: 0.16, fmh: 3, fmi: 0.5, fmdecay: 0.2, fmsustain: 0, attack: 0.004, decay: 0.55, sustain: 0, release: 0.4, lpf: 3500, room: 0.5 }),
  flute: (t) =>
    voice(toBars(t), 'triangle', { gain: 0.2, attack: 0.05, decay: 0.25, sustain: 0.7, release: 0.15, lpf: 2000, vib: 5, vibmod: 0.12, room: 0.4 }),
};

const WORLDS = {
  pastoral: ['kazoo', 'clarinet', 'flute', 'marimba'],
  tropical: ['steel', 'marimba', 'kazoo', 'clarinet'],
  desert: ['clarinet', 'kazoo', 'flute', 'marimba'],
  spooky: ['organ', 'clarinet', 'marimba', 'kazoo'],
  snowy: ['glock', 'clarinet', 'flute', 'kazoo'],
};

const collectathon = {
  id: 'collectathon',
  name: 'Cartoon Collectathon',
  group: 'Game',
  blurb: 'Oom-pah tuba, banjo rolls and a tune passed around a cartoon band.',
  noFill: true, // swung 12-step grid
  bars: PASS,
  bpm: [100, 116],
  modes: ['major', 'mixolydian', 'phrygianDominant', 'harmonicMinor'],
  progressions: {
    major: [[0, 3, 4, 0], [0, 5, 1, 4], [0, 0, 3, 4], [0, 3, 1, 4]],
    mixolydian: [[0, 3, 6, 0], [0, 6, 3, 0], [0, 3, 0, 6]],
    phrygianDominant: [[0, 1, 0, 6], [0, 0, 1, 0], [0, 3, 1, 0]],
    harmonicMinor: [[0, 3, 4, 0], [0, 5, 3, 4], [0, 0, 3, 4]],
  },
  trim: 1.18,
  build(ctx) {
    const { rng, energy, mode } = ctx;
    const world =
      mode === 'phrygianDominant' ? 'desert' : mode === 'harmonicMinor' ? 'spooky' : rng.pick(['pastoral', 'tropical', 'snowy']);
    const own = plan(ctx);
    const melodyTune = tune(ctx, own);

    // one instrument per pass: rotate through the world's band, starting anywhere
    const band = WORLDS[world];
    const first = rng.int(0, band.length - 1);
    const order = [0, 1, 2].map((i) => band[(first + i) % band.length]);
    // Four slots: long sections drop the melody on the third pass, so the third instrument goes last.
    const slots = [order[0], order[1], order[0], order[2]];
    const melody = stackCode(
      order.map((name) => `${LEADS[name](melodyTune)}.mask("<${slots.map((x) => +(x === name)).join(' ')}>/${PASS}")`),
    );

    const bassLine = rng.pick(['r_....f_....', 'r_....f_...a', 'r_...of_...a', 'r_.r..f_...a']);
    const pah = rng.pick(['...x.....x..', '...x.....x.x', '...x.x...x..']);
    const organPah = world === 'spooky';
    const chords = organPah
      ? voice(comp(own, pah), 'sine', { gain: 0.075, fmh: 2, fmi: 0.9, attack: 0.02, sustain: 0.8, release: 0.1, lpf: 1500, room: 0.5, pan: 0.38 })
      : voice(comp(own, pah), 'square', {
          gain: 0.05,
          attack: 0.02,
          decay: 0.14,
          sustain: 0.35,
          release: 0.07,
          lpf: 800 + Math.round(energy * 500), // clarinets and bassoon
          room: 0.2,
          pan: 0.38,
        });

    const banjo = `${voice(
      roll(own, energy > 0.55 ? rng.pick(['024135024531', '031420531420']) : rng.pick(['0.24.31.24.3', '0.31.20.31.4']), 55),
      'pulse',
      { gain: 0.07, attack: 0.002, decay: 0.11, sustain: 0, release: 0.04, lpf: 1900 + Math.round(energy * 800), hpf: 250, pan: 0.72 },
    )}.pw(0.18)`;
    const mallets = voice(roll(own, rng.pick(['0..2..1..2..', '..3..2..3.42', '0.2..3..1.2.']), 67), 'sine', {
      gain: 0.1,
      fmh: 4,
      fmi: 0.8,
      fmdecay: 0.03,
      fmsustain: 0,
      decay: 0.14,
      sustain: 0,
      release: 0.08,
      lpf: 3000,
      pan: 0.25,
      room: 0.3,
    });

    const percussion = {
      pastoral: () => drums.rim('..x.....x..x', { level: 0.08, tone: 'g5' }),
      tropical: () => stackCode([drums.rim('x..x.x..x.x.', { level: 0.1, tone: 'c5' }), drums.tom('.....x.....o', { level: 0.18, tone: 'g3' })]),
      desert: () => drums.tom(rng.pick(['x.o..ox.o.o.', 'x..o.ox..oxo']), { level: 0.3, tone: 'd3' }),
      spooky: () => drums.rim('...x.....x.x', { level: 0.09, tone: 'd5' }), // bony woodblock
      // sleigh bells: two narrow noise bands, kept well under 10 kHz
      snowy: () =>
        `s("[white ~ white white ~ white white ~ white white ~ white]").bpf("5200,6800").bpq(6).lpf(8500).decay(0.07).sustain(0).gain(0.16).velocity("[1 1 0.5 0.8 1 0.5 1 1 0.5 0.8 1 0.5]")`,
    }[world];

    return {
      drums: stackCode([
        drums.kick(rng.pick(['x.....x.....', 'x.....x....o']), { level: 0.4, punch: 12 }),
        energy > 0.2 && drums.snare(rng.pick(['...x.....x..', '...x.....x.o']), { level: 0.13, len: 0.09, color: 1500 }),
        energy > 0.45 && world !== 'snowy' && drums.hat(energy > 0.75 ? 'x.ox.ox.ox.o' : 'x..x..x..x..', { level: 0.05, color: 6000 }),
        energy > 0.1 && percussion(),
      ]),
      bass: stackCode([
        voice(tuba(own, bassLine), 'sine', { gain: 0.46, attack: 0.03, decay: 0.3, sustain: 0.6, release: 0.08, lpf: 600 }),
        voice(tuba(own, bassLine), 'triangle', { gain: 0.2, attack: 0.04, decay: 0.25, sustain: 0.5, release: 0.08, lpf: 600 }),
      ]),
      chords,
      melody,
      extra: stackCode([energy > 0.15 && banjo, (energy > 0.4 || world === 'tropical') && mallets]),
    };
  },
};

export default [collectathon];

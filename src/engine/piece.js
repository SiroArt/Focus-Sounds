// A "piece" is one section of music: genre + key + chords + layers of Strudel code.
import * as strudel from '@strudel/web';
import { makeRng } from './rng.js';
import { buildChords, NAMES } from './theory.js';
import { stackCode } from './compose.js';
import { debugSettings } from './debug-settings.js';

export const LAYERS = ['drums', 'bass', 'chords', 'melody', 'extra'];
// One orbit is one convolution reverb. Chords, melody and extra share one: same sound by ear (A/B/A test), two fewer convolvers.
const ORBITS = globalThis.__orbits ?? { drums: 1, bass: 2, chords: 3, melody: 3, extra: 3 }; // __orbits: experiments only

/**
 * Deterministic: the same (genre, seed, opts) gives the same music.
 * opts: { keyPc, mode, bpm, energy (0..1), bars }
 */
export function createPiece(genre, seed, opts = {}) {
  const rng = makeRng(seed);
  const pickedKey = rng.int(0, 11);
  const pickedMode = rng.pick(genre.modes);
  const pickedBpm = rng.int(genre.bpm[0], genre.bpm[1]);
  const keyPc = opts.keyPc ?? pickedKey;
  const mode = opts.mode && genre.modes.includes(opts.mode) ? opts.mode : pickedMode;
  const bpm = opts.bpm ?? pickedBpm;
  const energy = opts.energy ?? 0.5;
  const length = opts.bars ?? genre.bars ?? 8;
  const progression = rng.pick(genre.progressions[mode] ?? genre.progressions.any);
  const chords = buildChords({
    keyPc,
    mode,
    progression,
    bars: length,
    size: genre.chordSize ?? 3,
    center: genre.chordCenter ?? 60,
  });
  const ctx = { rng: rng.fork(), keyPc, mode, bpm, energy, bars: length, chords };
  const layers = genre.build(ctx);
  return {
    genreId: genre.id,
    genreName: genre.name,
    noFill: !!genre.noFill,
    trim: genre.trim ?? 1,
    seed,
    keyPc,
    mode,
    bpm,
    energy,
    bars: length,
    cps: bpm / 60 / (genre.beatsPerBar ?? 4),
    layers,
    label: `${genre.name} · ${NAMES[keyPc].toUpperCase()} ${mode} · ${bpm} bpm`,
  };
}

const activeLayers = (piece, muted) => LAYERS.filter((l) => piece.layers[l] && !muted?.has(l));

/** The Strudel expression for a piece (what actually gets played). */
export function pieceExpression(piece, muted) {
  const parts = activeLayers(piece, muted).map((l) => `${piece.layers[l]}.orbit(${ORBITS[l]})`);
  return parts.length ? stackCode(parts) : 'silence';
}

/** Stand-alone code the user can paste into strudel.cc. */
export function pieceSource(piece, muted, tempo = 1) {
  // keep the genre's loudness calibration, so running the code sounds like the autopilot
  const trim = piece.trim === 1 ? '' : `.postgain(${piece.trim})`;
  return `// ${piece.label} · seed ${piece.seed}\nsetcps(${+(piece.cps * tempo).toFixed(4)})\n\n${pieceExpression(piece, muted)}${trim}\n`;
}

const SCOPE = ['stack', 'note', 's', 'silence', 'n', 'sine', 'saw', 'perlin', 'rand', 'tri', 'square', 'cat', 'seq', 'sound'];
strudel.miniAllStrings(); // every plain string is mini notation

/** Evaluate a Strudel expression string with the allowed function names in scope. */
export function evaluateExpression(expression) {
  const fn = new Function(...SCOPE, `return (${expression}\n);`);
  return fn(...SCOPE.map((name) => strudel[name]));
}

const SIMPLE_SOUNDS = new Set(['sine', 'triangle', 'square', 'sawtooth', 'supersaw', 'pulse', 'white', 'pink', 'brown']);

function applyDebugVoicing(value) {
  const v = { ...value };
  if (debugSettings.reverbMode === 'off') v.room = 0;
  if (debugSettings.reverbMode === 'short' && typeof v.roomsize === 'number') v.roomsize = Math.min(v.roomsize, 2);
  // light: one saw instead of seven detuned ones (the pump pads cost most of a style's CPU)
  if (debugSettings.synthMode === 'light' && v.s === 'supersaw') v.s = 'sawtooth';
  if (debugSettings.synthMode === 'simple' && SIMPLE_SOUNDS.has(v.s) && v.s !== 'sine' && v.s !== 'white' && v.s !== 'pink' && v.s !== 'brown') v.s = 'sine';
  if (debugSettings.synthMode === 'silent') v.postgain = 0;
  return v;
}

export function compilePiece(piece, muted, tempo = 1) {
  const pattern = evaluateExpression(pieceExpression(piece, muted));
  // trim = per-genre loudness calibration; cps travels with each event so tempo changes are exact
  return pattern.withValue((value) => {
    const v = applyDebugVoicing(value);
    return {
      ...v,
      postgain: (v.postgain ?? 1) * piece.trim,
      cps: piece.cps * tempo,
      ...(v.delaytime > 1 && { delaytime: 1 }),
    };
  });
}

/** Compile code from the editor. Accepts the format of pieceSource (comments + setcps + expression). */
export function compileSource(source) {
  let cps = 0.5;
  const expression = source
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/setcps\(\s*([\d.]+)\s*\)\s*;?/, (_, v) => ((cps = Number(v)), ''))
    .trim()
    .replace(/;$/, '');
  const pattern = evaluateExpression(expression);
  if (!pattern?.queryArc) throw new Error('The code must end in a pattern, e.g. stack(...)');
  return pattern.withValue((value) => ({ ...applyDebugVoicing(value), cps }));
}

// A "piece" is one section of music: genre + key + chords + layers of Strudel code.
import * as strudel from '@strudel/web';
import { makeRng } from './rng.js';
import { buildChords, NAMES } from './theory.js';
import { stackCode } from './compose.js';

export const LAYERS = ['drums', 'bass', 'chords', 'melody', 'extra'];
const ORBITS = { drums: 1, bass: 2, chords: 3, melody: 4, extra: 5 };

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
export function pieceSource(piece, muted) {
  return `// ${piece.label} · seed ${piece.seed}\nsetcps(${+piece.cps.toFixed(4)})\n\n${pieceExpression(piece, muted)}\n`;
}

const SCOPE = ['stack', 'note', 's', 'silence', 'n', 'sine', 'saw', 'perlin', 'rand', 'tri', 'square'];
strudel.miniAllStrings(); // every plain string is mini notation

export function compilePiece(piece, muted) {
  const fn = new Function(...SCOPE, `return (${pieceExpression(piece, muted)});`);
  const pattern = fn(...SCOPE.map((name) => strudel[name]));
  // trim = per-genre loudness calibration; cps travels with each event so tempo changes are exact
  return pattern.withValue((v) => ({ ...v, postgain: (v.postgain ?? 1) * piece.trim, cps: piece.cps }));
}

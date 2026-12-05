// The conductor owns an endless timeline of sections (one cycle = one bar) and exposes it as a
// single Strudel pattern. Changes always happen on bar lines because the timeline is in cycles.
import * as strudel from '@strudel/web';
import { createPiece, compilePiece } from './piece.js';
import { relatedKeys } from './theory.js';
import { makeRng, randomSeed } from './rng.js';
import { drums } from './compose.js';

// a soft one-bar fill that grows towards the downbeat
const FILL = `stack(${[
  drums.kick('x.......x.......', { level: 0.6 }),
  drums.snare('....o...o.o.oxox', { level: 0.28 }),
  drums.tom('..........x..x..', { level: 0.3 }),
].join(', ')})`;

const GROUPS = ['Focus', 'Electronic', 'Classical', 'Retro', 'Game'];

/** A bpm inside the genre's range that is within 6% of the old tempo, its double or its half. */
export function matchTempo(bpm, genre) {
  const [lo, hi] = genre.bpm;
  for (const ratio of [1, 2, 0.5]) {
    const target = bpm * ratio;
    const x = Math.round(Math.min(hi, Math.max(lo, target)));
    if (Math.abs(x / target - 1) <= 0.06) return x;
  }
  return null;
}

export class Conductor {
  constructor(genres) {
    this.genres = genres;
    this.byId = Object.fromEntries(genres.map((g) => [g.id, g]));
    this.muted = new Set();
    this.settings = {
      genreId: genres[0].id,
      medley: false, // move to a new section/key automatically
      medleyGenres: genres.map((g) => g.id),
      repeats: 2, // how many times an 8-bar section plays before the next one
      energy: 0.5,
      tempo: 1, // multiplier on every piece's own tempo
    };
    this.drumOverride = null; // Strudel code from the beat pad, replaces the drum layer
    this.reset(randomSeed());
  }

  reset(seed) {
    this.seed = seed >>> 0;
    this.rng = makeRng(this.seed);
    this.sections = [];
    this.extend(this.seed);
  }

  /** Append the next section after the last one. */
  extend(forcedSeed, forcedGenreId) {
    let prev = this.sections[this.sections.length - 1];
    const s = this.settings;
    let bridge = false;
    let genreId = s.genreId;
    const opts = { energy: s.energy };

    if (prev) {
      const p = prev.piece;
      if (s.medley && s.medleyGenres.length) {
        // stay in a genre for two sections, then change
        const stay = s.medleyGenres.includes(p.genreId) && prev.streak < 2;
        const others = s.medleyGenres.filter((id) => id !== p.genreId);
        genreId = stay ? p.genreId : this.pickNext(p);
      }
      if (forcedGenreId) genreId = forcedGenreId;
      const sameGenre = genreId === p.genreId;
      // pivot to a related key so the join sounds intentional
      opts.keyPc = this.rng.pick(relatedKeys(p.keyPc, p.mode));
      if (sameGenre) {
        opts.mode = p.mode;
        opts.bpm = p.bpm;
      } else {
        // keep the pulse (same, double or half tempo) when the new style allows it
        const matched = matchTempo(p.bpm, this.byId[genreId]);
        if (matched) opts.bpm = matched;
        else bridge = !forcedGenreId; // a click should take effect at once
      }
      // gentle energy wave over time
      opts.energy = Math.min(1, Math.max(0, s.energy + this.rng.range(-0.15, 0.15)));
    }

    const genre = this.byId[genreId] ?? this.genres[0];
    const seed = forcedSeed ?? this.rng.int(0, 999999);
    const piece = createPiece(genre, seed, opts);
    if (bridge) {
      // two bars of the new key's chords alone, so the tempo change has no beat to clash with
      this.push({ piece, length: 2, streak: 1, bridge: true });
      prev = this.sections[this.sections.length - 1];
    }
    const start = prev ? prev.start + prev.length : 0;
    // without medley a section loops longer before it develops
    const length = piece.bars * (s.medley ? s.repeats : s.repeats * 2);
    const streak = prev && prev.piece.genreId === genre.id ? prev.streak + 1 : 1;
    this.push({ piece, length, streak });
  }

  /** Next medley style: prefer one that can keep the tempo and is a close neighbour. */
  pickNext(piece) {
    const ids = this.settings.medleyGenres.filter((id) => id !== piece.genreId);
    if (!ids.length) return this.settings.medleyGenres[0];
    const here = GROUPS.indexOf(this.byId[piece.genreId].group);
    return this.rng.weighted(
      ids.map((id) => {
        const g = this.byId[id];
        const distance = Math.abs(GROUPS.indexOf(g.group) - here);
        return [id, (matchTempo(piece.bpm, g) ? 8 : 1) / (1 + distance)];
      }),
    );
  }

  push({ piece, length, streak, bridge = false }) {
    const prev = this.sections[this.sections.length - 1];
    const start = prev ? prev.start + prev.length : 0;
    this.sections.push({ start, length, piece, streak, bridge, first: !prev, patterns: new Map() });
    // hours of listening must not pile up memory
    if (this.sections.length > 24) this.sections.shift();
    if (this.sections.length > 4) this.sections[this.sections.length - 5].patterns.clear();
  }

  sectionAt(cycle) {
    while (true) {
      const last = this.sections[this.sections.length - 1];
      if (cycle < last.start + last.length) break;
      this.extend();
    }
    for (let i = this.sections.length - 1; i >= 0; i--) {
      if (cycle >= this.sections[i].start) return this.sections[i];
    }
    return this.sections[0];
  }

  /**
   * Arrangement inside a section, so repeats develop instead of looping identically:
   * new sections enter without melody, long sections "breathe" for one pass,
   * and the last bar has a drum fill leading into what comes next.
   */
  arrangement(section, barInSection) {
    const muted = new Set(this.muted);
    const { bars, layers } = section.piece;
    const pass = Math.floor(barInSection / bars);
    const passes = Math.round(section.length / bars);
    if (!section.first && barInSection < 2) muted.add('melody');
    if (passes >= 4 && pass === 2) muted.add('melody');
    let fill = barInSection === section.length - 1 && !!layers.drums && !this.drumOverride && !section.piece.noFill;
    if (section.bridge) {
      for (const l of ['drums', 'bass', 'melody', 'extra']) muted.add(l);
      if (this.muted.has('chords') || !layers.chords) muted.delete('bass');
      fill = false;
    }
    return { muted, fill };
  }

  patternFor(section, barInSection) {
    const { muted, fill } = this.arrangement(section, barInSection);
    const key = `${[...muted].sort().join()}|${fill}`;
    if (!section.patterns.has(key)) {
      const override = this.drumOverride ?? (fill ? FILL : null);
      const piece = override ? { ...section.piece, layers: { ...section.piece.layers, drums: override } } : section.piece;
      let pattern = compilePiece(piece, muted, this.settings.tempo);
      // chords alone are much quieter than a full arrangement: lift them so the bridge isn't a hole
      if (section.bridge) pattern = pattern.withValue((v) => ({ ...v, postgain: v.postgain * 2.5 }));
      section.patterns.set(key, pattern);
    }
    return section.patterns.get(key);
  }

  /** The endless Strudel pattern. */
  pattern() {
    return new strudel.Pattern((state) => {
      const haps = [];
      for (const span of state.span.spanCycles) {
        const cycle = Math.floor(Number(span.begin.valueOf()));
        const section = this.sectionAt(cycle);
        const local = cycle - section.start;
        const pat = this.patternFor(section, local).late(section.start);
        haps.push(...pat.query(state.setSpan(span)));
      }
      return haps;
    });
  }

  /** Apply new settings: keep what already played, rebuild from the next bar. */
  replaceFrom(cycle, { seed, genreId } = {}) {
    const at = Math.max(0, Math.ceil(cycle));
    const current = this.sectionAt(Math.max(0, at - 1));
    this.sections = this.sections.filter((x) => x.start <= current.start);
    if (at <= current.start) this.sections.pop();
    else current.length = at - current.start;
    this.extend(seed ?? randomSeed(), genreId);
  }

  /** New energy: rebuild the current and later sections with the same seed and key. */
  retune() {
    for (const s of this.sections) {
      const p = s.piece;
      s.piece = createPiece(this.byId[p.genreId], p.seed, { keyPc: p.keyPc, mode: p.mode, bpm: p.bpm, energy: this.settings.energy });
    }
    this.invalidate();
  }

  /** The scheduler starts again at cycle 0: carry the section that was playing to the start. */
  restart(section = this.sections[this.sections.length - 1]) {
    this.sections = [{ ...section, start: 0, first: true, patterns: new Map() }];
  }

  invalidate() {
    for (const s of this.sections) s.patterns.clear();
  }
}

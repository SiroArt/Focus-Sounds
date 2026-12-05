// The conductor owns an endless timeline of sections (one cycle = one bar) and exposes it as a
// single Strudel pattern. Changes always happen on bar lines because the timeline is in cycles.
import * as strudel from '@strudel/web';
import { createPiece, compilePiece } from './piece.js';
import { relatedKeys } from './theory.js';
import { makeRng, randomSeed } from './rng.js';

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
      bpm: null, // null = genre decides
    };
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
    const prev = this.sections[this.sections.length - 1];
    const s = this.settings;
    let genreId = s.genreId;
    const opts = { energy: s.energy, bpm: s.bpm ?? undefined };

    if (prev) {
      const p = prev.piece;
      if (s.medley && s.medleyGenres.length) {
        // stay in a genre for two sections, then change
        const stay = s.medleyGenres.includes(p.genreId) && prev.streak < 2;
        const others = s.medleyGenres.filter((id) => id !== p.genreId);
        genreId = stay ? p.genreId : this.rng.pick(others.length ? others : s.medleyGenres);
      }
      if (forcedGenreId) genreId = forcedGenreId;
      const sameGenre = genreId === p.genreId;
      // pivot to a related key so the join sounds intentional
      opts.keyPc = this.rng.pick(relatedKeys(p.keyPc, p.mode));
      if (sameGenre) {
        opts.mode = p.mode;
        opts.bpm = s.bpm ?? p.bpm;
      }
      // gentle energy wave over time
      opts.energy = Math.min(1, Math.max(0, s.energy + this.rng.range(-0.15, 0.15)));
    }

    const genre = this.byId[genreId] ?? this.genres[0];
    const seed = forcedSeed ?? this.rng.int(0, 999999);
    const piece = createPiece(genre, seed, opts);
    const start = prev ? prev.start + prev.length : 0;
    // without medley a section loops longer before it develops
    const length = piece.bars * (s.medley ? s.repeats : s.repeats * 2);
    const streak = prev && prev.piece.genreId === genre.id ? prev.streak + 1 : 1;
    this.sections.push({ start, length, piece, streak, patterns: new Map() });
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
   * Arrangement inside a section: soft intro on entry, drum drop-out on the very last bar,
   * so a transition is audible but never abrupt.
   */
  mutesFor(section, barInSection) {
    const muted = new Set(this.muted);
    const index = this.sections.indexOf(section);
    if (this.settings.medley) {
      if (index > 0 && barInSection < 2) muted.add('melody');
      if (barInSection === section.length - 1) muted.add('drums');
    }
    return muted;
  }

  patternFor(section, barInSection) {
    const muted = this.mutesFor(section, barInSection);
    const key = [...muted].sort().join();
    if (!section.patterns.has(key)) section.patterns.set(key, compilePiece(section.piece, muted));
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
    const prev = this.sections[this.sections.length - 1];
    this.extend(seed ?? randomSeed(), genreId);
    if (prev) this.sections[this.sections.length - 1].start = at;
  }

  invalidate() {
    for (const s of this.sections) s.patterns.clear();
  }
}

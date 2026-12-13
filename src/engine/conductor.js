// The conductor owns an endless timeline of sections (one cycle = one bar) and exposes it as a
// single Strudel pattern. Changes always happen on bar lines because the timeline is in cycles.
import * as strudel from '@strudel/web';
import { createPiece, compilePiece } from './piece.js';
import { relatedKeys } from './theory.js';
import { makeRng, randomSeed } from './rng.js';
import { drums } from './compose.js';
import { GROUPS } from '../genres/groups.js';

// a soft one-bar fill that grows towards the downbeat
const FILL = `stack(${[
  drums.kick('x.......x.......', { level: 0.6 }),
  drums.snare('....o...o.o.oxox', { level: 0.28 }),
  drums.tom('..........x..x..', { level: 0.3 }),
].join(', ')})`;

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

const BLEND_BARS = 2;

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
      softness: 0.3,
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
  extend(forcedSeed, forcedGenreId, forcedPiece) {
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
        else bridge = true;
      }
      // gentle energy wave over time
      opts.energy = Math.min(1, Math.max(0, s.energy + this.rng.range(-0.15, 0.15)));
    }

    const genre = this.byId[genreId] ?? this.genres[0];
    const seed = forcedSeed ?? this.rng.int(0, 999999);
    const piece = forcedPiece ?? createPiece(genre, seed, opts);
    if (forcedPiece && prev) {
      const ratio = piece.bpm / prev.piece.bpm;
      bridge = ![1, 2, 0.5].some((r) => Math.abs(ratio / r - 1) <= 0.07);
    }
    if (bridge) {
      // two bars of the new key's chords alone, so the tempo change has no beat to clash with
      this.push({ piece, length: 2, streak: 1, bridge: true, fromCps: prev.piece.cps });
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
        // styles heard recently wait their turn, so the whole selection gets played
        const recent = this.sections.slice(-8).filter((x) => !x.bridge && x.piece.genreId === id).length;
        return [id, (matchTempo(piece.bpm, g) ? 8 : 1) / (1 + distance) / (1 + 6 * recent)];
      }),
    );
  }

  push({ piece, length, streak, bridge = false, fromCps }) {
    const prev = this.sections[this.sections.length - 1];
    const start = prev ? prev.start + prev.length : 0;
    this.sections.push({ start, length, piece, streak, bridge, fromCps, first: !prev, patterns: new Map() });
    // hours of listening must not pile up memory
    if (this.sections.length > 24) this.sections.shift();
    if (this.sections.length > 4) {
      const old = this.sections[this.sections.length - 5];
      old.patterns.clear();
      old.prewarmed = false;
      old.prewarmToken = (old.prewarmToken ?? 0) + 1;
    }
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
    // the beat pad takes over from the style's drums, whatever the Drums button says
    if (this.drumOverride) muted.delete('drums');
    if (section.bridge) {
      for (const l of ['drums', 'melody', 'extra']) muted.add(l);
      // chord stabs alone can leave holes of a second: the bass keeps the bridge continuous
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
      // chords plus bass sit a little below a full arrangement: a small lift (2.5 was sized for chords alone and made the bridge twice as loud)
      if (section.bridge) pattern = pattern.withValue((v) => ({ ...v, postgain: v.postgain * 1.1 }));
      section.patterns.set(key, pattern);
      this.onPattern?.(pattern, section.piece);
    }
    return section.patterns.get(key);
  }

  /**
   * Smooth joins, like a DJ mix: a section gets softer and darker over its last two bars, and the
   * next one opens up over its first two. A bridge also glides from the old tempo to the new one.
   */
  blend(section, hap) {
    const at = Number((hap.whole ?? hap.part).begin.valueOf()) - section.start;
    if (section.bridge) {
      if (!section.fromCps) return hap;
      const x = (Math.floor(at) + 1) / (section.length + 1);
      const cps = section.fromCps * (section.piece.cps / section.fromCps) ** x;
      return hap.withValue((v) => ({ ...v, cps: cps * this.settings.tempo }));
    }
    // 0 = right at the join, 1 = fully inside the section
    const x = Math.max(0, Math.min(1, section.first ? 1 : at / BLEND_BARS, (section.length - at) / BLEND_BARS));
    if (x >= 1) return hap;
    const cutoff = 700 * 16 ** x; // 700 Hz at the join, opening to about 11 kHz
    return hap.withValue((v) => ({
      ...v,
      postgain: (v.postgain ?? 1) * (0.7 + 0.3 * x),
      cutoff: Math.min(v.cutoff ?? cutoff, cutoff),
    }));
  }

  /** A filter leaves high fundamentals alone, so notes above A5 are also turned down (up to 8 dB). */
  soften(hap) {
    const amount = this.settings.softness;
    const note = hap.value.note;
    if (!amount || note === undefined) return hap;
    const midi = typeof note === 'number' ? note : strudel.noteToMidi(note);
    if (midi <= 81) return hap;
    const db = 8 * amount * Math.min(1, (midi - 81) / 7);
    return hap.withValue((v) => ({ ...v, postgain: (v.postgain ?? 1) * 10 ** (-db / 20) }));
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
        haps.push(...pat.query(state.setSpan(span)).map((hap) => this.soften(this.blend(section, hap))));
      }
      return haps;
    });
  }

  /** Compile arrangement variants a few at a time, before the scheduler needs them. */
  prewarm(section) {
    if (!section || section.prewarmed || section.prewarmScheduled) return;
    section.prewarmScheduled = true;
    let bar = 0;
    const token = (section.prewarmToken ??= 0);
    const step = () => {
      if (!this.sections.includes(section) || section.prewarmToken !== token) {
        section.prewarmScheduled = false;
        return;
      }
      const started = performance.now();
      do {
        this.patternFor(section, bar++);
      } while (bar < section.length && performance.now() - started < 4);
      if (bar < section.length) {
        if (globalThis.requestIdleCallback) requestIdleCallback(step, { timeout: 250 });
        else setTimeout(step, 20);
      } else {
        section.prewarmScheduled = false;
        section.prewarmed = true;
      }
    };
    if (globalThis.requestIdleCallback) requestIdleCallback(step, { timeout: 250 });
    else setTimeout(step, 20);
  }

  /** Keep the current section ready and create the next one before its boundary. */
  prepare(cycle) {
    const current = this.sectionAt(cycle);
    this.prewarm(current);
    if (cycle + 2 >= current.start + current.length) this.prewarm(this.sectionAt(current.start + current.length));
  }

  /** Re-run preparation for patterns compiled before the audio context existed. */
  preparePatterns() {
    for (const section of this.sections) for (const pattern of section.patterns.values()) this.onPattern?.(pattern, section.piece);
  }

  /** Apply new settings: keep what already played, rebuild from the next bar. */
  replaceFrom(cycle, { seed, genreId, piece } = {}) {
    const at = Math.max(0, Math.ceil(cycle));
    const current = this.sectionAt(Math.max(0, at - 1));
    this.sections = this.sections.filter((x) => x.start <= current.start);
    if (at <= current.start) this.sections.pop();
    else current.length = at - current.start;
    this.extend(seed ?? randomSeed(), genreId, piece);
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
    this.sections = [
      {
        ...section,
        start: 0,
        first: true,
        patterns: new Map(),
        prewarmed: false,
        prewarmScheduled: false,
        prewarmToken: (section.prewarmToken ?? 0) + 1,
      },
    ];
  }

  invalidate() {
    for (const s of this.sections) {
      s.patterns.clear();
      s.prewarmed = false;
      s.prewarmToken = (s.prewarmToken ?? 0) + 1;
    }
  }
}

// Exposed for the headless test harness only (and handy in devtools).
import { GENRES } from './genres/index.js';
import { createPiece, compilePiece, compileSource, pieceSource, LAYERS } from './engine/piece.js';
import { Conductor } from './engine/conductor.js';
import { renderOffline } from './engine/player.js';
import { SOUNDS, makeChannels } from './engine/noise.js';

function stats(buffer, seconds) {
  const n = Math.min(buffer.length, Math.ceil(seconds * buffer.sampleRate));
  let peak = 0;
  let sum = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const d = buffer.getChannelData(ch);
    for (let i = 0; i < n; i++) {
      const a = Math.abs(d[i]);
      if (a > peak) peak = a;
      sum += d[i] * d[i];
    }
  }
  return { peak, rms: Math.sqrt(sum / (n * buffer.numberOfChannels)) };
}

function toWavBase64(buffer) {
  const { numberOfChannels: ch, length, sampleRate } = buffer;
  const out = new DataView(new ArrayBuffer(44 + length * ch * 2));
  const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + length * ch * 2, true); str(8, 'WAVEfmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, sampleRate, true); out.setUint32(28, sampleRate * ch * 2, true);
  out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, length * ch * 2, true);
  const data = Array.from({ length: ch }, (_, c) => buffer.getChannelData(c));
  let o = 44;
  for (let i = 0; i < length; i++)
    for (let c = 0; c < ch; c++, o += 2) out.setInt16(o, Math.max(-1, Math.min(1, data[c][i])) * 32767, true);
  const bytes = new Uint8Array(out.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Float32 samples (all channels, planar) as base64 in pieces, so a long render doesn't need one huge string. */
function floatChunks(buffer, seconds = 5) {
  const per = Math.round(buffer.sampleRate * seconds);
  const chunks = [];
  for (let at = 0; at < buffer.length; at += per) {
    const n = Math.min(per, buffer.length - at);
    const interleaved = new Float32Array(n * buffer.numberOfChannels);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const d = buffer.getChannelData(c);
      for (let i = 0; i < n; i++) interleaved[i * buffer.numberOfChannels + c] = d[at + i];
    }
    const bytes = new Uint8Array(interleaved.buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    chunks.push(btoa(bin));
  }
  return { chunks, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels, length: buffer.length };
}

window.__test = {
  /** Any Strudel code through the speakers' output chain (4 channels, pre/post limiter): for negative controls. */
  async renderCode(source, cycles = 8, sampleRate = 48000) {
    const { buffer, errors } = await renderOffline(compileSource(source), 0.5, cycles, sampleRate, { chain: true });
    return { ...floatChunks(buffer), errors: errors.slice(0, 5) };
  },
  /** Every ambience loop played twice in a row, so the loop point is in the middle. Stereo, float32 base64. */
  loops(sampleRate = 48000) {
    return SOUNDS.map((sound) => {
      const [l, r] = makeChannels(sound, sampleRate);
      const bytes = (d) => {
        const twice = new Float32Array(d.length * 2);
        twice.set(d);
        twice.set(d, d.length);
        const u = new Uint8Array(twice.buffer);
        let bin = '';
        for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000));
        return btoa(bin);
      };
      return { id: sound.id, seconds: l.length / sampleRate, left: bytes(l), right: bytes(r) };
    });
  },
  /** One generated piece through the speakers' output chain (4 channels: pre L/R, post L/R). */
  async renderPiece(genreId, seed, bars = 16, sampleRate = 48000, solo = null, suffix = '') {
    const piece = createPiece(GENRES.find((x) => x.id === genreId), seed);
    if (suffix) for (const l of solo ? [solo] : LAYERS) if (piece.layers[l]) piece.layers[l] += suffix; // experiments: add effects
    const n = Math.min(bars, piece.bars * 2);
    const muted = solo ? new Set(LAYERS.filter((l) => l !== solo)) : undefined;
    const { buffer, errors } = await renderOffline(compilePiece(piece, muted), piece.cps, n, sampleRate, { chain: true });
    return { ...floatChunks(buffer), errors: errors.slice(0, 5), label: piece.label };
  },
  /** How much of real time a style's graph needs to render (1 = exactly real time; the audio thread has a few ms per 128-sample block). */
  async cost(genreId, seed, bars = 8, sampleRate = 48000, solo = null, strip = '') {
    const piece = createPiece(GENRES.find((x) => x.id === genreId), seed);
    const n = Math.min(bars, piece.bars * 2);
    if (strip) for (const l of Object.keys(piece.layers)) if (piece.layers[l]) piece.layers[l] = strip.startsWith('+') ? piece.layers[l] + strip.slice(1) : piece.layers[l].replace(new RegExp(strip, 'g'), '');
    const pat = compilePiece(piece, solo ? new Set(Object.keys(piece.layers).filter((l) => l !== solo)) : undefined);
    const run = async () => {
      const t0 = performance.now();
      const { buffer } = await renderOffline(pat, piece.cps, n, sampleRate, { chain: true });
      return (performance.now() - t0) / 1000 / buffer.duration;
    };
    await run(); // warm-up: JIT, sample and impulse-response caches
    return { label: piece.label, cost: Math.min(await run(), await run()) };
  },
  /** The app's own conductor pattern, rendered offline through the same output chain (4 channels: pre L/R, post L/R). */
  async renderLive(cycles, sampleRate = 48000) {
    const c = window.__app.conductor;
    const { buffer, errors } = await renderOffline(c.pattern(), c.sections[0].piece.cps * c.settings.tempo, cycles, sampleRate, { chain: true });
    return { ...floatChunks(buffer), errors: errors.slice(0, 5) };
  },
  genres: () => GENRES.map((g) => ({ id: g.id, name: g.name, modes: g.modes })),
  /** compile + query only: catches syntax errors and bad values for many seeds cheaply */
  check(genreId, seed, opts) {
    const g = GENRES.find((x) => x.id === genreId);
    const piece = createPiece(g, seed, opts);
    const problems = [];
    for (const layer of LAYERS) {
      if (!piece.layers[layer]) continue;
      const only = new Set(LAYERS.filter((l) => l !== layer));
      try {
        const haps = compilePiece(piece, only).queryArc(0, piece.bars, { _cps: piece.cps }).filter((h) => h.hasOnset());
        if (!haps.length) problems.push(`${layer}: no events`);
        for (const h of haps) {
          const v = h.value;
          if (typeof v !== 'object' || (v.note === undefined && v.s === undefined)) problems.push(`${layer}: bad value ${JSON.stringify(v)}`);
          if (Object.values(v).some((x) => x === undefined || Number.isNaN(x) || /NaN|undefined/.test(String(x))))
            problems.push(`${layer}: NaN/undefined ${JSON.stringify(v)}`);
          if (v.note !== undefined && typeof v.note !== 'number' && !/^[a-g][b#]?-?\d$/.test(v.note)) problems.push(`${layer}: bad note ${v.note}`);
          if (v.s !== undefined && !/^(sine|triangle|square|sawtooth|supersaw|pulse|sbd|white|pink|brown)$/.test(v.s)) problems.push(`${layer}: bad sound ${v.s}`);
        }
      } catch (e) {
        problems.push(`${layer}: ${e.message}`);
      }
    }
    return { problems: [...new Set(problems)].slice(0, 5), source: pieceSource(piece), label: piece.label };
  },
  async render(genreId, seed, { bars = 8, wav = false, opts } = {}) {
    const piece = createPiece(GENRES.find((x) => x.id === genreId), seed, opts);
    const n = Math.min(bars, piece.bars);
    const { buffer, events, errors } = await renderOffline(compilePiece(piece), piece.cps, n);
    return { ...stats(buffer, n / piece.cps), events, errors: errors.slice(0, 3), label: piece.label, wav: wav ? toWavBase64(buffer) : null };
  },
  /** Every genre change over many medleys: tempo must be matched or bridged. */
  transitions(seeds = 50) {
    let changes = 0;
    let bridged = 0;
    const bad = [];
    for (let seed = 1; seed <= seeds; seed++) {
      const c = new Conductor(GENRES);
      c.settings.medley = true;
      c.reset(seed);
      while (c.sections.length < 20) c.extend();
      c.sections.slice(1).forEach((now, i) => {
        const before = c.sections[i];
        if (before.piece.genreId === now.piece.genreId) return;
        changes++;
        const r = now.piece.bpm / before.piece.bpm;
        if (now.bridge) bridged++;
        else if (![1, 2, 0.5].some((t) => Math.abs(r / t - 1) <= 0.07)) bad.push(`${before.piece.label} -> ${now.piece.label}`);
      });
    }
    return { changes, bridged, bad: bad.slice(0, 5) };
  },
  /** Render the join between two medley sections: 4 bars before, 4 (plus bridge) after. */
  async transition(seed) {
    const c = new Conductor(GENRES);
    c.settings.medley = true;
    c.reset(seed);
    while (c.sections.length < 8) c.extend();
    const next = c.sections.findIndex((s, i) => i > 0 && s.piece.genreId !== c.sections[i - 1].piece.genreId);
    const at = c.sections[next].start;
    const bars = c.sections[next].bridge ? 8 : 6;
    const pat = c.pattern().early(at - 4);
    const { buffer, barStart, errors } = await renderOffline(pat, c.sections[next - 1].piece.cps, 4 + bars);
    const rms = (from, to) => {
      const a = Math.floor(barStart[from] * buffer.sampleRate);
      const b = Math.floor(barStart[to] * buffer.sampleRate);
      let sum = 0;
      for (const v of buffer.getChannelData(0).subarray(a, b)) sum += v * v;
      return Math.sqrt(sum / (b - a));
    };
    const afterBridge = c.sections[next].bridge ? 6 : 4;
    // longest stretch of near-silence around the join (3 bars before to 1 bar after the bridge)
    const data = buffer.getChannelData(0);
    const block = Math.round(buffer.sampleRate * 0.02);
    const from = Math.floor(barStart[3] * buffer.sampleRate);
    const to = Math.floor(barStart[Math.min(afterBridge + 1, barStart.length - 1)] * buffer.sampleRate);
    let run = 0;
    let quiet = 0;
    for (let i = from; i + block <= to; i += block) {
      let sum = 0;
      for (let j = i; j < i + block; j++) sum += data[j] * data[j];
      run = Math.sqrt(sum / block) < 0.001 ? run + 0.02 : 0;
      quiet = Math.max(quiet, run);
    }
    return {
      quiet,
      label: `${c.sections[next - 1].piece.label} -> ${c.sections[next].piece.label}${c.sections[next].bridge ? ' (bridged)' : ''}`,
      before: rms(2, 4),
      join: rms(4, 6),
      after: rms(afterBridge, 4 + bars),
      errors: errors.slice(0, 3),
      wav: toWavBase64(buffer),
    };
  },
  conductor(seed, cycles, medley = true) {
    const c = new Conductor(GENRES);
    c.settings.medley = medley;
    c.reset(seed);
    const pat = c.pattern();
    let empty = 0;
    for (let i = 0; i < cycles; i++) if (!pat.queryArc(i, i + 1).some((h) => h.hasOnset())) empty++;
    c.replaceFrom(cycles / 2 + 0.3, { genreId: GENRES[GENRES.length - 1].id });
    for (let i = cycles / 2; i < cycles; i++) if (!pat.queryArc(i, i + 1).some((h) => h.hasOnset())) empty++;
    const gaps = c.sections.slice(1).filter((s, i) => s.start !== c.sections[i].start + c.sections[i].length).length;
    return { empty, gaps, sections: c.sections.map((s) => `${s.start}+${s.length} ${s.piece.label}`) };
  },
};

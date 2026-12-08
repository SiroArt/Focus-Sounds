// Glue between Strudel's scheduler, the master volume and offline rendering.
import * as strudel from '@strudel/web';
import { installReverbCache } from './reverb-cache.js';

let repl = null;
let master = null; // music volume (noise has its own path)
let analyser = null;
let reverbCache = null;
let playGeneration = 0;
const preparedPatterns = new WeakMap();

// Timer that lives in a worker, so a hidden tab does not get its scheduler throttled.
export function workerTimers() {
  const src = `const t={};onmessage=({data:[op,id,ms]})=>{if(op==='set')t[id]=setInterval(()=>postMessage(id),ms);else{clearInterval(t[id]);delete t[id]}}`;
  const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  const cbs = new Map();
  let n = 0;
  w.onmessage = ({ data }) => cbs.get(data)?.();
  return {
    setInterval: (fn, ms) => (cbs.set(++n, fn), w.postMessage(['set', n, ms]), n),
    clearInterval: (id) => (cbs.delete(id), w.postMessage(['clear', id])),
  };
}

/** Must be called from a click/keypress (browser autoplay rule). */
export async function initPlayer() {
  if (repl) {
    await strudel.getAudioContext().resume();
    return;
  }
  const timers = workerTimers();
  // This is a listening app, not an instrument: favor stable playback over low latency.
  const context = new AudioContext({ latencyHint: 'playback' });
  reverbCache = installReverbCache(context);
  // Hand Strudel a fresh context: left to itself, webaudioRepl() re-sets the context it just
  // created, and setAudioContext() closes the "previous" one, which is the same object.
  repl = await strudel.initStrudel({ audioContext: context, setInterval: timers.setInterval, clearInterval: timers.clearInterval });
  await strudel.getAudioContext().resume();
  await strudel.initAudio();
  const ctx = strudel.getAudioContext();
  // reroute Strudel's output: destinationGain -> our volume -> limiter -> speakers
  const out = strudel.getSuperdoughAudioController().output.destinationGain;
  out.disconnect();
  master = new GainNode(ctx, { gain: 0 }); // fade up from silence, never down from full
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -8, knee: 6, ratio: 12, attack: 0.003, release: 0.2 });
  shelf = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 2500, gain: 0 });
  lowpass = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: -3 }); // Q is in dB: no peak
  applySoftness();
  out.connect(shelf).connect(lowpass).connect(master).connect(limiter).connect(ctx.destination);
  bus = limiter;
}

export const audioContext = () => strudel.getAudioContext();
export const getAnalyser = () => {
  if (!analyser && repl) {
    analyser = new AnalyserNode(audioContext(), { fftSize: 2048, smoothingTimeConstant: 0.85 });
    master.connect(analyser); // only tests/devtools need this ongoing FFT work
  }
  return analyser;
};
export const reverbCacheStats = () => reverbCache?.stats() ?? { entries: 0, bytes: 0 };
let bus = null;
/** Where everything audible should go: a limiter shared by music and ambience. */
export const outputBus = () => bus ?? audioContext().destination;
let shelf = null;
let lowpass = null;
let softness = 0.3;
const applySoftness = () => {
  if (!shelf) return;
  const now = audioContext().currentTime;
  shelf.gain.setTargetAtTime(-12 * softness, now, 0.05);
  lowpass.frequency.setTargetAtTime(20000 * (4500 / 20000) ** softness, now, 0.05);
};
/** 0 = as composed, 1 = very mellow. Music only; ambience is not filtered. */
export const setSoftness = (v) => {
  softness = v;
  applySoftness();
};
let volume = 0.65;
let muted = false;
const applyVolume = () => master?.gain.setTargetAtTime(muted ? 0 : volume * volume * 1.6, audioContext().currentTime, 0.05);
export const setMusicVolume = (v) => {
  volume = v;
  applyVolume();
};

const optionalNumber = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
const preparingPatterns = new WeakMap();

/** Generate the rooms used by a pattern before its notes reach the live scheduler. */
export async function preparePattern(pattern, cycles = 1) {
  if (!reverbCache || preparedPatterns.get(pattern) === reverbCache) return;
  if (preparingPatterns.has(pattern)) return preparingPatterns.get(pattern);
  const preparation = (async () => {
    const rooms = new Map();
    for (const hap of pattern.queryArc(0, cycles).filter((h) => h.hasOnset())) {
      hap.ensureObjectValue();
      const v = hap.value;
      if (typeof v !== 'object' || !v.room || v.ir) continue;
      const room = [optionalNumber(v.roomsize), optionalNumber(v.roomfade), optionalNumber(v.roomlp), optionalNumber(v.roomdim)];
      rooms.set(JSON.stringify(room), room);
    }
    await Promise.all([...rooms.values()].map((room) => reverbCache.prepare(...room)));
    preparedPatterns.set(pattern, reverbCache);
  })();
  preparingPatterns.set(pattern, preparation);
  try {
    await preparation;
  } finally {
    preparingPatterns.delete(pattern);
  }
}

export const play = async (pattern) => {
  const generation = ++playGeneration;
  muted = false;
  applyVolume();
  await preparePattern(pattern);
  // stop() or a newer play() may have happened while the rooms were prepared
  if (generation !== playGeneration) return;
  await repl.scheduler.setPattern(pattern, true);
};
// muting too, so reverb and delay tails don't ring on after pause
export const stop = () => {
  playGeneration++;
  if (!repl) return;
  muted = true;
  applyVolume();
  repl.scheduler.stop();
};
export const isPlaying = () => !!repl?.scheduler.started;
export const currentCycle = () => (isPlaying() ? Math.max(0, repl.scheduler.now()) : 0);

/** The scheduler has already sent events up to this cycle (it looks ahead of currentCycle). */
export const scheduledUntil = () => (isPlaying() ? repl.scheduler.lastEnd : 0);

/** Render `cycles` bars of a pattern to an AudioBuffer without the speakers (used by tests/export). */
export async function renderOffline(pattern, cps, cycles, sampleRate = 44100) {
  const previous = strudel.getAudioContext();
  if (previous.state !== 'closed') await previous.close();
  const slowest = Math.min(cps, ...pattern.queryArc(0, cycles).map((h) => h.value.cps ?? cps));
  const seconds = cycles / slowest + 2; // room for tails
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  strudel.setAudioContext(ctx);
  strudel.setSuperdoughAudioController(null); // rebuilt lazily on the new context
  await strudel.registerSynthSounds();
  await strudel.initAudio();
  const haps = pattern
    .queryArc(0, cycles, { _cps: cps })
    .filter((h) => h.hasOnset())
    .sort((a, b) => a.whole.begin.valueOf() - b.whole.begin.valueOf());
  const errors = [];
  // each bar may carry its own tempo (medley), so work out when every bar starts
  const barCps = Array.from({ length: cycles }, (_, i) => haps.find((h) => Math.floor(h.whole.begin.valueOf()) === i)?.value.cps ?? cps);
  const barStart = barCps.reduce((acc, c) => [...acc, acc[acc.length - 1] + 1 / c], [0]);
  for (const hap of haps) {
    try {
      hap.ensureObjectValue();
      const begin = hap.whole.begin.valueOf();
      const i = Math.floor(begin);
      const t = barStart[i] + (begin - i) / barCps[i];
      await strudel.superdough(hap.value, t, hap.duration.valueOf() / barCps[i], barCps[i], begin);
    } catch (err) {
      errors.push(String(err?.message ?? err));
    }
  }
  const buffer = await ctx.startRendering();
  strudel.setAudioContext(null);
  strudel.setSuperdoughAudioController(null);
  strudel.resetGlobalEffects();
  return { buffer, events: haps.length, errors, barStart };
}

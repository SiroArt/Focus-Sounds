// Glue between Strudel's scheduler, the master volume and offline rendering.
import * as strudel from '@strudel/web';
import { installReverbCache } from './reverb-cache.js';
import { debugSettings, saveDebugSettings } from './debug-settings.js';
import { installProbe, patchScheduledStarts, removeProbe } from './audio-probe.js';

let repl = null;
let master = null; // music volume (noise has its own path)
let analyser = null;
// Only catches the rare peak. At -8 dB it worked on every loud passage once the music volume was past ~0.8: the compressor
// followed the kick and bass within a few milliseconds and bent the waveform (3-8 % distortion in every style tried, a
// rough "crackle" on small speakers); at -4 dB the same music passes through unchanged and the peaks stay below 0.9.
const LIMITER = { threshold: -4, knee: 6, ratio: 12, attack: 0.003, release: 0.2 };
let reverbCache = null;
let outputTap = null;
let limiterNode = null;
let probeNode = null;
let mediaSink = null;
let audioRoute = 'destination';
let playGeneration = 0;
const preparedPatterns = new WeakMap();

const search = typeof location === 'object' ? new URLSearchParams(location.search) : new URLSearchParams();
const audioFlags = (search.get('audio') ?? '').toLowerCase();
const isGeckoAndroid = typeof navigator === 'object' && /Android/i.test(navigator.userAgent) && /Firefox/i.test(navigator.userAgent);
const legacyAudioMode = audioFlags.includes('msad')
  ? 'msad'
  : audioFlags.includes('rate44100')
    ? 'rate44100'
    : audioFlags.includes('default')
      ? 'default'
      : isGeckoAndroid || audioFlags.includes('hint250')
        ? 'hint250'
        : 'playback';

export function currentAudioMode() {
  return debugSettings.audioMode === 'auto' ? legacyAudioMode : debugSettings.audioMode;
}

function makeContext() {
  const mode = currentAudioMode();
  if (mode === 'rate44100') return new AudioContext({ sampleRate: 44100, latencyHint: 0.25 });
  if (mode === 'hint250') return new AudioContext({ latencyHint: 0.25 });
  if (mode === 'msad') return new AudioContext({ latencyHint: isGeckoAndroid ? 0.25 : 'playback' });
  return new AudioContext({ latencyHint: 'playback' });
}

// Timer that lives in a worker, so a hidden tab does not get its scheduler throttled.
let sharedTimers;
export function workerTimers() {
  sharedTimers ??= createWorkerTimers();
  return sharedTimers;
}

function createWorkerTimers() {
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

/** The music's output chain. Live and offline renders share it, so a comparison between them is fair. */
function makeChain(ctx, masterGain = 0) {
  return {
    master: new GainNode(ctx, { gain: masterGain }), // live: fade up from silence, never down from full
    limiterNode: new DynamicsCompressorNode(ctx, LIMITER),
    shelf: new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 2500, gain: 0 }),
    lowpass: new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: -3 }), // Q is in dB: no peak
  };
}

/** Must be called from a click/keypress (browser autoplay rule). */
export async function initPlayer() {
  if (repl) {
    await strudel.getAudioContext().resume();
    return;
  }
  const timers = workerTimers();
  // Modes are selectable from the URL or diagnostic panel. Firefox Android uses hint250 by default.
  const context = makeContext();
  reverbCache = installReverbCache(context);
  // Hand Strudel a fresh context: left to itself, webaudioRepl() re-sets the context it just
  // created, and setAudioContext() closes the "previous" one, which is the same object.
  globalThis.__strudelClock = { overlap: Number(debugSettings.schedulerOverlap) || 0.1 };
  repl = await strudel.initStrudel({ audioContext: context, setInterval: timers.setInterval, clearInterval: timers.clearInterval });
  await strudel.getAudioContext().resume();
  await strudel.initAudio();
  const ctx = strudel.getAudioContext();
  // reroute Strudel's output: destinationGain -> our volume -> limiter -> speakers
  const out = strudel.getSuperdoughAudioController().output.destinationGain;
  out.disconnect();
  ({ master, limiterNode, shelf, lowpass } = makeChain(ctx));
  applySoftness();
  applyLimiter();
  outputTap = new GainNode(ctx, { gain: 1 });
  out.connect(shelf).connect(lowpass).connect(master).connect(limiterNode).connect(outputTap);
  outputTap.connect(ctx.destination);
  bus = limiterNode;
  setSchedulerLatency(debugSettings.schedulerLatency);
  if (currentAudioMode() === 'msad') installMediaSink(ctx, outputTap);
  patchScheduledStarts();
  if (debugSettings.probe) await enableProbe();
}

export function applyLimiter() {
  if (!limiterNode) return;
  if (debugSettings.limiter) {
    const l = { ...LIMITER, ...globalThis.__limiter }; // __limiter: experiments only
    limiterNode.threshold.value = l.threshold;
    limiterNode.knee.value = l.knee;
    limiterNode.ratio.value = l.ratio;
    limiterNode.attack.value = l.attack;
    limiterNode.release.value = l.release;
  } else {
    // Ratio 1 and zero threshold is a transparent compressor, avoiding graph reconnection.
    limiterNode.threshold.value = 0;
    limiterNode.knee.value = 0;
    limiterNode.ratio.value = 1;
    limiterNode.attack.value = 0.003;
    limiterNode.release.value = 0.2;
  }
}

export function setSchedulerLatency(seconds = debugSettings.schedulerLatency) {
  if (!repl?.scheduler) return;
  repl.scheduler.latency = Number(seconds) || 0.1;
  repl.scheduler.clock?.setDuration?.(() => repl.scheduler.clock.duration);
}

export async function enableProbe() {
  if (!repl || probeNode) return;
  patchScheduledStarts();
  probeNode = await installProbe(audioContext(), limiterNode, outputTap);
  return probeNode;
}

export function disableProbe() {
  removeProbe(limiterNode, outputTap, probeNode);
  probeNode = null;
}

export function probeNodeHandle() {
  return probeNode;
}

export function disposePlayer() {
  playGeneration++;
  if (repl) repl.scheduler?.stop?.();
  try {
    mediaSink?.element?.pause?.();
    mediaSink?.element?.remove?.();
  } catch {
    /* page may be unloading */
  }
  const ctx = audioContextIfReady();
  try {
    outputTap?.disconnect();
    probeNode?.disconnect();
    limiterNode?.disconnect();
    master?.disconnect();
    shelf?.disconnect();
    lowpass?.disconnect();
    analyser?.disconnect();
  } catch {
    /* nodes are already detached with the context */
  }
  mediaSink = null;
  audioRoute = 'destination';
  outputTap = null;
  probeNode = null;
  limiterNode = null;
  master = null;
  analyser = null;
  bus = null;
  shelf = null;
  lowpass = null;
  reverbCache = null;
  repl = null;
  if (ctx && ctx.state !== 'closed') ctx.close();
}

/** Optional diagnostic route: limiter -> MediaStream -> normal <audio> media output. */
function installMediaSink(ctx, source) {
  try {
    const destination = ctx.createMediaStreamDestination();
    const element = document.createElement('audio');
    element.srcObject = destination.stream;
    element.autoplay = true;
    element.playsInline = true;
    element.muted = false;
    element.setAttribute('aria-hidden', 'true');
    element.style.position = 'fixed';
    element.style.bottom = '0';
    element.style.opacity = '0';
    element.style.pointerEvents = 'none';
    document.body.append(element);
    mediaSink = { destination, element };

    let route = 'destination';
    const toDestination = () => {
      if (route === 'destination') return;
      source.disconnect(destination);
      source.connect(ctx.destination);
      audioRoute = route = 'destination';
    };
    const toMediaStream = () => {
      if (route === 'media-stream') return;
      source.disconnect(ctx.destination);
      source.connect(destination);
      audioRoute = route = 'media-stream';
    };
    const useDestination = (reason) => {
      toDestination();
      console.warn(`Audio MediaStream route disabled: ${reason}`);
    };

    toDestination();
    element.addEventListener('playing', toMediaStream);
    element.addEventListener('error', () => useDestination('media element error'));
    element.addEventListener('stalled', () => useDestination('media stream stalled'));
    element.addEventListener('pause', toDestination);
    element.play().catch((error) => useDestination(error.message));
  } catch (error) {
    console.warn(`Audio MediaStream route unavailable: ${error.message}`);
  }
}

export const audioContext = () => strudel.getAudioContext();
export const audioContextIfReady = () => (repl ? strudel.getAudioContext() : null);
export const getAudioMode = () => currentAudioMode();
export const audioRouteStats = () => ({ mode: currentAudioMode(), route: audioRoute, mediaSink: !!mediaSink, probe: !!probeNode });
export const getAnalyser = () => {
  if (!analyser && repl) {
    analyser = new AnalyserNode(audioContext(), { fftSize: 2048, smoothingTimeConstant: 0.85 });
    master.connect(analyser); // only tests/devtools need this ongoing FFT work
  }
  return analyser;
};
export const reverbCacheStats = () => reverbCache?.stats() ?? { entries: 0, bytes: 0 };
export const schedulerStats = () => {
  const scheduler = repl?.scheduler;
  if (!scheduler) return {};
  return {
    started: Boolean(scheduler.started),
    currentCycle: currentCycle(),
    scheduledUntil: scheduledUntil(),
    cps: scheduler.cps,
    latency: scheduler.latency,
  };
};
let bus = null;
/** Where everything audible should go: a limiter shared by music and ambience. */
export const outputBus = () => bus ?? audioContext().destination;
/** Test/diagnostic access: music before and after the limiter. */
export const tapPoints = () => ({ pre: master, post: limiterNode });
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

// Notes are handed to the audio graph this far ahead of time (tick + lookahead + latency). After a stop they are still
// queued, silenced only by the muted master, so a restart inside this window would let them sound over the new music.
let stoppedAt = null;
const queuedAheadSeconds = () => 0.3 + (Number(debugSettings.schedulerOverlap) || 0.1) + (Number(debugSettings.schedulerLatency) || 0.1);
async function waitForStaleNotes(generation) {
  if (stoppedAt === null) return true;
  const wait = stoppedAt + queuedAheadSeconds() - audioContext().currentTime;
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait * 1000));
  return generation === playGeneration;
}

export const play = async (pattern) => {
  const generation = ++playGeneration;
  if (!(await waitForStaleNotes(generation))) return;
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
  stoppedAt = audioContext().currentTime;
  repl.scheduler.stop();
};
export const isPlaying = () => !!repl?.scheduler.started;
export const currentCycle = () => (isPlaying() ? Math.max(0, repl.scheduler.now()) : 0);

/** The scheduler has already sent events up to this cycle (it looks ahead of currentCycle). */
export const scheduledUntil = () => (isPlaying() ? repl.scheduler.lastEnd : 0);

/** Render `cycles` bars of a pattern to an AudioBuffer without the speakers (used by tests/export). */
export async function renderOffline(pattern, cps, cycles, sampleRate = 44100, { chain = false } = {}) {
  const previous = strudel.getAudioContext();
  if (previous.state !== 'closed') await previous.close();
  const slowest = Math.min(cps, ...pattern.queryArc(0, cycles).map((h) => h.value.cps ?? cps));
  const seconds = cycles / slowest + 2; // room for tails
  const ctx = new OfflineAudioContext(chain ? 4 : 2, Math.ceil(seconds * sampleRate), sampleRate);
  strudel.setAudioContext(ctx);
  strudel.setSuperdoughAudioController(null); // rebuilt lazily on the new context
  await strudel.registerSynthSounds();
  await strudel.initAudio();
  if (chain) {
    // the same chain as the speakers get, defaults (softness 30 %, volume 65 %); channels 0-1 before the limiter, 2-3 after
    const out = strudel.getSuperdoughAudioController().output.destinationGain;
    out.disconnect();
    const c = makeChain(ctx, 0.65 * 0.65 * 1.6);
    c.shelf.gain.value = -12 * 0.3;
    c.lowpass.frequency.value = 20000 * (4500 / 20000) ** 0.3;
    const merger = new ChannelMergerNode(ctx, { numberOfInputs: 4 });
    const split = (node, at) => {
      const sp = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
      node.connect(sp);
      sp.connect(merger, 0, at);
      sp.connect(merger, 1, at + 1);
    };
    out.connect(c.shelf).connect(c.lowpass).connect(c.master).connect(c.limiterNode);
    split(c.master, 0);
    split(c.limiterNode, 2);
    merger.connect(ctx.destination);
  }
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

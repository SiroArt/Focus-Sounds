// Ambience and masking noise in plain WebAudio. Everything is generated into short loop buffers
// on this computer; nothing is downloaded. Separate from the music so it survives genre changes.
const SR_SECONDS = 23; // base loop length; sources use different lengths so repeats don't line up
const CACHE_LIMIT = 32 * 1024 * 1024;
const FALLBACK_SECONDS = 4; // keeps a missing worker from blocking the audio scheduler

const TAU = Math.PI * 2;

// ---------- raw noise colours (written into Float32Array) ----------
function white(d) {
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
function pink(d) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
  }
}
function brown(d) {
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last;
  }
}

// one-pole filters, enough for shaping loop buffers
function lowpass(d, sr, hz) {
  const a = 1 - Math.exp((-TAU * hz) / sr);
  let y = 0;
  for (let i = 0; i < d.length; i++) d[i] = y += a * (d[i] - y);
}
function highpass(d, sr, hz) {
  const a = 1 - Math.exp((-TAU * hz) / sr);
  let y = 0;
  for (let i = 0; i < d.length; i++) {
    y += a * (d[i] - y);
    d[i] -= y;
  }
}
function setRms(d, target) {
  let s = 0;
  for (let i = 0; i < d.length; i++) s += d[i] * d[i];
  const k = target / (Math.sqrt(s / d.length) || 1);
  for (let i = 0; i < d.length; i++) d[i] = Math.max(-1, Math.min(1, d[i] * k));
}

function setPeak(d, target) {
  let peak = 0;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  const k = target / (peak || 1);
  for (let i = 0; i < d.length; i++) d[i] *= k;
}

/** Add one event at a given time, wrapping around the loop. */
function place(d, sr, at, seconds, sample) {
  const start = Math.floor(at * sr);
  const n = Math.floor(seconds * sr);
  for (let i = 0; i < n; i++) d[(start + i + d.length) % d.length] += sample(i / sr, i / n);
}

/**
 * Wind: gusts (quicker to rise than to fall) steer both the level and the pitch of a resonance, which
 * is what the ear recognises as wind rather than noise. Both channels share the gusts, one lagging.
 */
function windFill(d, sr, ch, shared, period) {
  shared.lag ??= rand(0.3, 0.8);
  shared.gusts ??= Array.from({ length: 7 }, (_, k) => ({
    at: ((k + rand(0, 0.6)) * period) / 7,
    rise: rand(2.5, 4.5),
    fall: rand(5, 9),
    size: rand(0.4, 0.85),
  }));
  const strength = (t) => {
    let g = 0;
    for (const gust of shared.gusts) {
      const x = (((t - gust.at) % period) + period) % period;
      if (x < gust.rise) g = Math.max(g, gust.size * Math.sin((Math.PI / 2) * (x / gust.rise)) ** 2);
      else if (x < gust.rise + gust.fall) g = Math.max(g, gust.size * Math.cos((Math.PI / 2) * ((x - gust.rise) / gust.fall)) ** 2);
    }
    return 0.18 + 0.82 * g;
  };
  const air = new Float32Array(d.length);
  pink(air);
  setRms(air, 0.2);
  let low = 0, band = 0, low2 = 0, band2 = 0, g = 0, f = 0, f2 = 0;
  for (let i = 0; i < d.length; i++) {
    if (i % 64 === 0) {
      g = strength(i / sr - ch * shared.lag);
      f = 2 * Math.sin((Math.PI * (140 + 420 * g)) / sr);
      f2 = 2 * Math.sin((Math.PI * (320 + 380 * g)) / sr);
    }
    const x = air[i];
    low += f * band;
    band += f * (x - low - 0.45 * band); // broad, moving howl
    low2 += f2 * band2;
    band2 += f2 * (x - low2 - 0.09 * band2); // narrow whistle, strong gusts only
    d[i] = (band + 0.12 * low) * (0.55 + 0.45 * g) + band2 * 0.045 * Math.max(0, g - 0.6);
  }
  setRms(d, 0.09);
}

/** Short decaying sine/noise events scattered over a buffer (drops, crackles, chirps). Wraps around. */
function sprinkle(d, sr, perSecond, make) {
  const count = Math.round((d.length / sr) * perSecond);
  for (let k = 0; k < count; k++) {
    const start = Math.floor(Math.random() * d.length);
    const { seconds, sample } = make();
    const n = Math.floor(seconds * sr);
    for (let i = 0; i < n; i++) d[(start + i) % d.length] += sample(i / sr, i / n);
  }
}
const rand = (a, b) => a + Math.random() * (b - a);

/** Slow level movement that is periodic over the loop, so the seam is invisible. */
function swell(d, cyclesList, floor, shape = 1) {
  const phases = cyclesList.map(() => Math.random() * TAU);
  for (let i = 0; i < d.length; i++) {
    const t = i / d.length;
    let m = 0;
    for (let k = 0; k < cyclesList.length; k++) m += Math.sin(TAU * cyclesList[k] * t + phases[k]);
    const u = (m / cyclesList.length + 1) / 2;
    d[i] *= floor + (1 - floor) * u ** shape;
  }
}

// ---------- the sound catalogue ----------
// fill(data, sampleRate, channel) writes one channel; seconds = loop length.
export const SOUNDS = [
  {
    id: 'speech', name: 'Voice Masker', group: 'Noise', seconds: 11,
    hint: 'Shaped to the range of human speech. Best against calls.',
    fill(d, sr) { pink(d); highpass(d, sr, 180); lowpass(d, sr, 3200); lowpass(d, sr, 5000); setRms(d, 0.16); },
  },
  { id: 'pink', name: 'Pink Noise', group: 'Noise', seconds: 11, fill(d) { pink(d); setRms(d, 0.14); } },
  { id: 'brown', name: 'Brown Noise', group: 'Noise', seconds: 13, fill(d) { brown(d); setRms(d, 0.18); } },
  { id: 'white', name: 'White Noise', group: 'Noise', seconds: 7, fill(d) { white(d); setRms(d, 0.08); } },
  {
    id: 'fan', name: 'Desk Fan', group: 'Noise', seconds: 12,
    fill(d, sr) {
      brown(d); lowpass(d, sr, 900); setRms(d, 0.14);
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        d[i] += 0.025 * Math.sin(TAU * 110 * t) + 0.012 * Math.sin(TAU * 220 * t);
      }
    },
  },
  {
    id: 'ocean', name: 'Ocean Waves', group: 'Nature', seconds: 47,
    fill(d, sr) {
      const deep = new Float32Array(d.length);
      const foam = new Float32Array(d.length);
      brown(deep); setRms(deep, 0.17);
      pink(foam); highpass(foam, sr, 500); lowpass(foam, sr, 4500); setRms(foam, 0.12);
      // waves of uneven length that together fill the loop exactly
      const waves = Array.from({ length: 6 }, () => rand(0.7, 1.35));
      const total = waves.reduce((a, b) => a + b, 0);
      let start = 0;
      for (const w of waves) {
        const n = Math.round((w / total) * d.length);
        const size = rand(0.65, 1);
        for (let i = 0; i < n && start + i < d.length; i++) {
          const x = i / n;
          const rise = x < 0.45 ? (x / 0.45) ** 2 : Math.exp(-(x - 0.45) * 4.5) * (1 - ((x - 0.45) / 0.55) ** 4);
          const wash = x < 0.4 ? 0 : Math.min(1, (x - 0.4) / 0.08) * Math.exp(-(x - 0.4) * 6) * (1 - x);
          d[start + i] = deep[start + i] * (0.25 + size * rise) + foam[start + i] * (0.08 + size * 1.6 * wash);
        }
        start += n;
      }
    },
  },
  {
    id: 'rain', name: 'Rain', group: 'Nature', seconds: 19,
    fill(d, sr) {
      pink(d); highpass(d, sr, 700); lowpass(d, sr, 7000); setRms(d, 0.035);
      sprinkle(d, sr, 18, () => {
        const f = rand(1800, 6500), a = rand(0.012, 0.045);
        return { seconds: rand(0.012, 0.03), sample: (t, x) => a * Math.sin(TAU * f * t) * (1 - x) ** 4 };
      });
      sprinkle(d, sr, 1.5, () => {
        const f = rand(450, 1100), a = rand(0.08, 0.18);
        return { seconds: rand(0.04, 0.09), sample: (t, x) => a * Math.sin(TAU * f * t) * Math.exp(-12 * t) * (1 - x) };
      });
    },
  },
  {
    id: 'stream', name: 'Forest Stream', group: 'Nature', seconds: 17,
    fill(d, sr) {
      pink(d); highpass(d, sr, 250); lowpass(d, sr, 1800); setRms(d, 0.045);
      sprinkle(d, sr, 35, () => {
        const f = rand(250, 900), a = rand(0.006, 0.025);
        return { seconds: rand(0.03, 0.08), sample: (t, x) => a * Math.sin(TAU * f * t) * Math.sin(Math.PI * x) ** 2 };
      });
    },
  },
  {
    id: 'wind', name: 'Wind', group: 'Nature', seconds: 41,
    fill(d, sr, ch, shared) { windFill(d, sr, ch, shared, this.seconds); },
  },
  {
    id: 'birds', name: 'Birdsong', group: 'Nature', seconds: 37,
    fill(d, sr) {
      d.fill(0);
      sprinkle(d, sr, 0.35, () => {
        const f = rand(2200, 4200), a = rand(0.02, 0.09), sweep = rand(-0.25, 0.35);
        const notes = 2 + Math.floor(Math.random() * 5), len = rand(0.07, 0.14);
        return {
          seconds: notes * len,
          sample: (t) => {
            const x = (t % len) / len;
            const phase = TAU * f * (x * len) * (1 + sweep * x * 0.5);
            return x < 0.7 ? a * Math.sin(phase) * Math.sin((Math.PI * x) / 0.7) ** 2 : 0;
          },
        };
      });
    },
  },
  {
    id: 'fire', name: 'Fireplace', group: 'Nature', seconds: 29,
    // only the fire's own events, silence in between: mix a noise underneath if you want one
    fill(d, sr) {
      d.fill(0);
      const loop = this.seconds;
      const click = (at, a) => place(d, sr, at, rand(0.002, 0.012), (t, x) => a * (Math.random() * 2 - 1) * (1 - x) ** 2);
      for (let k = 0; k < loop * 2.2; k++) {
        const at = rand(0, loop); // a cluster of tiny crackles
        const loud = rand(0.15, 1) ** 2;
        for (let j = 3 + Math.floor(Math.random() * 6); j > 0; j--) click(at + rand(0, 0.18), loud * rand(0.3, 1));
      }
      for (let k = 0; k < loop * 0.35; k++) {
        const at = rand(0, loop);
        click(at, 1.2);
      }
      setPeak(d, 0.55);
    },
  },
  {
    id: 'crickets', name: 'Night Crickets', group: 'Nature', seconds: 16,
    fill(d, sr, ch) {
      d.fill(0);
      const voices = [[4100, 1.0, 1], [4600, 1.6, 0.5], [3700, 2.0, 0.35]];
      for (const [f, period, amp] of voices) {
        const count = Math.round(this.seconds / period);
        const offset = Math.random() * period + ch * 0.2;
        for (let k = 0; k < count; k++) {
          const level = amp * rand(0.7, 1);
          place(d, sr, offset + k * (this.seconds / count) + rand(-0.08, 0.08), period * rand(0.28, 0.38),
            (t, x) => level * Math.sin(TAU * f * t) * Math.max(0, Math.sin(TAU * 28 * t)) * Math.sin(Math.PI * x));
        }
      }
      setPeak(d, 0.16);
    },
  },
];

/** Generate the two channels of one seamless loop. Plain numbers, so it can run in a worker. */
export function makeChannels(sound, sr) {
  const length = Math.floor((sound.seconds ?? SR_SECONDS) * sr);
  const fade = Math.floor(0.5 * sr);
  const shared = {}; // for sounds whose two channels must move together
  return [0, 1].map((ch) => {
    // render a bit extra and crossfade it into the start, so the loop point is silent to the ear
    const raw = new Float32Array(length + fade);
    sound.fill(raw, sr, ch, shared);
    for (let i = 0; i < fade; i++) {
      const x = i / fade;
      raw[i] = raw[i] * Math.sqrt(x) + raw[length + i] * Math.sqrt(1 - x);
    }
    return raw.slice(0, length);
  });
}

export function makeBuffer(ctx, sound, channels = makeChannels(sound, ctx.sampleRate)) {
  const buf = ctx.createBuffer(2, channels[0].length, ctx.sampleRate);
  channels.forEach((data, ch) => buf.copyToChannel(data, ch));
  return buf;
}

export class Ambience {
  /** generate(id, sampleRate) -> Promise of channel data; omit to generate on this thread. */
  constructor(getContext, generate, getOutput, cacheLimit = CACHE_LIMIT, maxActive = 12) {
    this.maxActive = maxActive;
    this.getOutput = getOutput;
    this.getContext = getContext;
    this.generate = generate;
    this.cacheLimit = cacheLimit;
    this.pending = new Set();
    this.active = new Map(); // id -> {source, gain}
    this.cache = new Map();
    this.cacheBytes = 0;
    this.levels = {}; // id -> 0..1
    this.master = null;
    this.masterLevel = 0.7;
    this.running = false;
  }

  #output() {
    const ctx = this.getContext();
    if (!this.master) {
      this.master = ctx.createGain();
      this.master.gain.value = this.masterLevel ** 2 * 1.4;
      this.master.connect(this.getOutput?.() ?? ctx.destination);
    }
    return this.master;
  }

  #remove(id) {
    const buffer = this.cache.get(id);
    if (!buffer) return;
    this.cache.delete(id);
    this.cacheBytes -= buffer.length * buffer.numberOfChannels * 4;
  }

  #trimCache(protectedId) {
    while (this.cacheBytes > this.cacheLimit) {
      const oldest = [...this.cache.keys()].find((key) => key !== protectedId && !this.active.has(key) && !this.pending.has(key));
      if (!oldest) break;
      this.#remove(oldest);
    }
  }

  #cached(id, buffer) {
    this.#remove(id);
    this.cache.set(id, buffer);
    this.cacheBytes += buffer.length * buffer.numberOfChannels * 4;
    this.#trimCache(id);
  }

  setMaster(v) {
    this.masterLevel = v;
    this.master?.gain.setTargetAtTime(v ** 2 * 1.4, this.getContext().currentTime, 0.05);
    if (this.running) Object.keys(this.levels).forEach((id) => this.#apply(id));
  }

  setLevel(id, v) {
    this.levels[id] = v;
    if (this.running) this.#apply(id);
  }

  #apply(id) {
    const ctx = this.getContext();
    // at master 0 nothing may keep running, not even silently
    const v = this.masterLevel > 0 ? (this.levels[id] ?? 0) : 0;
    let node = this.active.get(id);
    if (v > 0 && !node) {
      if (this.active.size >= this.maxActive) return;
      const sound = SOUNDS.find((s) => s.id === id);
      if (!sound) return;
      if (!this.cache.has(id)) {
        if (this.generate) return this.#load(sound);
        this.#cached(id, makeBuffer(ctx, sound));
      }
      const buffer = this.cache.get(id);
      this.#cached(id, buffer); // mark as recently used
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(gain).connect(this.#output());
      source.start(0, Math.random() * source.buffer.duration);
      node = { source, gain };
      this.active.set(id, node);
    }
    if (!node) return;
    node.gain.gain.setTargetAtTime(v ** 2, ctx.currentTime, 0.25);
    if (v === 0) {
      node.source.stop(ctx.currentTime + 1.5);
      this.active.delete(id);
    }
  }

  async #load(sound) {
    if (this.pending.has(sound.id)) return;
    this.pending.add(sound.id);
    let channels;
    try {
      channels = await this.generate(sound.id, this.getContext().sampleRate);
    } catch {
      console.warn('Noise worker unavailable; using a shorter loop.');
    }
    try {
      const ctx = this.getContext();
      const fallbackSound = channels ? sound : { ...sound, seconds: Math.min(sound.seconds ?? SR_SECONDS, FALLBACK_SECONDS) };
      this.#cached(sound.id, makeBuffer(ctx, fallbackSound, channels));
    } catch (err) {
      console.warn(`Noise loop ${sound.id} could not be prepared`, err);
    } finally {
      this.pending.delete(sound.id);
    }
    // the slider or play state may have changed while we were waiting
    if (this.running) {
      try {
        this.#apply(sound.id);
      } catch (err) {
        console.warn(`Noise loop ${sound.id} could not start`, err);
      }
    }
  }

  start() {
    this.running = true;
    this.setMaster(this.masterLevel); // the slider may have moved while paused
    Object.keys(this.levels).forEach((id) => this.#apply(id));
  }

  stop() {
    this.running = false;
    const ctx = this.getContext();
    for (const { source, gain } of this.active.values()) {
      gain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
      source.stop(ctx.currentTime + 0.6);
    }
    this.active.clear();
    this.#trimCache();
  }

  dispose() {
    this.stop();
    this.master?.disconnect();
    this.master = null;
    this.cache.clear();
    this.cacheBytes = 0;
    this.pending.clear();
  }
}

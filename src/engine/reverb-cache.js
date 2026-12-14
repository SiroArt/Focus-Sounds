// Superdough creates one convolver per orbit and generated each impulse response on the page's
// main thread. This adapter keeps the same public AudioContext.createReverb behavior, but moves
// raw IR generation into a worker and reuses identical impulse responses.
const CACHE_LIMIT = 32 * 1024 * 1024;
// Longest impulse response in seconds. A convolution reverb costs the audio thread in proportion to its length; Deep Ambient's
// 6-second rooms alone took ~45% of a desktop core, which a phone or an older laptop cannot spare (crackle, gaps).
const MAX_TAIL = globalThis.__reverbMax ?? 1.8;
const bufferSize = (buffer) => buffer.length * buffer.numberOfChannels * 4;

function syncGenerate({ sampleRate, duration, fade }) {
  const totalFrames = Math.max(1, Math.round(duration * 1.5 * sampleRate));
  const decayFrames = Math.max(1, Math.round(duration * sampleRate));
  const fadeFrames = Math.min(totalFrames, Math.max(0, Math.round(fade * sampleRate)));
  const decayBase = Math.pow(1 / 1000, 1 / decayFrames);
  const channels = [new Float32Array(totalFrames), new Float32Array(totalFrames)];
  let channel = 0;
  let i = 0;
  let amplitude = 1;

  return new Promise((resolve) => {
    const chunk = () => {
      const started = performance.now();
      do {
        channels[channel][i] = (Math.random() * 2 - 1) * amplitude;
        amplitude *= decayBase;
        i++;
        if (i >= totalFrames) {
          i = 0;
          channel++;
          amplitude = 1;
        }
      } while (channel < 2 && performance.now() - started < 2);

      if (channel < 2) setTimeout(chunk, 0);
      else {
        for (const data of channels) for (let n = 0; n < fadeFrames; n++) data[n] *= n / fadeFrames;
        resolve(channels);
      }
    };
    chunk();
  });
}

export function installReverbCache(ctx) {
  const cache = new Map();
  const jobs = new Map();
  let worker = null;
  let workerUsed = false;
  let workerLoad = null;
  let bytes = 0;
  let nextJob = 0;

  const remove = (key) => {
    const entry = cache.get(key);
    if (!entry) return;
    cache.delete(key);
    bytes -= entry.bytes;
  };

  const trim = (protectedKey) => {
    while (bytes > CACHE_LIMIT) {
      const oldest = [...cache.keys()].find((key) => key !== protectedKey && entryFinished(cache.get(key)));
      if (!oldest) break;
      remove(oldest);
    }
  };

  const entryFinished = (entry) => Boolean(entry?.buffer);

  const loadWorker = () => {
    if (worker) return Promise.resolve(worker);
    if (!workerLoad) {
      workerLoad = import('./reverb-ir.worker.js?worker&inline')
        .then(({ default: ReverbWorker }) => {
          const w = new ReverbWorker();
          worker = w;
          worker.onmessage = ({ data }) => {
            const job = jobs.get(data.job);
            if (!job) return;
            jobs.delete(data.job);
            workerUsed = true;
            job.resolve(data.channels);
          };
          w.onerror = () => {
            jobs.forEach((job) => job.reject(new Error('reverb worker failed')));
            jobs.clear();
            w.terminate();
            if (worker === w) {
              worker = null;
              workerLoad = null;
            }
          };
          return worker;
        })
        .catch(() => {
          worker = null;
          workerLoad = null;
          return null;
        });
    }
    return workerLoad;
  };

  const generateRaw = async (duration, fade) => {
    const active = await loadWorker();
    if (active) {
      return new Promise((resolve, reject) => {
        const job = ++nextJob;
        jobs.set(job, { resolve, reject });
        active.postMessage({ job, sampleRate: ctx.sampleRate, duration, fade });
      }).catch(() => syncGenerate({ sampleRate: ctx.sampleRate, duration, fade }));
    }
    return syncGenerate({ sampleRate: ctx.sampleRate, duration, fade });
  };

  const makeBuffer = (channels) => {
    const buffer = ctx.createBuffer(2, channels[0].length, ctx.sampleRate);
    channels.forEach((data, channel) => buffer.copyToChannel(data, channel));
    return buffer;
  };

  const applyLowpass = async (buffer, lpFreqStart, lpFreqEnd, duration) => {
    if (!lpFreqStart) return buffer;
    try {
      const context = new OfflineAudioContext(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
      const source = context.createBufferSource();
      source.buffer = buffer;
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.0001;
      filter.frequency.setValueAtTime(Math.min(lpFreqStart, buffer.sampleRate / 2), 0);
      filter.frequency.linearRampToValueAtTime(Math.min(lpFreqEnd, buffer.sampleRate / 2), duration);
      source.connect(filter);
      filter.connect(context.destination);
      source.start();
      const rendered = await context.startRendering();
      source.disconnect();
      filter.disconnect();
      return rendered;
    } catch {
      return buffer;
    }
  };

  const get = (requested, fade, lp, dim) => {
    const duration = Math.min(requested, MAX_TAIL);
    const key = JSON.stringify([ctx.sampleRate, duration, fade, lp, dim]);
    let entry = cache.get(key);
    if (entry) {
      cache.delete(key);
      cache.set(key, entry);
      return entry;
    }
    entry = { buffer: null, bytes: 0, promise: null };
    cache.set(key, entry);
    entry.promise = generateRaw(duration, fade)
      .then((channels) => makeBuffer(channels))
      .then((buffer) => applyLowpass(buffer, lp, dim, duration))
      .then((buffer) => {
        entry.buffer = buffer;
        entry.bytes = bufferSize(buffer);
        if (cache.get(key) === entry) {
          bytes += entry.bytes;
          trim(key);
        }
        return buffer;
      })
      .catch((error) => {
        if (cache.get(key) === entry) remove(key);
        throw error;
      });
    return entry;
  };

  // Keep Superdough's public createReverb contract, including custom impulse responses.
  ctx.createReverb = function (duration, fade, lp, dim, ir, irspeed, irbegin) {
    const convolver = this.createConvolver();
    let generation = 0;
    convolver.generate = (d = 2, f = 0.1, l = 15000, dm = 1000, response, speed, begin) => {
      const current = ++generation;
      convolver.duration = d;
      convolver.fade = f;
      convolver.lp = l;
      convolver.dim = dm;
      convolver.ir = response;
      convolver.irspeed = speed;
      convolver.irbegin = begin;
      if (response) {
        convolver.buffer = this.adjustLength(d, response, speed, begin);
        return;
      }
      const entry = get(d, f, l, dm);
      if (entry.buffer) convolver.buffer = entry.buffer;
      else
        entry.promise
          .then((buffer) => current === generation && (convolver.buffer = buffer))
          .catch(() => {});
    };
    convolver.generate(duration, fade, lp, dim, ir, irspeed, irbegin);
    return convolver;
  };

  return {
    prepare(duration = 2, fade = 0.1, lp = 15000, dim = 1000) {
      return get(duration, fade, lp, dim).promise;
    },
    stats: () => ({ entries: cache.size, bytes, workerUsed }),
  };
}

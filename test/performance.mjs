// Focused regression checks for the mobile performance work (no browser required).
import assert from 'node:assert/strict';
import { Ambience } from '../src/engine/noise.js';
import { installReverbCache } from '../src/engine/reverb-cache.js';

class FakeBuffer {
  constructor(channels, length, sampleRate) {
    this.numberOfChannels = channels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this.data = Array.from({ length: channels }, () => new Float32Array(length));
  }
  getChannelData(channel) { return this.data[channel]; }
  copyToChannel(source, channel) { this.data[channel].set(source); }
}

const fakeParam = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {} });
const fakeNode = () => ({ gain: fakeParam(), connect(node) { return node; }, disconnect() {} });
const makeContext = () => ({
  sampleRate: 48000,
  currentTime: 0,
  destination: {},
  createBuffer: (channels, length) => new FakeBuffer(channels, length, 48000),
  createBufferSource: () => ({ buffer: null, loop: false, gain: fakeParam(), connect(node) { return node; }, start() {}, stop() {} }),
  createGain: fakeNode,
});

const ambience = new Ambience(makeContext, undefined, undefined, 1024 * 1024);
ambience.masterLevel = 1;
ambience.running = true;
ambience.setLevel('pink', 1);
assert.ok(ambience.active.has('pink'), 'ambience starts from a synchronous fallback');
ambience.setLevel('pink', 0);
ambience.setLevel('ocean', 1);
assert.ok(ambience.cache.has('ocean'), 'a newly requested ambience loop remains cached');
assert.ok(!ambience.cache.has('pink'), 'inactive ambience loops are evicted under memory pressure');
ambience.stop();
assert.ok(ambience.cacheBytes <= ambience.cacheLimit, `stopped noise cache is trimmed to its limit (${ambience.cacheBytes} bytes)`);

function makeReverbContext() {
  return {
    sampleRate: 48000,
    createBuffer: (channels, length) => new FakeBuffer(channels, length, 48000),
    createConvolver() {
      const node = { buffer: null };
      this.created++;
      return node;
    },
    adjustLength(_, buffer) { return buffer; },
    created: 0,
  };
}

const ctx = makeReverbContext();
const reverb = installReverbCache(ctx);
await reverb.prepare(0.01, 0.1, 0, 1000);
const first = ctx.createReverb(0.01, 0.1, 0, 1000);
const second = ctx.createReverb(0.01, 0.1, 0, 1000);
assert.equal(ctx.created, 2, 'each orbit still gets its own convolver');
assert.ok(first.buffer, 'the first impulse response is attached');
assert.equal(second.buffer, first.buffer, 'identical impulse responses are reused');
assert.equal(reverb.stats().entries, 1, 'identical reverb settings make one cache entry');
assert.ok(reverb.stats().bytes > 0, 'reverb cache accounting reports the buffer size');

console.log('ok   performance safeguards');

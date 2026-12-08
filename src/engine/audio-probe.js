// A compact AudioWorklet probe for the diagnostic build. It measures the graph render cadence and
// can export a short lossless WAV of what the app actually produced, before browser encoding.
const WORKLET_SOURCE = `
class FocusAudioProbe extends AudioWorkletProcessor {
  constructor() {
    super();
    this.port.postMessage({ type: 'hello', where: 'audio-worklet-constructor' });
    this.blocks = 0;
    this.lastWall = performance.now();
    this.lastPost = this.lastWall;
    this.lastFrame = currentFrame;
    this.maxGap = 0;
    this.gap8 = 0;
    this.gap27 = 0;
    this.skips = 0;
    this.restarts = 0;
    this.maxFrameGap = 0;
    this.ring = new Float32Array(48000 * 6);
    this.head = 0;
    this.capturing = false;
    this.port.onmessage = ({ data }) => {
      if (data.cmd === 'capture') {
        this.capturing = Boolean(data.on);
        this.head = 0;
        if (this.capturing) this.ring.fill(0);
      }
      if (data.cmd === 'dump') {
        const copy = new Float32Array(this.ring);
        this.port.postMessage({ type: 'dump', samples: copy, head: this.head, sampleRate, seconds: data.seconds }, [copy.buffer]);
      }
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (input && output) {
      for (let channel = 0; channel < output.length; channel++) {
        if (input[channel]) output[channel].set(input[channel]);
        else output[channel].fill(0);
      }
    }
    const wall = performance.now();
    const frame = currentFrame;
    const gap = wall - this.lastWall;
    const frameGap = frame - this.lastFrame;
    this.blocks++;
    this.lastWall = wall;
    if (frameGap < 0 || frame < this.lastFrame) this.restarts++;
    this.lastFrame = frame;
    this.maxGap = Math.max(this.maxGap, gap);
    this.maxFrameGap = Math.max(this.maxFrameGap, frameGap);
    if (gap > 8) this.gap8++;
    if (gap > 27) this.gap27++;
    if (frameGap > 128) this.skips++;
    if (this.blocks === 16) this.port.postMessage({ type: 'alive', wall });
    if (this.capturing && input?.[0]) {
      const channel = input[0];
      for (let i = 0; i < channel.length; i++) {
        this.ring[this.head++] = channel[i];
        if (this.head >= this.ring.length) this.head = 0;
      }
    }
    if (wall - this.lastPost > 500) {
      const audioTime = typeof currentTime === 'number' ? currentTime : null;
      this.lastPost = wall;
      this.port.postMessage({
        type: 'metrics',
        wall,
        timeOrigin: performance.timeOrigin,
        blocks: this.blocks,
        maxGap: this.maxGap,
        gap8: this.gap8,
        gap27: this.gap27,
        skips: this.skips,
        restarts: this.restarts,
        maxFrameGap: this.maxFrameGap,
        audioTime,
      });
      this.maxGap = 0;
      this.gap8 = 0;
      this.gap27 = 0;
      this.skips = 0;
      this.restarts = 0;
      this.maxFrameGap = 0;
    }
    return true;
  }
}
registerProcessor('focus-audio-probe', FocusAudioProbe);
`;


export function installProbe(ctx, limiter, outputTap) {
  const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'text/javascript' }));
  return ctx.audioWorklet
    .addModule(url)
    .then(() => {
      URL.revokeObjectURL(url);
      const node = new AudioWorkletNode(ctx, 'focus-audio-probe', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 2,
        channelCountMode: 'explicit',
      });
      limiter.disconnect(outputTap);
      limiter.connect(node);
      node.connect(outputTap);
      const state = { latest: {}, pendingDumps: new Map(), messages: [] };
      node.port.onmessage = ({ data }) => {
        state.messages.push({ at: performance.now(), type: data.type ?? 'unknown' });
        if (state.messages.length > 100) state.messages.shift();
        if (data.type === 'metrics') state.latest = { ...data, receivedAt: performance.now() };
        if (data.type === 'dump') {
          const resolver = state.pendingDumps.get(data.seconds);
          state.pendingDumps.delete(data.seconds);
          resolver?.(floatToWav(data.samples, data.head, data.sampleRate));
        }
      };
      node.probeState = state;
      node.port.start();
      return node;
    })
    .catch((error) => {
      URL.revokeObjectURL(url);
      console.warn(`AudioWorklet probe unavailable: ${error.message}`);
      return null;
    });
}

export function startProbeCapture(node, seconds = 5) {
  if (!node) return Promise.reject(new Error('Probe not installed'));
  node.port.postMessage({ cmd: 'capture', on: true });
  return new Promise((resolve, reject) => {
    node.probeState.pendingDumps.set(seconds, resolve);
    setTimeout(() => {
      node.port.postMessage({ cmd: 'capture', on: false });
      node.port.postMessage({ cmd: 'dump', seconds });
      setTimeout(() => reject(new Error('Probe dump timed out')), 5000);
    }, seconds * 1000);
  });
}

export function patchScheduledStarts() {
  // Disabled: start(0, sampleOffset) is a valid immediate sample call and cannot be treated as a
  // late absolute schedule without knowing the node's role. Scheduler lookahead is used instead.
  globalThis.__focusSchedule = { late: 0, past: 0, worst: 0, observed: 0 };
}

export function removeProbe(limiter, outputTap, node) {
  if (!node) return;
  try { node.disconnect(); } catch { /* already detached */ }
  try { limiter.disconnect(); } catch { /* already detached */ }
  try { limiter.connect(outputTap); } catch { /* context closed */ }
}

function floatToWav(samples, head, sampleRate) {
  const bytes = new ArrayBuffer(44 + samples.length * 4);
  const view = new DataView(bytes);
  const text = (offset, value) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 4, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 3, true); // IEEE float
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 32, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 4, true);
  for (let i = 0; i < samples.length; i++) view.setFloat32(44 + i * 4, samples[i], true);
  const ordered = head < samples.length ? samples.slice(0, head) : new Float32Array(samples);
  if (head >= samples.length) {
    ordered.set(samples.subarray(head), 0);
    ordered.set(samples.subarray(0, head), samples.length - head);
  }
  const wav = new DataView(bytes);
  for (let i = 0; i < ordered.length; i++) wav.setFloat32(44 + i * 4, ordered[i], true);
  return new Blob([wav.buffer], { type: 'audio/wav' });
}

// Page side of the engine: loads the WebAssembly module, runs it in an AudioWorklet, passes settings in, status out.
import wasmUrl from 'engine-wasm';
import workletSource from './worklet.js?raw';

export const PARAM = {
  musicVolume: 0, ambienceMaster: 1, energy: 2, tempo: 3, softness: 4, muted: 6, padOn: 7, musicOn: 8, playing: 9, ambience: 10,
};
export const CMD = { style: 1, variation: 2, piece: 3, medley: 4, pad: 5 };

const bytes = async () => {
  if (wasmUrl.startsWith('data:')) return (await fetch(wasmUrl)).arrayBuffer();
  const res = await fetch(wasmUrl);
  if (!res.ok) throw new Error(`engine.wasm: HTTP ${res.status}`);
  return res.arrayBuffer();
};

let modulePromise;
const loadModule = () => (modulePromise ??= bytes().then((b) => WebAssembly.compile(b)));

/** Styles and sounds, read from the engine itself so they are never listed twice. */
export async function loadMeta() {
  const module = await loadModule();
  const x = new WebAssembly.Instance(module, {}).exports;
  const ptr = x.fs_meta_ptr(); // may grow the memory, so read the buffer afterwards
  const len = x.fs_meta_len();
  const text = new TextDecoder().decode(new Uint8Array(x.memory.buffer, ptr, len));
  return JSON.parse(text);
}

export class Audio {
  constructor() {
    this.ctx = null;
    this.node = null;
    this.status = new Uint32Array(24);
    this.onstatus = null;
    this.ready = null;
    this.suspendTimer = null;
    this.captures = [];
    this.keeper = null;
  }

  /** Must be called from a click or key press the first time. */
  start(seed) {
    clearTimeout(this.suspendTimer);
    this.ready ??= this.#boot(seed);
    this.#holdSession();
    return this.ready.then(() => this.ctx.state !== 'running' && this.ctx.resume());
  }

  /**
   * Browsers keep a media widget (taskbar flyout, notification, headset keys) only for a page with a media
   * element, and drop it when the sound stops, so that a paused page cannot be resumed from there. A silent
   * looping element keeps the widget; the page tells it playing or paused itself (mediaSession.playbackState).
   */
  #holdSession() {
    if (this.keeper) return void this.keeper.play().catch(() => {});
    if (typeof document === 'undefined') return;
    try {
      const rate = 8000;
      const len = 5 * rate; // five seconds: shorter clips are not always treated as a real player
      const wav = new DataView(new ArrayBuffer(44 + len));
      const tag = (at, text) => [...text].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
      tag(0, 'RIFF'); wav.setUint32(4, 36 + len, true); tag(8, 'WAVEfmt ');
      wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
      wav.setUint32(24, rate, true); wav.setUint32(28, rate, true); wav.setUint16(32, 1, true); wav.setUint16(34, 8, true);
      tag(36, 'data'); wav.setUint32(40, len, true);
      new Uint8Array(wav.buffer, 44).fill(128); // 8-bit silence, five seconds
      const el = document.createElement('audio');
      el.loop = true;
      el.src = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
      // the system can pause the element on its own (headset unplugged, a call, another app taking focus)
      el.onpause = () => this.onsystempause?.();
      el.onplay = () => this.onsystemplay?.();
      this.keeper = el;
      el.play().catch(() => {});
    } catch {
      // without it the widget only shows while sound is playing
    }
  }

  async #boot(seed) {
    if (typeof AudioWorkletNode === 'undefined') throw new Error('This browser has no AudioWorklet.');
    if (typeof WebAssembly === 'undefined') throw new Error('This browser blocks WebAssembly.');
    const module = await loadModule();
    this.ctx = new AudioContext({ latencyHint: 'playback' });
    // a blob address works on a web server; a double-clicked file has no origin to share, so it takes a data address
    const url = location.protocol === 'file:' ? `data:text/javascript;base64,${btoa(workletSource)}` : URL.createObjectURL(new Blob([workletSource], { type: 'text/javascript' }));
    await this.ctx.audioWorklet.addModule(url);
    this.node = new AudioWorkletNode(this.ctx, 'focus-engine', { outputChannelCount: [2], processorOptions: { module, seed } });
    this.node.onprocessorerror = () => this.onerror?.(new Error('The audio engine stopped.'));
    this.node.port.onmessage = ({ data }) => {
      if (data.t === 'status') {
        this.status = data.s;
        this.onstatus?.(data.s);
      } else if (data.t === 'capture') this.captures.shift()?.(data);
    };
    this.node.connect(this.ctx.destination);
  }

  set(id, v) {
    this.node?.port.postMessage({ t: 'set', id, v });
  }
  cmd(a, b = 0, c = 0, d = 0, e = 0) {
    this.node?.port.postMessage({ t: 'cmd', a, b, c, d, e });
  }
  /** Pause with a short fade, then stop the audio thread to save power. */
  pause() {
    this.set(PARAM.playing, 0);
    this.keeper?.pause();
    clearTimeout(this.suspendTimer);
    this.suspendTimer = setTimeout(() => this.ctx?.suspend(), 600);
  }
  /** Test hook: the next `frames` samples as they leave the engine. */
  capture(frames) {
    return new Promise((resolve) => {
      this.captures.push(resolve);
      this.node.port.postMessage({ t: 'capture', frames });
    });
  }
  /** A soft three-note chime for the timer. */
  chime() {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state !== 'running') ctx.resume();
    [659.25, 880, 1108.73].forEach((f, i) => {
      const t = ctx.currentTime + i * 0.18;
      const osc = new OscillatorNode(ctx, { frequency: f });
      const g = new GainNode(ctx, { gain: 0 });
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1.5);
    });
  }
}

/** setInterval that keeps time in a hidden tab, where the page's own timers are slowed down. */
export function workerTimers() {
  try {
    const src = 'const t=new Map();onmessage=({data:d})=>{if(d.stop){clearInterval(t.get(d.id));t.delete(d.id)}else t.set(d.id,setInterval(()=>postMessage(d.id),d.ms))}';
    const worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    const handlers = new Map();
    let next = 1;
    worker.onmessage = ({ data }) => handlers.get(data)?.();
    return {
      setInterval(fn, ms) {
        const id = next++;
        handlers.set(id, fn);
        worker.postMessage({ id, ms });
        return id;
      },
      clearInterval(id) {
        handlers.delete(id);
        worker.postMessage({ id, stop: true });
      },
    };
  } catch {
    return { setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (id) => clearInterval(id) };
  }
}

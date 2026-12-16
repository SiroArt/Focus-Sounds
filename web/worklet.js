// Runs on the audio thread. Everything musical happens inside the WebAssembly engine; this file only moves numbers.
class FocusEngine extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const { module, seed } = options.processorOptions;
    this.x = new WebAssembly.Instance(module, {}).exports;
    this.x.fs_init(sampleRate, seed);
    this.max = this.x.fs_max_frames();
    this.blocks = 0;
    this.capture = null;
    this.port.onmessage = ({ data }) => {
      if (data.t === 'set') this.x.fs_set(data.id, data.v);
      else if (data.t === 'cmd') this.x.fs_cmd(data.a ?? 0, data.b ?? 0, data.c ?? 0, data.d ?? 0, data.e ?? 0);
      else if (data.t === 'capture') this.capture = { want: data.frames, l: [], r: [], n: 0 };
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    const n = out[0].length;
    const ptr = this.x.fs_render(n);
    // the views are rebuilt only when the engine's memory moved (it can grow while composing), not on every block
    const mem = this.x.memory.buffer;
    if (mem !== this.mem || ptr !== this.ptr) {
      this.mem = mem;
      this.ptr = ptr;
      this.views = [new Float32Array(mem, ptr, this.max), new Float32Array(mem, ptr + this.max * 4, this.max)];
      this.statusView = new Uint32Array(mem, this.x.fs_status(), 24);
    }
    const l = this.views[0].subarray(0, n);
    const r = this.views[1].subarray(0, n);
    out[0].set(l);
    if (out[1]) out[1].set(r);
    if (this.capture) {
      const c = this.capture;
      c.l.push(l.slice());
      c.r.push(r.slice());
      c.n += n;
      if (c.n >= c.want) {
        const flat = (parts) => {
          const a = new Float32Array(c.n);
          let o = 0;
          for (const p of parts) (a.set(p, o), (o += p.length));
          return a;
        };
        this.port.postMessage({ t: 'capture', l: flat(c.l), r: flat(c.r) });
        this.capture = null;
      }
    }
    if (++this.blocks % 12 === 0) {
      this.port.postMessage({ t: 'status', s: this.statusView.slice() });
    }
    return true;
  }
}
registerProcessor('focus-engine', FocusEngine);

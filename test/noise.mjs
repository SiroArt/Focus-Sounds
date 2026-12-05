// Node check of every ambience loop: audible, no clipping, invisible loop seam.
import { SOUNDS, makeBuffer } from '../src/engine/noise.js';

const ctx = {
  sampleRate: 44100,
  createBuffer(ch, length) {
    const data = Array.from({ length: ch }, () => new Float32Array(length));
    return { data, length, copyToChannel: (src, c) => data[c].set(src) };
  },
};
let failed = false;
for (const s of SOUNDS) {
  const d = makeBuffer(ctx, s).data[0];
  let sum = 0, peak = 0, step = 0;
  for (let i = 0; i < d.length; i++) {
    sum += d[i] ** 2;
    peak = Math.max(peak, Math.abs(d[i]));
    if (i) step = Math.max(step, Math.abs(d[i] - d[i - 1]));
  }
  const rms = Math.sqrt(sum / d.length);
  const seam = Math.abs(d[0] - d[d.length - 1]);
  const ok = Number.isFinite(rms) && rms > 0.005 && peak <= 1 && seam <= step;
  failed ||= !ok;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${s.id.padEnd(9)} rms ${rms.toFixed(3)} peak ${peak.toFixed(2)} seam ${seam.toFixed(4)} maxstep ${step.toFixed(4)}`);
}
process.exit(failed ? 1 : 0);

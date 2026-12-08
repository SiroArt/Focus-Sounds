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
  const windows = (ms, fn) => {
    const n = Math.floor((ms / 1000) * 44100);
    return Array.from({ length: Math.floor(d.length / n) }, (_, w) => fn(d.subarray(w * n, (w + 1) * n))).sort((a, b) => a - b);
  };
  const level = (x) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
  const crossings = (x) => x.reduce((a, v, i) => a + (i && v >= 0 !== x[i - 1] >= 0 ? 1 : 0), 0) / x.length;
  const q = (list, p) => list[Math.floor(p * (list.length - 1))];
  const sparse = s.id === 'fire' || s.id === 'crickets';
  let extra = '';
  let character = true;
  if (sparse) {
    const quiet = q(windows(50, level), 0.1);
    extra = `quietest tenth ${quiet.toFixed(4)}`;
    character = quiet < 0.003 && peak > 0.1;
  }
  if (s.id === 'wind' || s.id === 'pink') {
    const loud = windows(250, level);
    const bright = windows(250, crossings);
    const swing = q(loud, 0.9) / q(loud, 0.1);
    const spread = q(bright, 0.9) / q(bright, 0.1);
    extra = `loudness swing ${swing.toFixed(1)}x, pitch swing ${spread.toFixed(2)}x`;
    if (s.id === 'wind') character = swing >= 1.2 && swing <= 4.5 && spread >= 1.15 && spread <= 2.4;
  }
  const ok = Number.isFinite(rms) && (sparse || rms > 0.005) && peak <= 1 && seam <= step && character;
  failed ||= !ok;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${s.id.padEnd(9)} rms ${rms.toFixed(3)} peak ${peak.toFixed(2)} seam ${seam.toFixed(4)} maxstep ${step.toFixed(4)} ${extra}`);
}
process.exit(failed ? 1 : 0);

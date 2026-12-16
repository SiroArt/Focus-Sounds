// How long the engine takes per 128-sample block as WebAssembly (same V8 engine as Chrome and Edge), worst style, everything switched on.
import { readFile } from 'node:fs/promises';
import { checker, root } from './lib.mjs';

const { check, done } = checker();
const module = await WebAssembly.compile(await readFile(`${root}web/engine.wasm`));
const x = new WebAssembly.Instance(module, {}).exports;
const budget = (128 / 48000) * 1000;
const meta = (() => {
  const p = x.fs_meta_ptr();
  const n = x.fs_meta_len();
  return JSON.parse(new TextDecoder().decode(new Uint8Array(x.memory.buffer, p, n)));
})();
const run = (style, light) => {
  x.fs_init(48000, 12345);
  x.fs_set(9, 1); // playing
  x.fs_set(2, 1); // full energy
  x.fs_set(1, 1);
  for (let i = 0; i < 12; i++) x.fs_set(10 + i, 0.6);
  x.fs_set(5, light ? 1 : 0);
  x.fs_cmd(1, style, 777, 0, 0);
  for (let i = 0; i < 400; i++) x.fs_render(128); // warm up the JIT and the music
  const blocks = 3000;
  let slow = 0;
  const t0 = performance.now();
  for (let i = 0; i < blocks; i++) {
    const t = performance.now();
    x.fs_render(128);
    slow = Math.max(slow, performance.now() - t);
  }
  return { mean: (performance.now() - t0) / blocks, slow };
};
let worst = { mean: 0 };
let worstLight = { mean: 0 };
for (let s = 0; s < meta.styles.length; s++) {
  const r = run(s, false);
  const l = run(s, true);
  if (r.mean > worst.mean) worst = { ...r, id: meta.styles[s].id };
  if (l.mean > worstLight.mean) worstLight = { ...l, id: meta.styles[s].id };
}
console.log(`block budget ${budget.toFixed(2)} ms`);
check(worst.mean < budget * 0.35, `heaviest style ${worst.id}: ${worst.mean.toFixed(3)} ms mean, ${worst.slow.toFixed(2)} ms slowest block (${((worst.mean / budget) * 100).toFixed(0)} % of the budget)`);
check(worstLight.mean < worst.mean * 1.15, `light mode costs no more (within timing noise): ${worstLight.mean.toFixed(3)} ms (${worstLight.id})`);
done();

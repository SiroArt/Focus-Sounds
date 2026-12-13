import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Strudel's scheduler ticks every 0.1 s and looks 0.1 s further ahead, both hard-coded in the clock it creates. A tick
// that arrives later than that window drops its whole query ("skip query: too late") and the notes in it are lost,
// which is what a busy main thread (composing, GC, a slow phone) sounds like. Make the window adjustable at run time
// through globalThis.__strudelClock = { interval, overlap }. The patch is applied to the bundled Strudel code, and the
// build fails loudly if Strudel changes so that it no longer matches.
const strudelLookahead = () => {
  let patched = false;
  const clockArgs = /(\n\s+)0\.1,(\n\s+)0\.1,(\n\s+\w+,\n\s+\w+\n\s+\);\n\s+\}\n\s+now\(\) \{)/;
  return {
    name: 'strudel-lookahead',
    enforce: 'pre',
    transform(code, id) {
      if (!/@strudel[\\/]web[\\/]dist[\\/]index\.mjs/.test(id) || !code.includes('skip query: too late')) return null;
      if (!clockArgs.test(code)) throw new Error('strudel-lookahead: Strudel changed, update the patch in vite.config.js');
      patched = true;
      return code.replace(clockArgs, '$1globalThis.__strudelClock?.interval ?? 0.1,$2globalThis.__strudelClock?.overlap ?? 0.1,$3');
    },
    buildEnd() {
      if (!patched && this.meta?.watchMode !== true) throw new Error('strudel-lookahead: the Strudel scheduler was never found, so the patch did not apply');
    },
  };
};

// base './' so the build works from any folder on any static host.
// `--mode single` packs everything into one HTML file that also works when double-clicked.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [strudelLookahead(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  build: { chunkSizeWarningLimit: 1500, ...(mode === 'single' && { outDir: 'dist-single' }) },
}));

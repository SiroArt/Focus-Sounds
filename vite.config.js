import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// base './' so the build works from any folder on any static host.
// `--mode single` packs everything into one HTML file that also works when double-clicked.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [viteSingleFile()] : [],
  build: { chunkSizeWarningLimit: 1500, ...(mode === 'single' && { outDir: 'dist-single' }) },
}));

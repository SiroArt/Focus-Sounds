import { defineConfig } from 'vite';
// base './' so the build works from any folder on any static host
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 1500 } });

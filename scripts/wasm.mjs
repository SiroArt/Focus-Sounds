// Builds the Rust engine for the browser and puts the .wasm where the page build expects it.
import { execFileSync } from 'node:child_process';
import { copyFileSync, statSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
execFileSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '--manifest-path', `${root}engine/Cargo.toml`], { stdio: 'inherit' });
const out = `${root}engine/target/wasm32-unknown-unknown/release/focus_engine.wasm`;
copyFileSync(out, `${root}web/engine.wasm`);
console.log(`engine.wasm: ${(statSync(`${root}web/engine.wasm`).size / 1024).toFixed(0)} KiB`);

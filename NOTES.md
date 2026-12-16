# Focus Sounds: notes (V2, 2026-12-16)

Static website with noise, nature sounds and generated music, to cover colleagues' team calls.
V2 = engine rewritten in Rust (WebAssembly in an AudioWorklet). V1 (Strudel) lives on branch `v1`, tag `v1.1.1`.

## What changed from V1

- All sound is made in Rust on the audio thread. The main thread can stall (tab hidden, page busy) and the music
  does not drop notes any more; V1's "scheduler lookahead" patch and worker-rendered noise loops are gone.
- Noise and nature are synthesised live, endless, no loops and no loop seams (V1 used 7-47 s buffers).
- Pieces are deterministic from a seed; saved pieces store seed, key, mode, tempo.
- The music is composed by rules in Rust (`engine/src/styles.rs` + `compose.rs`), not by hand-written Strudel code.
  **The 31 styles are therefore new compositions in the old styles' spirit, not the same tunes.**
- Removed: the Strudel code view/editor (key V), the debug panel and the audio probe tooling.
- New: automatic levelling so every piece sits at about the same loudness; typically 3-20 voices sounding at once (V1-style note cutting is tested against).

## Not checked: needs your ears

Nobody has heard V2. Tests cover loudness, clipping, clicks (second difference), voice pool, CPU, medley, controls.

- [ ] Does it sound good? Which styles grate? (WAVs: `cargo run --release --bin render -- ../listening`)
- [ ] The nature sounds (rain, stream, wind, birds, fire, crickets) are new synthesis, never compared with real ones
- [ ] Voice masker: does it cover colleagues?
- [ ] Medley bridges, tempo glide
- [ ] The beat-synced distortion you heard in V1's Neon Grid / Grid Strings: V2 has a lookahead limiter, no notes are cut any more,
      and the CPU load is a tenth of before, but only your headphones can say whether the distortion is gone

## Good to know

- Version: `package.json` `version` is shown bottom right (tooltip: build commit). Bump it for every release.
- Offline: `vite.config.js` writes `dist/sw.js` (cache = version + file hash; older caches deleted on activate).
  `test/pwa.mjs` checks version, worker, offline start, and (with `V1_DIST`) the upgrade from V1's worker.
- The double-click build runs the AudioWorklet from a `data:` address (a `blob:` one is refused from `file://`).
- Engine API for tests: `status` array (see `Engine::update_status`): bar, style, key, mode, bpm*100, seed, bars,
  pending style, peak, section counter, NaN count, clip count, bridge, beat, limiter, blocks, voices, steals, per layer.
- Loudness: each style has a `trim` (measure with `render --calib`, which switches the levelling off) and a slow
  levelling brings pieces to RMS ~0.095 at the default volume.
- Memory rules from V1 that still hold: Reset never touches noise/nature; nature sounds carry no noise bed
  (fire = crackles, crickets = chirps only); wind has gusts and a whistling pitch; no external requests.
- Phrasing (2.0.1): the tune plays in every bar (none below energy 0.2). The last bar of a four-bar phrase sometimes
  (`rest`) keeps only its first half. Sparse styles still leave single bars empty on purpose. The drum fill is four soft
  straight snare hits in the last beat of the last bar before a section changes, i.e. on its second pass (once per
  16 bars); kick and hats keep going. `gen_bar` takes a `fill` flag from the engine.
  `cargo run --release --example phrases -- 0.45` prints silent melody bars and gaps per style.
  `RENDER_SECS=100 cargo run --release --bin render -- <dir> <style>` renders longer than the default 30 s.
- The engine is AGPL-3.0-or-later like the rest.

## Test helpers outside the repo

- `V1_DIST=<folder>` for `test/pwa.mjs`: a build of V1 (`git worktree add ../fs-v1-build v1 && cd ../fs-v1-build && npm ci && npx vite build`).
- `test/nowasm.mjs` starts Chromium with WebAssembly switched off and expects the "cannot start here" message.
- If Edge shows nothing on a work PC: Edge's "Enhance your security on the web" can turn the JIT off for unfamiliar sites;
  add the site as an exception under Settings → Privacy → Enhance your security.

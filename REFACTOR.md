# Refactor notes (branch `refactor/v3`)

Worktree: `~/Projects/Focus-Sounds-v3`. `engine/target` links to `/mnt/data/focus-sounds-v3-target` (home is nearly full) and `node_modules` links to the main checkout's.

## The safety check: golden hashes
`engine/examples/golden.rs` renders 53 fixed cases (all styles, extra seeds, ambience, medley, beat pad) and prints one hash each.
`engine/examples/golden.txt` is the saved baseline.

    cd engine && cargo run --release --example golden | diff - examples/golden.txt

Any engine refactor must print no difference. **When a change to the sound is meant** (a style fix, a mix change), regenerate the file in its own commit and say which lines changed and why. Never refresh it inside a refactor commit.
Web changes: `npm test`, plus a headless screenshot at 1920 and 1366x650.

## Done
- `Add golden-hash example`
- `Drop light mode`: engine, UI, Z key, tests. Parameter id 5 stays free so the other ids keep their numbers. Old saves' `light` flag is ignored (`delete state.light`).
- `Layer gain, brightness and filter in one table` (`LAYER_MIX` in engine.rs)
- `Split render`: `trim_target()` and `open_up()` out of `render`. The per-sample loop is deliberately untouched (hot path; bench unchanged).
- Merged beforehand: slider fill fix, Cartoon Collectathon without steel drum.
- `Cartoon Collectathon: music box and jingle leads`: six-lead rotation (kazoo, clarinet, marimba, music box, flute, jingle). Golden baseline regenerated in its own commit; only the collectathon line changed. Melody is 5.3 dB under the rest in that style (was 8.4).
- Open idea: a winter scene (the user liked music box and jingle, found the celesta not wintery).

## Next, in order
1. **Split `web/app.js`** (839 lines; `build()` is ~235 lines) into one module per panel under `web/ui/`: top bar, tuning, styles, sounds, beat pad, saved, rail (scenes + timer). One panel per commit. After each: a DOM dump of the page before and after must match, `npm test` passes, screenshot at 1920 and 1366x650. Then update the element map and line references in `~/Projects/Focus-Sounds-Mockups/c/HANDOFF.md`.
   Small cleanups on the way: one helper for the repeated slider -> `audio.set` -> `persistSoon` blocks; one shared handler for the music and layer toggle buttons.
2. `Voice::render` in synth.rs (~190 lines): one function per oscillator type. Hot path: check the golden hashes and `cargo run --release --example bench`.
3. `ambience::gen`: one method per sound.
4. `compose.rs`: `Section::new`, `gen_drums`, `gen_hits`. Keep the order of random calls, or every seed changes.
5. `choose_next`: medley and variant branches apart.
6. **Examples cleanup:** turn `engine/examples/melody_balance.rs` (untracked, from the loudness check) into a `cargo test` that requires the melody to stay at least 3 dB under the rest in every style (measured: 4 to 20 dB under). Look at the other examples (`arc_level`, `melody_bright`, `morph_wav`, `phrases`, `seeds`, `similar`, `toon`, `voices`); keep `bench`, delete what nobody uses.

## Mobile
A separate research agent is writing a spec to `~/Projects/Focus-Sounds-Mockups/mobile/SPEC.md`. Mobile work goes on top of the split, after it merges. Phones are handled by responsive CSS and touch controls, not by detecting the device. The hard parts are audio start on iOS, screen lock and CPU.

## Release
Pushing `main` updates the live site. A release bumps the version in `package.json`, `engine/Cargo.toml`, `engine/Cargo.lock` and README line 29 (`pwa.mjs` checks the shown version against `package.json`). Removing light mode is a visible change: 2.3.0.

# Focus Sounds

**[Open Focus Sounds](https://siroart.github.io/Focus-Sounds/)** · [Source code](https://github.com/SiroArt/Focus-Sounds)

Static website that makes noise, nature sounds and endless music **on your computer**, to cover
colleagues' calls while you work. No streams, no audio files, no requests to other sites.

**Version 2** is a rewrite: the whole audio engine (synthesis, composition, medley, noise and nature) is
written in **Rust** and runs as **WebAssembly** inside an AudioWorklet, on the browser's audio thread. The page
(HTML, CSS, JavaScript) only shows buttons and passes settings in. Version 1 (JavaScript and Strudel) is kept
on the branch `v1` and the tag `v1.1.1`.

## Use it

    ./start.sh                      # opens it in a Chromium window

or double-click `dist-single/index.html` (works from `file://`, no server). To host it, upload the folder `dist/`
to any static host. Tested in Chromium (the engine and page use only standard WebAssembly and AudioWorklet, so Chrome and Edge should behave the same; not tried in Edge here). If WebAssembly is switched off by policy, the page says so.

- **Scenes** (top row) are one-click set-ups. "Block out calls" is the one for noisy colleagues.
- **Voice Masker** is noise shaped to the speech range; it hides talking better than music does.
- **Music**: pick a style, or turn on **Medley** to move through the ticked styles in related keys.
- **New variation** composes another piece. **Save** keeps one you like (same seed, key and tempo).
- **Beat pad** replaces the drums with your own.
- Fully usable from the keyboard: press **H** for the list. Space play/pause, 1-8 scenes, J/K style, arrows volume.

**Install / offline:** the hosted page is a PWA. Use the browser's "Install" button; after the first visit it starts
without network, too. The version (`v2.4.4`) is shown bottom right: if it is not the latest, reload with Ctrl+Shift+R.

Open it once and click something: browsers only allow sound after a click.

## How it is built

    engine/   Rust crate (cdylib + rlib): synth voices, 33 styles, composer, medley, 12 noise/nature sounds, limiter
    web/      page: app.js (view, keys, saved state), audio.js (loads the engine), worklet.js (audio thread), ui/
    scripts/  wasm.mjs builds the engine for the browser
    test/     browser tests (puppeteer + Chromium) and a CPU test of the WebAssembly build
    engine/tests/engine.rs   offline engine tests

Agents (and people) adding styles, instruments or sounds: read [`AGENTS.md`](AGENTS.md) first.

The engine has no dependencies and no wasm-bindgen: a dozen plain C-ABI functions (`engine/src/api.rs`). The page
asks the engine for its list of styles and sounds, so nothing is listed twice. Everything is deterministic: one
seed gives one piece. The same code renders WAV files natively for tests and listening.

## Develop

Needs Rust with the `wasm32-unknown-unknown` target, Node 24+ and Chromium.

    npm install
    npm run dev            # builds the engine, then live editing
    npm run build          # dist/ (hosting) and dist-single/ (double-click)
    npm run test:engine    # cargo tests: loudness, clipping, clicks, determinism, medley, voice pool, CPU
    npm test               # all of it, plus browser tests, file:// test, offline test
    node test/wasm-cpu.mjs # time the WebAssembly build per audio block
    V1_DIST=<folder with the V1 build> node test/pwa.mjs   # upgrade test from V1's service worker

    cd engine && cargo run --release --bin render -- ../listening      # a WAV per style
    cargo run --release --bin render -- --amb ../listening-amb         # a WAV per noise/nature sound

Adding a style: one entry in `engine/src/styles.rs` (a kit, drum grids, bass/chord patterns, a melody rule, sounds from
`engine/src/patches.rs`), then `cargo run --release --bin render -- --calib` to set its `trim`.

## Website deployment

[GitHub Pages](https://siroart.github.io/Focus-Sounds/) serves the website for free. The workflow in
`.github/workflows/pages.yml` installs Rust, builds the engine and the site, and publishes `dist/` whenever `main`
changes. The repository's **Settings → Pages** source is **GitHub Actions**.

## Licence

This project is licensed under **AGPL-3.0-or-later**; the complete licence is in [LICENSE](LICENSE). V1 was built
on [Strudel](https://strudel.cc/), which is AGPL; V2 does not use Strudel code but keeps the same licence. The
published site links to this repository, making the corresponding source available to its users.

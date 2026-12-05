# Focus Sounds

Static website that makes noise, nature sounds and endless music **on your computer**, to cover
colleagues' calls while you work. No streams, no audio files, no requests to other sites.

## Use it

    ./start.sh                      # opens it in a Chromium window

or double-click `dist-single/index.html`. To host it, upload the folder `dist/` to any static host.

- **Scenes** (top row) are one-click set-ups. "Block out calls" is the one for noisy colleagues.
- **Voice Masker** is noise shaped to the speech range; it hides talking better than music does.
- **Music**: pick a style, or turn on **Medley** to move through the ticked styles in related keys.
- **New variation** composes another piece. **Save** keeps one you like.
- **Beat pad** replaces the drums with your own. **Strudel code** shows what is playing; edit and run it.
- Fully usable from the keyboard: press **H** for the list. Space play/pause, 1-8 scenes, J/K style, arrows volume.

Open it once and click something: browsers only allow sound after a click.

## Develop

    npm install
    npm run dev       # live editing
    npm run build     # dist/ (hosting) and dist-single/ (double-click)
    npm test          # noise check, per-genre audio render check, browser UI test

The UI test needs `/usr/bin/chromium`. `node test/harness.mjs --wav` also writes sample WAVs (every style and
a few medley changes) to `listening/`, plus a WAV and a
spectrogram per genre to `test/out/`.

- `src/engine/` composition engine, medley conductor, noise generator
- `src/genres/` one file per family; `CONTRACT.md` says how to add one
- `src/ui/`, `src/main.js` interface

## Licence

Built on [Strudel](https://strudel.cc) (AGPL-3.0-or-later), so this project is AGPL-3.0-or-later.
If you publish the site, publish its source too and link it from the page.

All music is generated; the game-style genres imitate a style, not any existing tune.

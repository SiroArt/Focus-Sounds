# Focus Sounds

**[Open Focus Sounds](https://siroart.github.io/Focus-Sounds/)** · [Source code](https://github.com/SiroArt/Focus-Sounds)

Static website that makes noise, nature sounds and endless music **on your computer**, to cover
colleagues' calls while you work. No streams, no audio files, no requests to other sites.
Built with HTML, CSS, JavaScript, Web Audio and [Strudel](https://strudel.cc/).

## Use it

    ./start.sh                      # opens it in a Chromium window

or double-click `dist-single/index.html`. To host it, upload the folder `dist/` to any static host.

- **Scenes** (top row) are one-click set-ups. "Block out calls" is the one for noisy colleagues.
- **Voice Masker** is noise shaped to the speech range; it hides talking better than music does.
- **Music**: pick a style, or turn on **Medley** to move through the ticked styles in related keys.
- **New variation** composes another piece. **Save** keeps one you like.
- **Beat pad** replaces the drums with your own. **Strudel code** shows what is playing; edit and run it.
- Fully usable from the keyboard: press **H** for the list. Space play/pause, 1-8 scenes, J/K style, arrows volume.

**Install / offline:** the hosted page is a PWA. Use the browser's "Install" button (address bar or menu); after the first
visit it starts without network, too. The version (`v1.1.0`) is shown bottom right: if it is not the latest, reload with
Ctrl+Shift+R. The double-click file `dist-single/index.html` has no offline cache (it needs none).

Open it once and click something: browsers only allow sound after a click.

## Develop

    npm install
    npm run dev       # live editing
    npm run build     # dist/ (hosting) and dist-single/ (double-click)
    npm test          # noise check, per-genre audio render check, browser UI test, stall test, transition sweep, offline/PWA test

The UI test needs `/usr/bin/chromium`. `node test/harness.mjs --wav` also writes sample WAVs (every style and
a few medley changes) to `listening/`, plus a WAV and a
spectrogram per genre to `test/out/`.

- `src/engine/` composition engine, medley conductor, noise generator
- `src/genres/` one file per family; `CONTRACT.md` says how to add one
- `src/ui/`, `src/main.js` interface

## Website deployment

[GitHub Pages](https://siroart.github.io/Focus-Sounds/) serves the website for free. The workflow in
`.github/workflows/pages.yml` builds `dist/` and publishes it whenever `main` changes. To deploy a
change, commit it and run `git push origin main`. No build output or hosting credentials need to be
committed; GitHub Actions handles both. The repository's **Settings → Pages** source is **GitHub Actions**.

## Licence

Built on [Strudel](https://strudel.cc/) ([source and licence](https://codeberg.org/uzu/strudel)),
which is free/open-source software under **AGPL-3.0-or-later**. This project is therefore also
licensed under **AGPL-3.0-or-later**; the complete licence is in [LICENSE](LICENSE).

The published site links to this repository, making the corresponding source available to its users.
When distributing modified versions, retain the licence and copyright notices, state the changes and
their dates, and provide the modified source under the same licence. See the
[Strudel integration guidance](https://strudel.cc/technical-manual/project-start/) and the licence
for the exact terms.

All music is generated; the game-style genres imitate a style, not any existing tune.

# Focus Sounds: notes (V2, 2026-12-16)

Static website with noise, nature sounds and generated music, to cover colleagues' team calls.
V2 = engine rewritten in Rust (WebAssembly in an AudioWorklet). V1 (Strudel) lives on branch `v1`, tag `v1.1.1`.

## What changed from V1

- All sound is made in Rust on the audio thread. The main thread can stall (tab hidden, page busy) and the music
  does not drop notes any more; V1's "scheduler lookahead" patch and worker-rendered noise loops are gone.
- Noise and nature are synthesised live, endless, no loops and no loop seams (V1 used 7-47 s buffers).
- Pieces are deterministic from a seed; saved pieces store seed, key, mode, tempo.
- The music is composed by rules in Rust (`engine/src/styles.rs` + `compose.rs`), not by hand-written Strudel code.
  **The 33 styles are therefore new compositions in the old styles' spirit, not the same tunes.**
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
- 2.0.2: the first event of every bar (downbeat kick, bass root, first chord note) used to be dropped whenever the bar
  rolled over with a hair of beat left over; `tests/engine.rs::every_note_of_every_bar_is_played` counts what is
  triggered against what `gen_bar` made. Chord degrees that would come out diminished in a mode (Lydian IV, Dorian vi,
  Mixolydian iii and v, Phrygian v) are swapped for the mode's own chord (`theory::mode_degree`); classical styles in
  minor get a major V and the leading tone in the melody over it; "related keys" no longer treats a minor third up as
  the relative key unless the mode flips. Melody: beats and long notes sit on chord tones; every section bends its
  rhythm; sparse styles place their notes per section; arp lines in `extra` are reversed or rotated per section.
  The delay time glides (50 ms) instead of jumping. `cargo run --release --example similar` shows how alike variants are.
- 2.0.4: every style has a melody layer, and it is a layer behind the others: notes stay in MIDI 55-81, the engine plays
  it quieter (`MELODY_GAIN`), darker (`MELODY_BRIGHT`, `MELODY_LPF`, `Voice::soften`). The random bell pings of Lo-Fi
  (`Hits::Bells`) are gone. `cargo run --release --example melody_bright` solos the melody and prints its share of
  energy above 2 kHz (mean over styles fell from about 40% to 31%).
- 2.0.5: the melody comes and goes (`Engine::melody_pass`): a fresh start or a style picked by hand begins one pass without
  melody; after that it is out for 2-4 passes (a pass = one run through a section; a section plays twice) and in for
  2-8 passes, at random. Baroque's chords were written with the octave unit in semitones (-12 octaves = silent) and its
  bass sat at 20 Hz; both fixed. The levelling now also works when the music is quiet (threshold) and may lift up to 2.6x.
- 2.1.0: hand-overs instead of bridges. A section plays two clean passes, then one more section of the same length
  (`Section::with_morph`, `Morph`) in which the next style's layers take over in this section's key and chords, one at a
  time: extra, melody (on a phrase line), chords, bass, drums last. The last chord is the next key's V where it also
  belongs to this key, else this key's V. The tempo glides (smoothstep; double or half time steps on arrival) and the
  level trim glides too. Styles with different meters cannot overlap: the lead lines thin out, then the next style
  starts as itself. Clicking a style or Variation still switches at the next bar. New variants keep 70% of the old
  motif and one rhythm (a thread through the variants). `cargo run --release --example morph_wav -- house lofi out.wav`
  renders a hand-over and prints where it starts and arrives; `arc_level` checks that the levelling does not flatten the
  melody arc. In medley a style now lasts 24 bars, about half of them hand-over.
- 2.1.1: Cartoon Collectathon is back to V1's manner (late-90s cartoon platformer, Banjo-Kazooie-like): swung 12-step grid,
  tuba oom-pah on one and three with a half-step walk into the next chord, clarinet "pah" after the beat, banjo rolls
  (from energy 0.15), the tune passed to the next instrument every pass (kazoo and clarinet an octave down, marimba, steel
  drum, flute), swung pickups that slide up by a half step, a borrowed V7 of the next chord once per phrase, and the mode
  picks the "world" (phrygian dominant = desert toms, harmonic minor = spooky woodblock; major/mixolydian = pastoral,
  tropical or snowy sleigh bells). `Style::toon` and `Style::leads` carry this. Still missing from V1: organ lead and
  organ pah for the spooky world, glockenspiel for the snowy world, the mallets layer, per-world band order.
  Styles with different step grids (16 vs 12) do not overlap in a hand-over.
- 2.2.0: new page design ("Rail", graphite), from `~/Projects/Focus-Sounds-Mockups/c/HANDOFF.md`: pinned top bar with the
  style, info chips and Pause; a rail with scenes (keys 1-8), the timer and the footer; one panel for playback, tuning and
  mix; tabs for Styles / Sounds / Beat pad / Saved (`web/ui/tabs.js`). Rules kept by `test/layout.mjs`: Space always plays or
  pauses and never scrolls (from a button, tab, tick box, slider, fold or the page; the search field keeps its spaces; tick
  boxes and folds give up the focus after a click, keyup of Space is swallowed for Firefox); all tab panels share one grid
  cell so nothing jumps when a tab or group is chosen (search results fill the same cell). Dark only. The engine was not touched.
  Differences from the mockup: all five layers are shown (drums, bass, chords, lead, extra), Beat pad has seven rows.
- The engine is AGPL-3.0-or-later like the rest.

## Test helpers outside the repo

- `V1_DIST=<folder>` for `test/pwa.mjs`: a build of V1 (`git worktree add ../fs-v1-build v1 && cd ../fs-v1-build && npm ci && npx vite build`).
- `test/nowasm.mjs` starts Chromium with WebAssembly switched off and expects the "cannot start here" message.
- If Edge shows nothing on a work PC: Edge's "Enhance your security on the web" can turn the JIT off for unfamiliar sites;
  add the site as an exception under Settings → Privacy → Enhance your security.
- 2.3.0: light mode removed (engine, button, Z key; engine parameter 5 stays unused so the other numbers keep theirs; an old save's
  `light` flag is ignored). Cartoon Collectathon: the steel drum is replaced by a music box and a jingle in the lead rotation
  (six leads now, so the order of leads differs for every seed). Internal: the layer mix is one table (`LAYER_MIX`), `render` lost two
  helpers, and `web/app.js` is split into panel modules under `web/ui/` (topbar, rail, help, playback, styles, sounds, pad, saved).
  Refactor guards: `engine/examples/golden.rs` + `golden.txt` (bit-exact engine output) and `test/domdump.mjs` (page DOM). See `REFACTOR.md`.
- 2.4.0: three style changes, all unheard by ear. New **Storybook Island** (game, beta; one steady 12-step groove, pizzicato
  bass, bongos, ukulele strum, ocarina tune an octave apart on alternate passes, sparse marimba; major only) and **Christmas Eve**
  (pop, beta; sleigh bells, harp arpeggios, choir pad, music-box / chimes / horn tune, carol-like chords). **Jump & Run** reworked:
  own kit without the square kick/tom (their fast pitch drop sounded like "pew pew"), soft pulse-brass leads handed round,
  octave-hopping bass, dull offbeat stabs, soft low pluck. Neon Grid and Grid Strings are out of beta. More than 32 styles:
  the medley mask is 64 bits (`fs_cmd` 4: low word in b, high word in c). New styles sit at the end of `STYLES`.
- 2.4.1: Lo-Fi's melody was inaudible (13 dB under the mix, 22%: a plain triangle pluck under keys, sub and drums). It has its
  own `LOFI_PLUCK` (FM body, longer ring, a bit lower register); melody now 53% of the mix, still dark (15% above 2 kHz).
  Lo-Fi's `trim` stays 1.45 on purpose: the engine starts its levelling from style 0's trim, so changing it shifts every
  style's golden hash. Golden changed only in the lofi seed lines and the medley.
- 2.4.2: Instrument tunings made by ear in the Focus Sounds Lab, baked in as own patches (the shared ones are untouched):
  Lo-Fi gets `LOFI_SUB` and `LOFI_EP`, 8-Bit gets `CHIP_ARP` and `CHIP_LEAD`. Golden changed only in the lofi and chip8 lines
  and the medley. The Lab itself is a separate project and is not part of this repo.
- 2.4.3: more Lab tunings baked in as own patches (values copied from the Lab's saves, golden hashes checked identical to the Lab
  branch): Lo-Fi (`LOFI_SUB`, `LOFI_EP` re-baked from the originals with all 30 values, `LOFI_PLUCK` retuned: slower attack,
  melody now 33% of the mix), 8-Bit (`CHIP_ARP`, `CHIP_LEAD`, and its own drums `CHIP8_KICK`, `CHIP8_SNARE` in `KIT_CHIP8`;
  `KIT_CHIP` is no longer used), 16-Bit (`BIT16_BASS`, `BIT16_KEYS`), Kart (`KART_BASS`, `KART_CLAV`, `KART_BRASS`). Trims were left as the Lab
  had them. Golden changed only in these four styles, two lofi seed lines and the medley.
- 2.4.4: Neon Grid reworked after the owner heard its lead "stuck" (one 4-bar phrase looped 20+ bars, often two notes a bar on
  one pitch, and could cross into the next variant unchanged). New `MelKind::Song` (Neon Grid only): A A' B end phrases that
  climb to a high point, end open then closed, and take a new variation every pass; a hand-over gives it the live pass (the
  morph copies held a stale one); a new variant keeps 40% of the old tune instead of 70%. The staccato 1/8 arp became held
  notes (`NEON_ARP`), the even-eighth sub a warm Lo-Fi-like one with syncopated patterns (`NEON_SUB`), lead `NEON_LEAD`, trim
  1.31 -> 1.25. Golden changed only in neon-grid. Also: system media controls (from 2.4.3+) and the SEO page tags.

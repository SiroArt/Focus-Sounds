# Agent guide: adding instruments, styles and sounds to Focus Sounds

Read this before you change anything under `engine/src/`. It says what the project is for, which rules came out of
listening to it, and a recipe for each kind of change. Files, commands and functions named here exist; if one has
moved, fix this guide in the same commit.

## 1. What this is, and how it got here

**Purpose.** A static page that covers colleagues' phone calls while someone works: noise, nature sounds, a voice
masker and endless generated music. Everything is made in the browser. No audio files, no streams, no requests to
other sites, no tracking. Licence AGPL-3.0-or-later. Do not add a dependency that breaks any of these.

**History.**
- V1 was JavaScript with Strudel (branch `v1`, tag `v1.1.1`). It dropped notes when the tab was busy and its looped
  noise buffers had seams.
- V2 (current) is a Rust engine compiled to WebAssembly and run inside an AudioWorklet (`engine/`). The page in `web/`
  only draws buttons and passes settings in. Noise and nature are synthesised live and endless. Music is **composed
  by rules from data**: a style is a table (`engine/src/styles.rs`), instruments are tables of numbers
  (`engine/src/patches.rs`), `engine/src/compose.rs` turns style + seed + chord plan into the notes of one bar.
  The same seed always gives the same bar.
- The styles in V2 are new compositions in the spirit of the V1 ones, not the same tunes.

**The idea behind the music.** The medley is inspired by a pianist who improvises medleys on the fly, flowing from
one tune and style into the next (the project owner named them "Sanga Noona"; the spelling is from speech-to-text
and not confirmed, so do not search for or quote it as fact). So the music should feel improvised and connected:
natural chords and keys, hand-overs instead of cuts, piano-like voicing is welcome. It must never feel like separate
loops that stop and start.

## 2. Rules that came from listening (do not break them; each has a check)

These are the owner's stated tastes, found over several rounds of listening.

| Rule | Where it is enforced / how to check |
|---|---|
| Every style has a melody layer, but soft and low. Notes stay in MIDI 55-81: `compose.rs` clamps a style's `lo`/`hi` to that range (`MELODY_TOP`), so a style may say `hi: 88` and still play at most 81. | `cargo test`: `every_style_has_a_soft_melody_in_the_middle_register`. `cargo run --release --example melody_bright` prints the share of melody energy above 2 kHz. |
| The melody is a layer *behind* the rest: quieter, darker (`LAYER_MIX` in `engine.rs`, `Voice::soften`). | `melody_bright`; keep it clearly under the rest in every style. |
| No glassy, bright random pings (the old Neon Grid melody and Lo-Fi bells were disliked). Do not add new melody voices from `GLASS` or `BELL` (a few older styles still have them: italo-disco, techno, village; the engine darkens and clamps them, but treat them as suspect when the owner says something is bright). | By ear; `melody_bright`. |
| The melody comes and goes in whole passes, so the music seems to develop (`Engine::melody_pass`). | `cargo test`: `the_melody_comes_and_goes_in_whole_passes`. |
| Changes between styles are **hand-overs**: layers of the next style take over one at a time, in the old key and chords. Drums and bass never drop out. A pause or a bridge that stops the music was disliked. | `a_handover_pass_stays_in_key_and_never_loses_drums_or_bass`, `every_pair_of_styles_glides_in_small_tempo_steps`. `cargo run --release --example morph_wav -- <styleA> <styleB> out.wav` renders one. |
| Variants of one style must not sound alike, but keep a thread (a new variant keeps most of the motif and one rhythm). | `cargo run --release --example similar`. |
| Chords must be natural for the mode (no accidental diminished chords; classical styles in minor use a major V). | `chord_progressions_use_natural_chords`; the private `mode_degree` in `theory.rs`. |
| Drum fills are rare and soft. Nothing may be triggered twice at one instant (the old "triple drum"). | `fill_bars_have_no_stacked_hits`, `every_note_of_every_bar_is_played`. |
| **Reset never touches noise or nature volumes.** | `test/ui.mjs`. |
| Nature sounds carry no noise bed (the owner mixes noise in separately). Wind must not sound like a noise type. | By ear; hints in `engine/src/ambience.rs`. |
| Every style sits at about the same loudness, and no clicks, NaNs or clipping. | `every_style_is_clean_and_in_the_loudness_window`. |

Process rules:
- **Nobody has verified the sound by ear except the owner.** Tests prove loudness, clicks, register and structure, not
  taste. Never write "sounds good". Say what you measured and hand over WAVs (section 5, step 9) with timestamps of
  what to listen to.
- No long soak tests (no 45-minute runs). Use short, targeted checks and the normal test suite.
- Liked so far: a soft music box and a short jingle as leads. The celesta was "good but not wintery"; a winter
  scene is still an open idea (`REFACTOR.md`).
- Desktop first, plain "almost uninteresting" look, full keyboard control.

## 3. Map of the code

    engine/src/synth.rs     Patch (melodic voice), Perc (drum voice), Osc enum, Voice::render (the hot path)
    engine/src/patches.rs   the instrument library: patch! / perc! macros, KIT_* drum kits
    engine/src/styles.rs    the STYLES table, GROUPS, chord progressions, melody rhythm templates
    engine/src/compose.rs   Section::new, gen_bar: style + seed + chords -> events of one bar (pure)
    engine/src/theory.rs    modes, chords, voice leading
    engine/src/engine.rs    the player: sections, hand-overs (morph), medley, layer mix, levelling, limiter
    engine/src/ambience.rs  noise and nature sounds (synthesised live)
    engine/src/api.rs       C ABI for the worklet; `build_meta` sends the style list to the page as JSON
    engine/tests/engine.rs  offline tests;   engine/examples/*.rs  measuring tools
    web/                    the page; styles and groups come from the engine's meta JSON

The page builds its style list from the engine (`fs_meta_ptr`), so **a new style needs no JavaScript** unless it
adds a group or the medley mask outgrows its width (see 4.4).

## 4. Recipes

Always work on a branch. `npm run build` compiles the engine to `web/engine.wasm` (not tracked) and builds the page.

### 4.1 A new instrument (patch) or drum sound (perc)
Data only, in `engine/src/patches.rs`.
- `patch!(NAME { field: value, ... })` starts from the defaults `P` in `synth.rs`; `perc!` starts from `D`.
- Patch: `osc` (Sine, Tri, Saw, Square, Pulse, Super = detuned stack, Fm, Organ, Noise), envelope `a d s r` in seconds
  (`s` is a level 0-1), `lpf`/`hpf` in Hz (0 = off), `lpenv` filter envelope in octaves with `lpdec` seconds,
  `pen`/`pdec` pitch envelope, `vib` vibrato depth, FM: `fm` index, `fmr` ratio, `fmdec`; `det` detune, `pw` pulse
  width, `gain`, `rev`/`dly` sends, `pan`.
- Perc: a pitched tone (`f0`, `drop`, `pdec`, `tone`, `tdec`, `sq` = square) plus filtered noise (`noise`, `ndec`,
  `hp`, `lp`, `bp`), `bursts` for claps/tambourine, `gain`, `rev`, `pan`.
- Pick a family comment block (pads, keys, plucks, leads, basses, percussion) and keep the line style.
- Give melody voices a soft attack and a low `lpf`; the engine darkens them further, but a bright patch still fights
  rule 2. `gain` is relative to its family; the style `trim` evens out the total.
- **Self-check:** an unused patch changes nothing, so the golden check (4.7) must print no difference.

### 4.2 A new drum kit
A `Kit` has exactly ten rows in the fixed order of `ROW_NAMES`: kick, snare, clap, hat, open hat, rim, tom, shaker,
ride, perc. Rows of a drum grid use the same order. Copy the closest `KIT_*` and swap rows; reuse existing percs
where you can. The beat pad on the page uses these rows too.

### 4.3 Using an instrument in a style
Open the `Style` struct in `styles.rs` (`..BASE` fills what you leave out).
- `drums`: a list of grids (variants), each ten strings of `steps` cells (one cell per step; 16 or 12). `x` loud, `o` soft, `.` rest,
  `-` hold. Empty string `NONE` = row unused. Several grids give variation between sections.
- `bass`: `Bass::Pat(patch, patterns, octave_shift)` with digits 1 root, 5 fifth, 3 third, 7 seventh, 8 octave,
  `a` approach note; or `Bass::Walk(patch)` for a walking bass.
- `chords`: `Hits::Pat(patch, patterns, octave_shift, strum)`: `x` full chord, `o` soft chord, digits 1-5 single chord
  tones. `Hits::Drone(patch)` for a drone. `extra` is the fifth layer (pads, arps, stabs).
- `melody`: `Mel { kind, patch, rhythms, lo, hi, rest, hold }` with `kind` Motif (a short motif per section), Run
  (running lines) or Sparse (few notes placed per section). Every style needs one. Set `lo`/`hi` for the register you want; the composer clamps them to 55-81 (and keeps a span of at least 14 semitones), so do not "fix" existing larger values.
  Do not use `Hits::Bells` as a melody (random pings, disliked); no current style uses it.
- `modes`, `major`/`minor` (lists of progressions as 0-based scale degrees, one chord per bar), `chord_size`
  (3 triad, 4 seventh, 5 ninth), `chord_center`, `bpm` range, `bars`, `swing`, `human`, `fill`.
- `toon: true` + `leads` is the cartoon-platformer manner (tune passed around the band each pass, swung pickups, a
  borrowed V7). Styles on a 12-step grid and styles on a 16-step grid cannot overlap in a hand-over; the engine
  handles that, just do not assume otherwise.
- `trim` is the loudness correction. Measure it, do not guess: `cd engine && cargo run --release --bin render -- --calib`
  prints each style's RMS with the levelling off; scale `trim` until it is about 0.095, repeat once.

### 4.4 A new style (checklist: what else has to change)
1. Add a `Style` entry in `styles.rs` and write a one-line `blurb`. **Append it at the end of `STYLES`** (the page groups
   by the `group` field, not by position, so it still shows under its group). Reason: `Section::new` seeds its random
   numbers with the style's *index* (`mix(seed, 77 + style)` in `compose.rs`), and saved pieces are stored as seed +
   key + tempo + style id. Inserting a style in the middle changes the music of every later style for every seed,
   including users' saved pieces. If an index shift is unavoidable, say so loudly in the commit and the release notes.
2. **Update the count in all places.** The array length `STYLES: [Style; N]`, the doc comment at the top of
   `styles.rs`, `README.md` ("N styles"), and the two hard-coded numbers in
   `engine/tests/engine.rs::meta_lists_every_style`. Grep for the old number; do not trust this list.
3. **Golden:** `engine/examples/golden.rs` also picks some styles by index (`[0, 9, 17, 21]`), and every new style
   adds its own line. Appending keeps the old lines identical; regenerate in its own commit (4.7).
4. **Medley mask width.** The set of styles in the medley is a bitmask, and it is **32 bits on `main`**: `Engine::mask`
   (`u32`, default `u32::MAX >> 1`, which only covers style indices 0-30), `fs_cmd` command 4 in `api.rs` (one word),
   `medleyMask()` in `web/app.js` and its call sites, and the `set_medley` calls in `engine/examples/golden.rs` and
   `engine/tests/engine.rs`. So the 32nd style needs a changed default, and a 33rd needs a wider mask. Widening
   it touches all of those at once (a branch may already have done so: `git grep -n "set_medley\|medleyMask"` and read
   the types before you assume a width).
5. Check the page: the search box, the groups and the medley presets use the meta JSON, so they pick the new style
   up. If you add a group, update `GROUPS` and look at `presetFor` in `web/app.js` (it ranks groups by neighbour).
6. Add a line to `NOTES.md` and bump the version as described in `REFACTOR.md` ("Release") when it ships.

### 4.5 A new nature / noise sound
`engine/src/ambience.rs`: `IDS`, `NAMES`, `HINTS`, `CAL` and `COUNT` must stay the same length, and the generator needs
a branch. The count `12` is repeated by hand elsewhere, so also change:
- `fs_set` in `api.rs`: the arm `10..=21` (ten plus the count, minus one);
- `build_meta` in `api.rs`: sounds before index 5 are shown as "Noise", the rest as "Nature" (`i < 5`), so a new noise
  type goes before index 5 and that boundary moves, a new nature sound goes at the end;
- `engine/examples/golden.rs` and `engine/examples/bench.rs`: both loop `0..12`.
The page reads `PARAM.ambience + i` from the meta list. Follow the rules in section 2 (no noise bed, no loops, no seams).
`CAL` brings each source to its nominal loudness; its comment mentions a `calibrate` test that no longer exists, so
measure the new sound's RMS against a neighbour and say how you set `CAL`. `every_ambience_sound_is_steady_and_clean`
checks steadiness and cleanliness.

### 4.6 A new synthesis ability (new `Osc`, new `Patch`/`Perc` field)
This touches the audio hot path in `synth.rs` (`Voice::render`, run for every voice, every sample).
- Give the new field a default in `P` / `D` that leaves **every existing patch bit-exact**.
- No allocation, no locks, no `println!` on that path.
- Run the golden check (4.7) and `cargo run --release --example bench`; the engine must stay a few percent of the
  2.67 ms block budget (the `cpu_budget` test and `node test/wasm-cpu.mjs` check this in the real wasm build).
- Perc voices with only noise or only tone once never ended and saturated the voice pool; make sure new sounds end.

### 4.7 The safety nets
- **Golden hashes:** `cd engine && cargo run --release --example golden | diff - examples/golden.txt`. Refactors and
  data-only additions must print **no difference**. When the sound changes on purpose, regenerate `golden.txt` **in
  its own commit** and write which lines changed and why. Never refresh it inside another change.
- **Composer:** anything in `compose.rs` must keep the **order of random calls**, or every seed changes. Changing a
  seed's output is allowed only deliberately, with the golden commit above.
- **Engine tests:** `cd engine && cargo test --release` (about 20 s). **Everything:** `npm test`.
- `node test/wasm-cpu.mjs` runs the real wasm build under a CPU budget.

## 5. Working order for a new style or instrument

1. `git fetch`, read `NOTES.md` and `REFACTOR.md`, and check the open branches (`git branch -a`): another change may
   already touch `styles.rs` or `patches.rs` and move the style count or the mask width.
2. Decide which recipe in section 4 applies. Write down what each rule in section 2 means for this change.
3. Add patches/percs first (4.1). Golden must still be empty.
4. Add the style (4.3, 4.4). Start the melody from `R_EASY`, `R_SLOW` or another template in `styles.rs` rather than
   inventing a rhythm.
5. `cargo test --release` fix what fails (count asserts, register, loudness).
6. `render --calib` and set `trim`.
7. `cargo run --release --example melody_bright`, `similar`, and `phrases -- 0.45` for the new style.
8. Hand-over check against two or three neighbours with `morph_wav`.
9. `cargo run --release --bin render -- ../listening <style-id>` writes a WAV (the folder is git-ignored). Report
   what you measured and **which timestamps** the owner should listen to. Do not call it good.
10. Regenerate golden in its own commit, then `npm test`.
11. Update the documentation (this file if a rule or recipe changed, `NOTES.md` for the release line).

## 6. Things not to do
- Do not push `main` to release: pushing updates the live site. A release bumps the version in `package.json`,
  `engine/Cargo.toml`, `engine/Cargo.lock` and the README line that shows it (`test/pwa.mjs` compares them).
- Do not add network access, external fonts, analytics or audio files.
- Do not reintroduce the Strudel editor, the debug panel or light mode (removed on purpose).
- Do not reuse engine parameter id 5 (kept free so the other ids keep their numbers).
- Do not "fix" a tune's character in `compose.rs` for one style; if one style needs a rule, put it in `Style` data
  (like `toon`) so the others stay bit-exact.

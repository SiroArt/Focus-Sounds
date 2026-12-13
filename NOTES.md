# Focus Sounds: notes (2026-12-05)

Static website with noise, nature sounds and generated music, to cover colleagues' team calls.

## Use it

- Open: `./start.sh`, or double-click `dist-single/index.html`. No server needed.
- Space starts and stops, **I/O** change softness, **1** is "Block out calls", **H** lists all keys.
- Sample recordings: `listening/` (one per style, plus three medley changes).

## What you asked for

- Noise for work, so you don't hear colleagues
- Beats made with Strudel, on a static website
- Generated on the computer: no streams, no big files
- Different genres, variation, interactive, endless medleys
- Classical, electro, drum and bass, retrowave, 8-bit, 16-bit, game-inspired
- Ocean and nature sounds
- Desktop first, phone is an afterthought
- Simple, serious, almost uninteresting look
- Keyboard controls
- Keep improving without calling you

## What is there

- **29 styles:** lo-fi, ambient; baroque, sonatina, nocturne; jazz trio, Celtic jig, dub reggae;
  bossa nova, salsa; eurodance, Italo disco, modern pop, city pop; electro, house, techno, drum and bass;
  retrowave, outrun; post-rock, indie rock; cartoon collectathon (Banjo-Kazooie manner), 8-bit, 16-bit,
  adventure, village, jump and run, kart. All tunes are original; no game audio is used.
- **Medley:** related keys; keeps, doubles or halves the tempo, otherwise a two-bar chords-only bridge.
- **Noise and nature:** voice masker, pink, brown, white, fan, ocean, rain, stream, wind, birds, fire, crickets.
- **Interaction:** scenes, beat pad, code view and editor, saved pieces, focus timer.

## Not checked: needs your ears

Nobody has heard it. Tests cover loudness, clipping, spectrograms, tempo changes and controls.

- [ ] Does the voice masker really cover your colleagues?
- [ ] Low rumble in drum and bass?
- [ ] 8-bit and jump-and-run leads: long notes fade quickly
- [ ] Medley bridges are a bit quieter than the rest
- [ ] Which styles grate?

## Open

- Classical styles still have some awkward intervals and parallel fifths
- After a long time in your own code, going back to autopilot may play up to a bar of another section first

## Changed after your feedback

- Smoother changes: old music fades and darkens over its last bars, the new one opens up; bridged changes glide in tempo
- Reset button next to Pause (key 0): music sliders, layers and drums back to normal; noise and nature are not touched
- Ambience loops stop completely at 0 % "All ambience" (music and timer keep running)
- Start timer button sits under the number fields
- Beat pad: clearing it no longer silences the drums
- 45-minute hidden-tab test: never silent, no stalls, memory flat

- Timer: G starts, pauses and resumes; L resets to the set time
- Softness slider (I / O, default 30 %): takes the edge off high notes, music only
- Drums button goes off while the beat pad plays and returns to how it was

- Fireplace and night crickets have no noise underneath any more; mix a noise in yourself
- Wind has gusts and a moving, whistling pitch
- Timer end: stops at 00:00, sound stops (switch off with the checkbox), chime, window title "Time is up";
  desktop notification only if the browser allows it. Start break keeps quiet, the next focus brings sound back

## Good to know

- Scheduler lookahead: Strudel drops a whole query ("skip query: too late") if the page stalls for more than ~0.2 s,
  which sounds like a few seconds of missing music. `vite.config.js` patches Strudel's clock so the window is
  `schedulerOverlap` (default 0.9 s, debug panel "Scheduler lookahead") instead of 0.1 s. `schedulerLatency` does not help.
  Cost: layer, energy and tempo changes are heard up to ~1 s later. `test/stall.mjs` (part of `npm test`) injects 600 ms stalls
  and expects 0 drops. `test/bridge.mjs` sweeps medley changes for gaps >= 0.25 s (needs a hooks build; default = known seeds, `node test/bridge.mjs 17 200` = full sweep, ~17 min).

- Strudel is AGPL-3.0: if you publish the site, publish the source too.
- Develop: `npm run dev`, `npm run build`, `npm test`. See `README.md` and `src/genres/CONTRACT.md`.
- Local git only, nothing pushed.

## Medley selection

- Each group heading has a tick box for the whole group (half-ticked if only some styles are on)
- Turning Medley on picks a default from the current style: its group and the groups next to it. "Similar to current style" resets to that. Once you tick anything yourself, the choice is kept
- Styles played in the last eight sections wait their turn, so every ticked style comes up

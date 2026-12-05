# Writing a genre

Each file in `src/genres/` default-exports an array of genre objects. See `focus.js` for the reference.

```js
{
  id: 'kebab-id',            // unique
  name: 'Shown in the UI',
  group: one of GROUPS in ./groups.js,
  blurb: 'one short line',
  bpm: [lo, hi],
  modes: ['major', ...],     // keys of MODES in engine/theory.js
  progressions: { major: [[0,4,5,3], ...], minor: [...] },  // 0-based scale degrees, one chord per bar; one entry per mode in `modes`
  chordSize: 3 | 4 | 5,      // optional
  chordCenter: 60,           // optional, MIDI center of chord voicing
  beatsPerBar: 4,            // optional (3 for a waltz; then grids/patterns use 12 or 6 steps)
  bars: 8,                   // optional section length
  trim: 1,                   // loudness calibration, set by the test harness numbers
  build(ctx) { return { drums, bass, chords, melody, extra } }  // each: Strudel code string or null
}
```

- `ctx` = { rng, keyPc, mode, bpm, energy (0..1), bars, chords:[{degree, degrees, root (MIDI), notes[] (MIDI)}] }.
- Use the helpers in `engine/compose.js`. One cycle = one bar.
- All randomness comes from `ctx.rng` (never Math.random): same seed must give the same music.
- `energy` should audibly change density/brightness/drums.
- A seed should vary things: several drum grids, bass patterns, sounds, arrangements to `rng.pick` from.
- Code strings may use only: stack, note, s, silence, sine, saw, tri, square, perlin, rand and methods on patterns.
  Sounds: sine, triangle, square, sawtooth, supersaw, pulse, sbd, white, pink, brown. NO samples, NO soundfonts, nothing fetched.
  Params known to work: gain, velocity, attack, decay, sustain, release, lpf, lpq, lpenv, lpattack, lpdecay, hpf, bpf, bpq,
  penv, pattack, pdecay, vib, vibmod, fmi, fmh, room, roomsize, delay, delaytime, delayfeedback, pan, crush, shape, distort.
- Do NOT use .postgain, .orbit or .cps (the engine owns them).
- Gain-like values in double quotes are mini notation. For continuous signals pass code like `.lpf(sine.range(400,1200).slow(8))`.
- Compose original material in the style. Never reproduce melodies from existing games or songs.
- Listening goal: background music for concentration. No harsh highs, no piercing leads, nothing startling.

## Testing your file

Build into your own folder so parallel work does not collide, then test only your genres:

    NAME=yourfamily
    npx vite build --outDir /tmp/fs-dist-$NAME --emptyOutDir >/dev/null && \
      DIST=$(realpath --relative-to=. /tmp/fs-dist-$NAME) node test/harness.mjs --wav id1 id2

Must print PASS: no errors, peak <= 0.95, RMS 0.075–0.115 for every seed (set `trim`, 0.3–3, or fix the mix).
`--wav` also writes `test/out/<id>.wav` and a spectrogram `test/out/<id>.png` — look at the PNG:
there should be clear low end, and energy above 10 kHz should be weak.
The build includes every file in src/genres/, so if the build fails in someone else's half-written file, wait and retry.
Edit only your own genre file. Do not commit.

## More notes

- Also known to work: pw (pulse width), fmdecay, fmsustain. `vowel("a|e|i|o|u")` only after you have confirmed it in a render.
- Set `noFill: true` for swung 12-step or 6/8 grids (the engine's drum fill is straight 16ths).
- Extra percussion helpers belong inside your genre file, not in engine/.
- Names and blurbs are generic: no trademarks, game, studio or composer names.
- The harness renders without the app's Softness filter. Keep leads soft anyway.

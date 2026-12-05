// Small music theory kit. Pitches are MIDI numbers until they become code.
export const NAMES = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'];
export const MODES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  phrygianDominant: [0, 1, 4, 5, 7, 8, 10],
};

/** MIDI number -> note name usable in Strudel ("eb3"). */
export const noteName = (m) => NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);

/** Scale degree (0-based, may be negative or >6) -> MIDI, with `base` = MIDI of degree 0. */
export function degreeToMidi(base, mode, degree) {
  const scale = MODES[mode];
  const len = scale.length;
  const oct = Math.floor(degree / len);
  return base + oct * 12 + scale[degree - oct * len];
}

/** Diatonic chord on a degree: size 3 = triad, 4 = seventh, 5 = ninth. */
export function chordDegrees(degree, size = 3) {
  return Array.from({ length: size }, (_, i) => degree + i * 2);
}

/** Move each pitch by octaves so the chord sits closest to `center` (smooth voice leading). */
export function voiceNear(midis, center) {
  return midis
    .map((m) => {
      while (m - center > 6) m -= 12;
      while (center - m > 6) m += 12;
      return m;
    })
    .sort((a, b) => a - b);
}

/**
 * Build the chord plan for a section: one chord per bar.
 * `progression` is a list of 0-based scale degrees; it repeats to fill `bars`.
 */
export function buildChords({ keyPc, mode, progression, bars, size = 3, center = 60 }) {
  const base = 48 + keyPc; // octave 3
  let prevCenter = center;
  return Array.from({ length: bars }, (_, bar) => {
    const degree = progression[bar % progression.length];
    const degrees = chordDegrees(degree, size);
    const raw = degrees.map((d) => degreeToMidi(base, mode, d));
    const voiced = voiceNear(raw, prevCenter);
    // follow the previous voicing but don't drift away from the center
    prevCenter = (voiced.reduce((a, b) => a + b, 0) / voiced.length + center) / 2;
    let root = degreeToMidi(36 + keyPc, mode, degree); // octave 2
    if (root > 47) root -= 12;
    return { degree, degrees, root, notes: voiced };
  });
}

/** Keys that sit well next to each other: fifth up/down, relative major/minor, whole step. */
export function relatedKeys(keyPc, mode) {
  const minorish = ['minor', 'dorian', 'phrygian', 'harmonicMinor'].includes(mode);
  const rel = minorish ? (keyPc + 3) % 12 : (keyPc + 9) % 12;
  return [(keyPc + 7) % 12, (keyPc + 5) % 12, rel, keyPc];
}

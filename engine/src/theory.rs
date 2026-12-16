//! Scales and chords. Pitches are MIDI numbers.
use crate::rng::Rng;

pub const MODE_NAMES: [&str; 8] = ["major", "minor", "dorian", "mixolydian", "lydian", "phrygian", "harmonic minor", "phrygian dominant"];
pub const MODES: [[i32; 7]; 8] = [
    [0, 2, 4, 5, 7, 9, 11],
    [0, 2, 3, 5, 7, 8, 10],
    [0, 2, 3, 5, 7, 9, 10],
    [0, 2, 4, 5, 7, 9, 10],
    [0, 2, 4, 6, 7, 9, 11],
    [0, 1, 3, 5, 7, 8, 10],
    [0, 2, 3, 5, 7, 8, 11],
    [0, 1, 4, 5, 7, 8, 10],
];
pub const MAJOR: u8 = 0;
pub const MINOR: u8 = 1;
pub const DORIAN: u8 = 2;
pub const MIXO: u8 = 3;
pub const LYDIAN: u8 = 4;
pub const PHRYG: u8 = 5;
pub const HARM: u8 = 6;
pub const PHRYGDOM: u8 = 7;

pub fn is_minorish(mode: u8) -> bool {
    matches!(mode, MINOR | DORIAN | PHRYG | HARM)
}

/// Scale degree (may be negative or above 6) to MIDI, `base` being degree 0.
pub fn degree_to_midi(base: i32, mode: u8, degree: i32) -> i32 {
    let scale = &MODES[mode as usize];
    let oct = degree.div_euclid(7);
    base + oct * 12 + scale[degree.rem_euclid(7) as usize]
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Chord {
    pub degree: i32,
    pub root: i32,
    pub notes: [i32; 5],
    pub n: usize,
    /// a chord borrowed from another key (a secondary dominant): the melody gives way to its notes
    pub borrowed: bool,
}

pub fn voice_near(m: i32, center: i32) -> i32 {
    let mut m = m;
    while m - center > 6 {
        m -= 12;
    }
    while center - m > 6 {
        m += 12;
    }
    m
}

/// One chord per bar, smooth voice leading. `size` 3 = triad, 4 = seventh, 5 = ninth.
pub fn build_chords(key: u8, mode: u8, progression: &[u8], bars: usize, size: usize, center: i32, out: &mut Vec<Chord>) {
    out.clear();
    let base = 48 + key as i32;
    let mut prev = center as f32;
    for bar in 0..bars {
        let degree = mode_degree(mode, progression[bar % progression.len()] as i32);
        let mut notes = [0i32; 5];
        let size = size.clamp(3, 5);
        for (i, n) in notes.iter_mut().enumerate().take(size) {
            *n = voice_near(degree_to_midi(base, mode, degree + 2 * i as i32), prev as i32);
        }
        notes[..size].sort();
        let avg = notes[..size].iter().sum::<i32>() as f32 / size as f32;
        prev = (avg + center as f32) / 2.0;
        let mut root = degree_to_midi(36 + key as i32, mode, degree);
        if root > 47 {
            root -= 12;
        }
        out.push(Chord { degree, root, notes, n: size, borrowed: false });
    }
}

/// Keys that sit well next to each other: the fifth above, the fourth above, the relative key and the same key.
/// The relative key only makes sense when the quality changes (major to minor or back); otherwise it stays put,
/// because a minor third up in the same mode is a distant key, not a relative one.
pub fn related_keys(key: u8, mode: u8, new_mode: u8) -> [u8; 4] {
    let rel = if is_minorish(mode) == is_minorish(new_mode) {
        key
    } else if is_minorish(mode) {
        (key + 3) % 12
    } else {
        (key + 9) % 12
    };
    [(key + 7) % 12, (key + 5) % 12, rel, key]
}

/// A progression is written in degrees of a major or natural-minor scale. In some modes the triad on a degree comes out
/// diminished or minor where the mode wants its bright chord; swap it for the chord that gives the mode its colour.
fn mode_degree(mode: u8, degree: i32) -> i32 {
    match (mode, degree) {
        (LYDIAN, 3) => 1,  // the IV of Lydian is a diminished chord; the II major is its sound
        (DORIAN, 5) => 3,  // vi of Dorian is diminished; IV major is the Dorian chord
        (MIXO, 2) => 6,    // iii of Mixolydian is diminished too
        (MIXO, 4) => 6,    // v of Mixolydian is minor; bVII is the Mixolydian cadence
        (PHRYGDOM, 2) | (PHRYGDOM, 4) => 1,
        (PHRYG, 4) => 1,   // v is diminished in Phrygian; bII is its sound
        _ => degree,
    }
}

pub fn hz(midi: f32) -> f32 {
    440.0 * ((midi - 69.0) / 12.0).exp2()
}

/// Nearest chord tone (any octave) to `m`, as MIDI.
pub fn nearest_chord_tone(c: &Chord, m: i32) -> i32 {
    let mut best = c.notes[0];
    let mut bd = i32::MAX;
    for i in 0..c.n {
        for o in -3..=3 {
            let cand = c.notes[i] + o * 12;
            let d = (cand - m).abs();
            if d < bd {
                bd = d;
                best = cand;
            }
        }
    }
    best
}

pub fn pick_key(rng: &mut Rng) -> u8 {
    rng.int(12) as u8
}

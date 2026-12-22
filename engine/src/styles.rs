//! The 33 styles. Each one is data: a kit, rhythm grids, sounds and a few rules the composer follows.
//! Grid strings: `x` loud, `o` soft, `.` rest, `-` hold. Bass: 1 root, 5 fifth, 3 third, 7 seventh, 8 octave, a approach.
//! Chords: `x` full chord, `o` soft chord, 1-5 single chord tone. Spaces are ignored.
use crate::patches::*;
use crate::synth::Patch;
use crate::theory::*;

pub const GROUPS: [&str; 9] = ["Focus", "Classical", "Jazz & Folk", "Latin", "Pop", "Electronic", "Retro", "Rock", "Game"];

pub type Grid = [&'static str; 10]; // kick snare clap hat ohat rim tom shaker ride perc
const NONE: &str = "";

#[derive(Clone, Copy)]
pub enum Bass {
    None,
    Pat(&'static Patch, &'static [&'static str], i32),
    Walk(&'static Patch),
}
#[derive(Clone, Copy)]
pub enum Hits {
    None,
    /// patch, patterns, octave shift, strum in beats
    Pat(&'static Patch, &'static [&'static str], i32, f32),
    Drone(&'static Patch),
    /// sparse random bell tones: patch, notes per bar, low, high
    Bells(&'static Patch, f32, i32, i32),
}
#[derive(Clone, Copy)]
pub enum MelKind {
    None,
    Motif,
    Run,
    Sparse,
    /// a sung line in four-bar phrases (A A' B end) that develops from pass to pass; `rhythms`: 0..3 the A bars,
    /// 3..5 the B bar, 5..7 the phrase end
    Song,
}
#[derive(Clone, Copy)]
pub struct Mel {
    pub kind: MelKind,
    pub patch: &'static Patch,
    pub rhythms: &'static [&'static str],
    pub lo: i32,
    pub hi: i32,
    pub rest: f32,
    pub hold: f32,
}

pub struct Style {
    pub id: &'static str,
    pub name: &'static str,
    pub group: u8,
    pub blurb: &'static str,
    pub bpm: (u16, u16),
    pub modes: &'static [u8],
    pub major: &'static [&'static [u8]],
    pub minor: &'static [&'static [u8]],
    pub chord_size: u8,
    pub chord_center: i32,
    pub bpb: u8,
    pub steps: u8,
    pub bars: u8,
    pub swing: f32,
    pub trim: f32,
    pub fill: bool,
    pub kit: &'static Kit,
    pub drums: &'static [Grid],
    pub bass: Bass,
    pub chords: Hits,
    pub melody: Mel,
    pub extra: Hits,
    /// 0..1 how much of the melody/chord rhythm is humanised in time
    pub human: f32,
    /// the cartoon-platformer manner: the tune is passed around `leads`, swung pickups slide in by a half step, the
    /// drum grid is picked by the mode (a "world")
    pub toon: bool,
    pub leads: &'static [(&'static Patch, i32)],
}

const NOMEL: Mel = Mel { kind: MelKind::None, patch: &SQ_LEAD, rhythms: &[], lo: 60, hi: 84, rest: 0.0, hold: 0.9 };

const BASE: Style = Style {
    id: "",
    name: "",
    group: 0,
    blurb: "",
    bpm: (90, 100),
    modes: &[MAJOR],
    major: MAJ,
    minor: MIN,
    chord_size: 4,
    chord_center: 60,
    bpb: 4,
    steps: 16,
    bars: 8,
    swing: 0.0,
    trim: 1.0,
    fill: true,
    kit: &KIT_DEFAULT,
    drums: &[],
    bass: Bass::None,
    chords: Hits::None,
    melody: NOMEL,
    extra: Hits::None,
    human: 0.3,
    toon: false,
    leads: &[],
};

// ---------- chord progressions (0-based scale degrees, one chord per bar) ----------
const MAJ: &[&[u8]] = &[&[0, 4, 5, 3], &[1, 4, 0, 5], &[0, 5, 3, 4], &[5, 3, 0, 4], &[0, 2, 5, 4], &[3, 4, 2, 5]];
const MIN: &[&[u8]] = &[&[0, 5, 2, 6], &[0, 3, 6, 2], &[0, 6, 5, 6], &[0, 3, 4, 0], &[5, 6, 0, 0], &[0, 2, 6, 5]];
const SOFT_MAJ: &[&[u8]] = &[&[1, 4, 0, 5], &[0, 5, 1, 4], &[3, 2, 1, 0], &[0, 2, 3, 3], &[5, 1, 4, 0]];
const SOFT_MIN: &[&[u8]] = &[&[0, 3, 6, 2], &[1, 4, 0, 5], &[0, 5, 3, 4], &[5, 3, 0, 4]];
const SLOW: &[&[u8]] = &[&[0, 3, 0, 4], &[0, 5, 3, 4], &[0, 2, 3, 0], &[0, 4, 5, 2]];
const SLOWM: &[&[u8]] = &[&[0, 6, 5, 6], &[0, 5, 6, 0], &[0, 3, 0, 6], &[0, 2, 3, 6]];
const TWO: &[&[u8]] = &[&[0, 3, 0, 3], &[0, 6, 0, 3], &[0, 4, 0, 3]];
const DRONEY: &[&[u8]] = &[&[0, 0, 3, 3], &[0, 0, 5, 5], &[0, 0, 4, 3]];
const CIRCLE: &[&[u8]] = &[&[0, 3, 6, 2, 5, 1, 4, 0], &[5, 1, 4, 0, 3, 6, 2, 4]];
const CLASSIC: &[&[u8]] = &[&[0, 3, 4, 0, 0, 3, 4, 0], &[0, 5, 3, 4, 0, 3, 4, 0], &[0, 4, 5, 2, 3, 0, 3, 4]];

// ---------- melody rhythm templates (16 steps unless noted) ----------
const R_EASY: &[&str] = &["x...x.x...x.....", "x.....x...x.x...", "..x...x.x.......", "x.x...x.....x..."];
const R_SONG: &[&str] = &[
    "x--.x-x-x-------", "x-----x-x-x-----", "x--x--x-x-------",
    "x-x-x-x-x---x---", "x--x--x-x-x-x---",
    "x---x-----------", "x-x-x-----------",
];
const R_SLOW: &[&str] = &["x-------x-------", "x-----x-x-------", "....x-------x---"];
const R_HOOK: &[&str] = &["x..x..x...x.x...", "x.x..x..x..x..x.", "x..x.x..x.......", "x..x..x.x.x....."];
const R_CHIP: &[&str] = &["x.x.xxx.x.x.xx..", "xx.xx.xxx.x.x...", "x.xxx.x.x.xx...."];
const R_WALTZ: &[&str] = &["x-----x---x-", "x---x---x---", "x-----x-x---", "x-x---x---x-"];
const R_JIG: &[&str] = &["xxxxxx", "x.xx.x", "xx.xx.", "x.xxx."];
const R_TOON: &[&str] = &["x.xx.xx--x..", "x-xx-xx.x...", "x..x.xx.xx-.", "xxxx..x.x-..", "x-.x.xx-.x.x", "x.x.xxx--...", "..xx.xx.xx-."];
// the cartoon band's progressions (plain: I IV V I and friends)
const TOON_MAJ: &[&[u8]] = &[&[0, 3, 4, 0], &[0, 5, 1, 4], &[0, 0, 3, 4], &[0, 3, 1, 4]];
const TOON_MIN: &[&[u8]] = &[&[0, 3, 4, 0], &[0, 5, 3, 4], &[0, 0, 3, 4]];
// the platformer's progressions: a hop up to IV, a turn through vi, the flat-seven feel comes from Mixolydian
const HOP_MAJ: &[&[u8]] = &[&[0, 3, 4, 0], &[0, 5, 3, 4], &[0, 4, 5, 3], &[0, 3, 0, 4]];
// storybook island: bright and plain, with the V of the next chord now and then (the toon rules add it)
const STORY_MAJ: &[&[u8]] = &[&[0, 3, 0, 4], &[0, 3, 1, 4], &[0, 5, 3, 4], &[0, 0, 3, 4]];
// storybook island: a few long, singable notes with a skip, no busy runs
const R_STORY: &[&str] = &["x--x-.x-----", "x-----x-x---", "x--x--x-----", "x-x---x-x-x-"];
const R_HOP: &[&str] = &["x.xx.xx.x.xx.x..", "xx.x.xx.x..xx.x.", "x.x.xx.xx.x.x.xx", "x..xx.xx.x.xxx.."];
const R_CAROL: &[&str] = &["x...x.x.x...x...", "x.x.x...x.x.x...", "x...x...x.x.x.x.", "x.x.x.x.x-------"];
// christmas: plain and warm, with the turn toward ii and vi that carols love
const XMAS_MAJ: &[&[u8]] = &[&[0, 3, 0, 4], &[0, 5, 3, 4], &[0, 3, 1, 4], &[0, 2, 3, 4], &[0, 5, 1, 4]];
const R_SWING: &[&str] = &["x..x.xx..x..", "x....xx.x...", "x..x..x..xx.", "..x.xx..x..."];

pub static STYLES: [Style; 33] = [
    // ===== Focus
    Style {
        id: "lofi", name: "Lo-Fi Focus", group: 0, blurb: "Mellow sevenths, dusty half-asleep drums.",
        bpm: (70, 84), modes: &[MAJOR, DORIAN, MINOR], major: SOFT_MAJ, minor: SOFT_MIN, chord_size: 4, swing: 0.16, trim: 1.45,
        kit: &KIT_LOFI,
        drums: &[
            ["x.....o...x.o...", "....x.......x..o", NONE, "x.xoxoxox.xoxoxo", NONE, NONE, NONE, NONE, NONE, NONE],
            ["x......o..x.....", "....x.......x...", NONE, "x.o.x.o.x.o.x.oo", "......x.......x.", NONE, NONE, NONE, NONE, NONE],
            ["x.o.....x.o..o..", "....x..o....x...", NONE, "xxoxxxoxxxoxxxox", NONE, "..........o.....", NONE, NONE, NONE, NONE],
        ],
        bass: Bass::Pat(&LOFI_SUB, &["1--..-5-1--...8.", "1-----..1-5-....", "1--.1-.51-----.."], 0),
        chords: Hits::Pat(&LOFI_EP, &["x--------.o.....", "x-----o.......x-", "x.....--o...x---"], 0, 0.04),
        melody: Mel { kind: MelKind::Motif, patch: &LOFI_PLUCK, rhythms: R_EASY, lo: 64, hi: 81, rest: 0.25, hold: 1.0 },
        extra: Hits::None, ..BASE
    },
    Style {
        id: "ambient", name: "Deep Ambient", group: 0, blurb: "No drums. Slow pads that barely move.",
        bpm: (56, 66), modes: &[LYDIAN, MAJOR, DORIAN], major: SLOW, minor: SLOWM, chord_size: 5, chord_center: 62, bars: 8, trim: 1.23, fill: false,
        bass: Bass::Pat(&SUB, &["1---------------"], 0),
        chords: Hits::Pat(&PAD_AIR, &["x---------------"], 0, 0.12),
        melody: Mel { kind: MelKind::Sparse, patch: &PLUCK_SOFT, rhythms: &[], lo: 69, hi: 88, rest: 0.4, hold: 1.0 },
        extra: Hits::Pat(&PAD_SOFT, &["----------------", "o---------------"], 1, 0.3), ..BASE
    },
    // ===== Classical
    Style {
        id: "baroque", name: "Baroque Invention", group: 1, blurb: "Running keyboard counterpoint over a walking bass.",
        bpm: (66, 82), modes: &[MAJOR, MINOR], major: CIRCLE, minor: CIRCLE, chord_size: 3, chord_center: 60, trim: 1.2, fill: false,
        bass: Bass::Pat(&HARPSI, &["1-.-5-.-8-.-5-.-", "1-.-3-.-5-.-3-.-"], 0),
        chords: Hits::Pat(&HARPSI, &["x---o---x---o---"], -1, 0.03),
        melody: Mel { kind: MelKind::Run, patch: &HARPSI, rhythms: &[], lo: 60, hi: 88, rest: 0.0, hold: 0.8 },
        extra: Hits::Pat(&PAD_SOFT, &["x---------------"], 0, 0.0), ..BASE
    },
    Style {
        id: "classical", name: "Classical Sonatina", group: 1, blurb: "Alberti bass with calm question-and-answer phrases.",
        bpm: (76, 96), modes: &[MAJOR, MINOR], major: CLASSIC, minor: CLASSIC, chord_size: 3, chord_center: 58, trim: 2.07, fill: false,
        bass: Bass::Pat(&PIANO_SOFT, &["1-.-.-.-5-.-.-.-"], 0),
        chords: Hits::Pat(&PIANO_SOFT, &["1.3.2.3.1.3.2.3."], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &PIANO, rhythms: R_EASY, lo: 64, hi: 86, rest: 0.1, hold: 0.95 },
        extra: Hits::Pat(&PAD_STRINGS, &["x---------------"], 0, 0.0), ..BASE
    },
    Style {
        id: "nocturne", name: "Quiet Nocturne", group: 1, blurb: "Slow waltz-time piano, soft and spacious.",
        bpm: (66, 80), modes: &[MAJOR, MINOR], major: SLOW, minor: SLOWM, chord_size: 4, bpb: 3, steps: 12, chord_center: 58, trim: 1.56, fill: false,
        bass: Bass::Pat(&PIANO_SOFT, &["1-----.-----"], 0),
        chords: Hits::Pat(&PIANO_SOFT, &["....o...o...", "....o--.o...", "...-.o..o..."], 0, 0.05),
        melody: Mel { kind: MelKind::Motif, patch: &PIANO_SOFT, rhythms: R_WALTZ, lo: 66, hi: 86, rest: 0.15, hold: 1.2 },
        extra: Hits::Pat(&PAD_AIR, &["x-----------"], 0, 0.0), ..BASE
    },
    // ===== Jazz & Folk
    Style {
        id: "jazz-trio", name: "Jazz Trio", group: 2, blurb: "Walking bass, brushed swing and quiet piano.",
        bpm: (96, 124), modes: &[MAJOR, DORIAN, MINOR], major: SOFT_MAJ, minor: SOFT_MIN, chord_size: 4, steps: 12, swing: 0.0, trim: 1.58, fill: false,
        kit: &KIT_JAZZ,
        drums: &[["o...........", "...........o", NONE, "...x.....x..", NONE, NONE, NONE, NONE, "x..x.xx..x.x", NONE], ["o.........o.", NONE, NONE, "...x.....x..", NONE, NONE, NONE, NONE, "x..x.xx..x.x", NONE]],
        bass: Bass::Walk(&BASS_UPRIGHT),
        chords: Hits::Pat(&PIANO_SOFT, &["....x..x....", "x......x..x.", "......x....x", "...x.......x"], 0, 0.04),
        melody: Mel { kind: MelKind::Motif, patch: &PIANO, rhythms: R_SWING, lo: 64, hi: 84, rest: 0.35, hold: 0.9 },
        extra: Hits::None, ..BASE
    },
    Style {
        id: "celtic-jig", name: "Celtic Jig", group: 2, blurb: "Lilting 6/8 whistle over a drone and frame drum.",
        bpm: (92, 112), modes: &[MAJOR, MIXO, DORIAN], major: TWO, minor: TWO, chord_size: 3, bpb: 2, steps: 6, trim: 1.23, fill: false, kit: &KIT_FOLK,
        drums: &[["x..x..", "..o..o", NONE, NONE, NONE, "o.oo.o", NONE, NONE, NONE, NONE], ["x..x.o", "...o..", NONE, NONE, NONE, "o.o..o", NONE, NONE, NONE, "..o..."]],
        bass: Bass::Pat(&TRI_BASS, &["1.5.1.", "1.51.5"], 0),
        chords: Hits::Pat(&GUITAR, &["x..o.o", "x.oo.o"], 0, 0.03),
        melody: Mel { kind: MelKind::Motif, patch: &WHISTLE, rhythms: R_JIG, lo: 72, hi: 93, rest: 0.1, hold: 0.9 },
        extra: Hits::Drone(&DRONE), ..BASE
    },
    Style {
        id: "dub-reggae", name: "Dub Reggae", group: 2, blurb: "One-drop drums, deep bass and long echoes.",
        bpm: (68, 80), modes: &[MINOR, DORIAN, MIXO], major: SLOW, minor: SLOWM, chord_size: 4, trim: 2.14, kit: &KIT_LOFI,
        drums: &[["........x.......", "........x.......", NONE, "x.x.x.x.x.x.x.x.", NONE, "..o...o...o...o.", NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&BASS_DUB, &["1-..-.5.1--.....", "1---..-.5-.1..-."], 0),
        chords: Hits::Pat(&CLAV, &["..x...x...x...x.", "....x.......x..."], 0, 0.0),
        melody: Mel { kind: MelKind::Sparse, patch: &SOFT_LEAD, rhythms: &[], lo: 66, hi: 84, rest: 0.55, hold: 1.0 },
        extra: Hits::Pat(&ORGAN, &["....o.......o...", "..o...o...o...o."], 0, 0.0), ..BASE
    },
    // ===== Latin
    Style {
        id: "bossa-nova", name: "Bossa Nova", group: 3, blurb: "Soft rim clave, nylon-string comping, easy ii-V-I.",
        bpm: (118, 136), modes: &[MAJOR, MINOR], major: SOFT_MAJ, minor: SOFT_MIN, chord_size: 4, trim: 1.46, fill: false, kit: &KIT_JAZZ,
        drums: &[["x..x..x...x..x..", NONE, NONE, "xoxoxoxoxoxoxoxo", NONE, "x..x..x...x.x...", NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&BASS_UPRIGHT, &["1--.5-.-1--.5-..", "1--.5-.-1-.5.-8."], 0),
        chords: Hits::Pat(&GUITAR, &["x..x..x...x..x..", "x..x..x..x..x...", "o..x...xx..x..x."], 0, 0.025),
        melody: Mel { kind: MelKind::Motif, patch: &FLUTE, rhythms: R_HOOK, lo: 67, hi: 86, rest: 0.3, hold: 0.9 },
        extra: Hits::None, ..BASE
    },
    Style {
        id: "salsa", name: "Salsa", group: 3, blurb: "3-2 clave, piano montuno, tumbao bass and congas.",
        bpm: (162, 184), modes: &[MINOR, MAJOR, DORIAN, HARM], major: SOFT_MAJ, minor: SOFT_MIN, chord_size: 4, trim: 0.98, kit: &KIT_LATIN,
        drums: &[["x..o..x...o..o..", "..o.x...o..xx...", "o..x..o.o..x..x.", "x.x.x.x.x.x.x.x.", "..x....x..x.....", "x..x..x...x.x...", NONE, "xoxoxoxoxoxoxoxo", NONE, "x...x...x.x.x..."]],
        bass: Bass::Pat(&BASS_FM, &["..1--.5-..1--.5.", "1..-.5.1..-.5.1.", "..1-.5.-1.-.5..8"], 0),
        chords: Hits::Pat(&PIANO, &["..x..x..x..x..x.", "x..x..x...x..x..", "..x.x..x..x..x.."], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &BRASS, rhythms: R_HOOK, lo: 66, hi: 84, rest: 0.4, hold: 0.8 },
        extra: Hits::None, ..BASE
    },
    // ===== Pop
    Style {
        id: "eurodance", name: "Eurodance", group: 4, blurb: "Four on the floor, offbeat bass, soft stabs and a bright hook.",
        bpm: (134, 140), modes: &[MINOR], major: MAJ, minor: MIN, chord_size: 3, trim: 1.59, kit: &KIT_HOUSE,
        drums: &[["x...x...x...x...", "....x.......x...", "....x.......x...", "..x...x...x...x.", "..x...x...x...x.", NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&BASS_SAW, &["..1...1...1...1.", "..1.1.1...1.1.1."], 12),
        chords: Hits::Pat(&STAB, &["..o...x...o...x.", "..x..o..x..o..x."], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &SAW_LEAD, rhythms: R_HOOK, lo: 67, hi: 88, rest: 0.2, hold: 0.7 },
        extra: Hits::Pat(&ARP_SYNTH, &["1234321234321234"], 1, 0.0), ..BASE
    },
    Style {
        id: "italo-disco", name: "Italo Disco", group: 4, blurb: "Bubbling octave bass, glassy arps, warm machine romance.",
        bpm: (115, 125), modes: &[MINOR, DORIAN], major: MAJ, minor: MIN, chord_size: 3, trim: 1.79, kit: &KIT_POP,
        drums: &[["x...x...x...x...", "....x.......x...", "....x.......x...", "..x...x...x...x.", "..x...x...x...x.", NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&BASS_SYNTH, &["1818181818181818", "1.8.1.8.1.8.1.8."], 12),
        chords: Hits::Pat(&PAD_NEON, &["x---------------", "x-------o-------"], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &GLASS, rhythms: R_HOOK, lo: 70, hi: 91, rest: 0.25, hold: 0.8 },
        extra: Hits::Pat(&ARP_SYNTH, &["1.2.3.4.3.2.1.2."], 1, 0.0), ..BASE
    },
    Style {
        id: "modern-pop", name: "Modern Pop", group: 4, blurb: "Bright plucks, round bass and a hummable hook.",
        bpm: (96, 116), modes: &[MAJOR, MINOR], major: MAJ, minor: MIN, chord_size: 3, trim: 1.55, kit: &KIT_POP, swing: 0.04,
        drums: &[["x.......x.x.....", "....x.......x...", "....x.......x...", "x.xoxoxox.xoxoxo", NONE, NONE, NONE, NONE, NONE, NONE], ["x.....x.x.......", "....x.......x..o", "....x.......x...", "xoxoxoxoxoxoxoxo", "..............x.", NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&SUB_PLUCK, &["1--.1-.-5-.-1-.-", "1-.-1--.5-----1."], 0),
        chords: Hits::Pat(&PLUCK, &["x..x..x...x..x..", "x.x.x.x.x.x.x.x.", "x...x...x...x..."], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &PIANO, rhythms: R_HOOK, lo: 66, hi: 86, rest: 0.2, hold: 0.9 },
        extra: Hits::Pat(&PAD_SOFT, &["x---------------"], 0, 0.0), ..BASE
    },
    Style {
        id: "city-pop", name: "City Pop", group: 4, blurb: "Glossy ninths, electric piano and bouncing octave bass.",
        bpm: (98, 112), modes: &[MAJOR, DORIAN], major: SOFT_MAJ, minor: SOFT_MIN, chord_size: 5, swing: 0.1, trim: 1.19, kit: &KIT_POP,
        drums: &[["x..x..x...x..x..", "....x.......x...", NONE, "x.xxx.xxx.xxx.xx", NONE, NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&BASS_SLAP, &["1.8.1.81.8.1.8.1", "1.81.8.51.81.8.5"], 0),
        chords: Hits::Pat(&EP_BRIGHT, &["x..o..x...x..o..", "o.x..o.x..x...o."], 0, 0.02),
        melody: Mel { kind: MelKind::Motif, patch: &FM_LEAD, rhythms: R_HOOK, lo: 67, hi: 88, rest: 0.25, hold: 0.9 },
        extra: Hits::Pat(&BRASS, &["........x......."], 0, 0.0), ..BASE
    },
    // ===== Electronic
    Style {
        id: "electro", name: "Electro", group: 5, blurb: "Broken machine funk, rubbery bass, cool synths.",
        bpm: (112, 126), modes: &[MINOR, DORIAN], major: MAJ, minor: MIN, chord_size: 4, trim: 1.48, kit: &KIT_ELECTRO,
        drums: &[["x..x..x...x..x..", "....x.......x...", "....x.......x...", "x.x.x.x.x.x.x.xo", "......x.......x.", NONE, NONE, NONE, NONE, "...o....o..o...."], ["x.....x.x..x....", "....x.......x..o", NONE, "xxoxxxoxxxoxxxox", NONE, NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&BASS_ACID, &["1..1..1.5..1..8.", "1.1..1.1..5.1..8"], 12),
        chords: Hits::Pat(&STAB, &["..x......x......", "o.......x...o..."], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &SAW_LEAD, rhythms: R_CHIP, lo: 64, hi: 86, rest: 0.4, hold: 0.7 },
        extra: Hits::Pat(&ARP_SYNTH, &["1.3.5.3.1.3.5.4."], 0, 0.0), ..BASE
    },
    Style {
        id: "house", name: "Deep House", group: 5, blurb: "Warm sevenths, soft four-on-the-floor, melodic drift.",
        bpm: (118, 124), modes: &[MINOR, DORIAN, MAJOR], major: SOFT_MAJ, minor: SOFT_MIN, chord_size: 4, trim: 1.43, kit: &KIT_HOUSE,
        drums: &[["x...x...x...x...", "....o.......o...", "....x.......x...", "..x...x...x...x.", "..x...x...x...x.", NONE, NONE, "xoxoxoxoxoxoxoxo", NONE, NONE]],
        bass: Bass::Pat(&SUB_PLUCK, &["..1...1...1...1.", "..1..1....1..5.."], 0),
        chords: Hits::Pat(&STAB, &["..x...o...x...o.", "x..x..x...x..x.."], 0, 0.02),
        melody: Mel { kind: MelKind::Motif, patch: &EP, rhythms: R_EASY, lo: 66, hi: 86, rest: 0.4, hold: 0.9 },
        extra: Hits::Pat(&PAD_WARM, &["x---------------"], 0, 0.0), ..BASE
    },
    Style {
        id: "techno", name: "Minimal Techno", group: 5, blurb: "Hypnotic pulse, tiny changes, deep low end.",
        bpm: (124, 130), modes: &[MINOR, PHRYG, DORIAN], major: DRONEY, minor: DRONEY, chord_size: 3, trim: 2.09, kit: &KIT_TECHNO, bars: 8,
        drums: &[["x...x...x...x...", NONE, "....x.......x...", "..x...x...x...x.", "..x...x...x...x.", NONE, NONE, "xxxxxxxxxxxxxxxx", NONE, "...o.....o..o..."]],
        bass: Bass::Pat(&BASS_ACID, &["..1...1...1...1.", ".1.1.1.1.1.1.1.1"], 0),
        chords: Hits::Pat(&STAB, &["..o.......o.....", "......x.......x."], 0, 0.0),
        melody: Mel { kind: MelKind::Sparse, patch: &GLASS, rhythms: &[], lo: 66, hi: 90, rest: 0.5, hold: 1.0 },
        extra: Hits::Pat(&ARP_SYNTH, &["1.1.3.1.1.5.3.1."], 0, 0.0), ..BASE
    },
    Style {
        id: "dnb", name: "Liquid Drum & Bass", group: 5, blurb: "Fast rolling breaks under slow, lush chords.",
        bpm: (170, 174), modes: &[MINOR, DORIAN, MAJOR], major: SOFT_MAJ, minor: SOFT_MIN, chord_size: 4, trim: 1.29, kit: &KIT_HOUSE,
        drums: &[["x.........x.....", "....x.......x...", NONE, "x.xxx.xxx.xxx.xx", "..x.......x.....", NONE, NONE, NONE, NONE, NONE], ["x.......x.x.....", "....x.......x.o.", NONE, "xoxoxoxoxoxoxoxo", NONE, NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&SUB, &["1-----..1-5-....", "1--.....-1-5----"], 0),
        chords: Hits::Pat(&PAD_SOFT, &["x---------------", "x-------o-------"], 0, 0.05),
        melody: Mel { kind: MelKind::Motif, patch: &EP, rhythms: R_EASY, lo: 66, hi: 88, rest: 0.35, hold: 0.9 },
        extra: Hits::Pat(&GLASS, &["x...............", "........o......."], 1, 0.0), ..BASE
    },
    // ===== Retro
    Style {
        id: "retrowave", name: "Retrowave", group: 6, blurb: "Neon pads, steady eighth bass, big gated snare.",
        bpm: (86, 104), modes: &[MINOR, MAJOR, DORIAN], major: MAJ, minor: MIN, chord_size: 3, trim: 2.13, kit: &KIT_RETRO,
        drums: &[["x...x...x...x...", "....x.......x...", NONE, "x.x.x.x.x.x.x.x.", NONE, NONE, NONE, NONE, NONE, NONE], ["x..x....x..x....", "....x.......x..o", "....x.......x...", "x.x.x.x.x.x.x.xo", NONE, NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&BASS_SYNTH, &["1.1.1.1.1.1.1.1.", "1.1.1.8.1.1.1.5."], 12),
        chords: Hits::Pat(&PAD_NEON, &["x---------------"], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &SAW_LEAD, rhythms: R_HOOK, lo: 67, hi: 88, rest: 0.25, hold: 0.9 },
        extra: Hits::Pat(&ARP_SYNTH, &["1.2.3.2.1.2.3.5."], 1, 0.0), ..BASE
    },
    Style {
        id: "outrun", name: "Night Outrun", group: 6, blurb: "Darker synthwave with a driving pulse and a lonely lead.",
        bpm: (96, 112), modes: &[MINOR, PHRYG, HARM], major: MAJ, minor: MIN, chord_size: 3, trim: 1.88, kit: &KIT_RETRO,
        drums: &[["x...x...x...x...", "....x.......x...", NONE, "x.x.x.x.x.x.x.x.", "......x.......x.", NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&BASS_SAW, &["1.1.1.1.1.1.1.1.", "1.11.1.1.1.11.1."], 0),
        chords: Hits::Pat(&PAD_NEON, &["x---------------", "x-------o-------"], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &SAW_LEAD, rhythms: R_SLOW, lo: 64, hi: 86, rest: 0.3, hold: 1.0 },
        extra: Hits::Pat(&ARP_SYNTH, &["1.3.5.3.1.3.5.3."], 0, 0.0), ..BASE
    },
    Style {
        id: "neon-grid", name: "Neon Grid", group: 6, blurb: "Dark night-drive pulse: a heavy sub, soft hats, pads, a cold arp and a low, soft lead.",
        bpm: (114, 124), modes: &[MINOR, DORIAN, MAJOR], major: MAJ, minor: MIN, chord_size: 3, trim: 1.25, kit: &KIT_DEEP_RETRO,
        drums: &[["x...x...x...x...", "....o.......o...", "....x.......x...", "..x...x...x...x.", NONE, NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&NEON_SUB, &["1--.1-.51--.1-8.", "1-----.51-----5.", "1--.-.5-1--..-8.", "1-1-1-1-1-1-5-8-"], 12),
        chords: Hits::Pat(&PAD_NEON, &["x---------------"], 0, 0.0),
        melody: Mel { kind: MelKind::Song, patch: &NEON_LEAD, rhythms: R_SONG, lo: 62, hi: 80, rest: 0.0, hold: 1.0 },
        extra: Hits::Pat(&NEON_ARP, &["1---3---5---3---", "1-----3-5-------", "1---5-----3-2---", "1-------3---5---"], 0, 0.0), ..BASE
    },
    Style {
        id: "grid-strings", name: "Grid Strings", group: 6, blurb: "Slow cinematic pads over a low pulsing eighth line.",
        bpm: (90, 104), modes: &[MINOR, DORIAN], major: SLOW, minor: SLOWM, chord_size: 4, chord_center: 58, trim: 1.48, fill: false, kit: &KIT_RETRO,
        drums: &[["x.......x.......", NONE, "............x...", "..x...x...x...x.", NONE, NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&SUB, &["1-1-1-1-1-1-1-1-"], 12),
        chords: Hits::Pat(&PAD_STRINGS, &["x---------------"], 0, 0.08),
        melody: Mel { kind: MelKind::Sparse, patch: &VOICE_OOH, rhythms: &[], lo: 66, hi: 86, rest: 0.3, hold: 1.0 },
        extra: Hits::Pat(&PAD_CHOIR, &["x---------------"], 1, 0.0), ..BASE
    },
    // ===== Rock
    Style {
        id: "post-rock", name: "Post-Rock", group: 7, blurb: "Clean echoing guitars, tremolo shimmer, slow patient builds.",
        bpm: (72, 92), modes: &[MAJOR, MINOR, DORIAN, LYDIAN], major: SLOW, minor: SLOWM, chord_size: 3, bars: 8, trim: 2.89, kit: &KIT_ROCK,
        drums: &[["x.......x.......", "........x.......", NONE, "x.x.x.x.x.x.x.x.", NONE, NONE, "..............x.", NONE, NONE, NONE]],
        bass: Bass::Pat(&BASS_PICK, &["1-------1-------", "1-------5-------"], 0),
        chords: Hits::Pat(&GUITAR_SHIMMER, &["1.3.5.3.1.3.5.3.", "1.2.3.5.3.2.1.2."], 0, 0.0),
        melody: Mel { kind: MelKind::Sparse, patch: &GUITAR_SHIMMER, rhythms: &[], lo: 69, hi: 90, rest: 0.4, hold: 1.0 },
        extra: Hits::Pat(&PAD_STRINGS, &["x---------------"], 0, 0.0), ..BASE
    },
    Style {
        id: "indie-rock", name: "Indie Rock", group: 7, blurb: "Driving eighth-note bass, steady backbeat, muted chugs.",
        bpm: (108, 128), modes: &[MAJOR, MIXO, MINOR, DORIAN], major: MAJ, minor: MIN, chord_size: 3, trim: 2.29, kit: &KIT_ROCK,
        drums: &[["x...x...x..x....", "....x.......x...", NONE, "x.x.x.x.x.x.x.x.", NONE, NONE, NONE, NONE, NONE, NONE], ["x.......x.x.x...", "....x.......x..o", NONE, "xxxxxxxxxxxxxxxx", "..............x.", NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&BASS_PICK, &["1.1.1.1.1.1.1.1.", "1.1.1.5.1.1.8.5."], 0),
        chords: Hits::Pat(&GUITAR_DRIVE, &["x.xox.xox.xox.xo", "x...x...x...x..."], 0, 0.02),
        melody: Mel { kind: MelKind::Motif, patch: &GUITAR, rhythms: R_HOOK, lo: 64, hi: 84, rest: 0.3, hold: 0.9 },
        extra: Hits::None, ..BASE
    },
    // ===== Game
    Style {
        id: "collectathon", name: "Cartoon Collectathon", group: 8, blurb: "Oom-pah tuba, banjo rolls and a tune passed around a cartoon band.",
        bpm: (100, 116), modes: &[MAJOR, MIXO, PHRYGDOM, HARM], major: TOON_MAJ, minor: TOON_MIN, chord_size: 3, steps: 12, fill: false, trim: 1.9, kit: &KIT_TOON,
        // the worlds: pastoral, tropical, snowy (sleigh bells), desert (toms), spooky (woodblock); the mode picks desert and spooky
        drums: &[
            ["x.....x.....", "...x.....x..", NONE, NONE, "x..x..x..x..", "..x.....x..x", NONE, NONE, NONE, NONE],
            ["x.....x.....", "...x.....x..", NONE, NONE, "x..x..x..x..", "x..x.x..x.x.", NONE, NONE, ".....x.....o", NONE],
            ["x.....x.....", "...x.....x..", NONE, NONE, NONE, NONE, NONE, "x.xx.xx.xx.x", NONE, NONE],
            ["x.....x.....", "...x.....x..", NONE, NONE, "x..x..x..x..", NONE, NONE, NONE, "x.o..ox.o.o.", NONE],
            ["x.....x.....", "...x.....x..", NONE, NONE, "x..x..x..x..", "...x.....x.x", NONE, NONE, NONE, NONE],
        ],
        bass: Bass::Pat(&TUBA, &["1-....5-....", "1-....5-...a", "1-...85-...a", "1-.1..5-...a"], 0),
        chords: Hits::Pat(&PAH, &["...x.....x..", "...x.....x.x", "...x.x...x.."], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &KAZOO, rhythms: R_TOON, lo: 64, hi: 79, rest: 0.2, hold: 0.9 },
        extra: Hits::Pat(&BANJO_ROLL, &["1.35.2.13.2.", "1.2.31.2.31.", "1.3.5.31.3.5", "123123123123"], 0, 0.0),
        toon: true, leads: &[(&KAZOO, -12), (&CLARINET, -12), (&MARIMBA, 0), (&MUSIC_BOX, 0), (&FLUTE, 0), (&JINGLE, 0)], ..BASE
    },
    Style {
        id: "chip8", name: "8-Bit Console", group: 8, blurb: "Soft pulse leads, triangle bass, noise drums and quick arpeggios.",
        bpm: (100, 120), modes: &[MAJOR, MINOR, DORIAN], major: MAJ, minor: MIN, chord_size: 3, trim: 2.54, kit: &KIT_CHIP8,
        drums: &[["x.......x.x.....", "....x.......x...", NONE, "x.x.x.x.x.x.x.x.", NONE, NONE, NONE, NONE, NONE, NONE], ["x...x...x...x...", "....x.......x..x", NONE, "xxxxxxxxxxxxxxxx", "......x.....x...", NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&TRI_BASS, &["1.1.5.5.1.1.8.5.", "1.1.1.1.5.5.5.5."], 12),
        chords: Hits::Pat(&CHIP_ARP, &["1231231231231231", "1.2.3.2.1.2.3.2."], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &CHIP_LEAD, rhythms: R_CHIP, lo: 69, hi: 91, rest: 0.2, hold: 0.7 },
        extra: Hits::None, ..BASE
    },
    Style {
        id: "bit16", name: "16-Bit Era", group: 8, blurb: "Warm FM keys, slapped bass and a roomy console sheen.",
        bpm: (92, 112), modes: &[DORIAN, MAJOR, MINOR], major: MAJ, minor: MIN, chord_size: 4, trim: 1.25, kit: &KIT_POP,
        drums: &[["x..x..x...x..x..", "....x.......x...", NONE, "x.x.x.x.x.x.x.x.", NONE, NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&BIT16_BASS, &["1..1..5.1..1.8..", "1.1...1.5..1.1.."], 0),
        chords: Hits::Pat(&BIT16_KEYS, &["x..x..x...x..x..", "o.x...o.x...o.x."], 0, 0.02),
        melody: Mel { kind: MelKind::Motif, patch: &FM_LEAD, rhythms: R_HOOK, lo: 67, hi: 90, rest: 0.2, hold: 0.8 },
        extra: Hits::Pat(&PAD_STRINGS, &["x---------------"], 0, 0.0), ..BASE
    },
    Style {
        id: "adventure", name: "Overworld Adventure", group: 8, blurb: "Breathy flute and harp over wide, wondrous country.",
        bpm: (86, 104), modes: &[LYDIAN, MIXO, MAJOR], major: SOFT_MAJ, minor: SOFT_MIN, chord_size: 3, trim: 1.54, kit: &KIT_FOLK,
        drums: &[["x.......x.......", "........o.......", NONE, NONE, NONE, "..o...o...o...o.", NONE, "o.o.o.o.o.o.o.o.", NONE, NONE]],
        bass: Bass::Pat(&BASS_UPRIGHT, &["1-------5-------"], 0),
        chords: Hits::Pat(&HARP, &["1.2.3.2.1.2.3.5.", "1.3.5.3.2.3.5.3."], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &FLUTE, rhythms: R_SLOW, lo: 69, hi: 90, rest: 0.2, hold: 1.0 },
        extra: Hits::Pat(&PAD_STRINGS, &["x---------------"], 0, 0.0), ..BASE
    },
    Style {
        id: "village", name: "Cozy Village", group: 8, blurb: "A calm little town: music-box tune over plucked guitar.",
        bpm: (76, 92), modes: &[MAJOR, LYDIAN, MIXO], major: SOFT_MAJ, minor: SOFT_MIN, chord_size: 3, trim: 1.68, kit: &KIT_FOLK, fill: false,
        drums: &[["x.......x.......", NONE, NONE, NONE, NONE, "..o...o...o...o.", NONE, "o...o...o...o...", NONE, NONE]],
        bass: Bass::Pat(&TRI_BASS, &["1-------5-------", "1---5---1---5---"], 12),
        chords: Hits::Pat(&GUITAR, &["1.3.5.3.1.3.5.3.", "1.2.3.2.1.2.3.5."], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &BELL, rhythms: R_EASY, lo: 72, hi: 93, rest: 0.3, hold: 1.0 },
        extra: Hits::Pat(&ORGAN, &["x---------------"], 0, 0.0), ..BASE
    },
    Style {
        id: "platformer", name: "Jump & Run", group: 8, blurb: "Hopping octave bass, offbeat pulse stabs and a hook handed from lead to lead, level by level.",
        bpm: (108, 124), modes: &[MAJOR, MIXO, LYDIAN], major: HOP_MAJ, minor: MIN, chord_size: 3, swing: 0.14, fill: false, trim: 1.79, kit: &KIT_HOP,
        drums: &[
            ["x.....x.x.....x.", "....x.......x...", NONE, "x.x.x.x.x.x.x.x.", NONE, NONE, NONE, NONE, NONE, NONE],
            ["x...x...x..x....", "....x.......x..x", NONE, "x.xxx.xxx.xxx.xx", "..............x.", NONE, NONE, NONE, NONE, NONE],
            ["x..x....x.x.x...", "....x.......x...", NONE, "xxxxxxxxxxxxxxxx", NONE, NONE, NONE, NONE, NONE, NONE],
        ],
        bass: Bass::Pat(&TRI_BASS, &["1.8.1.8.5.8.5.8.", "1.1.8.1.5.5.8.5.", "1..81..85..8.8.5"], 0),
        chords: Hits::Pat(&SQ_STAB, &["..x...x...x...x.", "..x..x..x..x..x.", "...x.o.x...x.o.x"], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &SQ_BRASS, rhythms: R_HOP, lo: 62, hi: 82, rest: 0.25, hold: 0.7 },
        extra: Hits::Pat(&PLUCK_SOFT, &["1...3...5...3...", "1.......5.......", "1...5...3...1..."], 0, 0.0),
        leads: &[(&SQ_BRASS, 0), (&MARIMBA, 0), (&SQ_LEAD, -12), (&SQ_BRASS, -12)], ..BASE
    },
    Style {
        id: "kart", name: "Kart Racing", group: 8, blurb: "Upbeat racing funk with slapped bass and bright brass.",
        bpm: (112, 128), modes: &[MIXO, DORIAN, MAJOR], major: MAJ, minor: MIN, chord_size: 4, trim: 1.53, kit: &KIT_POP, swing: 0.06,
        drums: &[["x..x..x...x..x..", "....x.......x...", "....x.......x...", "x.xxx.xxx.xxx.xx", "..x.......x.....", NONE, NONE, NONE, NONE, NONE]],
        bass: Bass::Pat(&KART_BASS, &["1..1.1..5..1.8.1", "1.1.8.1.5.1.8.5."], 12),
        chords: Hits::Pat(&KART_CLAV, &["x..x..x...x..x..", "o.xo.xo.o.xo.x.."], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &KART_BRASS, rhythms: R_HOOK, lo: 66, hi: 88, rest: 0.25, hold: 0.8 },
        extra: Hits::Pat(&STAB, &["........x......."], 0, 0.0), ..BASE
    },
    // ===== added later: kept at the end of the list so every older style keeps its number (seeds, saves)
    Style {
        id: "storybook", name: "β Storybook Island", group: 8, blurb: "Pizzicato bounce, bongos and an ocarina tune in a hand-drawn, sunny world.",
        bpm: (104, 116), modes: &[MAJOR], major: STORY_MAJ, minor: TOON_MIN, chord_size: 3, steps: 12, fill: false, trim: 1.73, kit: &KIT_STORY,
        // one steady groove: kick on one and four-and, soft bongo hops, shaker triplets; variants only change the bongo
        drums: &[
            ["x.....x..x..", NONE, NONE, NONE, NONE, "...x.....x..", NONE, "x.ox.ox.ox.o", "..x..x..x.x.", NONE],
            ["x.....x..x..", NONE, NONE, NONE, NONE, "...x.....x..", NONE, "x.ox.ox.ox.o", ".x..x..x....", NONE],
        ],
        bass: Bass::Pat(&PIZZ, &["1-.-.-5-.-.-", "1-.-.-5-.-5-"], 0),
        chords: Hits::Pat(&UKE, &["...x.....x..", "...x.....x.x"], 0, 0.02),
        melody: Mel { kind: MelKind::Motif, patch: &OCARINA, rhythms: R_STORY, lo: 67, hi: 81, rest: 0.25, hold: 0.85 },
        extra: Hits::Pat(&MARIMBA, &["1.....3.....", "1.....5.....", "3.....1....."], 0, 0.0),
        leads: &[(&OCARINA, 0), (&OCARINA, -12)], ..BASE
    },
    Style {
        id: "christmas", name: "β Christmas Eve", group: 4, blurb: "Sleigh bells, music box and a warm choir: a quiet winter evening.",
        bpm: (84, 100), modes: &[MAJOR, LYDIAN], major: XMAS_MAJ, minor: SOFT_MIN, chord_size: 4, swing: 0.08, fill: false, trim: 1.44, kit: &KIT_XMAS,
        drums: &[
            ["x.......x.......", NONE, NONE, NONE, NONE, "....x.......x...", NONE, "x.o.x.o.x.o.x.o.", NONE, NONE],
            ["x.......x.....x.", NONE, NONE, NONE, NONE, "....x.......x.x.", NONE, "x.xox.xox.xox.xo", NONE, NONE],
            ["x...x...x...x...", NONE, NONE, "..o...o...o...o.", NONE, "..x...x...x...x.", NONE, "x.o.x.o.x.o.x.o.", NONE, NONE],
        ],
        bass: Bass::Pat(&TRI_BASS, &["1-------5-------", "1-----5-1-----5-", "1-------1---5---"], 12),
        chords: Hits::Pat(&HARP, &["1.2.3.2.1.2.3.5.", "1.3.5.3.2.3.5.3.", "1...3...5...3..."], 0, 0.0),
        melody: Mel { kind: MelKind::Motif, patch: &MUSIC_BOX, rhythms: R_CAROL, lo: 67, hi: 86, rest: 0.25, hold: 1.0 },
        extra: Hits::Pat(&PAD_CHOIR, &["x---------------"], 0, 0.0),
        leads: &[(&MUSIC_BOX, 0), (&CHIMES, 0), (&MUSIC_BOX, 0), (&HORN, -12)], ..BASE
    },
];

pub static KIT_DEEP_RETRO: Kit = Kit { row: [&KICK_DEEP, &SNARE_SOFT, &CLAP, &HAT_SOFT, &OHAT, &RIM, &TOM, &SHAKER, &RIDE, &COWBELL] };

//! Turns a style, a seed and a chord plan into the notes of one bar. Pure: the same inputs always give the same bar.
use crate::rng::{mix, Rng};
use crate::styles::*;
use crate::synth::{Patch, Perc};
use crate::theory::*;

/// highest melody note (MIDI)
pub const MELODY_TOP: i32 = 81;
pub const L_DRUMS: u8 = 0;
pub const L_BASS: u8 = 1;
pub const L_CHORDS: u8 = 2;
pub const L_MELODY: u8 = 3;
pub const L_EXTRA: u8 = 4;

#[derive(Clone, Copy)]
pub enum Kind {
    Note { patch: &'static Patch, midi: f32, dur: f32 },
    Hit { perc: &'static Perc, pan: f32 },
}
#[derive(Clone, Copy)]
pub struct Ev {
    pub t: f32,
    pub vel: f32,
    pub layer: u8,
    pub kind: Kind,
}

#[derive(Clone)]
pub struct Section {
    pub style: usize,
    pub seed: u32,
    pub key: u8,
    pub mode: u8,
    pub bpm: f32,
    pub bpm_from: f32,
    pub bars: usize,
    pub chords: Vec<Chord>,
    pub motif: [i8; 16],
    pub rh: [usize; 2],
    pub dv: usize,
    pub bv: usize,
    pub cv: usize,
    pub xv: usize,
    /// the last pass before a change: this section's layers hand over to the next section's, one by one
    pub morph: Option<Box<Morph>>,
    /// classical styles in minor: the V chord is major (raised seventh degree), as in a real cadence
    pub lead: bool,
    /// the melody takes part in this pass (the engine lets it come and go: see `Engine::melody_pass`)
    pub melody: bool,
    /// how many passes have been played since the start (the cartoon style passes its tune to the next instrument)
    pub pass: usize,
}

impl Section {
    pub fn new(style: usize, seed: u32, key: u8, mode: u8, bpm: f32) -> Section {
        let st = &STYLES[style];
        let mut rng = Rng::new(mix(seed as u64, 77 + style as u64));
        let progs = if is_minorish(mode) { st.minor } else { st.major };
        let prog = rng.pick(progs);
        let bars = st.bars as usize;
        let mut chords = Vec::with_capacity(bars);
        build_chords(key, mode, prog, bars, st.chord_size as usize, st.chord_center, &mut chords);
        if st.toon && matches!(mode, MAJOR | MIXO) {
            // the cartoon band borrows a V7 of the next chord at one spot of each four-bar phrase
            let spot = 1 + rng.int(2) as usize;
            let mut i = spot;
            while i + 1 < chords.len() {
                if (i > 4 || rng.chance(0.7)) && chords[i + 1].degree.rem_euclid(7) != 0 {
                    let mut root = chords[i + 1].root + 7;
                    if root > 47 {
                        root -= 12;
                    }
                    let mut notes = [0i32; 5];
                    for (k, off) in [12, 16, 22].iter().enumerate() {
                        notes[k] = voice_near(root + off, st.chord_center);
                    }
                    notes[..3].sort();
                    chords[i] = Chord { degree: chords[i + 1].degree, root, notes, n: 3, borrowed: true };
                }
                i += 4;
            }
        }
        let lead = st.group == 1 && mode == MINOR;
        if lead {
            let leading_pc = (key as i32 + MODES[MINOR as usize][6]).rem_euclid(12);
            for c in chords.iter_mut().filter(|c| c.degree.rem_euclid(7) == 4) {
                for n in c.notes[..c.n].iter_mut() {
                    if n.rem_euclid(12) == leading_pc {
                        *n += 1;
                    }
                }
            }
        }
        let mut motif = [0i8; 16];
        // a wandering contour that likes the chord tones (offsets in scale steps from the chord root)
        let mut cur: i32 = rng.pick(&[0, 2, 4]);
        for m in motif.iter_mut() {
            let r = rng.f();
            let step = if r < 0.34 { 1 } else if r < 0.68 { -1 } else if r < 0.8 { 0 } else if r < 0.9 { 2 } else { -2 };
            cur = (cur + step).clamp(-2, 7);
            if rng.chance(0.3) {
                cur = rng.pick(&[0, 2, 4, 7]);
            }
            *m = cur as i8;
        }
        let nr = st.melody.rhythms.len().max(1);
        let rh = [rng.int(nr as u32) as usize, rng.int(nr as u32) as usize];
        Section {
            style,
            seed,
            key,
            mode,
            bpm,
            bpm_from: bpm,
            bars,
            chords,
            motif,
            rh,
            dv: match (st.toon, mode) {
                (true, PHRYGDOM) => 3,
                (true, HARM) => 4,
                (true, _) => rng.int(3) as usize,
                _ => rng.int(8) as usize,
            },
            bv: rng.int(8) as usize,
            cv: rng.int(8) as usize,
            xv: rng.int(8) as usize,
            morph: None,
            lead,
            melody: true,
            pass: 0,
        }
    }

    /// A hand-over section of one variant's length that follows this section's two passes. Both styles play in this
    /// section's key and chords; the next style's layers come in one at a time (extra first, drums last) and the
    /// tempo glides. The last chord is the next key's V where that chord also belongs to this key, else this key's V
    /// (which leads into most keys). The next section then starts as itself on the following bar.
    pub fn with_morph(&self, next: &Section) -> Section {
        let sta = &STYLES[self.style];
        let stb = &STYLES[next.style];
        let n = self.bars;
        let mut chords: Vec<Chord> = (0..n).map(|i| self.chords[i % self.chords.len()]).collect();
        if n >= 2 {
            chords[n - 1] = self.pivot_chord(next, &chords[n - 2]);
        }
        let mut a = self.clone();
        a.chords = chords.clone();
        a.morph = None;
        let mut b = next.clone();
        b.key = self.key;
        b.mode = self.mode;
        b.bars = n;
        b.chords = chords;
        b.lead = self.lead && stb.group == 1;
        b.morph = None;
        // layers: drums bass chords melody extra. Phrases are four bars: the melody changes hands on a phrase line.
        let (a_end, b_start) = if sta.bpb == stb.bpb && sta.steps == stb.steps {
            let at = |k: usize| (n * k / 8).clamp(1, n - 1);
            let mel = if n >= 8 { n / 2 / 4 * 4 } else { (n / 2).max(1) };
            let sw = [n - 1, at(6), at(5), mel, at(2)];
            (sw, sw)
        } else {
            // different meters cannot overlap: the next style's layers all start with it, the lead lines of this one thin out first
            ([n, n, n, n.saturating_sub(2), n.saturating_sub(2)], [n; 5])
        };
        // double or half time keeps the pulse: that step happens when the next section arrives, the rest glides
        let r = next.bpm / self.bpm;
        let factor = [1.0f32, 2.0, 0.5].into_iter().min_by(|x, y| (r / x).ln().abs().partial_cmp(&(r / y).ln().abs()).unwrap()).unwrap();
        let mut m = self.clone();
        m.chords = a.chords.clone();
        m.morph = Some(Box::new(Morph { a, b, a_end, b_start, bpm_to: next.bpm / factor }));
        m
    }

    /// The chord of the last bar of a hand-over, voiced close to the bar before it.
    fn pivot_chord(&self, next: &Section, before: &Chord) -> Chord {
        let sta = &STYLES[self.style];
        let size = sta.chord_size as usize;
        let center = before.notes[..before.n].iter().sum::<i32>() / before.n as i32;
        let pcs = |c: &Chord| -> Vec<i32> {
            let mut v: Vec<i32> = c.notes[..3].iter().map(|n| n.rem_euclid(12)).collect();
            v.sort();
            v
        };
        let mut want = Vec::new();
        build_chords(next.key, next.mode, &[4], 1, 3, 60, &mut want);
        let want = pcs(&want[0]);
        let mut best = 4u8;
        for d in 0..7u8 {
            let mut c = Vec::new();
            build_chords(self.key, self.mode, &[d], 1, 3, 60, &mut c);
            if pcs(&c[0]) == want {
                best = d;
                break;
            }
        }
        let mut v = Vec::new();
        build_chords(self.key, self.mode, &[best], 1, size, center, &mut v);
        v[0]
    }
}

#[derive(Clone)]
pub struct Morph {
    pub a: Section,
    pub b: Section,
    /// layer l plays from `a` for bars before a_end[l], from `b` from b_start[l] on
    pub a_end: [usize; 5],
    pub b_start: [usize; 5],
    pub bpm_to: f32,
}

pub struct Pad {
    pub rows: [[u8; 16]; 7],
}

const ROW_MIN: [f32; 10] = [0.0, 0.1, 0.3, 0.16, 0.38, 0.1, 0.3, 0.3, 0.2, 0.35];

fn clean(s: &str) -> Vec<u8> {
    s.bytes().filter(|b| *b != b' ').collect()
}

/// Notes of one bar. `energy` 0..1.
/// `fill`: this is the last bar before the section changes, so the drums may lead into the next one.
pub fn gen_bar(sec: &Section, bar: usize, energy: f32, pad: Option<&Pad>, fill: bool, out: &mut Vec<Ev>) {
    if let Some(m) = &sec.morph {
        out.clear();
        // the hand-over plays copies made when it began; a sung line needs the pass it is in now to develop
        let fresh = |x: &Section| -> Option<Section> {
            matches!(STYLES[x.style].melody.kind, MelKind::Song).then(|| Section { pass: sec.pass, ..x.clone() })
        };
        let (fa, fb) = (fresh(&m.a), fresh(&m.b));
        let (ma, mb) = (fa.as_ref().unwrap_or(&m.a), fb.as_ref().unwrap_or(&m.b));
        gen_into(ma, bar, energy, pad, false, sec.melody, out);
        out.retain(|ev| bar < m.a_end[ev.layer as usize]);
        let mut tmp = Vec::new();
        gen_into(mb, bar, energy, pad, fill, sec.melody, &mut tmp);
        out.extend(tmp.into_iter().filter(|ev| bar >= m.b_start[ev.layer as usize]));
        out.sort_by(|a, b| a.t.partial_cmp(&b.t).unwrap_or(std::cmp::Ordering::Equal));
        return;
    }
    gen_into(sec, bar, energy, pad, fill, sec.melody, out);
}

fn gen_into(sec: &Section, bar: usize, energy: f32, pad: Option<&Pad>, fill: bool, melody: bool, out: &mut Vec<Ev>) {
    out.clear();
    let st = &STYLES[sec.style];
    let e = energy.clamp(0.0, 1.0);
    let chord = sec.chords[bar % sec.chords.len()];
    let next_chord = sec.chords[(bar + 1) % sec.chords.len()];
    let lr = |l: u8| Rng::new(mix(sec.seed as u64 ^ 0xABCD, (bar as u64) << 8 | l as u64));
    gen_drums(sec, st, fill, e, pad, &mut lr(L_DRUMS), out);
    gen_bass(sec, st, &chord, &next_chord, e, &mut lr(L_BASS), out);
    gen_hits(st, st.chords, sec.cv, &chord, e, 0.0, L_CHORDS, &mut lr(L_CHORDS), out);
    gen_melody(sec, st, &chord, bar, e, melody, &mut lr(L_MELODY), out);
    gen_hits(st, st.extra, sec.xv, &chord, e, if st.toon { 0.15 } else { 0.35 }, L_EXTRA, &mut lr(L_EXTRA), out);
    out.sort_by(|a, b| a.t.partial_cmp(&b.t).unwrap_or(std::cmp::Ordering::Equal));
}

fn step_time(st: &Style, i: usize, n: usize, human: &mut Rng) -> f32 {
    let sl = st.bpb as f32 / n as f32;
    let mut t = i as f32 * sl;
    if n == 16 && i % 2 == 1 {
        t += st.swing * sl;
    }
    t + human.range(-0.004, 0.004)
}

fn gen_drums(sec: &Section, st: &Style, fill: bool, e: f32, pad: Option<&Pad>, rng: &mut Rng, out: &mut Vec<Ev>) {
    let bpb = st.bpb as f32;
    let fill = fill && st.fill && e > 0.3 && pad.is_none();
    // in a fill bar the snare-like rows give way to the roll in the last beat; kick and hats keep the groove going
    let cut = if fill { bpb * 0.75 } else { f32::MAX };
    if let Some(p) = pad {
        for (r, row) in p.rows.iter().enumerate() {
            for (i, &c) in row.iter().enumerate() {
                if c == 0 {
                    continue;
                }
                let t = i as f32 * bpb / 16.0;
                let vel = if c == 2 { 0.95 } else { 0.5 } * rng.range(0.92, 1.0);
                out.push(Ev { t, vel, layer: L_DRUMS, kind: Kind::Hit { perc: st.kit.row[r], pan: 0.0 } });
            }
        }
        return;
    }
    if st.drums.is_empty() || e < 0.04 {
        return;
    }
    let grid = &st.drums[sec.dv % st.drums.len()];
    for (r, pat) in grid.iter().enumerate() {
        if pat.is_empty() || e < ROW_MIN[r] {
            continue;
        }
        let cells = clean(pat);
        let n = cells.len();
        for (i, &c) in cells.iter().enumerate() {
            if c == b'.' || c == b'-' {
                continue;
            }
            let t = step_time(st, i, n, rng);
            // judged on the grid position, not the jittered time, or a hit just before the cut slips through
            if matches!(r, 1 | 2 | 5 | 6) && i as f32 * bpb / n as f32 >= cut - 1e-4 {
                continue;
            }
            let base = if c == b'x' { 0.92 } else { 0.5 };
            let vel = base * rng.range(0.9, 1.02) * (0.85 + 0.15 * e);
            out.push(Ev { t: t.max(0.0), vel, layer: L_DRUMS, kind: Kind::Hit { perc: st.kit.row[r], pan: 0.0 } });
        }
    }
    if fill {
        // four straight, soft snare hits in the last beat, growing a little
        let n = 4;
        for k in 0..n {
            let t = bpb * 0.75 + k as f32 * (bpb * 0.25) / n as f32;
            let vel = 0.25 + 0.25 * k as f32 / (n - 1) as f32;
            out.push(Ev { t, vel, layer: L_DRUMS, kind: Kind::Hit { perc: st.kit.row[1], pan: 0.0 } });
        }
    }
}

fn bass_note(c: &Chord, ch: u8, next: &Chord, lo: i32) -> Option<i32> {
    let root = c.root;
    let m = match ch {
        b'1' | b'g' => root,
        b'5' => root + 7,
        b'8' => root + 12,
        b'3' => c.notes[1] - 12,
        b'7' => (if c.n > 3 { c.notes[3] } else { c.notes[0] + 10 }) - 12,
        b'a' => next.root + if next.root >= root { -1 } else { 1 },
        _ => return None,
    };
    let mut m = m;
    while m < lo {
        m += 12;
    }
    while m > lo + 17 {
        m -= 12;
    }
    Some(m)
}

fn gen_bass(sec: &Section, st: &Style, c: &Chord, next: &Chord, e: f32, rng: &mut Rng, out: &mut Vec<Ev>) {
    if e < 0.05 {
        return;
    }
    let bpb = st.bpb as f32;
    match st.bass {
        Bass::None => {}
        Bass::Pat(patch, pats, oct) => {
            let cells = clean(pats[sec.bv % pats.len()]);
            let n = cells.len();
            let sl = bpb / n as f32;
            let lo = 28 + oct;
            for (i, &ch) in cells.iter().enumerate() {
                if matches!(ch, b'.' | b'-') {
                    continue;
                }
                let Some(m) = bass_note(c, ch, next, lo) else { continue };
                let mut len = 1;
                while i + len < n && cells[i + len] == b'-' {
                    len += 1;
                }
                let t = step_time(st, i, n, rng);
                let vel = if ch == b'g' { 0.5 } else { 0.85 } * rng.range(0.92, 1.0);
                out.push(Ev { t, vel, layer: L_BASS, kind: Kind::Note { patch, midi: m as f32, dur: (len as f32 * sl * 0.92).max(0.08) } });
            }
        }
        Bass::Walk(patch) => {
            // four notes a bar (twelve-step grid: one per beat): root, chord tone, scale tone, approach to the next root
            let beats = st.bpb as usize;
            for b in 0..beats {
                let m = match b {
                    0 => c.root,
                    1 => c.notes[1] - 12,
                    2 => c.notes[2] - 12 + if rng.chance(0.3) { 0 } else { 0 },
                    _ => next.root + if next.root >= c.root { -1 } else { 1 },
                };
                let mut m = m;
                while m < 31 {
                    m += 12;
                }
                while m > 50 {
                    m -= 12;
                }
                let vel = (if b == 0 { 0.9 } else { 0.75 }) * rng.range(0.94, 1.0);
                out.push(Ev { t: b as f32 + rng.range(-0.01, 0.01), vel, layer: L_BASS, kind: Kind::Note { patch, midi: m as f32, dur: 0.92 } });
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn gen_hits(st: &Style, hits: Hits, var: usize, c: &Chord, e: f32, min_e: f32, layer: u8, rng: &mut Rng, out: &mut Vec<Ev>) {
    let bpb = st.bpb as f32;
    if e < min_e {
        return;
    }
    match hits {
        Hits::None => {}
        Hits::Drone(patch) => {
            if e > 0.1 {
                for (k, off) in [0i32, 7].iter().enumerate() {
                    out.push(Ev { t: 0.0, vel: 0.6 - 0.1 * k as f32, layer, kind: Kind::Note { patch, midi: (c.root + 12 + off) as f32, dur: bpb * 1.05 } });
                }
            }
        }
        Hits::Bells(patch, per_bar, lo, hi) => {
            let scale_note = |rng: &mut Rng| {
                let ct = c.notes[rng.int(c.n as u32) as usize];
                let mut m = ct;
                while m < lo {
                    m += 12;
                }
                while m > hi {
                    m -= 12;
                }
                m
            };
            let count = per_bar * (0.4 + e);
            let mut k = count;
            while k > 0.0 {
                if k >= 1.0 || rng.chance(k) {
                    let t = (rng.int((st.steps as u32).max(4)) as f32) * bpb / st.steps as f32;
                    out.push(Ev { t, vel: rng.range(0.35, 0.65), layer, kind: Kind::Note { patch, midi: scale_note(rng) as f32, dur: 1.5 } });
                }
                k -= 1.0;
            }
        }
        Hits::Pat(patch, pats, oct, strum) => {
            let mut cells = clean(pats[var % pats.len()]);
            // an arpeggio line (digits, no ties) is turned around, shifted or both, differently in every section
            if layer == L_EXTRA && !st.toon && cells.iter().any(|c| (b'1'..=b'5').contains(c)) && !cells.contains(&b'-') {
                let k = (var / pats.len()) % 4;
                if k & 1 == 1 {
                    cells.reverse();
                }
                if k >= 2 {
                    let sh = cells.len() / 4;
                    cells.rotate_left(sh);
                }
            }
            let n = cells.len();
            let sl = bpb / n as f32;
            for (i, &ch) in cells.iter().enumerate() {
                if matches!(ch, b'.' | b'-') {
                    continue;
                }
                let mut len = 1;
                while i + len < n && cells[i + len] == b'-' {
                    len += 1;
                }
                let t0 = step_time(st, i, n, rng);
                let dur = (len as f32 * sl * 0.95).max(0.1);
                let vel = (if ch == b'o' { 0.55 } else { 0.8 }) * rng.range(0.9, 1.0) * (0.75 + 0.25 * e);
                match ch {
                    b'x' | b'o' => {
                        for k in 0..c.n {
                            out.push(Ev { t: t0 + strum * k as f32, vel, layer, kind: Kind::Note { patch, midi: (c.notes[k] + oct * 12) as f32, dur } });
                        }
                    }
                    b'1'..=b'5' => {
                        let idx = (ch - b'1') as usize;
                        let m = c.notes[idx % c.n] + 12 * (idx / c.n) as i32 + oct * 12;
                        out.push(Ev { t: t0, vel: vel * 0.9, layer, kind: Kind::Note { patch, midi: m as f32, dur } });
                    }
                    _ => {}
                }
            }
        }
    }
}

fn fold(mut m: i32, lo: i32, hi: i32) -> i32 {
    while m > hi {
        m -= 12;
    }
    while m < lo {
        m += 12;
    }
    m
}

/// The chord tone, in scale steps above the chord root, nearest to `off` (triad: 1 3 5 8; a seventh chord adds the 7th).
fn nearest_tone(off: i32, chord_notes: usize) -> i32 {
    const TONES: [i32; 6] = [0, 2, 4, 6, 7, 9];
    let n = match chord_notes {
        0..=3 => 4,
        4 => 5,
        _ => 6,
    };
    let set: &[i32] = if chord_notes == 3 { &[0, 2, 4, 7] } else { &TONES[..n] };
    *set.iter().min_by_key(|t| ((**t - off).abs(), **t)).unwrap()
}

fn gen_melody(sec: &Section, st: &Style, c: &Chord, bar: usize, e: f32, on: bool, rng: &mut Rng, out: &mut Vec<Ev>) {
    let mut mel = st.melody;
    let mut shift = 0;
    if !st.leads.is_empty() {
        // one instrument per pass, the world picks where the band starts; some play an octave down
        (mel.patch, shift) = st.leads[(sec.pass + sec.dv) % st.leads.len()];
    }
    if matches!(mel.kind, MelKind::None) || e < 0.2 || !on {
        return;
    }
    let bpb = st.bpb as f32;
    let base = 60 + sec.key as i32; // degree 0 near middle C
    let lead_pc = (sec.key as i32 + MODES[MINOR as usize][6]).rem_euclid(12);
    // a high register is most of what makes a melody grating: keep it in the middle of the keyboard
    let (lo, hi) = (mel.lo.min(mel.hi.min(MELODY_TOP) - 14).max(55), mel.hi.min(MELODY_TOP));
    let pitch = |off: i32| {
        let mut m = fold(degree_to_midi(base - 12, sec.mode, c.degree + off), lo, hi);
        // a borrowed chord: scale notes a half step from one of its tones give way to it
        if c.borrowed {
            for n in c.notes[..c.n].iter() {
                match (m - n).rem_euclid(12) {
                    1 => m -= 1,
                    11 => m += 1,
                    _ => {}
                }
            }
        }
        // over the major V of a minor cadence the melody uses the leading tone too
        if sec.lead && c.degree.rem_euclid(7) == 4 && m.rem_euclid(12) == lead_pc {
            m += 1;
        }
        m as f32
    };
    // phrase shape: A A B A'. The tune keeps going bar after bar; the last bar of a phrase is a breath and plays only
    // its first half. The sparse styles are sparse on purpose: single bars are left empty there.
    let pos = bar % 4;
    if matches!(mel.kind, MelKind::Sparse) && !rng.chance((0.45 + e).min(1.0)) {
        return;
    }
    let breath = pos == 3 && rng.chance(mel.rest);
    match mel.kind {
        MelKind::Motif => {
            let rh = sec.rh[if pos == 2 { 1 } else { 0 }];
            let mut cells = clean(mel.rhythms[rh % mel.rhythms.len()]);
            // every section bends its rhythm a little (same for each repeat inside the section), so variants differ
            // in feel and not only in pitch
            let mut vr = Rng::new(mix(sec.seed as u64 ^ 0x7177, rh as u64 + 31 * (pos == 2) as u64));
            for i in 1..cells.len() {
                let tied = cells[i] == b'-' || cells.get(i + 1) == Some(&b'-');
                if tied {
                    continue;
                }
                let near = |d: usize| (i >= d && cells[i - d] == b'x') || cells.get(i + d) == Some(&b'x');
                if cells[i] == b'x' && (near(1) || near(2)) && vr.chance(0.22) {
                    cells[i] = b'.';
                } else if cells[i] == b'.' && i % 2 == 0 && cells[i - 1] == b'.' && vr.chance(0.14) {
                    cells[i] = b'x';
                }
            }
            let n = cells.len();
            let sl = bpb / n as f32;
            let spb = (n / st.bpb as usize).max(1);
            let start = if pos == 2 { 8 } else { 0 };
            let mut k = 0;
            for (i, &ch) in cells.iter().enumerate() {
                if matches!(ch, b'.' | b'-') {
                    continue;
                }
                let mut len = 1;
                while i + len < n && cells[i + len] == b'-' {
                    len += 1;
                }
                let mut off = sec.motif[(start + k) % 16] as i32;
                // notes on the beat and long notes are chord tones; the notes in between may pass through the scale
                if i % spb == 0 || len > 1 {
                    off = nearest_tone(off, c.n);
                }
                // the last note of the answer lands on the chord
                if pos == 3 && i + len >= n - 1 {
                    off = 0;
                }
                k += 1;
                let t = step_time(st, i, n, rng);
                let vel = (if ch == b'o' { 0.55 } else { 0.78 }) * rng.range(0.92, 1.0) * (0.7 + 0.3 * e);
                out.push(Ev { t, vel, layer: L_MELODY, kind: Kind::Note { patch: mel.patch, midi: pitch(off) + shift as f32, dur: (len as f32 * sl * mel.hold).max(0.1) } });
            }
            if st.toon {
                // a swung pickup slides up a half step into the next note
                let at: Vec<usize> = out.iter().enumerate().filter(|(_, e)| e.layer == L_MELODY).map(|(i, _)| i).collect();
                for w in at.windows(2) {
                    let (a, b) = (w[0], w[1]);
                    let gap = out[b].t - out[a].t;
                    if gap > 0.0 && gap < sl * 1.2 && ((out[a].t / sl).round() as usize) % 3 == 2 && rng.chance(0.45) {
                        if let (Kind::Note { midi: mb, .. }, Kind::Note { patch, dur, .. }) = (out[b].kind, out[a].kind) {
                            out[a].kind = Kind::Note { patch, midi: mb - 1.0, dur };
                        }
                    }
                }
            }
        }
        MelKind::Song => {
            // A sung line. Each bar of the four-bar phrase reads its own stretch of the motif: A states it, A' sings
            // the same shape over the next chord, B climbs to the high point, the end holds a long note. The first
            // phrase of the section ends open (on the fifth), the second comes home (on the root). Each pass takes the
            // next of four variations (A' a step higher, a higher B, a turn before the end, an answer in the second
            // phrase), so two passes in a row never sing the same tune.
            let r = mel.rhythms;
            let var = (sec.pass + sec.dv) % 4;
            let second = bar % 8 >= 4;
            let cells = clean(match pos {
                0 | 1 => r[(sec.rh[0] + (var == 2) as usize + (second && var == 3) as usize) % 3],
                2 => r[3 + (sec.rh[1] + (var == 1) as usize) % 2],
                _ => r[5 + (sec.rh[0] + var) % 2],
            });
            let n = cells.len();
            let sl = bpb / n as f32;
            let spb = (n / st.bpb as usize).max(1);
            let start = [0usize, 0, 8, 4][pos] + if second { [4, 4, 2, 0][pos] } else { 0 } + if second && var == 3 && pos < 2 { 8 } else { 0 };
            let bend = match (pos, var) {
                (1, 0) | (0, 1) => 1,
                (3, 2) | (1, 3) => -1,
                _ => 0,
            };
            let lift = if pos == 2 { if var == 1 { 4 } else { 2 } } else { 0 };
            let notes: Vec<(usize, usize)> = (0..n)
                .filter(|&i| cells[i] == b'x')
                .map(|i| {
                    let mut len = 1;
                    while i + len < n && cells[i + len] == b'-' {
                        len += 1;
                    }
                    (i, len)
                })
                .collect();
            // the range fold must not turn a step into a big jump: stay within a fifth of the last note
            let near = |m: f32, pm: Option<f32>| {
                let mut m = m;
                if let Some(pm) = pm {
                    while m - pm > 7.0 && m - 12.0 >= lo as f32 {
                        m -= 12.0;
                    }
                    while pm - m > 7.0 && m + 12.0 <= hi as f32 {
                        m += 12.0;
                    }
                }
                m
            };
            let (mut prev, mut prev_m, mut same) = (None::<i32>, None::<f32>, 0);
            for (k, &(i, len)) in notes.iter().enumerate() {
                let last = pos == 3 && k + 1 == notes.len();
                let mut off = sec.motif[(start + k) % 16] as i32 + bend + lift * k as i32 / notes.len().max(1) as i32;
                if let Some(p) = prev {
                    // a singer moves by steps and small skips
                    off = off.clamp(p - 3, p + 3);
                }
                if i % spb == 0 || len > 2 {
                    off = nearest_tone(off, c.n);
                }
                if last {
                    off = if second { 0 } else { 4 };
                }
                let mut m = near(pitch(off), prev_m);
                // and does not sit on one note: a third repeat steps to the neighbour instead
                if prev_m == Some(m) && same >= 1 && !last {
                    let dir = if sec.motif[(start + k + 1) % 16] as i32 >= off { 1 } else { -1 };
                    off += dir;
                    m = near(pitch(off), prev_m);
                }
                same = if prev_m == Some(m) { same + 1 } else { 0 };
                prev = Some(off);
                prev_m = Some(m);
                let t = step_time(st, i, n, rng);
                let swell = [0.62, 0.68, 0.8, 0.66][pos] + if len > 2 { 0.08 } else { 0.0 };
                let vel = swell * rng.range(0.93, 1.0) * (0.7 + 0.3 * e);
                out.push(Ev { t, vel, layer: L_MELODY, kind: Kind::Note { patch: mel.patch, midi: m + shift as f32, dur: (len as f32 * sl * mel.hold).max(0.1) } });
            }
        }
        MelKind::Run => {
            let n = st.steps as usize;
            let sl = bpb / n as f32;
            // direction, height and the chord tones on the beats come from the section, so each variant runs its own line
            let flip = sec.rh[0] % 2 == 1;
            let up = (bar % 2 == 0) != flip;
            let top = 4 + ((bar + sec.rh[1]) % 4) as i32;
            let lift = (sec.motif[0] as i32).rem_euclid(3);
            for i in 0..n {
                // a zig-zag through the scale that lands on a chord tone at the downbeat of each beat group
                let phase = (i % 8) as i32;
                let tri = phase.min(7 - phase) * (1 + ((sec.rh[0] / 2) % 2) as i32);
                let off = if up { tri + 2 + lift } else { top - tri };
                // on the beat the line settles on the nearest chord tone, nudged by the section's motif, so it never leaps far
                let off = if i % 4 == 0 { nearest_tone(off + (sec.motif[(i / 4 + bar * 2) % 16] as i32).rem_euclid(3) - 1, c.n) } else { off };
                let vel = (if i % 4 == 0 { 0.8 } else { 0.6 }) * rng.range(0.92, 1.0);
                out.push(Ev { t: i as f32 * sl, vel, layer: L_MELODY, kind: Kind::Note { patch: mel.patch, midi: pitch(off), dur: sl * mel.hold } });
            }
        }
        MelKind::Sparse => {
            // a few long notes per bar. Where they fall, which chord tones they use and how long they ring is set per
            // section, so two variants of the same style do not trace the same line.
            const SPOTS: [[f32; 3]; 5] = [[0.0, 2.0, 3.0], [0.0, 1.5, 3.0], [0.5, 2.0, 3.5], [1.0, 2.5, 0.0], [0.0, 1.0, 2.5]];
            let spots = SPOTS[sec.rh[0] % SPOTS.len()];
            let count = 1 + rng.int(2) as usize + (e > 0.6) as usize;
            for k in 0..count {
                let t = (spots[(k + bar) % 3]).min(bpb - 0.5);
                let off = nearest_tone(sec.motif[(bar * 3 + k) % 16] as i32, c.n);
                let dur = bpb * (0.35 + 0.1 * ((sec.rh[1] + k) % 5) as f32);
                out.push(Ev { t, vel: rng.range(0.5, 0.75), layer: L_MELODY, kind: Kind::Note { patch: mel.patch, midi: pitch(off), dur } });
            }
        }
        MelKind::None => {}
    }
    if breath {
        out.retain(|ev| ev.layer != L_MELODY || ev.t < bpb * 0.5);
    }
}

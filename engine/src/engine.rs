//! The whole instrument: sequencing, voices, effects, ambience, limiter. `render` is called once per audio block.
use crate::ambience::{self, Ambience};
use crate::compose::*;
use crate::dsp::*;
use crate::rng::{mix, Rng};
use crate::styles::*;
use crate::synth::Voice;
use crate::theory::*;

pub const MAXF: usize = 512;
const VOICES: usize = 64;
const NLAYERS: usize = 5;
/// How each layer sits in the mix, indexed by layer (drums, bass, chords, melody, extra).
/// The bass is balanced by ear: its raw patches carry most of the energy of a piece.
/// The melody is a layer behind, not a lead: a little quieter, darker, lower.
struct LayerMix {
    gain: f32,
    bright: f32,
    /// an extra low-pass on the voice, in Hz
    lpf: Option<f32>,
}
const LAYER_MIX: [LayerMix; NLAYERS] = [
    LayerMix { gain: 1.0, bright: 1.0, lpf: None },
    LayerMix { gain: 0.4, bright: 1.0, lpf: None },
    LayerMix { gain: 1.0, bright: 1.0, lpf: None },
    LayerMix { gain: 0.85, bright: 0.75, lpf: Some(2800.0) },
    LayerMix { gain: 1.0, bright: 1.0, lpf: None },
];

pub struct Engine {
    pub sr: f32,
    voices: Vec<Voice>,
    rev: Reverb,
    dly: Delay,
    lim: Limiter,
    dc: [Dc; 2],
    soft: [Svf; 2],
    agc_pow: f32,
    agc_gain: f32,
    /// the slow levelling of the music; switched off only to measure a style's raw loudness
    pub agc_on: bool,
    open: [Svf; 2],
    dl: Vec<f32>,
    dr: Vec<f32>,
    rv: Vec<f32>,
    dy: Vec<f32>,
    amb: Ambience,
    ambl: Vec<f32>,
    ambr: Vec<f32>,
    pub out: Vec<f32>,
    // transport
    pub playing: bool,
    started: bool,
    play_gain: Smooth,
    music_on: bool,
    music_vol: Smooth,
    // music state
    cur: Section,
    /// the section this one is handing over to during its last pass
    upcoming: Option<Section>,
    bar: usize,
    beat: f64,
    repeat: u32,
    /// the melody comes and goes: on or off now, and for how many more passes (a pass = one run through a section)
    mel_on: bool,
    /// the level trim of the style, glided so a change of style or a hand-over never steps the whole mix
    trim_cur: f32,
    mel_left: u32,
    passes: usize,
    evs: Vec<Ev>,
    ei: usize,
    pending: Option<Section>,
    pending_style: i32,
    recent: Vec<usize>,
    age: u64,
    rng: Rng,
    // settings
    pub style: usize,
    pub medley: bool,
    pub mask: u64,
    pub energy: f32,
    tempo: Smooth,
    softness: Smooth,
    muted: u8,
    pad: Pad,
    pad_on: bool,
    open_fc: f32,
    open_on: bool,
    // meters
    pub status: [u32; 24],
    section_count: u32,
    nan_count: u32,
    clip_count: u32,
    steals: u32,
    /// notes and hits started per layer (for tests: must equal what the bars contain)
    pub triggered: [u64; 5],
    peak: f32,
    blocks: u32,
}

/// The tempo of the next style: its range's closest match to this tempo, to double or to half of it (the pulse stays),
/// with a little room so variants do not all land on the same number. Never far from what is playing.
pub fn pick_next_bpm(old: f32, lo: f32, hi: f32, rng: &mut Rng) -> f32 {
    let mut best = (f32::MAX, old);
    for ratio in [1.0f32, 2.0, 0.5] {
        let target = old * ratio;
        let x = target.clamp(lo, hi);
        let miss = (x / target - 1.0).abs();
        if miss < best.0 - 1e-6 {
            best = (miss, target);
        }
    }
    let target = best.1;
    let (a, b) = ((target * 0.9).max(lo), (target * 1.1).min(hi));
    if a <= b { rng.range(a, b).round() } else { target.clamp(lo, hi).round() }
}

impl Engine {
    pub fn new(sr: f32, seed: u32) -> Self {
        let first = Section::new(0, seed, 0, MAJOR, 76.0);
        let mut e = Engine {
            sr,
            voices: (0..VOICES).map(|i| Voice::new(0x9E37_79B9u32.wrapping_mul(i as u32 + 1))).collect(),
            rev: Reverb::new(sr),
            dly: Delay::new(sr),
            lim: Limiter::new(sr, 0.88),
            dc: [Dc::new(), Dc::new()],
            soft: [Svf::default(); 2],
            agc_pow: 0.01,
            agc_gain: 1.0,
            agc_on: true,
            open: [Svf::default(); 2],
            dl: vec![0.0; MAXF],
            dr: vec![0.0; MAXF],
            rv: vec![0.0; MAXF],
            dy: vec![0.0; MAXF],
            amb: Ambience::new(sr, seed),
            ambl: vec![0.0; MAXF],
            ambr: vec![0.0; MAXF],
            out: vec![0.0; MAXF * 2],
            playing: false,
            started: false,
            play_gain: Smooth::new(0.0),
            music_on: true,
            music_vol: Smooth::new(0.65),
            cur: first,
            upcoming: None,
            bar: 0,
            beat: 0.0,
            repeat: 0,
            mel_on: true,
            trim_cur: STYLES[0].trim,
            mel_left: 0,
            passes: 0,
            evs: Vec::with_capacity(2048),
            ei: 0,
            pending: None,
            pending_style: -1,
            recent: Vec::new(),
            age: 0,
            rng: Rng::new(seed as u64),
            style: 0,
            medley: false,
            mask: u64::MAX >> 1,
            energy: 0.45,
            tempo: Smooth::new(1.0),
            softness: Smooth::new(0.3),
            muted: 0,
            pad: Pad { rows: [[0; 16]; 7] },
            pad_on: false,
            open_fc: 20000.0,
            open_on: false,
            status: [0; 24],
            section_count: 0,
            nan_count: 0,
            clip_count: 0,
            steals: 0,
            triggered: [0; 5],
            peak: 0.0,
            blocks: 0,
        };
        e.new_section_now(0, seed, None);
        e
    }

    // ---------- commands ----------
    pub fn set_playing(&mut self, on: bool) {
        if on && !self.playing {
            self.restart_music();
        }
        self.playing = on;
        self.play_gain.t = if on { 1.0 } else { 0.0 };
    }
    pub fn set_music_on(&mut self, on: bool) {
        if on && !self.music_on {
            self.restart_music();
        }
        self.music_on = on;
        if !on {
            self.quiet_voices(0.4);
        }
    }
    pub fn set_music_volume(&mut self, v: f32) {
        self.music_vol.t = v.clamp(0.0, 1.0);
    }
    pub fn set_ambience_master(&mut self, v: f32) {
        self.amb.master.t = v.clamp(0.0, 1.0);
    }
    pub fn set_ambience(&mut self, i: usize, v: f32) {
        self.amb.set_level(i, v);
    }
    pub fn set_energy(&mut self, v: f32) {
        self.energy = v.clamp(0.0, 1.0);
    }
    pub fn set_tempo(&mut self, v: f32) {
        self.tempo.t = v.clamp(0.7, 1.3);
    }
    pub fn set_softness(&mut self, v: f32) {
        self.softness.t = v.clamp(0.0, 1.0);
    }
    pub fn set_muted(&mut self, mask: u32) {
        let newly = (mask as u8) & !self.muted;
        self.muted = mask as u8;
        for layer in 0..NLAYERS as u8 {
            if newly & (1 << layer) != 0 {
                for v in self.voices.iter_mut().filter(|v| v.active && v.layer == layer) {
                    v.quick_release(0.12, self.sr);
                }
            }
        }
        self.regen_bar();
    }
    pub fn set_pad(&mut self, row: usize, step: usize, v: u8) {
        if row < 7 && step < 16 {
            self.pad.rows[row][step] = v.min(2);
        }
        self.regen_remaining();
    }
    pub fn set_pad_on(&mut self, on: bool) {
        self.pad_on = on;
        self.regen_remaining();
    }
    pub fn set_medley(&mut self, on: bool, mask: u64) {
        self.medley = on;
        self.mask = mask;
    }

    fn pick_mode(&mut self, style: usize) -> u8 {
        let modes = STYLES[style].modes;
        self.rng.pick(modes)
    }
    /// Choose a style from the user (takes effect at the next bar line).
    pub fn request_style(&mut self, style: usize, seed: u32, force_key: Option<(u8, u8, f32)>) {
        let style = style.min(STYLES.len() - 1);
        self.style = style;
        let (key, mode, bpm) = match force_key {
            Some(k) => k,
            None => {
                let mut r = Rng::new(mix(seed as u64, 4242));
                let key = r.int(12) as u8;
                let modes = STYLES[style].modes;
                let mode = r.pick(modes);
                let (lo, hi) = STYLES[style].bpm;
                (key, mode, r.range(lo as f32, hi as f32).round())
            }
        };
        let sec = Section::new(style, seed, key, mode, bpm);
        if self.playing && self.started {
            self.pending_style = style as i32;
            self.pending = Some(sec);
        } else {
            self.cur = sec;
            self.upcoming = None;
            self.pending = None;
            self.pending_style = -1;
            self.bar = 0;
            self.beat = 0.0;
            self.repeat = 0;
            self.section_count += 1;
            self.melody_restart();
            self.regen_bar();
        }
    }

    pub fn new_variation(&mut self, seed: u32) {
        let (key, mode, bpm) = (self.cur.key, self.cur.mode, self.cur.bpm);
        let style = self.cur.style;
        let mut r = Rng::new(mix(seed as u64, 99));
        let rel = related_keys(key, mode, mode);
        let key = if r.chance(0.5) { key } else { rel[r.int(4) as usize] };
        let (lo, hi) = STYLES[style].bpm;
        let bpm = (bpm * r.range(0.95, 1.05)).clamp(lo as f32, hi as f32).round();
        self.request_style(style, seed, Some((key, mode, bpm)));
    }

    fn restart_music(&mut self) {
        for v in self.voices.iter_mut() {
            v.active = false;
        }
        if let Some(p) = self.pending.take() {
            self.cur = p;
            self.upcoming = None;
            self.pending_style = -1;
        }
        self.bar = 0;
        self.beat = 0.0;
        self.repeat = 0;
        self.started = true;
        self.section_count += 1;
        self.open_on = true;
        self.open_fc = 500.0;
        self.melody_restart();
        self.regen_bar();
    }

    fn new_section_now(&mut self, style: usize, seed: u32, k: Option<(u8, u8, f32)>) {
        self.request_style(style, seed, k);
    }

    fn quiet_voices(&mut self, s: f32) {
        for v in self.voices.iter_mut() {
            v.quick_release(s, self.sr);
        }
    }

    /// A new pass begins. The melody is left out for a double section, comes in, and dies out again after a random
    /// number of passes, so the music seems to develop while you listen.
    fn melody_pass(&mut self) {
        if self.mel_left == 0 {
            self.mel_on = !self.mel_on;
            self.mel_left = if self.mel_on { 2 + self.rng.int(7) } else { 2 + self.rng.int(3) };
        }
        self.mel_left -= 1;
        self.cur.melody = self.mel_on;
        self.passes += 1;
        self.cur.pass = self.passes;
    }

    /// A fresh start (or a style picked by hand): one pass without melody, then it comes in.
    fn melody_restart(&mut self) {
        self.mel_on = false;
        self.mel_left = 1;
        self.melody_pass();
    }

    fn regen_bar(&mut self) {
        let mut evs = std::mem::take(&mut self.evs);
        let pad = if self.pad_on { Some(Pad { rows: self.pad.rows }) } else { None };
        let fill = self.cur.morph.is_some() && self.bar + 1 == self.cur.bars;
        gen_bar(&self.cur, self.bar, self.energy, pad.as_ref(), fill, &mut evs);
        self.evs = evs;
        // skip what already sounded earlier in this bar
        // at the very start of a bar nothing has sounded yet (notes may sit a hair before the downbeat: jitter)
        self.ei = if self.beat <= 0.0 { 0 } else { self.evs.iter().position(|e| e.t as f64 >= self.beat - 1e-4).unwrap_or(self.evs.len()) };
    }
    /// After a pad change: rebuild the rest of the current bar so the drums change at once.
    fn regen_remaining(&mut self) {
        self.regen_bar();
    }

    fn choose_next(&mut self) -> Section {
        let old = &self.cur;
        let old_style = old.style;
        let old_bpm = old.bpm;
        let (old_key, old_mode) = (old.key, old.mode);
        let old_motif = old.motif;
        let old_rh = old.rh;
        let seed = (self.rng.next() & 0xFF_FFFF) as u32;
        if self.medley {
            let mut cands: Vec<usize> = (0..STYLES.len()).filter(|i| self.mask & (1u64 << i) != 0).collect();
            if cands.is_empty() {
                cands.push(old_style);
            }
            // recently played styles wait their turn
            let wait = (cands.len() / 2).min(4);
            let fresh: Vec<usize> = cands.iter().copied().filter(|c| *c != old_style && !self.recent.iter().rev().take(wait).any(|r| r == c)).collect();
            let pool = if fresh.is_empty() { &cands } else { &fresh };
            let next = pool[self.rng.int(pool.len() as u32) as usize];
            let mode = self.pick_mode(next);
            let rel = related_keys(old_key, old_mode, mode);
            let key = rel[self.rng.int(4) as usize];
            let (lo, hi) = STYLES[next].bpm;
            let bpm = pick_next_bpm(old_bpm, lo as f32, hi as f32, &mut self.rng);
            self.style = next;
            self.recent.push(next);
            if self.recent.len() > 8 {
                self.recent.remove(0);
            }
            Section::new(next, seed, key, mode, bpm)
        } else {
            let rel = related_keys(old_key, old_mode, old_mode);
            let key = if self.rng.chance(0.6) { old_key } else { rel[self.rng.int(4) as usize] };
            let (lo, hi) = STYLES[old_style].bpm;
            let bpm = (old_bpm * self.rng.range(0.96, 1.04)).clamp(lo as f32, hi as f32).round();
            let mut next = Section::new(old_style, seed, key, old_mode, bpm);
            // a thread runs through the variants: the new tune keeps most of the old one and a rhythm
            // the sung line (Neon Grid) keeps less of it: it should sound new, not stuck
            let keep = if matches!(STYLES[old_style].melody.kind, MelKind::Song) { 0.4 } else { 0.7 };
            for i in 0..16 {
                next.motif[i] = if self.rng.chance(keep) { old_motif[i] } else { next.motif[i] };
            }
            next.rh[1] = old_rh[1];
            next
        }
    }

    fn next_bar(&mut self) {
        self.bar += 1;
        self.beat -= STYLES[self.cur.style].bpb as f64;
        if self.beat < 0.0 {
            self.beat = 0.0;
        }
        let mut new_pass = false;
        // a requested change takes over on the bar line; the old music rings out softly
        if let Some(p) = self.pending.take() {
            self.pending_style = -1;
            self.quiet_voices(0.45);
            self.cur = p;
            self.upcoming = None;
            self.bar = 0;
            self.repeat = 0;
            self.section_count += 1;
            self.open_on = true;
            self.open_fc = 500.0;
            self.melody_restart();
        } else if self.bar >= self.cur.bars {
            self.bar = 0;
            new_pass = true;
            if self.cur.morph.is_some() {
                // the hand-over is over: the next section starts as itself, on its first bar
                self.repeat = 0;
                self.cur = match self.upcoming.take() {
                    Some(n) => n,
                    None => self.choose_next(),
                };
                self.section_count += 1;
            } else {
                self.repeat += 1;
                if self.repeat >= 2 {
                    // two clean passes are done: one more section of the same length hands over to the next
                    let next = self.choose_next();
                    self.cur = self.cur.with_morph(&next);
                    self.upcoming = Some(next);
                }
            }
        }
        // a section that carries on into its next pass or into another section: the melody arc moves on
        if new_pass {
            self.melody_pass();
        }
        // everything of the new bar starts here, also notes at exactly the downbeat or a hair before it (jitter):
        // `run_music` plays whatever is due at once
        self.regen_bar();
        self.ei = 0;
        // delay repeats on the dotted eighth of the new tempo
        self.dly.time = (60.0 / self.cur_bpm_raw() * 0.75).clamp(0.12, 1.2);
    }

    /// The slow levelling gain right now.
    pub fn agc_gain(&self) -> f32 {
        self.agc_gain
    }

    /// The level trim in use right now (glided).
    pub fn current_trim(&self) -> f32 {
        self.trim_cur
    }

    /// The tempo right now (it glides during a hand-over pass).
    pub fn current_bpm(&self) -> f32 {
        self.cur_bpm_raw()
    }

    fn cur_bpm_raw(&self) -> f32 {
        if let Some(m) = &self.cur.morph {
            // the tempo glides to the next section's through the whole hand-over pass
            let p = ((self.bar as f32 + (self.beat as f32 / STYLES[self.cur.style].bpb as f32)) / self.cur.bars as f32).clamp(0.0, 1.0);
            let p = p * p * (3.0 - 2.0 * p);
            self.cur.bpm + (m.bpm_to - self.cur.bpm) * p
        } else {
            self.cur.bpm
        }
    }

    fn alloc_voice(&mut self) -> usize {
        if let Some(i) = self.voices.iter().position(|v| !v.active) {
            return i;
        }
        self.steals += 1;
        let mut best = 0;
        let mut lv = f32::MAX;
        for (i, v) in self.voices.iter().enumerate() {
            let l = v.level * if v.layer == L_DRUMS { 1.5 } else { 1.0 };
            if l < lv {
                lv = l;
                best = i;
            }
        }
        best
    }

    pub fn section(&self) -> &Section {
        &self.cur
    }

    fn trigger(&mut self, ev: Ev, bpm: f32) {
        if self.muted & (1 << ev.layer) != 0 {
            return;
        }
        self.triggered[(ev.layer as usize).min(4)] += 1;
        let idx = self.alloc_voice();
        self.age += 1;
        let sr = self.sr;
        let age = self.age;
        let bright = 0.55 + 0.9 * self.energy;
        let v = &mut self.voices[idx];
        match ev.kind {
            Kind::Note { patch, midi, dur } => {
                let mix = &LAYER_MIX[(ev.layer as usize).min(NLAYERS - 1)];
                v.start_note(patch, midi, ev.vel * mix.gain, dur * 60.0 / bpm, sr, bright * mix.bright, ev.layer, age);
                if let Some(fc) = mix.lpf {
                    v.soften(fc);
                }
            }
            Kind::Hit { perc, pan } => v.start_perc(perc, ev.vel, sr, ev.layer, age, pan, 1.0),
        }
    }

    // ---------- audio ----------
    /// The style's loudness trim; across a morph it glides from one style's to the other's.
    fn trim_target(&self) -> f32 {
        match &self.cur.morph {
            Some(m) => {
                let p = ((self.bar as f32 + (self.beat as f32 / STYLES[self.cur.style].bpb as f32)) / self.cur.bars as f32).clamp(0.0, 1.0);
                let p = p * p * (3.0 - 2.0 * p);
                STYLES[self.cur.style].trim + (STYLES[m.b.style].trim - STYLES[self.cur.style].trim) * p
            }
            None => STYLES[self.cur.style].trim,
        }
    }

    /// Opens the new section's sound over about one bar.
    fn open_up(&mut self, n: usize) {
        if self.open_on {
            let steps = n as f32 / self.sr;
            self.open_fc *= (3.5 * steps).exp();
            if self.open_fc > 18000.0 {
                self.open_on = false;
                self.open[0] = Svf::default();
                self.open[1] = Svf::default();
            }
        }
    }

    pub fn render(&mut self, n: usize) {
        let n = n.min(MAXF);
        self.blocks = self.blocks.wrapping_add(1);
        let sr = self.sr;
        self.dl[..n].fill(0.0);
        self.dr[..n].fill(0.0);
        self.rv[..n].fill(0.0);
        self.dy[..n].fill(0.0);
        self.ambl[..n].fill(0.0);
        self.ambr[..n].fill(0.0);
        let idle = !self.playing && self.play_gain.v < 1e-4;
        if idle {
            self.out[..n * 2].fill(0.0);
            self.update_status();
            return;
        }
        if self.music_on && self.playing {
            self.run_music(n);
        } else {
            // still let ringing notes finish
            for v in self.voices.iter_mut().filter(|v| v.active) {
                v.render(n, sr, &mut self.dl[..n], &mut self.dr[..n], &mut self.rv[..n], &mut self.dy[..n]);
            }
        }
        let (mut al, mut ar) = (std::mem::take(&mut self.ambl), std::mem::take(&mut self.ambr));
        self.amb.render(n, &mut al, &mut ar);
        let soft_fc = 20000.0 * 0.125f32.powf(self.softness.v);
        let soft_c = SvfCoef::new(soft_fc, 0.62, sr);
        let open_c = SvfCoef::new(self.open_fc, 0.62, sr);
        let a_vol = 1.0 - (-1.0 / (0.03 * sr)).exp();
        let a_soft = 1.0 - (-1.0 / (0.2 * sr)).exp();
        let agc_a = 1.0 - (-1.0 / (2.5 * sr)).exp();
        let agc_g = 1.0 - (-1.0 / (3.0 * sr)).exp();
        let trim_target = self.trim_target();
        let a_trim = 1.0 - (-1.0 / (1.0 * sr)).exp();
        let wet = 0.85;
        for i in 0..n {
            let (rl, rr) = self.rev.run(self.rv[i]);
            let (dyl, dyr) = self.dly.run(self.dy[i]);
            let mut ml = self.dl[i] + rl * wet + dyl * 0.7;
            let mut mr = self.dr[i] + rr * wet + dyr * 0.7;
            ml = self.soft[0].low(&soft_c, ml);
            mr = self.soft[1].low(&soft_c, mr);
            if self.open_on {
                ml = self.open[0].low(&open_c, ml);
                mr = self.open[1].low(&open_c, mr);
            }
            // a slow levelling of the music (not the noise) so pieces of different seeds and styles sit at one loudness
            self.trim_cur += (trim_target - self.trim_cur) * a_trim;
            ml *= self.trim_cur;
            mr *= self.trim_cur;
            self.agc_pow += (0.5 * (ml * ml + mr * mr) - self.agc_pow) * agc_a;
            if self.agc_on && self.agc_pow > 0.00002 {
                let want = (0.146 / self.agc_pow.sqrt()).clamp(0.6, 2.6); // 0.146 x the default volume 0.65 = 0.095
                self.agc_gain += (want - self.agc_gain) * agc_g;
            }
            ml *= self.agc_gain;
            mr *= self.agc_gain;
            let mv = self.music_vol.step(a_vol);
            let pg = self.play_gain.step(a_vol);
            self.softness.step(a_soft);
            self.tempo.step(a_soft * 0.2);
            let (mut l, mut r) = (ml * mv + al[i], mr * mv + ar[i]);
            l = self.dc[0].run(l) * pg;
            r = self.dc[1].run(r) * pg;
            let (l, r) = self.lim.run(l, r);
            let (l, r) = if l.is_finite() && r.is_finite() { (l, r) } else { self.nan_count += 1; (0.0, 0.0) };
            let p = l.abs().max(r.abs());
            if p > 0.98 {
                self.clip_count += 1;
            }
            self.peak = self.peak.max(p);
            self.out[i] = l;
            self.out[MAXF + i] = r;
        }
        self.ambl = al;
        self.ambr = ar;
        self.open_up(n);
        self.update_status();
    }

    fn run_music(&mut self, n: usize) {
        let sr = self.sr;
        let mut done = 0;
        let mut guard = 0;
        while done < n {
            guard += 1;
            if guard > 4096 {
                break;
            }
            let bpb = STYLES[self.cur.style].bpb as f64;
            let bpm = self.cur_bpm_raw() * self.tempo.v;
            let bpf = bpm as f64 / 60.0 / sr as f64;
            // events due now
            while self.ei < self.evs.len() && (self.evs[self.ei].t as f64) <= self.beat + 1e-6 {
                let ev = self.evs[self.ei];
                self.ei += 1;
                self.trigger(ev, bpm);
            }
            let to_bar = (((bpb - self.beat) / bpf).ceil() as usize).max(1);
            let to_ev = if self.ei < self.evs.len() { (((self.evs[self.ei].t as f64 - self.beat) / bpf).ceil() as usize).max(1) } else { usize::MAX };
            let chunk = (n - done).min(to_bar).min(to_ev);
            for v in self.voices.iter_mut().filter(|v| v.active) {
                v.render(chunk, sr, &mut self.dl[done..done + chunk], &mut self.dr[done..done + chunk], &mut self.rv[done..done + chunk], &mut self.dy[done..done + chunk]);
            }
            self.beat += chunk as f64 * bpf;
            done += chunk;
            if self.beat >= bpb - 1e-9 {
                self.next_bar();
            }
        }
    }

    fn update_status(&mut self) {
        let s = &mut self.status;
        let sec = &self.cur;
        s[0] = self.bar as u32;
        s[1] = sec.style as u32;
        s[2] = sec.key as u32;
        s[3] = sec.mode as u32;
        s[4] = (sec.bpm * 100.0) as u32;
        s[5] = sec.seed;
        s[6] = self.cur.bars as u32;
        s[7] = self.pending_style as u32;
        s[8] = self.peak.to_bits();
        s[9] = self.section_count;
        s[10] = self.nan_count;
        s[11] = self.clip_count;
        s[12] = self.cur.morph.is_some() as u32;
        s[13] = ((self.beat / STYLES[self.cur.style].bpb as f64) * 1000.0) as u32;
        s[14] = self.lim.reduction.to_bits();
        s[15] = self.blocks;
        s[16] = self.voices.iter().filter(|v| v.active).count() as u32;
        s[17] = self.steals;
        for l in 0..5 {
            s[18 + l] = self.voices.iter().filter(|v| v.active && v.layer as usize == l).count() as u32;
        }
        self.peak *= 0.9;
        self.lim.reduction *= 0.95;
    }

    pub fn bpm_now(&self) -> f32 {
        self.cur_bpm_raw() * self.tempo.v
    }
}

pub fn style_count() -> usize {
    STYLES.len()
}
pub fn ambience_count() -> usize {
    ambience::COUNT
}

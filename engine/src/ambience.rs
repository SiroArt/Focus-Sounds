//! Noise and nature sounds, synthesised live: no loops, so nothing repeats and nothing has a seam.
use crate::dsp::*;
use crate::rng::{Noise, Rng};

pub const COUNT: usize = 12;
pub const IDS: [&str; COUNT] = ["speech", "pink", "brown", "white", "fan", "ocean", "rain", "stream", "wind", "birds", "fire", "crickets"];
pub const NAMES: [&str; COUNT] = ["Voice Masker", "Pink Noise", "Brown Noise", "White Noise", "Desk Fan", "Ocean Waves", "Rain", "Stream", "Wind", "Birds", "Fireplace", "Night Crickets"];
pub const HINTS: [&str; COUNT] = ["Shaped to the range of human speech. Best against calls.", "", "", "", "", "", "", "", "Gusts with a moving, whistling pitch", "", "Crackles only, no noise underneath", "No noise underneath"];

/// Gain that brings each source to its nominal loudness at level 1 (measured by `cargo test calibrate -- --nocapture`).
pub const CAL: [f32; COUNT] = [0.66, 0.54, 0.70, 0.555, 0.32, 1.0, 1.35, 0.35, 0.7, 4.0, 1.8, 3.0];

struct Wave {
    len: f32,
    x: f32,
    size: f32,
}

struct Crackle {
    on: bool,
    f1: Svf,
    env: f32,
    k: f32,
    amp: f32,
    freq: f32,
    pan: f32,
    n: u32,
}

#[derive(Clone, Copy)]
struct Bird {
    next: f32,
    left: i32,
    gap: i32,
    chirp_left: i32,
    chirp_len: i32,
    chirps: i32,
    f0: f32,
    f1: f32,
    warble: f32,
    ph: f32,
    wph: f32,
    pan: f32,
    base: f32,
    amp: f32,
    t: i32,
}

#[derive(Clone, Copy)]
struct Cricket {
    f: f32,
    ph: f32,
    pulse_ph: f32,
    rate: f32,
    chirp_ph: f32,
    on_left: f32,
    off_left: f32,
    pan: f32,
    amp: f32,
}

pub struct Ambience {
    sr: f32,
    pub level: [Smooth; COUNT],
    pub master: Smooth,
    rng: Rng,
    noise: [Noise; 4],
    pink: [Pink; 4],
    brown: [Brown; 4],
    f: [[Svf; 4]; 6],
    c: [[SvfCoef; 4]; 6],
    wave: Wave,
    deep: [Brown; 2],
    foam: [Pink; 2],
    fan_ph: f32,
    fan_wob: f32,
    // wind
    gust: f32,
    gust_t: f32,
    gust_s: f32,
    wind_f: f32,
    wind_ft: f32,
    wind_svf: [Svf; 2],
    wind_svf2: [Svf; 2],
    // stream
    st_svf: [[Svf; 3]; 2],
    st_f: [f32; 3],
    st_t: [f32; 3],
    bloop: [[f32; 3]; 3], // phase, freq, env
    // rain
    rain_svf: [Svf; 2],
    rain_lfo: f32,
    drops: [Crackle; 10],
    // fire
    crackles: [Crackle; 20],
    fire_lp: [OnePole; 2],
    flutter: f32,
    // life
    birds: [Bird; 3],
    crickets: [Cricket; 5],
    scratch_l: Vec<f32>,
    scratch_r: Vec<f32>,
}

fn crackle() -> Crackle {
    Crackle { on: false, f1: Svf::default(), env: 0.0, k: 0.0, amp: 0.0, freq: 2000.0, pan: 0.0, n: 0 }
}

impl Ambience {
    pub fn new(sr: f32, seed: u32) -> Self {
        let mut rng = Rng::new(seed as u64 ^ 0x5151);
        let birds = [Bird { next: 0.0, left: 0, gap: 0, chirp_left: 0, chirp_len: 1, chirps: 0, f0: 3000.0, f1: 3000.0, warble: 0.0, ph: 0.0, wph: 0.0, pan: 0.0, base: 0.0, amp: 0.0, t: 0 }; 3];
        let mut birds = birds;
        for (i, b) in birds.iter_mut().enumerate() {
            b.next = rng.range(0.3, 4.0) + i as f32;
            b.pan = [-0.6, 0.1, 0.65][i];
            b.base = [2600.0, 3400.0, 4300.0][i] * rng.range(0.9, 1.1);
        }
        let mut crickets = [Cricket { f: 4200.0, ph: 0.0, pulse_ph: 0.0, rate: 2.0, chirp_ph: 0.0, on_left: 0.0, off_left: 0.0, pan: 0.0, amp: 0.0 }; 5];
        for (i, c) in crickets.iter_mut().enumerate() {
            c.f = rng.range(3700.0, 5100.0);
            c.pulse_ph = rng.f();
            c.rate = rng.range(1.7, 2.9);
            c.chirp_ph = rng.f();
            c.on_left = rng.range(2.0, 9.0) * sr;
            c.off_left = rng.range(0.0, 4.0) * sr;
            c.pan = rng.range(-0.8, 0.8);
            c.amp = rng.range(0.5, 1.0);
            c.ph = i as f32 * 0.2;
        }
        Ambience {
            sr,
            level: [Smooth::new(0.0); COUNT],
            master: Smooth::new(0.7),
            rng,
            noise: [Noise(0x1234_5671), Noise(0x7654_3213), Noise(0x1357_9bdf), Noise(0x2468_ace1)],
            pink: [Pink::default(); 4],
            brown: [Brown::default(); 4],
            f: [[Svf::default(); 4]; 6],
            c: [[SvfCoef::default(); 4]; 6],
            wave: Wave { len: 8.0, x: 0.0, size: 0.8 },
            deep: [Brown::default(); 2],
            foam: [Pink::default(); 2],
            fan_ph: 0.0,
            fan_wob: 0.0,
            gust: 0.3,
            gust_t: 0.3,
            gust_s: 0.0,
            wind_f: 500.0,
            wind_ft: 500.0,
            wind_svf: [Svf::default(); 2],
            wind_svf2: [Svf::default(); 2],
            st_svf: [[Svf::default(); 3]; 2],
            st_f: [700.0, 1300.0, 2100.0],
            st_t: [700.0, 1300.0, 2100.0],
            bloop: [[0.0; 3]; 3],
            rain_svf: [Svf::default(); 2],
            rain_lfo: 0.0,
            drops: [crackle(), crackle(), crackle(), crackle(), crackle(), crackle(), crackle(), crackle(), crackle(), crackle()],
            crackles: std::array::from_fn(|_| crackle()),
            fire_lp: [OnePole::default(); 2],
            flutter: 0.0,
            birds,
            crickets,
            scratch_l: vec![0.0; 1024],
            scratch_r: vec![0.0; 1024],
        }
    }

    pub fn any_on(&self) -> bool {
        self.level.iter().any(|l| l.t > 0.0 || l.v > 1e-4)
    }

    pub fn set_level(&mut self, i: usize, v: f32) {
        if i < COUNT {
            self.level[i].t = v.clamp(0.0, 1.0).powi(2);
        }
    }

    /// Adds all active sounds to `l` and `r`.
    pub fn render(&mut self, n: usize, l: &mut [f32], r: &mut [f32]) {
        let a = 1.0 - (-1.0 / (0.25 * self.sr)).exp();
        let am = 1.0 - (-1.0 / (0.08 * self.sr)).exp();
        for i in 0..COUNT {
            if self.level[i].t <= 0.0 && self.level[i].v < 1e-5 {
                self.level[i].v = 0.0;
                continue;
            }
            let (mut sl, mut sr_) = (std::mem::take(&mut self.scratch_l), std::mem::take(&mut self.scratch_r));
            sl[..n].fill(0.0);
            sr_[..n].fill(0.0);
            self.gen(i, n, &mut sl, &mut sr_);
            for k in 0..n {
                let g = self.level[i].step(a) * CAL[i];
                let m = self.master.v;
                l[k] += sl[k] * g * m;
                r[k] += sr_[k] * g * m;
            }
            self.scratch_l = sl;
            self.scratch_r = sr_;
        }
        for _ in 0..n {
            self.master.step(am);
        }
    }

    fn gen(&mut self, i: usize, n: usize, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        match i {
            0 => {
                // voice masker: pink noise shaped to the speech range
                let c1 = SvfCoef::new(180.0, 0.7, sr);
                let c2 = SvfCoef::new(3200.0, 0.7, sr);
                let c3 = SvfCoef::new(5000.0, 0.7, sr);
                for k in 0..n {
                    for ch in 0..2 {
                        let w = self.noise[ch].next();
                        let p = self.pink[ch].next(w);
                        let x = self.f[0][ch * 2].high(&c1, p);
                        let x = self.f[0][ch * 2 + 1].low(&c2, x);
                        let x = self.f[1][ch].low(&c3, x);
                        if ch == 0 { l[k] = x * 2.4 } else { r[k] = x * 2.4 }
                    }
                }
            }
            1 => {
                for k in 0..n {
                    let a = self.pink[0].next(self.noise[0].next());
                    let b = self.pink[1].next(self.noise[1].next());
                    l[k] = a * 1.7;
                    r[k] = b * 1.7;
                }
            }
            2 => {
                for k in 0..n {
                    l[k] = self.brown[0].next(self.noise[0].next()) * 1.5;
                    r[k] = self.brown[1].next(self.noise[1].next()) * 1.5;
                }
            }
            3 => {
                for k in 0..n {
                    l[k] = self.noise[0].next() * 0.25;
                    r[k] = self.noise[1].next() * 0.25;
                }
            }
            4 => {
                let c = SvfCoef::new(900.0, 0.7, sr);
                for k in 0..n {
                    self.fan_ph = (self.fan_ph + 110.0 / sr).fract();
                    self.fan_wob = (self.fan_wob + 0.35 / sr).fract();
                    let hum = 0.03 * sine(self.fan_ph) + 0.014 * sine(self.fan_ph * 2.0) + 0.006 * sine(self.fan_ph * 3.0);
                    let am = 1.0 + 0.05 * sine(self.fan_wob);
                    let a = self.f[2][0].low(&c, self.brown[0].next(self.noise[0].next())) * 2.5;
                    let b = self.f[2][1].low(&c, self.brown[1].next(self.noise[1].next())) * 2.5;
                    l[k] = (a + hum) * am;
                    r[k] = (b + hum) * am;
                }
            }
            5 => self.ocean(n, l, r),
            6 => self.rain(n, l, r),
            7 => self.stream(n, l, r),
            8 => self.wind(n, l, r),
            9 => self.birds_gen(n, l, r),
            10 => self.fire(n, l, r),
            _ => self.crickets_gen(n, l, r),
        }
    }

    fn ocean(&mut self, n: usize, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        let c_hp = SvfCoef::new(500.0, 0.7, sr);
        let c_lp = SvfCoef::new(4500.0, 0.7, sr);
        for k in 0..n {
            let w = &mut self.wave;
            w.x += 1.0 / (w.len * sr);
            if w.x >= 1.0 {
                w.x = 0.0;
                w.len = self.rng.range(5.5, 10.5);
                w.size = self.rng.range(0.65, 1.0);
            }
            let x = w.x;
            let rise = if x < 0.45 { (x / 0.45).powi(2) } else { (-(x - 0.45) * 4.5).exp() * (1.0 - ((x - 0.45) / 0.55).powi(4)) };
            let wash = if x < 0.4 { 0.0 } else { ((x - 0.4) / 0.08).min(1.0) * (-(x - 0.4) * 6.0).exp() * (1.0 - x) };
            let size = w.size;
            for ch in 0..2 {
                let deep = self.deep[ch].next(self.noise[ch].next()) * 1.3;
                let f = self.pink[ch + 2].next(self.noise[ch + 2].next()) * 1.7;
                let f = self.f[3][ch * 2].high(&c_hp, f);
                let f = self.f[3][ch * 2 + 1].low(&c_lp, f);
                let v = deep * (0.25 + size * rise) + f * (0.08 + size * 1.6 * wash) * 0.9;
                if ch == 0 { l[k] = v } else { r[k] = v }
            }
        }
    }

    fn rain(&mut self, n: usize, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        let c_hp = SvfCoef::new(900.0, 0.7, sr);
        let c_lp = SvfCoef::new(8500.0, 0.7, sr);
        let rate = 70.0 / sr;
        for k in 0..n {
            self.rain_lfo = (self.rain_lfo + 0.13 / sr).fract();
            let m = 0.85 + 0.15 * sine(self.rain_lfo);
            let mut o = [0.0f32; 2];
            for ch in 0..2 {
                let w = self.pink[ch].next(self.noise[ch].next());
                let x = self.f[4][ch * 2].high(&c_hp, w);
                o[ch] = self.f[4][ch * 2 + 1].low(&c_lp, x) * 1.7 * m * 0.55;
            }
            // single drops on top
            if self.noise[2].unit() < rate {
                if let Some(d) = self.drops.iter_mut().find(|d| !d.on) {
                    d.on = true;
                    d.env = self.rng.range(0.15, 0.6);
                    d.k = (-1.0 / (self.rng.range(0.002, 0.007) * sr)).exp();
                    d.freq = self.rng.range(2500.0, 7000.0);
                    d.pan = self.rng.range(-0.8, 0.8);
                    d.f1 = Svf::default();
                    d.n = 0;
                }
            }
            for d in self.drops.iter_mut().filter(|d| d.on) {
                let c = SvfCoef::new(d.freq, 4.0, sr);
                let w = if d.n == 0 { 1.0 } else { 0.0 };
                d.n += 1;
                let y = d.f1.band(&c, w + self.noise[3].next() * 0.3) * d.env * 3.0;
                d.env *= d.k;
                if d.env < 1e-4 {
                    d.on = false;
                }
                o[0] += y * (1.0 - d.pan) * 0.5;
                o[1] += y * (1.0 + d.pan) * 0.5;
            }
            l[k] = o[0];
            r[k] = o[1];
        }
    }

    fn stream(&mut self, n: usize, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        let qs = [3.0, 4.0, 3.5];
        for k in 0..n {
            if (k & 255) == 0 {
                for j in 0..3 {
                    if self.rng.chance(0.06) {
                        self.st_t[j] = self.rng.range(350.0, 2600.0);
                    }
                    self.st_f[j] += (self.st_t[j] - self.st_f[j]) * 0.05;
                }
            }
            if (k & 31) == 0 {
                for j in 0..3 {
                    self.c[5][j] = SvfCoef::new(self.st_f[j], qs[j], sr);
                }
            }
            let mut o = [0.0f32; 2];
            for ch in 0..2 {
                let w = self.noise[ch].next();
                for j in 0..3 {
                    o[ch] += self.st_svf[ch][j].band(&self.c[5][j], w) * 0.55;
                }
            }
            // small drops of water: a short rising sine
            for j in 0..3 {
                let b = &mut self.bloop[j];
                if b[2] < 1e-3 && self.noise[2].unit() < 5.0 / sr {
                    b[1] = self.rng.range(500.0, 1700.0);
                    b[2] = self.rng.range(0.5, 1.0);
                }
                if b[2] >= 1e-3 {
                    b[1] *= 1.0 + 9.0 / sr;
                    b[0] = (b[0] + b[1] / sr).fract();
                    let v = sine(b[0]) * b[2] * 0.09;
                    b[2] *= (-1.0 / (0.03 * sr)).exp();
                    let pan = [-0.5, 0.0, 0.5][j];
                    o[0] += v * (1.0 - pan) * 0.5;
                    o[1] += v * (1.0 + pan) * 0.5;
                }
            }
            l[k] = o[0] * 0.8;
            r[k] = o[1] * 0.8;
        }
    }

    fn wind(&mut self, n: usize, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        for k in 0..n {
            if (k & 63) == 0 {
                self.gust_s -= 64.0 / sr;
                if self.gust_s <= 0.0 {
                    self.gust_s = self.rng.range(2.5, 9.0);
                    self.gust_t = self.rng.range(0.05, 1.0).powf(1.4);
                    self.wind_ft = self.rng.range(280.0, 950.0);
                }
                self.gust += (self.gust_t - self.gust) * 0.0016 * 64.0 / 8.0;
                self.wind_f += (self.wind_ft + 350.0 * self.gust - self.wind_f) * 0.0008 * 8.0;
                let c = SvfCoef::new(self.wind_f, 5.0 + 4.0 * self.gust, sr);
                let c2 = SvfCoef::new(self.wind_f * 1.51, 7.0, sr);
                self.c[0][0] = c;
                self.c[0][1] = c2;
            }
            let g = self.gust * self.gust;
            for ch in 0..2 {
                let w = self.noise[ch].next();
                let a = self.wind_svf[ch].band(&self.c[0][0], w);
                let b = self.wind_svf2[ch].band(&self.c[0][1], w);
                let v = (a * 1.6 + b * 0.6) * (0.05 + 1.1 * g);
                if ch == 0 { l[k] = v } else { r[k] = v }
            }
        }
    }

    fn birds_gen(&mut self, n: usize, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        for k in 0..n {
            let (mut ol, mut or) = (0.0f32, 0.0f32);
            for b in self.birds.iter_mut() {
                if b.chirps <= 0 && b.left <= 0 {
                    b.next -= 1.0 / sr;
                    if b.next <= 0.0 {
                        b.chirps = self.rng.int(5) as i32 + 2;
                        b.gap = (self.rng.range(0.07, 0.2) * sr) as i32;
                        b.next = self.rng.range(1.5, 9.0);
                        b.warble = if self.rng.chance(0.35) { self.rng.range(20.0, 45.0) } else { 0.0 };
                        b.amp = self.rng.range(0.4, 1.0);
                        b.f0 = b.base * self.rng.range(0.85, 1.25);
                        b.f1 = b.f0 * if self.rng.chance(0.5) { self.rng.range(1.15, 1.6) } else { self.rng.range(0.6, 0.87) };
                        b.chirp_len = (self.rng.range(0.045, 0.14) * sr) as i32;
                        b.chirp_left = 0;
                        b.left = 1;
                    }
                }
                if b.left > 0 || b.chirps > 0 {
                    if b.chirp_left <= 0 {
                        if b.t > 0 {
                            b.t -= 1; // gap between chirps
                            if b.t == 0 && b.chirps <= 0 {
                                b.left = 0;
                            }
                            continue;
                        }
                        if b.chirps > 0 {
                            b.chirps -= 1;
                            b.chirp_left = b.chirp_len;
                            b.t = 0;
                        } else {
                            b.left = 0;
                            continue;
                        }
                    }
                    let x = 1.0 - b.chirp_left as f32 / b.chirp_len as f32;
                    let env = (std::f32::consts::PI * x).sin().powi(2);
                    let f = b.f0 + (b.f1 - b.f0) * x + if b.warble > 0.0 { 140.0 * sine(b.wph) } else { 0.0 };
                    b.wph = (b.wph + b.warble.max(1.0) / sr).fract();
                    b.ph = (b.ph + f / sr).fract();
                    let v = (sine(b.ph) + 0.12 * sine(b.ph * 2.0)) * env * b.amp * 0.14;
                    ol += v * (1.0 - b.pan) * 0.5;
                    or += v * (1.0 + b.pan) * 0.5;
                    b.chirp_left -= 1;
                    if b.chirp_left <= 0 {
                        b.t = b.gap;
                        if b.chirps <= 0 {
                            b.left = 0;
                            b.t = 0;
                        }
                    }
                }
            }
            l[k] = ol;
            r[k] = or;
        }
    }

    fn fire(&mut self, n: usize, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        for k in 0..n {
            self.flutter = (self.flutter + 0.7 / sr).fract();
            let busy = 0.6 + 0.4 * sine(self.flutter);
            let p_small = 38.0 * busy / sr;
            let p_big = 0.9 / sr;
            let mut spawn = |amp: f32, dec: f32, f: f32, this: &mut Self| {
                let pan = this.rng.range(-0.7, 0.7);
                let kk = (-1.0 / (dec * sr)).exp();
                if let Some(c) = this.crackles.iter_mut().find(|c| !c.on) {
                    *c = Crackle { on: true, f1: Svf::default(), env: amp, k: kk, amp, freq: f, pan, n: 0 };
                }
            };
            if self.noise[2].unit() < p_small {
                let a = self.rng.f().powi(3) * 0.8 + 0.05;
                let d = self.rng.range(0.002, 0.012);
                let f = self.rng.range(1200.0, 5500.0);
                spawn(a, d, f, self);
            }
            if self.noise[3].unit() < p_big {
                let a = self.rng.range(0.7, 1.2);
                let d = self.rng.range(0.015, 0.04);
                let f = self.rng.range(500.0, 1400.0);
                spawn(a, d, f, self);
            }
            let (mut o0, mut o1) = (0.0f32, 0.0f32);
            for c in self.crackles.iter_mut().filter(|c| c.on) {
                if (c.n & 7) == 0 {
                    self.c[1][0] = SvfCoef::new(c.freq, 2.2, sr);
                }
                let w = self.noise[0].next();
                let y = c.f1.band(&self.c[1][0], w) * c.env * 1.4;
                c.n += 1;
                c.env *= c.k;
                if c.env < 2e-3 {
                    c.on = false;
                }
                o0 += y * (1.0 - c.pan) * 0.5;
                o1 += y * (1.0 + c.pan) * 0.5;
            }
            l[k] = self.fire_lp[0].lp(o0, 0.9);
            r[k] = self.fire_lp[1].lp(o1, 0.9);
        }
    }

    fn crickets_gen(&mut self, n: usize, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        for k in 0..n {
            let (mut ol, mut or) = (0.0f32, 0.0f32);
            for c in self.crickets.iter_mut() {
                if c.on_left > 0.0 {
                    c.on_left -= 1.0;
                    if c.on_left <= 0.0 {
                        c.off_left = self.rng.range(1.5, 6.0) * sr;
                    }
                } else {
                    c.off_left -= 1.0;
                    if c.off_left <= 0.0 {
                        c.on_left = self.rng.range(3.0, 10.0) * sr;
                    }
                    continue;
                }
                // a chirp of four pulses, repeated a couple of times a second
                c.chirp_ph = (c.chirp_ph + c.rate / sr).fract();
                let in_chirp = c.chirp_ph < 0.38;
                if !in_chirp {
                    continue;
                }
                c.pulse_ph = (c.pulse_ph + 30.0 / sr).fract();
                let pe = (std::f32::consts::PI * c.pulse_ph).sin().powi(2) * if c.pulse_ph < 0.9 { 1.0 } else { 0.0 };
                let ce = (std::f32::consts::PI * c.chirp_ph / 0.38).sin().sqrt();
                c.ph = (c.ph + c.f / sr).fract();
                let v = sine(c.ph) * pe * ce * c.amp * 0.07;
                ol += v * (1.0 - c.pan) * 0.5;
                or += v * (1.0 + c.pan) * 0.5;
            }
            l[k] = ol;
            r[k] = or;
        }
    }
}


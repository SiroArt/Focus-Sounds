//! Voices: one melodic synth and one percussion synth, both allocation-free.
use crate::dsp::*;
use crate::rng::Noise;

#[derive(Clone, Copy, PartialEq)]
pub enum Osc {
    Sine,
    Tri,
    Saw,
    Square,
    Pulse,
    Super,
    Fm,
    Organ,
    Noise,
}

/// A melodic sound. Times in seconds, filter in Hz, `lpenv` in octaves.
#[derive(Clone, Copy)]
pub struct Patch {
    pub osc: Osc,
    pub a: f32,
    pub d: f32,
    pub s: f32,
    pub r: f32,
    pub lpf: f32,
    pub q: f32,
    pub lpenv: f32,
    pub lpdec: f32,
    pub hpf: f32,
    pub pen: f32,
    pub pdec: f32,
    pub vib: f32,
    pub gain: f32,
    pub rev: f32,
    pub dly: f32,
    pub fm: f32,
    pub fmr: f32,
    pub fmdec: f32,
    pub det: f32,
    pub pw: f32,
    pub pan: f32,
}

pub const P: Patch = Patch {
    osc: Osc::Sine,
    a: 0.004,
    d: 0.3,
    s: 0.6,
    r: 0.25,
    lpf: 0.0,
    q: 0.7,
    lpenv: 0.0,
    lpdec: 0.2,
    hpf: 0.0,
    pen: 0.0,
    pdec: 0.03,
    vib: 0.0,
    gain: 0.5,
    rev: 0.15,
    dly: 0.0,
    fm: 0.0,
    fmr: 1.0,
    fmdec: 0.3,
    det: 14.0,
    pw: 0.5,
    pan: 0.0,
};

/// A drum or percussion sound: a pitched tone plus filtered noise.
#[derive(Clone, Copy)]
pub struct Perc {
    pub f0: f32,
    pub drop: f32,
    pub pdec: f32,
    pub tdec: f32,
    pub tone: f32,
    pub ratio2: f32,
    pub noise: f32,
    pub ndec: f32,
    pub hp: f32,
    pub lp: f32,
    pub bp: f32,
    pub bursts: u8,
    pub gain: f32,
    pub rev: f32,
    pub pan: f32,
    pub sq: bool,
}

pub const D: Perc = Perc {
    f0: 100.0,
    drop: 0.0,
    pdec: 0.02,
    tdec: 0.1,
    tone: 0.0,
    ratio2: 0.0,
    noise: 0.0,
    ndec: 0.1,
    hp: 0.0,
    lp: 0.0,
    bp: 0.0,
    bursts: 1,
    gain: 0.5,
    rev: 0.05,
    pan: 0.0,
    sq: false,
};

/// A note is switched off once it is about 48 dB below where it began: nothing is heard, and the voice is free again.
const END: f32 = 4e-3;

#[derive(Clone, Copy, PartialEq)]
enum Stage {
    Att,
    Dec,
    Rel,
    Off,
}

pub struct Voice {
    pub active: bool,
    pub age: u64,
    pub layer: u8,
    pub tag: u32,
    perc: bool,
    p: Patch,
    d: Perc,
    freq: f32,
    vel: f32,
    ph: [f32; 7],
    dets: [f32; 5],
    mph: f32,
    stage: Stage,
    lvl: f32,
    da: f32,
    dk: f32,
    rk: f32,
    gate: i64,
    pe: f32,
    pk: f32,
    fe: f32,
    fk: f32,
    me: f32,
    mk: f32,
    te: f32,
    tk: f32,
    ne: f32,
    nk: f32,
    n: u32,
    f1: Svf,
    f2: Svf,
    hp: Svf,
    noise: Noise,
    bright: f32,
    gl: f32,
    gr: f32,
    rev: f32,
    dly: f32,
    vib_ph: f32,
    light: bool,
    burst_left: u8,
    burst_in: i32,
    fade: f32,
    c1: SvfCoef,
    c2: SvfCoef,
    pub level: f32,
}

impl Voice {
    pub fn new(seed: u32) -> Self {
        Voice {
            active: false,
            age: 0,
            layer: 0,
            tag: 0,
            perc: false,
            p: P,
            d: D,
            freq: 440.0,
            vel: 1.0,
            ph: [0.0; 7],
            dets: [1.0; 5],
            mph: 0.0,
            stage: Stage::Off,
            lvl: 0.0,
            da: 0.0,
            dk: 0.0,
            rk: 0.0,
            gate: 0,
            pe: 0.0,
            pk: 0.0,
            fe: 0.0,
            fk: 0.0,
            me: 0.0,
            mk: 0.0,
            te: 0.0,
            tk: 0.0,
            ne: 0.0,
            nk: 0.0,
            n: 0,
            f1: Svf::default(),
            f2: Svf::default(),
            hp: Svf::default(),
            noise: Noise(seed | 1),
            bright: 1.0,
            gl: 0.0,
            gr: 0.0,
            rev: 0.0,
            dly: 0.0,
            vib_ph: 0.0,
            light: false,
            burst_left: 0,
            burst_in: 0,
            fade: 0.0,
            c1: SvfCoef::default(),
            c2: SvfCoef::default(),
            level: 0.0,
        }
    }

    pub fn start_note(&mut self, p: &Patch, midi: f32, vel: f32, dur_s: f32, sr: f32, bright: f32, light: bool, layer: u8, age: u64) {
        self.reset(layer, age);
        self.perc = false;
        self.p = *p;
        self.light = light;
        self.freq = crate::theory::hz(midi);
        self.vel = vel;
        self.bright = bright;
        let a = p.a.max(0.003);
        self.da = 1.0 / (a * sr);
        self.dk = (-1.0 / (p.d.max(0.005) * sr * 0.4)).exp();
        self.rk = (-1.0 / (p.r.max(0.012) * sr * 0.35)).exp();
        self.stage = Stage::Att;
        self.lvl = 0.0;
        self.gate = (dur_s * sr) as i64;
        self.pe = 1.0;
        self.pk = (-1.0 / (p.pdec.max(0.001) * sr)).exp();
        self.fe = 1.0;
        self.fk = (-1.0 / (p.lpdec.max(0.005) * sr)).exp();
        self.me = 1.0;
        self.mk = (-1.0 / (p.fmdec.max(0.005) * sr)).exp();
        let (l, r) = pan_gains(p.pan);
        self.gl = l;
        self.gr = r;
        self.rev = p.rev;
        self.dly = p.dly;
        // random start phase for the stacked saws so notes do not all begin identically
        for (i, ph) in self.ph.iter_mut().enumerate() {
            *ph = ((self.noise.unit() + i as f32 * 0.137) % 1.0).abs();
        }
        if p.osc != Osc::Super {
            self.ph[0] = 0.0;
        }
        self.mph = 0.0;
        for k in 0..5 {
            self.dets[k] = ((k as f32 / 4.0 * 2.0 - 1.0) * p.det / 1200.0).exp2();
        }
        self.active = true;
    }

    pub fn start_perc(&mut self, d: &Perc, vel: f32, sr: f32, layer: u8, age: u64, pan_add: f32, tone_scale: f32) {
        self.reset(layer, age);
        self.perc = true;
        self.d = *d;
        self.vel = vel;
        self.freq = d.f0 * tone_scale;
        self.te = if d.tone > 0.0 { 1.0 } else { 0.0 };
        self.tk = (-1.0 / (d.tdec.max(0.003) * sr * 0.3)).exp();
        self.ne = if d.noise > 0.0 { 1.0 } else { 0.0 };
        self.nk = (-1.0 / (d.ndec.max(0.003) * sr * 0.3)).exp();
        self.pe = 1.0;
        self.pk = (-1.0 / (d.pdec.max(0.002) * sr)).exp();
        let (l, r) = pan_gains((d.pan + pan_add).clamp(-1.0, 1.0));
        self.gl = l;
        self.gr = r;
        self.rev = d.rev;
        self.dly = 0.0;
        self.c1 = if d.bp > 0.0 { SvfCoef::new(d.bp, 2.5, sr) } else { SvfCoef::new(if d.hp > 0.0 { d.hp } else { 20.0 }, 0.7, sr) };
        self.c2 = SvfCoef::new(if d.lp > 0.0 { d.lp } else { 18000.0 }, 0.7, sr);
        self.burst_left = d.bursts.saturating_sub(1);
        self.burst_in = (0.011 * sr) as i32;
        self.ph[0] = 0.0;
        self.ph[1] = 0.0;
        self.stage = Stage::Dec;
        self.lvl = 1.0;
        self.active = true;
    }

    fn reset(&mut self, layer: u8, age: u64) {
        self.layer = layer;
        self.age = age;
        self.n = 0;
        self.f1 = Svf::default();
        self.f2 = Svf::default();
        self.hp = Svf::default();
        self.vib_ph = 0.0;
        self.fade = 0.0;
        self.level = 0.0;
    }

    /// The melody sits behind the rest: darker, rounder and a little wetter than the patch says.
    pub fn soften(&mut self, lpf_cap: f32) {
        self.p.lpf = if self.p.lpf > 0.0 { self.p.lpf.min(lpf_cap) } else { lpf_cap };
        self.p.q = self.p.q.min(0.8);
        self.p.lpenv *= 0.6;
        self.p.rev = (self.p.rev + 0.08).min(0.7);
    }

    /// Let the note die away within `s` seconds (used when the music changes).
    pub fn quick_release(&mut self, s: f32, sr: f32) {
        if self.active {
            self.fade = (-1.0 / (s * sr)).exp();
            if !self.perc {
                self.stage = Stage::Rel;
                self.rk = self.rk.min(self.fade);
            }
        }
    }

    pub fn silent_level(&self) -> f32 {
        self.level
    }

    /// Add `n` samples to the buses.
    #[allow(clippy::too_many_arguments)]
    pub fn render(&mut self, n: usize, sr: f32, dl: &mut [f32], dr: &mut [f32], rv: &mut [f32], dy: &mut [f32]) {
        if !self.active {
            return;
        }
        let isr = 1.0 / sr;
        let mut peak = 0.0f32;
        let (mut coef1, mut coef2) = (self.c1, self.c2);
        let p = self.p;
        let d = self.d;
        for i in 0..n {
            let out;
            if self.perc {
                // tone
                let mut s = 0.0;
                if d.tone > 0.0 {
                    let f = self.freq * (1.0 + d.drop * self.pe);
                    self.pe *= self.pk;
                    self.ph[0] += f * isr;
                    if self.ph[0] >= 1.0 {
                        self.ph[0] -= 1.0;
                    }
                    let mut t = if d.sq { if self.ph[0] < 0.5 { 0.7 } else { -0.7 } } else { sine(self.ph[0]) };
                    if d.ratio2 > 0.0 {
                        self.ph[1] += f * d.ratio2 * isr;
                        if self.ph[1] >= 1.0 {
                            self.ph[1] -= 1.0;
                        }
                        t = (t + if self.ph[1] < 0.5 { 0.7 } else { -0.7 }) * 0.5;
                    }
                    s += t * self.te * d.tone;
                    self.te *= self.tk;
                }
                if d.noise > 0.0 {
                    let w = self.noise.next();
                    let x = if d.bp > 0.0 { self.f1.band(&coef1, w) * 1.8 } else if d.hp > 0.0 { self.f1.high(&coef1, w) } else { w };
                    let x = if d.lp > 0.0 { self.f2.low(&coef2, x) } else { x };
                    if self.burst_left > 0 {
                        self.burst_in -= 1;
                        if self.burst_in <= 0 {
                            self.burst_left -= 1;
                            self.burst_in = (0.011 * sr) as i32;
                            self.ne = 1.0;
                        }
                    }
                    s += x * self.ne * d.noise;
                    self.ne *= self.nk;
                }
                let env = (self.n as f32 / (0.0012 * sr)).min(1.0); // ~1 ms ramp, no click
                out = s * env * d.gain * self.vel;
                if self.te < END && self.ne < END {
                    self.active = false;
                }
                self.lvl = self.te.max(self.ne);
            } else {
                // envelope
                match self.stage {
                    Stage::Att => {
                        self.lvl += self.da;
                        if self.lvl >= 1.0 {
                            self.lvl = 1.0;
                            self.stage = Stage::Dec;
                        }
                    }
                    Stage::Dec => {
                        self.lvl = p.s + (self.lvl - p.s) * self.dk;
                    }
                    Stage::Rel => {
                        self.lvl *= self.rk;
                        if self.lvl < END {
                            self.lvl = 0.0;
                            self.stage = Stage::Off;
                        }
                    }
                    Stage::Off => {}
                }
                if self.stage != Stage::Rel && self.stage != Stage::Off {
                    self.gate -= 1;
                    if self.gate <= 0 {
                        self.stage = Stage::Rel;
                    }
                }
                if self.stage == Stage::Dec && p.s < 1e-3 && self.lvl < END {
                    self.stage = Stage::Off;
                }
                if self.stage == Stage::Off {
                    self.active = false;
                    break;
                }
                // pitch
                let mut f = self.freq;
                if p.pen != 0.0 {
                    f *= (p.pen * self.pe / 12.0).exp2();
                    self.pe *= self.pk;
                }
                if p.vib > 0.0 {
                    self.vib_ph += 5.4 * isr;
                    if self.vib_ph >= 1.0 {
                        self.vib_ph -= 1.0;
                    }
                    let fade = (self.n as f32 * isr / 0.35).min(1.0);
                    f *= 1.0 + p.vib * fade * sine(self.vib_ph);
                }
                let dt = (f * isr).min(0.45);
                let mut s = match p.osc {
                    Osc::Sine => {
                        self.ph[0] = (self.ph[0] + dt).fract();
                        sine(self.ph[0])
                    }
                    Osc::Tri => {
                        self.ph[0] = (self.ph[0] + dt).fract();
                        tri(self.ph[0])
                    }
                    Osc::Saw => {
                        self.ph[0] = (self.ph[0] + dt).fract();
                        saw(self.ph[0], dt)
                    }
                    Osc::Square => {
                        self.ph[0] = (self.ph[0] + dt).fract();
                        pulse(self.ph[0], dt, 0.5) * 0.8
                    }
                    Osc::Pulse => {
                        self.ph[0] = (self.ph[0] + dt).fract();
                        pulse(self.ph[0], dt, p.pw) * 0.8
                    }
                    Osc::Super => {
                        let cnt = if self.light { 1 } else { 5 };
                        let mut acc = 0.0;
                        for k in 0..cnt {
                            let dtk = if cnt == 1 { dt } else { dt * self.dets[k] };
                            self.ph[k] += dtk;
                            if self.ph[k] >= 1.0 {
                                self.ph[k] -= 1.0;
                            }
                            acc += saw(self.ph[k], dtk.min(0.45));
                        }
                        acc / (cnt as f32).sqrt() * if cnt == 1 { 1.0 } else { 0.8 }
                    }
                    Osc::Fm => {
                        self.mph = (self.mph + dt * p.fmr).fract();
                        self.ph[0] = (self.ph[0] + dt).fract();
                        let idx = p.fm * self.me;
                        self.me *= self.mk;
                        sine(self.ph[0] + idx * sine(self.mph) / TAU * 2.0)
                    }
                    Osc::Organ => {
                        self.ph[0] = (self.ph[0] + dt).fract();
                        let t = self.ph[0];
                        0.5 * sine(t) + 0.3 * sine(t * 2.0) + 0.2 * sine(t * 3.0) + 0.12 * sine(t * 4.0) + 0.06 * sine(t * 6.0)
                    }
                    Osc::Noise => self.noise.next() * 0.7,
                };
                // filters, updated every 16 samples
                if p.lpf > 0.0 {
                    if (self.n & 15) == 0 && (p.lpenv != 0.0 || self.n == 0) {
                        let fc = p.lpf * self.bright * (p.lpenv * self.fe).exp2();
                        coef1 = SvfCoef::new(fc, p.q, sr);
                    }
                    self.fe *= self.fk;
                    s = self.f1.low(&coef1, s);
                }
                if p.hpf > 0.0 {
                    if (self.n & 15) == 0 {
                        coef2 = SvfCoef::new(p.hpf, 0.7, sr);
                    }
                    s = self.hp.high(&coef2, s);
                }
                out = s * self.lvl * p.gain * self.vel;
            }
            let mut o = out;
            if self.fade > 0.0 {
                self.lvl *= self.fade;
                if self.perc {
                    self.te *= self.fade;
                    self.ne *= self.fade;
                }
            }
            if !o.is_finite() {
                o = 0.0;
                self.active = false;
            }
            self.n = self.n.wrapping_add(1);
            dl[i] += o * self.gl;
            dr[i] += o * self.gr;
            rv[i] += o * self.rev;
            dy[i] += o * self.dly;
            peak = peak.max(o.abs());
        }
        self.c1 = coef1;
        self.c2 = coef2;
        self.level = peak;
    }
}

fn pan_gains(pan: f32) -> (f32, f32) {
    let a = (pan.clamp(-1.0, 1.0) + 1.0) * 0.25 * std::f32::consts::PI;
    (a.cos() * std::f32::consts::SQRT_2 * 0.7071, a.sin() * std::f32::consts::SQRT_2 * 0.7071)
}

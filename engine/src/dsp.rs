//! Filters, envelopes, reverb, delay and the output limiter. Nothing here allocates while rendering.
use crate::rng::Noise;

pub const TAU: f32 = std::f32::consts::TAU;

#[inline]
pub fn flush(x: f32) -> f32 {
    if x.abs() < 1e-18 {
        0.0
    } else {
        x
    }
}

/// Zero-delay-feedback state variable filter.
#[derive(Clone, Copy, Default)]
pub struct Svf {
    ic1: f32,
    ic2: f32,
}

#[derive(Clone, Copy, Default)]
pub struct SvfCoef {
    a1: f32,
    a2: f32,
    a3: f32,
    k: f32,
}

impl SvfCoef {
    pub fn new(fc: f32, q: f32, sr: f32) -> Self {
        let fc = fc.clamp(15.0, sr * 0.45);
        let g = (std::f32::consts::PI * fc / sr).tan();
        let k = 1.0 / q.max(0.3);
        let a1 = 1.0 / (1.0 + g * (g + k));
        let a2 = g * a1;
        SvfCoef { a1, a2, a3: g * a2, k }
    }
}

impl Svf {
    /// returns (low, band, high)
    #[inline]
    pub fn run(&mut self, c: &SvfCoef, x: f32) -> (f32, f32, f32) {
        let v3 = x - self.ic2;
        let v1 = c.a1 * self.ic1 + c.a2 * v3;
        let v2 = self.ic2 + c.a2 * self.ic1 + c.a3 * v3;
        self.ic1 = flush(2.0 * v1 - self.ic1);
        self.ic2 = flush(2.0 * v2 - self.ic2);
        (v2, v1, x - c.k * v1 - v2)
    }
    #[inline]
    pub fn low(&mut self, c: &SvfCoef, x: f32) -> f32 {
        self.run(c, x).0
    }
    #[inline]
    pub fn high(&mut self, c: &SvfCoef, x: f32) -> f32 {
        self.run(c, x).2
    }
    #[inline]
    pub fn band(&mut self, c: &SvfCoef, x: f32) -> f32 {
        self.run(c, x).1
    }
}

/// One-pole low-pass.
#[derive(Clone, Copy, Default)]
pub struct OnePole {
    pub y: f32,
}
impl OnePole {
    #[inline]
    pub fn lp(&mut self, x: f32, a: f32) -> f32 {
        self.y += a * (x - self.y);
        self.y = flush(self.y);
        self.y
    }
}
pub fn one_pole_coef(fc: f32, sr: f32) -> f32 {
    1.0 - (-TAU * fc / sr).exp()
}

/// Parameter smoother.
#[derive(Clone, Copy)]
pub struct Smooth {
    pub v: f32,
    pub t: f32,
}
impl Smooth {
    pub fn new(v: f32) -> Self {
        Smooth { v, t: v }
    }
    #[inline]
    pub fn step(&mut self, a: f32) -> f32 {
        self.v += (self.t - self.v) * a;
        self.v
    }
}

#[inline]
fn poly_blep(t: f32, dt: f32) -> f32 {
    if t < dt {
        let x = t / dt;
        2.0 * x - x * x - 1.0
    } else if t > 1.0 - dt {
        let x = (t - 1.0) / dt;
        x * x + 2.0 * x + 1.0
    } else {
        0.0
    }
}
#[inline]
pub fn saw(t: f32, dt: f32) -> f32 {
    2.0 * t - 1.0 - poly_blep(t, dt)
}
#[inline]
pub fn pulse(t: f32, dt: f32, pw: f32) -> f32 {
    let mut t2 = t + 1.0 - pw;
    if t2 >= 1.0 {
        t2 -= 1.0;
    }
    (if t < pw { 1.0 } else { -1.0 }) + poly_blep(t, dt) - poly_blep(t2, dt)
}
#[inline]
pub fn tri(t: f32) -> f32 {
    4.0 * (t - 0.5).abs() - 1.0
}
#[inline]
pub fn sine(t: f32) -> f32 {
    (t * TAU).sin()
}

/// Pink noise (Paul Kellet).
#[derive(Clone, Copy, Default)]
pub struct Pink {
    b: [f32; 7],
}
impl Pink {
    #[inline]
    pub fn next(&mut self, w: f32) -> f32 {
        let b = &mut self.b;
        b[0] = 0.99886 * b[0] + w * 0.0555179;
        b[1] = 0.99332 * b[1] + w * 0.0750759;
        b[2] = 0.96900 * b[2] + w * 0.1538520;
        b[3] = 0.86650 * b[3] + w * 0.3104856;
        b[4] = 0.55000 * b[4] + w * 0.5329522;
        b[5] = -0.7616 * b[5] - w * 0.0168980;
        let out = b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362;
        b[6] = w * 0.115926;
        out * 0.11
    }
}

/// Brown noise: integrated white noise with a slow leak.
#[derive(Clone, Copy, Default)]
pub struct Brown {
    y: f32,
}
impl Brown {
    #[inline]
    pub fn next(&mut self, w: f32) -> f32 {
        self.y = (self.y + 0.02 * w) / 1.02;
        self.y * 3.5
    }
}

// ---------- reverb (Freeverb layout) ----------
struct Comb {
    buf: Vec<f32>,
    i: usize,
    store: f32,
}
impl Comb {
    fn new(n: usize) -> Self {
        Comb { buf: vec![0.0; n.max(2)], i: 0, store: 0.0 }
    }
    #[inline]
    fn run(&mut self, x: f32, fb: f32, damp: f32) -> f32 {
        let o = self.buf[self.i];
        self.store = flush(o * (1.0 - damp) + self.store * damp);
        self.buf[self.i] = x + self.store * fb;
        self.i += 1;
        if self.i == self.buf.len() {
            self.i = 0;
        }
        o
    }
}
struct Allpass {
    buf: Vec<f32>,
    i: usize,
}
impl Allpass {
    fn new(n: usize) -> Self {
        Allpass { buf: vec![0.0; n.max(2)], i: 0 }
    }
    #[inline]
    fn run(&mut self, x: f32) -> f32 {
        let b = self.buf[self.i];
        let o = b - x;
        self.buf[self.i] = flush(x + b * 0.5);
        self.i += 1;
        if self.i == self.buf.len() {
            self.i = 0;
        }
        o
    }
}

pub struct Reverb {
    cl: Vec<Comb>,
    cr: Vec<Comb>,
    al: Vec<Allpass>,
    ar: Vec<Allpass>,
    pre: OnePole,
    pre_a: f32,
    pub feedback: f32,
    pub damp: f32,
    light: bool,
}

const COMBS: [usize; 8] = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLP: [usize; 4] = [556, 441, 341, 225];

impl Reverb {
    pub fn new(sr: f32) -> Self {
        let s = sr / 44100.0;
        let sz = |n: usize, add: usize| ((n + add) as f32 * s) as usize;
        Reverb {
            cl: COMBS.iter().map(|&n| Comb::new(sz(n, 0))).collect(),
            cr: COMBS.iter().map(|&n| Comb::new(sz(n, 23))).collect(),
            al: ALLP.iter().map(|&n| Allpass::new(sz(n, 0))).collect(),
            ar: ALLP.iter().map(|&n| Allpass::new(sz(n, 23))).collect(),
            pre: OnePole::default(),
            pre_a: one_pole_coef(5500.0, sr),
            feedback: 0.84,
            damp: 0.35,
            light: false,
        }
    }
    pub fn set_light(&mut self, light: bool) {
        self.light = light;
    }
    #[inline]
    pub fn run(&mut self, x: f32) -> (f32, f32) {
        let x = self.pre.lp(x, self.pre_a) * 0.015;
        let (mut l, mut r) = (0.0, 0.0);
        let nc = if self.light { 4 } else { 8 };
        let na = if self.light { 2 } else { 4 };
        for c in self.cl.iter_mut().take(nc) {
            l += c.run(x, self.feedback, self.damp);
        }
        for c in self.cr.iter_mut().take(nc) {
            r += c.run(x, self.feedback, self.damp);
        }
        for a in self.al.iter_mut().take(na) {
            l = a.run(l);
        }
        for a in self.ar.iter_mut().take(na) {
            r = a.run(r);
        }
        let g = if self.light { 2.0 } else { 1.0 };
        (l * g, r * g)
    }
}

/// Stereo delay with the repeats crossing over.
pub struct Delay {
    l: Vec<f32>,
    r: Vec<f32>,
    i: usize,
    pub time: f32,
    cur: f32,
    pub feedback: f32,
    lpl: OnePole,
    lpr: OnePole,
    lp_a: f32,
    sr: f32,
}
impl Delay {
    pub fn new(sr: f32) -> Self {
        let n = (sr * 2.5) as usize;
        Delay { l: vec![0.0; n], r: vec![0.0; n], i: 0, time: 0.375, cur: 0.375, feedback: 0.38, lpl: OnePole::default(), lpr: OnePole::default(), lp_a: one_pole_coef(3200.0, sr), sr }
    }
    #[inline]
    pub fn run(&mut self, x: f32) -> (f32, f32) {
        let n = self.l.len();
        // the delay time glides to a new value (about 50 ms), so a tempo change does not jump the echoes
        self.cur += (self.time - self.cur) * (1.0 / (0.05 * self.sr));
        let d = (self.cur * self.sr).clamp(1.0, (n - 2) as f32);
        let di = d as usize;
        let fr = d - di as f32;
        let j0 = (self.i + n - di) % n;
        let j1 = (self.i + n - di - 1) % n;
        let (ol, or) = (self.l[j0] * (1.0 - fr) + self.l[j1] * fr, self.r[j0] * (1.0 - fr) + self.r[j1] * fr);
        let fl = self.lpl.lp(or * self.feedback, self.lp_a);
        let fr = self.lpr.lp(ol * self.feedback, self.lp_a);
        self.l[self.i] = flush(x + fl);
        self.r[self.i] = flush(fr);
        self.i += 1;
        if self.i == n {
            self.i = 0;
        }
        (ol, or)
    }
}

/// Look-ahead limiter: the gain is already down when the loud sample arrives, so nothing is clipped hard.
pub struct Limiter {
    dl: Vec<f32>,
    dr: Vec<f32>,
    blocks: [f32; 6],
    bi: usize,
    pm: f32,
    cnt: usize,
    i: usize,
    gain: f32,
    thr: f32,
    rel: f32,
    pub reduction: f32,
}
const LA: usize = 112;
impl Limiter {
    pub fn new(sr: f32, thr: f32) -> Self {
        Limiter { dl: vec![0.0; LA], dr: vec![0.0; LA], blocks: [1.0; 6], bi: 0, pm: 1.0, cnt: 0, i: 0, gain: 1.0, thr, rel: (-1.0 / (0.18 * sr)).exp(), reduction: 0.0 }
    }
    #[inline]
    pub fn run(&mut self, l: f32, r: f32) -> (f32, f32) {
        let peak = l.abs().max(r.abs());
        let want = if peak > self.thr { self.thr / peak } else { 1.0 };
        self.pm = self.pm.min(want);
        self.cnt += 1;
        if self.cnt == 16 {
            self.blocks[self.bi] = self.pm;
            self.bi = (self.bi + 1) % 6;
            self.pm = 1.0;
            self.cnt = 0;
        }
        let i = self.i;
        let (ol, or) = (self.dl[i], self.dr[i]);
        self.dl[i] = l;
        self.dr[i] = r;
        self.i = if i + 1 == LA { 0 } else { i + 1 };
        let mut min = self.pm;
        for &b in self.blocks.iter() {
            min = min.min(b);
        }
        // reach the lowest needed gain smoothly within the look-ahead, recover slowly
        if min < self.gain {
            self.gain += (min - self.gain) * 0.12;
            if self.gain < min {
                self.gain = min;
            }
        } else {
            self.gain = min - (min - self.gain) * self.rel;
        }
        self.reduction = self.reduction.max(1.0 - self.gain);
        (soft(ol * self.gain), soft(or * self.gain))
    }
}

/// Gentle safety clip above 0.9, which the limiter normally never reaches.
#[inline]
pub fn soft(x: f32) -> f32 {
    let a = x.abs();
    if a < 0.9 {
        x
    } else {
        x.signum() * (0.9 + 0.09 * ((a - 0.9) / 0.09).tanh())
    }
}

pub struct Dc {
    x1: f32,
    y1: f32,
}
impl Dc {
    pub fn new() -> Self {
        Dc { x1: 0.0, y1: 0.0 }
    }
    #[inline]
    pub fn run(&mut self, x: f32) -> f32 {
        let y = x - self.x1 + 0.9995 * self.y1;
        self.x1 = x;
        self.y1 = flush(y);
        y
    }
}

pub fn white(n: &mut Noise) -> f32 {
    n.next()
}

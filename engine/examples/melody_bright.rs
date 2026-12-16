use focus_engine::engine::{Engine, MAXF};
use focus_engine::styles::STYLES;
// Melody layer alone: share of energy above 2 kHz, and its level against the full mix.
fn run(si: usize, muted: u32) -> (f64, f64, f64) {
    let sr = 48000.0f32;
    let mut e = Engine::new(sr, 7);
    e.request_style(si, 11, None);
    e.set_playing(true);
    e.set_muted(muted);
    let (mut tot, mut hi, mut n) = (0.0f64, 0.0f64, 0u64);
    let (mut lp1, mut lp2) = (0.0f32, 0.0f32);
    let a = 1.0 - (-2.0 * std::f32::consts::PI * 2000.0 / sr).exp();
    for b in 0..(30.0 * sr / 128.0) as usize {
        e.render(128);
        if b < 600 { continue; }
        for k in 0..128 { let x = 0.5 * (e.out[k] + e.out[MAXF + k]);
            lp1 += (x - lp1) * a; lp2 += (lp1 - lp2) * a; let h = x - lp2; tot += (x * x) as f64; hi += (h * h) as f64; n += 1; }
    }
    ((hi / tot.max(1e-12)), (tot / n as f64).sqrt(), 0.0)
}
fn main() {
    let (mut sh, mut cnt) = (0.0, 0);
    for (si, st) in STYLES.iter().enumerate() {
        let m = run(si, 0b10111);
        let f = run(si, 0);
        println!("{:14} melody above 2k {:5.1}%   melody rms {:.3} vs mix {:.3} ({:3.0}%)", st.id, 100.0 * m.0, m.1, f.1, 100.0 * m.1 / f.1.max(1e-9));
        sh += m.0; cnt += 1;
    }
    println!("MEAN above 2k {:.1}%", 100.0 * sh / cnt as f64);
}

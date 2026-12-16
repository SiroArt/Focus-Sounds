use focus_engine::engine::{Engine, MAXF};
use focus_engine::styles::STYLES;
// Does the slow levelling flatten the melody arc? Mean levelling gain and output rms with the melody on and off.
fn main() {
    for id in ["house", "lofi", "baroque", "modern-pop", "nocturne", "chip8", "ambient", "neon-grid"] {
        let si = STYLES.iter().position(|s| s.id == id).unwrap();
        let mut e = Engine::new(48000.0, 3);
        e.request_style(si, 9, None);
        e.set_playing(true);
        let mut acc = [(0.0f64, 0.0f64, 0u64); 2];
        for b in 0..(500.0 * 48000.0 / 128.0) as usize {
            e.render(128);
            if b < 48000 * 30 / 128 { continue; }
            let k = e.section().melody as usize;
            let mut s = 0.0f64; for i in 0..128 { s += (e.out[i] * e.out[i] + e.out[MAXF + i] * e.out[MAXF + i]) as f64 / 2.0; }
            acc[k].0 += 20.0 * (e.agc_gain() as f64).log10() * 128.0; acc[k].1 += s; acc[k].2 += 128;
        }
        let f = |a: (f64, f64, u64)| (a.0 / a.2.max(1) as f64, 10.0 * (a.1 / a.2.max(1) as f64).log10());
        let (off, on) = (f(acc[0]), f(acc[1]));
        println!("{:12} gain off {:5.2} dB on {:5.2} dB | output off {:6.2} dB on {:6.2} dB (on - off: gain {:+.2}, output {:+.2})", id, off.0, on.0, off.1, on.1, on.0 - off.0, on.1 - off.1);
    }
}

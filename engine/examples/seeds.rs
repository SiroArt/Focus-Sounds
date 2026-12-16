use focus_engine::engine::{Engine, MAXF};
use focus_engine::styles::STYLES;
fn main() {
    let id = std::env::args().nth(1).unwrap();
    let i = STYLES.iter().position(|s| s.id == id).unwrap();
    for seed in 1..=10u32 {
        let mut e = Engine::new(48000.0, seed);
        e.agc_on = false;
        e.set_playing(true);
        e.request_style(i, seed * 31 + 7, None);
        let mut sum = 0.0f64; let mut n = 0u64;
        for _ in 0..(20.0 * 48000.0 / 128.0) as usize {
            e.render(128);
            for k in 0..128 { sum += (e.out[k] * e.out[k] + e.out[MAXF + k] * e.out[MAXF + k]) as f64; n += 2; }
        }
        println!("seed {seed:2} rms {:.3} key {} mode {} bpm {}", (sum / n as f64).sqrt(), e.status[2], e.status[3], e.status[4] / 100);
    }
}

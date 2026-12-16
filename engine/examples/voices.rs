use focus_engine::engine::Engine;
use focus_engine::styles::STYLES;
fn main() {
    for (i, s) in STYLES.iter().enumerate() {
        let mut e = Engine::new(48000.0, 1);
        e.set_playing(true);
        e.set_energy(1.0);
        e.request_style(i, 3, None);
        let (mut sum, mut max, mut n) = (0u32, 0u32, 0u32);
        let mut lay = [0u32; 5];
        for b in 0..(20.0 * 48000.0 / 128.0) as usize {
            e.render(128);
            if b > 500 { let v = e.status[16]; sum += v; max = max.max(v); n += 1; for l in 0..5 { lay[l] += e.status[18 + l]; } }
        }
        println!("{:13} avg voices {:5.1} max {} steals {} by layer drums/bass/chords/mel/extra {:?}", s.id, sum as f32 / n as f32, max, e.status[17], lay.map(|x| x / n));
    }
}

use focus_engine::engine::Engine;
use std::time::Instant;
fn time(label: &str, mut e: Engine, secs: f32) {
    let blocks = (secs * 48000.0 / 128.0) as usize;
    let t = Instant::now();
    for _ in 0..blocks { e.render(128); }
    let dt = t.elapsed().as_secs_f32();
    println!("{label:28} {:.1}x realtime, {:.3} ms/block (budget 2.667)", secs / dt, dt * 1000.0 / blocks as f32);
}
fn main() {
    let mut e = Engine::new(48000.0, 1); e.set_playing(true); e.set_music_on(false);
    time("idle fx only", e, 5.0);
    let mut e = Engine::new(48000.0, 1); e.set_playing(true); e.request_style(0, 11, None);
    time("lofi", e, 10.0);
    let mut e = Engine::new(48000.0, 1); e.set_playing(true); e.set_music_on(false); e.set_ambience_master(1.0);
    for i in 0..12 { e.set_ambience(i, 0.7); }
    time("all 12 ambience", e, 5.0);
}

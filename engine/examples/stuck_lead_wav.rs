// Render one style+seed to a WAV, with an optional layer mute mask (bit per layer: drums bass chords melody extra)
use focus_engine::engine::Engine;
use focus_engine::styles::STYLES;
use std::io::Write;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let style = STYLES.iter().position(|s| s.id == a[1]).unwrap();
    let seed: u32 = a[2].parse().unwrap();
    let secs: f32 = a[3].parse().unwrap();
    let mute: u32 = a[4].parse().unwrap();
    let out = &a[5];
    let mut e = Engine::new(48000.0, seed);
    e.set_playing(true);
    e.set_energy(0.45);
    if std::env::var("NOAGC").is_ok() { e.agc_on = false; }
    e.set_muted(mute);
    e.request_style(style, seed, None);
    let blocks = (secs * 48000.0 / 128.0) as usize;
    let mut pcm: Vec<i16> = Vec::with_capacity(blocks * 256);
    for _ in 0..blocks {
        e.render(128);
        for i in 0..128 {
            pcm.push((e.out[i].clamp(-1.0, 1.0) * 32767.0) as i16);
            pcm.push((e.out[focus_engine::engine::MAXF + i].clamp(-1.0, 1.0) * 32767.0) as i16);
        }
    }
    let mut f = std::fs::File::create(out).unwrap();
    let dl = (pcm.len() * 2) as u32;
    f.write_all(b"RIFF").unwrap(); f.write_all(&(36 + dl).to_le_bytes()).unwrap(); f.write_all(b"WAVEfmt ").unwrap();
    f.write_all(&16u32.to_le_bytes()).unwrap(); f.write_all(&1u16.to_le_bytes()).unwrap(); f.write_all(&2u16.to_le_bytes()).unwrap();
    f.write_all(&48000u32.to_le_bytes()).unwrap(); f.write_all(&(48000u32 * 4).to_le_bytes()).unwrap(); f.write_all(&4u16.to_le_bytes()).unwrap(); f.write_all(&16u16.to_le_bytes()).unwrap();
    f.write_all(b"data").unwrap(); f.write_all(&dl.to_le_bytes()).unwrap();
    let bytes: Vec<u8> = pcm.iter().flat_map(|s| s.to_le_bytes()).collect();
    f.write_all(&bytes).unwrap();
}

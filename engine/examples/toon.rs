use focus_engine::engine::{Engine, MAXF};
use focus_engine::styles::STYLES;
use std::io::Write;
// toon <dir> : the cartoon style in three worlds (major, phrygian dominant, harmonic minor), 60 s each
fn main() {
    let dir = std::env::args().nth(1).unwrap();
    std::fs::create_dir_all(&dir).unwrap();
    let si = STYLES.iter().position(|s| s.id == "collectathon").unwrap();
    for (name, mode) in [("major", 0u8), ("desert", 7u8), ("spooky", 6u8)] {
        let mut e = Engine::new(48000.0, 3);
        e.request_style(si, 17, Some((5, mode, 104.0)));
        e.set_playing(true);
        let (mut l, mut r) = (Vec::new(), Vec::new());
        for _ in 0..(60.0 * 48000.0 / 128.0) as usize { e.render(128); l.extend_from_slice(&e.out[..128]); r.extend_from_slice(&e.out[MAXF..MAXF + 128]); }
        let n = l.len(); let mut b = Vec::new();
        b.extend_from_slice(b"RIFF"); b.extend_from_slice(&((36 + n * 4) as u32).to_le_bytes()); b.extend_from_slice(b"WAVEfmt ");
        b.extend_from_slice(&16u32.to_le_bytes()); b.extend_from_slice(&1u16.to_le_bytes()); b.extend_from_slice(&2u16.to_le_bytes());
        b.extend_from_slice(&48000u32.to_le_bytes()); b.extend_from_slice(&(48000u32 * 4).to_le_bytes()); b.extend_from_slice(&4u16.to_le_bytes()); b.extend_from_slice(&16u16.to_le_bytes());
        b.extend_from_slice(b"data"); b.extend_from_slice(&((n * 4) as u32).to_le_bytes());
        for i in 0..n { b.extend_from_slice(&((l[i].clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()); b.extend_from_slice(&((r[i].clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()); }
        std::fs::File::create(format!("{dir}/{name}.wav")).unwrap().write_all(&b).unwrap();
        println!("{name}: rms ok");
    }
}

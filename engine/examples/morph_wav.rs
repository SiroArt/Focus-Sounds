use focus_engine::engine::{Engine, MAXF};
use focus_engine::styles::STYLES;
use std::io::Write;
// morph_wav <from> <to|same> <out.wav> : renders until the second hand-over has arrived and prints where it happens
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let from = STYLES.iter().position(|s| s.id == a[1]).unwrap();
    let to = if a[2] == "same" { from } else { STYLES.iter().position(|s| s.id == a[2]).unwrap() };
    let sr = 48000.0f32;
    let mut e = Engine::new(sr, 21);
    if a[2] != "same" { e.set_medley(true, (1u32 << from) | (1u32 << to)); }
    e.request_style(from, 5, None);
    e.set_playing(true);
    let (mut l, mut r) = (Vec::new(), Vec::new());
    let (mut last_m, mut last_sec) = (0, e.status[9]);
    let mut t = 0usize;
    let mut arrived: Option<usize> = None;
    loop {
        e.render(128);
        l.extend_from_slice(&e.out[..128]); r.extend_from_slice(&e.out[MAXF..MAXF + 128]);
        t += 128;
        if e.status[12] != last_m { println!("{:6.1}s: hand-over {} (style {} {} bpm)", t as f32 / sr, if e.status[12] == 1 { "starts" } else { "arrived" }, STYLES[e.status[1] as usize].id, e.status[4] / 100); if e.status[12] == 0 && arrived.is_none() { arrived = Some(t); } last_m = e.status[12]; }
        if e.status[9] != last_sec { println!("{:6.1}s: new section is style {}", t as f32 / sr, STYLES[e.status[1] as usize].id); last_sec = e.status[9]; }
        if t as f32 / sr > 200.0 || arrived.map_or(false, |x| t > x + 14 * 48000) { break; }
    }
    let n = l.len();
    let mut b = Vec::new();
    b.extend_from_slice(b"RIFF"); b.extend_from_slice(&((36 + n * 4) as u32).to_le_bytes()); b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes()); b.extend_from_slice(&1u16.to_le_bytes()); b.extend_from_slice(&2u16.to_le_bytes());
    b.extend_from_slice(&48000u32.to_le_bytes()); b.extend_from_slice(&(48000u32 * 4).to_le_bytes()); b.extend_from_slice(&4u16.to_le_bytes()); b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data"); b.extend_from_slice(&((n * 4) as u32).to_le_bytes());
    for i in 0..n { b.extend_from_slice(&((l[i].clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()); b.extend_from_slice(&((r[i].clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()); }
    std::fs::File::create(&a[3]).unwrap().write_all(&b).unwrap();
}

//! Offline renderer: `render <dir> [style-id ...]` writes a WAV per style, `render --amb <dir>` one per ambience sound.
use focus_engine::ambience;
use focus_engine::engine::{Engine, MAXF};
use focus_engine::styles::STYLES;
use std::io::Write;

pub fn write_wav(path: &str, l: &[f32], r: &[f32], sr: u32) {
    let n = l.len();
    let mut b = Vec::with_capacity(44 + n * 4);
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&((36 + n * 4) as u32).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&2u16.to_le_bytes());
    b.extend_from_slice(&sr.to_le_bytes());
    b.extend_from_slice(&(sr * 4).to_le_bytes());
    b.extend_from_slice(&4u16.to_le_bytes());
    b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&((n * 4) as u32).to_le_bytes());
    for i in 0..n {
        b.extend_from_slice(&((l[i].clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
        b.extend_from_slice(&((r[i].clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
    }
    std::fs::File::create(path).unwrap().write_all(&b).unwrap();
}

fn run(e: &mut Engine, seconds: f32, sr: f32) -> (Vec<f32>, Vec<f32>) {
    let total = (seconds * sr) as usize;
    let (mut l, mut r) = (Vec::with_capacity(total), Vec::with_capacity(total));
    let mut done = 0;
    while done < total {
        let n = 128.min(total - done);
        e.render(n);
        l.extend_from_slice(&e.out[..n]);
        r.extend_from_slice(&e.out[MAXF..MAXF + n]);
        done += n;
    }
    (l, r)
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let sr = 48000.0;
    if args.first().map(|s| s.as_str()) == Some("--amb") {
        let dir = &args[1];
        std::fs::create_dir_all(dir).unwrap();
        for (i, id) in ambience::IDS.iter().enumerate() {
            let mut e = Engine::new(sr, 1);
            e.set_playing(true);
            e.set_music_on(false);
            e.set_ambience_master(1.0);
            e.set_ambience(i, 1.0);
            let _ = run(&mut e, 3.0, sr);
            let (l, r) = run(&mut e, 20.0, sr);
            let rms = ((l.iter().map(|x| x * x).sum::<f32>() + r.iter().map(|x| x * x).sum::<f32>()) / (2 * l.len()) as f32).sqrt();
            println!("{id:10} rms {rms:.4}");
            write_wav(&format!("{dir}/{id}.wav"), &l, &r, 48000);
        }
        return;
    }
    if args.first().map(|s| s.as_str()) == Some("--calib") {
        for (i, s) in STYLES.iter().enumerate() {
            let mut acc = 0.0;
            for seed in 1..=3u32 {
                let mut e = Engine::new(sr, seed);
                e.agc_on = false;
                e.set_playing(true);
                e.request_style(i, seed * 977, None);
                let (l, r) = run(&mut e, 20.0, sr);
                acc += ((l.iter().map(|x| x * x).sum::<f32>() + r.iter().map(|x| x * x).sum::<f32>()) / (2 * l.len()) as f32).sqrt();
            }
            println!("{} {:.4}", s.id, acc / 3.0);
        }
        return;
    }
    if args.first().map(|s| s.as_str()) == Some("--lim") {
        for (i, s) in STYLES.iter().enumerate() {
            let mut e = Engine::new(sr, 3);
            e.set_playing(true);
            e.request_style(i, 3 * 977, None);
            let (mut hot, mut blocks, mut worst) = (0, 0, 0.0f32);
            for b in 0..(24.0 * sr / 128.0) as usize {
                e.render(128);
                if b > 800 {
                    let red = f32::from_bits(e.status[14]);
                    blocks += 1;
                    if red > 0.1 { hot += 1; }
                    worst = worst.max(red);
                }
            }
            println!("{:13} limiter engaged in {:4.1}% of blocks, deepest {:.2}", s.id, 100.0 * hot as f32 / blocks as f32, worst);
        }
        return;
    }
    let dir = &args[0];
    std::fs::create_dir_all(dir).unwrap();
    let want: Vec<&String> = args[1..].iter().collect();
    for (i, s) in STYLES.iter().enumerate() {
        if !want.is_empty() && !want.iter().any(|w| *w == s.id) {
            continue;
        }
        let mut e = Engine::new(sr, 7);
        e.set_playing(true);
        e.request_style(i, 11, None);
        let secs: f32 = std::env::var("RENDER_SECS").ok().and_then(|s| s.parse().ok()).unwrap_or(30.0);
        let (l, r) = run(&mut e, secs, sr);
        let rms = ((l.iter().map(|x| x * x).sum::<f32>() + r.iter().map(|x| x * x).sum::<f32>()) / (2 * l.len()) as f32).sqrt();
        let peak = l.iter().chain(r.iter()).fold(0.0f32, |a, b| a.max(b.abs()));
        println!("{:14} rms {rms:.4} peak {peak:.3} bpm {}", s.id, e.status[4] / 100);
        write_wav(&format!("{dir}/{}.wav", s.id), &l, &r, 48000);
    }
}

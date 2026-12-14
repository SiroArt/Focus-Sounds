//! Minimal WAV reader/writer: PCM16 and float32, any channel count. Returns planar f32.
use std::fs;

pub struct Wav {
    pub rate: u32,
    pub ch: Vec<Vec<f32>>,
}

pub fn read(path: &str) -> Result<Wav, String> {
    let b = fs::read(path).map_err(|e| format!("{path}: {e}"))?;
    if b.len() < 44 || &b[0..4] != b"RIFF" || &b[8..12] != b"WAVE" {
        return Err(format!("{path}: not a WAV file"));
    }
    let (mut fmt, mut channels, mut rate, mut bits) = (0u16, 0usize, 0u32, 0u16);
    let mut i = 12;
    let mut data: Option<&[u8]> = None;
    while i + 8 <= b.len() {
        let id = &b[i..i + 4];
        let size = u32::from_le_bytes([b[i + 4], b[i + 5], b[i + 6], b[i + 7]]) as usize;
        let body = &b[i + 8..(i + 8 + size).min(b.len())];
        if id == b"fmt " && body.len() >= 16 {
            fmt = u16::from_le_bytes([body[0], body[1]]);
            channels = u16::from_le_bytes([body[2], body[3]]) as usize;
            rate = u32::from_le_bytes([body[4], body[5], body[6], body[7]]);
            bits = u16::from_le_bytes([body[14], body[15]]);
        } else if id == b"data" {
            data = Some(body);
        }
        i += 8 + size + (size & 1);
    }
    let data = data.ok_or("no data chunk")?;
    if channels == 0 {
        return Err("no fmt chunk".into());
    }
    let mut ch = vec![Vec::new(); channels];
    match (fmt, bits) {
        (1, 16) => {
            for (n, s) in data.chunks_exact(2).enumerate() {
                ch[n % channels].push(i16::from_le_bytes([s[0], s[1]]) as f32 / 32768.0);
            }
        }
        (3, 32) => {
            for (n, s) in data.chunks_exact(4).enumerate() {
                ch[n % channels].push(f32::from_le_bytes([s[0], s[1], s[2], s[3]]));
            }
        }
        _ => return Err(format!("unsupported WAV format {fmt}/{bits} bit")),
    }
    Ok(Wav { rate, ch })
}

pub fn write_f32(path: &str, rate: u32, ch: &[Vec<f32>]) -> Result<(), String> {
    let n = ch[0].len();
    let c = ch.len();
    let mut out = Vec::with_capacity(44 + n * c * 4);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&((36 + n * c * 4) as u32).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&3u16.to_le_bytes());
    out.extend_from_slice(&(c as u16).to_le_bytes());
    out.extend_from_slice(&rate.to_le_bytes());
    out.extend_from_slice(&(rate * c as u32 * 4).to_le_bytes());
    out.extend_from_slice(&((c * 4) as u16).to_le_bytes());
    out.extend_from_slice(&32u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&((n * c * 4) as u32).to_le_bytes());
    for i in 0..n {
        for chan in ch {
            out.extend_from_slice(&chan[i].to_le_bytes());
        }
    }
    fs::write(path, out).map_err(|e| format!("{path}: {e}"))
}

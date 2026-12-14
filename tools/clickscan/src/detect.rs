//! Detectors for things that sound like clicks, dropouts, clipping and rasp in one channel.

#[derive(Clone, Debug)]
pub struct Event {
    pub t: f64,
    pub kind: &'static str,
    pub score: f32,
    pub detail: String,
}

fn prefix_sq(v: &[f32]) -> Vec<f64> {
    let mut p = Vec::with_capacity(v.len() + 1);
    p.push(0.0);
    for &x in v {
        p.push(p[p.len() - 1] + (x as f64) * (x as f64));
    }
    p
}

fn rms_range(p: &[f64], a: usize, b: usize) -> f32 {
    let (a, b) = (a.min(p.len() - 1), b.min(p.len() - 1));
    if b <= a {
        return 0.0;
    }
    (((p[b] - p[a]) / (b - a) as f64).max(0.0)).sqrt() as f32
}

/// Single-sample jumps that the surrounding signal does not explain: a step in a smooth tone, a cut-off note, a
/// buffer seam. Drum onsets are excluded because the signal after them is as busy as the jump itself.
pub fn clicks(x: &[f32], rate: u32) -> Vec<Event> {
    let d1: Vec<f32> = x.windows(2).map(|w| w[1] - w[0]).collect();
    let p = prefix_sq(&d1);
    let ms = |m: f64| (rate as f64 * m / 1000.0) as usize;
    let (gap, span) = (ms(0.2).max(2), ms(5.0).max(16));
    let mut out: Vec<Event> = Vec::new();
    for i in span + gap..d1.len().saturating_sub(span + gap) {
        let a = d1[i].abs();
        if a < 0.0015 {
            continue;
        }
        let before = rms_range(&p, i - span - gap, i - gap);
        let after = rms_range(&p, i + gap, i + gap + span);
        let scale = before.max(after);
        let score = a / (scale + 2e-4);
        if score < 7.0 {
            continue;
        }
        let t = (i + 1) as f64 / rate as f64;
        match out.last_mut() {
            Some(l) if t - l.t < 0.003 && l.kind == "click" => {
                if score > l.score {
                    l.score = score;
                    l.t = t;
                    l.detail = format!("jump {:.4}", d1[i]);
                }
            }
            _ => out.push(Event { t, kind: "click", score, detail: format!("jump {:.4}", d1[i]) }),
        }
    }
    drop_periodic(out)
}

/// A saw or square wave is a train of equal jumps, one per period: the detector sees them, but they are the sound
/// itself. A detection counts as periodic when equal jumps of the same sign sit at multiples of one spacing
/// (1-30 ms) next to it, and is dropped. What stays are the one-off jumps: seams, cut-off notes, buffer glitches.
fn drop_periodic(events: Vec<Event>) -> Vec<Event> {
    let jump = |e: &Event| e.detail.trim_start_matches("jump ").parse::<f32>().unwrap_or(0.0);
    let keep: Vec<bool> = events
        .iter()
        .enumerate()
        .map(|(i, e)| {
            let je = jump(e);
            for f in events.iter().filter(|f| (f.t - e.t).abs() > 0.0008 && (f.t - e.t).abs() < 0.03) {
                let jf = jump(f);
                if je * jf <= 0.0 || (jf / je) < 0.6 || (jf / je) > 1.6 {
                    continue;
                }
                let p = f.t - e.t;
                let matches = (-3i32..=3)
                    .filter(|k| *k != 0 && *k != 1)
                    .filter(|k| events.iter().enumerate().any(|(j, g)| j != i && (g.t - (e.t + *k as f64 * p)).abs() < 0.0003 && jump(g) * je > 0.0 && (jump(g) / je) > 0.6 && (jump(g) / je) < 1.6))
                    .count();
                if matches >= 1 {
                    return false;
                }
            }
            true
        })
        .collect();
    events.into_iter().zip(keep).filter(|(_, k)| *k).map(|(e, _)| e).collect()
}

/// Runs of exact zeros inside music, and a 128-sample block repeated exactly (a stuck render quantum).
pub fn dropouts(x: &[f32], rate: u32) -> Vec<Event> {
    let p = prefix_sq(x);
    let around = (rate as usize) / 20;
    let mut out = Vec::new();
    let mut i = 0;
    while i < x.len() {
        if x[i].abs() < 1e-7 {
            let s = i;
            while i < x.len() && x[i].abs() < 1e-7 {
                i += 1;
            }
            let len = i - s;
            if len >= 16 && s > around && i + around < x.len() {
                let level = rms_range(&p, s - around, s).max(rms_range(&p, i, i + around));
                // loud material on both sides = a hole in the music, not a rest
                let both = rms_range(&p, s - around, s).min(rms_range(&p, i, i + around));
                if level > 0.005 && both > 0.002 {
                    out.push(Event { t: s as f64 / rate as f64, kind: "dropout", score: len as f32, detail: format!("{} zero samples = {:.2} ms", len, len as f64 * 1000.0 / rate as f64) });
                }
            }
        } else {
            i += 1;
        }
    }
    let mut b = 128;
    while b + 256 <= x.len() {
        let (a1, a2) = (&x[b..b + 128], &x[b + 128..b + 256]);
        if a1 == a2 && a1.iter().any(|v| v.abs() > 0.01) {
            out.push(Event { t: b as f64 / rate as f64, kind: "repeat-block", score: 128.0, detail: "a 128-sample block repeated exactly".into() });
        }
        b += 128;
    }
    out
}

/// Flat tops: several samples stuck at the same extreme value.
pub fn clipping(x: &[f32], rate: u32, level: f32) -> Vec<Event> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < x.len() {
        if x[i].abs() >= level {
            let s = i;
            while i < x.len() && x[i].abs() >= level && (x[i] - x[s]).abs() < 1e-4 {
                i += 1;
            }
            if i - s >= 3 {
                out.push(Event { t: s as f64 / rate as f64, kind: "clip", score: (i - s) as f32, detail: format!("{} samples at {:.3}", i - s, x[s]) });
            }
            i = i.max(s + 1);
        } else {
            i += 1;
        }
    }
    out
}

/// Rasp: windows (20 ms) where the energy sits far higher in frequency than it usually does, at audible level.
pub fn rasp(x: &[f32], rate: u32) -> Vec<Event> {
    let w = (rate as usize) / 50;
    let n = x.len() / w;
    let mut ratio = Vec::with_capacity(n);
    let mut level = Vec::with_capacity(n);
    for k in 0..n {
        let s = &x[k * w..(k + 1) * w];
        let e: f64 = s.iter().map(|v| (*v as f64).powi(2)).sum::<f64>() / w as f64;
        let d: f64 = s.windows(2).map(|p| ((p[1] - p[0]) as f64).powi(2)).sum::<f64>() / (w - 1) as f64;
        ratio.push(if e > 1e-10 { (d / e).sqrt() as f32 } else { 0.0 });
        level.push(e.sqrt() as f32);
    }
    let mut out = Vec::new();
    let half = 25; // 0.5 s each side
    for k in 0..n {
        if level[k] < 0.01 {
            continue;
        }
        let lo = k.saturating_sub(half);
        let hi = (k + half).min(n);
        let mut near: Vec<f32> = ratio[lo..hi].iter().copied().filter(|r| *r > 0.0).collect();
        if near.len() < 10 {
            continue;
        }
        near.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let med = near[near.len() / 2];
        let score = ratio[k] / med.max(1e-6);
        if score > 2.5 {
            out.push(Event { t: (k * w) as f64 / rate as f64, kind: "rasp", score, detail: format!("high-frequency ratio {:.2}x the 1 s median, level {:.3}", score, level[k]) });
        }
    }
    out
}

pub fn scan(x: &[f32], rate: u32, clip_level: f32) -> Vec<Event> {
    let mut v = clicks(x, rate);
    v.extend(dropouts(x, rate));
    v.extend(clipping(x, rate, clip_level));
    v.extend(rasp(x, rate));
    v.sort_by(|a, b| a.t.partial_cmp(&b.t).unwrap());
    v
}

/// Clicks per 100 ms window with at least `min` detections: crackle.
pub fn crackle(events: &[Event], min: usize) -> Vec<(f64, usize)> {
    let mut out = Vec::new();
    let clicks: Vec<f64> = events.iter().filter(|e| e.kind == "click").map(|e| e.t).collect();
    let mut i = 0;
    while i < clicks.len() {
        let mut j = i;
        while j < clicks.len() && clicks[j] - clicks[i] < 0.1 {
            j += 1;
        }
        if j - i >= min {
            out.push((clicks[i], j - i));
            i = j;
        } else {
            i += 1;
        }
    }
    out
}

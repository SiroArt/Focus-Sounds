//! Compare a live recording with an offline render of the same music: find the lag, then where they part ways.
use crate::detect::Event;

pub struct Window {
    pub t: f64,
    pub lag: i64,
    pub corr: f32,
    pub resid_db: f32,
}

fn decimate(x: &[f32], by: usize) -> Vec<f32> {
    x.chunks(by).map(|c| c.iter().sum::<f32>() / c.len() as f32).collect()
}

fn corr_at(a: &[f32], b: &[f32], start_a: usize, len: usize, lag: i64) -> f32 {
    let (mut ab, mut aa, mut bb) = (0f64, 0f64, 0f64);
    for i in 0..len {
        let ia = start_a + i;
        let ib = ia as i64 + lag;
        if ib < 0 || ib as usize >= b.len() || ia >= a.len() {
            continue;
        }
        let (x, y) = (a[ia] as f64, b[ib as usize] as f64);
        ab += x * y;
        aa += x * x;
        bb += y * y;
    }
    if aa < 1e-12 || bb < 1e-12 {
        return 0.0;
    }
    (ab / (aa * bb).sqrt()) as f32
}

/// Best lag (samples; positive = the offline render is that much later) for the window of `a` starting at `start`.
pub fn best_lag(a: &[f32], b: &[f32], start: usize, len: usize, centre: i64, radius: i64) -> (i64, f32) {
    let by = 8usize;
    let (da, db) = (decimate(a, by), decimate(b, by));
    let mut best = (centre, -2.0f32);
    let r = radius / by as i64;
    for k in -r..=r {
        let lag = centre + k * by as i64;
        let c = corr_at(&da, &db, start / by, len / by, lag / by as i64);
        if c > best.1 {
            best = (lag, c);
        }
    }
    let mut fine = best;
    for d in -(by as i64)..=(by as i64) {
        let lag = best.0 + d;
        let c = corr_at(a, b, start, len, lag);
        if c > fine.1 {
            fine = (lag, c);
        }
    }
    fine
}

/// For each 1 s window: lag, correlation and the residual after the best gain.
pub fn windows(a: &[f32], b: &[f32], rate: u32, offset_samples: i64, skip_s: f64) -> Vec<Window> {
    let len = rate as usize;
    let mut out = Vec::new();
    let mut centre = offset_samples;
    let mut start = (skip_s * rate as f64) as usize;
    while start + len <= a.len() {
        let (lag, c) = best_lag(a, b, start, len, centre, (rate as i64) / 25);
        if c > 0.5 {
            centre = lag;
        }
        let (mut ab, mut bb, mut aa) = (0f64, 0f64, 0f64);
        for i in 0..len {
            let ib = (start + i) as i64 + lag;
            if ib < 0 || ib as usize >= b.len() {
                continue;
            }
            let (x, y) = (a[start + i] as f64, b[ib as usize] as f64);
            ab += x * y;
            bb += y * y;
            aa += x * x;
        }
        let g = if bb > 0.0 { ab / bb } else { 0.0 };
        let resid = (aa - 2.0 * g * ab + g * g * bb).max(0.0);
        out.push(Window { t: start as f64 / rate as f64, lag, corr: c, resid_db: if aa > 0.0 { 10.0 * (resid / aa).max(1e-12).log10() as f32 } else { -120.0 } });
        start += len;
    }
    out
}

/// Samples where live and offline differ by far more than they do around it (after the window's lag and gain).
pub fn residual_spikes(a: &[f32], b: &[f32], rate: u32, wins: &[Window]) -> Vec<Event> {
    let mut out: Vec<Event> = Vec::new();
    for w in wins {
        if w.corr < 0.9 {
            continue;
        }
        let start = (w.t * rate as f64) as usize;
        let len = rate as usize;
        let (mut ab, mut bb) = (0f64, 0f64);
        for i in 0..len {
            let ib = (start + i) as i64 + w.lag;
            if ib < 0 || ib as usize >= b.len() {
                continue;
            }
            ab += a[start + i] as f64 * b[ib as usize] as f64;
            bb += (b[ib as usize] as f64).powi(2);
        }
        let g = if bb > 0.0 { ab / bb } else { 1.0 };
        let e: Vec<f32> = (0..len)
            .map(|i| {
                let ib = (start + i) as i64 + w.lag;
                if ib < 0 || ib as usize >= b.len() { 0.0 } else { a[start + i] - (g as f32) * b[ib as usize] }
            })
            .collect();
        let rms = (e.iter().map(|v| (*v as f64).powi(2)).sum::<f64>() / len as f64).sqrt() as f32;
        let thr = (rms * 8.0).max(0.004);
        let mut i = 0;
        while i < len {
            if e[i].abs() > thr {
                let s = i;
                let mut peak = e[i].abs();
                while i < len && (i - s) < 200 && e[i..(i + 24).min(len)].iter().any(|v| v.abs() > thr) {
                    peak = peak.max(e[i].abs());
                    i += 1;
                }
                out.push(Event { t: (start + s) as f64 / rate as f64, kind: "differs", score: peak / rms.max(1e-6), detail: format!("peak {:.4}, {} samples long, window rms {:.5}", peak, i - s, rms) });
            } else {
                i += 1;
            }
        }
    }
    out
}

/// Limiter gain reduction from the signal before and after it, per 50 ms.
pub fn gain_reduction(pre: &[f32], post: &[f32], rate: u32) -> Vec<(f64, f32)> {
    let w = rate as usize / 20;
    let n = pre.len().min(post.len()) / w;
    (0..n)
        .filter_map(|k| {
            let rp: f64 = pre[k * w..(k + 1) * w].iter().map(|v| (*v as f64).powi(2)).sum::<f64>() / w as f64;
            let rq: f64 = post[k * w..(k + 1) * w].iter().map(|v| (*v as f64).powi(2)).sum::<f64>() / w as f64;
            if rp < 1e-8 {
                None
            } else {
                Some((k as f64 * 0.05, 10.0 * (rq / rp).log10() as f32))
            }
        })
        .collect()
}

/// `[[time,"Kind"],...]` as written by capture.mjs: the start times of all audio sources, clustered into note onsets.
pub fn read_starts(path: &str) -> Result<Vec<f64>, String> {
    let s = std::fs::read_to_string(path).map_err(|e| format!("{path}: {e}"))?;
    let mut times = Vec::new();
    for part in s.split("],[") {
        let part = part.trim_matches(|c| c == '[' || c == ']');
        let first = part.split(',').next().unwrap_or("");
        if let Ok(t) = first.parse::<f64>() {
            times.push(t);
        }
    }
    times.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let mut onsets: Vec<f64> = Vec::new();
    for t in times {
        if onsets.last().map_or(true, |l| t - l > 0.002) {
            onsets.push(t);
        }
    }
    Ok(onsets)
}

pub struct NoteMatch {
    pub t_live: f64,
    pub t_off: f64,
    pub lag: i64,
    pub corr: f32,
    pub level_ratio: f32,
}

/// Compare the audio right after every note onset, pairing live onsets with offline ones by order.
/// `live_t0` is the context time of the first captured live frame.
pub fn per_note(live: &[f32], off: &[f32], rate: u32, live_on: &[f64], off_on: &[f64], live_t0: f64, offset: f64) -> Vec<NoteMatch> {
    let len = (rate as f64 * 0.15) as usize;
    let mut out = Vec::new();
    for &tl in live_on {
        // the offline onset that this one should correspond to: nearest after removing the median offset
        let guess = tl - offset;
        let to = match off_on.iter().min_by(|a, b| (*a - guess).abs().partial_cmp(&(*b - guess).abs()).unwrap()) {
            Some(t) if (t - guess).abs() < 0.05 => *t,
            _ => continue,
        };
        let sl = ((tl - live_t0) * rate as f64) as i64;
        if sl < 0 || sl as usize + len + 2000 >= live.len() {
            continue;
        }
        let so = (to * rate as f64) as i64;
        let (a, b) = (&live[sl as usize..sl as usize + len], off);
        // lag search of +-25 ms around the offline onset
        let mut best = (0i64, -2.0f32);
        for d in -((rate / 40) as i64)..=((rate / 40) as i64) {
            let c = corr_at(a, b, 0, len, so + d);
            if c > best.1 {
                best = (so + d, c);
            }
        }
        let (mut ea, mut eb) = (0f64, 0f64);
        for i in 0..len {
            let ib = (best.0 + i as i64) as usize;
            if ib < b.len() {
                ea += (a[i] as f64).powi(2);
                eb += (b[ib] as f64).powi(2);
            }
        }
        out.push(NoteMatch { t_live: tl, t_off: to, lag: best.0 - so, corr: best.1, level_ratio: if eb > 0.0 { (ea / eb).sqrt() as f32 } else { 0.0 } });
    }
    out
}

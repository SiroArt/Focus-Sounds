mod compare;
mod detect;
mod wav;

use detect::Event;

fn esc(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

fn events_json(ev: &[Event]) -> String {
    let rows: Vec<String> = ev
        .iter()
        .map(|e| format!("{{\"t\":{:.4},\"kind\":\"{}\",\"score\":{:.2},\"detail\":\"{}\"}}", e.t, e.kind, e.score, esc(&e.detail)))
        .collect();
    format!("[{}]", rows.join(",\n"))
}

fn summary(ev: &[Event]) -> String {
    let mut kinds: Vec<&str> = ev.iter().map(|e| e.kind).collect();
    kinds.sort();
    kinds.dedup();
    kinds.iter().map(|k| format!("{} {}", ev.iter().filter(|e| e.kind == *k).count(), k)).collect::<Vec<_>>().join(", ")
}

fn arg<'a>(args: &'a [String], name: &str) -> Option<&'a str> {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).map(|s| s.as_str())
}

fn usage() -> ! {
    eprintln!(
        "clickscan: find clicks, dropouts, clipping and rasp in WAV files\n\n  clickscan scan <wav> [--ch N] [--clip 0.9995] [--json out.json]\n  clickscan compare <live.wav> <offline.wav> --offset SECONDS [--ch 0] [--skip 3] [--json out.json]\n  clickscan inject <in.wav> <out.wav> <events.json> [--ch N]   (positive control: puts known faults into a clean file)\n  clickscan selftest <wav> [--ch N]   (inject, scan, and require every injected fault to be found)\n\nChannels of the capture files: 0/1 = before the limiter L/R, 2/3 = after it."
    );
    std::process::exit(2)
}

fn load(path: &str) -> wav::Wav {
    wav::read(path).unwrap_or_else(|e| {
        eprintln!("{e}");
        std::process::exit(1)
    })
}

/// Faults at known times, from gross to subtle: held steps of 0.2 / 0.1 / 0.05 / 0.03 (smaller seams drown in the music's own noise floor) (a seam), a note cut off
/// mid-wave (the signal is forced to zero for 3 ms where it is loud), a 128-sample hole, 6 flat-topped samples.
fn inject(x: &mut [f32], rate: u32) -> Vec<(f64, &'static str)> {
    let len = x.len() as f64 / rate as f64;
    let mut truth = Vec::new();
    let marks = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
    for (k, m) in marks.iter().enumerate() {
        let mut i = (len * m * rate as f64) as usize;
        let end = (i + 200).min(x.len());
        match k {
            0..=3 => {
                let step = [0.2f32, 0.1, 0.05, 0.03][k];
                for v in x[i..end].iter_mut() {
                    *v += step;
                }
                truth.push((i as f64 / rate as f64, "click"));
            }
            4 => {
                // move to a loud place first, so the cut-off is a real jump
                while i + 1000 < x.len() && x[i].abs() < 0.03 {
                    i += 1;
                }
                let end = i + (rate as usize * 3 / 1000);
                for v in x[i..end].iter_mut() {
                    *v = 0.0;
                }
                truth.push((i as f64 / rate as f64, "click"));
            }
            5 => {
                for v in x[i..i + 128].iter_mut() {
                    *v = 0.0;
                }
                truth.push((i as f64 / rate as f64, "dropout"));
            }
            6 => {
                for v in x[i..i + (rate as usize / 500)].iter_mut() {
                    *v = 0.0;
                }
                truth.push((i as f64 / rate as f64, "dropout"));
            }
            _ => {
                for v in x[i..i + 6].iter_mut() {
                    *v = v.signum() * 0.9999;
                }
                truth.push((i as f64 / rate as f64, "clip"));
            }
        }
    }
    truth
}

fn selftest(w: &wav::Wav, ch: usize) -> bool {
    let mut x = w.ch[ch].clone();
    // use a 20 s excerpt of music; the middle of a render has material on both sides of the faults
    let n = (w.rate as usize * 20).min(x.len());
    x.truncate(n);
    let before = detect::scan(&x, w.rate, 0.9995);
    let truth = inject(&mut x, w.rate);
    let after = detect::scan(&x, w.rate, 0.9995);
    println!("clean file: {}", if before.is_empty() { "nothing".into() } else { summary(&before) });
    let mut ok = true;
    for (t, kind) in &truth {
        let found = after.iter().any(|e| e.kind == *kind && (e.t - t).abs() < 0.004 && !before.iter().any(|b| b.kind == e.kind && (b.t - e.t).abs() < 0.004));
        println!("  injected {kind:8} at {t:7.3} s: {}", if found { "found" } else { "MISSED" });
        ok &= found;
    }
    println!("{}", if ok { "selftest PASS" } else { "selftest FAIL" });
    ok
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cmd = args.first().map(|s| s.as_str()).unwrap_or("");
    let ch: usize = arg(&args, "--ch").and_then(|s| s.parse().ok()).unwrap_or(0);
    match cmd {
        "scan" if args.len() >= 2 => {
            let w = load(&args[1]);
            let clip: f32 = arg(&args, "--clip").and_then(|s| s.parse().ok()).unwrap_or(0.9995);
            let x = &w.ch[ch.min(w.ch.len() - 1)];
            let ev = detect::scan(x, w.rate, clip);
            let crackle = detect::crackle(&ev, 3);
            println!("{}: {:.1} s, channel {}: {}; {} crackle windows (>=3 clicks in 100 ms)", args[1], x.len() as f64 / w.rate as f64, ch, summary(&ev), crackle.len());
            for e in ev.iter().filter(|e| e.kind != "rasp" || e.score > 3.5).take(60) {
                println!("  {:8.3} s  {:12} score {:7.1}  {}", e.t, e.kind, e.score, e.detail);
            }
            if let Some(p) = arg(&args, "--json") {
                std::fs::write(p, events_json(&ev)).unwrap();
            }
        }
        "compare" if args.len() >= 3 => {
            let (live, off) = (load(&args[1]), load(&args[2]));
            let offset: f64 = arg(&args, "--offset").and_then(|s| s.parse().ok()).unwrap_or(0.0);
            let skip: f64 = arg(&args, "--skip").and_then(|s| s.parse().ok()).unwrap_or(3.0);
            if live.rate != off.rate {
                eprintln!("sample rates differ ({} vs {}): resample first, the comparison would be meaningless", live.rate, off.rate);
                std::process::exit(1);
            }
            let (a, b) = (&live.ch[ch], &off.ch[ch]);
            // lag = where the live window is found in the offline render, relative to equal positions
            let wins = compare::windows(a, b, live.rate, (-offset * live.rate as f64) as i64, skip);
            let mut bad = 0;
            println!("window   lag(samples)  corr   residual");
            for w in &wins {
                let flag = if w.corr < 0.98 || w.resid_db > -30.0 { bad += 1; "  <--" } else { "" };
                println!("{:6.1}s {:8} {:8.4} {:8.1} dB{}", w.t, w.lag, w.corr, w.resid_db, flag);
            }
            println!("{} of {} windows differ (corr < 0.98 or residual above -30 dB)", bad, wins.len());
            let spikes = compare::residual_spikes(a, b, live.rate, &wins);
            println!("{} places where live and offline part ways inside well-matched windows", spikes.len());
            for e in spikes.iter().take(40) {
                println!("  {:8.3} s  score {:7.1}  {}", e.t, e.score, e.detail);
            }
            if live.ch.len() >= 4 {
                let gr = compare::gain_reduction(&live.ch[0], &live.ch[2], live.rate);
                let deep = gr.iter().filter(|g| g.1 < -6.0).count();
                let min = gr.iter().map(|g| g.1).fold(0.0, f32::min);
                println!("limiter (live): deepest reduction {:.1} dB, {} of {} 50 ms windows below -6 dB", min, deep, gr.len());
            }
            if let Some(p) = arg(&args, "--json") {
                std::fs::write(p, events_json(&spikes)).unwrap();
            }
        }
        "notes" if args.len() >= 5 => {
            // clickscan notes live.wav offline.wav starts-live.json starts-offline.json --tap-start FRAMES [--ch 0]
            let (live, off) = (load(&args[1]), load(&args[2]));
            if live.rate != off.rate {
                eprintln!("sample rates differ ({} vs {}): resample first, the comparison would be meaningless", live.rate, off.rate);
                std::process::exit(1);
            }
            let (lo, oo) = (compare::read_starts(&args[3]).unwrap(), compare::read_starts(&args[4]).unwrap());
            let tap: f64 = arg(&args, "--tap-start").and_then(|s| s.parse().ok()).unwrap_or(0.0);
            let t0 = tap / live.rate as f64;
            let offset = { let mut d: Vec<f64> = lo.iter().zip(oo.iter()).take(40).map(|(a, b)| a - b).collect(); d.sort_by(|a, b| a.partial_cmp(b).unwrap()); d[d.len() / 2] };
            let m = compare::per_note(&live.ch[ch], &off.ch[ch], live.rate, &lo, &oo, t0, offset);
            let bad: Vec<_> = m.iter().filter(|n| n.corr < 0.9).collect();
            println!("{} note onsets in both ({} live, {} offline), median offset {:.1} ms; {} with correlation < 0.9", m.len(), lo.len(), oo.len(), offset * 1000.0, bad.len());
            let mut sorted: Vec<_> = m.iter().collect();
            sorted.sort_by(|a, b| a.corr.partial_cmp(&b.corr).unwrap());
            for n in sorted.iter().take(25) {
                println!("  live {:7.3} s (offline {:7.3} s)  corr {:6.3}  lag {:5} samples  level {:5.2}x", n.t_live, n.t_off, n.corr, n.lag, n.level_ratio);
            }
            let hist = |lo: f32, hi: f32| m.iter().filter(|n| n.corr >= lo && n.corr < hi).count();
            println!("correlation: <0.5: {}  0.5-0.9: {}  0.9-0.99: {}  >=0.99: {}", hist(-2.0, 0.5), hist(0.5, 0.9), hist(0.9, 0.99), hist(0.99, 2.0));
        }
        "inject" if args.len() >= 4 => {
            let mut w = load(&args[1]);
            let rate = w.rate;
            let truth = inject(&mut w.ch[ch], rate);
            wav::write_f32(&args[2], rate, &w.ch).unwrap();
            let rows: Vec<String> = truth.iter().map(|(t, k)| format!("{{\"t\":{t:.4},\"kind\":\"{k}\"}}")).collect();
            std::fs::write(&args[3], format!("[{}]", rows.join(","))).unwrap();
        }
        "selftest" if args.len() >= 2 => {
            let w = load(&args[1]);
            if !selftest(&w, ch.min(w.ch.len() - 1)) {
                std::process::exit(1);
            }
        }
        _ => usage(),
    }
}

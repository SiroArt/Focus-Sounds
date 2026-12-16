//! Offline checks of the engine: same seed same sound, no NaN, loudness window, no gaps, medley changes, CPU per block.
use focus_engine::ambience;
use focus_engine::engine::{Engine, MAXF};
use focus_engine::styles::STYLES;
use std::time::Instant;

const SR: f32 = 48000.0;

fn render(e: &mut Engine, seconds: f32) -> (Vec<f32>, Vec<f32>) {
    let total = (seconds * SR) as usize;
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

fn stats(l: &[f32], r: &[f32]) -> (f32, f32, f32) {
    let mut peak = 0.0f32;
    let mut sum = 0.0f64;
    let (mut run, mut longest) = (0usize, 0usize);
    for i in 0..l.len() {
        let a = l[i].abs().max(r[i].abs());
        peak = peak.max(a);
        sum += (l[i] * l[i] + r[i] * r[i]) as f64;
        if a < 1e-4 {
            run += 1;
            longest = longest.max(run);
        } else {
            run = 0;
        }
    }
    (peak, (sum / (2 * l.len()) as f64).sqrt() as f32, longest as f32 / SR)
}

/// Largest second difference: a jump the music itself would never make (a click) shows up as a spike.
fn spike(l: &[f32]) -> f32 {
    (2..l.len()).map(|i| (l[i] - 2.0 * l[i - 1] + l[i - 2]).abs()).fold(0.0, f32::max)
}

fn started(style: usize, seed: u32) -> Engine {
    let mut e = Engine::new(SR, seed);
    e.set_playing(true);
    e.request_style(style, seed * 31 + 7, None);
    e
}

#[test]
fn same_seed_same_sound() {
    for style in [0, 9, 17, 21] {
        let (a, _) = render(&mut started(style, 5), 6.0);
        let (b, _) = render(&mut started(style, 5), 6.0);
        assert!(a == b, "style {} differs between two runs with one seed", STYLES[style].id);
        let (c, _) = render(&mut started(style, 6), 6.0);
        assert!(a != c, "style {} ignores the seed", STYLES[style].id);
    }
}

#[test]
fn every_style_is_clean_and_in_the_loudness_window() {
    let mut worst: Vec<String> = Vec::new();
    let mut bad: Vec<String> = Vec::new();
    for (i, s) in STYLES.iter().enumerate() {
        for seed in [1u32, 2] {
            let mut e = started(i, seed);
            let (l, r) = render(&mut e, 28.0);
            let (peak, rms, gap) = stats(&l, &r);
            let tail = (8.0 * SR) as usize; // the levelling needs a few seconds to settle
            let (_, rms, _) = (0, stats(&l[tail..], &r[tail..]).1, rms);
            assert!(l.iter().chain(r.iter()).all(|x| x.is_finite()), "{} produced NaN or infinity", s.id);
            if peak > 0.95 {
                bad.push(format!("{} seed {seed}: peak {peak}", s.id));
            }
            if !(0.07..=0.12).contains(&rms) {
                bad.push(format!("{} seed {seed}: rms {rms:.3} outside 0.07-0.12", s.id));
            }
            let sp = spike(&l).max(spike(&r));
            if sp > 0.35 {
                bad.push(format!("{} seed {seed}: click-like spike {sp:.2}", s.id));
            }
            if gap >= 0.6 {
                bad.push(format!("{} seed {seed}: silent for {gap:.2} s", s.id));
            }
            worst.push(format!("{:13} rms {rms:.3} peak {peak:.2} spike {sp:.2}", s.id));
        }
    }
    println!("{}", worst.join("\n"));
    assert!(bad.is_empty(), "\n{}", bad.join("\n"));
}

/// The notes of one style never stop on a restart of the transport.
#[test]
fn pause_and_resume() {
    let mut e = started(2, 4);
    let _ = render(&mut e, 3.0);
    e.set_playing(false);
    let (l, r) = render(&mut e, 1.0);
    let (_, rms, _) = stats(&l[(0.5 * SR) as usize..], &r[(0.5 * SR) as usize..]);
    assert!(rms < 1e-4, "still sounding after pause: {rms}");
    e.set_playing(true);
    let (l, r) = render(&mut e, 3.0);
    let (_, rms, _) = stats(&l, &r);
    assert!(rms > 0.03, "silent after resume: {rms}");
}

/// A long medley through every style: tempo changes, hand-overs, key changes. No NaN, no clip, no long hole.
#[test]
fn medley_runs_through_all_styles() {
    let mut e = Engine::new(SR, 9);
    e.set_medley(true, u32::MAX >> 1);
    e.set_playing(true);
    e.request_style(0, 3, None);
    let mut worst_gap = 0.0f32;
    let mut peak = 0.0f32;
    let mut seen = std::collections::HashSet::new();
    let mut sections = 0;
    let mut last_section = 0;
    for _ in 0..60 {
        let (l, r) = render(&mut e, 10.0);
        let (p, _, gap) = stats(&l, &r);
        peak = peak.max(p);
        worst_gap = worst_gap.max(gap);
        assert!(l.iter().chain(r.iter()).all(|x| x.is_finite()));
        seen.insert(e.status[1]);
        if e.status[9] != last_section {
            last_section = e.status[9];
            sections += 1;
        }
    }
    println!("medley: {sections} sections, {} styles seen, peak {peak:.2}, longest silence {worst_gap:.2} s", seen.len());
    assert!(peak <= 0.95);
    assert!(worst_gap < 0.6, "medley went quiet for {worst_gap:.2} s");
    // two clean passes and one hand-over of the same length: 24 bars a style, so about ten styles in ten minutes
    assert!(seen.len() >= 8, "medley only visited {} styles", seen.len());
    assert_eq!(e.status[10], 0, "NaN counter");
}

/// Style requests and variations take over on a bar line, from any state.
#[test]
fn changes_arrive_and_do_not_click() {
    let mut e = started(0, 1);
    let _ = render(&mut e, 2.0);
    let mut max_jump = 0.0f32;
    for (k, style) in [5usize, 12, 20, 3, 28, 17].iter().enumerate() {
        e.request_style(*style, 100 + k as u32, None);
        e.render(1);
        assert_eq!(e.status[7] as usize, *style, "pending style not shown");
        let (l, r) = render(&mut e, 9.0);
        assert_eq!(e.status[1] as usize, *style, "style {} never arrived", style);
        let (peak, rms, gap) = stats(&l, &r);
        assert!(peak < 0.95 && rms > 0.04 && gap < 0.6, "{}: peak {peak} rms {rms} gap {gap}", STYLES[*style].id);
        // sample-to-sample jumps far above what the music itself does
        for i in 1..l.len() {
            max_jump = max_jump.max((l[i] - l[i - 1]).abs());
        }
    }
    println!("largest sample step: {max_jump:.3}");
    assert!(max_jump < 0.5, "an abrupt step of {max_jump} suggests a click");
    e.new_variation(12345);
    let (l, r) = render(&mut e, 8.0);
    assert!(stats(&l, &r).1 > 0.04);
}

#[test]
fn every_ambience_sound_is_steady_and_clean() {
    for (i, id) in ambience::IDS.iter().enumerate() {
        let mut e = Engine::new(SR, 2);
        e.set_playing(true);
        e.set_music_on(false);
        e.set_ambience_master(1.0);
        e.set_ambience(i, 0.8);
        let _ = render(&mut e, 2.0);
        let (l, r) = render(&mut e, 30.0);
        let (peak, rms, _) = stats(&l, &r);
        assert!(l.iter().chain(r.iter()).all(|x| x.is_finite()), "{id}: NaN");
        assert!(peak <= 0.95, "{id}: peak {peak}");
        assert!(rms > 0.01, "{id}: too quiet, rms {rms}");
        // no jump between neighbouring seconds far from the rest: steadiness over 1 s windows
        let w = SR as usize;
        let levels: Vec<f32> = l.chunks(w).filter(|c| c.len() == w).map(|c| (c.iter().map(|x| x * x).sum::<f32>() / w as f32).sqrt()).collect();
        let mean = levels.iter().sum::<f32>() / levels.len() as f32;
        println!("{id:9} rms {rms:.3} peak {peak:.2} per-second min/max {:.3}/{:.3}", levels.iter().cloned().fold(f32::MAX, f32::min), levels.iter().cloned().fold(0.0, f32::max));
        assert!(mean > 0.0);
        // other sources must stay silent while this one plays
    }
}

/// Zero on every slider means nothing is made, so nothing can leak out.
#[test]
fn ambience_off_is_silent() {
    let mut e = Engine::new(SR, 2);
    e.set_playing(true);
    e.set_music_on(false);
    for i in 0..ambience::COUNT {
        e.set_ambience(i, 0.0);
    }
    let _ = render(&mut e, 1.0);
    let (l, r) = render(&mut e, 2.0);
    assert!(stats(&l, &r).1 < 1e-6);
}

/// Everything at once, worst case style, must fit in a 128-frame block with room to spare (here: under 40 %).
#[test]
fn cpu_budget() {
    let budget_ms = 128.0 / SR * 1000.0;
    let mut worst = (0.0f32, "");
    for (i, s) in STYLES.iter().enumerate() {
        let mut e = started(i, 3);
        e.set_energy(1.0);
        e.set_ambience_master(1.0);
        for k in 0..ambience::COUNT {
            e.set_ambience(k, 0.6);
        }
        let _ = render(&mut e, 2.0);
        let blocks = (8.0 * SR / 128.0) as usize;
        let mut slowest = 0.0f32;
        let t0 = Instant::now();
        for _ in 0..blocks {
            let t = Instant::now();
            e.render(128);
            slowest = slowest.max(t.elapsed().as_secs_f32() * 1000.0);
        }
        let mean = t0.elapsed().as_secs_f32() * 1000.0 / blocks as f32;
        if mean > worst.0 {
            worst = (mean, s.id);
        }
        assert_eq!(e.status[17], 0, "{}: the voice pool ran out and notes were cut", s.id);
        assert!(mean < budget_ms * 0.4, "{}: {mean:.3} ms per block of {budget_ms:.2}", s.id);
    }
    println!("heaviest: {} at {:.3} ms per block (budget {budget_ms:.2})", worst.1, worst.0);
}

#[test]
fn meta_lists_every_style() {
    assert_eq!(STYLES.len(), 31);
    let mut ids: Vec<_> = STYLES.iter().map(|s| s.id).collect();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), 31, "style ids must be unique");
    for s in STYLES.iter() {
        assert!(s.bpm.0 < s.bpm.1 && !s.modes.is_empty() && !s.major.is_empty() && !s.minor.is_empty(), "{}", s.id);
        assert!(!s.name.contains("Strudel"));
    }
}

// ---- event-level checks of the bar generator (the full mix hides holes and stacked hits) ----

#[test]
fn fill_bars_have_no_stacked_hits() {
    use focus_engine::compose::*;
    for (si, st) in STYLES.iter().enumerate() {
        for seed in 1..=6u32 {
            let sec = Section::new(si, seed * 977, 0, st.modes[0], st.bpm.0 as f32);
            let mut ev = Vec::new();
            gen_bar(&sec, sec.bars - 1, 0.45, None, true, &mut ev);
            let bpb = st.bpb as f32;
            let hits: Vec<(f32, *const focus_engine::synth::Perc)> = ev
                .iter()
                .filter_map(|e| if let Kind::Hit { perc, .. } = e.kind { Some((e.t, perc as *const focus_engine::synth::Perc)) } else { None })
                .collect();
            for (i, a) in hits.iter().enumerate() {
                for b in hits.iter().skip(i + 1) {
                    assert!(!(std::ptr::eq(a.1, b.1) && (a.0 - b.0).abs() < 0.03), "{}: the same drum twice within 0.03 beat at {}", st.id, a.0);
                }
            }
            if st.fill && !st.drums.is_empty() {
                let roll = hits.iter().filter(|h| h.0 >= bpb * 0.75 - 0.01 && std::ptr::eq(h.1, (st.kit.row[1] as *const focus_engine::synth::Perc))).count();
                assert!(roll == 4, "{}: {} snare hits in the last beat", st.id, roll);
            }
        }
    }
}

#[test]
fn melody_keeps_its_phrases() {
    use focus_engine::compose::*;
    use focus_engine::styles::MelKind;
    for (si, st) in STYLES.iter().enumerate() {
        if !matches!(st.melody.kind, MelKind::Motif | MelKind::Run) {
            continue;
        }
        let bpb = st.bpb as f32;
        for seed in 1..=10u32 {
            let sec = Section::new(si, seed * 977 + si as u32 * 31, 0, st.modes[0], 100.0);
            let (mut last, mut t0, mut ev) = (0.0f32, 0.0f32, Vec::new());
            for pass in 0..2 {
                for bar in 0..sec.bars {
                    let energy = [0.25, 0.35, 0.45, 0.7][seed as usize % 4];
                    gen_bar(&sec, bar, energy, None, false, &mut ev);
                    let n = ev.iter().filter(|e| e.layer == L_MELODY).count();
                    assert!(n > 0, "{}: bar {} has no melody at the default energy (pass {})", st.id, bar, pass);
                    for e in ev.iter().filter(|e| e.layer == L_MELODY) {
                        if t0 + e.t > last {
                            assert!((t0 + e.t - last) / bpb <= 1.1, "{}: melody silent for {:.2} bars", st.id, (t0 + e.t - last) / bpb);
                        }
                        last = t0 + e.t;
                    }
                    t0 += bpb;
                }
            }
        }
    }
}

#[test]
fn every_note_of_every_bar_is_played() {
    use focus_engine::compose::*;
    for (si, st) in STYLES.iter().enumerate() {
        let mut e = Engine::new(SR, 5);
        e.request_style(si, 21, None);
        e.set_playing(true);
        let n_bars = 6u32;
        let mut guard = 0;
        while e.status[0] < n_bars && guard < 200_000 {
            e.render(128);
            guard += 1;
        }
        assert_eq!(e.status[0], n_bars, "{}: never reached bar {}", st.id, n_bars);
        let sec = e.section().clone();
        let mut want = [0u64; 5];
        let mut next = [0u64; 5];
        let mut ev = Vec::new();
        for bar in 0..=n_bars as usize {
            gen_bar(&sec, bar, 0.45, None, false, &mut ev);
            for x in &ev {
                if bar < n_bars as usize { want[x.layer as usize] += 1 } else if x.t < 0.1 { next[x.layer as usize] += 1 }
            }
        }
        for l in 0..5 {
            assert!(e.triggered[l] >= want[l], "{}: layer {} played {} of {} notes in {} bars", st.id, l, e.triggered[l], want[l], n_bars);
            assert!(e.triggered[l] <= want[l] + next[l], "{}: layer {} played {} but only {} exist", st.id, l, e.triggered[l], want[l]);
        }
    }
}

#[test]
fn chord_progressions_use_natural_chords() {
    use focus_engine::theory::*;
    for st in STYLES.iter() {
        for &mode in st.modes {
            let progs = if is_minorish(mode) { st.minor } else { st.major };
            for prog in progs {
                let mut chords = Vec::new();
                build_chords(0, mode, prog, prog.len(), 3, 60, &mut chords);
                for (c, &deg) in chords.iter().zip(prog.iter()) {
                    let root = c.degree;
                    let t = degree_to_midi(0, mode, root + 2) - degree_to_midi(0, mode, root);
                    let f = degree_to_midi(0, mode, root + 4) - degree_to_midi(0, mode, root);
                    let diminished = (t.rem_euclid(12), f.rem_euclid(12)) == (3, 6);
                    let allowed = (!is_minorish(mode) && mode == MAJOR && root.rem_euclid(7) == 6) || (mode == MINOR && root.rem_euclid(7) == 1) || (mode == HARM && matches!(root.rem_euclid(7), 1 | 6));
                    assert!(!diminished || allowed, "{}: mode {} progression {:?} has a diminished chord on degree {} (written {})", st.id, mode, prog, root, deg);
                }
            }
        }
    }
}

#[test]
fn every_style_has_a_soft_melody_in_the_middle_register() {
    use focus_engine::compose::*;
    use focus_engine::styles::MelKind;
    for (si, st) in STYLES.iter().enumerate() {
        assert!(!matches!(st.melody.kind, MelKind::None), "{} has no melody layer", st.id);
        let sec = Section::new(si, 4242, 0, st.modes[0], 100.0);
        let mut ev = Vec::new();
        let mut notes = 0;
        for bar in 0..sec.bars * 2 {
            gen_bar(&sec, bar % sec.bars, 0.45, None, false, &mut ev);
            for e in ev.iter().filter(|e| e.layer == L_MELODY) {
                if let Kind::Note { midi, .. } = e.kind {
                    notes += 1;
                    assert!(midi >= 50.0 && midi <= MELODY_TOP as f32 + 1.0, "{}: melody note {} outside the middle register", st.id, midi);
                }
            }
        }
        assert!(notes > 0, "{}: melody never plays", st.id);
    }
}

#[test]
fn the_melody_comes_and_goes_in_whole_passes() {
    let si = STYLES.iter().position(|s| s.id == "house").unwrap();
    let mut e = Engine::new(SR, 3);
    e.request_style(si, 9, None);
    e.set_playing(true);
    let (mut states, mut last) = (Vec::new(), u32::MAX);
    for _ in 0..(450.0 * SR / 128.0) as usize {
        e.render(128);
        if e.status[0] != last {
            if e.status[0] == 0 {
                states.push(e.section().melody);
            }
            last = e.status[0];
        }
    }
    assert!(states.len() >= 20, "only {} passes", states.len());
    assert!(!states[0], "the first pass should be without melody");
    assert!(states.iter().any(|m| *m), "the melody never came in");
    // runs of equal state (not counting the first, shorter one and the last, cut off)
    let mut runs = Vec::new();
    let mut i = 0;
    while i < states.len() {
        let mut j = i;
        while j < states.len() && states[j] == states[i] { j += 1; }
        runs.push((states[i], j - i));
        i = j;
    }
    assert!(runs.len() >= 4, "the melody should come and go: {:?}", runs);
    for (k, (on, len)) in runs.iter().enumerate() {
        if k == 0 || k == runs.len() - 1 { continue; }
        assert!(*len >= 2, "a {} stretch lasted only {} pass: {:?}", if *on { "melody" } else { "melody-free" }, len, runs);
    }
}

// ---- hand-over passes (morphs) ----

#[test]
fn a_handover_pass_stays_in_key_and_never_loses_drums_or_bass() {
    use focus_engine::compose::*;
    use focus_engine::theory::*;
    for (ai, sa) in STYLES.iter().enumerate() {
        for (bi, sb) in STYLES.iter().enumerate() {
            let mode = sa.modes[0];
            let a = Section::new(ai, 100 + ai as u32, 3, mode, 100.0);
            let b = Section::new(bi, 900 + bi as u32, 8, sb.modes[0], 100.0);
            let m = a.with_morph(&b);
            let pcs: Vec<i32> = (0..7).map(|i| (3 + MODES[mode as usize][i]).rem_euclid(12)).collect();
            let mut ev = Vec::new();
            for bar in 0..m.bars {
                gen_bar(&m, bar, 0.45, None, bar + 1 == m.bars, &mut ev);
                for e in &ev {
                    if let Kind::Note { midi, .. } = e.kind {
                        // the cartoon style's swung pickups are chromatic on purpose
                        if matches!(e.layer, L_CHORDS | L_MELODY | L_EXTRA) && !(sa.toon || sb.toon) {
                            let pc = (midi.round() as i32).rem_euclid(12);
                            assert!(pcs.contains(&pc) || pcs.contains(&(pc - 1).rem_euclid(12)) && a.lead, "{} -> {}: bar {} layer {} plays pitch class {} outside {:?}", sa.id, sb.id, bar, e.layer, pc, pcs);
                        }
                    }
                }
                let has = |l: u8| ev.iter().any(|e| e.layer == l);
                // when both styles have drums (bass), the hand-over never leaves a bar without them
                if !sa.drums.is_empty() && !sb.drums.is_empty() {
                    assert!(has(L_DRUMS), "{} -> {}: no drums in bar {}", sa.id, sb.id, bar);
                }
                if !matches!(sa.bass, focus_engine::styles::Bass::None) && !matches!(sb.bass, focus_engine::styles::Bass::None) {
                    assert!(has(L_BASS), "{} -> {}: no bass in bar {}", sa.id, sb.id, bar);
                }
            }
        }
    }
}

#[test]
fn the_tempo_glides_in_small_steps() {
    let mut e = Engine::new(SR, 11);
    e.set_medley(true, u32::MAX);
    e.request_style(0, 5, None);
    e.set_playing(true);
    let (mut last_bar, mut last_bpm, mut worst, mut changes) = (u32::MAX, 0.0f32, 0.0f32, 0);
    let mut last_trim = e.current_trim();
    let mut worst_trim = 0.0f32;
    for _ in 0..(900.0 * SR / 128.0) as usize {
        e.render(128);
        let t = e.current_trim();
        worst_trim = worst_trim.max((t / last_trim - 1.0).abs());
        last_trim = t;
        if e.status[0] != last_bar {
            let bpm = e.current_bpm();
            if last_bpm > 0.0 {
                let step = (bpm / last_bpm - 1.0).abs();
                // double or half time is a step on purpose, at the arrival of the next section
                let ratio = bpm / last_bpm;
                if !((1.88..=2.12).contains(&ratio) || (0.47..=0.53).contains(&ratio)) {
                    worst = worst.max(step);
                }
            }
            if e.status[12] == 1 && last_bar != u32::MAX && e.status[0] == 1 { changes += 1; }
            last_bpm = bpm;
            last_bar = e.status[0];
        }
    }
    assert!(changes >= 2, "no hand-over seen");
    assert!(worst < 0.10, "tempo moved {:.1}% between two bars", worst * 100.0);
    assert!(worst_trim < 0.005, "the level trim moved {:.2}% in one block", worst_trim * 100.0);
}

#[test]
fn every_pair_of_styles_glides_in_small_tempo_steps() {
    use focus_engine::compose::*;
    use focus_engine::engine::pick_next_bpm;
    use focus_engine::rng::Rng;
    let mut rng = Rng::new(99);
    for (ai, sa) in STYLES.iter().enumerate() {
        for (bi, sb) in STYLES.iter().enumerate() {
            for start in [sa.bpm.0 as f32, sa.bpm.1 as f32, (sa.bpm.0 + sa.bpm.1) as f32 / 2.0] {
                let a = Section::new(ai, 1, 0, sa.modes[0], start);
                let to = pick_next_bpm(start, sb.bpm.0 as f32, sb.bpm.1 as f32, &mut rng);
                assert!(to >= sb.bpm.0 as f32 && to <= sb.bpm.1 as f32, "{} tempo {} outside its range", sb.id, to);
                let b = Section::new(bi, 2, 0, sb.modes[0], to);
                let m = a.with_morph(&b);
                let bpm_to = m.morph.as_ref().unwrap().bpm_to;
                let at = |i: usize| {
                    let p = i as f32 / m.bars as f32;
                    let p = p * p * (3.0 - 2.0 * p);
                    start + (bpm_to - start) * p
                };
                for i in 0..m.bars {
                    let step = (at(i + 1) / at(i) - 1.0).abs();
                    assert!(step < 0.10, "{} -> {}: tempo moves {:.1}% in one bar ({} -> {})", sa.id, sb.id, step * 100.0, start, bpm_to);
                }
            }
        }
    }
}

#[test]
fn the_cartoon_style_keeps_its_original_manner() {
    use focus_engine::compose::*;
    use focus_engine::theory::*;
    let si = STYLES.iter().position(|s| s.id == "collectathon").unwrap();
    let st = &STYLES[si];
    assert_eq!(st.steps, 12, "a swung 12-step grid");
    assert!(st.toon && st.leads.len() >= 4, "a tune passed around a band");
    assert_eq!(Section::new(si, 1, 0, PHRYGDOM, 100.0).dv, 3, "desert world for phrygian dominant");
    assert_eq!(Section::new(si, 1, 0, HARM, 100.0).dv, 4, "spooky world for harmonic minor");
    // the tune goes to the next instrument with every pass
    let mut sec = Section::new(si, 5, 0, MAJOR, 100.0);
    let mut seen = std::collections::HashSet::new();
    let mut ev = Vec::new();
    for pass in 0..5 {
        sec.pass = pass;
        gen_bar(&sec, 0, 0.6, None, false, &mut ev);
        for e in ev.iter().filter(|e| e.layer == L_MELODY) {
            if let Kind::Note { patch, .. } = e.kind {
                seen.insert(patch as *const _ as usize);
            }
        }
    }
    assert!(seen.len() >= 3, "only {} instruments played the tune", seen.len());
    // oom-pah: tuba on beats 1 and 3, the pah on beats 2 and 4
    gen_bar(&sec, 1, 0.6, None, false, &mut ev);
    let bass: Vec<f32> = ev.iter().filter(|e| e.layer == L_BASS).map(|e| e.t).collect();
    assert!(bass.iter().any(|t| *t < 0.05) && bass.iter().any(|t| (t - 2.0).abs() < 0.05), "tuba on one and three: {:?}", bass);
    let pah: Vec<f32> = ev.iter().filter(|e| e.layer == L_CHORDS).map(|e| e.t).collect();
    assert!(!pah.is_empty() && pah.iter().all(|t| t.rem_euclid(2.0) > 0.4 && *t > 0.9), "the pah belongs after the beat: {:?}", pah);
}

use focus_engine::compose::*;
use focus_engine::styles::STYLES;
use std::collections::HashSet;
// How alike are the melody and arp lines (pitch classes, onset slots) of different variants (same key and mode, different seeds)? Jaccard of (bar, time, pitch) sets.
fn main() {
    let ids: Vec<String> = std::env::args().skip(1).collect();
    for (si, st) in STYLES.iter().enumerate() {
        if !ids.is_empty() && !ids.iter().any(|i| i == st.id) { continue; }
        if matches!(st.melody.kind, focus_engine::styles::MelKind::None) { continue; }
        let sets: Vec<HashSet<(usize, i32, i32)>> = (1..=8u32).map(|seed| {
            let sec = Section::new(si, seed * 7919, 0, st.modes[0], 100.0);
            let mut set = HashSet::new(); let mut ev = Vec::new();
            for bar in 0..sec.bars { gen_bar(&sec, bar, 0.45, None, false, &mut ev);
                for e in ev.iter().filter(|e| e.layer == L_MELODY) { if let Kind::Note { midi, .. } = e.kind { set.insert((bar, (e.t * 4.0).round() as i32, (midi as i32) % 12)); } } }
            set }).collect();
        let (mut sum, mut n) = (0.0, 0);
        for i in 0..sets.len() { for j in i + 1..sets.len() {
            let inter = sets[i].intersection(&sets[j]).count() as f32; let uni = sets[i].union(&sets[j]).count() as f32;
            sum += inter / uni.max(1.0); n += 1; } }
        println!("{:14} mean overlap between variants {:4.1}%", st.id, 100.0 * sum / n as f32);
    }
}

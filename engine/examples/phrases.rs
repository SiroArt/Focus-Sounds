use focus_engine::compose::*;
use focus_engine::styles::STYLES;
// combined gap over all pitched layers (bass, chords, melody, extra): longest stretch with no pitched note starting or sounding
fn main() {
    let energy: f32 = std::env::args().nth(1).map(|s| s.parse().unwrap()).unwrap_or(0.45);
    let (mut tot_long, mut tot) = (0, 0);
    for (si, st) in STYLES.iter().enumerate() {
        if matches!(st.melody.kind, focus_engine::styles::MelKind::None) { continue; }
        let bpb = st.bpb as f32;
        let (mut mel_silent, mut bars, mut mx, mut long) = (0, 0, 0.0f32, 0);
        let mut mel_gap_mx = 0.0f32;
        for seed in 1..=10u32 {
            let sec = Section::new(si, seed * 977 + si as u32 * 31, 0, st.modes[0], 100.0);
            let mut last_end = 0.0f32; let mut last_m = 0.0f32; let mut t0 = 0.0f32; let mut ev = Vec::new();
            for bar in 0..sec.bars * 2 {
                gen_bar(&sec, bar % sec.bars, energy, None, false, &mut ev);
                if !ev.iter().any(|e| e.layer == L_MELODY) { mel_silent += 1; }
                bars += 1;
                for e in ev.iter().filter(|e| e.layer != L_DRUMS) {
                    if let Kind::Note { dur, .. } = e.kind {
                        let on = t0 + e.t;
                        if on > last_end { let g = (on - last_end) / bpb; mx = mx.max(g); if g >= 0.5 { long += 1; } }
                        last_end = last_end.max(on + dur);
                        if e.layer == L_MELODY { if on > last_m { mel_gap_mx = mel_gap_mx.max((on - last_m) / bpb); } last_m = on; }
                    }
                }
                t0 += bpb;
            }
        }
        tot_long += long; tot += bars;
        println!("{:14} silent-mel-bars {:3}/{:3} ({:2.0}%)  all-layer gaps>=0.5bar {:3}  max all-gap {:.2}  max melody onset gap {:.2}", st.id, mel_silent, bars, 100.0*mel_silent as f32/bars as f32, long, mx, mel_gap_mx);
    }
    println!("TOTAL bars {tot} allgaps>=0.5 {tot_long}");
}

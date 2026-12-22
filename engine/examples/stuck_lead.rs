// Probe: play one style for a long time, log the melody of every bar, flag identical melody across sections
use focus_engine::compose::{gen_bar, Kind, L_EXTRA, L_MELODY};
use focus_engine::engine::Engine;
use focus_engine::styles::STYLES;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let id = a.get(1).map(|s| s.as_str()).unwrap_or("neon-grid");
    let seed: u32 = a.get(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let mins: f32 = a.get(3).and_then(|s| s.parse().ok()).unwrap_or(40.0);
    let energy: f32 = a.get(4).and_then(|s| s.parse().ok()).unwrap_or(0.6);
    let style = STYLES.iter().position(|s| s.id == id).unwrap();
    let mut e = Engine::new(48000.0, seed);
    e.set_playing(true);
    e.set_energy(energy);
    e.request_style(style, seed, None);
    let blocks = (mins * 60.0 * 48000.0 / 128.0) as usize;
    let mut last = (u32::MAX, u32::MAX);
    let mut maxmel = 0;
    let mut t = 0.0f32;
    for _ in 0..blocks {
        e.render(128);
        t += 128.0 / 48000.0;
        maxmel = maxmel.max(e.status[21]);
        let key = (e.status[9], e.status[0]);
        if key != last {
            last = key;
            let sec = e.section().clone();
            let mut evs = Vec::new();
            gen_bar(&sec, e.status[0] as usize, energy, None, false, &mut evs);
            let mel: Vec<String> = evs.iter().filter(|ev| ev.layer == L_MELODY).map(|ev| match ev.kind { Kind::Note { midi, .. } => format!("{}", midi as i32), _ => String::new() }).collect();
            let ext: Vec<String> = evs.iter().filter(|ev| ev.layer == L_EXTRA).map(|ev| match ev.kind { Kind::Note { midi, .. } => format!("{}", midi as i32), _ => String::new() }).collect();
            let degs: Vec<i32> = sec.chords.iter().map(|c| c.degree).collect();
            println!("{:7.1}s key{:2} bpm{:4} dv{} bv{} cv{} xv{} prog{:?} | X {} ", t, sec.key, sec.bpm, sec.dv, sec.bv, sec.cv, sec.xv, degs, ext.join(" "));
            println!("{:7.1}s sec{:3} bar{:2} pass{:3} morph{} mel_on{} melvoices{} seed{:8} | {}", t, e.status[9], e.status[0], sec.pass, e.status[12], sec.melody as u8, e.status[21], sec.seed, mel.join(" "));
        }
    }
    eprintln!("max active melody voices {maxmel}");
}

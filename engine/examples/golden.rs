//! Bit-exact guard for refactors: renders fixed scenarios and prints one hash per case.
//! `cargo run --release --example golden > file`, then diff against the saved file after a change.
use focus_engine::engine::{Engine, MAXF};
use focus_engine::styles::STYLES;

fn hash(e: &mut Engine, secs: f32) -> u64 {
    let mut h = 0xcbf29ce484222325u64;
    for _ in 0..(secs * 48000.0 / 128.0) as usize {
        e.render(128);
        for i in 0..128 {
            for v in [e.out[i], e.out[MAXF + i]] {
                h = (h ^ v.to_bits() as u64).wrapping_mul(0x100000001b3);
            }
        }
    }
    h
}
fn playing(style: usize, seed: u32) -> Engine {
    let mut e = Engine::new(48000.0, seed);
    e.request_style(style, seed * 31 + 7, None);
    e.set_playing(true);
    e
}
fn main() {
    for (i, s) in STYLES.iter().enumerate() {
        println!("style {:14} {:016x}", s.id, hash(&mut playing(i, 3), 20.0));
    }
    for seed in [1u32, 2] {
        for i in [0usize, 9, 17, 21] {
            println!("seed{seed} {:14} {:016x}", STYLES[i].id, hash(&mut playing(i, seed), 30.0));
        }
    }
    for i in 0..12 {
        let mut e = Engine::new(48000.0, 1);
        e.set_playing(true);
        e.set_music_on(false);
        e.set_ambience_master(1.0);
        e.set_ambience(i, 1.0);
        println!("ambience {i:2} {:016x}", hash(&mut e, 8.0));
    }
    let mut e = playing(0, 4);
    e.set_medley(true, (u32::MAX >> 1) as u64); // the 31 styles that existed when the golden file was made
    println!("medley {:016x}", hash(&mut e, 200.0));
    let mut e = playing(5, 4);
    e.set_energy(0.9); e.set_tempo(1.1); e.set_softness(0.6); e.set_muted(0b00100);
    for st in 0..16 { e.set_pad(0, st, if st % 4 == 0 { 2 } else { 0 }); e.set_pad(1, st, (st % 8 == 4) as u8); }
    e.set_pad_on(true);
    println!("pad+sliders {:016x}", hash(&mut e, 20.0));
}

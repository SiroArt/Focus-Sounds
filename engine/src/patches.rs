//! The instrument library: every sound is a few numbers.
use crate::synth::Osc::*;
use crate::synth::*;

macro_rules! patch { ($n:ident { $($f:ident : $v:expr),* $(,)? }) => { pub const $n: Patch = Patch { $($f: $v,)* ..P }; } }
macro_rules! perc { ($n:ident { $($f:ident : $v:expr),* $(,)? }) => { pub const $n: Perc = Perc { $($f: $v,)* ..D }; } }

// ---- pads and sustained
patch!(PAD_SOFT { osc: Super, a: 0.7, d: 1.0, s: 0.85, r: 1.4, lpf: 1300.0, q: 0.6, gain: 0.15, rev: 0.55, det: 9.0 });
patch!(PAD_WARM { osc: Saw, a: 0.9, d: 1.0, s: 0.9, r: 1.6, lpf: 850.0, q: 0.6, gain: 0.16, rev: 0.5, vib: 0.002 });
patch!(PAD_STRINGS { osc: Super, a: 0.35, d: 1.0, s: 0.9, r: 0.9, lpf: 2300.0, q: 0.6, gain: 0.13, rev: 0.45, det: 13.0, vib: 0.002 });
patch!(PAD_AIR { osc: Tri, a: 1.4, d: 1.0, s: 0.9, r: 2.2, lpf: 1800.0, gain: 0.2, rev: 0.7, vib: 0.002 });
patch!(PAD_NEON { osc: Super, a: 0.25, d: 1.0, s: 0.9, r: 0.8, lpf: 1900.0, q: 0.8, gain: 0.12, rev: 0.4, det: 11.0, dly: 0.12 });
patch!(PAD_CHOIR { osc: Super, a: 0.55, d: 1.0, s: 0.9, r: 1.0, lpf: 1500.0, q: 0.9, gain: 0.12, rev: 0.6, det: 7.0, vib: 0.003 });
patch!(DRONE { osc: Saw, a: 1.2, d: 1.0, s: 1.0, r: 1.5, lpf: 420.0, gain: 0.15, rev: 0.3 });
// ---- keys
patch!(EP { osc: Fm, a: 0.004, d: 1.4, s: 0.1, r: 0.5, fm: 2.0, fmr: 1.0, fmdec: 0.28, gain: 0.32, rev: 0.22, lpf: 4200.0 });
patch!(EP_BRIGHT { osc: Fm, a: 0.003, d: 1.1, s: 0.08, r: 0.4, fm: 2.6, fmr: 3.0, fmdec: 0.22, gain: 0.26, rev: 0.2, lpf: 6500.0 });
patch!(PIANO { osc: Fm, a: 0.003, d: 1.8, s: 0.04, r: 0.35, fm: 1.7, fmr: 2.0, fmdec: 0.22, gain: 0.3, rev: 0.22, lpf: 4500.0 });
patch!(PIANO_SOFT { osc: Fm, a: 0.005, d: 2.2, s: 0.06, r: 0.5, fm: 1.1, fmr: 1.0, fmdec: 0.3, gain: 0.3, rev: 0.4, lpf: 3200.0 });
patch!(HARPSI { osc: Pulse, pw: 0.3, a: 0.002, d: 0.5, s: 0.0, r: 0.1, lpf: 3600.0, lpenv: 1.2, lpdec: 0.1, gain: 0.2, rev: 0.25 });
patch!(ORGAN { osc: Organ, a: 0.01, d: 0.2, s: 0.9, r: 0.08, gain: 0.2, rev: 0.25, lpf: 3500.0 });
patch!(CLAV { osc: Pulse, pw: 0.2, a: 0.002, d: 0.14, s: 0.0, r: 0.05, lpf: 3200.0, lpenv: 1.8, lpdec: 0.07, gain: 0.26, rev: 0.1 });
// ---- plucks and mallets
patch!(PLUCK { osc: Saw, a: 0.003, d: 0.45, s: 0.0, r: 0.15, lpf: 2300.0, q: 0.8, lpenv: 2.0, lpdec: 0.13, gain: 0.26, rev: 0.25, dly: 0.12 });
patch!(PLUCK_SOFT { osc: Tri, a: 0.004, d: 0.6, s: 0.0, r: 0.2, lpf: 2800.0, lpenv: 1.0, lpdec: 0.15, gain: 0.34, rev: 0.3 });
patch!(LOFI_PLUCK { osc: Fm, a: 0.104, d: 1.38, s: 0.0, r: 0.3, fm: 0.39, fmr: 1.98, fmdec: 0.12, gain: 0.34, rev: 0.56, lpf: 2600.0, dly: 0.28, hpf: 5.0, det: 13.9 });
patch!(BELL { osc: Fm, a: 0.002, d: 1.9, s: 0.0, r: 0.6, fm: 2.4, fmr: 3.5, fmdec: 0.5, gain: 0.2, rev: 0.5, dly: 0.2 });
patch!(GLASS { osc: Fm, a: 0.002, d: 0.9, s: 0.0, r: 0.4, fm: 1.4, fmr: 2.0, fmdec: 0.3, gain: 0.2, rev: 0.4, dly: 0.2 });
patch!(HARP { osc: Fm, a: 0.002, d: 1.3, s: 0.0, r: 0.4, fm: 0.9, fmr: 1.0, fmdec: 0.14, gain: 0.3, rev: 0.4 });
patch!(MARIMBA { osc: Fm, a: 0.002, d: 0.5, s: 0.0, r: 0.15, fm: 1.1, fmr: 4.0, fmdec: 0.05, gain: 0.34, rev: 0.25, lpf: 5000.0 });
patch!(GUITAR { osc: Saw, a: 0.003, d: 0.9, s: 0.0, r: 0.2, lpf: 2600.0, q: 0.7, lpenv: 1.6, lpdec: 0.22, gain: 0.26, rev: 0.28, dly: 0.2 });
patch!(GUITAR_SHIMMER { osc: Saw, a: 0.004, d: 1.3, s: 0.0, r: 0.4, lpf: 3000.0, lpenv: 1.0, lpdec: 0.3, gain: 0.2, rev: 0.55, dly: 0.45 });
patch!(GUITAR_DRIVE { osc: Super, det: 5.0, a: 0.004, d: 0.4, s: 0.2, r: 0.1, lpf: 2000.0, q: 0.8, lpenv: 0.8, lpdec: 0.15, gain: 0.15, rev: 0.15 });
patch!(BANJO { osc: Saw, a: 0.002, d: 0.3, s: 0.0, r: 0.08, lpf: 3800.0, q: 1.0, lpenv: 1.4, lpdec: 0.08, gain: 0.24, rev: 0.15 });
patch!(STAB { osc: Super, a: 0.005, d: 0.3, s: 0.2, r: 0.15, lpf: 2200.0, q: 0.8, lpenv: 1.4, lpdec: 0.15, gain: 0.14, rev: 0.25, dly: 0.1 });
patch!(ARP_SYNTH { osc: Saw, a: 0.003, d: 0.22, s: 0.0, r: 0.1, lpf: 2800.0, q: 0.9, lpenv: 1.2, lpdec: 0.1, gain: 0.22, rev: 0.3, dly: 0.22 });
// ---- leads
patch!(FLUTE { osc: Tri, a: 0.07, d: 0.3, s: 0.8, r: 0.18, lpf: 2600.0, vib: 0.005, gain: 0.34, rev: 0.4 });
patch!(WHISTLE { osc: Sine, a: 0.05, d: 0.3, s: 0.85, r: 0.2, vib: 0.007, gain: 0.3, rev: 0.4 });
patch!(SAW_LEAD { osc: Saw, a: 0.015, d: 0.3, s: 0.7, r: 0.2, lpf: 2600.0, q: 0.9, lpenv: 0.6, lpdec: 0.3, vib: 0.004, gain: 0.2, rev: 0.35, dly: 0.2 });
patch!(SOFT_LEAD { osc: Tri, a: 0.02, d: 0.3, s: 0.7, r: 0.2, lpf: 3200.0, vib: 0.004, gain: 0.32, rev: 0.4, dly: 0.15 });
patch!(SQ_LEAD { osc: Pulse, pw: 0.25, a: 0.004, d: 0.2, s: 0.55, r: 0.06, lpf: 4800.0, gain: 0.16, rev: 0.08 });
patch!(PULSE_LEAD { osc: Pulse, pw: 0.125, a: 0.004, d: 0.2, s: 0.5, r: 0.06, lpf: 4800.0, gain: 0.15, rev: 0.08 });
patch!(SQ_ARP { osc: Pulse, pw: 0.5, a: 0.002, d: 0.12, s: 0.35, r: 0.04, lpf: 4200.0, gain: 0.13, rev: 0.05 });
patch!(REED { osc: Pulse, pw: 0.35, a: 0.03, d: 0.3, s: 0.8, r: 0.12, lpf: 2400.0, vib: 0.005, gain: 0.2, rev: 0.3 });
patch!(BRASS { osc: Saw, a: 0.05, d: 0.3, s: 0.8, r: 0.15, lpf: 1300.0, lpenv: 1.8, lpdec: 0.18, gain: 0.2, rev: 0.3 });
patch!(FM_LEAD { osc: Fm, a: 0.01, d: 0.4, s: 0.6, r: 0.2, fm: 1.2, fmr: 2.0, fmdec: 0.5, vib: 0.004, gain: 0.26, rev: 0.4, dly: 0.2, lpf: 5000.0 });
patch!(VOICE_OOH { osc: Super, det: 6.0, a: 0.12, d: 0.4, s: 0.8, r: 0.3, lpf: 1400.0, q: 1.2, vib: 0.005, gain: 0.16, rev: 0.5 });
// ---- basses
// ---- tuned in the Focus Sounds Lab (Lo-Fi and 8-Bit only; the shared patches above stay as they were)
patch!(LOFI_SUB { osc: Sine, a: 0.01, d: 1.56, s: 0.95, r: 0.45, gain: 0.8, rev: 0.0, pw: 0.48, vib: 0.01, dly: 0.14, fm: 2.3 });
patch!(LOFI_EP { osc: Fm, a: 0.038, d: 0.55, s: 0.06, r: 0.82, fm: 2.0, fmr: 1.0, fmdec: 0.31, gain: 0.045, rev: 0.92, lpf: 6090.0, lpenv: 0.92, lpdec: 0.2, hpf: 915.0, vib: 0.0155, q: 2.42 });
patch!(CHIP_ARP { osc: Pulse, pw: 0.5, a: 0.002, d: 0.12, s: 0.37, r: 0.04, lpf: 5130.0, gain: 0.13, rev: 0.05 });
patch!(CHIP_LEAD { osc: Pulse, pw: 0.25, a: 0.004, d: 0.2, s: 0.55, r: 0.06, lpf: 4800.0, gain: 0.16, rev: 0.52 });
patch!(BIT16_BASS { osc: Saw, a: 0.003, d: 0.25, s: 0.2, r: 0.06, lpf: 360.0, q: 1.58, lpenv: 2.82, lpdec: 0.09, gain: 0.34, rev: 0.02, fm: 0.11, hpf: 55.0 });
patch!(BIT16_KEYS { osc: Fm, a: 0.02, d: 1.1, s: 0.15, r: 0.7, fm: 0.8, fmr: 3.0, fmdec: 0.22, gain: 0.15, rev: 0.3, lpf: 3800.0, det: 12.0 });
patch!(KART_BASS { osc: Saw, a: 0.003, d: 0.25, s: 0.2, r: 0.06, lpf: 800.0, q: 1.12, lpenv: 0.45, lpdec: 0.08, gain: 0.5, rev: 0.11, dly: 0.1 });
patch!(KART_CLAV { osc: Pulse, pw: 0.2, a: 0.026, d: 0.14, s: 0.0, r: 0.29, lpf: 2120.0, lpenv: 1.8, lpdec: 0.11, gain: 0.16, rev: 0.1, q: 0.54, hpf: 540.0 });
patch!(KART_BRASS { osc: Saw, a: 0.05, d: 0.3, s: 0.88, r: 0.15, lpf: 1300.0, lpenv: 1.8, lpdec: 0.18, gain: 0.15, rev: 0.3, vib: 0.005 });
// Neon Grid: the Lo-Fi sub's warmth (a touch of FM, long ring, slow release), kept darker and drier for the night drive
// Neon Grid's arp: held, soft-edged notes instead of clipped eighths (the owner hated the staccato 1/8 figure)
// Neon Grid's tune: soft, a slow breath in and a little more vibrato, so the line can sing
patch!(NEON_LEAD { osc: Tri, a: 0.045, d: 0.5, s: 0.75, r: 0.35, lpf: 2600.0, vib: 0.006, gain: 0.32, rev: 0.45, dly: 0.18 });
patch!(NEON_ARP { osc: Tri, a: 0.04, d: 0.8, s: 0.45, r: 0.45, lpf: 1700.0, q: 0.7, lpenv: 0.4, lpdec: 0.3, gain: 0.2, rev: 0.45, dly: 0.14 });
patch!(NEON_SUB { osc: Sine, a: 0.01, d: 1.2, s: 0.9, r: 0.35, gain: 0.55, rev: 0.0, vib: 0.005, dly: 0.08, fm: 1.4 });
patch!(SUB { osc: Sine, a: 0.01, d: 0.3, s: 0.95, r: 0.12, gain: 0.5, rev: 0.0 });
patch!(SUB_PLUCK { osc: Sine, a: 0.006, d: 0.5, s: 0.5, r: 0.12, gain: 0.4, pen: 5.0, pdec: 0.02 });
patch!(TRI_BASS { osc: Tri, a: 0.004, d: 0.2, s: 0.95, r: 0.04, gain: 0.5, rev: 0.0 });
patch!(BASS_SAW { osc: Saw, a: 0.005, d: 0.3, s: 0.6, r: 0.1, lpf: 420.0, q: 1.2, lpenv: 1.6, lpdec: 0.18, gain: 0.34, rev: 0.02 });
patch!(BASS_ACID { osc: Saw, a: 0.004, d: 0.25, s: 0.4, r: 0.08, lpf: 330.0, q: 3.0, lpenv: 2.4, lpdec: 0.14, gain: 0.28, rev: 0.03 });
patch!(BASS_FM { osc: Fm, a: 0.005, d: 0.5, s: 0.5, r: 0.1, fm: 1.1, fmr: 1.0, fmdec: 0.2, gain: 0.46, rev: 0.02, lpf: 1400.0 });
patch!(BASS_SLAP { osc: Saw, a: 0.003, d: 0.25, s: 0.2, r: 0.06, lpf: 700.0, q: 1.1, lpenv: 2.4, lpdec: 0.08, gain: 0.34, rev: 0.02 });
patch!(BASS_UPRIGHT { osc: Tri, a: 0.01, d: 0.6, s: 0.3, r: 0.14, lpf: 800.0, lpenv: 0.8, lpdec: 0.12, gain: 0.55, rev: 0.08 });
patch!(BASS_DUB { osc: Sine, a: 0.01, d: 0.6, s: 0.8, r: 0.2, gain: 0.55, rev: 0.05, pen: 3.0, pdec: 0.03 });
patch!(BASS_PICK { osc: Saw, a: 0.003, d: 0.3, s: 0.3, r: 0.08, lpf: 600.0, lpenv: 1.4, lpdec: 0.12, gain: 0.34, rev: 0.03 });
patch!(BASS_SYNTH { osc: Super, det: 6.0, a: 0.005, d: 0.3, s: 0.6, r: 0.1, lpf: 380.0, q: 1.0, lpenv: 1.8, lpdec: 0.2, gain: 0.26, rev: 0.02 });
patch!(TUBA { osc: Tri, a: 0.03, d: 0.3, s: 0.6, r: 0.08, lpf: 650.0, lpenv: 0.6, lpdec: 0.1, gain: 0.5, rev: 0.12 });
// the cartoon band
patch!(MUSIC_BOX { osc: Fm, a: 0.003, d: 1.6, s: 0.0, r: 0.6, fm: 0.35, fmr: 5.0, fmdec: 0.05, gain: 0.3, rev: 0.45, lpf: 2600.0, dly: 0.12 });
patch!(JINGLE { osc: Fm, a: 0.002, d: 0.7, s: 0.0, r: 0.3, fm: 1.3, fmr: 7.1, fmdec: 0.06, gain: 0.26, rev: 0.55, lpf: 3800.0, dly: 0.2 });
patch!(KAZOO { osc: Saw, a: 0.025, d: 0.2, s: 0.8, r: 0.07, lpf: 2200.0, vib: 0.005, gain: 0.22, rev: 0.2 });
patch!(CLARINET { osc: Square, a: 0.035, d: 0.2, s: 0.75, r: 0.08, lpf: 1300.0, hpf: 150.0, vib: 0.004, gain: 0.17, rev: 0.25 });
patch!(BANJO_ROLL { osc: Pulse, pw: 0.18, a: 0.002, d: 0.11, s: 0.0, r: 0.04, lpf: 2100.0, hpf: 250.0, gain: 0.16, rev: 0.12, pan: 0.45 });
patch!(PAH { osc: Square, a: 0.02, d: 0.14, s: 0.35, r: 0.07, lpf: 1000.0, gain: 0.12, rev: 0.2, pan: -0.3 });
// storybook island, christmas and the platformer's brass
patch!(OCARINA { osc: Sine, a: 0.04, d: 0.25, s: 0.85, r: 0.15, vib: 0.006, gain: 0.16, rev: 0.35, lpf: 2400.0 });
patch!(UKE { osc: Tri, a: 0.002, d: 0.32, s: 0.0, r: 0.1, lpf: 3000.0, lpenv: 1.2, lpdec: 0.09, gain: 0.36, rev: 0.2 });
patch!(PIZZ { osc: Tri, a: 0.003, d: 0.2, s: 0.0, r: 0.06, lpf: 900.0, lpenv: 1.0, lpdec: 0.07, gain: 0.55, rev: 0.1 });
patch!(CHIMES { osc: Fm, a: 0.002, d: 1.6, s: 0.0, r: 0.5, fm: 0.7, fmr: 2.0, fmdec: 0.12, gain: 0.26, rev: 0.55, dly: 0.3, lpf: 3600.0 });
patch!(HORN { osc: Saw, a: 0.09, d: 0.4, s: 0.8, r: 0.25, lpf: 900.0, lpenv: 0.8, lpdec: 0.3, vib: 0.003, gain: 0.2, rev: 0.4 });
patch!(SQ_BRASS { osc: Pulse, pw: 0.4, a: 0.02, d: 0.18, s: 0.5, r: 0.06, lpf: 1900.0, lpenv: 1.2, lpdec: 0.1, gain: 0.15, rev: 0.06 });
patch!(SQ_STAB { osc: Pulse, pw: 0.5, a: 0.004, d: 0.1, s: 0.0, r: 0.04, lpf: 2000.0, gain: 0.13, rev: 0.05, pan: -0.25 });

// ---- percussion
perc!(KICK_SOFT { f0: 46.0, drop: 2.4, pdec: 0.03, tdec: 0.3, tone: 1.0, noise: 0.1, ndec: 0.01, lp: 2500.0, gain: 0.54 });
perc!(KICK_LOFI { f0: 50.0, drop: 1.6, pdec: 0.035, tdec: 0.24, tone: 1.0, noise: 0.08, ndec: 0.012, lp: 1800.0, gain: 0.51 });
perc!(KICK_808 { f0: 44.0, drop: 2.6, pdec: 0.04, tdec: 0.6, tone: 1.0, gain: 0.54 });
perc!(KICK_HARD { f0: 52.0, drop: 3.6, pdec: 0.022, tdec: 0.28, tone: 1.0, noise: 0.14, ndec: 0.012, lp: 4000.0, gain: 0.51 });
perc!(KICK_DEEP { f0: 41.0, drop: 2.8, pdec: 0.03, tdec: 0.4, tone: 1.0, noise: 0.06, ndec: 0.01, lp: 1500.0, gain: 0.54 });
perc!(KICK_CHIP { f0: 62.0, drop: 3.0, pdec: 0.03, tdec: 0.1, tone: 1.0, sq: true, gain: 0.5 });
perc!(KICK_ACOUSTIC { f0: 64.0, drop: 1.6, pdec: 0.03, tdec: 0.22, tone: 0.9, noise: 0.18, ndec: 0.02, lp: 2200.0, gain: 0.48 });
perc!(SNARE { f0: 190.0, drop: 0.4, pdec: 0.02, tdec: 0.09, tone: 0.35, noise: 0.6, ndec: 0.17, hp: 1200.0, lp: 9000.0, gain: 0.55, rev: 0.12 });
perc!(SNARE_LOFI { f0: 175.0, drop: 0.3, pdec: 0.02, tdec: 0.1, tone: 0.4, noise: 0.5, ndec: 0.2, hp: 900.0, lp: 5500.0, gain: 0.5, rev: 0.1 });
perc!(SNARE_GATED { f0: 200.0, drop: 0.3, pdec: 0.02, tdec: 0.12, tone: 0.4, noise: 0.8, ndec: 0.3, hp: 800.0, lp: 8000.0, gain: 0.5, rev: 0.4 });
perc!(SNARE_SOFT { f0: 180.0, drop: 0.3, pdec: 0.02, tdec: 0.08, tone: 0.25, noise: 0.35, ndec: 0.13, hp: 1800.0, lp: 7000.0, gain: 0.45, rev: 0.12 });
perc!(SNARE_ROCK { f0: 200.0, drop: 0.3, pdec: 0.02, tdec: 0.1, tone: 0.45, noise: 0.6, ndec: 0.2, hp: 1000.0, lp: 8000.0, gain: 0.55, rev: 0.18 });
perc!(SNARE_CHIP { f0: 180.0, drop: 0.0, tdec: 0.04, tone: 0.0, noise: 0.5, ndec: 0.11, hp: 1800.0, lp: 7000.0, gain: 0.35 });
perc!(CLAP { noise: 0.6, ndec: 0.14, hp: 900.0, lp: 6000.0, bursts: 3, gain: 0.5, rev: 0.2 });
perc!(HAT { noise: 0.35, ndec: 0.04, hp: 7500.0, lp: 14000.0, gain: 0.4, pan: 0.2 });
perc!(HAT_SOFT { noise: 0.3, ndec: 0.035, hp: 6500.0, lp: 11000.0, gain: 0.4, pan: 0.2 });
perc!(HAT_LOFI { noise: 0.3, ndec: 0.045, hp: 5500.0, lp: 8500.0, gain: 0.4, pan: 0.2 });
perc!(OHAT { noise: 0.3, ndec: 0.24, hp: 7000.0, lp: 13000.0, gain: 0.35, pan: -0.2, rev: 0.1 });
perc!(RIM { f0: 820.0, tone: 0.5, tdec: 0.02, noise: 0.25, ndec: 0.02, bp: 2600.0, gain: 0.45, pan: -0.25 });
perc!(TOM { f0: 100.0, drop: 0.9, pdec: 0.05, tdec: 0.28, tone: 0.9, noise: 0.05, ndec: 0.03, lp: 2000.0, gain: 0.7, rev: 0.15 });
perc!(SHAKER { noise: 0.28, ndec: 0.06, hp: 5200.0, lp: 11000.0, gain: 0.4, pan: 0.3 });
perc!(RIDE { noise: 0.2, ndec: 0.6, hp: 6000.0, lp: 13000.0, f0: 3200.0, tone: 0.06, tdec: 0.4, ratio2: 1.4, sq: true, gain: 0.35, rev: 0.12, pan: 0.25 });
perc!(BRUSH { noise: 0.3, ndec: 0.22, hp: 3000.0, lp: 9000.0, gain: 0.4, pan: 0.15 });
perc!(CONGA_HI { f0: 330.0, drop: 0.28, pdec: 0.025, tdec: 0.17, tone: 0.8, noise: 0.12, ndec: 0.04, bp: 1500.0, gain: 0.55, pan: 0.3 });
perc!(CONGA_LO { f0: 235.0, drop: 0.28, pdec: 0.025, tdec: 0.2, tone: 0.8, noise: 0.12, ndec: 0.04, bp: 1200.0, gain: 0.55, pan: -0.3 });
perc!(BONGO { f0: 430.0, drop: 0.2, pdec: 0.02, tdec: 0.12, tone: 0.8, noise: 0.1, ndec: 0.03, bp: 1800.0, gain: 0.45, pan: 0.35 });
perc!(CLAVE { f0: 2300.0, tone: 0.7, tdec: 0.045, gain: 0.4, pan: -0.15, rev: 0.12 });
perc!(COWBELL { f0: 560.0, ratio2: 1.5, sq: true, tone: 0.45, tdec: 0.2, gain: 0.3, rev: 0.1 });
perc!(TAMB { noise: 0.3, ndec: 0.12, hp: 6500.0, lp: 12000.0, bursts: 2, f0: 6500.0, gain: 0.35, pan: 0.3 });
perc!(FRAME_DRUM { f0: 95.0, drop: 0.6, pdec: 0.05, tdec: 0.32, tone: 0.9, noise: 0.15, ndec: 0.08, bp: 700.0, gain: 0.7, rev: 0.2 });
perc!(SLEIGH { noise: 0.3, ndec: 0.2, hp: 5200.0, lp: 12000.0, bursts: 4, f0: 6500.0, gain: 0.3, pan: 0.3, rev: 0.12 });
perc!(CHIP8_KICK { f0: 26.0, drop: 1.73, pdec: 0.055, tdec: 0.178, tone: 0.39, sq: true, gain: 0.59, ratio2: 1.67, ndec: 0.328, noise: 0.15 });
perc!(CHIP8_SNARE { f0: 119.0, drop: 0.0, tdec: 0.063, tone: 0.1, noise: 0.5, ndec: 0.203, hp: 1800.0, lp: 7000.0, gain: 0.35, pdec: 0.03, ratio2: 0.36 });
perc!(CHIP_HAT { noise: 0.28, ndec: 0.025, hp: 8000.0, gain: 0.4 });
perc!(CHIP_OHAT { noise: 0.28, ndec: 0.12, hp: 8000.0, gain: 0.35 });
perc!(CHIP_TOM { f0: 120.0, drop: 1.0, pdec: 0.06, tdec: 0.14, tone: 1.0, sq: true, gain: 0.3 });

/// Ten rows in the order every grid uses.
pub struct Kit {
    pub row: [&'static Perc; 10], // kick snare clap hat ohat rim tom shaker ride perc
}
pub const ROW_NAMES: [&str; 10] = ["kick", "snare", "clap", "hat", "open hat", "rim", "tom", "shaker", "ride", "perc"];

pub static KIT_DEFAULT: Kit = Kit { row: [&KICK_SOFT, &SNARE, &CLAP, &HAT, &OHAT, &RIM, &TOM, &SHAKER, &RIDE, &COWBELL] };
pub static KIT_LOFI: Kit = Kit { row: [&KICK_LOFI, &SNARE_LOFI, &CLAP, &HAT_LOFI, &OHAT, &RIM, &TOM, &SHAKER, &RIDE, &TAMB] };
pub static KIT_808: Kit = Kit { row: [&KICK_808, &SNARE, &CLAP, &HAT, &OHAT, &RIM, &TOM, &SHAKER, &RIDE, &COWBELL] };
pub static KIT_HOUSE: Kit = Kit { row: [&KICK_DEEP, &SNARE_SOFT, &CLAP, &HAT_SOFT, &OHAT, &RIM, &TOM, &SHAKER, &RIDE, &TAMB] };
pub static KIT_TECHNO: Kit = Kit { row: [&KICK_HARD, &SNARE_SOFT, &CLAP, &HAT, &OHAT, &RIM, &TOM, &SHAKER, &RIDE, &COWBELL] };
pub static KIT_ELECTRO: Kit = Kit { row: [&KICK_808, &SNARE, &CLAP, &HAT, &OHAT, &RIM, &TOM, &SHAKER, &RIDE, &COWBELL] };
pub static KIT_RETRO: Kit = Kit { row: [&KICK_SOFT, &SNARE_GATED, &CLAP, &HAT_SOFT, &OHAT, &RIM, &TOM, &SHAKER, &RIDE, &COWBELL] };
pub static KIT_ROCK: Kit = Kit { row: [&KICK_ACOUSTIC, &SNARE_ROCK, &CLAP, &HAT_SOFT, &OHAT, &RIM, &TOM, &SHAKER, &RIDE, &TAMB] };
pub static KIT_JAZZ: Kit = Kit { row: [&KICK_ACOUSTIC, &SNARE_SOFT, &CLAP, &BRUSH, &OHAT, &RIM, &TOM, &SHAKER, &RIDE, &TAMB] };
pub static KIT_LATIN: Kit = Kit { row: [&KICK_ACOUSTIC, &CONGA_HI, &CONGA_LO, &SHAKER, &BONGO, &CLAVE, &TOM, &TAMB, &RIDE, &COWBELL] };
pub static KIT_TOON: Kit = Kit { row: [&KICK_SOFT, &SNARE_SOFT, &CLAP, &HAT_SOFT, &HAT_SOFT, &RIM, &TOM, &TAMB, &TOM, &COWBELL] };
pub static KIT_FOLK: Kit = Kit { row: [&FRAME_DRUM, &SNARE_SOFT, &CLAP, &SHAKER, &OHAT, &RIM, &TOM, &TAMB, &RIDE, &CLAVE] };
pub static KIT_CHIP: Kit = Kit { row: [&KICK_CHIP, &SNARE_CHIP, &CLAP, &CHIP_HAT, &CHIP_OHAT, &RIM, &CHIP_TOM, &SHAKER, &RIDE, &COWBELL] };
pub static KIT_CHIP8: Kit = Kit { row: [&CHIP8_KICK, &CHIP8_SNARE, &CLAP, &CHIP_HAT, &CHIP_OHAT, &RIM, &CHIP_TOM, &SHAKER, &RIDE, &COWBELL] };
pub static KIT_POP: Kit = Kit { row: [&KICK_SOFT, &SNARE, &CLAP, &HAT, &OHAT, &RIM, &TOM, &SHAKER, &RIDE, &TAMB] };
pub static KIT_STORY: Kit = Kit { row: [&KICK_SOFT, &SNARE_SOFT, &CLAP, &HAT_SOFT, &OHAT, &RIM, &CONGA_LO, &SHAKER, &CONGA_HI, &CLAVE] };
pub static KIT_XMAS: Kit = Kit { row: [&KICK_SOFT, &SNARE_SOFT, &CLAP, &HAT_SOFT, &OHAT, &CLAVE, &TOM, &SLEIGH, &RIDE, &RIM] };
// Jump & Run: chip-flavoured noise drums, but no square kick or tom (their fast pitch drop is the "pew")
pub static KIT_HOP: Kit = Kit { row: [&KICK_SOFT, &SNARE_CHIP, &CLAP, &CHIP_HAT, &CHIP_OHAT, &RIM, &TOM, &SHAKER, &RIDE, &COWBELL] };

//! The plain C interface the AudioWorklet calls. No wasm-bindgen: a handful of functions and two buffers.
#![allow(static_mut_refs)]
use crate::ambience;
use crate::engine::{Engine, MAXF};
use crate::styles::{GROUPS, STYLES};
use crate::theory::MODE_NAMES;

static mut ENGINE: Option<Engine> = None;
static mut META: String = String::new();

fn eng() -> &'static mut Engine {
    unsafe { ENGINE.as_mut().expect("fs_init first") }
}

#[no_mangle]
pub extern "C" fn fs_init(sample_rate: f32, seed: u32) {
    unsafe {
        ENGINE = Some(Engine::new(sample_rate.clamp(8000.0, 192000.0), seed));
    }
}

/// Renders `frames` (at most 512) stereo samples. Returns a pointer to the left channel; the right channel starts 512 floats later.
#[no_mangle]
pub extern "C" fn fs_render(frames: u32) -> *const f32 {
    let e = eng();
    e.render(frames as usize);
    e.out.as_ptr()
}

#[no_mangle]
pub extern "C" fn fs_status() -> *const u32 {
    eng().status.as_ptr()
}

#[no_mangle]
pub extern "C" fn fs_max_frames() -> u32 {
    MAXF as u32
}

#[no_mangle]
pub extern "C" fn fs_set(id: u32, v: f32) {
    let e = eng();
    match id {
        0 => e.set_music_volume(v),
        1 => e.set_ambience_master(v),
        2 => e.set_energy(v),
        3 => e.set_tempo(v),
        4 => e.set_softness(v),
        // 5 was light mode (removed); the number stays free so the others keep theirs
        6 => e.set_muted(v as u32),
        7 => e.set_pad_on(v > 0.5),
        8 => e.set_music_on(v > 0.5),
        9 => e.set_playing(v > 0.5),
        10..=21 => e.set_ambience((id - 10) as usize, v),
        _ => {}
    }
}

#[no_mangle]
pub extern "C" fn fs_cmd(cmd: u32, a: u32, b: u32, c: u32, d: u32) {
    let e = eng();
    match cmd {
        1 => e.request_style(a as usize, b, None),
        2 => e.new_variation(a),
        3 => e.request_style(a as usize, b, Some(((c & 255) as u8 % 12, ((c >> 8) & 255) as u8 % 8, d as f32 / 100.0))),
        // the medley mask is 64 bits: low word in b, high word in c
        4 => e.set_medley(a != 0, b as u64 | (c as u64) << 32),
        5 => e.set_pad(a as usize, b as usize, c as u8),
        _ => {}
    }
}

fn q(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
}

fn build_meta() -> String {
    let styles: Vec<String> = STYLES
        .iter()
        .map(|s| {
            use crate::styles::{Bass, Hits, MelKind};
            let layers = (!s.drums.is_empty()) as u32
                | ((!matches!(s.bass, Bass::None)) as u32) << 1
                | ((!matches!(s.chords, Hits::None)) as u32) << 2
                | ((!matches!(s.melody.kind, MelKind::None)) as u32) << 3
                | ((!matches!(s.extra, Hits::None)) as u32) << 4;
            format!("{{\"id\":{},\"name\":{},\"group\":{},\"blurb\":{},\"bpm\":[{},{}],\"layers\":{}}}", q(s.id), q(s.name), q(GROUPS[s.group as usize]), q(s.blurb), s.bpm.0, s.bpm.1, layers)
        })
        .collect();
    let amb: Vec<String> = (0..ambience::COUNT)
        .map(|i| format!("{{\"id\":{},\"name\":{},\"group\":{},\"hint\":{}}}", q(ambience::IDS[i]), q(ambience::NAMES[i]), q(if i < 5 { "Noise" } else { "Nature" }), q(ambience::HINTS[i])))
        .collect();
    let groups: Vec<String> = GROUPS.iter().map(|g| q(g)).collect();
    let modes: Vec<String> = MODE_NAMES.iter().map(|m| q(m)).collect();
    format!("{{\"styles\":[{}],\"ambience\":[{}],\"groups\":[{}],\"modes\":[{}]}}", styles.join(","), amb.join(","), groups.join(","), modes.join(","))
}

/// JSON describing styles and sounds, so the page never repeats what the engine knows.
#[no_mangle]
pub extern "C" fn fs_meta_ptr() -> *const u8 {
    unsafe {
        if META.is_empty() {
            META = build_meta();
        }
        META.as_ptr()
    }
}
#[no_mangle]
pub extern "C" fn fs_meta_len() -> u32 {
    unsafe {
        if META.is_empty() {
            META = build_meta();
        }
        META.len() as u32
    }
}

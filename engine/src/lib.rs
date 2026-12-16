//! Focus Sounds engine. Runs inside an AudioWorklet as WebAssembly; the same code renders WAV files natively for tests.
pub mod ambience;
pub mod compose;
pub mod dsp;
pub mod engine;
pub mod patches;
pub mod rng;
pub mod styles;
pub mod synth;
pub mod theory;

pub use engine::Engine;
pub mod api;

pub mod flac;
pub mod mix;

/// Everything is mixed down to what speech transcription needs: 16 kHz mono.
pub const OUTPUT_RATE: u32 = 16_000;

//! Mixes the microphone and the meeting's audio into one 16 kHz mono track.
//! Each source is downmixed and resampled independently, then aligned; a
//! source that stops delivering (e.g. silent system audio) is zero-filled
//! rather than stalling the other.

use std::collections::VecDeque;

use super::OUTPUT_RATE;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    Microphone,
    Meeting,
}

/// Box-filter ("area") resampler: each output sample averages the input it
/// covers, which is a cheap anti-alias filter for speech downsampling.
pub struct Resampler {
    ratio: f64,
    acc: f64,
    weight: f64,
}

impl Resampler {
    pub fn new(input_rate: u32) -> Self {
        Self {
            ratio: f64::from(input_rate) / f64::from(OUTPUT_RATE),
            acc: 0.0,
            weight: 0.0,
        }
    }

    pub fn input_rate_matches(&self, input_rate: u32) -> bool {
        (self.ratio - f64::from(input_rate) / f64::from(OUTPUT_RATE)).abs() < 1e-9
    }

    pub fn process(&mut self, mono: &[f32], out: &mut Vec<f32>) {
        for &sample in mono {
            let sample = if sample.is_finite() {
                f64::from(sample)
            } else {
                0.0
            };
            let mut remaining: f64 = 1.0;
            while remaining > 1e-12 {
                let take = remaining.min(self.ratio - self.weight);
                self.acc += sample * take;
                self.weight += take;
                remaining -= take;
                if self.weight >= self.ratio - 1e-9 {
                    out.push((self.acc / self.ratio) as f32);
                    self.acc = 0.0;
                    self.weight = 0.0;
                }
            }
        }
    }
}

/// Averages interleaved channels into mono.
pub fn downmix(interleaved: &[f32], channels: usize) -> Vec<f32> {
    if channels <= 1 {
        return interleaved.to_vec();
    }
    interleaved
        .chunks_exact(channels)
        .map(|frame| frame.iter().sum::<f32>() / channels as f32)
        .collect()
}

pub const MIX_BLOCK: usize = 1_600; // 100 ms
/// One source may run this far ahead before the other is assumed silent.
const MAX_LAG: usize = OUTPUT_RATE as usize / 2;
/// Hard bound on buffered audio per source (bounded memory).
const MAX_BUFFER: usize = OUTPUT_RATE as usize * 10;

#[derive(Debug, Default, Clone, Copy, PartialEq)]
pub struct Levels {
    pub microphone_peak: f32,
    pub meeting_peak: f32,
}

pub struct Mixer {
    mic: Track,
    meeting: Track,
    levels: Levels,
    dropped: u64,
}

struct Track {
    resampler: Option<Resampler>,
    queue: VecDeque<f32>,
}

impl Track {
    fn new() -> Self {
        Self {
            resampler: None,
            queue: VecDeque::new(),
        }
    }

    fn push(&mut self, input_rate: u32, channels: usize, interleaved: &[f32]) -> (f32, usize) {
        if !self
            .resampler
            .as_ref()
            .is_some_and(|r| r.input_rate_matches(input_rate))
        {
            self.resampler = Some(Resampler::new(input_rate));
        }
        let mono = downmix(interleaved, channels);
        let peak = mono.iter().fold(0.0f32, |peak, s| peak.max(s.abs()));
        let mut resampled = Vec::with_capacity(mono.len());
        self.resampler
            .as_mut()
            .expect("resampler")
            .process(&mono, &mut resampled);
        self.queue.extend(resampled);
        let overflow = self.queue.len().saturating_sub(MAX_BUFFER);
        self.queue.drain(..overflow);
        (peak, overflow)
    }
}

impl Default for Mixer {
    fn default() -> Self {
        Self::new()
    }
}

impl Mixer {
    pub fn new() -> Self {
        Self {
            mic: Track::new(),
            meeting: Track::new(),
            levels: Levels::default(),
            dropped: 0,
        }
    }

    pub fn push(&mut self, source: Source, input_rate: u32, channels: usize, interleaved: &[f32]) {
        let (peak, dropped) = match source {
            Source::Microphone => self.mic.push(input_rate, channels, interleaved),
            Source::Meeting => self.meeting.push(input_rate, channels, interleaved),
        };
        self.dropped += dropped as u64;
        match source {
            Source::Microphone => {
                self.levels.microphone_peak = self.levels.microphone_peak.max(peak)
            }
            Source::Meeting => self.levels.meeting_peak = self.levels.meeting_peak.max(peak),
        }
    }

    /// Mixed output ready so far, in whole blocks.
    pub fn pull(&mut self, out: &mut Vec<f32>) {
        loop {
            let (a, b) = (self.mic.queue.len(), self.meeting.queue.len());
            let both = a >= MIX_BLOCK && b >= MIX_BLOCK;
            let lagging = (a >= MIX_BLOCK + MAX_LAG) || (b >= MIX_BLOCK + MAX_LAG);
            if !both && !lagging {
                return;
            }
            self.mix_block(MIX_BLOCK, out);
        }
    }

    /// Drains everything at the end of a recording.
    pub fn flush(&mut self, out: &mut Vec<f32>) {
        let len = self.mic.queue.len().max(self.meeting.queue.len());
        self.mix_block(len, out);
    }

    fn mix_block(&mut self, len: usize, out: &mut Vec<f32>) {
        for _ in 0..len {
            let a = self.mic.queue.pop_front().unwrap_or(0.0);
            let b = self.meeting.queue.pop_front().unwrap_or(0.0);
            out.push((a + b).clamp(-1.0, 1.0));
        }
    }

    /// Peak levels since the last call; drives "no audio" warnings in the UI.
    pub fn take_levels(&mut self) -> Levels {
        std::mem::take(&mut self.levels)
    }

    /// Samples discarded because a source ran far ahead (should stay 0).
    pub fn dropped_samples(&self) -> u64 {
        self.dropped
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resamples_48k_and_44k1_to_16k() {
        let mut out = Vec::new();
        let mut r = Resampler::new(48_000);
        r.process(&vec![0.5; 48_000], &mut out);
        assert_eq!(out.len(), 16_000);
        assert!(out.iter().all(|s| (s - 0.5).abs() < 1e-6));

        let mut out = Vec::new();
        let mut r = Resampler::new(44_100);
        for chunk in vec![0.25f32; 44_100].chunks(441) {
            r.process(chunk, &mut out);
        }
        assert!((out.len() as i64 - 16_000).abs() <= 1);
    }

    #[test]
    fn averages_out_high_frequencies() {
        // A Nyquist-rate tone at 48 kHz must not alias into the 16 kHz output.
        let alternating: Vec<f32> = (0..48_000)
            .map(|i| if i % 2 == 0 { 1.0 } else { -1.0 })
            .collect();
        let mut out = Vec::new();
        Resampler::new(48_000).process(&alternating, &mut out);
        let peak = out.iter().fold(0.0f32, |p, s| p.max(s.abs()));
        assert!(peak <= 1.0 / 3.0 + 1e-6, "peak {peak}");
    }

    #[test]
    fn mixes_aligned_sources_and_zero_fills_a_silent_one() {
        let mut mixer = Mixer::new();
        let mut out = Vec::new();
        mixer.push(Source::Microphone, 16_000, 1, &vec![0.25; 3_200]);
        mixer.push(Source::Meeting, 48_000, 2, &vec![0.25; 9_600 * 2]);
        mixer.pull(&mut out);
        assert_eq!(out.len(), 3_200);
        assert!(out.iter().all(|s| (s - 0.5).abs() < 1e-6));

        // Meeting audio stops (nobody talking); the microphone keeps flowing.
        out.clear();
        mixer.push(Source::Microphone, 16_000, 1, &vec![0.1; 16_000]);
        mixer.pull(&mut out);
        assert!(out.len() >= 16_000 - MIX_BLOCK - MAX_LAG);
        assert!(out.iter().all(|s| (s - 0.1).abs() < 1e-6));
        assert_eq!(mixer.take_levels().microphone_peak, 0.25);
    }

    #[test]
    fn bounds_memory_when_one_source_runs_away() {
        let mut mixer = Mixer::new();
        mixer.push(
            Source::Meeting,
            16_000,
            1,
            &vec![0.0; OUTPUT_RATE as usize * 30],
        );
        assert_eq!(mixer.dropped_samples(), u64::from(OUTPUT_RATE) * 20);
        let mut out = Vec::new();
        mixer.flush(&mut out);
        assert_eq!(out.len(), OUTPUT_RATE as usize * 10);
    }
}

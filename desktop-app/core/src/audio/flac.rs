//! Streaming FLAC writer. Frames are appended as audio arrives, so memory stays
//! bounded and a crash leaves a decodable file up to the last flushed frame.

use flacenc::bitsink::ByteSink;
use flacenc::component::{BitRepr, StreamInfo};
use flacenc::config;
use flacenc::error::{Verified, Verify};
use flacenc::source::{Context, Fill, FrameBuf};
use std::fs::{File, OpenOptions};
use std::io::{Seek, SeekFrom, Write};
use std::path::Path;
use std::time::{Duration, Instant};

pub const BLOCK_SIZE: usize = 4096;
const BITS_PER_SAMPLE: usize = 16;
const SYNC_EVERY: Duration = Duration::from_secs(5);

pub struct FlacWriter {
    file: File,
    sample_rate: u32,
    config: Verified<config::Encoder>,
    info: StreamInfo,
    framebuf: FrameBuf,
    context: Context,
    pending: Vec<i32>,
    frame_number: usize,
    total_samples: u64,
    last_sync: Instant,
}

/// STREAMINFO block written by hand: fixed block size from the start (so a
/// truncated file still parses) and unknown length/MD5 until `finish`.
fn header(sample_rate: u32, total_samples: u64, md5: [u8; 16], last_block: u16) -> Vec<u8> {
    let mut out = Vec::with_capacity(42);
    out.extend_from_slice(b"fLaC");
    out.push(0x80); // last metadata block, type 0 (STREAMINFO)
    out.extend_from_slice(&[0, 0, 34]);
    out.extend_from_slice(&(last_block.min(BLOCK_SIZE as u16)).to_be_bytes()); // min block size
    out.extend_from_slice(&(BLOCK_SIZE as u16).to_be_bytes()); // max block size
    out.extend_from_slice(&[0; 6]); // min/max frame size unknown
                                    // sample rate (20 bits) | channels - 1 = 0 for mono (3 bits) | bits per sample - 1 (5 bits) | total samples (36 bits)
    let packed: u64 = (u64::from(sample_rate) << 44)
        | (((BITS_PER_SAMPLE as u64) - 1) << 36)
        | (total_samples & 0xF_FFFF_FFFF);
    out.extend_from_slice(&packed.to_be_bytes());
    out.extend_from_slice(&md5);
    out
}

impl FlacWriter {
    pub fn create(path: &Path, sample_rate: u32) -> anyhow::Result<Self> {
        let mut file = OpenOptions::new().write(true).create_new(true).open(path)?;
        file.write_all(&header(sample_rate, 0, [0; 16], BLOCK_SIZE as u16))?;
        let config = config::Encoder::default()
            .into_verified()
            .map_err(|(_, error)| anyhow::anyhow!("flac config: {error:?}"))?;
        Ok(Self {
            file,
            sample_rate,
            config,
            info: StreamInfo::new(sample_rate as usize, 1, BITS_PER_SAMPLE)
                .map_err(|error| anyhow::anyhow!("flac stream info: {error:?}"))?,
            framebuf: FrameBuf::with_size(1, BLOCK_SIZE)
                .map_err(|error| anyhow::anyhow!("{error:?}"))?,
            context: Context::new(BITS_PER_SAMPLE, 1),
            pending: Vec::with_capacity(BLOCK_SIZE * 2),
            frame_number: 0,
            total_samples: 0,
            last_sync: Instant::now(),
        })
    }

    /// Appends mono samples in [-1, 1].
    pub fn write(&mut self, samples: &[f32]) -> anyhow::Result<()> {
        self.pending
            .extend(samples.iter().map(|sample| to_i16(*sample)));
        while self.pending.len() >= BLOCK_SIZE {
            let block: Vec<i32> = self.pending.drain(..BLOCK_SIZE).collect();
            self.encode(&block)?;
        }
        if self.last_sync.elapsed() >= SYNC_EVERY {
            self.file.sync_data()?;
            self.last_sync = Instant::now();
        }
        Ok(())
    }

    pub fn duration_ms(&self) -> u64 {
        (self.total_samples + self.pending.len() as u64) * 1000 / u64::from(self.sample_rate)
    }

    fn encode(&mut self, block: &[i32]) -> anyhow::Result<()> {
        if block.len() != self.framebuf.size() {
            self.framebuf.resize(block.len());
        }
        self.framebuf
            .fill_interleaved(block)
            .map_err(|error| anyhow::anyhow!("{error:?}"))?;
        self.context
            .fill_interleaved(block)
            .map_err(|error| anyhow::anyhow!("{error:?}"))?;
        let frame = flacenc::encode_fixed_size_frame(
            &self.config,
            &self.framebuf,
            self.frame_number,
            &self.info,
        )
        .map_err(|error| anyhow::anyhow!("flac encode: {error:?}"))?;
        let mut sink = ByteSink::new();
        frame
            .write(&mut sink)
            .map_err(|error| anyhow::anyhow!("flac write: {error:?}"))?;
        self.file.write_all(sink.as_slice())?;
        self.frame_number += 1;
        self.total_samples += block.len() as u64;
        Ok(())
    }

    /// Flushes the tail and rewrites the header with the final length and MD5.
    pub fn finish(mut self) -> anyhow::Result<u64> {
        let tail = std::mem::take(&mut self.pending);
        let last_block = if tail.is_empty() {
            BLOCK_SIZE
        } else {
            tail.len()
        };
        if !tail.is_empty() {
            self.encode(&tail)?;
        }
        let md5 = self.context.md5_digest();
        self.file.seek(SeekFrom::Start(0))?;
        self.file.write_all(&header(
            self.sample_rate,
            self.total_samples,
            md5,
            last_block as u16,
        ))?;
        self.file.sync_all()?;
        Ok(self.total_samples * 1000 / u64::from(self.sample_rate))
    }
}

fn to_i16(sample: f32) -> i32 {
    let clamped = if sample.is_finite() {
        sample.clamp(-1.0, 1.0)
    } else {
        0.0
    };
    (clamped * 32767.0).round() as i32
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(len: usize) -> Vec<f32> {
        (0..len)
            .map(|i| (i as f32 * 440.0 * std::f32::consts::TAU / 16_000.0).sin() * 0.5)
            .collect()
    }

    #[test]
    fn round_trips_through_a_decoder() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.flac");
        let mut writer = FlacWriter::create(&path, 16_000).unwrap();
        let signal = tone(16_000 * 3 + 123);
        for chunk in signal.chunks(1_000) {
            writer.write(chunk).unwrap();
        }
        assert_eq!(writer.finish().unwrap(), 3_007);

        let mut reader = claxon::FlacReader::open(&path).unwrap();
        let info = reader.streaminfo();
        assert_eq!(
            (info.sample_rate, info.channels, info.bits_per_sample),
            (16_000, 1, 16)
        );
        assert_eq!(info.samples, Some(signal.len() as u64));
        let decoded: Vec<i32> = reader.samples().map(Result::unwrap).collect();
        let expected: Vec<i32> = signal.iter().map(|s| to_i16(*s)).collect();
        assert_eq!(decoded, expected);
    }

    #[test]
    fn a_crashed_recording_is_still_decodable() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("crash.flac");
        let mut writer = FlacWriter::create(&path, 16_000).unwrap();
        writer.write(&tone(BLOCK_SIZE * 5 + 10)).unwrap();
        writer.file.sync_all().unwrap();
        drop(writer); // never finished

        let mut reader = claxon::FlacReader::open(&path).unwrap();
        assert_eq!(reader.streaminfo().samples, None); // unknown length
        assert_eq!(reader.samples().count(), BLOCK_SIZE * 5);
    }

    #[test]
    fn clamps_and_sanitises_samples() {
        assert_eq!(to_i16(2.0), 32767);
        assert_eq!(to_i16(-2.0), -32767);
        assert_eq!(to_i16(f32::NAN), 0);
    }
}

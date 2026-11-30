//! Recordings on disk. Each session gets a folder with `audio.flac` and a
//! `recording.json` manifest written atomically, so a crash or quit never
//! loses track of audio that still has to be uploaded.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LocalState {
    /// Audio is being written (or the app quit while it was).
    Recording,
    /// Audio is final; upload pending or in progress.
    Finished,
    /// The backend accepted the recording.
    Delivered,
    /// The backend no longer wants this attempt (stopped elsewhere, replaced).
    Abandoned,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UploadProgress {
    pub upload_id: String,
    pub part_size: u64,
    pub next_part: u64,
    pub next_offset: u64,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalRecording {
    pub session_id: String,
    pub attempt: u32,
    pub title: String,
    pub state: LocalState,
    pub duration_ms: u64,
    pub upload: Option<UploadProgress>,
    pub error: Option<String>,
    /// Unix seconds.
    pub updated_at: u64,
}

pub struct Store {
    root: PathBuf,
}

/// Keep delivered audio this long so a failed transcription can be re-uploaded.
pub const KEEP_DELIVERED_SECS: u64 = 7 * 24 * 60 * 60;

impl Store {
    pub fn new(root: impl Into<PathBuf>) -> std::io::Result<Self> {
        let root = root.into();
        std::fs::create_dir_all(&root)?;
        Ok(Self { root })
    }

    fn dir(&self, session_id: &str) -> PathBuf {
        // Session ids are server UUIDs; refuse anything that could escape the root.
        let safe: String = session_id
            .chars()
            .filter(|c| c.is_ascii_hexdigit() || *c == '-')
            .collect();
        self.root.join(safe)
    }

    pub fn audio_path(&self, session_id: &str) -> PathBuf {
        self.dir(session_id).join("audio.flac")
    }

    pub fn prepare(&self, session_id: &str) -> std::io::Result<PathBuf> {
        let dir = self.dir(session_id);
        std::fs::create_dir_all(&dir)?;
        Ok(dir)
    }

    pub fn save(&self, recording: &LocalRecording) -> std::io::Result<()> {
        let dir = self.prepare(&recording.session_id)?;
        let temp = dir.join("recording.json.tmp");
        std::fs::write(&temp, serde_json::to_vec_pretty(recording)?)?;
        std::fs::rename(temp, dir.join("recording.json"))
    }

    pub fn load(&self, session_id: &str) -> Option<LocalRecording> {
        let bytes = std::fs::read(self.dir(session_id).join("recording.json")).ok()?;
        serde_json::from_slice(&bytes).ok()
    }

    pub fn all(&self) -> Vec<LocalRecording> {
        let Ok(entries) = std::fs::read_dir(&self.root) else {
            return Vec::new();
        };
        entries
            .filter_map(Result::ok)
            .filter_map(|entry| self.load(&entry.file_name().to_string_lossy()))
            .collect()
    }

    pub fn remove(&self, session_id: &str) -> std::io::Result<()> {
        let dir = self.dir(session_id);
        if dir.exists() {
            std::fs::remove_dir_all(dir)?;
        }
        Ok(())
    }

    /// Drops delivered/abandoned recordings past the retention window.
    pub fn prune(&self, now: u64) -> usize {
        let mut removed = 0;
        for recording in self.all() {
            let done = matches!(
                recording.state,
                LocalState::Delivered | LocalState::Abandoned
            );
            if done
                && now.saturating_sub(recording.updated_at) > KEEP_DELIVERED_SECS
                && self.remove(&recording.session_id).is_ok()
            {
                removed += 1;
            }
        }
        removed
    }

    pub fn root(&self) -> &Path {
        &self.root
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn recording(id: &str, state: LocalState, updated_at: u64) -> LocalRecording {
        LocalRecording {
            session_id: id.into(),
            attempt: 1,
            title: "Sync".into(),
            state,
            duration_ms: 0,
            upload: None,
            error: None,
            updated_at,
        }
    }

    #[test]
    fn saves_loads_and_prunes() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::new(temp.path()).unwrap();
        let id = "11111111-1111-4111-8111-111111111111";
        store
            .save(&recording(id, LocalState::Delivered, 0))
            .unwrap();
        store
            .save(&recording(
                "22222222-2222-4222-8222-222222222222",
                LocalState::Finished,
                0,
            ))
            .unwrap();
        assert_eq!(store.load(id).unwrap().state, LocalState::Delivered);
        assert_eq!(store.all().len(), 2);
        assert_eq!(store.prune(KEEP_DELIVERED_SECS + 1), 1);
        assert_eq!(store.all().len(), 1, "unsent audio is never pruned");
    }

    #[test]
    fn session_ids_cannot_escape_the_root() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::new(temp.path()).unwrap();
        assert!(store.audio_path("../../etc").starts_with(temp.path()));
    }
}

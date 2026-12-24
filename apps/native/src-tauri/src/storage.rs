use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::Manager;

const DATA_DIR_NAME: &str = "subtitle-studio-data";
const MAX_IDENTIFIER_LEN: usize = 128;

static WRITE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static TEMP_COUNTER: AtomicU64 = AtomicU64::new(1);

fn write_lock() -> &'static Mutex<()> {
    WRITE_LOCK.get_or_init(|| Mutex::new(()))
}

#[derive(Debug, Serialize, Deserialize)]
struct StoredEnvelope {
    revision: u64,
    payload: String,
}

/// Strictly validate a storage namespace or key identifier:
/// - Non-empty and at most 128 chars
/// - ASCII alphanumeric, `-`, or `_` only
/// - Rejects path traversal (`..`), slashes (`/`, `\`), spaces, or null bytes
pub fn validate_identifier<'a>(label: &str, value: &'a str) -> Result<&'a str, String> {
    if value.is_empty() {
        return Err(format!("INVALID_KEY: {label} cannot be empty."));
    }
    if value.len() > MAX_IDENTIFIER_LEN {
        return Err(format!(
            "INVALID_KEY: {label} exceeds maximum length of {MAX_IDENTIFIER_LEN} characters."
        ));
    }
    if value.contains("..") || value.contains('/') || value.contains('\\') || value.contains('\0') {
        return Err(format!(
            "INVALID_KEY: {label} contains forbidden path characters."
        ));
    }
    if !value
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(format!(
            "INVALID_KEY: {label} must contain only ASCII letters, digits, '-' or '_'."
        ));
    }
    Ok(value)
}

/// Pure filesystem-backed atomic JSON storage engine testable without Tauri runtime.
pub struct AtomicJsonStore {
    base_dir: PathBuf,
}

impl AtomicJsonStore {
    pub fn new(base_dir: PathBuf) -> Self {
        Self { base_dir }
    }

    fn resolve_namespace_dir(&self, namespace: &str) -> Result<PathBuf, String> {
        let ns = validate_identifier("namespace", namespace)?;
        if ns == "root" {
            Ok(self.base_dir.clone())
        } else {
            Ok(self.base_dir.join(ns))
        }
    }

    fn resolve_entry_path(&self, namespace: &str, key: &str) -> Result<PathBuf, String> {
        let clean_key = validate_identifier("key", key)?;
        let dir = self.resolve_namespace_dir(namespace)?;
        Ok(dir.join(format!("{clean_key}.json")))
    }

    fn read_envelope(path: &Path) -> Result<Option<StoredEnvelope>, String> {
        if !path.exists() {
            return Ok(None);
        }
        let raw = fs::read_to_string(path)
            .map_err(|e| format!("IO_ERROR: failed to read storage file: {e}"))?;

        if let Ok(env) = serde_json::from_str::<StoredEnvelope>(&raw) {
            return Ok(Some(env));
        }

        // Backward-compatible fallback if an unwrapped JSON file is ever present
        Ok(Some(StoredEnvelope {
            revision: 0,
            payload: raw,
        }))
    }

    fn atomic_write_bytes(target_path: &Path, bytes: &[u8]) -> Result<(), String> {
        let parent = target_path
            .parent()
            .ok_or_else(|| "IO_ERROR: missing parent directory.".to_string())?;
        fs::create_dir_all(parent)
            .map_err(|e| format!("IO_ERROR: failed to create storage directory: {e}"))?;

        let file_name = target_path
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or_else(|| "IO_ERROR: invalid target filename.".to_string())?;

        let seq = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let pid = std::process::id();
        let tmp_path = parent.join(format!(".{file_name}.tmp.{pid}.{seq}"));

        let write_result = (|| -> Result<(), String> {
            let mut file = File::create(&tmp_path)
                .map_err(|e| format!("IO_ERROR: failed to create temp file: {e}"))?;
            file.write_all(bytes)
                .map_err(|e| format!("IO_ERROR: failed to write temp file: {e}"))?;
            file.sync_all()
                .map_err(|e| format!("IO_ERROR: failed to fsync temp file: {e}"))?;
            Ok(())
        })();

        if let Err(err) = write_result {
            let _ = fs::remove_file(&tmp_path);
            return Err(err);
        }

        match fs::rename(&tmp_path, target_path) {
            Ok(()) => Ok(()),
            Err(first_err) => {
                // Windows-safe replace fallback when renaming over an existing target fails
                if target_path.exists() {
                    let backup_path = parent.join(format!(".{file_name}.bak.{pid}.{seq}"));
                    if fs::rename(target_path, &backup_path).is_ok() {
                        match fs::rename(&tmp_path, target_path) {
                            Ok(()) => {
                                let _ = fs::remove_file(&backup_path);
                                return Ok(());
                            }
                            Err(second_err) => {
                                // Restore backup so previous committed state is never lost
                                let _ = fs::rename(&backup_path, target_path);
                                let _ = fs::remove_file(&tmp_path);
                                return Err(format!(
                                    "IO_ERROR: failed atomic replace: {second_err}"
                                ));
                            }
                        }
                    }
                }
                let _ = fs::remove_file(&tmp_path);
                Err(format!("IO_ERROR: failed to rename temp file: {first_err}"))
            }
        }
    }

    pub fn read_json(&self, namespace: &str, key: &str) -> Result<Option<String>, String> {
        let path = self.resolve_entry_path(namespace, key)?;
        let _guard = write_lock()
            .lock()
            .map_err(|_| "LOCK_ERROR: storage mutex poisoned.".to_string())?;
        Ok(Self::read_envelope(&path)?.map(|env| env.payload))
    }

    pub fn write_json(
        &self,
        namespace: &str,
        key: &str,
        payload: &str,
        expected_min_revision: Option<u64>,
    ) -> Result<u64, String> {
        let path = self.resolve_entry_path(namespace, key)?;

        // Validate payload is syntactically valid JSON before taking lock / touching disk
        serde_json::from_str::<serde_json::Value>(payload)
            .map_err(|e| format!("INVALID_JSON: payload is not valid JSON: {e}"))?;

        let _guard = write_lock()
            .lock()
            .map_err(|_| "LOCK_ERROR: storage mutex poisoned.".to_string())?;

        let current_rev = Self::read_envelope(&path)?
            .map(|env| env.revision)
            .unwrap_or(0);

        let next_rev = match expected_min_revision {
            Some(incoming_rev) => {
                if incoming_rev < current_rev {
                    return Err(format!(
                        "STALE_REVISION: incoming revision {incoming_rev} is older than stored revision {current_rev}."
                    ));
                }
                if incoming_rev > current_rev {
                    incoming_rev
                } else {
                    current_rev
                }
            }
            None => current_rev.saturating_add(1),
        };

        let envelope = StoredEnvelope {
            revision: next_rev,
            payload: payload.to_string(),
        };
        let encoded = serde_json::to_vec(&envelope)
            .map_err(|e| format!("SERIALIZE_ERROR: failed to encode envelope: {e}"))?;

        Self::atomic_write_bytes(&path, &encoded)?;
        Ok(next_rev)
    }

    pub fn delete_json(&self, namespace: &str, key: &str) -> Result<bool, String> {
        let path = self.resolve_entry_path(namespace, key)?;
        let _guard = write_lock()
            .lock()
            .map_err(|_| "LOCK_ERROR: storage mutex poisoned.".to_string())?;
        if !path.exists() {
            return Ok(false);
        }
        fs::remove_file(&path)
            .map_err(|e| format!("IO_ERROR: failed to delete storage file: {e}"))?;
        Ok(true)
    }

    pub fn list_keys(&self, namespace: &str) -> Result<Vec<String>, String> {
        let dir = self.resolve_namespace_dir(namespace)?;
        let _guard = write_lock()
            .lock()
            .map_err(|_| "LOCK_ERROR: storage mutex poisoned.".to_string())?;
        if !dir.exists() {
            return Ok(Vec::new());
        }
        let entries = fs::read_dir(&dir)
            .map_err(|e| format!("IO_ERROR: failed to read namespace directory: {e}"))?;

        let mut keys = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(file_name) = path.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            if file_name.starts_with('.') {
                continue;
            }
            if let Some(stem) = file_name.strip_suffix(".json") {
                if validate_identifier("key", stem).is_ok() {
                    keys.push(stem.to_string());
                }
            }
        }
        keys.sort();
        Ok(keys)
    }
}

fn app_store(app: &tauri::AppHandle) -> Result<AtomicJsonStore, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("PATH_ERROR: failed to resolve app_data_dir: {e}"))?
        .join(DATA_DIR_NAME);
    Ok(AtomicJsonStore::new(base))
}

#[tauri::command]
pub fn storage_read_json(
    app: tauri::AppHandle,
    namespace: String,
    key: String,
) -> Result<Option<String>, String> {
    app_store(&app)?.read_json(&namespace, &key)
}

#[tauri::command]
pub fn storage_write_json(
    app: tauri::AppHandle,
    namespace: String,
    key: String,
    payload: String,
    expected_min_revision: Option<u64>,
) -> Result<u64, String> {
    app_store(&app)?.write_json(&namespace, &key, &payload, expected_min_revision)
}

#[tauri::command]
pub fn storage_delete_json(
    app: tauri::AppHandle,
    namespace: String,
    key: String,
) -> Result<bool, String> {
    app_store(&app)?.delete_json(&namespace, &key)
}

#[tauri::command]
pub fn storage_list_keys(app: tauri::AppHandle, namespace: String) -> Result<Vec<String>, String> {
    app_store(&app)?.list_keys(&namespace)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn create_temp_store(test_name: &str) -> (AtomicJsonStore, PathBuf) {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock after unix epoch")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "subtitle-studio-test-{test_name}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).expect("create temp test dir");
        (AtomicJsonStore::new(dir.clone()), dir)
    }

    #[test]
    fn atomic_write_and_read_roundtrip() {
        let (store, dir) = create_temp_store("roundtrip");
        let payload = r#"{"id":"proj-1","fileName":"ep01.srt","cues":[]}"#;

        let rev1 = store
            .write_json("projects", "proj-1", payload, Some(1))
            .expect("initial write should succeed");
        assert_eq!(rev1, 1);

        let loaded = store
            .read_json("projects", "proj-1")
            .expect("read should succeed");
        assert_eq!(loaded.as_deref(), Some(payload));

        // Unversioned write increments revision cleanly
        let rev2 = store
            .write_json("root", "profile", r#"{"profiles":[]}"#, None)
            .expect("unversioned write should succeed");
        assert_eq!(rev2, 1);
        let rev3 = store
            .write_json("root", "profile", r#"{"profiles":[1]}"#, None)
            .expect("second unversioned write should increment");
        assert_eq!(rev3, 2);

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn stale_revision_is_rejected_without_clobbering() {
        let (store, dir) = create_temp_store("stale-rev");

        let rev2 = store
            .write_json("projects", "doc_1", r#"{"state":"after-split"}"#, Some(2))
            .expect("rev 2 write should succeed");
        assert_eq!(rev2, 2);

        let err = store
            .write_json("projects", "doc_1", r#"{"state":"stale-typing"}"#, Some(1))
            .expect_err("stale rev 1 write must be rejected");
        assert!(
            err.starts_with("STALE_REVISION:"),
            "unexpected error: {err}"
        );

        let current = store
            .read_json("projects", "doc_1")
            .expect("read after rejection should succeed");
        assert_eq!(current.as_deref(), Some(r#"{"state":"after-split"}"#));

        // Newer revision succeeds cleanly
        let rev3 = store
            .write_json("projects", "doc_1", r#"{"state":"after-undo"}"#, Some(3))
            .expect("rev 3 write should succeed");
        assert_eq!(rev3, 3);

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn delete_and_list_keys_work_cleanly() {
        let (store, dir) = create_temp_store("delete-list");

        store
            .write_json("projects", "alpha", r#"{"v":1}"#, Some(1))
            .unwrap();
        store
            .write_json("projects", "beta", r#"{"v":2}"#, Some(1))
            .unwrap();

        let keys = store.list_keys("projects").unwrap();
        assert_eq!(keys, vec!["alpha".to_string(), "beta".to_string()]);

        assert!(store.delete_json("projects", "alpha").unwrap());
        assert!(!store.delete_json("projects", "alpha").unwrap());

        let remaining = store.list_keys("projects").unwrap();
        assert_eq!(remaining, vec!["beta".to_string()]);

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn path_traversal_and_invalid_keys_are_rejected() {
        let (store, dir) = create_temp_store("traversal");

        for bad in ["", "..", "../secret", "a/b", r"a\b", "bad key", "foo.json"] {
            assert!(
                store.write_json("projects", bad, "{}", None).is_err(),
                "expected key {bad:?} to be rejected"
            );
            assert!(
                store.read_json("projects", bad).is_err(),
                "expected read key {bad:?} to be rejected"
            );
            assert!(
                store.list_keys(bad).is_err(),
                "expected namespace {bad:?} to be rejected"
            );
        }

        // Invalid JSON payload must also be rejected cleanly
        assert!(store
            .write_json("projects", "valid_id", "{not-json", None)
            .is_err());

        let _ = fs::remove_dir_all(dir);
    }
}

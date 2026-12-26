mod mkv;
mod storage;

use serde::Serialize;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Mutex;

const SUPPORTED_LAUNCH_EXTENSIONS: &[&str] = &[
    // Subtitles
    "srt", "vtt", "ass", "ssa", "sub", "sbv", "ttml", "smi", "lrc", // Videos
    "mkv", "mp4", "m4v", "webm", "mov", "avi", "ts", "flv",
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppRuntimeInfo {
    pub app_version: String,
    pub platform: String,
    pub arch: String,
    pub mode: String,
}

pub struct LaunchFilesState(Mutex<Vec<String>>);

impl LaunchFilesState {
    fn from_startup_args() -> Self {
        #[cfg(desktop)]
        let initial = extract_launch_file_paths(std::env::args().skip(1));
        #[cfg(not(desktop))]
        let initial = Vec::new();
        Self(Mutex::new(initial))
    }
}

fn is_supported_launch_extension(ext: &str) -> bool {
    let lower = ext.to_ascii_lowercase();
    SUPPORTED_LAUNCH_EXTENSIONS.contains(&lower.as_str())
}

fn normalize_launch_arg_to_path(raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with('-') {
        return None;
    }

    if let Some(stripped) = trimmed.strip_prefix("file://") {
        // Handle file:///C:/... on Windows and file:///home/... on POSIX
        let cleaned = stripped.strip_prefix("localhost").unwrap_or(stripped);
        let bytes = cleaned.as_bytes();
        let candidate = if bytes.len() >= 3
            && bytes[0] == b'/'
            && bytes[1].is_ascii_alphabetic()
            && bytes[2] == b':'
        {
            &cleaned[1..]
        } else {
            cleaned
        };
        return Some(PathBuf::from(candidate));
    }

    Some(PathBuf::from(trimmed))
}

/// Filters startup CLI arguments to existing local subtitle or video files,
/// skipping CLI flags (`-...`), missing paths, and unsupported file types.
pub fn extract_launch_file_paths(args: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut results = Vec::new();

    for arg in args {
        let Some(path) = normalize_launch_arg_to_path(&arg) else {
            continue;
        };

        let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
            continue;
        };

        if !is_supported_launch_extension(ext) {
            continue;
        }

        if !path.is_file() {
            continue;
        }

        let canonical_key = path
            .canonicalize()
            .unwrap_or_else(|_| path.clone())
            .to_string_lossy()
            .to_string();

        if seen.insert(canonical_key) {
            results.push(path.to_string_lossy().to_string());
        }
    }

    results
}

#[tauri::command]
fn get_app_runtime_info(app: tauri::AppHandle) -> AppRuntimeInfo {
    let mode = if cfg!(mobile) {
        "tauri-mobile"
    } else {
        "tauri-desktop"
    };

    AppRuntimeInfo {
        app_version: app.package_info().version.to_string(),
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        mode: mode.to_string(),
    }
}

#[tauri::command]
fn take_launch_files(state: tauri::State<'_, LaunchFilesState>) -> Vec<String> {
    match state.0.lock() {
        Ok(mut guard) => std::mem::take(&mut *guard),
        Err(poisoned) => std::mem::take(&mut *poisoned.into_inner()),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(LaunchFilesState::from_startup_args())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_video::init())
        .plugin(tauri_plugin_display_control::init())
        .invoke_handler(tauri::generate_handler![
            get_app_runtime_info,
            take_launch_files,
            storage::storage_read_json,
            storage::storage_write_json,
            storage::storage_delete_json,
            storage::storage_list_keys,
            mkv::mkv_inspect_tracks,
            mkv::mkv_extract_track,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Subtitle Studio");
}

#[cfg(test)]
mod tests {
    use super::extract_launch_file_paths;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn extracts_existing_subtitle_and_video_files_and_skips_flags_and_missing_paths() {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("subtitle_studio_launch_test_{nonce}"));
        fs::create_dir_all(&dir).expect("create temp test dir");

        let srt_path = dir.join("episode 01.SRT");
        let mkv_path = dir.join("movie.mkv");
        let txt_path = dir.join("notes.txt");
        let missing_path = dir.join("does-not-exist.srt");

        fs::write(&srt_path, "1\n00:00:01,000 --> 00:00:02,000\nHi\n").expect("write srt");
        fs::write(&mkv_path, b"fake-mkv").expect("write mkv");
        fs::write(&txt_path, "ignore me").expect("write txt");

        let args = vec![
            "--fullscreen".to_string(),
            "-v".to_string(),
            "".to_string(),
            txt_path.to_string_lossy().to_string(),
            missing_path.to_string_lossy().to_string(),
            srt_path.to_string_lossy().to_string(),
            mkv_path.to_string_lossy().to_string(),
            // Duplicate should be deduplicated cleanly
            srt_path.to_string_lossy().to_string(),
        ];

        let extracted = extract_launch_file_paths(args);
        assert_eq!(extracted.len(), 2);
        assert_eq!(extracted[0], srt_path.to_string_lossy().to_string());
        assert_eq!(extracted[1], mkv_path.to_string_lossy().to_string());

        let _ = fs::remove_dir_all(&dir);
    }
}

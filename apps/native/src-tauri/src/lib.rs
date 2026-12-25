mod mkv;
mod storage;

use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppRuntimeInfo {
    pub app_version: String,
    pub platform: String,
    pub arch: String,
    pub mode: String,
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_video::init())
        .plugin(tauri_plugin_display_control::init())
        .invoke_handler(tauri::generate_handler![
            get_app_runtime_info,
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

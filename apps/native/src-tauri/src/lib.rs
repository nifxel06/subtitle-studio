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
        .invoke_handler(tauri::generate_handler![get_app_runtime_info])
        .run(tauri::generate_context!())
        .expect("error while running Subtitle Studio");
}

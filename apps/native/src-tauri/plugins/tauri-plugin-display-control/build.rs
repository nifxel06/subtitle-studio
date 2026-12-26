const COMMANDS: &[&str] = &[
    "set_fullscreen",
    "set_keep_screen_on",
    "set_orientation",
    "get_display_capabilities",
    "get_safe_area_insets",
    "exit_app",
    "resolve_display_name",
    "set_status_bar_style",
    "get_screen_brightness",
    "set_screen_brightness",
    "pick_video_document",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}

const COMMANDS: &[&str] = &[
    "set_fullscreen",
    "set_keep_screen_on",
    "set_orientation",
    "get_display_capabilities",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}

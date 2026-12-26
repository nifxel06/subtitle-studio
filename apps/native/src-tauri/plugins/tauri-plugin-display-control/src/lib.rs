use tauri::{
    plugin::{Builder, TauriPlugin},
    AppHandle, Manager, Runtime, Window,
};

pub use models::{
    DisplayActionResult, DisplayCapabilities, OrientationMode, PickVideoDocumentResult,
    ResolveDisplayNameResponse, SafeAreaInsets, ScreenBrightnessResult,
};

#[cfg(desktop)]
mod desktop;
#[cfg(mobile)]
mod mobile;
mod models;

#[cfg(desktop)]
use desktop::DisplayControl;
#[cfg(mobile)]
use mobile::DisplayControl;

pub trait DisplayControlExt<R: Runtime> {
    fn display_control(&self) -> &DisplayControl<R>;
}

impl<R: Runtime, T: Manager<R>> DisplayControlExt<R> for T {
    fn display_control(&self) -> &DisplayControl<R> {
        self.state::<DisplayControl<R>>().inner()
    }
}

#[tauri::command]
fn set_fullscreen<R: Runtime>(
    app: AppHandle<R>,
    window: Window<R>,
    enabled: bool,
) -> Result<DisplayActionResult, String> {
    app.display_control().set_fullscreen(&window, enabled)
}

#[tauri::command]
fn set_keep_screen_on<R: Runtime>(
    app: AppHandle<R>,
    enabled: bool,
) -> Result<DisplayActionResult, String> {
    app.display_control().set_keep_screen_on(enabled)
}

#[tauri::command]
fn set_orientation<R: Runtime>(
    app: AppHandle<R>,
    mode: OrientationMode,
) -> Result<DisplayActionResult, String> {
    app.display_control().set_orientation(mode)
}

#[tauri::command]
fn get_display_capabilities<R: Runtime>(app: AppHandle<R>) -> Result<DisplayCapabilities, String> {
    app.display_control().get_display_capabilities()
}

#[tauri::command]
fn get_safe_area_insets<R: Runtime>(app: AppHandle<R>) -> Result<SafeAreaInsets, String> {
    app.display_control().get_safe_area_insets()
}

#[tauri::command]
fn exit_app<R: Runtime>(app: AppHandle<R>) -> Result<DisplayActionResult, String> {
    app.display_control().exit_app()
}

#[tauri::command]
fn resolve_display_name<R: Runtime>(
    app: AppHandle<R>,
    uri: String,
) -> Result<ResolveDisplayNameResponse, String> {
    app.display_control().resolve_display_name(uri)
}

#[tauri::command]
fn set_status_bar_style<R: Runtime>(
    app: AppHandle<R>,
    light: bool,
) -> Result<DisplayActionResult, String> {
    app.display_control().set_status_bar_style(light)
}

#[tauri::command]
fn get_screen_brightness<R: Runtime>(app: AppHandle<R>) -> Result<ScreenBrightnessResult, String> {
    app.display_control().get_screen_brightness()
}

#[tauri::command]
fn set_screen_brightness<R: Runtime>(
    app: AppHandle<R>,
    brightness: f64,
) -> Result<ScreenBrightnessResult, String> {
    app.display_control().set_screen_brightness(brightness)
}

#[tauri::command]
async fn pick_video_document<R: Runtime>(
    app: AppHandle<R>,
) -> Result<PickVideoDocumentResult, String> {
    tauri::async_runtime::spawn_blocking(move || app.display_control().pick_video_document())
        .await
        .map_err(|err| format!("Video document picker task failed: {err}"))?
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("display-control")
        .invoke_handler(tauri::generate_handler![
            set_fullscreen,
            set_keep_screen_on,
            set_orientation,
            get_display_capabilities,
            get_safe_area_insets,
            exit_app,
            resolve_display_name,
            set_status_bar_style,
            get_screen_brightness,
            set_screen_brightness,
            pick_video_document,
        ])
        .setup(|app, api| {
            #[cfg(mobile)]
            let control = mobile::init(app, api)?;
            #[cfg(desktop)]
            let control = desktop::init(app, api)?;
            app.manage(control);
            Ok(())
        })
        .build()
}

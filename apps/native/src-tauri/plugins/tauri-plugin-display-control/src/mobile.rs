use serde::de::DeserializeOwned;
use tauri::{
    plugin::{PluginApi, PluginHandle},
    AppHandle, Runtime, Window,
};

use crate::models::{
    DisplayActionResult, DisplayCapabilities, OrientationMode, PickVideoDocumentResult,
    ResolveDisplayNameRequest, ResolveDisplayNameResponse, SafeAreaInsets, ScreenBrightnessResult,
    SetFullscreenRequest, SetKeepScreenOnRequest, SetOrientationRequest,
    SetScreenBrightnessRequest, SetStatusBarStyleRequest,
};

#[cfg(target_os = "android")]
const PLUGIN_IDENTIFIER: &str = "site.nifael06.subtitlestudio.displaycontrol";

pub fn init<R: Runtime, C: DeserializeOwned>(
    _app: &AppHandle<R>,
    api: PluginApi<R, C>,
) -> Result<DisplayControl<R>, String> {
    #[cfg(target_os = "android")]
    let handle = api
        .register_android_plugin(PLUGIN_IDENTIFIER, "DisplayControlPlugin")
        .map_err(|err| format!("Failed to register Android DisplayControlPlugin: {err}"))?;

    #[cfg(not(target_os = "android"))]
    {
        let _ = api;
        return Err("DisplayControlPlugin is only implemented for Android mobile.".to_string());
    }

    #[cfg(target_os = "android")]
    Ok(DisplayControl(handle))
}

pub struct DisplayControl<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> DisplayControl<R> {
    pub fn set_fullscreen(
        &self,
        _window: &Window<R>,
        enabled: bool,
    ) -> Result<DisplayActionResult, String> {
        self.0
            .run_mobile_plugin("setFullscreen", SetFullscreenRequest { enabled })
            .map_err(|err| format!("Android setFullscreen failed: {err}"))
    }

    pub fn set_keep_screen_on(&self, enabled: bool) -> Result<DisplayActionResult, String> {
        self.0
            .run_mobile_plugin("setKeepScreenOn", SetKeepScreenOnRequest { enabled })
            .map_err(|err| format!("Android setKeepScreenOn failed: {err}"))
    }

    pub fn set_orientation(&self, mode: OrientationMode) -> Result<DisplayActionResult, String> {
        self.0
            .run_mobile_plugin("setOrientation", SetOrientationRequest { mode })
            .map_err(|err| format!("Android setOrientation failed: {err}"))
    }

    pub fn get_display_capabilities(&self) -> Result<DisplayCapabilities, String> {
        self.0
            .run_mobile_plugin("getDisplayCapabilities", ())
            .map_err(|err| format!("Android getDisplayCapabilities failed: {err}"))
    }

    pub fn get_safe_area_insets(&self) -> Result<SafeAreaInsets, String> {
        self.0
            .run_mobile_plugin("getSafeAreaInsets", ())
            .map_err(|err| format!("Android getSafeAreaInsets failed: {err}"))
    }

    pub fn exit_app(&self) -> Result<DisplayActionResult, String> {
        self.0
            .run_mobile_plugin("exitApp", ())
            .map_err(|err| format!("Android exitApp failed: {err}"))
    }

    pub fn resolve_display_name(&self, uri: String) -> Result<ResolveDisplayNameResponse, String> {
        self.0
            .run_mobile_plugin("resolveDisplayName", ResolveDisplayNameRequest { uri })
            .map_err(|err| format!("Android resolveDisplayName failed: {err}"))
    }

    pub fn set_status_bar_style(&self, light: bool) -> Result<DisplayActionResult, String> {
        self.0
            .run_mobile_plugin("setStatusBarStyle", SetStatusBarStyleRequest { light })
            .map_err(|err| format!("Android setStatusBarStyle failed: {err}"))
    }

    pub fn get_screen_brightness(&self) -> Result<ScreenBrightnessResult, String> {
        self.0
            .run_mobile_plugin("getScreenBrightness", ())
            .map_err(|err| format!("Android getScreenBrightness failed: {err}"))
    }

    pub fn set_screen_brightness(&self, brightness: f64) -> Result<ScreenBrightnessResult, String> {
        let clamped = if brightness.is_finite() {
            brightness.clamp(0.01, 1.0)
        } else {
            1.0
        };
        self.0
            .run_mobile_plugin(
                "setScreenBrightness",
                SetScreenBrightnessRequest {
                    brightness: clamped,
                },
            )
            .map_err(|err| format!("Android setScreenBrightness failed: {err}"))
    }

    pub fn pick_video_document(&self) -> Result<PickVideoDocumentResult, String> {
        self.0
            .run_mobile_plugin("pickVideoDocument", ())
            .map_err(|err| format!("Android pickVideoDocument failed: {err}"))
    }
}

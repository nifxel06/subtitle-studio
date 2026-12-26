use serde::de::DeserializeOwned;
use tauri::{plugin::PluginApi, AppHandle, Runtime, Window};

use crate::models::{
    DisplayActionResult, DisplayCapabilities, OrientationMode, PickVideoDocumentResult,
    ResolveDisplayNameResponse, SafeAreaInsets, ScreenBrightnessResult,
};

pub fn init<R: Runtime, C: DeserializeOwned>(
    app: &AppHandle<R>,
    _api: PluginApi<R, C>,
) -> Result<DisplayControl<R>, String> {
    Ok(DisplayControl(app.clone()))
}

pub struct DisplayControl<R: Runtime>(#[allow(dead_code)] AppHandle<R>);

impl<R: Runtime> DisplayControl<R> {
    pub fn set_fullscreen(
        &self,
        window: &Window<R>,
        enabled: bool,
    ) -> Result<DisplayActionResult, String> {
        window
            .set_fullscreen(enabled)
            .map_err(|err| format!("Failed to set desktop fullscreen: {err}"))?;
        Ok(DisplayActionResult {
            applied: true,
            active: enabled,
        })
    }

    pub fn set_keep_screen_on(&self, _enabled: bool) -> Result<DisplayActionResult, String> {
        Ok(DisplayActionResult {
            applied: false,
            active: false,
        })
    }

    pub fn set_orientation(&self, _mode: OrientationMode) -> Result<DisplayActionResult, String> {
        Ok(DisplayActionResult {
            applied: false,
            active: false,
        })
    }

    pub fn get_display_capabilities(&self) -> Result<DisplayCapabilities, String> {
        Ok(DisplayCapabilities::desktop())
    }

    pub fn get_safe_area_insets(&self) -> Result<SafeAreaInsets, String> {
        Ok(SafeAreaInsets::default())
    }

    pub fn exit_app(&self) -> Result<DisplayActionResult, String> {
        self.0.exit(0);
        Ok(DisplayActionResult {
            applied: true,
            active: false,
        })
    }

    pub fn resolve_display_name(&self, _uri: String) -> Result<ResolveDisplayNameResponse, String> {
        Ok(ResolveDisplayNameResponse { name: None })
    }

    pub fn set_status_bar_style(&self, _light: bool) -> Result<DisplayActionResult, String> {
        Ok(DisplayActionResult {
            applied: false,
            active: false,
        })
    }

    pub fn get_screen_brightness(&self) -> Result<ScreenBrightnessResult, String> {
        Ok(ScreenBrightnessResult {
            applied: false,
            brightness: 1.0,
        })
    }

    pub fn set_screen_brightness(&self, brightness: f64) -> Result<ScreenBrightnessResult, String> {
        let clamped = if brightness.is_finite() {
            brightness.clamp(0.05, 1.0)
        } else {
            1.0
        };
        Ok(ScreenBrightnessResult {
            applied: false,
            brightness: clamped,
        })
    }

    pub fn pick_video_document(&self) -> Result<PickVideoDocumentResult, String> {
        Ok(PickVideoDocumentResult {
            supported: false,
            cancelled: false,
            uri: None,
            name: None,
        })
    }
}

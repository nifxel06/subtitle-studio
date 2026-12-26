use serde::{Deserialize, Serialize};
use std::str::FromStr;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OrientationMode {
    #[default]
    Auto,
    Landscape,
    Portrait,
}

impl OrientationMode {
    pub fn as_str(self) -> &'static str {
        match self {
            OrientationMode::Auto => "auto",
            OrientationMode::Landscape => "landscape",
            OrientationMode::Portrait => "portrait",
        }
    }
}

impl FromStr for OrientationMode {
    type Err = String;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.trim().to_ascii_lowercase().as_str() {
            "auto" => Ok(OrientationMode::Auto),
            "landscape" => Ok(OrientationMode::Landscape),
            "portrait" => Ok(OrientationMode::Portrait),
            other => Err(format!(
                "Invalid orientation mode '{other}': expected 'auto', 'landscape', or 'portrait'."
            )),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayCapabilities {
    pub supports_fullscreen: bool,
    pub supports_keep_screen_on: bool,
    pub supports_orientation_lock: bool,
    pub platform: String,
}

impl DisplayCapabilities {
    pub fn desktop() -> Self {
        Self {
            supports_fullscreen: true,
            supports_keep_screen_on: false,
            supports_orientation_lock: false,
            platform: std::env::consts::OS.to_string(),
        }
    }

    pub fn android() -> Self {
        Self {
            supports_fullscreen: true,
            supports_keep_screen_on: true,
            supports_orientation_lock: true,
            platform: "android".to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayActionResult {
    pub applied: bool,
    pub active: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SafeAreaInsets {
    pub top: f64,
    pub bottom: f64,
    pub left: f64,
    pub right: f64,
}

#[allow(dead_code)]
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetFullscreenRequest {
    pub enabled: bool,
}

#[allow(dead_code)]
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetKeepScreenOnRequest {
    pub enabled: bool,
}

#[allow(dead_code)]
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetOrientationRequest {
    pub mode: OrientationMode,
}

#[allow(dead_code)]
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveDisplayNameRequest {
    pub uri: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveDisplayNameResponse {
    #[serde(default)]
    pub name: Option<String>,
}

#[allow(dead_code)]
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetStatusBarStyleRequest {
    pub light: bool,
}

#[allow(dead_code)]
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetScreenBrightnessRequest {
    pub brightness: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenBrightnessResult {
    pub applied: bool,
    pub brightness: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickVideoDocumentResult {
    pub supported: bool,
    pub cancelled: bool,
    #[serde(default)]
    pub uri: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orientation_mode_round_trips_and_parses() {
        assert_eq!(OrientationMode::default(), OrientationMode::Auto);
        assert_eq!("auto".parse::<OrientationMode>(), Ok(OrientationMode::Auto));
        assert_eq!(
            "LANDSCAPE".parse::<OrientationMode>(),
            Ok(OrientationMode::Landscape)
        );
        assert_eq!(
            " portrait ".parse::<OrientationMode>(),
            Ok(OrientationMode::Portrait)
        );
        assert!("invalid".parse::<OrientationMode>().is_err());

        let json = serde_json::to_string(&OrientationMode::Landscape).expect("serialize");
        assert_eq!(json, "\"landscape\"");
        let parsed: OrientationMode = serde_json::from_str("\"portrait\"").expect("deserialize");
        assert_eq!(parsed, OrientationMode::Portrait);
        assert_eq!(parsed.as_str(), "portrait");
    }

    #[test]
    fn display_capabilities_defaults_match_platforms() {
        let desk = DisplayCapabilities::desktop();
        assert!(desk.supports_fullscreen);
        assert!(!desk.supports_keep_screen_on);
        assert!(!desk.supports_orientation_lock);
        assert!(!desk.platform.is_empty());

        let droid = DisplayCapabilities::android();
        assert!(droid.supports_fullscreen);
        assert!(droid.supports_keep_screen_on);
        assert!(droid.supports_orientation_lock);
        assert_eq!(droid.platform, "android");

        let serialized = serde_json::to_string(&droid).expect("serialize capabilities");
        assert!(serialized.contains("\"supportsFullscreen\":true"));
        assert!(serialized.contains("\"supportsKeepScreenOn\":true"));
        assert!(serialized.contains("\"supportsOrientationLock\":true"));
    }

    #[test]
    fn safe_area_insets_default_and_serde_round_trip() {
        let zero = SafeAreaInsets::default();
        assert_eq!(zero.top, 0.0);
        assert_eq!(zero.bottom, 0.0);
        assert_eq!(zero.left, 0.0);
        assert_eq!(zero.right, 0.0);

        let insets = SafeAreaInsets {
            top: 28.5,
            bottom: 16.0,
            left: 12.0,
            right: 0.0,
        };
        let json = serde_json::to_string(&insets).expect("serialize insets");
        assert!(json.contains("\"top\":28.5"));
        assert!(json.contains("\"bottom\":16.0"));
        assert!(json.contains("\"left\":12.0"));
        assert!(json.contains("\"right\":0.0"));

        let decoded: SafeAreaInsets = serde_json::from_str(&json).expect("deserialize insets");
        assert_eq!(decoded, insets);
    }

    #[test]
    fn resolve_display_name_response_handles_missing_and_present_name() {
        let empty: ResolveDisplayNameResponse =
            serde_json::from_str("{}").expect("deserialize empty object");
        assert_eq!(empty.name, None);

        let present: ResolveDisplayNameResponse =
            serde_json::from_str(r#"{"name":"Episode 01.mkv"}"#).expect("deserialize name");
        assert_eq!(present.name.as_deref(), Some("Episode 01.mkv"));
    }

    #[test]
    fn screen_brightness_result_round_trips() {
        let res = ScreenBrightnessResult {
            applied: true,
            brightness: 0.65,
        };
        let json = serde_json::to_string(&res).expect("serialize brightness");
        assert!(json.contains("\"applied\":true"));
        assert!(json.contains("\"brightness\":0.65"));
        let parsed: ScreenBrightnessResult =
            serde_json::from_str(&json).expect("deserialize brightness");
        assert_eq!(parsed, res);
    }

    #[test]
    fn pick_video_document_result_round_trips() {
        let res = PickVideoDocumentResult {
            supported: true,
            cancelled: false,
            uri: Some("content://com.android.providers.documents/document/raw%3A%2Fstorage%2Femulated%2F0%2FDownload%2FEpisode01.mkv".to_string()),
            name: Some("Episode01.mkv".to_string()),
        };
        let json = serde_json::to_string(&res).expect("serialize pick result");
        assert!(json.contains("\"supported\":true"));
        assert!(json.contains("\"cancelled\":false"));
        assert!(json.contains("\"name\":\"Episode01.mkv\""));
        let parsed: PickVideoDocumentResult =
            serde_json::from_str(&json).expect("deserialize pick result");
        assert_eq!(parsed, res);

        let cancelled: PickVideoDocumentResult =
            serde_json::from_str(r#"{"supported":true,"cancelled":true}"#)
                .expect("deserialize cancelled pick");
        assert!(cancelled.supported);
        assert!(cancelled.cancelled);
        assert_eq!(cancelled.uri, None);
        assert_eq!(cancelled.name, None);
    }
}

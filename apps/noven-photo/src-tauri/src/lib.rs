use serde::{Deserialize, Serialize};
use tauri::Manager;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PhotoStatusResponse {
    pub app_name: String,
    pub identifier: String,
    pub version: String,
    pub source: String,
    pub core_ready: bool,
}

pub fn build_photo_status() -> PhotoStatusResponse {
    PhotoStatusResponse {
        app_name: "Noven Photo".to_string(),
        identifier: "app.noven.photo".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        source: "noven_photo".to_string(),
        core_ready: true,
    }
}

#[tauri::command]
fn get_photo_status() -> PhotoStatusResponse {
    build_photo_status()
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app
                .get_webview_window("main")
                .or_else(|| app.webview_windows().into_values().next())
            {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![get_photo_status])
        .run(tauri::generate_context!())
        .expect("error while running Noven Photo tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_photo_status() {
        let status = build_photo_status();
        assert_eq!(status.app_name, "Noven Photo");
        assert_eq!(status.identifier, "app.noven.photo");
        assert_eq!(status.version, "0.1.0");
        assert_eq!(status.source, "noven_photo");
        assert!(status.core_ready);
    }
}

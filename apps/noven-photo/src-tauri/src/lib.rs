pub mod ai_generator;
pub mod api_server;
pub mod bg_removal;
pub mod bridge;
pub mod image_ops;
pub mod nvphoto_format;

use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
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
    let active_doc: api_server::SharedActiveDoc = Arc::new(Mutex::new(None));
    let active_doc_for_server = Arc::clone(&active_doc);

    tauri::Builder::default()
        .manage(active_doc)
        .setup(move |app| {
            let handle = app.handle().clone();
            let doc_state = Arc::clone(&active_doc_for_server);
            tauri::async_runtime::spawn(async move {
                api_server::start_photo_api_server(handle, doc_state).await;
            });
            Ok(())
        })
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
        .invoke_handler(tauri::generate_handler![
            get_photo_status,
            image_ops::open_image_file,
            image_ops::export_image_file,
            image_ops::transform_rgba_command,
            nvphoto_format::save_nvphoto,
            nvphoto_format::load_nvphoto,
            bg_removal::magic_wand_clear,
            bg_removal::color_key_erase,
            bg_removal::rmbg_model_status,
            bridge::get_launch_context,
            bridge::list_recent_files,
            bridge::record_recent_file,
            bridge::pick_open_file,
            bridge::pick_save_file,
            ai_generator::ai_check_provider_health,
            ai_generator::ai_detect_local_providers,
            ai_generator::ai_generate_image,
            api_server::update_photo_active_document,
        ])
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
        assert_eq!(status.version, "0.3.0");
        assert_eq!(status.source, "noven_photo");
        assert!(status.core_ready);
    }
}

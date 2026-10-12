use crate::settings::{self, AppSettings};
use tauri::command;

#[command]
pub fn get_app_settings() -> Result<AppSettings, String> {
    Ok(settings::load_settings())
}

#[command]
pub fn save_app_settings(settings: AppSettings) -> Result<(), String> {
    settings::save_settings(&settings).map_err(|e| e.to_string())
}

#[command]
pub fn reset_app_settings() -> Result<AppSettings, String> {
    let default = AppSettings::default();
    settings::save_settings(&default).map_err(|e| e.to_string())?;
    Ok(default)
}

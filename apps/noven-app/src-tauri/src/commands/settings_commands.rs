use crate::events::{DomainEvent, EventBus, Source};
use crate::settings::{self, AppSettings};
use tauri::{command, State};

#[command]
pub fn get_app_settings() -> Result<AppSettings, String> {
    Ok(settings::load_settings())
}

#[command]
pub fn save_app_settings(
    event_bus: State<'_, EventBus>,
    settings: AppSettings,
) -> Result<(), String> {
    let previous = settings::load_settings();
    settings::save_settings(&settings).map_err(|e| e.to_string())?;

    if previous.appearance.theme != settings.appearance.theme
        || previous.appearance.accent_color != settings.appearance.accent_color
        || previous.appearance.custom_theme_path != settings.appearance.custom_theme_path
    {
        event_bus.publish(
            DomainEvent::ThemeChanged {
                theme: settings.appearance.theme,
                accent_color: Some(settings.appearance.accent_color),
                custom_theme_path: settings.appearance.custom_theme_path,
            },
            Source::Ui,
        );
    }
    Ok(())
}

#[command]
pub fn reset_app_settings(event_bus: State<'_, EventBus>) -> Result<AppSettings, String> {
    let default = AppSettings::default();
    settings::save_settings(&default).map_err(|e| e.to_string())?;
    event_bus.publish(
        DomainEvent::ThemeChanged {
            theme: default.appearance.theme.clone(),
            accent_color: Some(default.appearance.accent_color.clone()),
            custom_theme_path: default.appearance.custom_theme_path.clone(),
        },
        Source::Ui,
    );
    Ok(default)
}

use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use noven_core::paths::primary_noven_dir;
use serde::Deserialize;
use std::fs;
use std::path::PathBuf;

use crate::api_server::error::ApiError;
use crate::api_server::routes::{resolve_request_source, AppState};
use crate::events::DomainEvent;
use crate::settings::{load_settings, save_settings};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/themes", get(list_themes))
        .route("/api/themes/active", post(set_active_theme))
        .route("/api/themes/:slug", get(get_theme))
}

fn themes_dir() -> PathBuf {
    primary_noven_dir().join("themes")
}

fn sanitize_slug(slug: &str) -> Result<String, ApiError> {
    let trimmed = slug.trim().trim_end_matches(".nvtheme");
    if trimmed.is_empty()
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(ApiError::BadRequest(
            "Nieprawidłowy identyfikator motywu .nvtheme".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

async fn list_themes() -> Result<impl IntoResponse, ApiError> {
    let dir = themes_dir();
    if !dir.exists() {
        return Ok(Json(serde_json::json!([])));
    }

    let mut themes = Vec::new();
    let entries = fs::read_dir(&dir)
        .map_err(|e| ApiError::Internal(format!("Błąd odczytu katalogu motywów: {}", e)))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("nvtheme") {
            continue;
        }
        let slug = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or_default()
            .to_string();
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw) {
                themes.push(serde_json::json!({
                    "slug": slug,
                    "path": path.to_string_lossy(),
                    "id": parsed.get("id").and_then(|v| v.as_str()).unwrap_or(&slug),
                    "name": parsed.get("name").and_then(|v| v.as_str()).unwrap_or(&slug),
                    "author": parsed.get("author").and_then(|v| v.as_str()),
                    "version": parsed.get("version").and_then(|v| v.as_str()),
                    "variants": parsed.get("variants").and_then(|v| v.as_object()).map(|o| o.keys().cloned().collect::<Vec<_>>()).unwrap_or_default(),
                }));
            }
        }
    }

    Ok(Json(serde_json::Value::Array(themes)))
}

async fn get_theme(Path(slug): Path<String>) -> Result<impl IntoResponse, ApiError> {
    let clean = sanitize_slug(&slug)?;
    let path = themes_dir().join(format!("{}.nvtheme", clean));
    if !path.exists() {
        return Err(ApiError::NotFound(format!(
            "Nie znaleziono motywu .nvtheme: {}",
            clean
        )));
    }
    let raw = fs::read_to_string(&path)
        .map_err(|e| ApiError::Internal(format!("Błąd odczytu motywu: {}", e)))?;
    let parsed: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|e| ApiError::BadRequest(format!("Nieprawidłowy JSON motywu: {}", e)))?;
    Ok(Json(parsed))
}

#[derive(Deserialize)]
pub struct SetActiveThemePayload {
    pub theme: String,
    pub accent_color: Option<String>,
    pub custom_theme_path: Option<String>,
    pub source: Option<String>,
}

async fn set_active_theme(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<SetActiveThemePayload>,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, payload.source.as_deref());
    let mut settings = load_settings();
    settings.appearance.theme = payload.theme.clone();
    if let Some(ref accent) = payload.accent_color {
        settings.appearance.accent_color = accent.clone();
    }
    if payload.custom_theme_path.is_some() {
        settings.appearance.custom_theme_path = payload.custom_theme_path.clone();
    }
    save_settings(&settings)
        .map_err(|e| ApiError::Internal(format!("Błąd zapisu ustawień motywu: {}", e)))?;

    state.event_bus.publish(
        DomainEvent::ThemeChanged {
            theme: settings.appearance.theme.clone(),
            accent_color: Some(settings.appearance.accent_color.clone()),
            custom_theme_path: settings.appearance.custom_theme_path.clone(),
        },
        source,
    );

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "theme": settings.appearance.theme,
            "accent_color": settings.appearance.accent_color,
            "custom_theme_path": settings.appearance.custom_theme_path,
        })),
    ))
}

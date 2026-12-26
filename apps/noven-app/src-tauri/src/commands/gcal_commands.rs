//! Tauri IPC commands for Google Calendar OAuth 2.0 (PKCE S256) configuration and sync mappings.
//!
//! Security notes:
//! - Never persists OAuth client secrets, access tokens, or refresh tokens in SQLite.
//! - Users supply their own Desktop OAuth `client_id` at runtime.

use crate::db::connection::Database;
use crate::db::gcal_sync::{
    self, GcalOAuthConfigRecord, GcalSyncMapping, DEFAULT_CONFLICT_STRATEGY, DEFAULT_SYNC_MODE,
};
use crate::services::google_calendar::{
    build_oauth_auth_url, generate_pkce_pair, parse_oauth_callback_query, GoogleOAuthConfig,
    DEFAULT_GOOGLE_CALENDAR_SCOPE, DEFAULT_LOOPBACK_PORT,
};
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GcalStatusResponse {
    pub configured: bool,
    pub client_id: String,
    pub loopback_port: u16,
    pub redirect_uri: String,
    pub conflict_strategy: String,
    pub updated_at: Option<String>,
    pub mappings: Vec<GcalSyncMapping>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GcalAuthSessionResponse {
    pub auth_url: String,
    pub state: String,
    pub redirect_uri: String,
    pub scopes: Vec<String>,
    pub code_verifier: String,
    pub code_challenge: String,
    pub code_challenge_method: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GcalCallbackResult {
    pub authorization_code: String,
    pub state_verified: bool,
}

fn build_auth_session(
    client_id: String,
    loopback_port: u16,
    scopes: Option<Vec<String>>,
) -> Result<GcalAuthSessionResponse, String> {
    let resolved_scopes: Vec<String> = scopes
        .unwrap_or_default()
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let final_scopes = if resolved_scopes.is_empty() {
        vec![DEFAULT_GOOGLE_CALENDAR_SCOPE.to_string()]
    } else {
        resolved_scopes
    };

    let oauth_config = GoogleOAuthConfig {
        client_id,
        loopback_port,
        scopes: final_scopes.clone(),
    };
    let pkce = generate_pkce_pair();
    let state = Uuid::new_v4().simple().to_string();
    let auth_url = build_oauth_auth_url(&oauth_config, &state, &pkce.code_challenge)?;
    let redirect_uri = oauth_config.redirect_uri();

    Ok(GcalAuthSessionResponse {
        auth_url,
        state,
        redirect_uri,
        scopes: final_scopes,
        code_verifier: pkce.code_verifier,
        code_challenge: pkce.code_challenge,
        code_challenge_method: pkce.code_challenge_method,
    })
}

#[tauri::command]
pub fn gcal_get_status(
    db: State<'_, Database>,
    project_id: Option<String>,
) -> Result<GcalStatusResponse, String> {
    let conn = db.writer_conn();
    gcal_sync::init_gcal_sync_schema(&conn).map_err(|e| e.to_string())?;

    let config = gcal_sync::get_gcal_config(&conn).map_err(|e| e.to_string())?;
    let mappings = gcal_sync::list_gcal_mappings(&conn, project_id.as_deref())
        .map_err(|e| e.to_string())?;

    let (client_id, loopback_port, conflict_strategy, updated_at) = match config {
        Some(cfg) => (
            cfg.client_id,
            cfg.loopback_port,
            cfg.conflict_strategy,
            Some(cfg.updated_at),
        ),
        None => (
            String::new(),
            DEFAULT_LOOPBACK_PORT,
            DEFAULT_CONFLICT_STRATEGY.to_string(),
            None,
        ),
    };

    let configured = !client_id.trim().is_empty();
    let redirect_uri = format!("http://127.0.0.1:{loopback_port}/callback");

    Ok(GcalStatusResponse {
        configured,
        client_id,
        loopback_port,
        redirect_uri,
        conflict_strategy,
        updated_at,
        mappings,
    })
}

#[tauri::command]
pub fn gcal_save_config(
    db: State<'_, Database>,
    client_id: String,
    loopback_port: Option<u16>,
    conflict_strategy: Option<String>,
) -> Result<GcalOAuthConfigRecord, String> {
    let conn = db.writer_conn();
    gcal_sync::init_gcal_sync_schema(&conn).map_err(|e| e.to_string())?;

    let port = loopback_port.unwrap_or(DEFAULT_LOOPBACK_PORT);
    let strategy = conflict_strategy
        .as_deref()
        .unwrap_or(DEFAULT_CONFLICT_STRATEGY);

    gcal_sync::save_gcal_config(&conn, &client_id, port, strategy).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn gcal_build_auth_session(
    db: State<'_, Database>,
    scopes: Option<Vec<String>>,
    client_id_override: Option<String>,
    loopback_port_override: Option<u16>,
) -> Result<GcalAuthSessionResponse, String> {
    let conn = db.writer_conn();
    gcal_sync::init_gcal_sync_schema(&conn).map_err(|e| e.to_string())?;

    let saved = gcal_sync::get_gcal_config(&conn).map_err(|e| e.to_string())?;
    let client_id = client_id_override
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| saved.as_ref().map(|cfg| cfg.client_id.clone()))
        .unwrap_or_default();
    let loopback_port = loopback_port_override
        .or_else(|| saved.as_ref().map(|cfg| cfg.loopback_port))
        .unwrap_or(DEFAULT_LOOPBACK_PORT);

    build_auth_session(client_id, loopback_port, scopes)
}

#[tauri::command]
pub fn gcal_complete_callback(
    callback_query: String,
    expected_state: String,
) -> Result<GcalCallbackResult, String> {
    let authorization_code = parse_oauth_callback_query(&callback_query, &expected_state)?;
    Ok(GcalCallbackResult {
        authorization_code,
        state_verified: true,
    })
}

#[tauri::command]
pub fn gcal_upsert_mapping(
    db: State<'_, Database>,
    project_id: String,
    calendar_id: String,
    calendar_label: Option<String>,
    sync_mode: Option<String>,
    enabled: Option<bool>,
) -> Result<GcalSyncMapping, String> {
    let conn = db.writer_conn();
    gcal_sync::init_gcal_sync_schema(&conn).map_err(|e| e.to_string())?;

    let label = calendar_label.as_deref().unwrap_or("");
    let mode = sync_mode.as_deref().unwrap_or(DEFAULT_SYNC_MODE);
    let is_enabled = enabled.unwrap_or(true);

    gcal_sync::upsert_gcal_mapping(&conn, &project_id, &calendar_id, label, mode, is_enabled)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn gcal_delete_mapping(
    db: State<'_, Database>,
    project_id: String,
    calendar_id: String,
) -> Result<bool, String> {
    let conn = db.writer_conn();
    gcal_sync::init_gcal_sync_schema(&conn).map_err(|e| e.to_string())?;

    gcal_sync::delete_gcal_mapping(&conn, &project_id, &calendar_id).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_pkce_auth_session_with_default_scope() {
        let session = build_auth_session(
            "123456.apps.googleusercontent.com".to_string(),
            DEFAULT_LOOPBACK_PORT,
            None,
        )
        .expect("session should build");

        assert_eq!(session.code_challenge_method, "S256");
        assert_eq!(session.scopes, vec![DEFAULT_GOOGLE_CALENDAR_SCOPE]);
        assert_eq!(session.redirect_uri, "http://127.0.0.1:48921/callback");
        assert!(session.auth_url.contains(&session.state));
        assert!(session.auth_url.contains(&session.code_challenge));
    }

    #[test]
    fn completes_and_validates_oauth_callback() {
        let ok = gcal_complete_callback(
            "?state=state-xyz&code=auth-code-123".to_string(),
            "state-xyz".to_string(),
        )
        .unwrap();
        assert_eq!(
            ok,
            GcalCallbackResult {
                authorization_code: "auth-code-123".to_string(),
                state_verified: true,
            }
        );

        let err = gcal_complete_callback(
            "?state=bad&code=auth-code-123".to_string(),
            "state-xyz".to_string(),
        );
        assert!(err.unwrap_err().contains("CSRF state mismatch"));
    }
}

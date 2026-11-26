use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;
use chrono::Utc;
use crate::db::connection::Database;
use crate::db::models::{
    GitHubIntegration, GitHubColumnMapping, GitHubTaskLink,
    GitHubAuthStatus, GitHubRepoInfo, GitHubSyncSummary, GitHubConflictDetail,
};
use crate::github::{
    auth,
    client::GitHubClient,
    graphql_client::{GitHubGraphQLClient, GitHubProjectV2Info, GitHubProjectV2StatusField},
    sync,
};
use crate::settings;

#[derive(Debug, Serialize, Deserialize)]
pub struct GitHubColumnMappingInput {
    pub column_id: String,
    pub github_status_name: String,
    pub github_state: String,
    pub status_label: Option<String>,
    pub github_field_option_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct GitHubIntegrationWithMappings {
    pub integration: GitHubIntegration,
    pub mappings: Vec<GitHubColumnMapping>,
}

#[tauri::command]
pub async fn check_github_auth() -> Result<GitHubAuthStatus, String> {
    let settings = settings::load_settings();
    Ok(auth::check_auth_status(&settings).await)
}

#[tauri::command]
pub async fn save_github_pat(pat: Option<String>) -> Result<GitHubAuthStatus, String> {
    let normalized_pat = pat.map(|p| p.trim().to_string()).filter(|p| !p.is_empty());
    let mut next_settings = settings::load_settings();

    if let Some(token) = normalized_pat {
        // Weryfikuj nowy token przed zapisem, aby błędny PAT nie nadpisał działającej konfiguracji
        next_settings.integrations.github_pat = Some(token);
        let status = auth::check_auth_status(&next_settings).await;
        if status.is_authenticated {
            settings::save_settings(&next_settings).map_err(|e| e.to_string())?;
        }
        return Ok(status);
    }

    next_settings.integrations.github_pat = None;
    settings::save_settings(&next_settings).map_err(|e| e.to_string())?;
    Ok(auth::check_auth_status(&next_settings).await)
}

/// Włącza lub wyłącza automatyczne wykrywanie sesji GitHub CLI (`gh auth token`).
#[tauri::command]
pub async fn set_github_cli_disabled(disabled: bool) -> Result<GitHubAuthStatus, String> {
    let mut current_settings = settings::load_settings();
    current_settings.integrations.github_disable_cli = disabled;
    settings::save_settings(&current_settings).map_err(|e| e.to_string())?;
    Ok(auth::check_auth_status(&current_settings).await)
}

#[tauri::command]
pub async fn list_github_repos() -> Result<Vec<GitHubRepoInfo>, String> {
    let settings = settings::load_settings();
    let (token, _) = auth::resolve_token(&settings)?;
    let client = GitHubClient::new(&token)?;
    client.list_user_repos().await
}

#[tauri::command]
pub async fn list_github_projects_v2() -> Result<Vec<GitHubProjectV2Info>, String> {
    let settings = settings::load_settings();
    let (token, _) = auth::resolve_token(&settings)?;
    let client = GitHubGraphQLClient::new(&token)?;
    client.list_projects_v2().await
}

#[tauri::command]
pub async fn get_github_project_v2_statuses(project_node_id: String) -> Result<Option<GitHubProjectV2StatusField>, String> {
    let settings = settings::load_settings();
    let (token, _) = auth::resolve_token(&settings)?;
    let client = GitHubGraphQLClient::new(&token)?;
    client.get_status_field(&project_node_id).await
}

#[tauri::command]
pub async fn get_project_github_integration(
    db: State<'_, Database>,
    project_id: String,
) -> Result<Option<GitHubIntegrationWithMappings>, String> {
    let db = db.inner().clone();
    tokio::task::spawn_blocking(move || {
        let conn = db.writer.lock().map_err(|e| e.to_string())?;
        if let Some(integration) = sync::get_integration(&conn, &project_id).map_err(|e| e.to_string())? {
            let mappings = sync::get_column_mappings(&conn, &integration.id).map_err(|e| e.to_string())?;
            Ok(Some(GitHubIntegrationWithMappings { integration, mappings }))
        } else {
            Ok(None)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn setup_project_github_integration(
    db: State<'_, Database>,
    project_id: String,
    repo_owner: String,
    repo_name: String,
    column_mappings: Vec<GitHubColumnMappingInput>,
    sync_direction: Option<String>,
    project_v2_number: Option<i64>,
    project_v2_node_id: Option<String>,
    auto_sync_interval_mins: Option<i32>,
    sync_milestones: Option<bool>,
) -> Result<GitHubIntegration, String> {
    let db = db.inner().clone();
    tokio::task::spawn_blocking(move || {
        let conn = db.writer.lock().map_err(|e| e.to_string())?;
        let existing = sync::get_integration(&conn, &project_id).map_err(|e| e.to_string())?;
        let clean_owner = repo_owner.trim().to_string();
        let clean_name = repo_name.trim().to_string();
        let repo_changed = existing.as_ref().is_some_and(|e| {
            !e.repo_owner.eq_ignore_ascii_case(&clean_owner)
                || !e.repo_name.eq_ignore_ascii_case(&clean_name)
        });
        let id = existing.as_ref().map(|e| e.id.clone()).unwrap_or_else(|| Uuid::new_v4().to_string());
        let last_synced = if repo_changed {
            None
        } else {
            existing.and_then(|e| e.last_synced_at)
        };
        let now_str = Utc::now().to_rfc3339();

        let integration = GitHubIntegration {
            id: id.clone(),
            project_id: project_id.clone(),
            repo_owner: clean_owner,
            repo_name: clean_name,
            sync_direction: sync_direction.unwrap_or_else(|| "bidirectional".to_string()),
            auto_sync_interval_mins: auto_sync_interval_mins.unwrap_or(0),
            sync_labels: true,
            sync_milestones: sync_milestones.unwrap_or(true),
            last_synced_at: last_synced,
            created_at: now_str.clone(),
            updated_at: now_str,
            project_v2_number,
            project_v2_node_id: project_v2_node_id.filter(|s| !s.trim().is_empty()),
        };

        if repo_changed {
            // Po zmianie repozytorium usuwamy powiązania Issue ze starego repo
            let _ = conn.execute("DELETE FROM github_task_links WHERE integration_id = ?1", [&id]);
        }

        sync::save_integration(&conn, &integration).map_err(|e| e.to_string())?;

        let mappings_to_save: Vec<GitHubColumnMapping> = column_mappings
            .into_iter()
            .map(|m| GitHubColumnMapping {
                id: Uuid::new_v4().to_string(),
                integration_id: id.clone(),
                column_id: m.column_id,
                github_status_name: m.github_status_name,
                github_state: m.github_state,
                status_label: m.status_label,
                github_field_option_id: m.github_field_option_id.filter(|s| !s.trim().is_empty()),
            })
            .collect();

        sync::save_column_mappings(&conn, &id, &mappings_to_save).map_err(|e| e.to_string())?;

        Ok(integration)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn disconnect_project_github(
    db: State<'_, Database>,
    project_id: String,
) -> Result<(), String> {
    let db = db.inner().clone();
    tokio::task::spawn_blocking(move || {
        let conn = db.writer.lock().map_err(|e| e.to_string())?;
        sync::delete_integration(&conn, &project_id).map_err(|e| e.to_string())?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn sync_project_github(
    db: State<'_, Database>,
    project_id: String,
) -> Result<GitHubSyncSummary, String> {
    let settings = settings::load_settings();
    sync::sync_project(db.inner(), &project_id, &settings).await
}

#[tauri::command]
pub async fn get_project_github_links(
    db: State<'_, Database>,
    project_id: String,
) -> Result<Vec<GitHubTaskLink>, String> {
    let db = db.inner().clone();
    tokio::task::spawn_blocking(move || {
        let conn = db.writer.lock().map_err(|e| e.to_string())?;
        sync::get_project_task_links(&conn, &project_id).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_github_conflicts(
    db: State<'_, Database>,
    project_id: String,
) -> Result<Vec<GitHubConflictDetail>, String> {
    let settings = settings::load_settings();
    sync::get_project_conflicts(db.inner(), &project_id, &settings).await
}

#[tauri::command]
pub async fn resolve_github_conflict(
    db: State<'_, Database>,
    task_id: String,
    resolution: String,
) -> Result<(), String> {
    let settings = settings::load_settings();
    sync::resolve_task_conflict(db.inner(), &task_id, &resolution, &settings).await
}

pub fn validate_external_http_url(url: &str) -> Result<&str, String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("Dozwolone są wyłącznie adresy http:// lub https://".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || matches!(c, '"' | '\'' | '`' | ' ' | '|' | '&' | ';')) {
        return Err("Nieprawidłowe znaki w adresie URL".to_string());
    }
    Ok(trimmed)
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let safe_url = validate_external_http_url(&url)?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", safe_url])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(safe_url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(safe_url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_external_http_url;

    #[test]
    fn test_validate_external_http_url_blocks_shell_injection() {
        assert!(validate_external_http_url("https://github.com/ItlumNaimad/Noven/issues/1").is_ok());
        assert!(validate_external_http_url("javascript:alert(1)").is_err());
        assert!(validate_external_http_url("https://github.com/a\" & calc").is_err());
        assert!(validate_external_http_url("file:///C:/Windows/win.ini").is_err());
    }
}

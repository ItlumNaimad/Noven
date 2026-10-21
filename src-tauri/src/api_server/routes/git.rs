use axum::{
    extract::{Path, Query, State},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use std::path::{Path as FsPath, PathBuf};
use crate::api_server::error::ApiError;
use crate::api_server::routes::AppState;
use crate::db::connection::Database;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/projects/:pid/vault/sync", post(sync_vault))
        .route("/api/git/status", get(git_status_handler))
        .route("/api/git/commit", post(git_commit_handler))
}

/// Bezpieczna walidacja ścieżki repozytorium Git (SEC-03)
/// Zapobiega manipulacji repozytoriami spoza zarejestrowanych projektów Noven
fn validate_git_path(db: &Database, path_str: &str) -> Result<PathBuf, ApiError> {
    let target = FsPath::new(path_str);
    let target_canon = target.canonicalize().map_err(|e| {
        ApiError::BadRequest(format!("Nieprawidłowa ścieżka do repozytorium ({}): {}", path_str, e))
    })?;

    let projects = crate::services::ProjectService::list_projects(db)?;
    let mut allowed = false;

    for p in projects {
        if let Some(ref p_dir) = p.project_dir {
            if let Ok(p_canon) = FsPath::new(p_dir).canonicalize() {
                if target_canon.starts_with(&p_canon) {
                    allowed = true;
                    break;
                }
            }
        }
    }

    if allowed {
        Ok(target_canon)
    } else {
        Err(ApiError::Forbidden(
            "Ścieżka repozytorium Git musi znajdować się wewnątrz katalogu zarejestrowanego projektu Noven (SEC-03)".to_string(),
        ))
    }
}

async fn sync_vault(
    State(state): State<AppState>,
    Path(pid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let result = crate::sync::vault::sync_project_vault(&state.db, &pid)
        .map_err(|e| ApiError::Internal(e))?;
    Ok(Json(result))
}

#[derive(Deserialize)]
pub struct GitQuery {
    pub path: String,
}

async fn git_status_handler(
    State(state): State<AppState>,
    Query(query): Query<GitQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let safe_path = validate_git_path(&state.db, &query.path)?;
    let status = crate::git::git_status(&safe_path).map_err(|e| ApiError::Internal(e))?;
    Ok(Json(status))
}

#[derive(Deserialize)]
pub struct GitCommitPayload {
    pub path: String,
    pub message: String,
}

async fn git_commit_handler(
    State(state): State<AppState>,
    Json(payload): Json<GitCommitPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let safe_path = validate_git_path(&state.db, &payload.path)?;
    let res = crate::git::git_commit(&safe_path, &payload.message)
        .map_err(|e| ApiError::Internal(e))?;
    Ok(Json(serde_json::json!({ "success": true, "output": res })))
}

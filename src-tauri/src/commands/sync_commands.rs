use std::path::PathBuf;
use tauri::State;
use crate::db::connection::Database;
use crate::sync::vault::{self, VaultSyncResult};
use crate::git::{self, GitStatusInfo, GitCommitInfo};

#[tauri::command]
pub async fn sync_project_vault(db: State<'_, Database>, project_id: String) -> Result<VaultSyncResult, String> {
    let db = db.inner().clone();
    tokio::task::spawn_blocking(move || {
        vault::sync_project_vault(&db, &project_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn export_project_vault(db: State<'_, Database>, project_id: String, vault_dir: String) -> Result<VaultSyncResult, String> {
    let db = db.inner().clone();
    tokio::task::spawn_blocking(move || {
        vault::export_project_to_vault(&db, &project_id, &vault_dir)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn import_project_vault(db: State<'_, Database>, project_id: String, vault_dir: String) -> Result<VaultSyncResult, String> {
    let db = db.inner().clone();
    tokio::task::spawn_blocking(move || {
        vault::import_vault_to_project(&db, &project_id, &vault_dir)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_git_status(path: String) -> Result<GitStatusInfo, String> {
    tokio::task::spawn_blocking(move || {
        let p = PathBuf::from(path);
        git::git_status(&p)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_init_repo(path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let p = PathBuf::from(path);
        git::git_init(&p)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_commit_changes(path: String, message: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let p = PathBuf::from(path);
        git::git_commit(&p, &message)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_push_repo(path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let p = PathBuf::from(path);
        git::git_push(&p)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_pull_repo(path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let p = PathBuf::from(path);
        git::git_pull(&p)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_get_log(path: String, limit: Option<usize>) -> Result<Vec<GitCommitInfo>, String> {
    tokio::task::spawn_blocking(move || {
        let p = PathBuf::from(path);
        git::git_log(&p, limit.unwrap_or(10))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_github_desktop(path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let p = PathBuf::from(path);
        git::open_in_github_desktop(&p)
    })
    .await
    .map_err(|e| e.to_string())?
}

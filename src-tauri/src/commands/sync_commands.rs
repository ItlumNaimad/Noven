use std::path::Path;
use tauri::State;
use crate::db::connection::Database;
use crate::sync::vault::{self, VaultSyncResult};
use crate::git::{self, GitStatusInfo, GitCommitInfo};

#[tauri::command]
pub fn sync_project_vault(db: State<'_, Database>, project_id: String) -> Result<VaultSyncResult, String> {
    vault::sync_project_vault(&db, &project_id)
}

#[tauri::command]
pub fn export_project_vault(db: State<'_, Database>, project_id: String, vault_dir: String) -> Result<VaultSyncResult, String> {
    vault::export_project_to_vault(&db, &project_id, &vault_dir)
}

#[tauri::command]
pub fn import_project_vault(db: State<'_, Database>, project_id: String, vault_dir: String) -> Result<VaultSyncResult, String> {
    vault::import_vault_to_project(&db, &project_id, &vault_dir)
}

#[tauri::command]
pub fn get_git_status(path: String) -> Result<GitStatusInfo, String> {
    git::git_status(Path::new(&path))
}

#[tauri::command]
pub fn git_init_repo(path: String) -> Result<String, String> {
    git::git_init(Path::new(&path))
}

#[tauri::command]
pub fn git_commit_changes(path: String, message: String) -> Result<String, String> {
    git::git_commit(Path::new(&path), &message)
}

#[tauri::command]
pub fn git_push_repo(path: String) -> Result<String, String> {
    git::git_push(Path::new(&path))
}

#[tauri::command]
pub fn git_pull_repo(path: String) -> Result<String, String> {
    git::git_pull(Path::new(&path))
}

#[tauri::command]
pub fn git_get_log(path: String, limit: Option<usize>) -> Result<Vec<GitCommitInfo>, String> {
    git::git_log(Path::new(&path), limit.unwrap_or(10))
}

#[tauri::command]
pub fn open_github_desktop(path: String) -> Result<(), String> {
    git::open_in_github_desktop(Path::new(&path))
}

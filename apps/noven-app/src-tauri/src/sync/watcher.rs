use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;
use tauri::Emitter;
use crate::db::connection::Database;
use crate::db::projects;
use crate::sync::vault;

/// Przechowuje ostatnio znane czasy modyfikacji plików dla każdego projektu
pub struct VaultWatcherState {
    last_known_mtimes: Mutex<HashMap<String, HashMap<PathBuf, SystemTime>>>,
}

impl VaultWatcherState {
    pub fn new() -> Self {
        Self {
            last_known_mtimes: Mutex::new(HashMap::new()),
        }
    }
}

impl Default for VaultWatcherState {
    fn default() -> Self {
        Self::new()
    }
}

/// Skanuje pliki w katalogu Vault i zwraca mapę ich ścieżek oraz czasów ostatniej modyfikacji
fn scan_vault_mtimes(vault_dir: &Path) -> HashMap<PathBuf, SystemTime> {
    let mut mtimes = HashMap::new();

    let meta_files = [
        vault_dir.join(".noven").join("tasks.json"),
        vault_dir.join(".noven").join("sprints.json"),
        vault_dir.join(".noven").join("project.json"),
        vault_dir.join(".noven").join("columns.json"),
        vault_dir.join(".noven").join("notes_index.json"),
    ];

    for file in &meta_files {
        if file.exists() {
            if let Ok(meta) = fs::metadata(file) {
                if let Ok(mtime) = meta.modified() {
                    mtimes.insert(file.clone(), mtime);
                }
            }
        }
    }

    let notes_dir = vault_dir.join("notes");
    if notes_dir.exists() {
        if let Ok(entries) = fs::read_dir(&notes_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() && path.extension().and_then(|s| s.to_str()) == Some("nvt") {
                    if let Ok(meta) = fs::metadata(&path) {
                        if let Ok(mtime) = meta.modified() {
                            mtimes.insert(path, mtime);
                        }
                    }
                }
            }
        }
    }

    mtimes
}

/// Uruchamia asynchroniczny proces watchera w tle, który co 2 sekundy weryfikuje zmiany na dysku
pub fn start_vault_watcher(app_handle: tauri::AppHandle, db: Database) {
    let state = Arc::new(VaultWatcherState::new());

    let _ = std::thread::Builder::new()
        .name("vault-watcher".to_string())
        .spawn(move || {
            loop {
                std::thread::sleep(std::time::Duration::from_secs(2));

                let projects_list = match projects::list_projects(&db) {
                    Ok(p) => p,
                    Err(_) => continue,
                };

                for project in projects_list {
                    let vault_dir_str = match &project.project_dir {
                        Some(dir) if !dir.trim().is_empty() => dir.clone(),
                        _ => continue,
                    };

                    let vault_path = PathBuf::from(&vault_dir_str);
                    if !vault_path.exists() {
                        continue;
                    }

                    let current_mtimes = scan_vault_mtimes(&vault_path);

                    let mut guard = state.last_known_mtimes.lock().unwrap();
                    let project_mtimes = guard.entry(project.id.clone()).or_default();

                    // Sprawdzamy czy któreś pliki uległy modyfikacji od ostatniego cyklu
                    let mut has_changes = false;

                    if !project_mtimes.is_empty() {
                        let sync_hashes_path = vault_path.join(".noven").join("sync_hashes.json");
                        let sync_hashes: HashMap<String, String> = if sync_hashes_path.exists() {
                            fs::read_to_string(&sync_hashes_path)
                                .ok()
                                .and_then(|s| serde_json::from_str(&s).ok())
                                .unwrap_or_default()
                        } else {
                            HashMap::new()
                        };

                        for (path, mtime) in &current_mtimes {
                            let is_candidate = match project_mtimes.get(path) {
                                Some(last_mtime) if mtime > last_mtime => true,
                                None => true,
                                _ => false,
                            };

                            if is_candidate {
                                // Sprawdź czy treść pliku faktycznie różni się od ostatniego znanego hasha eksportu/importu
                                if let Ok(rel) = path.strip_prefix(&vault_path) {
                                    let rel_str = rel.to_string_lossy().replace('\\', "/");
                                    if let Ok(bytes) = fs::read(path) {
                                        let cur_hash = format!("{:x}", md5::compute(&bytes));
                                        if sync_hashes.get(&rel_str) == Some(&cur_hash) {
                                            // Plik ma ten sam hash co nasz zapis z aplikacji -> ignoruj echo
                                            continue;
                                        }
                                    }
                                }
                                has_changes = true;
                                break;
                            }
                        }
                    }

                    // Zaktualizuj zapamiętane mtimes
                    *project_mtimes = current_mtimes;

                    // Jeśli wykryto zewnętrzne zmiany, importujemy je i emitujemy event do frontendu
                    if has_changes {
                        log::info!("Wykryto zewnętrzne modyfikacje w katalogu Vault projektu {}: {}", project.id, vault_dir_str);

                        let import_result = vault::import_vault_to_project(&db, &project.id, &vault_dir_str);
                        if let Ok(res) = import_result {
                            let _ = app_handle.emit("vault-changed", serde_json::json!({
                                "projectId": project.id,
                                "tasksSynced": res.tasks_synced,
                                "notesSynced": res.notes_synced,
                                "timestamp": res.timestamp,
                            }));
                        }
                    }
                }
            }
        });
}

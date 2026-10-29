use std::fs;
use std::path::{Path, PathBuf};
use serde::{Deserialize, Serialize};
use crate::db::connection::Database;
use crate::db::models::{Task, Sprint};
use crate::db::{projects, tasks, sprints, columns, notes};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultSyncResult {
    pub success: bool,
    pub tasks_synced: usize,
    pub notes_synced: usize,
    pub sprints_synced: usize,
    pub vault_path: String,
    pub timestamp: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoteFileMeta {
    pub id: String,
    pub title: String,
    pub filename: String,
    pub updated_at: String,
}

fn sanitize_filename(name: &str) -> String {
    let invalid_chars = ['\\', '/', ':', '*', '?', '"', '<', '>', '|'];
    let sanitized: String = name
        .chars()
        .map(|c| if invalid_chars.contains(&c) { '-' } else { c })
        .collect();
    let trimmed = sanitized.trim();
    if trimmed.is_empty() {
        "note".to_string()
    } else {
        trimmed.to_string()
    }
}

fn write_atomic(path: &Path, content: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp_path = path.with_extension("tmp");
    fs::write(&tmp_path, content)?;
    fs::rename(tmp_path, path)?;
    Ok(())
}

pub fn refresh_sync_hashes(base_path: &Path) -> Result<(), String> {
    let noven_meta_dir = base_path.join(".noven");
    let notes_dir = base_path.join("notes");
    let mut sync_hashes: std::collections::HashMap<String, String> = std::collections::HashMap::new();

    let meta_files = ["project.json", "columns.json", "tasks.json", "sprints.json", "notes_index.json"];
    for mf in meta_files {
        let p = noven_meta_dir.join(mf);
        if p.exists() {
            if let Ok(bytes) = fs::read(&p) {
                sync_hashes.insert(format!(".noven/{}", mf), format!("{:x}", md5::compute(&bytes)));
            }
        }
    }

    if notes_dir.exists() {
        if let Ok(entries) = fs::read_dir(&notes_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_file() && p.extension().and_then(|s| s.to_str()) == Some("nvt") {
                    if let Some(fname) = p.file_name().and_then(|s| s.to_str()) {
                        if let Ok(bytes) = fs::read(&p) {
                            sync_hashes.insert(format!("notes/{}", fname), format!("{:x}", md5::compute(&bytes)));
                        }
                    }
                }
            }
        }
    }

    let hashes_json = serde_json::to_string_pretty(&sync_hashes).map_err(|e| e.to_string())?;
    write_atomic(&noven_meta_dir.join("sync_hashes.json"), &hashes_json)
        .map_err(|e| format!("Błąd zapisu sync_hashes.json: {}", e))?;
    Ok(())
}

/// Eksportuje pełny stan projektu (projekt, kolumny, zadania, sprinty, notatki) do czytelnych plików w katalogu Vault.
pub fn export_project_to_vault(db: &Database, project_id: &str, vault_dir: &str) -> Result<VaultSyncResult, String> {
    let base_path = PathBuf::from(vault_dir);
    if !base_path.exists() {
        fs::create_dir_all(&base_path).map_err(|e| format!("Nie udało się utworzyć folderu projektu: {}", e))?;
    }

    let noven_meta_dir = base_path.join(".noven");
    fs::create_dir_all(&noven_meta_dir).map_err(|e| format!("Nie udało się utworzyć folderu .noven: {}", e))?;

    let notes_dir = base_path.join("notes");
    fs::create_dir_all(&notes_dir).map_err(|e| format!("Nie udało się utworzyć folderu notes: {}", e))?;

    // 1. Projekt
    let project = projects::get_project(db, project_id).map_err(|e| e.to_string())?;
    let project_json = serde_json::to_string_pretty(&project).map_err(|e| e.to_string())?;
    write_atomic(&noven_meta_dir.join("project.json"), &project_json)
        .map_err(|e| format!("Błąd zapisu project.json: {}", e))?;

    // 2. Kolumny
    let project_columns = columns::list_columns(db, project_id).map_err(|e| e.to_string())?;
    let columns_json = serde_json::to_string_pretty(&project_columns).map_err(|e| e.to_string())?;
    write_atomic(&noven_meta_dir.join("columns.json"), &columns_json)
        .map_err(|e| format!("Błąd zapisu columns.json: {}", e))?;

    // 3. Zadania (JSON czytelny dla ludzi i Git diffów)
    let project_tasks = tasks::list_tasks(db, project_id).map_err(|e| e.to_string())?;
    let tasks_json = serde_json::to_string_pretty(&project_tasks).map_err(|e| e.to_string())?;
    write_atomic(&noven_meta_dir.join("tasks.json"), &tasks_json)
        .map_err(|e| format!("Błąd zapisu tasks.json: {}", e))?;

    // 4. Sprinty
    let project_sprints = sprints::list_sprints(db, project_id).map_err(|e| e.to_string())?;
    let sprints_json = serde_json::to_string_pretty(&project_sprints).map_err(|e| e.to_string())?;
    write_atomic(&noven_meta_dir.join("sprints.json"), &sprints_json)
        .map_err(|e| format!("Błąd zapisu sprints.json: {}", e))?;

    let mut sync_hashes: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    sync_hashes.insert(".noven/project.json".to_string(), format!("{:x}", md5::compute(project_json.as_bytes())));
    sync_hashes.insert(".noven/columns.json".to_string(), format!("{:x}", md5::compute(columns_json.as_bytes())));
    sync_hashes.insert(".noven/tasks.json".to_string(), format!("{:x}", md5::compute(tasks_json.as_bytes())));
    sync_hashes.insert(".noven/sprints.json".to_string(), format!("{:x}", md5::compute(sprints_json.as_bytes())));

    // 5. Notatki (.nvt)
    let project_notes = {
        let conn = db.writer.lock().map_err(|e| e.to_string())?;
        notes::list_notes(&conn, project_id).map_err(|e| e.to_string())?
    };

    let mut notes_meta: Vec<NoteFileMeta> = Vec::new();
    let mut used_filenames: std::collections::HashSet<String> = std::collections::HashSet::new();

    for note in &project_notes {
        let safe_name = sanitize_filename(&note.title);
        let mut filename = format!("{}.nvt", safe_name);
        if used_filenames.contains(&filename) {
            let id8 = match note.id.char_indices().nth(8) {
                Some((idx, _)) => &note.id[..idx],
                None => &note.id,
            };
            filename = format!("{}--{}.nvt", safe_name, id8);
        }
        used_filenames.insert(filename.clone());

        let note_path = notes_dir.join(&filename);

        write_atomic(&note_path, &note.content)
            .map_err(|e| format!("Błąd zapisu notatki {}: {}", filename, e))?;

        sync_hashes.insert(format!("notes/{}", filename), format!("{:x}", md5::compute(note.content.as_bytes())));

        notes_meta.push(NoteFileMeta {
            id: note.id.clone(),
            title: note.title.clone(),
            filename,
            updated_at: note.updated_at.clone(),
        });
    }

    let notes_meta_json = serde_json::to_string_pretty(&notes_meta).map_err(|e| e.to_string())?;
    write_atomic(&noven_meta_dir.join("notes_index.json"), &notes_meta_json)
        .map_err(|e| format!("Błąd zapisu notes_index.json: {}", e))?;

    sync_hashes.insert(".noven/notes_index.json".to_string(), format!("{:x}", md5::compute(notes_meta_json.as_bytes())));

    // Zapisz sumy kontrolne sync_hashes.json dla watchera (zapobiega pętlom echo-import)
    let sync_hashes_json = serde_json::to_string_pretty(&sync_hashes).map_err(|e| e.to_string())?;
    write_atomic(&noven_meta_dir.join("sync_hashes.json"), &sync_hashes_json)
        .map_err(|e| format!("Błąd zapisu sync_hashes.json: {}", e))?;

    // 6. Plik README.md jeśli nie istnieje
    let readme_path = base_path.join("README.md");
    if !readme_path.exists() {
        let readme_content = format!(
            "# {}\n\n{}\n\n---\n*Projekt zarządzany przez Noven (Task & Knowledge Workspace)*\n*Pliki zadań i sprintów znajdują się w katalogu `.noven/`, a dokumenty i notatki w katalogu `notes/`.*\n",
            project.name,
            project.short_desc
        );
        let _ = fs::write(&readme_path, readme_content);
    }

    // 7. Plik .gitignore jeśli nie istnieje
    let gitignore_path = base_path.join(".gitignore");
    if !gitignore_path.exists() {
        let gitignore_content = "*.tmp\n.DS_Store\nThumbs.db\n";
        let _ = fs::write(&gitignore_path, gitignore_content);
    }

    Ok(VaultSyncResult {
        success: true,
        tasks_synced: project_tasks.len(),
        notes_synced: project_notes.len(),
        sprints_synced: project_sprints.len(),
        vault_path: vault_dir.to_string(),
        timestamp: chrono::Utc::now().to_rfc3339(),
        message: format!("Pomyślnie wyeksportowano stan projektu do katalogu {}", vault_dir),
    })
}

/// Importuje zmiany z katalogu Vault (np. po `git pull` lub synchronizacji Dropbox) z powrotem do bazy SQLite.
pub fn import_vault_to_project(db: &Database, project_id: &str, vault_dir: &str) -> Result<VaultSyncResult, String> {
    let base_path = PathBuf::from(vault_dir);
    if !base_path.exists() {
        return Err(format!("Katalog Vault nie istnieje: {}", vault_dir));
    }

    let noven_meta_dir = base_path.join(".noven");
    let notes_dir = base_path.join("notes");

    // 1. Sprawdź tasks.json
    let mut tasks_imported = 0;
    let tasks_file = noven_meta_dir.join("tasks.json");
    if tasks_file.exists() {
        let content = fs::read_to_string(&tasks_file).map_err(|e| e.to_string())?;
        if let Ok(file_tasks) = serde_json::from_str::<Vec<Task>>(&content) {
            let existing_tasks = tasks::list_tasks(db, project_id).unwrap_or_default();
            let existing_ids: std::collections::HashSet<String> = existing_tasks.into_iter().map(|t| t.id).collect();

            for task in file_tasks {
                if existing_ids.contains(&task.id) {
                    let _ = tasks::update_task(db, task);
                } else {
                    let _ = tasks::create_task(db, task);
                }
                tasks_imported += 1;
            }
        }
    }

    // 2. Sprawdź sprints.json
    let mut sprints_imported = 0;
    let sprints_file = noven_meta_dir.join("sprints.json");
    if sprints_file.exists() {
        let content = fs::read_to_string(&sprints_file).map_err(|e| e.to_string())?;
        if let Ok(file_sprints) = serde_json::from_str::<Vec<Sprint>>(&content) {
            let existing_sprints = sprints::list_sprints(db, project_id).unwrap_or_default();
            let existing_ids: std::collections::HashSet<String> = existing_sprints.into_iter().map(|s| s.id).collect();

            for sprint in file_sprints {
                if !existing_ids.contains(&sprint.id) {
                    let _ = sprints::create_sprint(db, sprint);
                }
                sprints_imported += 1;
            }
        }
    }

    // 3. Sprawdź notatki z katalogu notes/ oraz notes_index.json
    let mut notes_imported = 0;
    let notes_index_file = noven_meta_dir.join("notes_index.json");
    let mut meta_map: std::collections::HashMap<String, NoteFileMeta> = std::collections::HashMap::new();

    if notes_index_file.exists() {
        if let Ok(content) = fs::read_to_string(&notes_index_file) {
            if let Ok(meta_list) = serde_json::from_str::<Vec<NoteFileMeta>>(&content) {
                for m in meta_list {
                    meta_map.insert(m.filename.clone(), m);
                }
            }
        }
    }

    if notes_dir.exists() {
        if let Ok(entries) = fs::read_dir(&notes_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() && path.extension().and_then(|s| s.to_str()) == Some("nvt") {
                    let filename = path.file_name().and_then(|s| s.to_str()).unwrap_or_default().to_string();
                    let file_stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or_default().to_string();
                    if let Ok(content) = fs::read_to_string(&path) {
                        let (note_id, title) = if let Some(meta) = meta_map.get(&filename) {
                            (meta.id.clone(), meta.title.clone())
                        } else {
                            // Jeśli plik ma format slug--id8
                            let parsed_title = if let Some((slug, _id8)) = file_stem.rsplit_once("--") {
                                slug.replace('-', " ")
                            } else {
                                file_stem.clone()
                            };
                            (uuid::Uuid::new_v4().to_string(), parsed_title)
                        };

                        // Zaktualizuj lub utwórz notatkę
                        let conn = db.writer.lock().map_err(|e| e.to_string())?;
                        let existing = notes::get_note(&conn, &note_id);
                        if let Ok(note) = existing {
                            if note.content != content || note.title != title {
                                let _ = notes::update_note(&conn, &note_id, Some(&title), Some(&content));
                            }
                        } else {
                            let _ = notes::create_note(&conn, project_id, &title, &content);
                        }
                        notes_imported += 1;
                    }
                }
            }
        }
    }

    // Odśwież sumy kontrolne sync_hashes.json po imporcie
    let _ = refresh_sync_hashes(&base_path);

    Ok(VaultSyncResult {
        success: true,
        tasks_synced: tasks_imported,
        notes_synced: notes_imported,
        sprints_synced: sprints_imported,
        vault_path: vault_dir.to_string(),
        timestamp: chrono::Utc::now().to_rfc3339(),
        message: format!("Pomyślnie zaimportowano stan z katalogu {}", vault_dir),
    })
}

/// Wykonuje pełną synchronizację dwukierunkową (import nowości z dysku, następnie odświeżenie plików w Vault).
pub fn sync_project_vault(db: &Database, project_id: &str) -> Result<VaultSyncResult, String> {
    let project = projects::get_project(db, project_id).map_err(|e| e.to_string())?;
    let vault_dir = match project.project_dir {
        Some(dir) if !dir.trim().is_empty() => dir,
        _ => return Err("Projekt nie ma skonfigurowanego katalogu Vault na dysku".to_string()),
    };

    // Najpierw importujemy zewnętrzne zmiany (jeśli pliki na dysku zostały zmodyfikowane)
    let _ = import_vault_to_project(db, project_id, &vault_dir);

    // Następnie zapisujemy pełny, spójny stan z bazy do czytelnych plików
    export_project_to_vault(db, project_id, &vault_dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use crate::db::models::Project;

    #[test]
    fn test_vault_export_and_import_cycle() {
        let db = Database::new_in_memory().unwrap();
        let temp_dir = std::env::temp_dir().join(format!("noven_test_vault_{}", uuid::Uuid::new_v4()));
        let vault_str = temp_dir.to_str().unwrap().to_string();

        let proj = Project {
            id: "vault-proj-1".to_string(),
            name: "Test Vault Project".to_string(),
            short_desc: "Opis testowy".to_string(),
            icon_path: None,
            color: "#6366f1".to_string(),
            detailed_doc: None,
            has_sprints: true,
            created_at: chrono::Utc::now().to_rfc3339(),
            updated_at: chrono::Utc::now().to_rfc3339(),
            last_opened_at: None,
            sort_order: 0,
            is_archived: false,
            cover_image: None,
            project_dir: Some(vault_str.clone()),
            target_date: None,
        };
        projects::create_project(&db, proj).unwrap();
        columns::create_default_columns(&db, "vault-proj-1").unwrap();
        let cols = columns::list_columns(&db, "vault-proj-1").unwrap();

        let task = Task {
            id: "task-vault-1".to_string(),
            short_id: Some("t001".to_string()),
            project_id: "vault-proj-1".to_string(),
            column_id: cols[0].id.clone(),
            sprint_id: None,
            title: "Przetestować Vault".to_string(),
            description: "Opis zadania w Vault".to_string(),
            priority: crate::db::models::Priority::High,
            sort_order: 0,
            created_at: chrono::Utc::now().to_rfc3339(),
            updated_at: chrono::Utc::now().to_rfc3339(),
            completed_at: None,
            due_date: None,
            estimated_hours: Some(3.5),
            actual_hours: None,
            is_active: false,
            nvt_source_id: None,
            nvt_checkbox_id: None,
            source: "test".to_string(),
            sync_status: "synced".to_string(),
            assignee_id: None,
            scheduled_date: None,
        };
        tasks::create_task(&db, task).unwrap();

        {
            let conn = db.writer.lock().unwrap();
            let _ = notes::create_note(&conn, "vault-proj-1", "Dokumentacja", "# Witaj w Vault\nTo jest testowa notatka.");
        }

        // Test export
        let res = export_project_to_vault(&db, "vault-proj-1", &vault_str).expect("Eksport do Vault powinien się powieść");
        assert!(res.success);
        assert_eq!(res.tasks_synced, 1);
        assert_eq!(res.notes_synced, 1);

        // Sprawdź czy pliki fizycznie istnieją
        assert!(temp_dir.join(".noven").join("project.json").exists());
        assert!(temp_dir.join(".noven").join("tasks.json").exists());
        assert!(temp_dir.join(".noven").join("columns.json").exists());
        assert!(temp_dir.join("notes").join("Dokumentacja.nvt").exists());
        assert!(temp_dir.join("README.md").exists());

        // Test import z nowym zadaniem dodanym w pliku tasks.json
        let tasks_file = temp_dir.join(".noven").join("tasks.json");
        let content = fs::read_to_string(&tasks_file).unwrap();
        let mut loaded_tasks: Vec<Task> = serde_json::from_str(&content).unwrap();
        let mut new_task = loaded_tasks[0].clone();
        new_task.id = "task-vault-2".to_string();
        new_task.title = "Zadanie z pliku JSON".to_string();
        loaded_tasks.push(new_task);
        fs::write(&tasks_file, serde_json::to_string_pretty(&loaded_tasks).unwrap()).unwrap();

        let import_res = import_vault_to_project(&db, "vault-proj-1", &vault_str).expect("Import z Vault powinien się powieść");
        assert!(import_res.success);

        let final_tasks = tasks::list_tasks(&db, "vault-proj-1").unwrap();
        assert_eq!(final_tasks.len(), 2);
        assert!(final_tasks.iter().any(|t| t.title == "Zadanie z pliku JSON"));

        // Sprzątanie po teście
        let _ = fs::remove_dir_all(&temp_dir);
    }
}

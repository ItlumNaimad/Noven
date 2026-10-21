use super::models::Note;
use rusqlite::params;
use std::sync::MutexGuard;

pub fn list_notes(db: &MutexGuard<rusqlite::Connection>, project_id: &str) -> Result<Vec<Note>, rusqlite::Error> {
    let mut stmt = db.prepare(
        "SELECT id, project_id, title, content, content_hash, created_at, updated_at, folder, file_path 
         FROM notes 
         WHERE project_id = ? 
         ORDER BY updated_at DESC"
    )?;

    let notes = stmt.query_map(params![project_id], |row| {
        Ok(Note {
            id: row.get(0)?,
            project_id: row.get(1)?,
            title: row.get(2)?,
            content: row.get(3)?,
            content_hash: row.get(4)?,
            created_at: row.get(5)?,
            updated_at: row.get(6)?,
            folder: row.get(7).unwrap_or(None),
            file_path: row.get(8).unwrap_or(None),
        })
    })?;

    let mut result = Vec::new();
    for note in notes {
        result.push(note?);
    }
    Ok(result)
}

pub fn list_all_notes(db: &MutexGuard<rusqlite::Connection>, limit: u32) -> Result<Vec<Note>, rusqlite::Error> {
    let mut stmt = db.prepare(
        "SELECT id, project_id, title, content, content_hash, created_at, updated_at, folder, file_path 
         FROM notes 
         ORDER BY updated_at DESC LIMIT ?"
    )?;

    let notes = stmt.query_map(params![limit], |row| {
        Ok(Note {
            id: row.get(0)?,
            project_id: row.get(1)?,
            title: row.get(2)?,
            content: row.get(3)?,
            content_hash: row.get(4)?,
            created_at: row.get(5)?,
            updated_at: row.get(6)?,
            folder: row.get(7).unwrap_or(None),
            file_path: row.get(8).unwrap_or(None),
        })
    })?;

    let mut result = Vec::new();
    for note in notes {
        result.push(note?);
    }
    Ok(result)
}

pub fn get_note(db: &MutexGuard<rusqlite::Connection>, note_id: &str) -> Result<Note, rusqlite::Error> {
    db.query_row(
        "SELECT id, project_id, title, content, content_hash, created_at, updated_at, folder, file_path 
         FROM notes 
         WHERE id = ?",
        params![note_id],
        |row| {
            Ok(Note {
                id: row.get(0)?,
                project_id: row.get(1)?,
                title: row.get(2)?,
                content: row.get(3)?,
                content_hash: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                folder: row.get(7).unwrap_or(None),
                file_path: row.get(8).unwrap_or(None),
            })
        },
    )
}

pub fn create_note_with_folder(
    db: &MutexGuard<rusqlite::Connection>,
    project_id: &str,
    title: &str,
    content: &str,
    folder: Option<&str>,
) -> Result<Note, rusqlite::Error> {
    let id = uuid::Uuid::new_v4().to_string();
    
    // Automatycznie utwórz powiązane taski dla nowych adnotacji @task{...} bez ID
    let processed_content = sync_new_tasks_from_content(db, project_id, &id, content);
    let hash = format!("{:x}", md5::compute(&processed_content));
    let folder_val = folder.unwrap_or("");

    db.execute(
        "INSERT INTO notes (id, project_id, title, content, content_hash, created_at, updated_at, folder)
         VALUES (?1, ?2, ?3, ?4, ?5, datetime('now'), datetime('now'), ?6)",
        params![id, project_id, title, processed_content, hash, folder_val],
    )?;

    sync_note_links_from_content(db, project_id, &id, &processed_content);

    get_note(db, &id)
}

pub fn create_note(
    db: &MutexGuard<rusqlite::Connection>,
    project_id: &str,
    title: &str,
    content: &str,
) -> Result<Note, rusqlite::Error> {
    create_note_with_folder(db, project_id, title, content, None)
}

pub fn update_note_full(
    db: &MutexGuard<rusqlite::Connection>,
    note_id: &str,
    title: Option<&str>,
    content: Option<&str>,
    folder: Option<&str>,
) -> Result<Note, rusqlite::Error> {
    let project_id: String = db.query_row(
        "SELECT project_id FROM notes WHERE id = ?1",
        [note_id],
        |row| row.get(0),
    )?;

    if let Some(t) = title {
        db.execute(
            "UPDATE notes SET title = ?1, updated_at = datetime('now') WHERE id = ?2",
            params![t, note_id],
        )?;
    }

    if let Some(f) = folder {
        db.execute(
            "UPDATE notes SET folder = ?1, updated_at = datetime('now') WHERE id = ?2",
            params![f, note_id],
        )?;
    }

    if let Some(c) = content {
        let processed_content = sync_new_tasks_from_content(db, &project_id, note_id, c);
        sync_existing_tasks_from_content(db, &project_id, &processed_content);
        let hash = format!("{:x}", md5::compute(&processed_content));
        db.execute(
            "UPDATE notes SET content = ?1, content_hash = ?2, updated_at = datetime('now') WHERE id = ?3",
            params![processed_content, hash, note_id],
        )?;
        sync_note_links_from_content(db, &project_id, note_id, &processed_content);
    }

    get_note(db, note_id)
}

pub fn update_note(
    db: &MutexGuard<rusqlite::Connection>,
    note_id: &str,
    title: Option<&str>,
    content: Option<&str>,
) -> Result<Note, rusqlite::Error> {
    update_note_full(db, note_id, title, content, None)
}

pub fn update_note_folder(
    db: &MutexGuard<rusqlite::Connection>,
    note_id: &str,
    folder: Option<&str>,
) -> Result<Note, rusqlite::Error> {
    let folder_val = folder.unwrap_or("");
    db.execute(
        "UPDATE notes SET folder = ?1, updated_at = datetime('now') WHERE id = ?2",
        params![folder_val, note_id],
    )?;
    get_note(db, note_id)
}

pub fn list_folders(
    db: &MutexGuard<rusqlite::Connection>,
    project_id: &str,
) -> Result<Vec<String>, rusqlite::Error> {
    let mut stmt = db.prepare(
        "SELECT DISTINCT folder FROM notes 
         WHERE project_id = ? AND folder IS NOT NULL AND folder != '' 
         ORDER BY folder ASC"
    )?;
    let folders = stmt.query_map(params![project_id], |row| row.get(0))?;
    let mut res = Vec::new();
    for f in folders {
        res.push(f?);
    }
    Ok(res)
}

pub fn delete_note(db: &MutexGuard<rusqlite::Connection>, note_id: &str) -> Result<(), rusqlite::Error> {
    db.execute("DELETE FROM notes WHERE id = ?", params![note_id])?;
    Ok(())
}

/// Skanuje treść notatki w poszukiwaniu adnotacji `@task{...}` bez ID i tworzy wpisy w tabeli `tasks`
fn sync_new_tasks_from_content(
    db: &MutexGuard<rusqlite::Connection>,
    project_id: &str,
    note_id: &str,
    content: &str,
) -> String {
    let mut updated_lines = Vec::new();

    // Domyślna kolumna początkowa projektu
    let default_column_id: String = db.query_row(
        "SELECT id FROM kanban_columns WHERE project_id = ?1 ORDER BY is_start DESC, sort_order ASC LIMIT 1",
        [project_id],
        |row| row.get(0),
    ).unwrap_or_default();

    for line in content.lines() {
        if line.contains("@task{") && !line.contains("id=") {
            if let Some(pos) = line.find("@task{") {
                if let Some(end_brace) = line[pos..].find('}') {
                    let task_id = uuid::Uuid::new_v4().to_string();
                    let raw_params = &line[pos + 6..pos + end_brace];
                    
                    // Odczytaj tytuł zadania z treści linii przed @task
                    let prefix = &line[..pos];
                    let title = prefix
                        .trim_start()
                        .trim_start_matches("+[]")
                        .trim_start_matches("+[ ]")
                        .trim_start_matches("+[x]")
                        .trim_start_matches("+[/]")
                        .trim_start_matches("+[~]")
                        .trim_start_matches("- ")
                        .trim_start_matches("* ")
                        .trim();

                    // Sprawdź czy podano customową kolumnę w @task
                    let mut column_id = default_column_id.clone();
                    let mut priority = "none".to_string();

                    for part in raw_params.split(',') {
                        if let Some((k, v)) = part.trim().split_once('=') {
                            let key = k.trim().to_lowercase();
                            let val = v.trim().trim_matches('"').trim_matches('\'');
                            if key == "column" || key == "col" {
                                // Szukamy kolumny o danej nazwie
                                let col_res: Result<String, _> = db.query_row(
                                    "SELECT id FROM kanban_columns WHERE project_id = ?1 AND LOWER(name) = LOWER(?2) LIMIT 1",
                                    params![project_id, val],
                                    |row| row.get(0),
                                );
                                if let Ok(found_col_id) = col_res {
                                    column_id = found_col_id;
                                }
                            } else if key == "priority" || key == "prio" {
                                priority = val.to_lowercase();
                            }
                        }
                    }

                    // Wstawienie nowego zadania do SQLite
                    let now = chrono::Utc::now().to_rfc3339();
                    let is_done = line.starts_with("+[x]");
                    let completed_at = if is_done { Some(now.clone()) } else { None };

                    let short_id = task_id[0..4].to_lowercase();

                    let _ = db.execute(
                        "INSERT INTO tasks (
                            id, project_id, column_id, title, priority, sort_order,
                            created_at, updated_at, completed_at, is_active,
                            nvt_source_id, nvt_checkbox_id, source, sync_status, short_id
                        ) VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?6, ?7, 0, ?8, ?1, 'nvt_editor', 'synced', ?9)",
                        params![
                            task_id, project_id, column_id, title, priority,
                            now, completed_at, note_id, short_id
                        ],
                    );

                    // Podmiana @task{...} na zwięzłe @task{id=short_id, ...}
                    let new_task_tag = if raw_params.trim().is_empty() {
                        format!("@task{{id={short_id}}}")
                    } else {
                        format!("@task{{id={short_id}, {raw_params}}}")
                    };

                    let updated_line = format!("{}{}{}", &line[..pos], new_task_tag, &line[pos + end_brace + 1..]);
                    updated_lines.push(updated_line);
                    continue;
                }
            }
        }
        updated_lines.push(line.to_string());
    }

    updated_lines.join("\n")
}

/// Skanuje treść notatki i synchronizuje stan zadań w SQLite, gdy użytkownik zmienił checkbox `+[]` na `+[x]` lub odwrotnie
fn sync_existing_tasks_from_content(
    db: &MutexGuard<rusqlite::Connection>,
    project_id: &str,
    content: &str,
) {
    let done_col_res: Result<String, _> = db.query_row(
        "SELECT id FROM kanban_columns WHERE project_id = ?1 ORDER BY is_done DESC, sort_order DESC LIMIT 1",
        [project_id],
        |row| row.get(0),
    );
    let start_col_res: Result<String, _> = db.query_row(
        "SELECT id FROM kanban_columns WHERE project_id = ?1 ORDER BY is_start DESC, sort_order ASC LIMIT 1",
        [project_id],
        |row| row.get(0),
    );

    let (done_col, start_col) = match (done_col_res, start_col_res) {
        (Ok(d), Ok(s)) => (d, s),
        _ => return,
    };

    let now = chrono::Utc::now().to_rfc3339();

    for line in content.lines() {
        let trimmed = line.trim_start();
        if !trimmed.contains("@task{") || !trimmed.contains("id=") {
            continue;
        }

        let is_done_line = trimmed.starts_with("+[x]") || trimmed.starts_with("+[X]");
        let is_todo_line = trimmed.starts_with("+[]") || trimmed.starts_with("+[ ]");

        if !is_done_line && !is_todo_line {
            continue;
        }

        if let Some(pos) = trimmed.find("@task{") {
            if let Some(end_brace) = trimmed[pos..].find('}') {
                let params = &trimmed[pos + 6..pos + end_brace];
                let mut target_id = None;
                for part in params.split(',') {
                    if let Some((k, v)) = part.trim().split_once('=') {
                        if k.trim().to_lowercase() == "id" {
                            target_id = Some(v.trim().trim_matches('"').trim_matches('\'').to_string());
                            break;
                        }
                    }
                }

                if let Some(tid) = target_id {
                    let task_status: Result<(String, Option<String>, String), _> = db.query_row(
                        "SELECT id, completed_at, column_id FROM tasks WHERE (id = ?1 OR short_id = ?1) AND project_id = ?2 LIMIT 1",
                        params![tid, project_id],
                        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
                    );

                    if let Ok((real_id, completed_at, _col_id)) = task_status {
                        if is_done_line && completed_at.is_none() {
                            let _ = db.execute(
                                "UPDATE tasks SET column_id = ?1, completed_at = ?2, updated_at = ?2, source = 'nvt_editor' WHERE id = ?3",
                                params![done_col, now, real_id],
                            );
                        } else if is_todo_line && completed_at.is_some() {
                            let _ = db.execute(
                                "UPDATE tasks SET column_id = ?1, completed_at = NULL, updated_at = ?2, source = 'nvt_editor' WHERE id = ?3",
                                params![start_col, now, real_id],
                            );
                        }
                    }
                }
            }
        }
    }
}

/// Skanuje treść notatki pod kątem linków `p{...}` oraz `[[...]]` i synchronizuje tabelę `note_links`
fn sync_note_links_from_content(
    db: &rusqlite::Connection,
    project_id: &str,
    from_note_id: &str,
    content: &str,
) {
    use crate::nvt_parser::lexer::Lexer;
    use crate::nvt_parser::tokens::Token;
    use std::collections::HashSet;

    let mut lexer = Lexer::new(content);
    let tokens = lexer.tokenize();

    let mut target_note_ids = HashSet::new();

    for token in tokens {
        if let Token::PointLink(raw) = token {
            let target_raw = if let Some((t, _)) = raw.split_once('|') {
                t.trim()
            } else {
                raw.trim()
            };

            let note_part = if let Some((n, _)) = target_raw.split_once('#') {
                n.trim()
            } else {
                target_raw
            };

            if note_part.is_empty() {
                continue;
            }

            let found_id_res: Result<String, _> = db.query_row(
                "SELECT id FROM notes 
                 WHERE project_id = ?1 AND (
                     id = ?2 OR 
                     LOWER(title) = LOWER(?2) OR 
                     LOWER(REPLACE(title, ' ', '-')) = LOWER(?2)
                 ) 
                 LIMIT 1",
                params![project_id, note_part],
                |row| row.get(0),
            );

            if let Ok(to_id) = found_id_res {
                if to_id != from_note_id {
                    target_note_ids.insert(to_id);
                }
            }
        }
    }

    let _ = db.execute(
        "DELETE FROM note_links WHERE from_note_id = ?1",
        params![from_note_id],
    );

    for to_id in target_note_ids {
        let link_id = uuid::Uuid::new_v4().to_string();
        let _ = db.execute(
            "INSERT INTO note_links (id, from_note_id, to_note_id, link_type) 
             VALUES (?1, ?2, ?3, 'point')",
            params![link_id, from_note_id, to_id],
        );
    }
}

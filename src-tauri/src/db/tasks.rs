use super::connection::Database;
use super::models::{Task, Priority};
use rusqlite::params;
use std::str::FromStr;

impl FromStr for Priority {
    type Err = ();
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.to_lowercase().as_str() {
            "low" => Ok(Priority::Low),
            "medium" => Ok(Priority::Medium),
            "high" => Ok(Priority::High),
            "critical" => Ok(Priority::Critical),
            _ => Ok(Priority::None),
        }
    }
}

pub fn create_task_tx(conn: &rusqlite::Connection, mut task: Task) -> Result<Task, rusqlite::Error> {
    if task.id.is_empty() {
        task.id = crate::utils::id::generate_uuid();
    }
    if task.short_id.is_none() {
        let short = match task.id.char_indices().nth(4) {
            Some((idx, _)) => task.id[..idx].to_lowercase(),
            None => task.id.to_lowercase(),
        };
        task.short_id = Some(short);
    }
    task.created_at = chrono::Utc::now().to_rfc3339();
    task.updated_at = task.created_at.clone();

    conn.execute(
        "INSERT INTO tasks (
            id, project_id, column_id, sprint_id, title, description, priority, 
            sort_order, created_at, updated_at, completed_at, due_date, 
            estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, source, sync_status, short_id, assignee_id, scheduled_date
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22)",
        params![
            task.id, task.project_id, task.column_id, task.sprint_id, task.title,
            task.description, task.priority.as_str(), task.sort_order, task.created_at,
            task.updated_at, task.completed_at, task.due_date, task.estimated_hours,
            task.actual_hours, task.is_active as i32, task.nvt_source_id, task.nvt_checkbox_id,
            task.source, task.sync_status, task.short_id, task.assignee_id, task.scheduled_date
        ],
    )?;
    Ok(task)
}

pub fn create_task(db: &Database, task: Task) -> Result<Task, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    create_task_tx(&conn, task)
}

pub fn parse_task_row(row: &rusqlite::Row) -> Result<Task, rusqlite::Error> {
    let priority_str: String = row.get(6).unwrap_or_else(|_| "none".to_string());
    let short_id: Option<String> = row.get(19).unwrap_or(None);
    let short_id = short_id.or_else(|| {
        let id: Result<String, _> = row.get(0);
        id.ok().map(|s| match s.char_indices().nth(4) {
            Some((idx, _)) => s[..idx].to_lowercase(),
            None => s,
        })
    });
    let assignee_id: Option<String> = row.get(20).unwrap_or(None);
    let scheduled_date: Option<String> = row.get(21).unwrap_or(None);

    Ok(Task {
        id: row.get(0)?,
        short_id,
        project_id: row.get(1).unwrap_or_default(),
        column_id: row.get(2).unwrap_or_default(),
        sprint_id: row.get(3).unwrap_or(None),
        title: row.get(4).unwrap_or_default(),
        description: row.get(5).unwrap_or_default(),
        priority: Priority::from_str(&priority_str).unwrap_or(Priority::None),
        sort_order: row.get(7).unwrap_or(0),
        created_at: row.get(8).unwrap_or_default(),
        updated_at: row.get(9).unwrap_or_default(),
        completed_at: row.get(10).unwrap_or(None),
        due_date: row.get(11).unwrap_or(None),
        estimated_hours: row.get(12).unwrap_or(None),
        actual_hours: row.get(13).unwrap_or(None),
        is_active: row.get::<_, Option<i32>>(14).unwrap_or(None).unwrap_or(0) == 1,
        nvt_source_id: row.get(15).unwrap_or(None),
        nvt_checkbox_id: row.get(16).unwrap_or(None),
        source: row.get(17).unwrap_or_else(|_| "ui".to_string()),
        sync_status: row.get(18).unwrap_or_else(|_| "synced".to_string()),
        assignee_id,
        scheduled_date,
    })
}

pub fn list_tasks(db: &Database, project_id: &str) -> Result<Vec<Task>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare(
        "SELECT id, project_id, column_id, sprint_id, title, description, priority, 
                sort_order, created_at, updated_at, completed_at, due_date, 
                estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, 
                source, sync_status, short_id, assignee_id, scheduled_date 
         FROM tasks WHERE project_id = ?1 ORDER BY sort_order ASC"
    )?;
    
    let task_iter = stmt.query_map([project_id], parse_task_row)?;

    let mut tasks = Vec::new();
    for t in task_iter {
        tasks.push(t?);
    }
    Ok(tasks)
}

pub fn list_all_tasks(db: &Database) -> Result<Vec<Task>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare(
        "SELECT id, project_id, column_id, sprint_id, title, description, priority, 
                sort_order, created_at, updated_at, completed_at, due_date, 
                estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, 
                source, sync_status, short_id, assignee_id, scheduled_date 
         FROM tasks ORDER BY created_at DESC"
    )?;
    
    let task_iter = stmt.query_map([], parse_task_row)?;

    let mut tasks = Vec::new();
    for t in task_iter {
        tasks.push(t?);
    }
    Ok(tasks)
}

pub fn update_task(db: &Database, task: Task) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let updated_at = chrono::Utc::now().to_rfc3339();

    conn.execute(
        "UPDATE tasks SET 
         title = ?1, description = ?2, priority = ?3, sprint_id = ?4,
         due_date = ?5, estimated_hours = ?6, actual_hours = ?7,
         assignee_id = ?8, scheduled_date = ?9, updated_at = ?10
         WHERE id = ?11",
        params![
            task.title, task.description, task.priority.as_str(), task.sprint_id,
            task.due_date, task.estimated_hours, task.actual_hours,
            task.assignee_id, task.scheduled_date, updated_at, task.id
        ],
    )?;

    Ok(())
}

pub fn resolve_task_id(
    conn: &rusqlite::Connection,
    any_id: &str,
    project_id: Option<&str>,
) -> Result<String, rusqlite::Error> {
    if let Some(pid) = project_id {
        conn.query_row(
            "SELECT id FROM tasks WHERE project_id = ?1 AND (id = ?2 OR short_id = ?2) LIMIT 1",
            params![pid, any_id],
            |r| r.get(0),
        )
    } else {
        conn.query_row(
            "SELECT id FROM tasks WHERE id = ?1 OR short_id = ?1 LIMIT 1",
            params![any_id],
            |r| r.get(0),
        )
    }
}

pub fn delete_task(db: &Database, task_id: &str) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let real_id = resolve_task_id(&conn, task_id, None)?;
    conn.execute("DELETE FROM tasks WHERE id = ?1", [&real_id])?;
    Ok(())
}

pub fn get_task(db: &Database, task_id: &str) -> Result<Task, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let real_id = resolve_task_id(&conn, task_id, None)?;
    conn.query_row(
        "SELECT id, project_id, column_id, sprint_id, title, description, priority, 
                sort_order, created_at, updated_at, completed_at, due_date, 
                estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, 
                source, sync_status, short_id, assignee_id, scheduled_date 
         FROM tasks WHERE id = ?1",
        [&real_id],
        parse_task_row,
    )
}

pub fn move_task(db: &Database, task_id: &str, new_column_id: &str, new_sort_order: i32, source: &str) -> Result<Task, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let real_id = resolve_task_id(&conn, task_id, None)?;
    
    let is_done: bool = conn.query_row(
        "SELECT is_done FROM kanban_columns WHERE id = ?1",
        [new_column_id],
        |row| Ok(row.get::<_, i32>(0)? == 1)
    ).unwrap_or(false);

    let (old_col, old_completed): (String, Option<String>) = conn.query_row(
        "SELECT column_id, completed_at FROM tasks WHERE id = ?1",
        [&real_id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;

    let now = chrono::Utc::now().to_rfc3339();

    let completed_at = match (is_done, old_completed) {
        (true, Some(prev)) => Some(prev),        // jeśli zadanie już było w done i tylko zmienia kolejność -> zachowaj pierwotną datę ukończenia
        (true, None)       => Some(now.clone()), // pierwsze wejście do kolumny done
        (false, _)         => None,              // powrót z done do in-progress/todo -> wyczyść
    };

    let updated_at = now.clone();

    conn.execute(
        "UPDATE tasks 
         SET column_id = ?1, sort_order = ?2, source = ?3, updated_at = ?4, completed_at = ?5
         WHERE id = ?6",
        params![new_column_id, new_sort_order, source, updated_at, completed_at, &real_id],
    )?;

    if old_col != new_column_id {
        let movement_id = crate::utils::id::generate_uuid();
        conn.execute(
            "INSERT INTO task_movements (id, task_id, from_column_id, to_column_id, moved_at, source)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![movement_id, real_id, old_col, new_column_id, now, source],
        )?;
    }

    // Synchronizacja NVT: Pobieramy projekt tego zadania
    let project_id_res: Result<String, _> = conn.query_row(
        "SELECT project_id FROM tasks WHERE id = ?1",
        [&real_id],
        |row| row.get(0)
    );

    let nvt_link: Result<(Option<String>, Option<String>), _> = conn.query_row(
        "SELECT nvt_source_id, nvt_checkbox_id FROM tasks WHERE id = ?1",
        [&real_id],
        |row| Ok((row.get(0)?, row.get(1)?))
    );

    let mut notes_to_check: Vec<(String, String)> = Vec::new();

    if let Ok((Some(ref note_id), _)) = nvt_link {
        if let Ok(content) = conn.query_row(
            "SELECT content FROM notes WHERE id = ?1",
            [note_id],
            |row| row.get::<_, String>(0)
        ) {
            notes_to_check.push((note_id.clone(), content));
        }
    }

    if let Ok(ref proj_id) = project_id_res {
        let short_id = match real_id.char_indices().nth(4) {
            Some((idx, _)) => &real_id[..idx],
            None => &real_id,
        };
        let pattern1 = format!("%id={real_id}%");
        let pattern2 = format!("%id={short_id}%");
        if let Ok(mut note_stmt) = conn.prepare(
            "SELECT id, content FROM notes WHERE project_id = ?1 AND (content LIKE ?2 OR content LIKE ?3)"
        ) {
            if let Ok(rows) = note_stmt.query_map(params![proj_id, pattern1, pattern2], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            }) {
                for r in rows.flatten() {
                    if !notes_to_check.iter().any(|(nid, _)| nid == &r.0) {
                        notes_to_check.push(r);
                    }
                }
            }
        }
    }

    for (note_id, content) in notes_to_check {
        let updated_content = sync_checkbox_in_note_text(&content, &real_id, is_done);
        if updated_content != content {
            let hash = format!("{:x}", md5::compute(&updated_content));
            let _ = conn.execute(
                "UPDATE notes SET content = ?1, content_hash = ?2, updated_at = datetime('now') WHERE id = ?3",
                params![updated_content, hash, note_id],
            );
        }
    }

    // Pobierz zaktualizowany task
    let mut stmt = conn.prepare(
        "SELECT id, project_id, column_id, sprint_id, title, description, priority, 
                sort_order, created_at, updated_at, completed_at, due_date, 
                estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, 
                source, sync_status, short_id, assignee_id, scheduled_date 
         FROM tasks WHERE id = ?1"
    )?;
    let task = stmt.query_row([&real_id], parse_task_row)?;

    Ok(task)
}

pub fn toggle_nvt_task(db: &Database, task_id: &str, _note_id: &str) -> Result<Task, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let real_id = resolve_task_id(&conn, task_id, None)?;

    // Pobierz projekt i obecną kolumnę
    let (project_id, current_column_id): (String, String) = conn.query_row(
        "SELECT project_id, column_id FROM tasks WHERE id = ?1",
        [&real_id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;

    let is_currently_done: bool = conn.query_row(
        "SELECT is_done FROM kanban_columns WHERE id = ?1",
        [&current_column_id],
        |row| Ok(row.get::<_, i32>(0)? == 1),
    ).unwrap_or(false);

    let target_column_id: String = if is_currently_done {
        conn.query_row(
            "SELECT id FROM kanban_columns WHERE project_id = ?1 ORDER BY is_start DESC, sort_order ASC LIMIT 1",
            [&project_id],
            |row| row.get(0),
        )?
    } else {
        conn.query_row(
            "SELECT id FROM kanban_columns WHERE project_id = ?1 ORDER BY is_done DESC, sort_order DESC LIMIT 1",
            [&project_id],
            |row| row.get(0),
        )?
    };

    drop(conn); // Zwolnij lock przed wywołaniem move_task
    move_task(db, &real_id, &target_column_id, 0, "nvt_editor")
}

fn matches_task_annotation(line: &str, task_id: &str, short_id: &str) -> bool {
    let mut rest = line;
    while let Some(start_idx) = rest.find("@task{") {
        let after_start = &rest[start_idx + 6..];
        if let Some(end_idx) = after_start.find('}') {
            let task_args = after_start[..end_idx].trim();
            // Direct id or short_id argument
            if task_args == task_id || task_args == short_id {
                return true;
            }
            if task_args.starts_with(&format!("{task_id},"))
                || task_args.starts_with(&format!("{task_id} "))
                || task_args.starts_with(&format!("{short_id},"))
                || task_args.starts_with(&format!("{short_id} "))
            {
                return true;
            }
            // Key-value id=...
            for key in ["id=", "id ="] {
                if let Some(pos) = task_args.find(key) {
                    let val = task_args[pos + key.len()..].trim_start();
                    let val_clean = val.trim_matches(|c| c == '\'' || c == '"');
                    if val_clean.starts_with(task_id) || val_clean.starts_with(short_id) {
                        return true;
                    }
                }
            }
            rest = &after_start[end_idx + 1..];
        } else {
            break;
        }
    }
    false
}

/// Pomocnik do podmiany stanu checkboxa `+[]` / `+[x]` na linii zawierającej `@task{...id=task_id...}` lub `@task{short_id}`
pub fn sync_checkbox_in_note_text(content: &str, task_id: &str, is_done: bool) -> String {
    let mut result = String::with_capacity(content.len());
    let short_id = match task_id.char_indices().nth(4) {
        Some((idx, _)) => &task_id[..idx],
        None => task_id,
    };

    for line in content.split_inclusive('\n') {
        let (line_without_newline, newline) = if let Some(stripped) = line.strip_suffix("\r\n") {
            (stripped, "\r\n")
        } else if let Some(stripped) = line.strip_suffix('\n') {
            (stripped, "\n")
        } else {
            (line, "")
        };

        if matches_task_annotation(line_without_newline, task_id, short_id) {
            let indent_len = line_without_newline.len() - line_without_newline.trim_start().len();
            let indent = &line_without_newline[..indent_len];
            let trimmed = &line_without_newline[indent_len..];

            let mut updated_trimmed = trimmed.to_string();
            if is_done {
                if let Some(rest) = trimmed.strip_prefix("+[]") {
                    updated_trimmed = format!("+[x]{rest}");
                } else if let Some(rest) = trimmed.strip_prefix("+[ ]") {
                    updated_trimmed = format!("+[x]{rest}");
                } else if let Some(rest) = trimmed.strip_prefix("+[~]").or_else(|| trimmed.strip_prefix("+[/]")) {
                    updated_trimmed = format!("+[x]{rest}");
                }
            } else if let Some(rest) = trimmed.strip_prefix("+[x]").or_else(|| trimmed.strip_prefix("+[X]")) {
                updated_trimmed = format!("+[]{rest}");
            }
            result.push_str(indent);
            result.push_str(&updated_trimmed);
            result.push_str(newline);
        } else {
            result.push_str(line);
        }
    }

    result
}

pub fn log_task_work(db: &Database, task_id: &str, hours: f64) -> Result<Task, rusqlite::Error> {
    let mut task = get_task(db, task_id)?;
    let new_hours = task.actual_hours.unwrap_or(0.0) + hours;
    task.actual_hours = Some((new_hours * 100.0).round() / 100.0);
    update_task(db, task.clone())?;
    Ok(task)
}

pub fn quick_complete_task(db: &Database, task_id: &str) -> Result<Task, rusqlite::Error> {
    let task = get_task(db, task_id)?;
    let conn = db.writer.lock().unwrap();

    let is_currently_done_col: bool = conn.query_row(
        "SELECT is_done FROM kanban_columns WHERE id = ?1",
        [&task.column_id],
        |row| Ok(row.get::<_, i32>(0)? == 1),
    ).unwrap_or(false);

    let is_done = is_currently_done_col || task.completed_at.is_some();

    let target_col_id: Option<String> = if is_done {
        conn.query_row(
            "SELECT id FROM kanban_columns WHERE project_id = ?1 ORDER BY is_done ASC, is_start DESC, sort_order ASC LIMIT 1",
            [&task.project_id],
            |row| row.get(0),
        ).ok()
    } else {
        conn.query_row(
            "SELECT id FROM kanban_columns WHERE project_id = ?1 ORDER BY is_done DESC, sort_order DESC LIMIT 1",
            [&task.project_id],
            |row| row.get(0),
        ).ok()
    };
    drop(conn);

    if let Some(col_id) = target_col_id {
        let mut updated = move_task(db, &task.id, &col_id, 0, "ui")?;
        // Gdy projekt ma kolumny bez flagi is_done = 1, wymuś spójność completed_at przy ręcznym odhaczeniu
        if !is_done && updated.completed_at.is_none() {
            let now = chrono::Utc::now().to_rfc3339();
            let conn = db.writer.lock().unwrap();
            let _ = conn.execute(
                "UPDATE tasks SET completed_at = ?1, updated_at = ?1 WHERE id = ?2",
                params![now, updated.id],
            );
            updated.completed_at = Some(now.clone());
            updated.updated_at = now;
        }
        Ok(updated)
    } else {
        Ok(task)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::models::{Priority, Project, Task};

    #[test]
    fn test_short_id_collision_delete_safety() {
        let db = Database::new_in_memory().unwrap();

        let proj = Project {
            id: "proj-1".to_string(),
            name: "Project 1".to_string(),
            short_desc: "".to_string(),
            icon_path: None,
            color: "#6366f1".to_string(),
            detailed_doc: None,
            has_sprints: false,
            created_at: "2026-10-21T00:00:00Z".to_string(),
            updated_at: "2026-10-21T00:00:00Z".to_string(),
            last_opened_at: None,
            sort_order: 0,
            is_archived: false,
            cover_image: None,
            project_dir: None,
            target_date: None,
        };
        crate::db::projects::create_project(&db, proj).unwrap();

        {
            let conn = db.writer.lock().unwrap();
            conn.execute(
                "INSERT INTO kanban_columns (id, project_id, name, sort_order, created_at) VALUES ('col-todo', 'proj-1', 'To Do', 0, '2026-10-21')",
                [],
            ).unwrap();
        }

        let t1 = Task {
            id: "uuid-task-aaa-1".to_string(),
            short_id: Some("coll".to_string()),
            project_id: "proj-1".to_string(),
            column_id: "col-todo".to_string(),
            sprint_id: None,
            title: "Task 1".to_string(),
            description: "".to_string(),
            priority: Priority::None,
            sort_order: 0,
            created_at: "2026-10-21T00:00:00Z".to_string(),
            updated_at: "2026-10-21T00:00:00Z".to_string(),
            completed_at: None,
            due_date: None,
            estimated_hours: None,
            actual_hours: None,
            is_active: false,
            nvt_source_id: None,
            nvt_checkbox_id: None,
            source: "test".to_string(),
            sync_status: "synced".to_string(),
            assignee_id: None,
            scheduled_date: None,
        };

        let t2 = Task {
            id: "uuid-task-bbb-2".to_string(),
            short_id: Some("coll".to_string()),
            project_id: "proj-1".to_string(),
            column_id: "col-todo".to_string(),
            sprint_id: None,
            title: "Task 2".to_string(),
            description: "".to_string(),
            priority: Priority::None,
            sort_order: 1,
            created_at: "2026-10-21T00:00:00Z".to_string(),
            updated_at: "2026-10-21T00:00:00Z".to_string(),
            completed_at: None,
            due_date: None,
            estimated_hours: None,
            actual_hours: None,
            is_active: false,
            nvt_source_id: None,
            nvt_checkbox_id: None,
            source: "test".to_string(),
            sync_status: "synced".to_string(),
            assignee_id: None,
            scheduled_date: None,
        };

        create_task(&db, t1).unwrap();
        create_task(&db, t2).unwrap();

        assert_eq!(list_tasks(&db, "proj-1").unwrap().len(), 2);

        // Usunięcie po task_id usuwa wyłącznie dokładnie jedno zadanie
        delete_task(&db, "uuid-task-aaa-1").unwrap();

        let remaining = list_tasks(&db, "proj-1").unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].id, "uuid-task-bbb-2");
    }

    #[test]
    fn test_move_task_movements_and_completed_at_preservation() {
        let db = Database::new_in_memory().unwrap();

        let proj = Project {
            id: "proj-m".to_string(),
            name: "Project Movement".to_string(),
            short_desc: "".to_string(),
            icon_path: None,
            color: "#6366f1".to_string(),
            detailed_doc: None,
            has_sprints: false,
            created_at: "2026-10-21T00:00:00Z".to_string(),
            updated_at: "2026-10-21T00:00:00Z".to_string(),
            last_opened_at: None,
            sort_order: 0,
            is_archived: false,
            cover_image: None,
            project_dir: None,
            target_date: None,
        };
        crate::db::projects::create_project(&db, proj).unwrap();

        {
            let conn = db.writer.lock().unwrap();
            conn.execute(
                "INSERT INTO kanban_columns (id, project_id, name, sort_order, is_done, created_at)
                 VALUES ('c-todo', 'proj-m', 'To Do', 0, 0, '2026-10-21'),
                        ('c-done', 'proj-m', 'Done', 1, 1, '2026-10-21')",
                [],
            ).unwrap();
        }

        let task = Task {
            id: "task-move-1".to_string(),
            short_id: Some("mv01".to_string()),
            project_id: "proj-m".to_string(),
            column_id: "c-todo".to_string(),
            sprint_id: None,
            title: "Task to move".to_string(),
            description: "".to_string(),
            priority: Priority::None,
            sort_order: 0,
            created_at: "2026-10-21T00:00:00Z".to_string(),
            updated_at: "2026-10-21T00:00:00Z".to_string(),
            completed_at: None,
            due_date: None,
            estimated_hours: None,
            actual_hours: None,
            is_active: false,
            nvt_source_id: None,
            nvt_checkbox_id: None,
            source: "ui".to_string(),
            sync_status: "synced".to_string(),
            assignee_id: None,
            scheduled_date: None,
        };
        create_task(&db, task).unwrap();

        // 1. Przeniesienie do Done -> completed_at powinno zostać ustawione, wpis w task_movements
        let moved_done = move_task(&db, "task-move-1", "c-done", 0, "freebuff").unwrap();
        assert!(moved_done.completed_at.is_some());
        let initial_completed_at = moved_done.completed_at.unwrap();

        // Weryfikacja task_movements
        {
            let conn = db.writer.lock().unwrap();
            let (from_col, to_col, source): (String, String, String) = conn.query_row(
                "SELECT from_column_id, to_column_id, source FROM task_movements WHERE task_id = 'task-move-1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            ).unwrap();
            assert_eq!(from_col, "c-todo");
            assert_eq!(to_col, "c-done");
            assert_eq!(source, "freebuff");
        }

        // 2. Zmiana kolejności wewnątrz Done -> completed_at NIE powinno się zmienić!
        let reordered_done = move_task(&db, "task-move-1", "c-done", 1, "ui").unwrap();
        assert_eq!(reordered_done.completed_at, Some(initial_completed_at));

        // 3. Przeniesienie z powrotem do To Do -> completed_at powinno być None
        let moved_back = move_task(&db, "task-move-1", "c-todo", 0, "kimi").unwrap();
        assert!(moved_back.completed_at.is_none());
    }

    #[test]
    fn test_sync_checkbox_crlf_and_matching() {
        let crlf_content = "Line 1\r\n+[] Task one @task{id=task-abc-123}\r\n+[] Task two @task{task-other}\r\nLine 4\r\n";
        let updated = sync_checkbox_in_note_text(crlf_content, "task-abc-123", true);
        assert_eq!(
            updated,
            "Line 1\r\n+[x] Task one @task{id=task-abc-123}\r\n+[] Task two @task{task-other}\r\nLine 4\r\n"
        );

        // Test unchecking with LF
        let lf_content = "Line 1\n+[x] Done task @task{id=task-abc-123}\nLine 3\n";
        let unchecked = sync_checkbox_in_note_text(lf_content, "task-abc-123", false);
        assert_eq!(
            unchecked,
            "Line 1\n+[] Done task @task{id=task-abc-123}\nLine 3\n"
        );

        // Test loose match prevention: @task-abc-123 in plain text should NOT match another @task
        let loose_content = "+[] Other task mentioning @task-abc-123 @task{id=other-task}\n";
        let untouched = sync_checkbox_in_note_text(loose_content, "task-abc-123", true);
        assert_eq!(untouched, loose_content);
    }

    #[test]
    fn test_quick_complete_task_toggles_and_moves_kanban_column() {
        let db = Database::new_in_memory().unwrap();
        let conn = db.writer.lock().unwrap();
        conn.execute(
            "INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p-qc', 'Kokpit Toggle', '2026-11-11', '2026-11-11')",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO kanban_columns (id, project_id, name, sort_order, is_start, is_done, created_at) VALUES ('col-todo', 'p-qc', 'To Do', 0, 1, 0, '2026-11-11')",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO kanban_columns (id, project_id, name, sort_order, is_start, is_done, created_at) VALUES ('col-done', 'p-qc', 'Done', 1, 0, 1, '2026-11-11')",
            [],
        ).unwrap();
        drop(conn);

        let task = Task {
            id: "task-qc-1".to_string(),
            short_id: None,
            project_id: "p-qc".to_string(),
            column_id: "col-todo".to_string(),
            sprint_id: None,
            title: "Test z kokpitu".to_string(),
            description: String::new(),
            priority: Priority::Medium,
            sort_order: 0,
            created_at: "2026-11-11T00:00:00Z".to_string(),
            updated_at: "2026-11-11T00:00:00Z".to_string(),
            completed_at: None,
            due_date: None,
            estimated_hours: None,
            actual_hours: None,
            is_active: false,
            nvt_source_id: None,
            nvt_checkbox_id: None,
            source: "ui".to_string(),
            sync_status: "synced".to_string(),
            assignee_id: None,
            scheduled_date: None,
        };
        create_task(&db, task).unwrap();

        // 1. Zaznaczenie -> przenosi do Done i ustawia completed_at
        let completed = quick_complete_task(&db, "task-qc-1").unwrap();
        assert_eq!(completed.column_id, "col-done");
        assert!(completed.completed_at.is_some());

        // 2. Ponowne kliknięcie -> cofa do To Do i czyści completed_at
        let reopened = quick_complete_task(&db, "task-qc-1").unwrap();
        assert_eq!(reopened.column_id, "col-todo");
        assert!(reopened.completed_at.is_none());
    }
}





pub fn schedule_task(db: &Database, task_id: &str, scheduled_date: Option<&str>) -> Result<Task, rusqlite::Error> {
    let mut task = get_task(db, task_id)?;
    task.scheduled_date = scheduled_date.map(|s| s.to_string());
    update_task(db, task.clone())?;
    Ok(task)
}

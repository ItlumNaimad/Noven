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

pub fn create_task(db: &Database, mut task: Task) -> Result<Task, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    if task.id.is_empty() {
        task.id = crate::utils::id::generate_uuid();
    }
    if task.short_id.is_none() {
        let short = if task.id.len() >= 4 { task.id[0..4].to_lowercase() } else { task.id.to_lowercase() };
        task.short_id = Some(short);
    }
    task.created_at = chrono::Utc::now().to_rfc3339();
    task.updated_at = task.created_at.clone();

    conn.execute(
        "INSERT INTO tasks (
            id, project_id, column_id, sprint_id, title, description, priority, 
            sort_order, created_at, updated_at, completed_at, due_date, 
            estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, source, sync_status, short_id, assignee_id
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)",
        params![
            task.id, task.project_id, task.column_id, task.sprint_id, task.title,
            task.description, task.priority.as_str(), task.sort_order, task.created_at,
            task.updated_at, task.completed_at, task.due_date, task.estimated_hours,
            task.actual_hours, task.is_active as i32, task.nvt_source_id, task.nvt_checkbox_id,
            task.source, task.sync_status, task.short_id, task.assignee_id
        ],
    )?;
    Ok(task)
}

pub fn parse_task_row(row: &rusqlite::Row) -> Result<Task, rusqlite::Error> {
    let priority_str: String = row.get(6).unwrap_or_else(|_| "none".to_string());
    let short_id: Option<String> = row.get(19).unwrap_or(None);
    let short_id = short_id.or_else(|| {
        let id: Result<String, _> = row.get(0);
        id.ok().map(|s| if s.len() >= 4 { s[0..4].to_lowercase() } else { s })
    });
    let assignee_id: Option<String> = row.get(20).unwrap_or(None);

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
    })
}

pub fn list_tasks(db: &Database, project_id: &str) -> Result<Vec<Task>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare(
        "SELECT id, project_id, column_id, sprint_id, title, description, priority, 
                sort_order, created_at, updated_at, completed_at, due_date, 
                estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, 
                source, sync_status, short_id, assignee_id 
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
                source, sync_status, short_id, assignee_id 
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
         assignee_id = ?8, updated_at = ?9
         WHERE id = ?10",
        params![
            task.title, task.description, task.priority.as_str(), task.sprint_id,
            task.due_date, task.estimated_hours, task.actual_hours,
            task.assignee_id, updated_at, task.id
        ],
    )?;

    Ok(())
}

pub fn delete_task(db: &Database, task_id: &str) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    conn.execute("DELETE FROM tasks WHERE id = ?1 OR short_id = ?1", [task_id])?;
    Ok(())
}

pub fn get_task(db: &Database, task_id: &str) -> Result<Task, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    conn.query_row(
        "SELECT id, project_id, column_id, sprint_id, title, description, priority, 
                sort_order, created_at, updated_at, completed_at, due_date, 
                estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, 
                source, sync_status, short_id, assignee_id 
         FROM tasks WHERE id = ?1 OR short_id = ?1",
        [task_id],
        parse_task_row,
    )
}

pub fn move_task(db: &Database, task_id: &str, new_column_id: &str, new_sort_order: i32, source: &str) -> Result<Task, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    
    let is_done: bool = conn.query_row(
        "SELECT is_done FROM kanban_columns WHERE id = ?1",
        [new_column_id],
        |row| Ok(row.get::<_, i32>(0)? == 1)
    ).unwrap_or(false);

    let completed_at = if is_done {
        Some(chrono::Utc::now().to_rfc3339())
    } else {
        None
    };

    let updated_at = chrono::Utc::now().to_rfc3339();

    conn.execute(
        "UPDATE tasks 
         SET column_id = ?1, sort_order = ?2, source = ?3, updated_at = ?4, completed_at = ?5
         WHERE id = ?6 OR short_id = ?6",
        params![new_column_id, new_sort_order, source, updated_at, completed_at, task_id],
    )?;

    // Synchronizacja NVT: Pobieramy projekt tego zadania
    let project_id_res: Result<String, _> = conn.query_row(
        "SELECT project_id FROM tasks WHERE id = ?1 OR short_id = ?1",
        [task_id],
        |row| row.get(0)
    );

    let nvt_link: Result<(Option<String>, Option<String>), _> = conn.query_row(
        "SELECT nvt_source_id, nvt_checkbox_id FROM tasks WHERE id = ?1 OR short_id = ?1",
        [task_id],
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
        let short_id = if task_id.len() >= 4 { &task_id[0..4] } else { task_id };
        let pattern1 = format!("%id={task_id}%");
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
        let updated_content = sync_checkbox_in_note_text(&content, task_id, is_done);
        if updated_content != content {
            let hash = format!("{:x}", md5::compute(&updated_content));
            let _ = conn.execute(
                "UPDATE notes SET content = ?1, content_hash = ?2, updated_at = datetime('now') WHERE id = ?3",
                params![updated_content, hash, note_id],
            );
        }
    }

    // Pobierz zaktualizowany task
    let mut stmt = conn.prepare("SELECT * FROM tasks WHERE id = ?1 OR short_id = ?1")?;
    let task = stmt.query_row([task_id], parse_task_row)?;

    Ok(task)
}

pub fn toggle_nvt_task(db: &Database, task_id: &str, _note_id: &str) -> Result<Task, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();

    // Pobierz projekt i obecną kolumnę
    let (project_id, current_column_id, real_id): (String, String, String) = conn.query_row(
        "SELECT project_id, column_id, id FROM tasks WHERE id = ?1 OR short_id = ?1",
        [task_id],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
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

/// Pomocnik do podmiany stanu checkboxa `+[]` / `+[x]` na linii zawierającej `@task{...id=task_id...}` lub `@task{short_id}`
fn sync_checkbox_in_note_text(content: &str, task_id: &str, is_done: bool) -> String {
    let mut lines = Vec::new();
    let short_id = if task_id.len() >= 4 { &task_id[0..4] } else { task_id };

    let search_key1 = format!("id={task_id}");
    let search_key2 = format!("id=\"{task_id}\"");
    let search_key3 = format!("id='{task_id}'");

    let short_key1 = format!("id={short_id}");
    let short_key2 = format!("id=\"{short_id}\"");
    let short_key3 = format!("id='{short_id}'");
    let short_key4 = format!("@{short_id}");
    let short_key5 = format!("{{{short_id}}}");
    let short_key6 = format!("{{{short_id},");
    let short_key7 = format!("{{{short_id} ");

    for line in content.lines() {
        let is_match = line.contains("@task{") && (
            line.contains(&search_key1) || line.contains(&search_key2) || line.contains(&search_key3)
            || line.contains(&short_key1) || line.contains(&short_key2) || line.contains(&short_key3)
            || line.contains(&short_key4) || line.contains(&short_key5) || line.contains(&short_key6)
            || line.contains(&short_key7)
        );

        if is_match {
            let indent_len = line.len() - line.trim_start().len();
            let indent = &line[..indent_len];
            let trimmed = &line[indent_len..];

            let mut updated_trimmed = trimmed.to_string();
            if is_done {
                if trimmed.starts_with("+[]") {
                    updated_trimmed = format!("+[x]{}", &trimmed[3..]);
                } else if trimmed.starts_with("+[ ]") {
                    updated_trimmed = format!("+[x]{}", &trimmed[4..]);
                } else if trimmed.starts_with("+[~]") || trimmed.starts_with("+[/]") {
                    updated_trimmed = format!("+[x]{}", &trimmed[4..]);
                }
            } else {
                if trimmed.starts_with("+[x]") || trimmed.starts_with("+[X]") {
                    updated_trimmed = format!("+[]{}", &trimmed[4..]);
                }
            }
            lines.push(format!("{}{}", indent, updated_trimmed));
        } else {
            lines.push(line.to_string());
        }
    }

    lines.join("\n")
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
    let done_col_id: Option<String> = conn.query_row(
        "SELECT id FROM kanban_columns WHERE project_id = ?1 AND is_done = 1 ORDER BY sort_order DESC LIMIT 1",
        [&task.project_id],
        |row| row.get(0),
    ).ok();
    drop(conn);

    if let Some(col_id) = done_col_id {
        move_task(db, &task.id, &col_id, 0, "pomodoro")
    } else {
        Ok(task)
    }
}


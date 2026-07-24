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
    task.id = crate::utils::id::generate_uuid();
    task.created_at = chrono::Utc::now().to_rfc3339();
    task.updated_at = task.created_at.clone();

    conn.execute(
        "INSERT INTO tasks (
            id, project_id, column_id, sprint_id, title, description, priority, 
            sort_order, created_at, updated_at, completed_at, due_date, 
            estimated_hours, actual_hours, is_active, source, sync_status
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
        params![
            task.id, task.project_id, task.column_id, task.sprint_id, task.title,
            task.description, task.priority.as_str(), task.sort_order, task.created_at,
            task.updated_at, task.completed_at, task.due_date, task.estimated_hours,
            task.actual_hours, task.is_active as i32, task.source, task.sync_status
        ],
    )?;
    Ok(task)
}

pub fn list_tasks(db: &Database, project_id: &str) -> Result<Vec<Task>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare("SELECT * FROM tasks WHERE project_id = ?1 ORDER BY sort_order ASC")?;
    
    let task_iter = stmt.query_map([project_id], |row| {
        let priority_str: String = row.get(6)?;
        Ok(Task {
            id: row.get(0)?,
            project_id: row.get(1)?,
            column_id: row.get(2)?,
            sprint_id: row.get(3)?,
            title: row.get(4)?,
            description: row.get(5)?,
            priority: Priority::from_str(&priority_str).unwrap_or(Priority::None),
            sort_order: row.get(7)?,
            created_at: row.get(8)?,
            updated_at: row.get(9)?,
            completed_at: row.get(10)?,
            due_date: row.get(11)?,
            estimated_hours: row.get(12)?,
            actual_hours: row.get(13)?,
            is_active: row.get::<_, i32>(14)? == 1,
            source: row.get(17)?,
            sync_status: row.get(18)?,
        })
    })?;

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
         updated_at = ?8
         WHERE id = ?9",
        params![
            task.title, task.description, task.priority.as_str(), task.sprint_id,
            task.due_date, task.estimated_hours, task.actual_hours,
            updated_at, task.id
        ],
    )?;

    Ok(())
}

pub fn move_task(db: &Database, task_id: &str, new_column_id: &str, new_sort_order: i32, source: &str) -> Result<(), rusqlite::Error> {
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
         SET column_id = ?1, sort_order = ?2, source = ?3, updated_at = ?4, completed_at = COALESCE(completed_at, ?5)
         WHERE id = ?6",
        params![new_column_id, new_sort_order, source, updated_at, completed_at, task_id],
    )?;

    Ok(())
}

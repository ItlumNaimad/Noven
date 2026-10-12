use super::connection::Database;
use super::models::{Sprint, Task};
use rusqlite::params;

pub fn create_sprint(db: &Database, sprint: Sprint) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    conn.execute(
        "INSERT INTO sprints (id, project_id, name, goal, start_date, end_date, is_active, is_completed, velocity, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            sprint.id,
            sprint.project_id,
            sprint.name,
            sprint.goal,
            sprint.start_date,
            sprint.end_date,
            sprint.is_active,
            sprint.is_completed,
            sprint.velocity,
            sprint.created_at
        ],
    )?;
    Ok(())
}

pub fn list_sprints(db: &Database, project_id: &str) -> Result<Vec<Sprint>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare("SELECT id, project_id, name, goal, start_date, end_date, is_active, is_completed, velocity, created_at FROM sprints WHERE project_id = ?1 ORDER BY start_date DESC")?;
    
    let sprint_iter = stmt.query_map(params![project_id], |row| {
        Ok(Sprint {
            id: row.get(0)?,
            project_id: row.get(1)?,
            name: row.get(2)?,
            goal: row.get::<_, Option<String>>(3)?.unwrap_or_default(),
            start_date: row.get(4)?,
            end_date: row.get(5)?,
            is_active: row.get::<_, Option<i32>>(6)?.unwrap_or(0) == 1,
            is_completed: row.get::<_, Option<i32>>(7)?.unwrap_or(0) == 1,
            velocity: row.get(8)?,
            created_at: row.get(9)?,
        })
    })?;

    let mut sprints = Vec::new();
    for s in sprint_iter {
        sprints.push(s?);
    }
    Ok(sprints)
}

pub fn start_sprint(db: &Database, sprint_id: &str, project_id: &str) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    // Upewniamy się, że tylko 1 sprint może być aktywny w ramach projektu
    conn.execute(
        "UPDATE sprints SET is_active = 0 WHERE project_id = ?1",
        params![project_id],
    )?;
    conn.execute(
        "UPDATE sprints SET is_active = 1, is_completed = 0 WHERE id = ?1 AND project_id = ?2",
        params![sprint_id, project_id],
    )?;
    Ok(())
}

pub fn end_sprint(db: &Database, sprint_id: &str, project_id: &str, velocity: Option<f64>) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();

    let final_velocity = match velocity {
        Some(v) => Some(v),
        None => {
            // Oblicz domyślne velocity jako liczbę ukończonych zadań w sprincie
            let completed_count: i32 = conn.query_row(
                "SELECT COUNT(id) FROM tasks WHERE sprint_id = ?1 AND completed_at IS NOT NULL",
                params![sprint_id],
                |row| row.get(0),
            ).unwrap_or(0);
            Some(completed_count as f64)
        }
    };

    conn.execute(
        "UPDATE sprints SET is_active = 0, is_completed = 1, velocity = ?3 WHERE id = ?1 AND project_id = ?2",
        params![sprint_id, project_id, final_velocity],
    )?;
    Ok(())
}

pub fn update_sprint(db: &Database, sprint_id: &str, name: &str, goal: &str, end_date: &str) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    conn.execute(
        "UPDATE sprints SET name = ?2, goal = ?3, end_date = ?4 WHERE id = ?1",
        params![sprint_id, name, goal, end_date],
    )?;
    Ok(())
}

pub fn delete_sprint(db: &Database, sprint_id: &str) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    // Odłącz zadania od usuwanego sprintu
    let _ = conn.execute("UPDATE tasks SET sprint_id = NULL WHERE sprint_id = ?1", params![sprint_id]);
    conn.execute(
        "DELETE FROM sprints WHERE id = ?1",
        params![sprint_id],
    )?;
    Ok(())
}

pub fn assign_task_to_sprint(db: &Database, task_id: &str, sprint_id: Option<&str>) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let updated_at = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE tasks SET sprint_id = ?1, updated_at = ?2 WHERE id = ?3",
        params![sprint_id, updated_at, task_id],
    )?;
    Ok(())
}

pub fn get_sprint_tasks(db: &Database, sprint_id: &str) -> Result<Vec<Task>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare(
        "SELECT id, project_id, column_id, sprint_id, title, description, priority, 
                sort_order, created_at, updated_at, completed_at, due_date, 
                estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, 
                source, sync_status, short_id, assignee_id 
         FROM tasks WHERE sprint_id = ?1 ORDER BY sort_order ASC"
    )?;
    
    let task_iter = stmt.query_map(params![sprint_id], crate::db::tasks::parse_task_row)?;

    let mut tasks = Vec::new();
    for t in task_iter {
        tasks.push(t?);
    }
    Ok(tasks)
}

pub fn get_sprint(db: &Database, sprint_id: &str) -> Result<Option<Sprint>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare(
        "SELECT id, project_id, name, goal, start_date, end_date, is_active, is_completed, velocity, created_at 
         FROM sprints WHERE id = ?1 LIMIT 1"
    )?;
    
    let mut sprint_iter = stmt.query_map(params![sprint_id], |row| {
        Ok(Sprint {
            id: row.get(0)?,
            project_id: row.get(1)?,
            name: row.get(2)?,
            goal: row.get::<_, Option<String>>(3)?.unwrap_or_default(),
            start_date: row.get(4)?,
            end_date: row.get(5)?,
            is_active: row.get::<_, Option<i32>>(6)?.unwrap_or(0) == 1,
            is_completed: row.get::<_, Option<i32>>(7)?.unwrap_or(0) == 1,
            velocity: row.get(8)?,
            created_at: row.get(9)?,
        })
    })?;

    if let Some(s) = sprint_iter.next() {
        Ok(Some(s?))
    } else {
        Ok(None)
    }
}

pub fn get_active_sprint(db: &Database, project_id: Option<&str>) -> Result<Option<Sprint>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let effective_pid = project_id.filter(|p| !p.trim().is_empty());
    
    if let Some(pid) = effective_pid {
        let mut stmt = conn.prepare(
            "SELECT id, project_id, name, goal, start_date, end_date, is_active, is_completed, velocity, created_at 
             FROM sprints WHERE is_active = 1 AND project_id = ?1 LIMIT 1"
        )?;
        let mut iter = stmt.query_map(params![pid], |row| {
            Ok(Sprint {
                id: row.get(0)?,
                project_id: row.get(1)?,
                name: row.get(2)?,
                goal: row.get::<_, Option<String>>(3)?.unwrap_or_default(),
                start_date: row.get(4)?,
                end_date: row.get(5)?,
                is_active: row.get::<_, Option<i32>>(6)?.unwrap_or(0) == 1,
                is_completed: row.get::<_, Option<i32>>(7)?.unwrap_or(0) == 1,
                velocity: row.get(8)?,
                created_at: row.get(9)?,
            })
        })?;
        if let Some(s) = iter.next() {
            return Ok(Some(s?));
        }
    } else {
        let mut stmt = conn.prepare(
            "SELECT id, project_id, name, goal, start_date, end_date, is_active, is_completed, velocity, created_at 
             FROM sprints WHERE is_active = 1 ORDER BY start_date DESC LIMIT 1"
        )?;
        let mut iter = stmt.query_map([], |row| {
            Ok(Sprint {
                id: row.get(0)?,
                project_id: row.get(1)?,
                name: row.get(2)?,
                goal: row.get::<_, Option<String>>(3)?.unwrap_or_default(),
                start_date: row.get(4)?,
                end_date: row.get(5)?,
                is_active: row.get::<_, Option<i32>>(6)?.unwrap_or(0) == 1,
                is_completed: row.get::<_, Option<i32>>(7)?.unwrap_or(0) == 1,
                velocity: row.get(8)?,
                created_at: row.get(9)?,
            })
        })?;
        if let Some(s) = iter.next() {
            return Ok(Some(s?));
        }
    }

    Ok(None)
}

use super::connection::Database;
use super::models::Sprint;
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
            goal: row.get(3)?,
            start_date: row.get(4)?,
            end_date: row.get(5)?,
            is_active: row.get(6)?,
            is_completed: row.get(7)?,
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
    conn.execute(
        "UPDATE sprints SET is_active = 0, is_completed = 1, velocity = ?3 WHERE id = ?1 AND project_id = ?2",
        params![sprint_id, project_id, velocity],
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
    conn.execute(
        "DELETE FROM sprints WHERE id = ?1",
        params![sprint_id],
    )?;
    Ok(())
}

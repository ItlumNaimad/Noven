use super::connection::Database;
use super::models::KanbanColumn;
use rusqlite::params;

pub fn create_default_columns(db: &Database, project_id: &str) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let cols = vec![
        ("Backlog", "#64748b", 0, true, false),
        ("To Do", "#3b82f6", 1, false, false),
        ("In Progress", "#f59e0b", 2, false, false),
        ("Review", "#8b5cf6", 3, false, false),
        ("Done", "#22c55e", 4, false, true),
    ];
    let now = chrono::Utc::now().to_rfc3339();
    
    for (name, color, order, is_start, is_done) in cols {
        let id = crate::utils::id::generate_uuid();
        conn.execute(
            "INSERT INTO kanban_columns (id, project_id, name, color, sort_order, is_start, is_done, wip_limit, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![id, project_id, name, color, order, is_start, is_done, 0, now],
        )?;
    }
    Ok(())
}

pub fn list_columns(db: &Database, project_id: &str) -> Result<Vec<KanbanColumn>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare(
        "SELECT id, project_id, name, color, sort_order, is_done, is_start, wip_limit, created_at 
         FROM kanban_columns WHERE project_id = ?1 ORDER BY sort_order ASC"
    )?;
    
    let col_iter = stmt.query_map([project_id], |row| {
        Ok(KanbanColumn {
            id: row.get(0)?,
            project_id: row.get(1)?,
            name: row.get(2)?,
            color: row.get::<_, Option<String>>(3)?.unwrap_or_else(|| "#6366f1".to_string()),
            sort_order: row.get::<_, Option<i32>>(4)?.unwrap_or(0),
            is_done: row.get::<_, Option<i32>>(5)?.unwrap_or(0) == 1,
            is_start: row.get::<_, Option<i32>>(6)?.unwrap_or(0) == 1,
            wip_limit: row.get::<_, Option<i32>>(7)?.unwrap_or(0),
            created_at: row.get(8)?,
        })
    })?;

    let mut cols = Vec::new();
    for c in col_iter {
        cols.push(c?);
    }
    Ok(cols)
}

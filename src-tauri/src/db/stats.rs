use super::connection::Database;
use rusqlite::params;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct DailyCompletedStat {
    pub date: String,
    pub completed: i32,
}

pub fn get_daily_completed(db: &Database, project_id: &str, days: i32) -> Result<Vec<DailyCompletedStat>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare("
        SELECT date, tasks_completed 
        FROM daily_stats 
        WHERE project_id = ?1 
        ORDER BY date DESC 
        LIMIT ?2
    ")?;
    
    let iter = stmt.query_map(params![project_id, days], |row| {
        Ok(DailyCompletedStat {
            date: row.get(0)?,
            completed: row.get(1)?,
        })
    })?;

    let mut result = Vec::new();
    for item in iter {
        result.push(item?);
    }
    // Zwróćmy w kolejności chronologicznej (od najstarszego)
    result.reverse();
    Ok(result)
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ColumnDistributionStat {
    pub column_id: String,
    pub column_name: String,
    pub count: i32,
}

pub fn get_column_distribution(db: &Database, project_id: &str) -> Result<Vec<ColumnDistributionStat>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare("
        SELECT c.id, c.name, COUNT(t.id) as count
        FROM kanban_columns c
        LEFT JOIN tasks t ON c.id = t.column_id
        WHERE c.project_id = ?1
        GROUP BY c.id, c.name, c.sort_order
        ORDER BY c.sort_order ASC
    ")?;
    
    let iter = stmt.query_map(params![project_id], |row| {
        Ok(ColumnDistributionStat {
            column_id: row.get(0)?,
            column_name: row.get(1)?,
            count: row.get(2)?,
        })
    })?;

    let mut result = Vec::new();
    for item in iter {
        result.push(item?);
    }
    Ok(result)
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SprintVelocityStat {
    pub sprint_name: String,
    pub velocity: f64,
}

pub fn get_velocity_data(db: &Database, project_id: &str, limit: i32) -> Result<Vec<SprintVelocityStat>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare("
        SELECT name, IFNULL(velocity, 0.0) 
        FROM sprints 
        WHERE project_id = ?1 AND is_completed = 1 
        ORDER BY end_date DESC 
        LIMIT ?2
    ")?;
    
    let iter = stmt.query_map(params![project_id, limit], |row| {
        Ok(SprintVelocityStat {
            sprint_name: row.get(0)?,
            velocity: row.get(1)?,
        })
    })?;

    let mut result = Vec::new();
    for item in iter {
        result.push(item?);
    }
    result.reverse();
    Ok(result)
}

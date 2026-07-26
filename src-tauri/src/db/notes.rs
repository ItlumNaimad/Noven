use super::connection::Database;
use super::models::Note;
use rusqlite::params;
use std::sync::MutexGuard;

pub fn list_notes(db: &MutexGuard<rusqlite::Connection>, project_id: &str) -> Result<Vec<Note>, rusqlite::Error> {
    let mut stmt = db.prepare(
        "SELECT id, project_id, title, content, content_hash, created_at, updated_at 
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
        "SELECT id, project_id, title, content, content_hash, created_at, updated_at 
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
            })
        },
    )
}

pub fn create_note(
    db: &MutexGuard<rusqlite::Connection>,
    project_id: &str,
    title: &str,
    content: &str,
) -> Result<Note, rusqlite::Error> {
    let id = uuid::Uuid::new_v4().to_string();
    
    // Hash md5 dla prostej walidacji zmian (content_hash)
    let hash = format!("{:x}", md5::compute(content));

    db.execute(
        "INSERT INTO notes (id, project_id, title, content, content_hash, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, datetime('now'), datetime('now'))",
        params![id, project_id, title, content, hash],
    )?;

    get_note(db, &id)
}

pub fn update_note(
    db: &MutexGuard<rusqlite::Connection>,
    note_id: &str,
    title: Option<&str>,
    content: Option<&str>,
) -> Result<Note, rusqlite::Error> {
    if let Some(t) = title {
        db.execute(
            "UPDATE notes SET title = ?1, updated_at = datetime('now') WHERE id = ?2",
            params![t, note_id],
        )?;
    }

    if let Some(c) = content {
        let hash = format!("{:x}", md5::compute(c));
        db.execute(
            "UPDATE notes SET content = ?1, content_hash = ?2, updated_at = datetime('now') WHERE id = ?3",
            params![c, hash, note_id],
        )?;
    }

    get_note(db, note_id)
}

pub fn delete_note(db: &MutexGuard<rusqlite::Connection>, note_id: &str) -> Result<(), rusqlite::Error> {
    db.execute("DELETE FROM notes WHERE id = ?", params![note_id])?;
    Ok(())
}

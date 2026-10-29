use super::connection::Database;
use super::models::Project;
use rusqlite::params;

pub fn create_project(db: &Database, project: Project) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    conn.execute(
        "INSERT INTO projects (id, name, short_desc, icon_path, color, detailed_doc, has_sprints, created_at, updated_at, last_opened_at, sort_order, is_archived, cover_image, project_dir, target_date)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
        params![
            project.id,
            project.name,
            project.short_desc,
            project.icon_path,
            project.color,
            project.detailed_doc,
            project.has_sprints,
            project.created_at,
            project.updated_at,
            project.last_opened_at,
            project.sort_order,
            project.is_archived,
            project.cover_image,
            project.project_dir,
            project.target_date
        ],
    )?;
    Ok(())
}

pub fn list_projects(db: &Database) -> Result<Vec<Project>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare(
        "SELECT id, name, short_desc, icon_path, color, detailed_doc, has_sprints, created_at, updated_at, last_opened_at, sort_order, is_archived, cover_image, project_dir, target_date 
         FROM projects WHERE is_archived = 0 ORDER BY sort_order ASC, created_at DESC"
    )?;
    let project_iter = stmt.query_map([], |row| {
        Ok(Project {
            id: row.get(0)?,
            name: row.get(1)?,
            short_desc: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
            icon_path: row.get(3)?,
            color: row.get::<_, Option<String>>(4)?.unwrap_or_else(|| "#6366f1".to_string()),
            detailed_doc: row.get(5)?,
            has_sprints: row.get::<_, Option<i32>>(6)?.unwrap_or(0) == 1,
            created_at: row.get(7)?,
            updated_at: row.get(8)?,
            last_opened_at: row.get(9)?,
            sort_order: row.get::<_, Option<i32>>(10)?.unwrap_or(0),
            is_archived: row.get::<_, Option<i32>>(11)?.unwrap_or(0) == 1,
            cover_image: row.get(12)?,
            project_dir: row.get(13)?,
            target_date: row.get(14)?,
        })
    })?;

    let mut projects = Vec::new();
    for p in project_iter {
        projects.push(p?);
    }
    Ok(projects)
}

pub fn get_project(db: &Database, project_id: &str) -> Result<Project, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    conn.query_row(
        "SELECT id, name, short_desc, icon_path, color, detailed_doc, has_sprints, created_at, updated_at, last_opened_at, sort_order, is_archived, cover_image, project_dir, target_date 
         FROM projects WHERE id = ?1",
        [project_id],
        |row| {
            Ok(Project {
                id: row.get(0)?,
                name: row.get(1)?,
                short_desc: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                icon_path: row.get(3)?,
                color: row.get::<_, Option<String>>(4)?.unwrap_or_else(|| "#6366f1".to_string()),
                detailed_doc: row.get(5)?,
                has_sprints: row.get::<_, Option<i32>>(6)?.unwrap_or(0) == 1,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
                last_opened_at: row.get(9)?,
                sort_order: row.get::<_, Option<i32>>(10)?.unwrap_or(0),
                is_archived: row.get::<_, Option<i32>>(11)?.unwrap_or(0) == 1,
                cover_image: row.get(12)?,
                project_dir: row.get(13)?,
                target_date: row.get(14)?,
            })
        },
    )
}

pub fn update_project(db: &Database, project: Project) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let updated_at = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE projects SET name = ?1, short_desc = ?2, color = ?3, cover_image = ?4, project_dir = ?5, target_date = ?6, updated_at = ?7 
         WHERE id = ?8",
        params![
            project.name,
            project.short_desc,
            project.color,
            project.cover_image,
            project.project_dir,
            project.target_date,
            updated_at,
            project.id
        ],
    )?;
    Ok(())
}

pub fn set_project_dir(db: &Database, project_id: &str, project_dir: Option<&str>) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let updated_at = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE projects SET project_dir = ?1, updated_at = ?2 WHERE id = ?3",
        params![project_dir, updated_at, project_id],
    )?;
    Ok(())
}

pub fn delete_project(db: &Database, project_id: &str) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    conn.execute("DELETE FROM projects WHERE id = ?1", [project_id])?;
    Ok(())
}


pub fn set_project_target_date(db: &Database, project_id: &str, target_date: Option<&str>) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let updated_at = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE projects SET target_date = ?1, updated_at = ?2 WHERE id = ?3",
        params![target_date, updated_at, project_id],
    )?;
    Ok(())
}

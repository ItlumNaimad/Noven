use super::connection::Database;
use super::models::Project;
use rusqlite::params;

pub fn create_project(db: &Database, project: Project) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    conn.execute(
        "INSERT INTO projects (id, name, short_desc, icon_path, color, detailed_doc, has_sprints, created_at, updated_at, last_opened_at, sort_order, is_archived)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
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
            project.is_archived
        ],
    )?;
    Ok(())
}

pub fn list_projects(db: &Database) -> Result<Vec<Project>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare("SELECT id, name, short_desc, icon_path, color, detailed_doc, has_sprints, created_at, updated_at, last_opened_at, sort_order, is_archived FROM projects WHERE is_archived = 0 ORDER BY sort_order ASC")?;
    let project_iter = stmt.query_map([], |row| {
        Ok(Project {
            id: row.get(0)?,
            name: row.get(1)?,
            short_desc: row.get(2)?,
            icon_path: row.get(3)?,
            color: row.get(4)?,
            detailed_doc: row.get(5)?,
            has_sprints: row.get(6)?,
            created_at: row.get(7)?,
            updated_at: row.get(8)?,
            last_opened_at: row.get(9)?,
            sort_order: row.get(10)?,
            is_archived: row.get(11)?,
        })
    })?;

    let mut projects = Vec::new();
    for p in project_iter {
        projects.push(p?);
    }
    Ok(projects)
}

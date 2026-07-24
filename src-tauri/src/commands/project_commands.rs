use crate::db::connection::Database;
use crate::db::models::Project;
use crate::db::{projects, columns};
use tauri::State;

#[tauri::command]
pub fn create_project(db: State<'_, Database>, name: String, short_desc: String) -> Result<Project, String> {
    let project = Project {
        id: crate::utils::id::generate_uuid(),
        name,
        short_desc,
        icon_path: None,
        color: "#6366f1".to_string(),
        detailed_doc: None,
        has_sprints: false,
        created_at: chrono::Utc::now().to_rfc3339(),
        updated_at: chrono::Utc::now().to_rfc3339(),
        last_opened_at: None,
        sort_order: 0,
        is_archived: false,
    };
    
    projects::create_project(&db, project.clone()).map_err(|e| e.to_string())?;
    columns::create_default_columns(&db, &project.id).map_err(|e| e.to_string())?;
    
    Ok(project)
}

#[tauri::command]
pub fn list_projects(db: State<'_, Database>) -> Result<Vec<Project>, String> {
    projects::list_projects(&db).map_err(|e| e.to_string())
}

use crate::db::connection::Database;
use crate::db::sprints;
use crate::db::models::{Sprint, Task};
use tauri::State;

#[tauri::command]
pub fn create_sprint(db: State<'_, Database>, sprint: Sprint) -> Result<(), String> {
    sprints::create_sprint(&db, sprint).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_sprints(db: State<'_, Database>, project_id: String) -> Result<Vec<Sprint>, String> {
    sprints::list_sprints(&db, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn start_sprint(db: State<'_, Database>, sprint_id: String, project_id: String) -> Result<(), String> {
    sprints::start_sprint(&db, &sprint_id, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn end_sprint(db: State<'_, Database>, sprint_id: String, project_id: String, velocity: Option<f64>) -> Result<(), String> {
    sprints::end_sprint(&db, &sprint_id, &project_id, velocity).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_sprint(db: State<'_, Database>, sprint_id: String, name: String, goal: String, end_date: String) -> Result<(), String> {
    sprints::update_sprint(&db, &sprint_id, &name, &goal, &end_date).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_sprint(db: State<'_, Database>, sprint_id: String) -> Result<(), String> {
    sprints::delete_sprint(&db, &sprint_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn assign_task_to_sprint(
    db: State<'_, Database>,
    task_id: String,
    sprint_id: Option<String>,
) -> Result<(), String> {
    sprints::assign_task_to_sprint(&db, &task_id, sprint_id.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_sprint_tasks(db: State<'_, Database>, sprint_id: String) -> Result<Vec<Task>, String> {
    sprints::get_sprint_tasks(&db, &sprint_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_sprint(db: State<'_, Database>, sprint_id: String) -> Result<Option<Sprint>, String> {
    sprints::get_sprint(&db, &sprint_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_active_sprint(db: State<'_, Database>, project_id: Option<String>) -> Result<Option<Sprint>, String> {
    sprints::get_active_sprint(&db, project_id.as_deref()).map_err(|e| e.to_string())
}

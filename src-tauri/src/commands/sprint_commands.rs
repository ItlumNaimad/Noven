use crate::db::connection::Database;
use crate::db::models::{Sprint, Task};
use crate::db::sprints;
use crate::events::{EventBus, Source};
use crate::services::SprintService;
use tauri::State;

#[tauri::command]
pub fn create_sprint(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    sprint: Sprint,
) -> Result<(), String> {
    SprintService::create_sprint(&db, &event_bus, sprint, Source::Ui)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_sprints(db: State<'_, Database>, project_id: String) -> Result<Vec<Sprint>, String> {
    SprintService::list_sprints(&db, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn start_sprint(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    sprint_id: String,
    project_id: String,
) -> Result<(), String> {
    SprintService::start_sprint(&db, &event_bus, &sprint_id, &project_id, Source::Ui)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn end_sprint(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    sprint_id: String,
    project_id: String,
    velocity: Option<f64>,
) -> Result<(), String> {
    SprintService::end_sprint(&db, &event_bus, &sprint_id, &project_id, velocity, Source::Ui)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_sprint(
    db: State<'_, Database>,
    sprint_id: String,
    name: String,
    goal: String,
    end_date: String,
) -> Result<(), String> {
    sprints::update_sprint(&db, &sprint_id, &name, &goal, &end_date).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_sprint(db: State<'_, Database>, sprint_id: String) -> Result<(), String> {
    SprintService::delete_sprint(&db, &sprint_id).map_err(|e| e.to_string())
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
    SprintService::get_sprint_tasks(&db, &sprint_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_sprint(db: State<'_, Database>, sprint_id: String) -> Result<Option<Sprint>, String> {
    sprints::get_sprint(&db, &sprint_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_active_sprint(
    db: State<'_, Database>,
    project_id: Option<String>,
) -> Result<Option<Sprint>, String> {
    sprints::get_active_sprint(&db, project_id.as_deref()).map_err(|e| e.to_string())
}

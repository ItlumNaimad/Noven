use crate::db::connection::Database;
use crate::db::models::{Task, Priority};
use crate::db::tasks;
use tauri::State;
use std::str::FromStr;

#[tauri::command]
pub fn create_task(
    db: State<'_, Database>,
    project_id: String,
    column_id: String,
    title: String,
    description: String,
    priority: String,
    source: String,
) -> Result<Task, String> {
    let task = Task {
        id: String::new(),
        project_id,
        column_id,
        sprint_id: None,
        title,
        description,
        priority: Priority::from_str(&priority).unwrap_or(Priority::None),
        sort_order: 0,
        created_at: String::new(),
        updated_at: String::new(),
        completed_at: None,
        due_date: None,
        estimated_hours: None,
        actual_hours: None,
        is_active: false,
        source,
        sync_status: "synced".to_string(),
    };
    
    tasks::create_task(&db, task).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_tasks(db: State<'_, Database>, project_id: String) -> Result<Vec<Task>, String> {
    tasks::list_tasks(&db, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_task(db: State<'_, Database>, task: Task) -> Result<(), String> {
    tasks::update_task(&db, task).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn move_task(
    db: State<'_, Database>,
    task_id: String,
    new_column_id: String,
    new_sort_order: i32,
    source: String,
) -> Result<(), String> {
    tasks::move_task(&db, &task_id, &new_column_id, new_sort_order, &source)
        .map_err(|e| e.to_string())
}

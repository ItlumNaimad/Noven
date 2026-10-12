use crate::db::connection::Database;
use crate::db::models::{Task, Priority};
use crate::db::tasks;
use tauri::{AppHandle, Emitter, State};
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
    assignee_id: Option<String>,
    due_date: Option<String>,
    estimated_hours: Option<f64>,
    sprint_id: Option<String>,
) -> Result<Task, String> {
    let task = Task {
        id: String::new(),
        short_id: None,
        project_id,
        column_id,
        sprint_id,
        title,
        description,
        priority: Priority::from_str(&priority).unwrap_or(Priority::None),
        sort_order: 0,
        created_at: String::new(),
        updated_at: String::new(),
        completed_at: None,
        due_date,
        estimated_hours,
        actual_hours: None,
        is_active: false,
        nvt_source_id: None,
        nvt_checkbox_id: None,
        source,
        sync_status: "synced".to_string(),
        assignee_id,
    };
    
    tasks::create_task(&db, task).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_tasks(db: State<'_, Database>, project_id: String) -> Result<Vec<Task>, String> {
    tasks::list_tasks(&db, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_all_tasks(db: State<'_, Database>) -> Result<Vec<Task>, String> {
    tasks::list_all_tasks(&db).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_task(db: State<'_, Database>, task: Task) -> Result<(), String> {
    tasks::update_task(&db, task).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_task(db: State<'_, Database>, task_id: String) -> Result<(), String> {
    tasks::delete_task(&db, &task_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn move_task(
    app: AppHandle,
    db: State<'_, Database>,
    task_id: String,
    new_column_id: String,
    new_sort_order: i32,
    source: String,
) -> Result<Task, String> {
    let task = tasks::move_task(&db, &task_id, &new_column_id, new_sort_order, &source)
        .map_err(|e| e.to_string())?;

    let _ = app.emit("task-moved", &task);
    Ok(task)
}

#[tauri::command]
pub fn log_task_work(
    app: AppHandle,
    db: State<'_, Database>,
    task_id: String,
    hours: f64,
) -> Result<Task, String> {
    let task = tasks::log_task_work(&db, &task_id, hours).map_err(|e| e.to_string())?;
    let _ = app.emit("task-updated", &task);
    Ok(task)
}

#[tauri::command]
pub fn quick_complete_task(
    app: AppHandle,
    db: State<'_, Database>,
    task_id: String,
) -> Result<Task, String> {
    let task = tasks::quick_complete_task(&db, &task_id).map_err(|e| e.to_string())?;
    let _ = app.emit("task-moved", &task);
    let _ = app.emit("task-updated", &task);
    Ok(task)
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct CreateTaskBatchItem {
    pub title: String,
    pub description: Option<String>,
    pub priority: Option<String>,
    pub estimated_hours: Option<f64>,
    pub due_date: Option<String>,
}

#[tauri::command]
pub fn create_tasks_batch(
    app: AppHandle,
    db: State<'_, Database>,
    project_id: String,
    column_id: String,
    tasks: Vec<CreateTaskBatchItem>,
    source: Option<String>,
) -> Result<Vec<Task>, String> {
    let source_str = source.unwrap_or_else(|| "novus".to_string());
    let mut created_tasks = Vec::new();

    for (idx, item) in tasks.into_iter().enumerate() {
        let task = Task {
            id: String::new(),
            short_id: None,
            project_id: project_id.clone(),
            column_id: column_id.clone(),
            sprint_id: None,
            title: item.title,
            description: item.description.unwrap_or_default(),
            priority: Priority::from_str(&item.priority.unwrap_or_else(|| "medium".to_string())).unwrap_or(Priority::Medium),
            sort_order: idx as i32,
            created_at: String::new(),
            updated_at: String::new(),
            completed_at: None,
            due_date: item.due_date,
            estimated_hours: item.estimated_hours,
            actual_hours: None,
            is_active: false,
            nvt_source_id: None,
            nvt_checkbox_id: None,
            source: source_str.clone(),
            sync_status: "synced".to_string(),
            assignee_id: None,
        };

        let created = tasks::create_task(&db, task).map_err(|e| e.to_string())?;
        created_tasks.push(created);
    }

    let _ = app.emit("task-created", ());
    Ok(created_tasks)
}


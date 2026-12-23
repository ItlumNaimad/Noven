use crate::db::connection::Database;
use crate::db::models::{Priority, Task};
use crate::events::{EventBus, Source};
use crate::services::TaskService;
use tauri::{AppHandle, Emitter, State};
use std::str::FromStr;

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn create_task(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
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
    let src = source.parse::<Source>().unwrap_or(Source::Ui);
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
        source: src.to_string(),
        sync_status: "synced".to_string(),
        assignee_id,
        scheduled_date: None,
    };

    TaskService::create_task(&db, &event_bus, task, src).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_tasks(db: State<'_, Database>, project_id: String) -> Result<Vec<Task>, String> {
    TaskService::list_tasks(&db, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_all_tasks(db: State<'_, Database>) -> Result<Vec<Task>, String> {
    TaskService::list_all_tasks(&db).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_task(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    task: Task,
) -> Result<(), String> {
    TaskService::update_task(&db, &event_bus, task, Source::Ui)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_task(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    task_id: String,
) -> Result<(), String> {
    TaskService::delete_task(&db, &event_bus, &task_id, None, Source::Ui).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn move_task(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    task_id: String,
    new_column_id: String,
    new_sort_order: i32,
    source: String,
) -> Result<Task, String> {
    let src = source.parse::<Source>().unwrap_or(Source::Ui);
    TaskService::move_task(&db, &event_bus, &task_id, &new_column_id, new_sort_order, src)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn log_task_work(
    app: AppHandle,
    db: State<'_, Database>,
    task_id: String,
    hours: f64,
) -> Result<Task, String> {
    let task = crate::db::tasks::log_task_work(&db, &task_id, hours).map_err(|e| e.to_string())?;
    let _ = app.emit("task-updated", &task);
    Ok(task)
}

#[tauri::command]
pub fn quick_complete_task(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    task_id: String,
) -> Result<Task, String> {
    let task = crate::db::tasks::quick_complete_task(&db, &task_id).map_err(|e| e.to_string())?;
    event_bus.publish(
        crate::events::DomainEvent::TaskUpdated(task.clone()),
        Source::Ui,
    );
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
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    project_id: String,
    column_id: String,
    tasks: Vec<CreateTaskBatchItem>,
    source: Option<String>,
) -> Result<Vec<Task>, String> {
    let src = source
        .as_deref()
        .unwrap_or("novus")
        .parse::<Source>()
        .unwrap_or(Source::Novus);

    let batch: Vec<Task> = tasks
        .into_iter()
        .enumerate()
        .map(|(idx, item)| Task {
            id: String::new(),
            short_id: None,
            project_id: project_id.clone(),
            column_id: column_id.clone(),
            sprint_id: None,
            title: item.title,
            description: item.description.unwrap_or_default(),
            priority: Priority::from_str(&item.priority.unwrap_or_else(|| "medium".to_string()))
                .unwrap_or(Priority::Medium),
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
            source: src.to_string(),
            sync_status: "synced".to_string(),
            assignee_id: None,
            scheduled_date: None,
        })
        .collect();

    TaskService::create_tasks_batch(&db, &event_bus, batch, src).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_task_relations(
    db: State<'_, Database>,
    task_id: String,
    project_id: Option<String>,
) -> Result<crate::db::task_relations::TaskRelationsResponse, String> {
    crate::db::task_relations::list_task_relations(&db, &task_id, project_id.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_project_relation_summaries(
    db: State<'_, Database>,
    project_id: String,
) -> Result<Vec<crate::db::task_relations::TaskRelationsSummary>, String> {
    crate::db::task_relations::list_project_relation_summaries(&db, &project_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn add_task_relation(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    task_id: String,
    related_task_id: String,
    relation_type: String,
    project_id: Option<String>,
    source: Option<String>,
) -> Result<crate::db::task_relations::TaskRelationItem, String> {
    let src = source
        .as_deref()
        .unwrap_or("ui")
        .parse::<Source>()
        .unwrap_or(Source::Ui);
    let (item, proj_id) = crate::db::task_relations::add_task_relation(
        &db,
        &task_id,
        &related_task_id,
        &relation_type,
        project_id.as_deref(),
    )
    .map_err(|e| e.to_string())?;
    event_bus.publish(
        crate::events::DomainEvent::TaskRelationsUpdated {
            task_id: item.task_id.clone(),
            project_id: proj_id,
        },
        src,
    );
    Ok(item)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn remove_task_relation(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    task_id: String,
    related_task_id: Option<String>,
    relation_type: Option<String>,
    relation_id: Option<String>,
    project_id: Option<String>,
    source: Option<String>,
) -> Result<(), String> {
    let src = source
        .as_deref()
        .unwrap_or("ui")
        .parse::<Source>()
        .unwrap_or(Source::Ui);
    let (_deleted, real_task_id, proj_id) = crate::db::task_relations::remove_task_relation(
        &db,
        &task_id,
        related_task_id.as_deref(),
        relation_type.as_deref(),
        relation_id.as_deref(),
        project_id.as_deref(),
    )
    .map_err(|e| e.to_string())?;
    event_bus.publish(
        crate::events::DomainEvent::TaskRelationsUpdated {
            task_id: real_task_id,
            project_id: proj_id,
        },
        src,
    );
    Ok(())
}

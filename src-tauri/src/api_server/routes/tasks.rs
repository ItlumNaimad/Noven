use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use crate::api_server::error::ApiError;
use crate::api_server::routes::AppState;
use crate::db::models::{Priority, Task};
use crate::events::Source;
use crate::services::TaskService;
use std::str::FromStr;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/projects/:pid/tasks", get(list_tasks).post(create_task))
        .route("/api/projects/:pid/tasks/:tid", get(get_task).put(update_task).delete(delete_task))
        .route("/api/projects/:pid/tasks/:tid/move", post(move_task))
        .route("/api/projects/:pid/tasks/:tid/schedule", post(schedule_task_handler))
        .route("/api/projects/:pid/tasks/:tid/complete", post(complete_task_handler))
}

#[derive(Deserialize)]
pub struct TaskListQuery {
    pub column_id: Option<String>,
    pub sprint_id: Option<String>,
}

async fn list_tasks(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    Query(query): Query<TaskListQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let mut tasks = TaskService::list_tasks(&state.db, &pid)?;

    if let Some(col) = query.column_id {
        tasks.retain(|t| t.column_id == col);
    }
    if let Some(sp) = query.sprint_id {
        tasks.retain(|t| t.sprint_id.as_deref() == Some(&sp));
    }

    Ok(Json(tasks))
}

async fn get_task(
    State(state): State<AppState>,
    Path((_pid, tid)): Path<(String, String)>,
) -> Result<impl IntoResponse, ApiError> {
    let task = TaskService::get_task(&state.db, &tid)?;
    Ok(Json(task))
}

#[derive(Deserialize)]
pub struct CreateTaskPayload {
    pub title: String,
    pub column_id: Option<String>,
    pub column_name: Option<String>,
    pub priority: Option<String>,
    pub description: Option<String>,
    pub estimated_hours: Option<f64>,
    pub due_date: Option<String>,
    pub scheduled_date: Option<String>,
    pub sprint_id: Option<String>,
    pub source: Option<String>,
}

async fn create_task(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    Json(payload): Json<CreateTaskPayload>,
) -> Result<impl IntoResponse, ApiError> {
    // Rozwiąż column_id (jeśli podano column_name lub brak column_id)
    let column_id = if let Some(col_id) = payload.column_id {
        col_id
    } else if let Some(col_name) = payload.column_name {
        state.db.read(|conn| {
            conn.query_row(
                "SELECT id FROM kanban_columns WHERE project_id = ?1 AND LOWER(name) = LOWER(?2) LIMIT 1",
                [&pid, &col_name],
                |r| r.get(0),
            )
        })?
    } else {
        state.db.read(|conn| {
            conn.query_row(
                "SELECT id FROM kanban_columns WHERE project_id = ?1 ORDER BY is_start DESC, sort_order ASC LIMIT 1",
                [&pid],
                |r| r.get(0),
            )
        })?
    };

    let source = payload
        .source
        .as_deref()
        .unwrap_or("api")
        .parse::<Source>()
        .unwrap_or(Source::Mcp);

    let task = Task {
        id: uuid::Uuid::new_v4().to_string(),
        short_id: None,
        project_id: pid,
        column_id,
        sprint_id: payload.sprint_id,
        title: payload.title,
        description: payload.description.unwrap_or_default(),
        priority: Priority::from_str(payload.priority.as_deref().unwrap_or("none"))
            .unwrap_or(Priority::None),
        sort_order: 0,
        created_at: String::new(),
        updated_at: String::new(),
        completed_at: None,
        due_date: payload.due_date,
        estimated_hours: payload.estimated_hours,
        actual_hours: None,
        is_active: false,
        nvt_source_id: None,
        nvt_checkbox_id: None,
        source: source.to_string(),
        sync_status: "synced".to_string(),
        assignee_id: None,
        scheduled_date: payload.scheduled_date.filter(|s| !s.trim().is_empty()),
    };

    let created = TaskService::create_task(&state.db, &state.event_bus, task, source)?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[derive(Deserialize)]
pub struct UpdateTaskPayload {
    pub title: Option<String>,
    pub description: Option<String>,
    pub priority: Option<String>,
    pub sprint_id: Option<String>,
    pub due_date: Option<String>,
    pub scheduled_date: Option<String>,
    pub column_id: Option<String>,
    pub estimated_hours: Option<f64>,
    pub actual_hours: Option<f64>,
    pub assignee_id: Option<String>,
    pub source: Option<String>,
}

async fn update_task(
    State(state): State<AppState>,
    Path((pid, tid)): Path<(String, String)>,
    Json(payload): Json<UpdateTaskPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let mut task = TaskService::get_task(&state.db, &tid)?;
    if task.project_id != pid {
        return Err(ApiError::NotFound("Zadanie nie należy do projektu".to_string()));
    }

    if let Some(t) = payload.title {
        task.title = t;
    }
    if let Some(d) = payload.description {
        task.description = d;
    }
    if let Some(p) = payload.priority {
        task.priority = Priority::from_str(&p).unwrap_or(Priority::None);
    }
    if let Some(s) = payload.sprint_id {
        task.sprint_id = if s.trim().is_empty() || s.eq_ignore_ascii_case("none") {
            None
        } else {
            Some(s)
        };
    }
    if let Some(dd) = payload.due_date {
        task.due_date = if dd.trim().is_empty() { None } else { Some(dd) };
    }
    if let Some(sd) = payload.scheduled_date {
        task.scheduled_date = if sd.trim().is_empty() { None } else { Some(sd) };
    }
    if let Some(eh) = payload.estimated_hours {
        task.estimated_hours = Some(eh);
    }
    if let Some(ah) = payload.actual_hours {
        task.actual_hours = Some(ah);
    }
    if let Some(aid) = payload.assignee_id {
        task.assignee_id = if aid.trim().is_empty() { None } else { Some(aid) };
    }

    let source = payload
        .source
        .as_deref()
        .unwrap_or("api")
        .parse::<Source>()
        .unwrap_or(Source::Mcp);

    let new_col = payload.column_id.filter(|c| !c.trim().is_empty());
    let should_move = new_col.as_deref().is_some_and(|c| c != task.column_id);

    let mut updated = TaskService::update_task(&state.db, &state.event_bus, task, source)?;
    if should_move {
        if let Some(target_col) = new_col {
            updated = TaskService::move_task(&state.db, &state.event_bus, &updated.id, &target_col, updated.sort_order, source)?;
        }
    }
    Ok(Json(updated))
}

#[derive(Deserialize)]
pub struct MoveTaskPayload {
    #[serde(alias = "new_column_id")]
    pub target_column_id: Option<String>,
    pub target_column_name: Option<String>,
    pub sort_order: Option<i32>,
    pub source: Option<String>,
}

async fn move_task(
    State(state): State<AppState>,
    Path((pid, tid)): Path<(String, String)>,
    Json(payload): Json<MoveTaskPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let target_col = if let Some(cid) = payload.target_column_id {
        cid
    } else if let Some(cname) = payload.target_column_name {
        state.db.read(|conn| {
            conn.query_row(
                "SELECT id FROM kanban_columns WHERE project_id = ?1 AND LOWER(name) = LOWER(?2) LIMIT 1",
                [&pid, &cname],
                |r| r.get(0),
            )
        })?
    } else {
        return Err(ApiError::BadRequest("Wymagane target_column_id lub target_column_name".to_string()));
    };

    let source = payload
        .source
        .as_deref()
        .unwrap_or("api")
        .parse::<Source>()
        .unwrap_or(Source::Mcp);

    let moved = TaskService::move_task(
        &state.db,
        &state.event_bus,
        &tid,
        &target_col,
        payload.sort_order.unwrap_or(0),
        source,
    )?;

    Ok(Json(moved))
}

async fn delete_task(
    State(state): State<AppState>,
    Path((pid, tid)): Path<(String, String)>,
) -> Result<impl IntoResponse, ApiError> {
    TaskService::delete_task(&state.db, &state.event_bus, &tid, Some(&pid), Source::Mcp)?;
    Ok(Json(serde_json::json!({ "success": true })))
}

#[derive(Deserialize)]
pub struct ScheduleTaskPayload {
    pub scheduled_date: Option<String>,
}

async fn schedule_task_handler(
    State(state): State<AppState>,
    Path((pid, tid)): Path<(String, String)>,
    Json(payload): Json<ScheduleTaskPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let existing = TaskService::get_task(&state.db, &tid)?;
    if existing.project_id != pid {
        return Err(ApiError::NotFound("Zadanie nie należy do projektu".to_string()));
    }
    let clean_date = payload.scheduled_date.filter(|s| !s.trim().is_empty());
    let updated = crate::db::tasks::schedule_task(&state.db, &existing.id, clean_date.as_deref())?;
    state.event_bus.publish(crate::events::DomainEvent::TaskUpdated(updated.clone()), Source::Mcp);
    Ok(Json(updated))
}

async fn complete_task_handler(
    State(state): State<AppState>,
    Path((pid, tid)): Path<(String, String)>,
) -> Result<impl IntoResponse, ApiError> {
    let existing = TaskService::get_task(&state.db, &tid)?;
    if existing.project_id != pid {
        return Err(ApiError::NotFound("Zadanie nie należy do projektu".to_string()));
    }
    let updated = crate::db::tasks::quick_complete_task(&state.db, &existing.id)?;
    state.event_bus.publish(crate::events::DomainEvent::TaskUpdated(updated.clone()), Source::Mcp);
    Ok(Json(updated))
}

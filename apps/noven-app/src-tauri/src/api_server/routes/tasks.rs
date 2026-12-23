use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use crate::api_server::error::ApiError;
use crate::api_server::routes::{check_optimistic_timestamp, resolve_request_source, AppState};
use crate::db::models::{Priority, Task};
use crate::services::TaskService;
use std::collections::HashSet;
use std::str::FromStr;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/projects/:pid/tasks", get(list_tasks).post(create_task))
        .route("/api/projects/:pid/tasks/batch", post(batch_tasks))
        .route("/api/projects/:pid/tasks/:tid", get(get_task).put(update_task).delete(delete_task))
        .route("/api/projects/:pid/tasks/:tid/move", post(move_task))
        .route("/api/projects/:pid/tasks/:tid/schedule", post(schedule_task_handler))
        .route("/api/projects/:pid/tasks/:tid/complete", post(complete_task_handler))
        .route(
            "/api/projects/:pid/tasks/:tid/relations",
            get(list_task_relations_handler)
                .post(add_task_relation_handler)
                .delete(delete_task_relation_handler),
        )
        .route(
            "/api/projects/:pid/tasks/:tid/relations/:rid",
            axum::routing::delete(delete_task_relation_by_id_handler),
        )
}

#[derive(Deserialize)]
pub struct TaskListQuery {
    pub column_id: Option<String>,
    pub sprint_id: Option<String>,
    pub priority: Option<String>,
    pub status: Option<String>,
    pub overdue: Option<String>,
    pub search: Option<String>,
    pub assignee_id: Option<String>,
}

fn is_task_done(task: &Task, done_col_ids: &HashSet<String>) -> bool {
    task.completed_at.is_some() || done_col_ids.contains(&task.column_id)
}

fn is_task_overdue(task: &Task, done_col_ids: &HashSet<String>, today: &str) -> bool {
    if is_task_done(task, done_col_ids) {
        return false;
    }
    task.due_date
        .as_deref()
        .map(str::trim)
        .filter(|d| !d.is_empty())
        .is_some_and(|d| {
            let day = d.get(..10).unwrap_or(d);
            day < today
        })
}

async fn list_tasks(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    Query(query): Query<TaskListQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let mut tasks = TaskService::list_tasks(&state.db, &pid)?;

    if let Some(col) = query.column_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        tasks.retain(|t| t.column_id == col);
    }
    if let Some(sp) = query.sprint_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        tasks.retain(|t| t.sprint_id.as_deref() == Some(sp));
    }
    if let Some(prio) = query.priority.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let allowed: Vec<String> = prio
            .split(',')
            .map(|p| p.trim().to_ascii_lowercase())
            .filter(|p| !p.is_empty())
            .collect();
        tasks.retain(|t| allowed.iter().any(|p| p == t.priority.as_str()));
    }

    let status_filter = query.status.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let overdue_filter = query.overdue.as_deref().map(str::trim).filter(|s| !s.is_empty());

    if status_filter.is_some() || overdue_filter.is_some() {
        let done_col_ids: HashSet<String> = state.db.read(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id FROM kanban_columns WHERE project_id = ?1 AND is_done = 1",
            )?;
            let rows = stmt.query_map([&pid], |r| r.get::<_, String>(0))?;
            let mut set = HashSet::new();
            for r in rows {
                set.insert(r?);
            }
            Ok(set)
        })?;

        if let Some(status) = status_filter {
            match status.to_ascii_lowercase().as_str() {
                "done" => tasks.retain(|t| is_task_done(t, &done_col_ids)),
                "open" => tasks.retain(|t| !is_task_done(t, &done_col_ids)),
                _ => {
                    return Err(ApiError::BadRequest(
                        "Nieprawidłowy parametr status (dozwolone: open, done)".to_string(),
                    ));
                }
            }
        }

        if let Some(overdue) = overdue_filter {
            let today = chrono::Local::now()
                .naive_local()
                .date()
                .format("%Y-%m-%d")
                .to_string();
            match overdue.to_ascii_lowercase().as_str() {
                "true" | "1" | "yes" => {
                    tasks.retain(|t| is_task_overdue(t, &done_col_ids, &today));
                }
                "false" | "0" | "no" => {
                    tasks.retain(|t| !is_task_overdue(t, &done_col_ids, &today));
                }
                _ => {
                    return Err(ApiError::BadRequest(
                        "Nieprawidłowy parametr overdue (dozwolone: true, false)".to_string(),
                    ));
                }
            }
        }
    }

    if let Some(search) = query.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let q = search.to_lowercase();
        tasks.retain(|t| {
            t.title.to_lowercase().contains(&q)
                || t.description.to_lowercase().contains(&q)
                || t.short_id
                    .as_deref()
                    .is_some_and(|sid| sid.to_lowercase().contains(&q))
        });
    }

    if let Some(aid) = query.assignee_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        if aid.eq_ignore_ascii_case("unassigned") || aid.eq_ignore_ascii_case("none") {
            tasks.retain(|t| t.assignee_id.is_none());
        } else {
            tasks.retain(|t| t.assignee_id.as_deref() == Some(aid));
        }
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

async fn resolve_column_id(
    db: &crate::db::connection::Database,
    pid: &str,
    column_id: Option<String>,
    column_name: Option<String>,
    fallback_start: bool,
) -> Result<String, ApiError> {
    if let Some(cid) = column_id.filter(|s| !s.trim().is_empty()) {
        Ok(cid)
    } else if let Some(cname) = column_name.filter(|s| !s.trim().is_empty()) {
        db.read(|conn| {
            conn.query_row(
                "SELECT id FROM kanban_columns WHERE project_id = ?1 AND LOWER(name) = LOWER(?2) LIMIT 1",
                [pid, &cname],
                |r| r.get(0),
            )
        })
        .map_err(Into::into)
    } else if fallback_start {
        db.read(|conn| {
            conn.query_row(
                "SELECT id FROM kanban_columns WHERE project_id = ?1 ORDER BY is_start DESC, sort_order ASC LIMIT 1",
                [pid],
                |r| r.get(0),
            )
        })
        .map_err(Into::into)
    } else {
        Err(ApiError::BadRequest(
            "Wymagane target_column_id lub target_column_name".to_string(),
        ))
    }
}

async fn create_task(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<CreateTaskPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let column_id = resolve_column_id(&state.db, &pid, payload.column_id, payload.column_name, true).await?;
    let source = resolve_request_source(&headers, payload.source.as_deref());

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
    pub base_updated_at: Option<String>,
}

async fn update_task(
    State(state): State<AppState>,
    Path((pid, tid)): Path<(String, String)>,
    headers: HeaderMap,
    Json(payload): Json<UpdateTaskPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let mut task = TaskService::get_task(&state.db, &tid)?;
    if task.project_id != pid {
        return Err(ApiError::NotFound("Zadanie nie należy do projektu".to_string()));
    }
    check_optimistic_timestamp(payload.base_updated_at.as_deref(), &task.updated_at, "zadania")?;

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

    let source = resolve_request_source(&headers, payload.source.as_deref());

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
    headers: HeaderMap,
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

    let source = resolve_request_source(&headers, payload.source.as_deref());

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
    headers: HeaderMap,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, None);
    TaskService::delete_task(&state.db, &state.event_bus, &tid, Some(&pid), source)?;
    Ok(Json(serde_json::json!({ "success": true })))
}

#[derive(Deserialize)]
pub struct ScheduleTaskPayload {
    pub scheduled_date: Option<String>,
    pub source: Option<String>,
}

async fn schedule_task_handler(
    State(state): State<AppState>,
    Path((pid, tid)): Path<(String, String)>,
    headers: HeaderMap,
    Json(payload): Json<ScheduleTaskPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let existing = TaskService::get_task(&state.db, &tid)?;
    if existing.project_id != pid {
        return Err(ApiError::NotFound("Zadanie nie należy do projektu".to_string()));
    }
    let source = resolve_request_source(&headers, payload.source.as_deref());
    let clean_date = payload.scheduled_date.filter(|s| !s.trim().is_empty());
    let updated = crate::db::tasks::schedule_task(&state.db, &existing.id, clean_date.as_deref())?;
    state.event_bus.publish(crate::events::DomainEvent::TaskUpdated(updated.clone()), source);
    Ok(Json(updated))
}

async fn complete_task_handler(
    State(state): State<AppState>,
    Path((pid, tid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, ApiError> {
    let existing = TaskService::get_task(&state.db, &tid)?;
    if existing.project_id != pid {
        return Err(ApiError::NotFound("Zadanie nie należy do projektu".to_string()));
    }
    let source = resolve_request_source(&headers, None);
    let updated = crate::db::tasks::quick_complete_task(&state.db, &existing.id)?;
    state.event_bus.publish(crate::events::DomainEvent::TaskUpdated(updated.clone()), source);
    Ok(Json(updated))
}

#[derive(Deserialize)]
pub struct BatchTasksPayload {
    pub operations: Vec<BatchTaskOperation>,
    pub source: Option<String>,
}

#[derive(Deserialize)]
pub struct BatchTaskOperation {
    pub op: String,
    pub task_id: Option<String>,
    pub title: Option<String>,
    pub description: Option<String>,
    pub column_id: Option<String>,
    pub column_name: Option<String>,
    #[serde(alias = "new_column_id")]
    pub target_column_id: Option<String>,
    pub target_column_name: Option<String>,
    pub sort_order: Option<i32>,
    pub priority: Option<String>,
    pub estimated_hours: Option<f64>,
    pub actual_hours: Option<f64>,
    pub due_date: Option<String>,
    pub scheduled_date: Option<String>,
    pub sprint_id: Option<String>,
    pub assignee_id: Option<String>,
    pub base_updated_at: Option<String>,
}

#[derive(serde::Serialize)]
struct BatchTaskItemResult {
    index: usize,
    op: String,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    task_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    task: Option<Task>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

async fn execute_batch_op(
    state: &AppState,
    pid: &str,
    item: BatchTaskOperation,
    source: crate::events::Source,
) -> Result<Task, ApiError> {
    match item.op.trim().to_ascii_lowercase().as_str() {
        "create" => {
            let title = item
                .title
                .map(|t| t.trim().to_string())
                .filter(|t| !t.is_empty())
                .ok_or_else(|| ApiError::BadRequest("Operacja 'create' wymaga pola 'title'".to_string()))?;
            let column_id = resolve_column_id(
                &state.db,
                pid,
                item.column_id.or(item.target_column_id),
                item.column_name.or(item.target_column_name),
                true,
            )
            .await?;

            let task = Task {
                id: uuid::Uuid::new_v4().to_string(),
                short_id: None,
                project_id: pid.to_string(),
                column_id,
                sprint_id: item.sprint_id.filter(|s| !s.trim().is_empty() && !s.eq_ignore_ascii_case("none")),
                title,
                description: item.description.unwrap_or_default(),
                priority: Priority::from_str(item.priority.as_deref().unwrap_or("none"))
                    .unwrap_or(Priority::None),
                sort_order: item.sort_order.unwrap_or(0),
                created_at: String::new(),
                updated_at: String::new(),
                completed_at: None,
                due_date: item.due_date.filter(|s| !s.trim().is_empty()),
                estimated_hours: item.estimated_hours,
                actual_hours: item.actual_hours,
                is_active: false,
                nvt_source_id: None,
                nvt_checkbox_id: None,
                source: source.to_string(),
                sync_status: "synced".to_string(),
                assignee_id: item.assignee_id.filter(|s| !s.trim().is_empty()),
                scheduled_date: item.scheduled_date.filter(|s| !s.trim().is_empty()),
            };

            TaskService::create_task(&state.db, &state.event_bus, task, source).map_err(Into::into)
        }
        "update" => {
            let tid = item
                .task_id
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| ApiError::BadRequest("Operacja 'update' wymaga pola 'task_id'".to_string()))?;
            let mut task = TaskService::get_task(&state.db, &tid)?;
            if task.project_id != pid {
                return Err(ApiError::NotFound("Zadanie nie należy do projektu".to_string()));
            }
            check_optimistic_timestamp(item.base_updated_at.as_deref(), &task.updated_at, "zadania")?;

            if let Some(t) = item.title {
                task.title = t;
            }
            if let Some(d) = item.description {
                task.description = d;
            }
            if let Some(p) = item.priority {
                task.priority = Priority::from_str(&p).unwrap_or(Priority::None);
            }
            if let Some(s) = item.sprint_id {
                task.sprint_id = if s.trim().is_empty() || s.eq_ignore_ascii_case("none") {
                    None
                } else {
                    Some(s)
                };
            }
            if let Some(dd) = item.due_date {
                task.due_date = if dd.trim().is_empty() { None } else { Some(dd) };
            }
            if let Some(sd) = item.scheduled_date {
                task.scheduled_date = if sd.trim().is_empty() { None } else { Some(sd) };
            }
            if let Some(eh) = item.estimated_hours {
                task.estimated_hours = Some(eh);
            }
            if let Some(ah) = item.actual_hours {
                task.actual_hours = Some(ah);
            }
            if let Some(aid) = item.assignee_id {
                task.assignee_id = if aid.trim().is_empty() { None } else { Some(aid) };
            }

            let target_col_id = if item.column_id.is_some()
                || item.column_name.is_some()
                || item.target_column_id.is_some()
                || item.target_column_name.is_some()
            {
                Some(
                    resolve_column_id(
                        &state.db,
                        pid,
                        item.target_column_id.or(item.column_id),
                        item.target_column_name.or(item.column_name),
                        false,
                    )
                    .await?,
                )
            } else {
                None
            };

            let should_move = target_col_id.as_deref().is_some_and(|c| c != task.column_id);
            let mut updated = TaskService::update_task(&state.db, &state.event_bus, task, source)?;
            if should_move {
                if let Some(col_id) = target_col_id {
                    updated = TaskService::move_task(
                        &state.db,
                        &state.event_bus,
                        &updated.id,
                        &col_id,
                        item.sort_order.unwrap_or(updated.sort_order),
                        source,
                    )?;
                }
            }
            Ok(updated)
        }
        "move" => {
            let tid = item
                .task_id
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| ApiError::BadRequest("Operacja 'move' wymaga pola 'task_id'".to_string()))?;
            let existing = TaskService::get_task(&state.db, &tid)?;
            if existing.project_id != pid {
                return Err(ApiError::NotFound("Zadanie nie należy do projektu".to_string()));
            }
            let target_col = resolve_column_id(
                &state.db,
                pid,
                item.target_column_id.or(item.column_id),
                item.target_column_name.or(item.column_name),
                false,
            )
            .await?;
            TaskService::move_task(
                &state.db,
                &state.event_bus,
                &existing.id,
                &target_col,
                item.sort_order.unwrap_or(0),
                source,
            )
            .map_err(Into::into)
        }
        "complete" => {
            let tid = item
                .task_id
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| ApiError::BadRequest("Operacja 'complete' wymaga pola 'task_id'".to_string()))?;
            let existing = TaskService::get_task(&state.db, &tid)?;
            if existing.project_id != pid {
                return Err(ApiError::NotFound("Zadanie nie należy do projektu".to_string()));
            }
            let updated = crate::db::tasks::quick_complete_task(&state.db, &existing.id)?;
            state.event_bus.publish(
                crate::events::DomainEvent::TaskUpdated(updated.clone()),
                source,
            );
            Ok(updated)
        }
        other => Err(ApiError::BadRequest(format!(
            "Nieznana operacja batch '{other}' (dozwolone: create, update, move, complete)"
        ))),
    }
}

async fn batch_tasks(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<BatchTasksPayload>,
) -> Result<impl IntoResponse, ApiError> {
    if payload.operations.is_empty() {
        return Err(ApiError::BadRequest(
            "Pole 'operations' nie może być puste".to_string(),
        ));
    }
    if payload.operations.len() > 100 {
        return Err(ApiError::BadRequest(
            "Maksymalna liczba operacji w jednym żądaniu batch wynosi 100".to_string(),
        ));
    }

    let source = resolve_request_source(&headers, payload.source.as_deref());
    let total = payload.operations.len();
    let mut results = Vec::with_capacity(total);
    let mut succeeded = 0usize;
    let mut failed = 0usize;

    for (index, item) in payload.operations.into_iter().enumerate() {
        let op_name = item.op.clone();
        match execute_batch_op(&state, &pid, item, source).await {
            Ok(task) => {
                succeeded += 1;
                results.push(BatchTaskItemResult {
                    index,
                    op: op_name,
                    ok: true,
                    task_id: Some(task.id.clone()),
                    task: Some(task),
                    error: None,
                });
            }
            Err(err) => {
                failed += 1;
                results.push(BatchTaskItemResult {
                    index,
                    op: op_name,
                    ok: false,
                    task_id: None,
                    task: None,
                    error: Some(err.to_string()),
                });
            }
        }
    }

    Ok(Json(serde_json::json!({
        "project_id": pid,
        "total": total,
        "succeeded": succeeded,
        "failed": failed,
        "results": results,
    })))
}

#[derive(Deserialize)]
pub struct AddTaskRelationPayload {
    pub related_task_id: String,
    pub relation_type: String,
    pub source: Option<String>,
}

#[derive(Deserialize, Default)]
pub struct DeleteTaskRelationQuery {
    pub related_task_id: Option<String>,
    pub relation_type: Option<String>,
    pub relation_id: Option<String>,
    pub id: Option<String>,
    pub source: Option<String>,
}

async fn list_task_relations_handler(
    State(state): State<AppState>,
    Path((pid, tid)): Path<(String, String)>,
) -> Result<impl IntoResponse, ApiError> {
    let resp = crate::db::task_relations::list_task_relations(&state.db, &tid, Some(&pid))?;
    Ok(Json(resp))
}

async fn add_task_relation_handler(
    State(state): State<AppState>,
    Path((pid, tid)): Path<(String, String)>,
    headers: HeaderMap,
    Json(payload): Json<AddTaskRelationPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, payload.source.as_deref());
    let (item, proj_id) = crate::db::task_relations::add_task_relation(
        &state.db,
        &tid,
        &payload.related_task_id,
        &payload.relation_type,
        Some(&pid),
    )?;
    state.event_bus.publish(
        crate::events::DomainEvent::TaskRelationsUpdated {
            task_id: item.task_id.clone(),
            project_id: proj_id,
        },
        source,
    );
    Ok((StatusCode::CREATED, Json(item)))
}

async fn delete_task_relation_handler(
    State(state): State<AppState>,
    Path((pid, tid)): Path<(String, String)>,
    headers: HeaderMap,
    Query(query): Query<DeleteTaskRelationQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, query.source.as_deref());
    let rid = query.relation_id.as_deref().or(query.id.as_deref());
    let (deleted, real_task_id, proj_id) = crate::db::task_relations::remove_task_relation(
        &state.db,
        &tid,
        query.related_task_id.as_deref(),
        query.relation_type.as_deref(),
        rid,
        Some(&pid),
    )?;
    state.event_bus.publish(
        crate::events::DomainEvent::TaskRelationsUpdated {
            task_id: real_task_id,
            project_id: proj_id,
        },
        source,
    );
    Ok(Json(serde_json::json!({ "deleted": deleted })))
}

async fn delete_task_relation_by_id_handler(
    State(state): State<AppState>,
    Path((pid, tid, rid)): Path<(String, String, String)>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, None);
    let (deleted, real_task_id, proj_id) = crate::db::task_relations::remove_task_relation(
        &state.db,
        &tid,
        None,
        None,
        Some(&rid),
        Some(&pid),
    )?;
    state.event_bus.publish(
        crate::events::DomainEvent::TaskRelationsUpdated {
            task_id: real_task_id,
            project_id: proj_id,
        },
        source,
    );
    Ok(Json(serde_json::json!({ "deleted": deleted })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api_server::routes::create_router;
    use crate::db::connection::Database;
    use crate::events::EventBus;
    use tokio::net::TcpListener;

    async fn spawn_test_api(token: &str) -> (u16, Database) {
        let db = Database::new_in_memory().unwrap();
        let state = AppState {
            db: db.clone(),
            token: token.to_string(),
            app_handle: None,
            event_bus: EventBus::new(64),
            active_context: crate::context::ActiveContextStore::new(),
        };
        let app = create_router(state);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        (port, db)
    }

    #[tokio::test]
    async fn test_list_tasks_extended_filters() {
        let token = "tasks_filter_tok";
        let (port, db) = spawn_test_api(token).await;
        let base = format!("http://127.0.0.1:{port}");
        let client = reqwest::Client::new();

        let proj: serde_json::Value = client
            .post(format!("{base}/api/projects"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "name": "Task Filter Proj" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let pid = proj["id"].as_str().unwrap().to_string();

        let cols: Vec<serde_json::Value> = client
            .get(format!("{base}/api/projects/{pid}/columns"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let done_col_id = cols.iter().find(|c| c["is_done"] == true).unwrap()["id"]
            .as_str()
            .unwrap()
            .to_string();

        {
            let conn = db.writer.lock().unwrap();
            conn.execute(
                "INSERT INTO team_members (id, name, role, created_at) VALUES ('tm-alice', 'Alice', 'Dev', '2026-01-01')",
                [],
            )
            .unwrap();
        }

        // Task 1: open, high, overdue, assigned to tm-alice
        let t1: serde_json::Value = client
            .post(format!("{base}/api/projects/{pid}/tasks"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "title": "Naprawić Krytyczny Błąd Żółć",
                "description": "Pilne zadanie po terminie",
                "priority": "high",
                "due_date": "2020-01-10"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let t1_id = t1["id"].as_str().unwrap().to_string();
        let t1_short = t1["short_id"].as_str().unwrap().to_string();
        client
            .put(format!("{base}/api/projects/{pid}/tasks/{t1_id}"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "assignee_id": "tm-alice" }))
            .send()
            .await
            .unwrap();

        // Task 2: done, high, past due_date (should NOT be overdue because done)
        let t2: serde_json::Value = client
            .post(format!("{base}/api/projects/{pid}/tasks"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "title": "Ukończone zadanie",
                "priority": "high",
                "due_date": "2020-01-05"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let t2_id = t2["id"].as_str().unwrap().to_string();
        client
            .post(format!("{base}/api/projects/{pid}/tasks/{t2_id}/move"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "target_column_id": done_col_id }))
            .send()
            .await
            .unwrap();

        // Task 3: open, low, future due_date
        client
            .post(format!("{base}/api/projects/{pid}/tasks"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "title": "Przyszłe zadanie",
                "priority": "low",
                "due_date": "2099-12-31"
            }))
            .send()
            .await
            .unwrap();

        // Filter priority=high
        let high_tasks: Vec<serde_json::Value> = client
            .get(format!("{base}/api/projects/{pid}/tasks?priority=high"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(high_tasks.len(), 2);

        // Filter status=open & status=done
        let open_tasks: Vec<serde_json::Value> = client
            .get(format!("{base}/api/projects/{pid}/tasks?status=open"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(open_tasks.len(), 2);

        let done_tasks: Vec<serde_json::Value> = client
            .get(format!("{base}/api/projects/{pid}/tasks?status=done"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(done_tasks.len(), 1);
        assert_eq!(done_tasks[0]["id"], t2_id);

        // Filter overdue=true (only open task with due_date < today)
        let overdue_tasks: Vec<serde_json::Value> = client
            .get(format!("{base}/api/projects/{pid}/tasks?overdue=true"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(overdue_tasks.len(), 1);
        assert_eq!(overdue_tasks[0]["id"], t1_id);

        // Filter search (case-insensitive Unicode + short_id)
        let search_unicode: Vec<serde_json::Value> = client
            .get(format!("{base}/api/projects/{pid}/tasks?search=żółć"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(search_unicode.len(), 1);
        assert_eq!(search_unicode[0]["id"], t1_id);

        let search_short: Vec<serde_json::Value> = client
            .get(format!("{base}/api/projects/{pid}/tasks?search={t1_short}"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(search_short.len(), 1);
        assert_eq!(search_short[0]["id"], t1_id);

        // Filter assignee_id
        let assigned: Vec<serde_json::Value> = client
            .get(format!("{base}/api/projects/{pid}/tasks?assignee_id=tm-alice"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(assigned.len(), 1);
        assert_eq!(assigned[0]["id"], t1_id);

        let unassigned: Vec<serde_json::Value> = client
            .get(format!("{base}/api/projects/{pid}/tasks?assignee_id=unassigned"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(unassigned.len(), 2);
    }

    #[tokio::test]
    async fn test_batch_tasks_operations_and_partial_errors() {
        let token = "batch_tasks_tok";
        let db = Database::new_in_memory().unwrap();
        let event_bus = EventBus::new(64);
        let mut rx = event_bus.subscribe();
        let state = AppState {
            db,
            token: token.to_string(),
            app_handle: None,
            event_bus,
            active_context: crate::context::ActiveContextStore::new(),
        };
        let app = create_router(state);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let base = format!("http://127.0.0.1:{port}");
        let client = reqwest::Client::new();

        let proj: serde_json::Value = client
            .post(format!("{base}/api/projects"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "name": "Batch Proj" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let pid = proj["id"].as_str().unwrap().to_string();

        let cols: Vec<serde_json::Value> = client
            .get(format!("{base}/api/projects/{pid}/columns"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let done_col_id = cols.iter().find(|c| c["is_done"] == true).unwrap()["id"]
            .as_str()
            .unwrap()
            .to_string();

        // 1. Batch create two tasks + one invalid op
        let res1: serde_json::Value = client
            .post(format!("{base}/api/projects/{pid}/tasks/batch"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "source": "mcp",
                "operations": [
                    { "op": "create", "title": "Batch A", "priority": "high" },
                    { "op": "create", "title": "Batch B", "priority": "low" },
                    { "op": "unknown_op" }
                ]
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();

        assert_eq!(res1["total"], 3);
        assert_eq!(res1["succeeded"], 2);
        assert_eq!(res1["failed"], 1);
        assert_eq!(res1["results"][0]["ok"], true);
        assert_eq!(res1["results"][1]["ok"], true);
        assert_eq!(res1["results"][2]["ok"], false);

        let id_a = res1["results"][0]["task_id"].as_str().unwrap().to_string();
        let id_b = res1["results"][1]["task_id"].as_str().unwrap().to_string();

        // 2. Batch update + move + complete
        let res2: serde_json::Value = client
            .post(format!("{base}/api/projects/{pid}/tasks/batch"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "operations": [
                    { "op": "update", "task_id": id_a, "title": "Batch A Updated", "priority": "critical" },
                    { "op": "move", "task_id": id_a, "target_column_id": done_col_id },
                    { "op": "complete", "task_id": id_b }
                ]
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();

        assert_eq!(res2["succeeded"], 3);
        assert_eq!(res2["failed"], 0);
        assert_eq!(res2["results"][0]["task"]["title"], "Batch A Updated");
        assert_eq!(res2["results"][1]["task"]["column_id"], done_col_id);
        assert!(res2["results"][2]["task"]["completed_at"].is_string());

        // Verify EventBus received task.created, task.updated, task.moved
        let mut seen_events = Vec::new();
        while let Ok(ev) = rx.try_recv() {
            seen_events.push(ev.event_type);
        }
        assert!(seen_events.contains(&"task.created".to_string()));
        assert!(seen_events.contains(&"task.updated".to_string()));
        assert!(seen_events.contains(&"task.moved".to_string()));
    }

    #[tokio::test]
    async fn test_task_relations_rest_crud_cycle_and_events() {
        let token = "rel_tasks_tok";
        let db = Database::new_in_memory().unwrap();
        let event_bus = EventBus::new(64);
        let mut rx = event_bus.subscribe();
        let state = AppState {
            db,
            token: token.to_string(),
            app_handle: None,
            event_bus,
            active_context: crate::context::ActiveContextStore::new(),
        };
        let app = create_router(state);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let base = format!("http://127.0.0.1:{port}");
        let client = reqwest::Client::new();

        let proj: serde_json::Value = client
            .post(format!("{base}/api/projects"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "name": "Rel Proj" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let pid = proj["id"].as_str().unwrap().to_string();

        let t1: serde_json::Value = client
            .post(format!("{base}/api/projects/{pid}/tasks"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "title": "Parent" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let t2: serde_json::Value = client
            .post(format!("{base}/api/projects/{pid}/tasks"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "title": "Child" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let id1 = t1["id"].as_str().unwrap();
        let id2 = t2["id"].as_str().unwrap();

        let add_res = client
            .post(format!("{base}/api/projects/{pid}/tasks/{id1}/relations"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "related_task_id": id2,
                "relation_type": "subtask"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(add_res.status(), StatusCode::CREATED);
        let added: serde_json::Value = add_res.json().await.unwrap();
        let rel_id = added["id"].as_str().unwrap().to_string();

        // Cycle rejected
        let cycle_res = client
            .post(format!("{base}/api/projects/{pid}/tasks/{id2}/relations"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "related_task_id": id1,
                "relation_type": "subtask"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(cycle_res.status(), StatusCode::BAD_REQUEST);

        // List
        let listed: serde_json::Value = client
            .get(format!("{base}/api/projects/{pid}/tasks/{id1}/relations"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(listed["summary"]["subtasks_total"], 1);
        assert_eq!(listed["summary"]["subtasks_done"], 0);

        // Delete
        let del_res = client
            .delete(format!("{base}/api/projects/{pid}/tasks/{id1}/relations/{rel_id}"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap();
        assert_eq!(del_res.status(), StatusCode::OK);

        let mut seen = Vec::new();
        while let Ok(ev) = rx.try_recv() {
            seen.push(ev.event_type);
        }
        assert!(seen.contains(&"task.relations_updated".to_string()));
    }
}

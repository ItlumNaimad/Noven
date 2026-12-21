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
        .route("/api/projects/:pid/tasks/:tid", get(get_task).put(update_task).delete(delete_task))
        .route("/api/projects/:pid/tasks/:tid/move", post(move_task))
        .route("/api/projects/:pid/tasks/:tid/schedule", post(schedule_task_handler))
        .route("/api/projects/:pid/tasks/:tid/complete", post(complete_task_handler))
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

async fn create_task(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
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
}

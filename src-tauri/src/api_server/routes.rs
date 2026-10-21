use crate::api_server::locks;
use crate::api_server::ws::{ws_handler, NovenEvent};
use crate::db::connection::Database;
use crate::db::models::{Priority, Project, Sprint, Task};
use crate::nvt_parser::{lexer::Lexer, parser::Parser, renderer::Renderer};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{delete, get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use std::path::Path as FsPath;
use tokio::sync::broadcast;

#[derive(Clone)]
pub struct AppState {
    pub db: Database,
    pub token: String,
    pub app_handle: Option<tauri::AppHandle>,
    pub event_tx: broadcast::Sender<NovenEvent>,
}

impl AppState {
    pub fn emit_event(&self, event: NovenEvent) {
        // 1. Nadawanie do wszystkich klientów WebSocket (CLI subagenci: Freebuff, Kimi, Qodex itp.)
        let _ = self.event_tx.send(event.clone());

        // 2. Emisja zdarzeń reaktywnych do desktopowego UI Tauri
        if let Some(ref handle) = self.app_handle {
            use tauri::Emitter;
            let _ = handle.emit("noven-event", &event);
            let _ = handle.emit(&format!("noven:{}", event.event_type), &event);

            match event.event_type.as_str() {
                "task.created" => {
                    let _ = handle.emit("task-created", ());
                }
                "task.moved" => {
                    let _ = handle.emit("task-moved", &event.payload);
                }
                "task.updated" => {
                    let _ = handle.emit("task-updated", &event.payload);
                }
                "task.deleted" => {
                    let _ = handle.emit("task-updated", &event.payload);
                }
                "note.created" | "note.updated" | "note.deleted" => {
                    if let Some(nid) = event.payload.get("id").and_then(|v| v.as_str()) {
                        let _ = handle.emit("note-updated", nid);
                    }
                }
                _ => {}
            }
        }
    }
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut res = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        res |= x ^ y;
    }
    res == 0
}

fn check_auth(headers: &HeaderMap, expected_token: &str) -> Result<(), (StatusCode, Json<serde_json::Value>)> {
    if let Some(auth_header) = headers.get("authorization") {
        if let Ok(auth_str) = auth_header.to_str() {
            if auth_str.starts_with("Bearer ") {
                let token = &auth_str[7..];
                if constant_time_eq(token.as_bytes(), expected_token.as_bytes()) {
                    return Ok(());
                }
            }
        }
    }
    Err((
        StatusCode::UNAUTHORIZED,
        Json(serde_json::json!({
            "error": "Unauthorized",
            "message": "Brakujący lub nieprawidłowy token Bearer. Odczytaj token z ~/.noven/.api_token"
        })),
    ))
}

pub fn create_router(state: AppState) -> Router {
    Router::new()
        // WebSocket Event Bus (AGENTS.md Section 5.6)
        .route("/ws", get(ws_handler))
        // Status, System & Projects
        .route("/api/health", get(health_check))
        .route("/api/status", get(get_status))
        .route("/api/system/schema", get(inspect_schema))
        .route("/api/projects", get(list_projects).post(create_project))
        .route("/api/projects/:pid", get(get_project).put(update_project).delete(delete_project))
        // Columns & Kanban Board
        .route("/api/projects/:pid/columns", get(list_columns))
        .route("/api/projects/:pid/board", get(get_kanban_board))
        // Tasks
        .route("/api/projects/:pid/tasks", get(list_tasks).post(create_task))
        .route("/api/projects/:pid/tasks/:tid", get(get_task).put(update_task).delete(delete_task))
        .route("/api/projects/:pid/tasks/:tid/move", post(move_task))
        // Sprints
        .route("/api/projects/:pid/sprints", get(list_sprints).post(create_sprint))
        .route("/api/projects/:pid/sprints/active", get(get_active_sprint))
        .route("/api/projects/:pid/sprints/:sid/start", post(start_sprint))
        .route("/api/projects/:pid/sprints/:sid/end", post(end_sprint))
        .route("/api/projects/:pid/sprints/:sid/tasks/:tid", post(assign_task_to_sprint))
        // Charts & KPI
        .route("/api/projects/:pid/charts/kpi", get(get_kpi))
        .route("/api/projects/:pid/charts/burndown", get(get_burndown))
        .route("/api/projects/:pid/charts/velocity", get(get_velocity))
        // Notes
        .route("/api/projects/:pid/notes", get(list_notes).post(create_note))
        .route("/api/projects/:pid/notes/:nid", get(get_note).put(update_note).delete(delete_note))
        // Knowledge Graph
        .route("/api/projects/:pid/graph", get(get_graph))
        .route("/api/graph", get(get_global_graph_handler))
        // Multi-Agent Resource Locks (AGENTS.md Section 4.3)
        .route("/api/locks", get(list_locks).post(acquire_lock_handler))
        .route("/api/locks/*resource", delete(release_lock_path))
        .route("/api/locks/release", post(release_lock_body))
        // Vault & Git Sync
        .route("/api/projects/:pid/vault/sync", post(sync_vault))
        .route("/api/git/status", get(git_status_handler))
        .route("/api/git/commit", post(git_commit_handler))
        // NVT Parser
        .route("/api/nvt/parse", post(parse_nvt))
        .with_state(state)
}

async fn health_check() -> impl IntoResponse {
    (
        StatusCode::OK,
        Json(serde_json::json!({
            "status": "ok",
            "app": "Noven",
            "version": "1.0.0"
        })),
    )
}

async fn get_status(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let projects = crate::db::projects::list_projects(&state.db).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(serde_json::json!({
        "status": "running",
        "projects_count": projects.len(),
        "projects": projects.iter().map(|p| serde_json::json!({
            "id": p.id,
            "name": p.name,
            "project_dir": p.project_dir
        })).collect::<Vec<_>>()
    })))
}

async fn inspect_schema(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let tables: Vec<String> = state.db.read(|conn| {
        let mut stmt = conn.prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"
        )?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        let mut list = Vec::new();
        for r in rows {
            if let Ok(name) = r {
                list.push(name);
            }
        }
        Ok(list)
    }).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    let mut schema = serde_json::Map::new();
    for table in tables {
        let cols: Vec<serde_json::Value> = state.db.read(|conn| {
            let escaped = table.replace('\'', "''");
            let mut stmt = conn.prepare(&format!("PRAGMA table_info('{}');", escaped))?;
            let rows = stmt.query_map([], |r| {
                Ok(serde_json::json!({
                    "cid": r.get::<_, i64>(0)?,
                    "name": r.get::<_, String>(1)?,
                    "type": r.get::<_, String>(2)?,
                    "notnull": r.get::<_, i64>(3)? != 0,
                    "dflt_value": r.get::<_, Option<String>>(4)?,
                    "pk": r.get::<_, i64>(5)? != 0,
                }))
            })?;
            let mut col_list = Vec::new();
            for c in rows {
                if let Ok(val) = c {
                    col_list.push(val);
                }
            }
            Ok(col_list)
        }).unwrap_or_default();

        schema.insert(table, serde_json::Value::Array(cols));
    }

    Ok(Json(serde_json::json!({ "schema": schema })))
}

async fn list_projects(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let projects = crate::db::projects::list_projects(&state.db).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(projects))
}

async fn get_project(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let project = crate::db::projects::get_project(&state.db, &pid).map_err(|e| {
        (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(project))
}

#[derive(Deserialize)]
struct UpdateProjectPayload {
    name: Option<String>,
    short_desc: Option<String>,
    color: Option<String>,
    cover_image: Option<String>,
    project_dir: Option<String>,
}

async fn update_project(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<UpdateProjectPayload>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let mut project = crate::db::projects::get_project(&state.db, &pid).map_err(|e| {
        (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    if let Some(name) = payload.name {
        project.name = name;
    }
    if let Some(desc) = payload.short_desc {
        project.short_desc = desc;
    }
    if let Some(col) = payload.color {
        project.color = col;
    }
    if payload.cover_image.is_some() {
        project.cover_image = payload.cover_image;
    }
    if payload.project_dir.is_some() {
        project.project_dir = payload.project_dir;
    }
    project.updated_at = chrono::Utc::now().to_rfc3339();

    crate::db::projects::update_project(&state.db, project.clone()).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    state.emit_event(NovenEvent::new(
        "project.updated",
        serde_json::to_value(&project).unwrap_or_default(),
        "api",
    ));

    Ok(Json(project))
}

async fn delete_project(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    crate::db::projects::delete_project(&state.db, &pid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    state.emit_event(NovenEvent::new(
        "project.deleted",
        serde_json::json!({ "project_id": pid }),
        "api",
    ));

    Ok(Json(serde_json::json!({ "deleted": true, "project_id": pid })))
}

#[derive(Deserialize)]
struct CreateProjectPayload {
    name: String,
    short_desc: Option<String>,
    color: Option<String>,
    has_sprints: Option<bool>,
    cover_image: Option<String>,
    project_dir: Option<String>,
}

async fn create_project(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateProjectPayload>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let project = Project {
        id: uuid::Uuid::new_v4().to_string(),
        name: payload.name,
        short_desc: payload.short_desc.unwrap_or_default(),
        icon_path: None,
        color: payload.color.unwrap_or_else(|| "#6366f1".to_string()),
        detailed_doc: None,
        has_sprints: payload.has_sprints.unwrap_or(false),
        created_at: chrono::Utc::now().to_rfc3339(),
        updated_at: chrono::Utc::now().to_rfc3339(),
        last_opened_at: None,
        sort_order: 0,
        is_archived: false,
        cover_image: payload.cover_image,
        project_dir: payload.project_dir,
    };

    crate::db::projects::create_project(&state.db, project.clone()).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;
    let _ = crate::db::columns::create_default_columns(&state.db, &project.id);

    state.emit_event(NovenEvent::new(
        "project.created",
        serde_json::to_value(&project).unwrap_or_default(),
        "api",
    ));

    Ok((StatusCode::CREATED, Json(project)))
}

async fn list_columns(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let cols = crate::db::columns::list_columns(&state.db, &pid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(cols))
}

#[derive(Serialize)]
struct KanbanBoardColumn {
    id: String,
    name: String,
    color: String,
    is_done: bool,
    sort_order: i32,
    tasks: Vec<Task>,
}

#[derive(Serialize)]
struct KanbanBoardResponse {
    project_id: String,
    columns: Vec<KanbanBoardColumn>,
    total_tasks: usize,
}

async fn get_kanban_board(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let cols = crate::db::columns::list_columns(&state.db, &pid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    let tasks = crate::db::tasks::list_tasks(&state.db, &pid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    let total_tasks = tasks.len();
    let board_columns: Vec<KanbanBoardColumn> = cols
        .into_iter()
        .map(|col| {
            let col_tasks: Vec<Task> = tasks
                .iter()
                .filter(|t| t.column_id == col.id)
                .cloned()
                .collect();
            KanbanBoardColumn {
                id: col.id,
                name: col.name,
                color: col.color,
                is_done: col.is_done,
                sort_order: col.sort_order,
                tasks: col_tasks,
            }
        })
        .collect();

    Ok(Json(KanbanBoardResponse {
        project_id: pid,
        columns: board_columns,
        total_tasks,
    }))
}

fn resolve_column_id(db: &Database, project_id: &str, id_or_name: &str) -> Result<String, String> {
    let cols = crate::db::columns::list_columns(db, project_id).map_err(|e| e.to_string())?;
    // 1. Direct ID match
    if let Some(col) = cols.iter().find(|c| c.id == id_or_name) {
        return Ok(col.id.clone());
    }
    // 2. Case-insensitive name match
    let trimmed = id_or_name.trim();
    if let Some(col) = cols.iter().find(|c| c.name.eq_ignore_ascii_case(trimmed)) {
        return Ok(col.id.clone());
    }
    // 3. Simplified name match (e.g. "todo" matches "To Do")
    let simplified = trimmed.to_lowercase().replace(' ', "").replace('-', "").replace('_', "");
    if let Some(col) = cols.iter().find(|c| {
        c.name.to_lowercase().replace(' ', "").replace('-', "").replace('_', "") == simplified
    }) {
        return Ok(col.id.clone());
    }
    Err(format!(
        "Nie znaleziono kolumny '{}' w projekcie. Dostępne kolumny: {}",
        id_or_name,
        cols.iter().map(|c| c.name.as_str()).collect::<Vec<_>>().join(", ")
    ))
}

async fn list_tasks(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let tasks = crate::db::tasks::list_tasks(&state.db, &pid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(tasks))
}

#[derive(Deserialize)]
struct CreateTaskPayload {
    column_id: Option<String>,
    column_name: Option<String>,
    title: String,
    description: Option<String>,
    priority: Option<String>,
    estimated_hours: Option<f64>,
    due_date: Option<String>,
    source: Option<String>,
}

async fn create_task(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<CreateTaskPayload>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let col_target = payload.column_id.as_deref().or(payload.column_name.as_deref());
    let resolved_col_id = match col_target {
        Some(target) => resolve_column_id(&state.db, &pid, target).map_err(|err_msg| {
            (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "error": err_msg })),
            )
        })?,
        None => {
            return Err((
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "error": "Wymagane pole 'column_id' lub 'column_name'." })),
            ));
        }
    };

    let priority = match payload.priority.as_deref() {
        Some("low") => Priority::Low,
        Some("medium") => Priority::Medium,
        Some("high") => Priority::High,
        Some("critical") => Priority::Critical,
        _ => Priority::None,
    };

    let task = Task {
        id: uuid::Uuid::new_v4().to_string(),
        short_id: None,
        project_id: pid,
        column_id: resolved_col_id,
        sprint_id: None,
        title: payload.title,
        description: payload.description.unwrap_or_default(),
        priority,
        sort_order: 0,
        created_at: chrono::Utc::now().to_rfc3339(),
        updated_at: chrono::Utc::now().to_rfc3339(),
        completed_at: None,
        due_date: payload.due_date,
        estimated_hours: payload.estimated_hours,
        actual_hours: None,
        is_active: false,
        nvt_source_id: None,
        nvt_checkbox_id: None,
        source: payload.source.unwrap_or_else(|| "mcp".to_string()),
        sync_status: "synced".to_string(),
        assignee_id: None,
    };

    let source = task.source.clone();
    let created = crate::db::tasks::create_task(&state.db, task).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    state.emit_event(NovenEvent::new(
        "task.created",
        serde_json::to_value(&created).unwrap_or_default(),
        &source,
    ));

    Ok((StatusCode::CREATED, Json(created)))
}

async fn get_task(
    State(state): State<AppState>,
    Path((_pid, tid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let task = crate::db::tasks::get_task(&state.db, &tid).map_err(|e| {
        (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(task))
}

#[derive(Deserialize)]
struct UpdateTaskPayload {
    title: Option<String>,
    description: Option<String>,
    priority: Option<String>,
    estimated_hours: Option<f64>,
    due_date: Option<String>,
    column_id: Option<String>,
    sprint_id: Option<String>,
    source: Option<String>,
}

async fn update_task(
    State(state): State<AppState>,
    Path((_pid, tid)): Path<(String, String)>,
    headers: HeaderMap,
    Json(payload): Json<UpdateTaskPayload>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let mut task = crate::db::tasks::get_task(&state.db, &tid).map_err(|e| {
        (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    if let Some(title) = payload.title {
        task.title = title;
    }
    if let Some(desc) = payload.description {
        task.description = desc;
    }
    if let Some(p) = payload.priority {
        task.priority = match p.as_str() {
            "low" => Priority::Low,
            "medium" => Priority::Medium,
            "high" => Priority::High,
            "critical" => Priority::Critical,
            _ => Priority::None,
        };
    }
    if let Some(hours) = payload.estimated_hours {
        task.estimated_hours = Some(hours);
    }
    if payload.due_date.is_some() {
        task.due_date = payload.due_date;
    }
    if let Some(cid) = payload.column_id {
        task.column_id = cid;
    }
    if payload.sprint_id.is_some() {
        task.sprint_id = payload.sprint_id;
    }
    task.updated_at = chrono::Utc::now().to_rfc3339();

    crate::db::tasks::update_task(&state.db, task.clone()).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    let source = payload.source.unwrap_or_else(|| "api".to_string());
    state.emit_event(NovenEvent::new(
        "task.updated",
        serde_json::to_value(&task).unwrap_or_default(),
        &source,
    ));

    Ok(Json(task))
}

async fn delete_task(
    State(state): State<AppState>,
    Path((pid, tid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    crate::db::tasks::delete_task(&state.db, &tid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    state.emit_event(NovenEvent::new(
        "task.deleted",
        serde_json::json!({ "id": tid, "project_id": pid }),
        "api",
    ));

    Ok(Json(serde_json::json!({ "deleted": true, "task_id": tid })))
}

#[derive(Deserialize)]
struct MoveTaskPayload {
    new_column_id: Option<String>,
    target_column_name: Option<String>,
    new_column_name: Option<String>,
    sort_order: Option<i32>,
    source: Option<String>,
}

async fn move_task(
    State(state): State<AppState>,
    Path((pid, tid)): Path<(String, String)>,
    headers: HeaderMap,
    Json(payload): Json<MoveTaskPayload>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let target = payload.new_column_id.as_deref()
        .or(payload.target_column_name.as_deref())
        .or(payload.new_column_name.as_deref());

    let resolved_col_id = match target {
        Some(t) => resolve_column_id(&state.db, &pid, t).map_err(|err_msg| {
            (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "error": err_msg })),
            )
        })?,
        None => {
            return Err((
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "error": "Wymagane pole 'new_column_id' lub 'target_column_name'." })),
            ));
        }
    };

    let source = payload.source.unwrap_or_else(|| "mcp".to_string());
    let moved = crate::db::tasks::move_task(
        &state.db,
        &tid,
        &resolved_col_id,
        payload.sort_order.unwrap_or(0),
        &source,
    ).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    state.emit_event(NovenEvent::new(
        "task.moved",
        serde_json::to_value(&moved).unwrap_or_default(),
        &source,
    ));

    Ok(Json(moved))
}

// Sprints
async fn list_sprints(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let sprints = crate::db::sprints::list_sprints(&state.db, &pid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(sprints))
}

#[derive(Deserialize)]
struct CreateSprintPayload {
    name: String,
    goal: Option<String>,
    start_date: String,
    end_date: String,
}

async fn create_sprint(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<CreateSprintPayload>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let sprint = Sprint {
        id: uuid::Uuid::new_v4().to_string(),
        project_id: pid,
        name: payload.name,
        goal: payload.goal.unwrap_or_default(),
        start_date: payload.start_date,
        end_date: payload.end_date,
        is_active: false,
        is_completed: false,
        velocity: None,
        created_at: chrono::Utc::now().to_rfc3339(),
    };

    crate::db::sprints::create_sprint(&state.db, sprint.clone()).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    state.emit_event(NovenEvent::new(
        "sprint.created",
        serde_json::to_value(&sprint).unwrap_or_default(),
        "api",
    ));

    Ok((StatusCode::CREATED, Json(sprint)))
}

async fn get_active_sprint(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let sprint = crate::db::sprints::get_active_sprint(&state.db, Some(&pid)).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(sprint))
}

async fn start_sprint(
    State(state): State<AppState>,
    Path((pid, sid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    crate::db::sprints::start_sprint(&state.db, &pid, &sid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    state.emit_event(NovenEvent::new(
        "sprint.started",
        serde_json::json!({ "sprint_id": sid, "project_id": pid }),
        "api",
    ));

    Ok(Json(serde_json::json!({ "started": true, "sprint_id": sid })))
}

async fn end_sprint(
    State(state): State<AppState>,
    Path((pid, sid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    crate::db::sprints::end_sprint(&state.db, &sid, &pid, None).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    state.emit_event(NovenEvent::new(
        "sprint.ended",
        serde_json::json!({ "sprint_id": sid, "project_id": pid }),
        "api",
    ));

    Ok(Json(serde_json::json!({ "ended": true, "sprint_id": sid })))
}

async fn assign_task_to_sprint(
    State(state): State<AppState>,
    Path((pid, sid, tid)): Path<(String, String, String)>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let sprint_param = if sid == "none" { None } else { Some(sid.as_str()) };
    crate::db::sprints::assign_task_to_sprint(&state.db, &tid, sprint_param).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    state.emit_event(NovenEvent::new(
        "task.updated",
        serde_json::json!({ "task_id": tid, "sprint_id": sid, "project_id": pid }),
        "api",
    ));

    Ok(Json(serde_json::json!({ "assigned": true, "task_id": tid, "sprint_id": sid })))
}

// KPI & Charts
async fn get_kpi(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let kpi = crate::db::stats::get_project_kpi_summary(&state.db, &pid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(kpi))
}

async fn get_burndown(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let data = crate::db::stats::get_burndown_data(&state.db, &pid, None).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(data))
}

async fn get_velocity(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let data = crate::db::stats::get_velocity_data(&state.db, &pid, 10).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(data))
}

// Notes
async fn list_notes(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let conn = state.db.writer.lock().unwrap();
    let notes = crate::db::notes::list_notes(&conn, &pid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(notes))
}

async fn get_note(
    State(state): State<AppState>,
    Path((_pid, nid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let conn = state.db.writer.lock().unwrap();
    let note = crate::db::notes::get_note(&conn, &nid).map_err(|e| {
        (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(note))
}

#[derive(Deserialize)]
struct CreateNotePayload {
    title: String,
    content: Option<String>,
}

async fn create_note(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<CreateNotePayload>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let conn = state.db.writer.lock().unwrap();
    let content_val = payload.content.unwrap_or_default();
    let note = crate::db::notes::create_note(&conn, &pid, &payload.title, &content_val).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;
    drop(conn);

    state.emit_event(NovenEvent::new(
        "note.created",
        serde_json::to_value(&note).unwrap_or_default(),
        "api",
    ));

    Ok((StatusCode::CREATED, Json(note)))
}

#[derive(Deserialize)]
struct UpdateNotePayload {
    title: Option<String>,
    content: Option<String>,
}

async fn update_note(
    State(state): State<AppState>,
    Path((_pid, nid)): Path<(String, String)>,
    headers: HeaderMap,
    Json(payload): Json<UpdateNotePayload>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let conn = state.db.writer.lock().unwrap();
    let updated = crate::db::notes::update_note(
        &conn,
        &nid,
        payload.title.as_deref(),
        payload.content.as_deref(),
    ).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;
    drop(conn);

    state.emit_event(NovenEvent::new(
        "note.updated",
        serde_json::to_value(&updated).unwrap_or_default(),
        "api",
    ));

    Ok(Json(updated))
}

async fn delete_note(
    State(state): State<AppState>,
    Path((pid, nid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let conn = state.db.writer.lock().unwrap();
    crate::db::notes::delete_note(&conn, &nid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;
    drop(conn);

    state.emit_event(NovenEvent::new(
        "note.deleted",
        serde_json::json!({ "id": nid, "project_id": pid }),
        "api",
    ));

    Ok(Json(serde_json::json!({ "deleted": true, "note_id": nid })))
}

async fn get_graph(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let graph = crate::db::graph::get_project_graph(&state.db, &pid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(graph))
}

// Vault & Git
async fn sync_vault(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let result = crate::sync::vault::sync_project_vault(&state.db, &pid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        )
    })?;

    Ok(Json(result))
}

#[derive(Deserialize)]
struct GitQuery {
    path: String,
}

async fn git_status_handler(
    headers: HeaderMap,
    State(state): State<AppState>,
    Query(query): Query<GitQuery>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let status = crate::git::git_status(FsPath::new(&query.path)).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        )
    })?;

    Ok(Json(status))
}

#[derive(Deserialize)]
struct GitCommitPayload {
    path: String,
    message: String,
}

async fn git_commit_handler(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(payload): Json<GitCommitPayload>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let res = crate::git::git_commit(FsPath::new(&payload.path), &payload.message).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        )
    })?;

    Ok(Json(serde_json::json!({ "success": true, "output": res })))
}

#[derive(Deserialize)]
struct ParseNvtPayload {
    content: String,
    #[serde(default)]
    project_id: Option<String>,
}

async fn parse_nvt(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<ParseNvtPayload>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let mut lexer = Lexer::new(&payload.content);
    let tokens = lexer.tokenize();
    let ast = Parser::parse(tokens);
    let html = Renderer::render_with_db(&ast, Some(&state.db), payload.project_id.as_deref());

    Ok(Json(serde_json::json!({
        "html": html,
        "ast": ast
    })))
}

// Global Knowledge Graph (AGENTS.md Section 5.2)
async fn get_global_graph_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let graph = crate::db::graph::get_global_graph(&state.db).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(graph))
}

// Multi-Agent Resource Locks (AGENTS.md Section 4.3)
async fn list_locks(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;
    let active = locks::list_active_locks();
    Ok(Json(active))
}

#[derive(Deserialize)]
struct AcquireLockPayload {
    resource: String,
    locked_by: String,
    ttl_seconds: Option<u64>,
    #[serde(default)]
    force: bool,
}

async fn acquire_lock_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<AcquireLockPayload>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    match locks::acquire_lock(&payload.resource, &payload.locked_by, payload.ttl_seconds, payload.force) {
        Ok(entry) => {
            state.emit_event(NovenEvent::new(
                "lock.acquired",
                serde_json::to_value(&entry).unwrap_or_default(),
                &payload.locked_by,
            ));
            Ok((StatusCode::CREATED, Json(serde_json::to_value(&entry).unwrap_or_default())))
        }
        Err(err) => Err((
            StatusCode::CONFLICT,
            Json(serde_json::json!({
                "error": "Conflict",
                "message": err
            })),
        )),
    }
}

#[derive(Deserialize)]
struct ReleaseLockPayload {
    resource: String,
    locked_by: Option<String>,
    #[serde(default)]
    force: bool,
}

async fn release_lock_body(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<ReleaseLockPayload>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    match locks::release_lock(&payload.resource, payload.locked_by.as_deref(), payload.force) {
        Ok(released) => {
            state.emit_event(NovenEvent::new(
                "lock.released",
                serde_json::json!({
                    "resource": payload.resource,
                    "released": released,
                }),
                payload.locked_by.as_deref().unwrap_or("api"),
            ));
            Ok(Json(serde_json::json!({ "success": true, "released": released })))
        }
        Err(err) => Err((
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({
                "error": "Forbidden",
                "message": err
            })),
        )),
    }
}

async fn release_lock_path(
    State(state): State<AppState>,
    Path(resource): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    match locks::release_lock(&resource, None, true) {
        Ok(released) => {
            state.emit_event(NovenEvent::new(
                "lock.released",
                serde_json::json!({
                    "resource": resource,
                    "released": released,
                }),
                "api",
            ));
            Ok(Json(serde_json::json!({ "success": true, "released": released })))
        }
        Err(err) => Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({
                "error": "InternalServerError",
                "message": err
            })),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn test_constant_time_eq() {
        assert!(constant_time_eq(b"token123", b"token123"));
        assert!(!constant_time_eq(b"token123", b"token124"));
        assert!(!constant_time_eq(b"token123", b"token12"));
        assert!(!constant_time_eq(b"", b"a"));
        assert!(constant_time_eq(b"", b""));
    }

    #[test]
    fn test_check_auth_valid_and_invalid() {
        let expected = "secret_noven_token_12345";
        let mut headers = HeaderMap::new();

        // 1. Missing header
        assert!(check_auth(&headers, expected).is_err());

        // 2. Malformed header
        headers.insert("authorization", HeaderValue::from_static("Basic xyz"));
        assert!(check_auth(&headers, expected).is_err());

        // 3. Invalid Bearer token
        headers.insert("authorization", HeaderValue::from_static("Bearer wrong_token"));
        assert!(check_auth(&headers, expected).is_err());

        // 4. Valid Bearer token
        headers.insert("authorization", HeaderValue::from_static("Bearer secret_noven_token_12345"));
        assert!(check_auth(&headers, expected).is_ok());
    }
}


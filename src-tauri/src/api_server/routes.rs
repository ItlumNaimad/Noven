use crate::db::connection::Database;
use crate::db::models::{Priority, Project, Task, Sprint};
use crate::nvt_parser::{lexer::Lexer, parser::Parser, renderer::Renderer};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post, put},
    Json, Router,
};
use serde::Deserialize;
use std::path::Path as FsPath;

#[derive(Clone)]
pub struct AppState {
    pub db: Database,
    pub token: String,
}

fn check_auth(headers: &HeaderMap, expected_token: &str) -> Result<(), (StatusCode, Json<serde_json::Value>)> {
    if let Some(auth_header) = headers.get("authorization") {
        if let Ok(auth_str) = auth_header.to_str() {
            if auth_str.starts_with("Bearer ") {
                let token = &auth_str[7..];
                if token == expected_token {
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
        // Status & Projects
        .route("/api/health", get(health_check))
        .route("/api/status", get(get_status))
        .route("/api/projects", get(list_projects).post(create_project))
        .route("/api/projects/:pid", get(get_project))
        // Columns
        .route("/api/projects/:pid/columns", get(list_columns))
        // Tasks
        .route("/api/projects/:pid/tasks", get(list_tasks).post(create_task))
        .route("/api/projects/:pid/tasks/:tid", put(update_task).delete(delete_task))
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
    column_id: String,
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
        column_id: payload.column_id,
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

    let created = crate::db::tasks::create_task(&state.db, task).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok((StatusCode::CREATED, Json(created)))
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

    Ok(Json(task))
}

async fn delete_task(
    State(state): State<AppState>,
    Path((_pid, tid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    crate::db::tasks::delete_task(&state.db, &tid).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

    Ok(Json(serde_json::json!({ "deleted": true, "task_id": tid })))
}

#[derive(Deserialize)]
struct MoveTaskPayload {
    new_column_id: String,
    sort_order: Option<i32>,
    source: Option<String>,
}

async fn move_task(
    State(state): State<AppState>,
    Path((_pid, tid)): Path<(String, String)>,
    headers: HeaderMap,
    Json(payload): Json<MoveTaskPayload>,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    check_auth(&headers, &state.token)?;

    let source = payload.source.unwrap_or_else(|| "mcp".to_string());
    let moved = crate::db::tasks::move_task(
        &state.db,
        &tid,
        &payload.new_column_id,
        payload.sort_order.unwrap_or(0),
        &source,
    ).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
    })?;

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

    Ok(Json(serde_json::json!({ "ended": true, "sprint_id": sid })))
}

async fn assign_task_to_sprint(
    State(state): State<AppState>,
    Path((_pid, sid, tid)): Path<(String, String, String)>,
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

    Ok(Json(updated))
}

async fn delete_note(
    State(state): State<AppState>,
    Path((_pid, nid)): Path<(String, String)>,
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
    axum::extract::State(state): axum::extract::State<AppState>,
    Json(payload): Json<ParseNvtPayload>,
) -> impl IntoResponse {
    let mut lexer = Lexer::new(&payload.content);
    let tokens = lexer.tokenize();
    let ast = Parser::parse(tokens);
    let html = Renderer::render_with_db(&ast, Some(&state.db), payload.project_id.as_deref());

    Json(serde_json::json!({
        "html": html,
        "ast": ast
    }))
}

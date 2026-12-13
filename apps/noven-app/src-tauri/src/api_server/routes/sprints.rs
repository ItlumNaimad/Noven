use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use crate::api_server::error::ApiError;
use crate::api_server::routes::{resolve_request_source, AppState};
use crate::db::models::Sprint;
use crate::services::SprintService;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/projects/:pid/sprints", get(list_sprints).post(create_sprint))
        .route("/api/projects/:pid/sprints/active", get(get_active_sprint))
        .route("/api/projects/:pid/sprints/:sid/start", post(start_sprint))
        .route("/api/projects/:pid/sprints/:sid/end", post(end_sprint))
        .route("/api/projects/:pid/sprints/:sid/tasks/:tid", post(assign_task_to_sprint))
}

async fn list_sprints(
    State(state): State<AppState>,
    Path(pid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let sprints = SprintService::list_sprints(&state.db, &pid)?;
    Ok(Json(sprints))
}

async fn get_active_sprint(
    State(state): State<AppState>,
    Path(pid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let active = SprintService::get_active_sprint(&state.db, &pid)?;
    match active {
        Some(s) => Ok(Json(serde_json::to_value(s).unwrap_or_default())),
        None => Ok(Json(serde_json::json!(null))),
    }
}

#[derive(Deserialize)]
pub struct CreateSprintPayload {
    pub name: String,
    pub goal: Option<String>,
    pub start_date: String,
    pub end_date: String,
    pub source: Option<String>,
}

async fn create_sprint(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<CreateSprintPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, payload.source.as_deref());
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
        created_at: String::new(),
    };

    let created = SprintService::create_sprint(&state.db, &state.event_bus, sprint, source)?;
    Ok((StatusCode::CREATED, Json(created)))
}

async fn start_sprint(
    State(state): State<AppState>,
    Path((pid, sid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, None);
    SprintService::start_sprint(&state.db, &state.event_bus, &sid, &pid, source)?;
    Ok(Json(serde_json::json!({ "success": true })))
}

#[derive(Deserialize)]
pub struct EndSprintPayload {
    pub velocity: Option<f64>,
    pub source: Option<String>,
}

async fn end_sprint(
    State(state): State<AppState>,
    Path((pid, sid)): Path<(String, String)>,
    headers: HeaderMap,
    payload: Option<Json<EndSprintPayload>>,
) -> Result<impl IntoResponse, ApiError> {
    let (velocity, payload_source) = match payload {
        Some(Json(p)) => (p.velocity, p.source),
        None => (None, None),
    };
    let source = resolve_request_source(&headers, payload_source.as_deref());
    SprintService::end_sprint(&state.db, &state.event_bus, &sid, &pid, velocity, source)?;
    Ok(Json(serde_json::json!({ "success": true })))
}

async fn assign_task_to_sprint(
    State(state): State<AppState>,
    Path((_pid, sid, tid)): Path<(String, String, String)>,
) -> Result<impl IntoResponse, ApiError> {
    let target_sprint = if sid.eq_ignore_ascii_case("none") || sid.eq_ignore_ascii_case("null") {
        None
    } else {
        Some(sid.as_str())
    };
    crate::db::sprints::assign_task_to_sprint(&state.db, &tid, target_sprint)?;
    Ok(Json(serde_json::json!({ "success": true })))
}

use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use crate::api_server::error::ApiError;
use crate::api_server::routes::AppState;
use crate::db::models::Sprint;
use crate::events::Source;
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
}

async fn create_sprint(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    Json(payload): Json<CreateSprintPayload>,
) -> Result<impl IntoResponse, ApiError> {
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

    let created = SprintService::create_sprint(&state.db, &state.event_bus, sprint, Source::Mcp)?;
    Ok((StatusCode::CREATED, Json(created)))
}

async fn start_sprint(
    State(state): State<AppState>,
    Path((pid, sid)): Path<(String, String)>,
) -> Result<impl IntoResponse, ApiError> {
    SprintService::start_sprint(&state.db, &state.event_bus, &sid, &pid, Source::Mcp)?;
    Ok(Json(serde_json::json!({ "success": true })))
}

#[derive(Deserialize)]
pub struct EndSprintPayload {
    pub velocity: Option<f64>,
}

async fn end_sprint(
    State(state): State<AppState>,
    Path((pid, sid)): Path<(String, String)>,
    payload: Option<Json<EndSprintPayload>>,
) -> Result<impl IntoResponse, ApiError> {
    let velocity = payload.and_then(|p| p.0.velocity);
    SprintService::end_sprint(&state.db, &state.event_bus, &sid, &pid, velocity, Source::Mcp)?;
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

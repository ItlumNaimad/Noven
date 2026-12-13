use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use crate::api_server::error::ApiError;
use crate::api_server::routes::{resolve_request_source, AppState};
use crate::db::models::Project;
use crate::services::ProjectService;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/projects", get(list_projects).post(create_project))
        .route("/api/projects/:pid", get(get_project).put(update_project).delete(delete_project))
        .route("/api/projects/:pid/target-date", axum::routing::put(set_target_date))
        .route("/api/projects/:pid/columns", get(list_columns))
        .route("/api/projects/:pid/board", get(get_kanban_board))
}

async fn list_projects(
    State(state): State<AppState>,
) -> Result<impl IntoResponse, ApiError> {
    let projects = ProjectService::list_projects(&state.db)?;
    Ok(Json(projects))
}

async fn get_project(
    State(state): State<AppState>,
    Path(pid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let project = ProjectService::get_project(&state.db, &pid)?;
    Ok(Json(project))
}

#[derive(Deserialize)]
pub struct CreateProjectPayload {
    pub name: String,
    pub short_desc: Option<String>,
    pub color: Option<String>,
    pub has_sprints: Option<bool>,
    pub project_dir: Option<String>,
    pub target_date: Option<String>,
    pub source: Option<String>,
}

async fn create_project(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateProjectPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, payload.source.as_deref());
    let project = Project {
        id: uuid::Uuid::new_v4().to_string(),
        name: payload.name,
        short_desc: payload.short_desc.unwrap_or_default(),
        icon_path: None,
        color: payload.color.unwrap_or_else(|| "#6366f1".to_string()),
        detailed_doc: None,
        has_sprints: payload.has_sprints.unwrap_or(false),
        created_at: String::new(),
        updated_at: String::new(),
        last_opened_at: None,
        sort_order: 0,
        is_archived: false,
        cover_image: None,
        project_dir: payload.project_dir,
        target_date: payload.target_date.filter(|s| !s.trim().is_empty()),
    };

    let created = ProjectService::create_project(&state.db, &state.event_bus, project, source)?;
    crate::db::columns::create_default_columns(&state.db, &created.id)?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[derive(Deserialize)]
pub struct UpdateProjectPayload {
    pub name: Option<String>,
    pub short_desc: Option<String>,
    pub color: Option<String>,
    pub has_sprints: Option<bool>,
    pub project_dir: Option<String>,
    pub target_date: Option<String>,
    pub source: Option<String>,
}

async fn update_project(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<UpdateProjectPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, payload.source.as_deref());
    let mut project = ProjectService::get_project(&state.db, &pid)?;
    if let Some(n) = payload.name {
        project.name = n;
    }
    if let Some(d) = payload.short_desc {
        project.short_desc = d;
    }
    if let Some(c) = payload.color {
        project.color = c;
    }
    if let Some(hs) = payload.has_sprints {
        project.has_sprints = hs;
    }
    if let Some(dir) = payload.project_dir {
        project.project_dir = if dir.trim().is_empty() { None } else { Some(dir) };
    }
    if let Some(td) = payload.target_date {
        project.target_date = if td.trim().is_empty() { None } else { Some(td) };
    }

    let updated = ProjectService::update_project(&state.db, &state.event_bus, project, source)?;
    Ok(Json(updated))
}

#[derive(Deserialize)]
pub struct SetTargetDatePayload {
    pub target_date: Option<String>,
    pub source: Option<String>,
}

async fn set_target_date(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<SetTargetDatePayload>,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, payload.source.as_deref());
    let clean = payload.target_date.filter(|s| !s.trim().is_empty());
    crate::db::projects::set_project_target_date(&state.db, &pid, clean.as_deref())?;
    let updated = ProjectService::get_project(&state.db, &pid)?;
    state.emit_event(crate::events::NovenEvent::new(
        "project.updated",
        serde_json::to_value(&updated).unwrap_or_default(),
        &source.to_string(),
    ));
    Ok(Json(updated))
}

async fn delete_project(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, None);
    ProjectService::delete_project(&state.db, &state.event_bus, &pid, source)?;
    Ok(Json(serde_json::json!({ "success": true })))
}

async fn list_columns(
    State(state): State<AppState>,
    Path(pid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let columns = crate::db::columns::list_columns(&state.db, &pid)?;
    Ok(Json(columns))
}

async fn get_kanban_board(
    State(state): State<AppState>,
    Path(pid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let project = ProjectService::get_project(&state.db, &pid)?;
    let columns = crate::db::columns::list_columns(&state.db, &pid)?;
    let all_tasks = crate::services::TaskService::list_tasks(&state.db, &pid)?;

    let board_columns: Vec<serde_json::Value> = columns
        .into_iter()
        .map(|col| {
            let col_tasks: Vec<_> = all_tasks.iter().filter(|t| t.column_id == col.id).cloned().collect();
            serde_json::json!({
                "column": col,
                "tasks_count": col_tasks.len(),
                "tasks": col_tasks
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "project": project,
        "columns": board_columns,
        "total_tasks": all_tasks.len()
    })))
}

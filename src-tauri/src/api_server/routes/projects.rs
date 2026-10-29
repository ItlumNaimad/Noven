use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use crate::api_server::error::ApiError;
use crate::api_server::routes::AppState;
use crate::db::models::Project;
use crate::events::Source;
use crate::services::ProjectService;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/projects", get(list_projects).post(create_project))
        .route("/api/projects/:pid", get(get_project).put(update_project).delete(delete_project))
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
    pub project_dir: Option<String>,
}

async fn create_project(
    State(state): State<AppState>,
    Json(payload): Json<CreateProjectPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let project = Project {
        id: uuid::Uuid::new_v4().to_string(),
        name: payload.name,
        short_desc: payload.short_desc.unwrap_or_default(),
        icon_path: None,
        color: payload.color.unwrap_or_else(|| "#6366f1".to_string()),
        detailed_doc: None,
        has_sprints: false,
        created_at: String::new(),
        updated_at: String::new(),
        last_opened_at: None,
        sort_order: 0,
        is_archived: false,
        cover_image: None,
        project_dir: payload.project_dir,
        target_date: None,
    };

    let created = ProjectService::create_project(&state.db, &state.event_bus, project, Source::Mcp)?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[derive(Deserialize)]
pub struct UpdateProjectPayload {
    pub name: Option<String>,
    pub short_desc: Option<String>,
    pub color: Option<String>,
    pub project_dir: Option<String>,
}

async fn update_project(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    Json(payload): Json<UpdateProjectPayload>,
) -> Result<impl IntoResponse, ApiError> {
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
    if let Some(dir) = payload.project_dir {
        project.project_dir = Some(dir);
    }

    let updated = ProjectService::update_project(&state.db, &state.event_bus, project, Source::Mcp)?;
    Ok(Json(updated))
}

async fn delete_project(
    State(state): State<AppState>,
    Path(pid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    ProjectService::delete_project(&state.db, &state.event_bus, &pid, Source::Mcp)?;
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

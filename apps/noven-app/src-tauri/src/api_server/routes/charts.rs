use axum::{
    extract::{Path, State},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use crate::api_server::error::ApiError;
use crate::api_server::routes::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/projects/:pid/charts/kpi", get(get_kpi))
        .route("/api/projects/:pid/charts/burndown", get(get_burndown))
        .route("/api/projects/:pid/charts/velocity", get(get_velocity))
}

async fn get_kpi(
    State(state): State<AppState>,
    Path(pid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let summary = crate::db::stats::get_project_kpi_summary(&state.db, &pid)?;
    Ok(Json(summary))
}

async fn get_burndown(
    State(state): State<AppState>,
    Path(pid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let data = crate::db::stats::get_burndown_data(&state.db, &pid, None)?;
    Ok(Json(data))
}

async fn get_velocity(
    State(state): State<AppState>,
    Path(pid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let data = crate::db::stats::get_velocity_data(&state.db, &pid, 10)?;
    Ok(Json(data))
}

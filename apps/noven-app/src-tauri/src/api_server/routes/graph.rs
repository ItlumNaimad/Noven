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
        .route("/api/projects/:pid/graph", get(get_graph))
        .route("/api/graph", get(get_global_graph_handler))
}

async fn get_graph(
    State(state): State<AppState>,
    Path(pid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let graph = crate::db::graph::get_project_graph(&state.db, &pid)?;
    Ok(Json(graph))
}

async fn get_global_graph_handler(
    State(state): State<AppState>,
) -> Result<impl IntoResponse, ApiError> {
    let graph = crate::db::graph::get_global_graph(&state.db)?;
    Ok(Json(graph))
}

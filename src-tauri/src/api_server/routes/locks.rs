use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{delete, get, post},
    Json, Router,
};
use serde::Deserialize;
use crate::api_server::error::ApiError;
use crate::api_server::locks;
use crate::api_server::routes::AppState;
use crate::events::NovenEvent;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/locks", get(list_locks).post(acquire_lock_handler))
        .route("/api/locks/*resource", delete(release_lock_path))
        .route("/api/locks/release", post(release_lock_body))
}

async fn list_locks() -> impl IntoResponse {
    let active = locks::list_active_locks();
    Json(active)
}

#[derive(Deserialize)]
pub struct AcquireLockPayload {
    pub resource: String,
    pub locked_by: String,
    pub ttl_seconds: Option<u64>,
    #[serde(default)]
    pub force: bool,
}

async fn acquire_lock_handler(
    State(state): State<AppState>,
    Json(payload): Json<AcquireLockPayload>,
) -> Result<impl IntoResponse, ApiError> {
    match locks::acquire_lock(&payload.resource, &payload.locked_by, payload.ttl_seconds, payload.force) {
        Ok(entry) => {
            state.emit_event(NovenEvent::new(
                "lock.acquired",
                serde_json::to_value(&entry).unwrap_or_default(),
                &payload.locked_by,
            ));
            Ok((StatusCode::CREATED, Json(serde_json::to_value(&entry).unwrap_or_default())))
        }
        Err(err) => Err(ApiError::Conflict(err)),
    }
}

#[derive(Deserialize)]
pub struct ReleaseLockPayload {
    pub resource: String,
    pub locked_by: Option<String>,
    #[serde(default)]
    pub force: bool,
}

async fn release_lock_body(
    State(state): State<AppState>,
    Json(payload): Json<ReleaseLockPayload>,
) -> Result<impl IntoResponse, ApiError> {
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
        Err(err) => Err(ApiError::Forbidden(err)),
    }
}

async fn release_lock_path(
    State(state): State<AppState>,
    Path(resource): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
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
        Err(err) => Err(ApiError::Internal(err)),
    }
}

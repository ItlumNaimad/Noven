pub mod tasks;
pub mod projects;
pub mod notes;
pub mod sprints;
pub mod charts;
pub mod locks;
pub mod git;
pub mod graph;
pub mod calendar;
pub mod search;
pub mod themes;
pub mod time_blocking;

use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use crate::api_server::middleware::{idempotency_guard, require_auth};
use crate::api_server::ws::ws_handler;
use crate::db::connection::Database;
use crate::events::{EventBus, NovenEvent, Source};

pub fn check_optimistic_timestamp(
    base_updated_at: Option<&str>,
    current_updated_at: &str,
    entity_label: &str,
) -> Result<(), crate::api_server::error::ApiError> {
    if let Some(base) = base_updated_at.map(str::trim).filter(|s| !s.is_empty()) {
        if !current_updated_at.trim().is_empty() && base < current_updated_at {
            return Err(crate::api_server::error::ApiError::Conflict(format!(
                "Konflikt wersji {}: dane zostały zmodyfikowane po {} (aktualna wersja: {})",
                entity_label, base, current_updated_at
            )));
        }
    }
    Ok(())
}

pub fn resolve_request_source(headers: &HeaderMap, payload_source: Option<&str>) -> Source {
    if let Some(raw) = payload_source.map(str::trim).filter(|s| !s.is_empty()) {
        if raw.eq_ignore_ascii_case("api") {
            return Source::Mcp;
        }
        return raw.parse::<Source>().unwrap_or(Source::Mcp);
    }

    if let Some(header_val) = headers
        .get("x-noven-source")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if header_val.eq_ignore_ascii_case("api") {
            return Source::Mcp;
        }
        return header_val.parse::<Source>().unwrap_or(Source::Mcp);
    }

    Source::Mcp
}

#[derive(Clone)]
pub struct AppState {
    pub db: Database,
    pub token: String,
    pub app_handle: Option<tauri::AppHandle>,
    pub event_bus: EventBus,
    pub active_context: crate::context::ActiveContextStore,
}

impl AppState {
    pub fn emit_event(&self, event: NovenEvent) {
        let _ = self.event_bus.sender().send(event.clone());
        if let Some(ref handle) = self.app_handle {
            use tauri::Emitter;
            let _ = handle.emit("noven-event", &event);
            let _ = handle.emit(&format!("noven:{}", event.event_type), &event);
        }
    }
}

pub fn create_router(state: AppState) -> Router {
    // 1. Trasy chronione automatycznym token middleware (ARCH-03, SEC-01)
    let protected = Router::new()
        // Status & Schema
        .route("/api/status", get(get_status))
        .route("/api/system/schema", get(inspect_schema))
        .route("/api/context/active", get(get_active_context))
        // Projects & Kanban Board
        .merge(projects::router())
        // Tasks
        .merge(tasks::router())
        // Sprints
        .merge(sprints::router())
        // Charts & KPI
        .merge(charts::router())
        // Notes & NVT Parser
        .merge(notes::router())
        // Knowledge Graph
        .merge(graph::router())
        // Resource Locks
        .merge(locks::router())
        // Vault & Git
        .merge(git::router())
        // Calendar, Events & Daily Cockpit
        .merge(calendar::router())
        // Unified Search
        .merge(search::router())
        // Shared .nvtheme Themes
        .merge(themes::router())
        // Time-Blocking Analysis
        .merge(time_blocking::router())
        .route_layer(axum::middleware::from_fn_with_state(state.clone(), idempotency_guard))
        .route_layer(axum::middleware::from_fn_with_state(state.clone(), require_auth));

    // 2. Trasy publiczne (Health check) + WebSocket
    Router::new()
        .route("/api/health", get(health_check))
        .route("/ws", get(ws_handler))
        .merge(protected)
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
) -> Result<impl IntoResponse, crate::api_server::error::ApiError> {
    let projects = crate::services::ProjectService::list_projects(&state.db)?;

    Ok(Json(serde_json::json!({
        "status": "running",
        "projects_count": projects.len(),
        "projects": projects.iter().map(|p| serde_json::json!({
            "id": p.id,
            "name": p.name,
            "has_sprints": p.has_sprints
        })).collect::<Vec<_>>()
    })))
}

async fn get_active_context(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.active_context.get())
}

async fn inspect_schema(
    State(state): State<AppState>,
) -> Result<impl IntoResponse, crate::api_server::error::ApiError> {
    let schema_info = state.db.read(|conn| {
        let mut tables_stmt = conn.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")?;
        let table_names: Vec<String> = tables_stmt.query_map([], |row| row.get(0))?.filter_map(|r| r.ok()).collect();

        let mut out = serde_json::Map::new();
        for tbl in table_names {
            let pragma_sql = format!("PRAGMA table_info('{}')", tbl);
            let mut col_stmt = conn.prepare(&pragma_sql)?;
            let columns: Vec<serde_json::Value> = col_stmt.query_map([], |row| {
                Ok(serde_json::json!({
                    "cid": row.get::<_, i64>(0)?,
                    "name": row.get::<_, String>(1)?,
                    "type": row.get::<_, String>(2)?,
                    "notnull": row.get::<_, i64>(3)? == 1,
                    "dflt_value": row.get::<_, Option<String>>(4)?,
                    "pk": row.get::<_, i64>(5)? == 1
                }))
            })?.filter_map(|r| r.ok()).collect();
            out.insert(tbl, serde_json::Value::Array(columns));
        }
        Ok(serde_json::Value::Object(out))
    })?;

    Ok(Json(schema_info))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn test_resolve_request_source_priority() {
        let mut headers = HeaderMap::new();
        assert_eq!(resolve_request_source(&headers, None), Source::Mcp);

        headers.insert("x-noven-source", HeaderValue::from_static("noven_ide"));
        assert_eq!(resolve_request_source(&headers, None), Source::NovenIde);
        assert_eq!(
            resolve_request_source(&headers, Some("freebuff")),
            Source::Freebuff
        );
    }

    #[tokio::test]
    async fn test_get_active_context_rest_endpoint() {
        let token = "ctx_active_tok";
        let active_context = crate::context::ActiveContextStore::new();
        active_context.set(
            Some("proj-active".to_string()),
            Some("kanban".to_string()),
            Some("note-1".to_string()),
            Some("task-2".to_string()),
        );
        let state = AppState {
            db: Database::new_in_memory().unwrap(),
            token: token.to_string(),
            app_handle: None,
            event_bus: EventBus::new(16),
            active_context,
        };
        let app = create_router(state);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let resp: serde_json::Value = reqwest::Client::new()
            .get(format!("http://127.0.0.1:{port}/api/context/active"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(resp["project_id"], "proj-active");
        assert_eq!(resp["active_view"], "kanban");
        assert_eq!(resp["active_note_id"], "note-1");
        assert_eq!(resp["active_task_id"], "task-2");
        assert!(resp["updated_at"].is_string());
    }
}

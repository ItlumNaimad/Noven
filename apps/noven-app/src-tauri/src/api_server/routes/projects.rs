use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use crate::api_server::error::ApiError;
use crate::api_server::routes::{check_optimistic_timestamp, resolve_request_source, AppState};
use crate::db::models::Project;
use crate::services::ProjectService;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/projects", get(list_projects).post(create_project))
        .route("/api/projects/:pid", get(get_project).put(update_project).delete(delete_project))
        .route("/api/projects/:pid/target-date", axum::routing::put(set_target_date))
        .route("/api/projects/:pid/columns", get(list_columns))
        .route("/api/projects/:pid/board", get(get_kanban_board))
        .route("/api/projects/:pid/context", get(get_project_context))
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
    pub base_updated_at: Option<String>,
}

async fn update_project(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<UpdateProjectPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, payload.source.as_deref());
    let mut project = ProjectService::get_project(&state.db, &pid)?;
    check_optimistic_timestamp(payload.base_updated_at.as_deref(), &project.updated_at, "projektu")?;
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

/// Agregujący endpoint dla Noven Context HUD w Noven IDE (pojedynczy odczyt kontekstu projektu)
async fn get_project_context(
    State(state): State<AppState>,
    Path(pid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let project = ProjectService::get_project(&state.db, &pid)?;
    let columns = crate::db::columns::list_columns(&state.db, &pid)?;
    let all_tasks = crate::services::TaskService::list_tasks(&state.db, &pid)?;
    let active_sprint = crate::services::SprintService::get_active_sprint(&state.db, &pid)?;
    let notes = crate::services::NoteService::list_notes(&state.db, &pid)?;

    let col_names: std::collections::HashMap<String, String> = columns
        .iter()
        .map(|c| (c.id.clone(), c.name.clone()))
        .collect();

    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let mut open_count = 0usize;
    let mut done_count = 0usize;
    let mut overdue_count = 0usize;
    let mut tasks_by_id = serde_json::Map::new();
    let mut urgent_candidates: Vec<(bool, u8, String, serde_json::Value)> = Vec::new();

    let priority_rank = |p: &str| -> u8 {
        match p {
            "critical" => 0,
            "high" => 1,
            "medium" => 2,
            "low" => 3,
            _ => 4,
        }
    };

    for t in &all_tasks {
        let is_done = t.completed_at.is_some();
        let col_name = col_names.get(&t.column_id).cloned().unwrap_or_default();
        if is_done {
            done_count += 1;
        } else {
            open_count += 1;
            let is_overdue = t
                .due_date
                .as_deref()
                .map(str::trim)
                .filter(|d| !d.is_empty())
                .is_some_and(|d| d.get(..10).unwrap_or(d) < today.as_str());
            if is_overdue {
                overdue_count += 1;
            }
            let due_sort = t
                .due_date
                .as_deref()
                .map(str::trim)
                .filter(|d| !d.is_empty())
                .map(|d| d.get(..10).unwrap_or(d).to_string())
                .unwrap_or_else(|| "9999-99-99".to_string());
            urgent_candidates.push((
                !is_overdue,
                priority_rank(t.priority.as_str()),
                due_sort,
                serde_json::json!({
                    "id": t.id,
                    "short_id": t.short_id,
                    "title": t.title,
                    "priority": t.priority,
                    "column_id": t.column_id,
                    "column_name": col_name,
                    "due_date": t.due_date,
                    "is_overdue": is_overdue,
                    "sprint_id": t.sprint_id,
                    "source": t.source,
                }),
            ));
        }
        tasks_by_id.insert(
            t.id.clone(),
            serde_json::json!({
                "short_id": t.short_id,
                "title": t.title,
                "column_id": t.column_id,
                "column_name": col_name,
                "priority": t.priority,
                "updated_at": t.updated_at,
                "completed_at": t.completed_at,
            }),
        );
    }

    urgent_candidates.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
    let top_urgent_tasks: Vec<serde_json::Value> = urgent_candidates
        .into_iter()
        .take(10)
        .map(|(_, _, _, v)| v)
        .collect();

    let columns_summary: Vec<serde_json::Value> = columns
        .into_iter()
        .map(|c| {
            let count = all_tasks.iter().filter(|t| t.column_id == c.id).count();
            serde_json::json!({
                "id": c.id,
                "name": c.name,
                "color": c.color,
                "is_done": c.is_done,
                "tasks_count": count,
            })
        })
        .collect();

    let mut sorted_notes = notes;
    sorted_notes.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));

    let recent_notes: Vec<serde_json::Value> = sorted_notes
        .iter()
        .take(10)
        .map(|n| {
            serde_json::json!({
                "id": n.id,
                "title": n.title,
                "folder": n.folder,
                "updated_at": n.updated_at,
            })
        })
        .collect();

    let notes_index: Vec<serde_json::Value> = sorted_notes
        .into_iter()
        .map(|n| {
            serde_json::json!({
                "id": n.id,
                "title": n.title,
                "folder": n.folder,
                "file_path": n.file_path,
                "content_hash": n.content_hash,
                "updated_at": n.updated_at,
            })
        })
        .collect();

    let active_locks: Vec<_> = crate::api_server::locks::list_active_locks()
        .into_iter()
        .filter(|lock| {
            if let Some(ref dir) = project.project_dir {
                let norm_dir = dir.replace('\\', "/").to_ascii_lowercase();
                let norm_res = lock.resource.replace('\\', "/").to_ascii_lowercase();
                norm_res.starts_with(&norm_dir) || norm_res.contains(&pid.to_ascii_lowercase())
            } else {
                lock.resource.contains(&pid)
            }
        })
        .collect();

    Ok(Json(serde_json::json!({
        "project": project,
        "columns": columns_summary,
        "active_sprint": active_sprint,
        "tasks_summary": {
            "total": all_tasks.len(),
            "open": open_count,
            "done": done_count,
            "overdue": overdue_count,
            "by_id": tasks_by_id,
        },
        "top_urgent_tasks": top_urgent_tasks,
        "recent_notes": recent_notes,
        "notes_index": notes_index,
        "active_locks": active_locks,
    })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api_server::routes::create_router;
    use crate::db::connection::Database;
    use crate::events::EventBus;
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn test_get_project_context_enriched_fields() {
        let token = "ctx_test_tok";
        let db = Database::new_in_memory().unwrap();
        let state = AppState {
            db,
            token: token.to_string(),
            app_handle: None,
            event_bus: EventBus::new(64),
            active_context: crate::context::ActiveContextStore::new(),
        };
        let app = create_router(state);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let base = format!("http://127.0.0.1:{port}");
        let client = reqwest::Client::new();

        let proj: serde_json::Value = client
            .post(format!("{base}/api/projects"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "name": "Context Proj", "has_sprints": true }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let pid = proj["id"].as_str().unwrap();

        // Low task with future date
        client
            .post(format!("{base}/api/projects/{pid}/tasks"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "title": "Low Future",
                "priority": "low",
                "due_date": "2099-01-01"
            }))
            .send()
            .await
            .unwrap();

        // Overdue critical task (should appear first in top_urgent_tasks)
        client
            .post(format!("{base}/api/projects/{pid}/tasks"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "title": "Critical Overdue",
                "priority": "critical",
                "due_date": "2020-01-01"
            }))
            .send()
            .await
            .unwrap();

        // Add note
        client
            .post(format!("{base}/api/projects/{pid}/notes"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "title": "Specyfikacja", "content": "# Spec" }))
            .send()
            .await
            .unwrap();

        let ctx: serde_json::Value = client
            .get(format!("{base}/api/projects/{pid}/context"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();

        assert_eq!(ctx["tasks_summary"]["total"], 2);
        assert_eq!(ctx["tasks_summary"]["overdue"], 1);
        assert!(ctx["tasks_summary"]["by_id"].is_object());
        assert_eq!(ctx["top_urgent_tasks"][0]["title"], "Critical Overdue");
        assert_eq!(ctx["top_urgent_tasks"][0]["is_overdue"], true);
        assert_eq!(ctx["recent_notes"][0]["title"], "Specyfikacja");
        assert_eq!(ctx["notes_index"].as_array().unwrap().len(), 1);
    }
}

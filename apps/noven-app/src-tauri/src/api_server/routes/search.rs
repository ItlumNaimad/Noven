use axum::{
    extract::{Path, Query, State},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use crate::api_server::error::ApiError;
use crate::api_server::routes::AppState;
use crate::services::note_outline::{extract_note_outline, OutlineAnchor, OutlineHeading};
use crate::services::NoteService;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/search", get(unified_search))
        .route("/api/projects/:pid/notes/:nid/outline", get(get_note_outline))
}

#[derive(Serialize)]
pub struct NoteOutlineResponse {
    pub note_id: String,
    pub project_id: String,
    pub title: String,
    pub content_hash: String,
    pub line_count: usize,
    pub headings: Vec<OutlineHeading>,
    pub anchors: Vec<OutlineAnchor>,
    pub updated_at: String,
}

async fn get_note_outline(
    State(state): State<AppState>,
    Path((pid, nid)): Path<(String, String)>,
) -> Result<impl IntoResponse, ApiError> {
    let note = NoteService::get_note(&state.db, &nid)?;
    if note.project_id != pid {
        return Err(ApiError::NotFound("Notatka nie należy do projektu".to_string()));
    }

    let outline = extract_note_outline(&note.content);
    Ok(Json(NoteOutlineResponse {
        note_id: note.id,
        project_id: note.project_id,
        title: note.title,
        content_hash: outline.content_hash,
        line_count: outline.line_count,
        headings: outline.headings,
        anchors: outline.anchors,
        updated_at: note.updated_at,
    }))
}

#[derive(Deserialize)]
pub struct SearchQuery {
    pub q: Option<String>,
    pub project_id: Option<String>,
    pub types: Option<String>,
    pub limit: Option<usize>,
}

#[derive(Serialize)]
pub struct SearchResultItem {
    #[serde(rename = "type")]
    pub item_type: String,
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub short_id: Option<String>,
    pub project_id: Option<String>,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub snippet: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub priority: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub column_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub due_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scheduled_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub event_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub event_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Serialize)]
pub struct SearchResponse {
    pub query: String,
    pub total: usize,
    pub results: Vec<SearchResultItem>,
}

struct RankedHit {
    score: u8,
    updated_at: String,
    item: SearchResultItem,
}

fn make_contextual_snippet(text: &str, q_lower: &str, max_chars: usize) -> Option<String> {
    let normalized = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.is_empty() {
        return None;
    }

    let total_chars = normalized.chars().count();
    let lower = normalized.to_lowercase();

    if let Some(byte_idx) = lower.find(q_lower) {
        let char_pos = lower[..byte_idx].chars().count();
        let q_chars = q_lower.chars().count();
        let context_before = max_chars.saturating_sub(q_chars) / 2;
        let mut start_char = char_pos.saturating_sub(context_before);
        let end_char = (start_char + max_chars).min(total_chars);
        if end_char == total_chars && total_chars > max_chars {
            start_char = total_chars - max_chars;
        }

        let body: String = normalized
            .chars()
            .skip(start_char)
            .take(end_char.saturating_sub(start_char))
            .collect();

        let prefix = if start_char > 0 { "..." } else { "" };
        let suffix = if end_char < total_chars { "..." } else { "" };
        Some(format!("{prefix}{body}{suffix}"))
    } else {
        let mut chars = normalized.chars();
        let body: String = chars.by_ref().take(max_chars).collect();
        if chars.next().is_some() {
            Some(format!("{body}..."))
        } else {
            Some(body)
        }
    }
}

fn parse_search_types(raw: Option<&str>) -> Result<(bool, bool, bool), ApiError> {
    let Some(types_str) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok((true, true, true));
    };

    let mut include_tasks = false;
    let mut include_notes = false;
    let mut include_events = false;

    for part in types_str.split(',') {
        match part.trim().to_ascii_lowercase().as_str() {
            "" => {}
            "task" | "tasks" => include_tasks = true,
            "note" | "notes" => include_notes = true,
            "event" | "events" | "calendar" => include_events = true,
            other => {
                return Err(ApiError::BadRequest(format!(
                    "Nieobsługiwany typ wyszukiwania '{other}'. Dozwolone: tasks, notes, events"
                )));
            }
        }
    }

    if !include_tasks && !include_notes && !include_events {
        return Err(ApiError::BadRequest(
            "Podaj co najmniej jeden typ: tasks, notes, events".to_string(),
        ));
    }

    Ok((include_tasks, include_notes, include_events))
}

async fn unified_search(
    State(state): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let q_raw = query
        .q
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::BadRequest("Wymagany niepusty parametr wyszukiwania 'q'".to_string()))?
        .to_string();

    let q_lower = q_raw.to_lowercase();
    let project_filter = query
        .project_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);
    let (include_tasks, include_notes, include_events) = parse_search_types(query.types.as_deref())?;
    let limit = query.limit.unwrap_or(20).clamp(1, 100);

    let hits = state.db.read(|conn| {
        let mut collected: Vec<RankedHit> = Vec::new();

        if include_tasks {
            let (sql, params): (&str, Vec<&dyn rusqlite::ToSql>) = if let Some(ref pid) = project_filter {
                (
                    "SELECT id, short_id, project_id, column_id, title, description, priority,
                            completed_at, due_date, scheduled_date, updated_at
                     FROM tasks WHERE project_id = ?1 ORDER BY updated_at DESC",
                    vec![pid],
                )
            } else {
                (
                    "SELECT id, short_id, project_id, column_id, title, description, priority,
                            completed_at, due_date, scheduled_date, updated_at
                     FROM tasks ORDER BY updated_at DESC",
                    vec![],
                )
            };

            let mut stmt = conn.prepare(sql)?;
            let rows = stmt.query_map(&params[..], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1).unwrap_or(None),
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, Option<String>>(5)?.unwrap_or_default(),
                    r.get::<_, Option<String>>(6)?.unwrap_or_else(|| "none".to_string()),
                    r.get::<_, Option<String>>(7).unwrap_or(None),
                    r.get::<_, Option<String>>(8).unwrap_or(None),
                    r.get::<_, Option<String>>(9).unwrap_or(None),
                    r.get::<_, Option<String>>(10)?.unwrap_or_default(),
                ))
            })?;

            for row in rows {
                let (
                    id,
                    short_id,
                    project_id,
                    column_id,
                    title,
                    description,
                    priority,
                    completed_at,
                    due_date,
                    scheduled_date,
                    updated_at,
                ) = row?;

                let title_lower = title.to_lowercase();
                let desc_lower = description.to_lowercase();
                let short_lower = short_id.as_deref().unwrap_or("").to_lowercase();

                let score = if short_lower == q_lower || title_lower == q_lower {
                    3
                } else if title_lower.contains(&q_lower) || short_lower.contains(&q_lower) {
                    2
                } else if desc_lower.contains(&q_lower) {
                    1
                } else {
                    0
                };

                if score > 0 {
                    let snippet = make_contextual_snippet(&description, &q_lower, 180);
                    collected.push(RankedHit {
                        score,
                        updated_at: updated_at.clone(),
                        item: SearchResultItem {
                            item_type: "task".to_string(),
                            id,
                            short_id,
                            project_id: Some(project_id),
                            title,
                            snippet,
                            priority: Some(priority),
                            column_id: Some(column_id),
                            completed_at,
                            due_date,
                            scheduled_date,
                            folder: None,
                            event_date: None,
                            end_date: None,
                            location: None,
                            event_type: None,
                            updated_at: Some(updated_at),
                        },
                    });
                }
            }
        }

        if include_notes {
            let (sql, params): (&str, Vec<&dyn rusqlite::ToSql>) = if let Some(ref pid) = project_filter {
                (
                    "SELECT id, project_id, title, content, folder, updated_at
                     FROM notes WHERE project_id = ?1 ORDER BY updated_at DESC",
                    vec![pid],
                )
            } else {
                (
                    "SELECT id, project_id, title, content, folder, updated_at
                     FROM notes ORDER BY updated_at DESC",
                    vec![],
                )
            };

            let mut stmt = conn.prepare(sql)?;
            let rows = stmt.query_map(&params[..], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?.unwrap_or_default(),
                    r.get::<_, Option<String>>(4).unwrap_or(None),
                    r.get::<_, Option<String>>(5)?.unwrap_or_default(),
                ))
            })?;

            for row in rows {
                let (id, project_id, title, content, folder, updated_at) = row?;
                let title_lower = title.to_lowercase();
                let content_lower = content.to_lowercase();

                let score = if title_lower == q_lower {
                    3
                } else if title_lower.contains(&q_lower) {
                    2
                } else if content_lower.contains(&q_lower) {
                    1
                } else {
                    0
                };

                if score > 0 {
                    let snippet = make_contextual_snippet(&content, &q_lower, 200);
                    collected.push(RankedHit {
                        score,
                        updated_at: updated_at.clone(),
                        item: SearchResultItem {
                            item_type: "note".to_string(),
                            id,
                            short_id: None,
                            project_id: Some(project_id),
                            title,
                            snippet,
                            priority: None,
                            column_id: None,
                            completed_at: None,
                            due_date: None,
                            scheduled_date: None,
                            folder: folder.filter(|f| !f.is_empty()),
                            event_date: None,
                            end_date: None,
                            location: None,
                            event_type: None,
                            updated_at: Some(updated_at),
                        },
                    });
                }
            }
        }

        if include_events {
            let (sql, params): (&str, Vec<&dyn rusqlite::ToSql>) = if let Some(ref pid) = project_filter {
                (
                    "SELECT id, short_id, project_id, title, description, event_date, end_date, location, event_type, updated_at
                     FROM calendar_events WHERE project_id = ?1 ORDER BY event_date DESC",
                    vec![pid],
                )
            } else {
                (
                    "SELECT id, short_id, project_id, title, description, event_date, end_date, location, event_type, updated_at
                     FROM calendar_events ORDER BY event_date DESC",
                    vec![],
                )
            };

            let mut stmt = conn.prepare(sql)?;
            let rows = stmt.query_map(&params[..], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1).unwrap_or(None),
                    r.get::<_, Option<String>>(2).unwrap_or(None),
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<String>>(4)?.unwrap_or_default(),
                    r.get::<_, String>(5)?,
                    r.get::<_, Option<String>>(6).unwrap_or(None),
                    r.get::<_, Option<String>>(7)?.unwrap_or_default(),
                    r.get::<_, Option<String>>(8)?.unwrap_or_else(|| "event".to_string()),
                    r.get::<_, Option<String>>(9)?.unwrap_or_default(),
                ))
            })?;

            for row in rows {
                let (
                    id,
                    short_id,
                    project_id,
                    title,
                    description,
                    event_date,
                    end_date,
                    location,
                    event_type,
                    updated_at,
                ) = row?;

                let title_lower = title.to_lowercase();
                let desc_lower = description.to_lowercase();
                let loc_lower = location.to_lowercase();

                let score = if title_lower == q_lower {
                    3
                } else if title_lower.contains(&q_lower) {
                    2
                } else if desc_lower.contains(&q_lower) || loc_lower.contains(&q_lower) {
                    1
                } else {
                    0
                };

                if score > 0 {
                    let snippet = if !description.trim().is_empty() {
                        make_contextual_snippet(&description, &q_lower, 180)
                    } else if !location.trim().is_empty() {
                        Some(location.clone())
                    } else {
                        None
                    };

                    collected.push(RankedHit {
                        score,
                        updated_at: updated_at.clone(),
                        item: SearchResultItem {
                            item_type: "event".to_string(),
                            id,
                            short_id,
                            project_id,
                            title,
                            snippet,
                            priority: None,
                            column_id: None,
                            completed_at: None,
                            due_date: None,
                            scheduled_date: None,
                            folder: None,
                            event_date: Some(event_date),
                            end_date,
                            location: if location.trim().is_empty() { None } else { Some(location) },
                            event_type: Some(event_type),
                            updated_at: Some(updated_at),
                        },
                    });
                }
            }
        }

        Ok(collected)
    })?;

    let mut ranked = hits;
    ranked.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then_with(|| b.updated_at.cmp(&a.updated_at))
    });
    ranked.truncate(limit);

    let results: Vec<SearchResultItem> = ranked.into_iter().map(|h| h.item).collect();
    let total = results.len();

    Ok(Json(SearchResponse {
        query: q_raw,
        total,
        results,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api_server::routes::create_router;
    use crate::db::connection::Database;
    use crate::events::EventBus;
    use tokio::net::TcpListener;

    async fn spawn_test_api(token: &str) -> u16 {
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
        port
    }

    #[tokio::test]
    async fn test_unified_search_across_tasks_notes_and_events() {
        let token = "search_tok";
        let port = spawn_test_api(token).await;
        let base = format!("http://127.0.0.1:{port}");
        let client = reqwest::Client::new();

        let proj: serde_json::Value = client
            .post(format!("{base}/api/projects"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "name": "Search Proj" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let pid = proj["id"].as_str().unwrap().to_string();

        // Create task, note, and event sharing keyword "Łączność" (mixed case + Polish chars)
        let task: serde_json::Value = client
            .post(format!("{base}/api/projects/{pid}/tasks"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "title": "Moduł API",
                "description": "Zapewnić łączność WebSocket z CLI",
                "priority": "high"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let task_short = task["short_id"].as_str().unwrap().to_string();

        client
            .post(format!("{base}/api/projects/{pid}/notes"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "title": "Specyfikacja Protokołu",
                "content": "Wstępny opis systemu.\nSekcja o Łączność między agentami i bazą."
            }))
            .send()
            .await
            .unwrap();

        client
            .post(format!("{base}/api/calendar/events"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "title": "Synchronizacja zespołu",
                "event_date": "2026-11-15T10:00",
                "location": "Pokój Łączność-4",
                "project_id": pid
            }))
            .send()
            .await
            .unwrap();

        // 1. Search all types case-insensitively with Polish diacritics
        let res_all: serde_json::Value = client
            .get(format!("{base}/api/search?q=łączność&project_id={pid}&limit=20"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(res_all["total"], 3);
        let items = res_all["results"].as_array().unwrap();
        assert!(items.iter().any(|i| i["type"] == "task"));
        assert!(items.iter().any(|i| i["type"] == "note" && i["snippet"].as_str().unwrap().contains("Łączność")));
        assert!(items.iter().any(|i| i["type"] == "event" && i["location"] == "Pokój Łączność-4"));

        // 2. Filter types=notes,events
        let res_filtered: serde_json::Value = client
            .get(format!("{base}/api/search?q=łączność&types=notes,events"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(res_filtered["total"], 2);
        assert!(res_filtered["results"]
            .as_array()
            .unwrap()
            .iter()
            .all(|i| i["type"] != "task"));

        // 3. Search task by short_id
        let res_short: serde_json::Value = client
            .get(format!("{base}/api/search?q={task_short}&types=tasks"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(res_short["total"], 1);
        assert_eq!(res_short["results"][0]["short_id"], task_short);

        // 4. Limit enforcement
        let res_limited: serde_json::Value = client
            .get(format!("{base}/api/search?q=łączność&limit=1"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(res_limited["total"], 1);
    }

    #[tokio::test]
    async fn test_get_note_outline_endpoint() {
        let token = "outline_tok";
        let port = spawn_test_api(token).await;
        let base = format!("http://127.0.0.1:{port}");
        let client = reqwest::Client::new();

        let proj: serde_json::Value = client
            .post(format!("{base}/api/projects"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "name": "Outline Proj" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let pid = proj["id"].as_str().unwrap().to_string();

        let content = "# Wstęp @id{intro}\n```md\n## Ignored\n```\n## Detale @id{details}\n";
        let created: serde_json::Value = client
            .post(format!("{base}/api/projects/{pid}/notes"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "title": "Plan",
                "content": content
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let nid = created["id"].as_str().unwrap().to_string();
        let expected_hash = created["content_hash"].as_str().unwrap().to_string();

        let outline: serde_json::Value = client
            .get(format!("{base}/api/projects/{pid}/notes/{nid}/outline"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();

        assert_eq!(outline["note_id"], nid);
        assert_eq!(outline["content_hash"], expected_hash);
        assert_eq!(outline["headings"].as_array().unwrap().len(), 2);
        assert_eq!(outline["headings"][0]["anchor"], "intro");
        assert_eq!(outline["headings"][1]["line"], 5);
        assert_eq!(outline["anchors"].as_array().unwrap().len(), 2);

        // Wrong project returns 404
        let bad_proj = client
            .get(format!("{base}/api/projects/other-pid/notes/{nid}/outline"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap();
        assert_eq!(bad_proj.status(), reqwest::StatusCode::NOT_FOUND);
    }
}

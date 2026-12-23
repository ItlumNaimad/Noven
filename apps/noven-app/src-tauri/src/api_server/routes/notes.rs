use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use crate::api_server::error::ApiError;
use crate::api_server::routes::{check_optimistic_timestamp, resolve_request_source, AppState};
use crate::nvt_parser::{lexer::Lexer, parser::Parser};
use crate::services::NoteService;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/projects/:pid/notes", get(list_notes).post(create_note))
        .route(
            "/api/projects/:pid/notes/:nid",
            get(get_note).put(update_note).patch(patch_note).delete(delete_note),
        )
        .route("/api/nvt/parse", post(parse_nvt))
}

#[derive(Deserialize)]
pub struct ListNotesQuery {
    pub include_content: Option<String>,
}

#[derive(Serialize)]
struct NoteSummary {
    id: String,
    project_id: String,
    title: String,
    excerpt: String,
    content_hash: String,
    created_at: String,
    updated_at: String,
    folder: Option<String>,
    file_path: Option<String>,
}

fn make_excerpt(content: &str, max_chars: usize) -> String {
    let normalized = content.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut chars = normalized.chars();
    let taken: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{taken}...")
    } else {
        taken
    }
}

async fn list_notes(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    Query(query): Query<ListNotesQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let include_content = match query
        .include_content
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        None => true,
        Some(v) => match v.to_ascii_lowercase().as_str() {
            "true" | "1" | "yes" => true,
            "false" | "0" | "no" => false,
            _ => {
                return Err(ApiError::BadRequest(
                    "Nieprawidłowy parametr include_content (dozwolone: true, false)".to_string(),
                ));
            }
        },
    };

    let notes = NoteService::list_notes(&state.db, &pid)?;
    if include_content {
        return Ok(Json(serde_json::to_value(notes).map_err(|e| ApiError::Internal(e.to_string()))?));
    }

    let summaries: Vec<NoteSummary> = notes
        .into_iter()
        .map(|n| NoteSummary {
            id: n.id,
            project_id: n.project_id,
            title: n.title,
            excerpt: make_excerpt(&n.content, 200),
            content_hash: n.content_hash,
            created_at: n.created_at,
            updated_at: n.updated_at,
            folder: n.folder,
            file_path: n.file_path,
        })
        .collect();

    Ok(Json(serde_json::to_value(summaries).map_err(|e| ApiError::Internal(e.to_string()))?))
}

async fn get_note(
    State(state): State<AppState>,
    Path((pid, nid)): Path<(String, String)>,
) -> Result<impl IntoResponse, ApiError> {
    let note = NoteService::get_note(&state.db, &nid)?;
    if note.project_id != pid {
        return Err(ApiError::NotFound("Notatka nie należy do projektu".to_string()));
    }
    Ok(Json(note))
}

#[derive(Deserialize)]
pub struct CreateNotePayload {
    pub title: String,
    pub content: Option<String>,
    pub folder: Option<String>,
    pub source: Option<String>,
}

async fn create_note(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<CreateNotePayload>,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, payload.source.as_deref());

    let content = payload.content.unwrap_or_default();
    let note = NoteService::create_note(
        &state.db,
        &state.event_bus,
        &pid,
        &payload.title,
        &content,
        payload.folder.as_deref(),
        source,
    )?;

    Ok((StatusCode::CREATED, Json(note)))
}

#[derive(Deserialize)]
pub struct UpdateNotePayload {
    pub title: Option<String>,
    pub content: Option<String>,
    pub folder: Option<String>,
    pub source: Option<String>,
    pub base_updated_at: Option<String>,
}

async fn update_note(
    State(state): State<AppState>,
    Path((_pid, nid)): Path<(String, String)>,
    headers: HeaderMap,
    Json(payload): Json<UpdateNotePayload>,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, payload.source.as_deref());
    if payload.base_updated_at.is_some() {
        let existing = NoteService::get_note(&state.db, &nid)?;
        check_optimistic_timestamp(payload.base_updated_at.as_deref(), &existing.updated_at, "notatki")?;
    }

    let updated = NoteService::update_note(
        &state.db,
        &state.event_bus,
        &nid,
        payload.title.as_deref(),
        payload.content.as_deref(),
        payload.folder.as_deref(),
        source,
    )?;

    Ok(Json(updated))
}

#[derive(Deserialize)]
pub struct PatchNotePayload {
    pub mode: String,
    pub content: Option<String>,
    pub heading: Option<String>,
    pub position: Option<String>,
    pub target: Option<String>,
    pub replacement: Option<String>,
    pub replace_all: Option<bool>,
    pub expected_content_hash: Option<String>,
    pub source: Option<String>,
}

fn parse_nvt_heading(line: &str) -> Option<(u8, String, Option<String>)> {
    let trimmed = line.trim_start();
    if !trimmed.starts_with('#') {
        return None;
    }
    let level = trimmed.bytes().take_while(|&b| b == b'#').count();
    if level == 0 || level > 6 || trimmed.as_bytes().get(level) != Some(&b' ') {
        return None;
    }
    let raw_content = trimmed[level + 1..].trim();
    if let Some(pos) = raw_content.find("@id{") {
        if let Some(end_brace) = raw_content[pos..].find('}') {
            let custom_id = raw_content[pos + 4..pos + end_brace].trim().to_string();
            let clean_title = raw_content[..pos].trim().to_string();
            return Some((level as u8, clean_title, Some(custom_id)));
        }
    }
    Some((level as u8, raw_content.to_string(), None))
}

fn heading_matches(clean_title: &str, custom_id: Option<&str>, query: &str) -> bool {
    let q = query.trim();
    if q.is_empty() {
        return false;
    }
    if let Some(inner) = q.strip_prefix("@id{").and_then(|s| s.strip_suffix('}')) {
        let target_slug = inner.trim();
        return custom_id.is_some_and(|cid| cid.eq_ignore_ascii_case(target_slug));
    }
    if custom_id.is_some_and(|cid| cid.eq_ignore_ascii_case(q)) {
        return true;
    }
    if clean_title.to_lowercase() == q.to_lowercase() {
        return true;
    }
    let q_no_hash = q.trim_start_matches('#').trim();
    !q_no_hash.is_empty() && clean_title.to_lowercase() == q_no_hash.to_lowercase()
}

fn insert_under_heading_in_content(
    original: &str,
    heading: &str,
    addition: &str,
    insert_at_start: bool,
) -> Result<String, ApiError> {
    let line_sep = if original.contains("\r\n") { "\r\n" } else { "\n" };
    let has_trailing_nl = original.ends_with('\n');
    let mut lines: Vec<String> = original.lines().map(ToString::to_string).collect();

    let mut in_fenced_code = false;
    let mut nvt_block_end: Option<&str> = None;
    let mut matched: Option<(usize, u8)> = None;
    let mut next_heading_idx: Option<usize> = None;

    for (idx, line) in lines.iter().enumerate() {
        let trimmed = line.trim();
        if nvt_block_end.is_none() && trimmed.starts_with("```") {
            in_fenced_code = !in_fenced_code;
            continue;
        }
        if !in_fenced_code {
            if let Some(end_marker) = nvt_block_end {
                if trimmed == end_marker || (end_marker == "code{}" && trimmed == "code{e}") {
                    nvt_block_end = None;
                }
                continue;
            }
            if trimmed.starts_with("code{")
                && !trimmed.starts_with("code{}")
                && !trimmed.starts_with("code{e}")
            {
                nvt_block_end = Some("code{}");
                continue;
            }
            if trimmed == "raw{s}" {
                nvt_block_end = Some("raw{e}");
                continue;
            }
            if trimmed == "mermaid{s}" {
                nvt_block_end = Some("mermaid{e}");
                continue;
            }
        }
        if in_fenced_code || nvt_block_end.is_some() {
            continue;
        }

        if let Some((level, clean_title, custom_id)) = parse_nvt_heading(line) {
            if let Some((_, m_level)) = matched {
                if level <= m_level {
                    next_heading_idx = Some(idx);
                    break;
                }
            } else if heading_matches(&clean_title, custom_id.as_deref(), heading) {
                matched = Some((idx, level));
            }
        }
    }

    let (m_idx, _) = matched.ok_or_else(|| {
        ApiError::NotFound(format!("Nie znaleziono nagłówka '{}' w notatce", heading))
    })?;

    let insert_idx = if insert_at_start {
        m_idx + 1
    } else {
        let mut end_idx = next_heading_idx.unwrap_or(lines.len());
        while end_idx > m_idx + 1 && lines[end_idx - 1].trim().is_empty() {
            end_idx -= 1;
        }
        end_idx
    };

    let new_lines: Vec<String> = addition.lines().map(ToString::to_string).collect();
    lines.splice(insert_idx..insert_idx, new_lines);

    let mut out = lines.join(line_sep);
    if has_trailing_nl && !out.is_empty() {
        out.push_str(line_sep);
    }
    Ok(out)
}

fn apply_note_patch(existing_content: &str, payload: &PatchNotePayload) -> Result<String, ApiError> {
    let mode = payload.mode.trim().to_ascii_lowercase();
    match mode.as_str() {
        "append" => {
            let addition = payload.content.as_deref().ok_or_else(|| {
                ApiError::BadRequest("Tryb 'append' wymaga pola 'content'".to_string())
            })?;
            if existing_content.is_empty() {
                Ok(addition.to_string())
            } else if addition.is_empty() {
                Ok(existing_content.to_string())
            } else if existing_content.ends_with('\n') || addition.starts_with('\n') {
                Ok(format!("{existing_content}{addition}"))
            } else {
                Ok(format!("{existing_content}\n{addition}"))
            }
        }
        "prepend" => {
            let addition = payload.content.as_deref().ok_or_else(|| {
                ApiError::BadRequest("Tryb 'prepend' wymaga pola 'content'".to_string())
            })?;
            if existing_content.is_empty() {
                Ok(addition.to_string())
            } else if addition.is_empty() {
                Ok(existing_content.to_string())
            } else if addition.ends_with('\n') || existing_content.starts_with('\n') {
                Ok(format!("{addition}{existing_content}"))
            } else {
                Ok(format!("{addition}\n{existing_content}"))
            }
        }
        "insert_under_heading" => {
            let heading = payload
                .heading
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    ApiError::BadRequest(
                        "Tryb 'insert_under_heading' wymaga pola 'heading'".to_string(),
                    )
                })?;
            let addition = payload.content.as_deref().ok_or_else(|| {
                ApiError::BadRequest(
                    "Tryb 'insert_under_heading' wymaga pola 'content'".to_string(),
                )
            })?;
            let insert_at_start = match payload
                .position
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                None => false,
                Some(pos) => match pos.to_ascii_lowercase().as_str() {
                    "end" => false,
                    "start" => true,
                    _ => {
                        return Err(ApiError::BadRequest(
                            "Nieprawidłowy parametr 'position' (dozwolone: start, end)".to_string(),
                        ));
                    }
                },
            };
            insert_under_heading_in_content(existing_content, heading, addition, insert_at_start)
        }
        "replace" => {
            let target = payload
                .target
                .as_deref()
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    ApiError::BadRequest("Tryb 'replace' wymaga niepustego pola 'target'".to_string())
                })?;
            let replacement = payload
                .replacement
                .as_deref()
                .or(payload.content.as_deref())
                .ok_or_else(|| {
                    ApiError::BadRequest("Tryb 'replace' wymaga pola 'replacement'".to_string())
                })?;
            if !existing_content.contains(target) {
                return Err(ApiError::BadRequest(
                    "Nie znaleziono wskazanego fragmentu 'target' w treści notatki".to_string(),
                ));
            }
            if payload.replace_all.unwrap_or(false) {
                Ok(existing_content.replace(target, replacement))
            } else {
                Ok(existing_content.replacen(target, replacement, 1))
            }
        }
        _ => Err(ApiError::BadRequest(format!(
            "Nieobsługiwany tryb '{}'. Dozwolone: append, prepend, insert_under_heading, replace",
            payload.mode
        ))),
    }
}

async fn patch_note(
    State(state): State<AppState>,
    Path((pid, nid)): Path<(String, String)>,
    headers: HeaderMap,
    Json(payload): Json<PatchNotePayload>,
) -> Result<impl IntoResponse, ApiError> {
    let existing = NoteService::get_note(&state.db, &nid)?;
    if existing.project_id != pid {
        return Err(ApiError::NotFound("Notatka nie należy do projektu".to_string()));
    }

    if let Some(expected_hash) = payload
        .expected_content_hash
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if expected_hash != existing.content_hash {
            return Err(ApiError::Conflict(format!(
                "Konflikt wersji notatki: oczekiwano hash '{}', aktualny hash to '{}'",
                expected_hash, existing.content_hash
            )));
        }
    }

    let new_content = apply_note_patch(&existing.content, &payload)?;

    let source = resolve_request_source(&headers, payload.source.as_deref());

    let updated = NoteService::update_note(
        &state.db,
        &state.event_bus,
        &nid,
        None,
        Some(&new_content),
        None,
        source,
    )?;

    Ok(Json(updated))
}

async fn delete_note(
    State(state): State<AppState>,
    Path((_pid, nid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, ApiError> {
    let source = resolve_request_source(&headers, None);
    NoteService::delete_note(&state.db, &state.event_bus, &nid, source)?;
    Ok(Json(serde_json::json!({ "success": true })))
}

#[derive(Deserialize)]
pub struct ParseNvtPayload {
    pub content: String,
    #[serde(default)]
    pub project_id: Option<String>,
}

async fn parse_nvt(
    State(state): State<AppState>,
    Json(payload): Json<ParseNvtPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let mut lexer = Lexer::new(&payload.content);
    let tokens = lexer.tokenize();
    let ast = Parser::parse(tokens);
    let html = crate::nvt_parser::render_with_db(&ast, Some(&state.db), payload.project_id.as_deref());

    Ok(Json(serde_json::json!({
        "html": html,
        "ast": ast
    })))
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
    async fn test_lightweight_list_notes_and_patch_modes() {
        let token = "notes_patch_tok";
        let port = spawn_test_api(token).await;
        let base = format!("http://127.0.0.1:{port}");
        let client = reqwest::Client::new();

        let proj: serde_json::Value = client
            .post(format!("{base}/api/projects"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "name": "Notes Patch Proj" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let pid = proj["id"].as_str().unwrap().to_string();

        let long_body = format!(
            "# Główna Dokumentacja @id{{main-doc}}\nWstęp.\n\n## Zadania @id{{tasks-sec}}\n+[] Pierwsze zadanie\n\n## Podsumowanie\n{}",
            "Zażółć gęślą jaźń ".repeat(20)
        );
        let created: serde_json::Value = client
            .post(format!("{base}/api/projects/{pid}/notes"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "title": "Architektura NVT",
                "content": long_body
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let nid = created["id"].as_str().unwrap().to_string();
        let initial_hash = created["content_hash"].as_str().unwrap().to_string();

        // 1. Default REST list_notes includes content (backwards-compat)
        let full_list: Vec<serde_json::Value> = client
            .get(format!("{base}/api/projects/{pid}/notes"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(full_list[0].get("content").is_some());

        // 2. include_content=false omits content and provides ~200-char excerpt
        let light_list: Vec<serde_json::Value> = client
            .get(format!("{base}/api/projects/{pid}/notes?include_content=false"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(light_list[0].get("content").is_none());
        let excerpt = light_list[0]["excerpt"].as_str().unwrap();
        assert!(excerpt.ends_with("..."));
        assert!(excerpt.chars().count() <= 205);

        // 3. PATCH with wrong expected_content_hash returns 409 Conflict
        let conflict_res = client
            .patch(format!("{base}/api/projects/{pid}/notes/{nid}"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "mode": "append",
                "content": "Dodatek",
                "expected_content_hash": "deadbeef"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(conflict_res.status(), reqwest::StatusCode::CONFLICT);

        // 4. PATCH insert_under_heading by @id{slug} with matching hash
        let patched1: serde_json::Value = client
            .patch(format!("{base}/api/projects/{pid}/notes/{nid}"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "mode": "insert_under_heading",
                "heading": "@id{tasks-sec}",
                "content": "+[] Drugie zadanie",
                "expected_content_hash": initial_hash
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let c1 = patched1["content"].as_str().unwrap();
        assert!(c1.contains("+[] Pierwsze zadanie\n+[] Drugie zadanie\n\n## Podsumowanie"));

        // 5. PATCH insert_under_heading by heading text
        let patched2: serde_json::Value = client
            .patch(format!("{base}/api/projects/{pid}/notes/{nid}"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "mode": "insert_under_heading",
                "heading": "Podsumowanie",
                "position": "start",
                "content": "Kluczowy wniosek."
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(patched2["content"]
            .as_str()
            .unwrap()
            .contains("## Podsumowanie\nKluczowy wniosek."));

        // 6. PATCH prepend, append, replace
        let patched3: serde_json::Value = client
            .patch(format!("{base}/api/projects/{pid}/notes/{nid}"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "mode": "prepend",
                "content": "font_base{15}"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(patched3["content"].as_str().unwrap().starts_with("font_base{15}\n"));

        let patched4: serde_json::Value = client
            .patch(format!("{base}/api/projects/{pid}/notes/{nid}"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "mode": "append",
                "content": "---\nKoniec."
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(patched4["content"].as_str().unwrap().ends_with("---\nKoniec."));

        let patched5: serde_json::Value = client
            .patch(format!("{base}/api/projects/{pid}/notes/{nid}"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "mode": "replace",
                "target": "Kluczowy wniosek.",
                "replacement": "Zaktualizowany wniosek."
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let c5 = patched5["content"].as_str().unwrap();
        assert!(c5.contains("Zaktualizowany wniosek."));
        assert!(!c5.contains("Kluczowy wniosek."));
    }
}

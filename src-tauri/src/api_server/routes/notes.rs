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
use crate::events::Source;
use crate::nvt_parser::{lexer::Lexer, parser::Parser, renderer::Renderer};
use crate::services::NoteService;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/projects/:pid/notes", get(list_notes).post(create_note))
        .route("/api/projects/:pid/notes/:nid", get(get_note).put(update_note).delete(delete_note))
        .route("/api/nvt/parse", post(parse_nvt))
}

async fn list_notes(
    State(state): State<AppState>,
    Path(pid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let notes = NoteService::list_notes(&state.db, &pid)?;
    Ok(Json(notes))
}

async fn get_note(
    State(state): State<AppState>,
    Path((_pid, nid)): Path<(String, String)>,
) -> Result<impl IntoResponse, ApiError> {
    let note = NoteService::get_note(&state.db, &nid)?;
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
    Json(payload): Json<CreateNotePayload>,
) -> Result<impl IntoResponse, ApiError> {
    let source = payload
        .source
        .as_deref()
        .unwrap_or("api")
        .parse::<Source>()
        .unwrap_or(Source::Mcp);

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
}

async fn update_note(
    State(state): State<AppState>,
    Path((_pid, nid)): Path<(String, String)>,
    Json(payload): Json<UpdateNotePayload>,
) -> Result<impl IntoResponse, ApiError> {
    let source = payload
        .source
        .as_deref()
        .unwrap_or("api")
        .parse::<Source>()
        .unwrap_or(Source::Mcp);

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

async fn delete_note(
    State(state): State<AppState>,
    Path((_pid, nid)): Path<(String, String)>,
) -> Result<impl IntoResponse, ApiError> {
    NoteService::delete_note(&state.db, &state.event_bus, &nid, Source::Mcp)?;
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
    let html = Renderer::render_with_db(&ast, Some(&state.db), payload.project_id.as_deref());

    Ok(Json(serde_json::json!({
        "html": html,
        "ast": ast
    })))
}

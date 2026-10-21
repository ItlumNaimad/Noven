use crate::nvt_parser::{lexer::Lexer, parser::Parser, renderer::Renderer};
use crate::db::connection::Database;
use crate::db::models::{Note, Task};
use crate::db::tasks;
use crate::events::{EventBus, Source};
use crate::services::NoteService;
use tauri::{AppHandle, Emitter, State};

#[tauri::command]
pub fn parse_nvt_content(
    db: State<'_, Database>,
    content: String,
    project_id: Option<String>,
) -> Result<String, String> {
    let mut lexer = Lexer::new(&content);
    let tokens = lexer.tokenize();
    let ast = Parser::parse(tokens);
    Ok(Renderer::render_with_db(&ast, Some(&db), project_id.as_deref()))
}

#[tauri::command]
pub fn list_notes(db: State<'_, Database>, project_id: String) -> Result<Vec<Note>, String> {
    NoteService::list_notes(&db, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_all_notes(db: State<'_, Database>, limit: Option<u32>) -> Result<Vec<Note>, String> {
    NoteService::list_all_notes(&db, limit.unwrap_or(20)).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_note(db: State<'_, Database>, note_id: String) -> Result<Note, String> {
    NoteService::get_note(&db, &note_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_note(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    project_id: String,
    title: String,
    content: String,
    folder: Option<String>,
) -> Result<Note, String> {
    NoteService::create_note(
        &db,
        &event_bus,
        &project_id,
        &title,
        &content,
        folder.as_deref(),
        Source::Ui,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_note(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    note_id: String,
    title: Option<String>,
    content: Option<String>,
    folder: Option<String>,
) -> Result<Note, String> {
    NoteService::update_note(
        &db,
        &event_bus,
        &note_id,
        title.as_deref(),
        content.as_deref(),
        folder.as_deref(),
        Source::Ui,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn move_note_to_folder(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    note_id: String,
    folder: Option<String>,
) -> Result<Note, String> {
    NoteService::update_note(
        &db,
        &event_bus,
        &note_id,
        None,
        None,
        folder.as_deref(),
        Source::Ui,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_note_folders(db: State<'_, Database>, project_id: String) -> Result<Vec<String>, String> {
    NoteService::list_folders(&db, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_note(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    note_id: String,
) -> Result<(), String> {
    NoteService::delete_note(&db, &event_bus, &note_id, Source::Ui).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn toggle_nvt_task(
    app: AppHandle,
    db: State<'_, Database>,
    task_id: String,
    note_id: String,
) -> Result<Task, String> {
    let task = tasks::toggle_nvt_task(&db, &task_id, &note_id).map_err(|e| e.to_string())?;
    let _ = app.emit("task-moved", &task);
    let _ = app.emit("note-updated", &note_id);
    Ok(task)
}

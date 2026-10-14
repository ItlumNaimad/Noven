use crate::nvt_parser::{lexer::Lexer, parser::Parser, renderer::Renderer};
use crate::db::connection::Database;
use crate::db::models::{Note, Task};
use crate::db::{notes, tasks};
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
    let conn = db.writer.lock().map_err(|e| e.to_string())?;
    notes::list_notes(&conn, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_all_notes(db: State<'_, Database>, limit: Option<u32>) -> Result<Vec<Note>, String> {
    let conn = db.writer.lock().map_err(|e| e.to_string())?;
    notes::list_all_notes(&conn, limit.unwrap_or(20)).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_note(db: State<'_, Database>, note_id: String) -> Result<Note, String> {
    let conn = db.writer.lock().map_err(|e| e.to_string())?;
    notes::get_note(&conn, &note_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_note(
    app: AppHandle,
    db: State<'_, Database>,
    project_id: String,
    title: String,
    content: String,
    folder: Option<String>,
) -> Result<Note, String> {
    let conn = db.writer.lock().map_err(|e| e.to_string())?;
    let note = notes::create_note_with_folder(&conn, &project_id, &title, &content, folder.as_deref())
        .map_err(|e| e.to_string())?;
    let _ = app.emit("note-updated", &note.id);
    let _ = app.emit("task-created", ());
    Ok(note)
}

#[tauri::command]
pub fn update_note(
    app: AppHandle,
    db: State<'_, Database>,
    note_id: String,
    title: Option<String>,
    content: Option<String>,
    folder: Option<String>,
) -> Result<Note, String> {
    let conn = db.writer.lock().map_err(|e| e.to_string())?;
    let note = notes::update_note_full(&conn, &note_id, title.as_deref(), content.as_deref(), folder.as_deref())
        .map_err(|e| e.to_string())?;
    let _ = app.emit("note-updated", &note.id);
    let _ = app.emit("task-created", ());
    Ok(note)
}

#[tauri::command]
pub fn move_note_to_folder(
    app: AppHandle,
    db: State<'_, Database>,
    note_id: String,
    folder: Option<String>,
) -> Result<Note, String> {
    let conn = db.writer.lock().map_err(|e| e.to_string())?;
    let note = notes::update_note_folder(&conn, &note_id, folder.as_deref()).map_err(|e| e.to_string())?;
    let _ = app.emit("note-updated", &note.id);
    Ok(note)
}

#[tauri::command]
pub fn list_note_folders(db: State<'_, Database>, project_id: String) -> Result<Vec<String>, String> {
    let conn = db.writer.lock().map_err(|e| e.to_string())?;
    notes::list_folders(&conn, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_note(db: State<'_, Database>, note_id: String) -> Result<(), String> {
    let conn = db.writer.lock().map_err(|e| e.to_string())?;
    notes::delete_note(&conn, &note_id).map_err(|e| e.to_string())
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

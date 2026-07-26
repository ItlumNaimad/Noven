use crate::nvt_parser::{lexer::Lexer, parser::Parser, renderer::Renderer};
use crate::db::connection::Database;
use crate::db::models::Note;
use crate::db::notes;
use tauri::State;

#[tauri::command]
pub fn parse_nvt_content(content: String) -> Result<String, String> {
    let mut lexer = Lexer::new(&content);
    let tokens = lexer.tokenize();
    let ast = Parser::parse(tokens);
    Ok(Renderer::render(&ast))
}

#[tauri::command]
pub fn list_notes(db: State<'_, Database>, project_id: String) -> Result<Vec<Note>, String> {
    let conn = db.writer.lock().map_err(|e| e.to_string())?;
    notes::list_notes(&conn, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_note(db: State<'_, Database>, note_id: String) -> Result<Note, String> {
    let conn = db.writer.lock().map_err(|e| e.to_string())?;
    notes::get_note(&conn, &note_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_note(
    db: State<'_, Database>,
    project_id: String,
    title: String,
    content: String,
) -> Result<Note, String> {
    let conn = db.writer.lock().map_err(|e| e.to_string())?;
    notes::create_note(&conn, &project_id, &title, &content).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_note(
    db: State<'_, Database>,
    note_id: String,
    title: Option<String>,
    content: Option<String>,
) -> Result<Note, String> {
    let conn = db.writer.lock().map_err(|e| e.to_string())?;
    notes::update_note(&conn, &note_id, title.as_deref(), content.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_note(db: State<'_, Database>, note_id: String) -> Result<(), String> {
    let conn = db.writer.lock().map_err(|e| e.to_string())?;
    notes::delete_note(&conn, &note_id).map_err(|e| e.to_string())
}

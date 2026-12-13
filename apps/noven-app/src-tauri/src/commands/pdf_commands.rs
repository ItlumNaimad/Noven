use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, State};
use crate::db::connection::Database;
use crate::db::models::Note;
use crate::db::notes;

#[derive(Debug, Serialize, Deserialize)]
pub struct PdfExtractResult {
    pub file_name: String,
    pub text: String,
    pub word_count: usize,
    pub char_count: usize,
}

#[tauri::command]
pub async fn pick_pdf_file() -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(|| {
        let file = rfd::FileDialog::new()
            .add_filter("Dokumenty PDF (*.pdf)", &["pdf"])
            .pick_file();
        Ok(file.map(|p| p.to_string_lossy().to_string()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn extract_pdf_from_path(path: String) -> Result<PdfExtractResult, String> {
    tokio::task::spawn_blocking(move || {
        let path_buf = PathBuf::from(&path);
        if !path_buf.exists() {
            return Err(format!("Plik nie istnieje: {}", path));
        }

        let file_name = path_buf
            .file_name()
            .map(|f| f.to_string_lossy().to_string())
            .unwrap_or_else(|| "dokument.pdf".to_string());

        let text = pdf_extract::extract_text(&path_buf)
            .map_err(|e| format!("Błąd ekstrakcji tekstu z PDF: {}", e))?;

        let word_count = text.split_whitespace().count();
        let char_count = text.chars().count();

        Ok(PdfExtractResult {
            file_name,
            text,
            word_count,
            char_count,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn extract_pdf_from_bytes(bytes: Vec<u8>, file_name: Option<String>) -> Result<PdfExtractResult, String> {
    tokio::task::spawn_blocking(move || {
        let text = pdf_extract::extract_text_from_mem(&bytes)
            .map_err(|e| format!("Błąd ekstrakcji tekstu z pamięci PDF: {}", e))?;

        let name = file_name.unwrap_or_else(|| "dokument.pdf".to_string());
        let word_count = text.split_whitespace().count();
        let char_count = text.chars().count();

        Ok(PdfExtractResult {
            file_name: name,
            text,
            word_count,
            char_count,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn convert_pdf_to_nvt_note(
    app: AppHandle,
    db: State<'_, Database>,
    project_id: String,
    file_name: String,
    text: String,
    folder: Option<String>,
) -> Result<Note, String> {
    let conn = db.writer.lock().map_err(|e| e.to_string())?;

    let clean_name = file_name.trim_end_matches(".pdf").trim_end_matches(".PDF");
    let title = format!("[PDF] {}", clean_name);
    let now = chrono::Local::now().format("%Y-%m-%d %H:%M").to_string();
    let words = text.split_whitespace().count();

    // Formatowanie w unikalnym formacie NovumText (.nvt)
    let nvt_content = format!(
        "# {}\n\nbox{{label=\"Dokument PDF\", border=#10b981, bg=#064e3b, icon=\"📄\", color=\"#34d399\"}}\nŹródło: `{}`\nData importu: {}\nLiczba słów: {}\nStatus: Gotowy do analizy Novus AI\nbox{{}}\n\n## Wyekstrahowana Treść\n\n{}\n",
        title, file_name, now, words, text.trim()
    );

    let target_folder = folder.or_else(|| Some("PDF Dokumenty".to_string()));
    let note = notes::create_note_with_folder(&conn, &project_id, &title, &nvt_content, target_folder.as_deref())
        .map_err(|e| e.to_string())?;

    let _ = app.emit("note-updated", &note.id);
    let _ = app.emit("task-created", ());
    Ok(note)
}

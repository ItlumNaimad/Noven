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

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct SaveProjectImageResult {
    pub file_name: String,
    pub relative_path: String,
    pub full_path: String,
    pub asset_url: String,
    pub note_id: Option<String>,
}

#[tauri::command]
pub fn save_project_image(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    project_id: String,
    folder: Option<String>,
    file_name: String,
    base64_data: String,
    create_note: Option<bool>,
) -> Result<SaveProjectImageResult, String> {
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD as BASE64;
    use std::path::{Path, PathBuf};

    let project = crate::db::projects::get_project(&db, &project_id).map_err(|e| e.to_string())?;

    let base_dir = if let Some(ref dir) = project.project_dir {
        if !dir.is_empty() {
            PathBuf::from(dir)
        } else {
            dirs::data_dir()
                .unwrap_or_else(|| PathBuf::from("."))
                .join("noven")
                .join("projects")
                .join(&project_id)
        }
    } else {
        dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("noven")
            .join("projects")
            .join(&project_id)
    };

    let safe_folder = folder.as_deref().map(|f| {
        f.chars()
            .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_' || *c == ' ')
            .collect::<String>()
    });

    let assets_dir = if let Some(ref f) = safe_folder {
        if !f.is_empty() {
            base_dir.join("assets").join(f)
        } else {
            base_dir.join("assets")
        }
    } else {
        base_dir.join("assets")
    };

    std::fs::create_dir_all(&assets_dir).map_err(|e| format!("Nie udało się utworzyć folderu assets: {}", e))?;

    let raw_name = Path::new(&file_name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("image.png");

    let clean_stem: String = raw_name
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect();

    let ext = Path::new(raw_name)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("png");

    let clean_name = format!("{}.{}", clean_stem.trim_matches('-'), ext);
    let target_file_name = if clean_name == format!(".{}", ext) {
        format!("image_{}.{}", chrono::Utc::now().timestamp(), ext)
    } else {
        clean_name
    };

    let target_path = assets_dir.join(&target_file_name);

    let clean_base64 = if let Some(comma_pos) = base64_data.find(',') {
        &base64_data[comma_pos + 1..]
    } else {
        &base64_data
    };

    let bytes = BASE64.decode(clean_base64.trim())
        .map_err(|e| format!("Błąd dekodowania obrazka Base64: {}", e))?;

    std::fs::write(&target_path, bytes)
        .map_err(|e| format!("Nie udało się zapisać pliku graficznego: {}", e))?;

    let rel_path = if let Some(ref f) = safe_folder {
        if !f.is_empty() {
            format!("assets/{}/{}", f, target_file_name)
        } else {
            format!("assets/{}", target_file_name)
        }
    } else {
        format!("assets/{}", target_file_name)
    };

    let full_path_str = target_path.to_string_lossy().to_string();
    let asset_url = format!("asset://localhost/{}", full_path_str.replace('\\', "/"));

    let mut note_id = None;
    if create_note.unwrap_or(false) {
        let note_title = Path::new(&target_file_name)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Zdjęcie")
            .to_string();

        let note_content = format!(
            "# {}\n\nimage{{src=\"{}\", width=640, align=center, scale=1.0, shadow=true, radius=10, caption=\"{}\"}}\n",
            note_title, rel_path, note_title
        );

        let created_note = NoteService::create_note(
            &db,
            &event_bus,
            &project_id,
            &note_title,
            &note_content,
            folder.as_deref(),
            Source::Ui,
        ).map_err(|e| e.to_string())?;

        note_id = Some(created_note.id);
    }

    Ok(SaveProjectImageResult {
        file_name: target_file_name,
        relative_path: rel_path,
        full_path: full_path_str,
        asset_url,
        note_id,
    })
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExternalFilePayload {
    pub path: String,
    pub file_name: String,
    pub title: String,
    pub extension: String,
    pub content: String,
}

static STARTUP_FILE_CONSUMED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

fn read_external_file_payload(path: &std::path::Path) -> Result<ExternalFilePayload, String> {
    let content = std::fs::read_to_string(path)
        .map_err(|e| format!("Nie udało się odczytać pliku {}: {}", path.display(), e))?;
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("dokument.nvt")
        .to_string();
    let title = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Dokument")
        .to_string();
    let extension = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("txt")
        .to_lowercase();

    Ok(ExternalFilePayload {
        path: path.to_string_lossy().to_string(),
        file_name,
        title,
        extension,
        content,
    })
}

#[tauri::command]
pub fn get_startup_external_file() -> Result<Option<ExternalFilePayload>, String> {
    if STARTUP_FILE_CONSUMED.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return Ok(None);
    }

    for arg in std::env::args().skip(1) {
        if arg.starts_with('-') {
            continue;
        }
        let candidate = std::path::PathBuf::from(&arg);
        if candidate.is_file() {
            let ext = candidate
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_lowercase();
            if matches!(ext.as_str(), "nvt" | "md" | "markdown" | "txt" | "json") {
                return read_external_file_payload(&candidate).map(Some);
            }
        }
    }

    Ok(None)
}

#[tauri::command]
pub fn pick_external_text_file() -> Result<Option<ExternalFilePayload>, String> {
    let picked = rfd::FileDialog::new()
        .set_title("Otwórz plik w Noven Lite (.nvt, .md, .txt, .json)")
        .add_filter(
            "Dokumenty Noven Lite (*.nvt, *.md, *.markdown, *.txt, *.json)",
            &["nvt", "md", "markdown", "txt", "json"],
        )
        .pick_file();

    match picked {
        Some(path) => read_external_file_payload(&path).map(Some),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn save_external_text_file(
    path: Option<String>,
    default_name: Option<String>,
    content: String,
) -> Result<Option<ExternalFilePayload>, String> {
    let target_path = if let Some(existing) = path.filter(|p| !p.trim().is_empty()) {
        std::path::PathBuf::from(existing)
    } else {
        let suggested = default_name
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| "dokument.nvt".to_string());
        let picked = rfd::FileDialog::new()
            .set_title("Zapisz plik z Noven Lite")
            .set_file_name(&suggested)
            .add_filter("NovumText (*.nvt)", &["nvt"])
            .add_filter("Markdown (*.md)", &["md", "markdown"])
            .add_filter("Plik tekstowy (*.txt)", &["txt"])
            .add_filter("JSON (*.json)", &["json"])
            .save_file();
        match picked {
            Some(p) => p,
            None => return Ok(None),
        }
    };

    std::fs::write(&target_path, &content).map_err(|e| {
        format!(
            "Nie udało się zapisać pliku {}: {}",
            target_path.display(),
            e
        )
    })?;

    read_external_file_payload(&target_path).map(Some)
}



use crate::nvt_parser::{lexer::Lexer, parser::Parser};
#[cfg(test)]
use crate::nvt_parser::renderer::Renderer;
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
    file_path: Option<String>,
) -> Result<String, String> {
    let normalized = normalize_and_guard_nvt_input(&content);
    let mut lexer = Lexer::new(&normalized);
    let tokens = lexer.tokenize();
    let ast = Parser::parse(tokens);
    let html = crate::nvt_parser::render_with_db(&ast, Some(&db), project_id.as_deref());
    Ok(resolve_relative_images_in_html(&html, file_path.as_deref()))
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

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExternalFilePayload {
    pub path: String,
    pub file_name: String,
    pub title: String,
    pub extension: String,
    pub content: String,
}

fn decode_text_bytes_lossless(bytes: &[u8]) -> String {
    let raw = if bytes.starts_with(&[0xFF, 0xFE]) {
        let u16_words: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        String::from_utf16_lossy(&u16_words)
    } else if bytes.starts_with(&[0xFE, 0xFF]) {
        let u16_words: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        String::from_utf16_lossy(&u16_words)
    } else {
        String::from_utf8_lossy(bytes).into_owned()
    };

    raw.trim_start_matches('\u{feff}').replace("\r\n", "\n")
}

pub fn read_external_file_payload(path: &std::path::Path) -> Result<ExternalFilePayload, String> {
    let bytes = std::fs::read(path)
        .map_err(|e| format!("Nie udało się odczytać pliku {}: {}", path.display(), e))?;
    let content = decode_text_bytes_lossless(&bytes);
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

fn percent_decode_path(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex_str, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn clean_cli_path_arg(arg: &str) -> String {
    let mut s = arg.trim().trim_matches('"').trim_matches('\'').trim().to_string();
    if let Some(rest) = s.strip_prefix("file:///") {
        let decoded = percent_decode_path(rest);
        if decoded.as_bytes().get(1) == Some(&b':') {
            s = decoded;
        } else {
            s = format!("/{}", decoded);
        }
    } else if let Some(rest) = s.strip_prefix("file://") {
        s = percent_decode_path(rest);
    }
    s
}

fn is_supported_external_text_file(path: &std::path::Path) -> bool {
    if !path.is_file() {
        return false;
    }
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    matches!(ext.as_str(), "nvt" | "md" | "markdown" | "txt" | "json")
}

pub fn resolve_startup_file_path_from_args<I, S>(args: I) -> Option<std::path::PathBuf>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let non_flag_args: Vec<String> = args
        .into_iter()
        .map(|a| a.as_ref().to_string())
        .filter(|a| {
            let trimmed = a.trim();
            !trimmed.is_empty() && !trimmed.starts_with('-')
        })
        .collect();

    for raw_arg in &non_flag_args {
        let cleaned = clean_cli_path_arg(raw_arg);
        if cleaned.is_empty() {
            continue;
        }
        let candidate = std::path::PathBuf::from(&cleaned);
        if is_supported_external_text_file(&candidate) {
            return Some(candidate);
        }
    }

    if non_flag_args.len() > 1 {
        let joined = clean_cli_path_arg(&non_flag_args.join(" "));
        let candidate = std::path::PathBuf::from(&joined);
        if is_supported_external_text_file(&candidate) {
            return Some(candidate);
        }
    }

    None
}

#[tauri::command]
pub fn get_startup_external_file() -> Result<Option<ExternalFilePayload>, String> {
    if let Some(candidate) = resolve_startup_file_path_from_args(std::env::args().skip(1)) {
        return read_external_file_payload(&candidate).map(Some);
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

fn convert_obsidian_embeds_on_line(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut rest = line;
    while let Some(start) = rest.find("![[") {
        out.push_str(&rest[..start]);
        let after_open = &rest[start + 3..];
        if let Some(end) = after_open.find("]]") {
            let inner = after_open[..end].trim();
            if !inner.is_empty() {
                let (target, alt) = if let Some((t, a)) = inner.split_once('|') {
                    (t.trim(), a.trim())
                } else {
                    (inner, inner)
                };
                out.push_str(&format!("![{}]({})", alt, target));
            }
            rest = &after_open[end + 2..];
        } else {
            out.push_str("\\![[");
            rest = after_open;
        }
    }
    out.push_str(rest);
    out
}

fn convert_markdown_double_delim(segment: &str, delim: &str, nvt_prefix: &str) -> String {
    let mut out = String::with_capacity(segment.len());
    let mut rest = segment;
    let dlen = delim.len();
    while let Some(start) = rest.find(delim) {
        out.push_str(&rest[..start]);
        let after_open = &rest[start + dlen..];
        // Do not touch NVT underline `__{...}` or similar `{` syntax
        if after_open.starts_with('{') {
            out.push_str(delim);
            rest = after_open;
            continue;
        }
        if let Some(end) = after_open.find(delim) {
            let inner = &after_open[..end];
            if !inner.is_empty() && !inner.contains('{') && !inner.contains('}') {
                out.push_str(nvt_prefix);
                out.push('{');
                out.push_str(inner);
                out.push('}');
                rest = &after_open[end + dlen..];
                continue;
            }
        }
        out.push_str(delim);
        rest = after_open;
    }
    out.push_str(rest);
    out
}

fn has_balanced_brace(s: &str) -> bool {
    let mut depth = 1usize;
    for ch in s.chars() {
        if ch == '{' {
            depth += 1;
        } else if ch == '}' {
            depth -= 1;
            if depth == 0 {
                return true;
            }
        }
    }
    false
}

fn is_valid_lexer_color_tag(after_prefix: &str) -> bool {
    if let Some(brace_end) = after_prefix.find('}') {
        let after_brace = &after_prefix[brace_end + 1..];
        if let Some(inside_bracket) = after_brace.strip_prefix('[') {
            return inside_bracket.contains(']');
        }
        if let Some(inside_brace) = after_brace.strip_prefix('{') {
            return inside_brace.contains('}');
        }
    }
    false
}

fn is_valid_lexer_markdown_image(after_bang_bracket: &str) -> bool {
    if let Some(close_bracket) = after_bang_bracket.find(']') {
        let after_bracket = &after_bang_bracket[close_bracket + 1..];
        if let Some(inside_paren) = after_bracket.strip_prefix('(') {
            return inside_paren.contains(')');
        }
    }
    false
}

fn is_valid_inline_align_tag(after_prefix: &str) -> bool {
    let mut depth = 1usize;
    let mut end_idx = None;
    for (idx, ch) in after_prefix.char_indices() {
        if ch == '{' {
            depth += 1;
        } else if ch == '}' {
            depth -= 1;
            if depth == 0 {
                end_idx = Some(idx);
                break;
            }
        }
    }
    if let Some(end) = end_idx {
        let inner = &after_prefix[..end];
        inner.contains(',') || inner.contains(':')
    } else {
        false
    }
}

fn sanitize_non_code_segment(segment: &str, is_line_start_segment: bool) -> String {
    let with_obsidian = convert_obsidian_embeds_on_line(segment);
    let with_bold = convert_markdown_double_delim(&with_obsidian, "**", "*");
    let with_strike = convert_markdown_double_delim(&with_bold, "~~", "~");

    let s = with_strike.as_str();
    let mut out = String::with_capacity(s.len() + 8);
    let mut pos = 0usize;

    let bracketed_prefixes = [
        "+++{", "++{", "+{", "---{", "--{", "-{", "__{", "*{", "_{", "~{",
        "@trace{", "@note{", "@warn{", "@error{", "@tip{", "@box{", "@callout{",
        "trace{", "note{", "warn{", "error{", "tip{", "box{", "callout{",
        "@event{", "image{", "img{", "center{", "right{", "justify{", "left{", "vline{", "p{",
    ];

    while pos < s.len() {
        let rest = &s[pos..];
        let at_very_start = is_line_start_segment && pos == 0;

        if rest.starts_with('\\') {
            let mut chars = rest.chars();
            if let Some(first) = chars.next() {
                out.push(first);
                pos += first.len_utf8();
                if let Some(second) = chars.next() {
                    out.push(second);
                    pos += second.len_utf8();
                }
                continue;
            }
        }

        if let Some(after) = rest.strip_prefix("![") {
            if !is_valid_lexer_markdown_image(after) {
                out.push_str("\\![");
                pos += 2;
                continue;
            }
        }

        if let Some(after) = rest.strip_prefix("[[") {
            if !after.contains("]]") {
                out.push_str("\\[\\[");
                pos += 2;
                continue;
            }
        }

        if let Some(after) = rest.strip_prefix("color{") {
            if !is_valid_lexer_color_tag(after) {
                out.push_str("color\\{");
                pos += 6;
                continue;
            }
        }

        if let Some(after) = rest.strip_prefix("c{") {
            if !is_valid_lexer_color_tag(after) {
                out.push_str("c\\{");
                pos += 2;
                continue;
            }
        }

        if rest.starts_with("mermaid{") && !at_very_start {
            out.push_str("mermaid\\{");
            pos += 8;
            continue;
        }

        if let Some(after) = rest.strip_prefix("align{") {
            if !at_very_start && !is_valid_inline_align_tag(after) {
                out.push_str("align\\{");
                pos += 6;
                continue;
            }
        }

        let mut handled_prefix = false;
        if !at_very_start {
            for prefix in &bracketed_prefixes {
                if let Some(after) = rest.strip_prefix(prefix) {
                    if !has_balanced_brace(after) {
                        let without_brace = &prefix[..prefix.len() - 1];
                        out.push_str(without_brace);
                        out.push_str("\\{");
                        pos += prefix.len();
                        handled_prefix = true;
                        break;
                    }
                }
            }
        }
        if handled_prefix {
            continue;
        }

        let ch = rest.chars().next().unwrap();
        out.push(ch);
        pos += ch.len_utf8();
    }

    out
}

fn sanitize_line_outside_backticks(line: &str) -> String {
    let trimmed_start = line.trim_start_matches([' ', '\t']);
    let ws_len = line.len() - trimmed_start.len();
    let leading_ws = &line[..ws_len];

    // Normalize H5/H6 headings (`##### Title`, `###### Title`) to H4 (`#### Title`) for NVT Lexer
    let normalized_heading_storage: String;
    let body = if trimmed_start.starts_with("#####") {
        let hashes = trimmed_start.chars().take_while(|&c| c == '#').count();
        let after_hashes = &trimmed_start[hashes..];
        if after_hashes.starts_with(' ') {
            normalized_heading_storage = format!("####{}", after_hashes);
            normalized_heading_storage.as_str()
        } else {
            trimmed_start
        }
    } else {
        trimmed_start
    };

    // Split by inline backticks `...` so code spans are never altered
    let mut out = String::with_capacity(line.len() + 8);
    out.push_str(leading_ws);

    let mut rest = body;
    let mut is_first_segment = true;
    while let Some(tick_start) = rest.find('`') {
        let before = &rest[..tick_start];
        out.push_str(&sanitize_non_code_segment(before, is_first_segment));
        is_first_segment = false;

        let after_first_tick = &rest[tick_start + 1..];
        if let Some(tick_end) = after_first_tick.find('`') {
            out.push('`');
            out.push_str(&after_first_tick[..tick_end]);
            out.push('`');
            rest = &after_first_tick[tick_end + 1..];
        } else {
            // Unclosed single backtick: Lexer consumes until EOF
            out.push('`');
            out.push_str(after_first_tick);
            rest = "";
            break;
        }
    }

    if !rest.is_empty() {
        out.push_str(&sanitize_non_code_segment(rest, is_first_segment));
    }

    out
}

pub fn normalize_and_guard_nvt_input(raw: &str) -> String {
    let clean = raw.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let mut out_lines: Vec<String> = Vec::new();
    let mut in_md_fence = false;
    let mut in_nvt_code = false;
    let mut in_raw_block = false;
    let mut in_callout_depth = 0usize;

    let callout_openers = [
        "@trace{", "@note{", "@warn{", "@error{", "@tip{", "@box{", "@callout{", "@details{", "@collapse{",
        "note{", "warn{", "error{", "tip{", "box{", "callout{", "trace{", "details{", "collapse{",
    ];

    for line in clean.split('\n') {
        let trimmed = line.trim_start_matches([' ', '\t']);
        let trimmed_both = trimmed.trim_end();

        if in_md_fence {
            if trimmed_both.starts_with("```") {
                out_lines.push("code{e}".to_string());
                in_md_fence = false;
            } else if trimmed.starts_with("code{e}") || trimmed.starts_with("code{}") {
                out_lines.push(format!(" {}", line));
            } else {
                out_lines.push(line.to_string());
            }
            continue;
        }

        if in_nvt_code {
            if trimmed_both.starts_with("code{e}") || trimmed_both.starts_with("code{}") {
                in_nvt_code = false;
            }
            out_lines.push(line.to_string());
            continue;
        }

        if in_raw_block {
            if trimmed_both.starts_with("raw{e}") {
                in_raw_block = false;
            }
            out_lines.push(line.to_string());
            continue;
        }

        if let Some(after_ticks) = trimmed.strip_prefix("```") {
            let lang = after_ticks.trim();
            if lang.is_empty() {
                out_lines.push("code{s}".to_string());
            } else {
                out_lines.push(format!("code{{s, {}}}", lang));
            }
            in_md_fence = true;
            continue;
        }

        if trimmed.starts_with("code{")
            && !trimmed_both.starts_with("code{e}")
            && !trimmed_both.starts_with("code{}")
        {
            in_nvt_code = true;
            out_lines.push(line.to_string());
            continue;
        }

        if trimmed.starts_with("raw{s}") {
            in_raw_block = true;
            out_lines.push(line.to_string());
            continue;
        }

        // Track multi-line callouts so block openers aren't altered
        if callout_openers.iter().any(|p| trimmed.starts_with(p)) {
            let prefix = callout_openers.iter().find(|p| trimmed.starts_with(*p)).unwrap();
            let rest_of_line = trimmed[prefix.len()..].trim();
            let is_single_line = rest_of_line == "}"
                || (rest_of_line.ends_with('}') && !rest_of_line[..rest_of_line.len() - 1].contains('='));
            if !is_single_line {
                in_callout_depth += 1;
                out_lines.push(line.to_string());
                continue;
            }
        }

        if in_callout_depth > 0 {
            let is_closing = matches!(
                trimmed_both,
                "}" | "@end"
                    | "note{}" | "warn{}" | "error{}" | "tip{}" | "box{}" | "callout{}" | "trace{}" | "details{}" | "collapse{}"
                    | "@note{}" | "@warn{}" | "@error{}" | "@tip{}" | "@box{}" | "@callout{}" | "@trace{}" | "@details{}" | "@collapse{}"
            );
            if is_closing {
                in_callout_depth -= 1;
                out_lines.push(line.to_string());
                continue;
            }
        }

        out_lines.push(sanitize_line_outside_backticks(line));
    }

    if in_md_fence {
        out_lines.push("code{e}".to_string());
    }

    out_lines.join("\n")
}

fn resolve_relative_images_in_html(html: &str, file_path: Option<&str>) -> String {
    let fp = match file_path.filter(|s| !s.trim().is_empty()) {
        Some(p) => p,
        None => return html.to_string(),
    };
    let base_dir = match std::path::Path::new(fp).parent() {
        Some(dir) if dir.exists() => dir,
        _ => return html.to_string(),
    };

    use base64::Engine;
    use base64::engine::general_purpose::STANDARD as BASE64;

    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(idx) = rest.find("<img src=\"") {
        out.push_str(&rest[..idx + 10]);
        let after_src = &rest[idx + 10..];
        if let Some(end_quote) = after_src.find('"') {
            let raw_src = &after_src[..end_quote];
            let lower = raw_src.to_ascii_lowercase();
            let is_external_or_data = lower.starts_with("http://")
                || lower.starts_with("https://")
                || lower.starts_with("data:")
                || lower.starts_with("asset:")
                || lower.starts_with("blob:");

            let mut resolved_data_uri: Option<String> = None;
            if !is_external_or_data {
                let unescaped = raw_src
                    .replace("&amp;", "&")
                    .replace("&#39;", "'")
                    .replace("&quot;", "\"");
                let decoded = percent_decode_path(&unescaped);
                let candidate = {
                    let p = std::path::Path::new(&decoded);
                    if p.is_absolute() {
                        p.to_path_buf()
                    } else {
                        base_dir.join(p)
                    }
                };
                if candidate.is_file() {
                    let ext = candidate
                        .extension()
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    let mime = match ext.as_str() {
                        "png" => Some("image/png"),
                        "jpg" | "jpeg" => Some("image/jpeg"),
                        "gif" => Some("image/gif"),
                        "webp" => Some("image/webp"),
                        "svg" => Some("image/svg+xml"),
                        "bmp" => Some("image/bmp"),
                        "ico" => Some("image/x-icon"),
                        _ => None,
                    };
                    if let Some(mime_type) = mime {
                        if let Ok(meta) = std::fs::metadata(&candidate) {
                            if meta.len() <= 10 * 1024 * 1024 {
                                if let Ok(bytes) = std::fs::read(&candidate) {
                                    let b64 = BASE64.encode(&bytes);
                                    resolved_data_uri = Some(format!("data:{};base64,{}", mime_type, b64));
                                }
                            }
                        }
                    }
                }
            }

            if let Some(uri) = resolved_data_uri {
                out.push_str(&uri);
            } else {
                out.push_str(raw_src);
            }
            out.push('"');
            rest = &after_src[end_quote + 1..];
        } else {
            out.push_str(after_src);
            rest = "";
            break;
        }
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_and_parse_lista_bledow_markdown_never_hangs() {
        let md_sample = "Brak kolorów w przewodniku NovenText:\n\
![[Pasted image 20261122231659.png]]\n\
Dziwne formatowanie górnej części dokumentu AST:![[Pasted image 20261122231748.png]]\n\
Tu się coś zjebały nagłówki z metadanymi:\n\
![[Pasted image 20261122231835.png]]\n\
kolorowanie, ślad myślenia i pionowa linia nie działają:\n\
![[Pasted image 20261122232032.png]]\n\
\n\
W tym miejscu randomowo nie widać nagłówka `# 8.`\n\
![[Pasted image 20261122232137.png]]\n\
Nie widać żadnego stopnia, no chyba że wstawi się inny znak przed `8.` np klamrę `{`\n\
\n\
Odpalenie pliku markdown odpala całego Novena i na nim NovenLite, a powinien odpalić się sam NovenLite. No i w dodatku program nie wyświetla tekstu, nic się nie da zrobić i crashuje się po dopaleniu pliku markdown.";

        let normalized = normalize_and_guard_nvt_input(md_sample);
        let mut lexer = Lexer::new(&normalized);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("Brak kolorów w przewodniku NovenText:"));
        assert!(html.contains("Pasted image 20261122231659.png"));
        assert!(html.contains("Odpalenie pliku markdown odpala całego Novena"));
        assert!(html.contains("<code>{</code>"));
    }

    #[test]
    fn test_normalize_and_guard_complex_markdown_and_unclosed_triggers() {
        let complex_md = "\u{feff}# Tytuł z BOM\n\
##### Nagłówek piątego stopnia\n\
Tekst z **pogrubieniem** oraz ~~przekreśleniem~~ i `kodem c{0}`.\n\
Niepełny obrazek ![bez_ nawiasu] oraz func{} i vec{1, 2} i [[niezamknięty link\n\
```rust\n\
fn main() {\n\
    let x = vec{1, 2};\n\
}\n\
```\n\
Tekst po bloku kodu z *{niezamkniętą gwiazdką";

        let normalized = normalize_and_guard_nvt_input(complex_md);
        let mut lexer = Lexer::new(&normalized);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("<h1"), "BOM should be stripped so # H1 is recognized");
        assert!(html.contains("<h4"), "H5 should normalize to H4");
        assert!(html.contains("<strong>pogrubieniem</strong>"));
        assert!(html.contains("<del>przekreśleniem</del>"));
        assert!(html.contains("Tekst po bloku kodu"), "Text after ``` code block must not be swallowed");
    }

    #[test]
    fn test_decode_text_bytes_lossless_handles_bom_and_non_utf8() {
        // UTF-8 BOM + "# Nagłówek"
        let utf8_bom = b"\xEF\xBB\xBF# Nag\xc5\x82\xc3\xb3wek\r\nDruga linia";
        let decoded = decode_text_bytes_lossless(utf8_bom);
        assert_eq!(decoded, "# Nagłówek\nDruga linia");

        // Windows-1250 non-UTF-8 bytes should not panic or error
        let invalid_utf8 = b"Tekst z bajtem ANSI \xB3\xBF\xE6";
        let lossy = decode_text_bytes_lossless(invalid_utf8);
        assert!(lossy.starts_with("Tekst z bajtem ANSI "));
    }

    fn find_repo_root() -> std::path::PathBuf {
        let mut cur = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        loop {
            if cur.join("mcp-server").join("index.js").exists()
                || (cur.join("Cargo.toml").exists() && cur.join("crates").is_dir())
            {
                return cur.to_path_buf();
            }
            match cur.parent() {
                Some(parent) => cur = parent,
                None => return std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")),
            }
        }
    }

    #[test]
    fn test_resolve_startup_file_path_from_args_handles_quotes_and_repeats() {
        let bug_md = find_repo_root()
            .join("Lista Błędów")
            .join("Lista Błędów Noven.md");

        if bug_md.exists() {
            let quoted = format!("\"{}\"", bug_md.display());
            let r1 = resolve_startup_file_path_from_args(vec!["--flag".to_string(), quoted.clone()]);
            let r2 = resolve_startup_file_path_from_args(vec!["--flag".to_string(), quoted]);
            assert_eq!(r1.as_deref(), Some(bug_md.as_path()));
            assert_eq!(r2.as_deref(), Some(bug_md.as_path()));

            let payload = read_external_file_payload(&bug_md).expect("Should read Lista Błędów Noven.md");
            assert_eq!(payload.extension, "md");
            assert!(payload.content.contains("Odpalenie pliku markdown"));
        }
    }
}



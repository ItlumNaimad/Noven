use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

const MAX_RECENT_FILES: usize = 20;
const SUPPORTED_OPEN_EXTENSIONS: &[&str] = &["png", "webp", "jpg", "jpeg", "ico", "bmp", "nvphoto"];

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PhotoLaunchContext {
    pub open_path: Option<String>,
    pub new_width: Option<u32>,
    pub new_height: Option<u32>,
    pub project_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecentPhotoItem {
    pub path: String,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub updated_at: String,
    pub preview_data_url: Option<String>,
}

fn parse_dimensions(raw: &str) -> Option<(u32, u32)> {
    let trimmed = raw.trim();
    let mut parts = trimmed.split(['x', 'X']);
    let w_str = parts.next()?.trim();
    let h_str = parts.next()?.trim();
    if parts.next().is_some() {
        return None;
    }
    let width = w_str.parse::<u32>().ok()?;
    let height = h_str.parse::<u32>().ok()?;
    if width == 0 || height == 0 {
        return None;
    }
    Some((width, height))
}

fn non_empty(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

pub fn parse_cli_args(args: &[String]) -> PhotoLaunchContext {
    let mut ctx = PhotoLaunchContext::default();
    let mut i = 0;

    while i < args.len() {
        let arg = args[i].as_str();
        if arg == "--open" {
            if let Some(next) = args.get(i + 1) {
                if let Some(path) = non_empty(next) {
                    ctx.open_path = Some(path);
                }
                i += 2;
                continue;
            }
            i += 1;
            continue;
        }
        if let Some(value) = arg.strip_prefix("--open=") {
            if let Some(path) = non_empty(value) {
                ctx.open_path = Some(path);
            }
            i += 1;
            continue;
        }
        if arg == "--new" {
            if let Some(next) = args.get(i + 1) {
                if let Some((w, h)) = parse_dimensions(next) {
                    ctx.new_width = Some(w);
                    ctx.new_height = Some(h);
                }
                i += 2;
                continue;
            }
            i += 1;
            continue;
        }
        if let Some(value) = arg.strip_prefix("--new=") {
            if let Some((w, h)) = parse_dimensions(value) {
                ctx.new_width = Some(w);
                ctx.new_height = Some(h);
            }
            i += 1;
            continue;
        }
        if arg == "--project" {
            if let Some(next) = args.get(i + 1) {
                if let Some(id) = non_empty(next) {
                    ctx.project_id = Some(id);
                }
                i += 2;
                continue;
            }
            i += 1;
            continue;
        }
        if let Some(value) = arg.strip_prefix("--project=") {
            if let Some(id) = non_empty(value) {
                ctx.project_id = Some(id);
            }
            i += 1;
            continue;
        }
        if !arg.starts_with('-') && ctx.open_path.is_none() {
            if let Some(path) = non_empty(arg) {
                ctx.open_path = Some(path);
            }
        }
        i += 1;
    }

    ctx
}

fn recent_files_path() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("noven")
        .join("photo_recent.json")
}

fn paths_equal(a: &str, b: &str) -> bool {
    if cfg!(windows) {
        a.eq_ignore_ascii_case(b)
    } else {
        a == b
    }
}

fn load_recent_from_path(file_path: &Path) -> Vec<RecentPhotoItem> {
    let raw = match fs::read_to_string(file_path) {
        Ok(content) => content,
        Err(_) => return Vec::new(),
    };
    serde_json::from_str::<Vec<RecentPhotoItem>>(&raw).unwrap_or_default()
}

fn upsert_recent_item(
    mut items: Vec<RecentPhotoItem>,
    path: String,
    name: String,
    width: u32,
    height: u32,
) -> Vec<RecentPhotoItem> {
    let existing_preview = items
        .iter()
        .find(|item| paths_equal(&item.path, &path))
        .and_then(|item| item.preview_data_url.clone());

    items.retain(|item| !paths_equal(&item.path, &path));
    items.insert(
        0,
        RecentPhotoItem {
            path,
            name,
            width,
            height,
            updated_at: Utc::now().to_rfc3339(),
            preview_data_url: existing_preview,
        },
    );
    items.truncate(MAX_RECENT_FILES);
    items
}

#[tauri::command]
pub fn get_launch_context() -> PhotoLaunchContext {
    let args: Vec<String> = std::env::args().skip(1).collect();
    parse_cli_args(&args)
}

#[tauri::command]
pub fn list_recent_files() -> Vec<RecentPhotoItem> {
    let file_path = recent_files_path();
    load_recent_from_path(&file_path)
        .into_iter()
        .filter(|item| Path::new(&item.path).exists())
        .collect()
}

#[tauri::command]
pub fn record_recent_file(
    path: String,
    name: String,
    width: u32,
    height: u32,
) -> Result<(), String> {
    let clean_path = path.trim().to_string();
    if clean_path.is_empty() {
        return Err("Recent file path cannot be empty".to_string());
    }

    let file_path = recent_files_path();
    if let Some(parent) = file_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create recent files directory: {e}"))?;
    }

    let existing = load_recent_from_path(&file_path);
    let updated = upsert_recent_item(existing, clean_path, name, width, height);
    let json = serde_json::to_string_pretty(&updated)
        .map_err(|e| format!("Failed to serialize recent files list: {e}"))?;
    fs::write(&file_path, json).map_err(|e| format!("Failed to write recent files list: {e}"))
}

#[tauri::command]
pub fn pick_open_file() -> Option<String> {
    rfd::FileDialog::new()
        .add_filter("Images & Noven Photo", SUPPORTED_OPEN_EXTENSIONS)
        .pick_file()
        .map(|path| path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn pick_save_file(default_name: String, format: String) -> Option<String> {
    let ext = format.trim().trim_start_matches('.').to_ascii_lowercase();
    let mut dialog = rfd::FileDialog::new().set_file_name(&default_name);
    if !ext.is_empty() {
        let label = format!("{} (*.{})", ext.to_ascii_uppercase(), ext);
        dialog = dialog.add_filter(label, &[ext.as_str()]);
    }
    dialog
        .save_file()
        .map(|path| path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn to_args(slice: &[&str]) -> Vec<String> {
        slice.iter().map(|s| (*s).to_string()).collect()
    }

    #[test]
    fn test_parse_cli_args_open_and_project() {
        let args = to_args(&["--open", "C:/assets/hero.png", "--project", "proj-42"]);
        let ctx = parse_cli_args(&args);
        assert_eq!(ctx.open_path.as_deref(), Some("C:/assets/hero.png"));
        assert_eq!(ctx.project_id.as_deref(), Some("proj-42"));
        assert_eq!(ctx.new_width, None);
        assert_eq!(ctx.new_height, None);
    }

    #[test]
    fn test_parse_cli_args_new_dimensions() {
        let lower = parse_cli_args(&to_args(&["--new", "512x512"]));
        assert_eq!(lower.new_width, Some(512));
        assert_eq!(lower.new_height, Some(512));

        let upper = parse_cli_args(&to_args(&["--new=1024X768", "--project=alpha"]));
        assert_eq!(upper.new_width, Some(1024));
        assert_eq!(upper.new_height, Some(768));
        assert_eq!(upper.project_id.as_deref(), Some("alpha"));
    }

    #[test]
    fn test_parse_cli_args_invalid_new() {
        for bad in ["0x512", "512x0", "abc", "512", "512x512x2", ""] {
            let ctx = parse_cli_args(&to_args(&["--new", bad]));
            assert_eq!(ctx.new_width, None, "expected None width for {bad:?}");
            assert_eq!(ctx.new_height, None, "expected None height for {bad:?}");
        }
    }

    #[test]
    fn test_parse_cli_args_positional_fallback() {
        let ctx = parse_cli_args(&to_args(&["sprite.nvphoto"]));
        assert_eq!(ctx.open_path.as_deref(), Some("sprite.nvphoto"));

        // Explicit --open takes precedence when already set.
        let explicit = parse_cli_args(&to_args(&["--open", "first.png", "second.png"]));
        assert_eq!(explicit.open_path.as_deref(), Some("first.png"));

        // Unknown flags are ignored rather than captured as open_path.
        let unknown = parse_cli_args(&to_args(&["--verbose", "fallback.webp"]));
        assert_eq!(unknown.open_path.as_deref(), Some("fallback.webp"));
    }

    #[test]
    fn test_parse_cli_args_missing_flag_values() {
        let ctx = parse_cli_args(&to_args(&["--open"]));
        assert_eq!(ctx, PhotoLaunchContext::default());
        let ctx_new = parse_cli_args(&to_args(&["--new"]));
        assert_eq!(ctx_new, PhotoLaunchContext::default());
        let ctx_proj = parse_cli_args(&to_args(&["--project"]));
        assert_eq!(ctx_proj, PhotoLaunchContext::default());
    }

    #[test]
    fn test_upsert_recent_item_dedupes_and_caps() {
        let mut items = Vec::new();
        for i in 0..25 {
            items = upsert_recent_item(
                items,
                format!("C:/img/{i}.png"),
                format!("{i}.png"),
                64,
                64,
            );
        }
        assert_eq!(items.len(), MAX_RECENT_FILES);
        assert_eq!(items[0].path, "C:/img/24.png");

        items = upsert_recent_item(
            items,
            "C:/img/10.png".to_string(),
            "10-renamed.png".to_string(),
            128,
            128,
        );
        assert_eq!(items.len(), MAX_RECENT_FILES);
        assert_eq!(items[0].path, "C:/img/10.png");
        assert_eq!(items[0].name, "10-renamed.png");
        assert_eq!(
            items.iter().filter(|item| item.path == "C:/img/10.png").count(),
            1
        );
    }
}

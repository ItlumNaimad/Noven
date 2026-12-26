use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

pub const THEMES_DIR_ENV: &str = "NOVEN_THEMES_DIR";
pub const NVTHEME_EXTENSION: &str = "nvtheme";
const MAX_THEME_ID_LEN: usize = 128;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LocalThemeEntry {
    pub id: String,
    pub path: String,
    pub raw_json: String,
}

pub fn resolve_themes_dir() -> PathBuf {
    if let Some(override_dir) = std::env::var_os(THEMES_DIR_ENV) {
        let p = PathBuf::from(override_dir);
        if !p.as_os_str().is_empty() {
            return p;
        }
    }
    dirs::data_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("noven")
        .join("themes")
}

/// Strictly validates a theme identifier / filename stem.
/// Allows only ASCII `[a-zA-Z0-9._-]`, rejects empty strings, leading dots,
/// `..` traversal sequences, and path separators.
pub fn validate_theme_id(id: &str) -> Result<String, String> {
    let trimmed = id.trim();
    if trimmed.is_empty() {
        return Err("Theme id must not be empty".to_string());
    }
    if trimmed.len() > MAX_THEME_ID_LEN {
        return Err(format!(
            "Theme id exceeds maximum length of {MAX_THEME_ID_LEN} characters"
        ));
    }
    if trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains('\0') {
        return Err("Theme id must not contain path separators or null bytes".to_string());
    }
    if trimmed.contains("..") {
        return Err("Theme id must not contain '..'".to_string());
    }
    if trimmed.starts_with('.') {
        return Err("Theme id must not start with '.'".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Err(
            "Theme id must contain only ASCII letters, digits, '.', '_', or '-'".to_string(),
        );
    }

    let stem = trimmed.strip_suffix(".nvtheme").unwrap_or(trimmed);
    if stem.is_empty() || stem.starts_with('.') || stem.contains("..") {
        return Err("Theme id must have a valid filename stem".to_string());
    }

    Ok(stem.to_string())
}

fn theme_file_path_in_dir(dir: &Path, id: &str) -> Result<(String, PathBuf), String> {
    let valid_id = validate_theme_id(id)?;
    let path = dir.join(format!("{valid_id}.{NVTHEME_EXTENSION}"));
    if path.parent() != Some(dir) {
        return Err("Resolved theme path escapes themes directory".to_string());
    }
    Ok((valid_id, path))
}

fn validate_json_object(raw_json: &str) -> Result<(), String> {
    let parsed: Value = serde_json::from_str(raw_json)
        .map_err(|e| format!("Invalid theme JSON: {e}"))?;
    if !parsed.is_object() {
        return Err("Theme JSON root must be a JSON object".to_string());
    }
    Ok(())
}

pub fn themes_list_local_in_dir(dir: &Path) -> Result<Vec<LocalThemeEntry>, String> {
    if !dir.exists() {
        return Ok(Vec::new());
    }

    let read_dir = fs::read_dir(dir)
        .map_err(|e| format!("Failed to read themes directory {}: {e}", dir.display()))?;

    let mut entries = Vec::new();
    for item in read_dir {
        let entry = item.map_err(|e| format!("Failed to read directory entry: {e}"))?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let is_nvtheme = path
            .extension()
            .and_then(|s| s.to_str())
            .map(|ext| ext.eq_ignore_ascii_case(NVTHEME_EXTENSION))
            .unwrap_or(false);
        if !is_nvtheme {
            continue;
        }
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        let Ok(valid_id) = validate_theme_id(stem) else {
            continue;
        };
        let raw_json = fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read theme {}: {e}", path.display()))?;
        entries.push(LocalThemeEntry {
            id: valid_id,
            path: path.to_string_lossy().to_string(),
            raw_json,
        });
    }

    entries.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(entries)
}

pub fn themes_save_local_in_dir(
    dir: &Path,
    id: &str,
    raw_json: &str,
) -> Result<LocalThemeEntry, String> {
    validate_json_object(raw_json)?;
    let (valid_id, path) = theme_file_path_in_dir(dir, id)?;

    fs::create_dir_all(dir)
        .map_err(|e| format!("Failed to create themes directory {}: {e}", dir.display()))?;
    fs::write(&path, raw_json)
        .map_err(|e| format!("Failed to write theme {}: {e}", path.display()))?;

    Ok(LocalThemeEntry {
        id: valid_id,
        path: path.to_string_lossy().to_string(),
        raw_json: raw_json.to_string(),
    })
}

pub fn themes_delete_local_in_dir(dir: &Path, id: &str) -> Result<bool, String> {
    let (_valid_id, path) = theme_file_path_in_dir(dir, id)?;
    if !path.exists() {
        return Ok(false);
    }
    if !path.is_file() {
        return Err(format!("Theme path is not a file: {}", path.display()));
    }
    fs::remove_file(&path)
        .map_err(|e| format!("Failed to delete theme {}: {e}", path.display()))?;
    Ok(true)
}

pub fn themes_list_local_impl() -> Result<Vec<LocalThemeEntry>, String> {
    themes_list_local_in_dir(&resolve_themes_dir())
}

pub fn themes_save_local_impl(id: &str, raw_json: &str) -> Result<LocalThemeEntry, String> {
    themes_save_local_in_dir(&resolve_themes_dir(), id, raw_json)
}

pub fn themes_delete_local_impl(id: &str) -> Result<bool, String> {
    themes_delete_local_in_dir(&resolve_themes_dir(), id)
}

#[tauri::command]
pub fn themes_list_local() -> Result<Vec<LocalThemeEntry>, String> {
    themes_list_local_impl()
}

#[tauri::command]
pub fn themes_save_local(id: String, raw_json: String) -> Result<LocalThemeEntry, String> {
    themes_save_local_impl(&id, &raw_json)
}

#[tauri::command]
pub fn themes_delete_local(id: String) -> Result<bool, String> {
    themes_delete_local_impl(&id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Mutex, OnceLock};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn themes_env_mutex() -> &'static Mutex<()> {
        static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
        LOCK.get_or_init(|| Mutex::new(()))
    }

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "noven_ide_themes_test_{label}_{}_{nanos}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    fn sample_theme_json(id: &str, name: &str) -> String {
        serde_json::json!({
            "schema_version": 1,
            "id": id,
            "name": name,
            "variant": "dark",
            "ui_tokens": {
                "--bg-primary": "#101018",
                "--accent": "#818cf8"
            },
            "syntax_tokens": {
                "keyword": "#c084fc"
            }
        })
        .to_string()
    }

    #[test]
    fn test_list_save_delete_lifecycle() {
        let dir = make_temp_dir("lifecycle");

        // Missing directory lists cleanly as empty
        assert!(themes_list_local_in_dir(&dir).unwrap().is_empty());

        // Save two themes (including .nvtheme suffix normalization)
        let saved_b =
            themes_save_local_in_dir(&dir, "ocean-b", &sample_theme_json("ocean-b", "Ocean B"))
                .unwrap();
        let saved_a = themes_save_local_in_dir(
            &dir,
            "amber-a.nvtheme",
            &sample_theme_json("amber-a", "Amber A"),
        )
        .unwrap();
        assert_eq!(saved_a.id, "amber-a");
        assert_eq!(saved_b.id, "ocean-b");
        assert!(Path::new(&saved_a.path).exists());
        assert!(Path::new(&saved_b.path).exists());

        // Non-.nvtheme files are ignored
        fs::write(dir.join("notes.txt"), "ignore me").unwrap();

        let listed = themes_list_local_in_dir(&dir).unwrap();
        let ids: Vec<&str> = listed.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, vec!["amber-a", "ocean-b"]);
        assert!(listed[0].raw_json.contains("Amber A"));

        // Delete existing and missing
        assert!(themes_delete_local_in_dir(&dir, "amber-a").unwrap());
        assert!(!themes_delete_local_in_dir(&dir, "amber-a").unwrap());

        let after = themes_list_local_in_dir(&dir).unwrap();
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].id, "ocean-b");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_rejects_invalid_json() {
        let dir = make_temp_dir("invalid_json");
        let invalid_payloads = [
            "",
            "{not valid json",
            "[]",
            "\"string\"",
            "123",
            "true",
            "null",
        ];

        for payload in invalid_payloads {
            let err = themes_save_local_in_dir(&dir, "bad-theme", payload);
            assert!(err.is_err(), "Expected error for payload: {payload:?}");
        }

        assert!(!dir.exists());
    }

    #[test]
    fn test_rejects_path_traversal_and_invalid_ids() {
        let dir = make_temp_dir("traversal");
        let json = sample_theme_json("safe", "Safe");
        let bad_ids = [
            "",
            "   ",
            ".",
            "..",
            ".hidden",
            "../escape",
            "..\\escape",
            "sub/theme",
            "sub\\theme",
            "foo..bar",
            "bad name",
            "bad$name",
            "null\0byte",
            ".nvtheme",
        ];

        for id in bad_ids {
            assert!(validate_theme_id(id).is_err(), "Expected invalid id: {id:?}");
            assert!(themes_save_local_in_dir(&dir, id, &json).is_err());
            assert!(themes_delete_local_in_dir(&dir, id).is_err());
        }

        assert!(!dir.exists());
    }

    #[test]
    fn test_env_override_resolves_themes_dir() {
        let _guard = themes_env_mutex().lock().unwrap();
        let dir = make_temp_dir("env_override");
        let prev = std::env::var_os(THEMES_DIR_ENV);
        std::env::set_var(THEMES_DIR_ENV, &dir);

        assert_eq!(resolve_themes_dir(), dir);
        let entry =
            themes_save_local_impl("env-theme", &sample_theme_json("env-theme", "Env Theme"))
                .unwrap();
        assert_eq!(entry.id, "env-theme");
        assert_eq!(themes_list_local_impl().unwrap().len(), 1);
        assert!(themes_delete_local_impl("env-theme").unwrap());

        if let Some(old) = prev {
            std::env::set_var(THEMES_DIR_ENV, old);
        } else {
            std::env::remove_var(THEMES_DIR_ENV);
        }
        let _ = fs::remove_dir_all(&dir);
    }
}

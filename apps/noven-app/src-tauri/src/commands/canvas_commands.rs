use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;

const CANVAS_EXTENSION: &str = "nvcanvas";
const CANVAS_VERSION: u64 = 1;
const MAX_IDENTIFIER_LEN: usize = 128;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CanvasSummary {
    pub slug: String,
    pub name: String,
    pub updated_at: String,
    pub node_count: usize,
    pub edge_count: usize,
}

fn canvases_root() -> PathBuf {
    noven_core::paths::primary_noven_dir().join("canvases")
}

fn is_windows_reserved_name(value: &str) -> bool {
    let upper = value.to_ascii_uppercase();
    matches!(
        upper.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

fn validate_identifier(raw: &str, label: &str) -> Result<String, String> {
    if raw.is_empty() {
        return Err(format!("{} cannot be empty", label));
    }
    if raw != raw.trim() {
        return Err(format!(
            "{} cannot contain leading or trailing whitespace",
            label
        ));
    }
    if raw.len() > MAX_IDENTIFIER_LEN {
        return Err(format!(
            "{} exceeds maximum length of {} characters",
            label, MAX_IDENTIFIER_LEN
        ));
    }
    if raw.contains('\0')
        || raw.contains('/')
        || raw.contains('\\')
        || raw.contains("..")
        || raw.contains('.')
    {
        return Err(format!("{} contains forbidden path characters", label));
    }
    if !raw
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(format!(
            "{} may only contain ASCII letters, digits, '-' and '_'",
            label
        ));
    }
    if is_windows_reserved_name(raw) {
        return Err(format!("{} uses a reserved system name", label));
    }
    Ok(raw.to_string())
}

fn project_canvas_dir(root: &Path, project_id: &str) -> Result<(String, PathBuf), String> {
    let safe_project_id = validate_identifier(project_id, "project_id")?;
    let dir = root.join(&safe_project_id);
    Ok((safe_project_id, dir))
}

fn canvas_file_path(root: &Path, project_id: &str, slug: &str) -> Result<(String, PathBuf), String> {
    let (_, dir) = project_canvas_dir(root, project_id)?;
    let safe_slug = validate_identifier(slug, "slug")?;
    let file_path = dir.join(format!("{}.{}", safe_slug, CANVAS_EXTENSION));
    Ok((safe_slug, file_path))
}

fn parse_canvas_summary(slug: &str, raw_json: &str) -> Result<CanvasSummary, String> {
    let value: Value =
        serde_json::from_str(raw_json).map_err(|e| format!("Invalid canvas JSON: {}", e))?;
    let obj = value
        .as_object()
        .ok_or_else(|| "Canvas JSON root must be an object".to_string())?;

    let version = obj
        .get("version")
        .and_then(|v| v.as_u64())
        .ok_or_else(|| "Canvas JSON must include integer field \"version\": 1".to_string())?;
    if version != CANVAS_VERSION {
        return Err(format!(
            "Unsupported canvas version: expected {}, got {}",
            CANVAS_VERSION, version
        ));
    }

    let node_count = match obj.get("nodes") {
        Some(Value::Array(items)) => items.len(),
        Some(_) => return Err("Canvas JSON field \"nodes\" must be an array".to_string()),
        None => 0,
    };

    let edge_count = match obj.get("edges") {
        Some(Value::Array(items)) => items.len(),
        Some(_) => return Err("Canvas JSON field \"edges\" must be an array".to_string()),
        None => 0,
    };

    let name = obj
        .get("name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(slug)
        .to_string();

    let updated_at = obj
        .get("updatedAt")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| Utc::now().to_rfc3339());

    Ok(CanvasSummary {
        slug: slug.to_string(),
        name,
        updated_at,
        node_count,
        edge_count,
    })
}

fn list_project_canvases_in(root: &Path, project_id: &str) -> Result<Vec<CanvasSummary>, String> {
    let (_, dir) = project_canvas_dir(root, project_id)?;
    if !dir.exists() {
        return Ok(Vec::new());
    }

    let entries =
        fs::read_dir(&dir).map_err(|e| format!("Failed to read canvases directory: {}", e))?;

    let mut summaries = Vec::new();
    for entry in entries {
        let entry = match entry {
            Ok(e) => e,
            Err(e) => {
                log::warn!("Skipping unreadable canvas directory entry: {}", e);
                continue;
            }
        };

        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = path.extension().and_then(|e| e.to_str());
        if ext != Some(CANVAS_EXTENSION) {
            continue;
        }
        let stem = match path.file_stem().and_then(|s| s.to_str()) {
            Some(s) => s,
            None => continue,
        };
        let safe_slug = match validate_identifier(stem, "slug") {
            Ok(s) => s,
            Err(e) => {
                log::warn!("Skipping canvas file with invalid slug '{}': {}", stem, e);
                continue;
            }
        };
        let raw = match fs::read_to_string(&path) {
            Ok(content) => content,
            Err(e) => {
                log::warn!("Skipping unreadable canvas '{}': {}", path.display(), e);
                continue;
            }
        };
        match parse_canvas_summary(&safe_slug, &raw) {
            Ok(summary) => summaries.push(summary),
            Err(e) => {
                log::warn!("Skipping invalid canvas '{}': {}", path.display(), e);
            }
        }
    }

    summaries.sort_by(|a, b| {
        b.updated_at
            .cmp(&a.updated_at)
            .then_with(|| a.slug.cmp(&b.slug))
    });
    Ok(summaries)
}

fn load_project_canvas_in(root: &Path, project_id: &str, slug: &str) -> Result<String, String> {
    let (_, path) = canvas_file_path(root, project_id, slug)?;
    if !path.exists() {
        return Err(format!("Canvas '{}' not found", slug));
    }
    fs::read_to_string(&path).map_err(|e| format!("Failed to read canvas '{}': {}", slug, e))
}

fn save_project_canvas_in(
    root: &Path,
    project_id: &str,
    slug: &str,
    content_json: &str,
) -> Result<CanvasSummary, String> {
    let (safe_slug, path) = canvas_file_path(root, project_id, slug)?;
    let summary = parse_canvas_summary(&safe_slug, content_json)?;

    let parent = path
        .parent()
        .ok_or_else(|| "Invalid canvas target path".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|e| format!("Failed to create canvases directory: {}", e))?;

    let tmp_path = parent.join(format!("{}.{}.tmp", safe_slug, CANVAS_EXTENSION));
    fs::write(&tmp_path, content_json)
        .map_err(|e| format!("Failed to write temporary canvas file: {}", e))?;

    if let Err(err) = fs::rename(&tmp_path, &path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Failed to finalize canvas file: {}", err));
    }

    Ok(summary)
}

fn delete_project_canvas_in(root: &Path, project_id: &str, slug: &str) -> Result<bool, String> {
    let (_, path) = canvas_file_path(root, project_id, slug)?;
    if !path.exists() {
        return Ok(false);
    }
    fs::remove_file(&path).map_err(|e| format!("Failed to delete canvas '{}': {}", slug, e))?;
    Ok(true)
}

#[tauri::command]
pub fn list_project_canvases(project_id: String) -> Result<Vec<CanvasSummary>, String> {
    list_project_canvases_in(&canvases_root(), &project_id)
}

#[tauri::command]
pub fn load_project_canvas(project_id: String, slug: String) -> Result<String, String> {
    load_project_canvas_in(&canvases_root(), &project_id, &slug)
}

#[tauri::command]
pub fn save_project_canvas(
    project_id: String,
    slug: String,
    content_json: String,
) -> Result<CanvasSummary, String> {
    save_project_canvas_in(&canvases_root(), &project_id, &slug, &content_json)
}

#[tauri::command]
pub fn delete_project_canvas(project_id: String, slug: String) -> Result<bool, String> {
    delete_project_canvas_in(&canvases_root(), &project_id, &slug)
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    struct TempDirGuard {
        path: PathBuf,
    }

    impl TempDirGuard {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("noven-canvas-test-{}", Uuid::new_v4()));
            fs::create_dir_all(&path).expect("create temp test dir");
            Self { path }
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    fn sample_canvas(name: &str, updated_at: &str, node_count: usize, edge_count: usize) -> String {
        let nodes: Vec<Value> = (0..node_count)
            .map(|i| {
                serde_json::json!({
                    "id": format!("n{}", i),
                    "kind": "text",
                    "x": i * 20,
                    "y": 0,
                    "width": 200,
                    "height": 100
                })
            })
            .collect();
        let edges: Vec<Value> = (0..edge_count)
            .map(|i| {
                serde_json::json!({
                    "id": format!("e{}", i),
                    "fromNode": "n0",
                    "fromSide": "right",
                    "toNode": "n1",
                    "toSide": "left"
                })
            })
            .collect();
        serde_json::json!({
            "version": 1,
            "name": name,
            "viewport": { "x": 0, "y": 0, "zoom": 1 },
            "nodes": nodes,
            "edges": edges,
            "updatedAt": updated_at
        })
        .to_string()
    }

    #[test]
    fn roundtrip_save_load_list_delete() {
        let guard = TempDirGuard::new();
        let root = &guard.path;
        let project = "proj-123";

        let older = sample_canvas("Architecture", "2026-12-01T10:00:00Z", 2, 1);
        let newer = sample_canvas("Sprint Plan", "2026-12-02T12:00:00Z", 3, 2);

        let s1 = save_project_canvas_in(root, project, "architecture", &older).unwrap();
        assert_eq!(s1.slug, "architecture");
        assert_eq!(s1.name, "Architecture");
        assert_eq!(s1.node_count, 2);
        assert_eq!(s1.edge_count, 1);

        let s2 = save_project_canvas_in(root, project, "sprint-plan", &newer).unwrap();
        assert_eq!(s2.slug, "sprint-plan");
        assert_eq!(s2.node_count, 3);
        assert_eq!(s2.edge_count, 2);

        let loaded = load_project_canvas_in(root, project, "architecture").unwrap();
        assert_eq!(loaded, older);

        let list = list_project_canvases_in(root, project).unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].slug, "sprint-plan");
        assert_eq!(list[1].slug, "architecture");

        assert!(delete_project_canvas_in(root, project, "architecture").unwrap());
        assert!(!delete_project_canvas_in(root, project, "architecture").unwrap());
        assert!(load_project_canvas_in(root, project, "architecture").is_err());

        let remaining = list_project_canvases_in(root, project).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].slug, "sprint-plan");
    }

    #[test]
    fn list_missing_project_returns_empty() {
        let guard = TempDirGuard::new();
        let result = list_project_canvases_in(&guard.path, "nonexistent-project").unwrap();
        assert!(result.is_empty());
    }

    #[test]
    fn rejects_path_traversal_and_unsafe_identifiers() {
        let guard = TempDirGuard::new();
        let root = &guard.path;
        let payload = sample_canvas("Test", "2026-12-01T10:00:00Z", 0, 0);

        let bad_values = [
            "",
            "   ",
            "../evil",
            "..\\evil",
            "a/b",
            "a\\b",
            "foo..bar",
            "foo\0bar",
            ".hidden",
            "name.nvcanvas",
            "lead space",
            "CON",
            "aux",
        ];

        for bad in bad_values {
            assert!(
                save_project_canvas_in(root, bad, "valid", &payload).is_err(),
                "expected project_id '{}' to be rejected",
                bad
            );
            assert!(
                save_project_canvas_in(root, "valid", bad, &payload).is_err(),
                "expected slug '{}' to be rejected",
                bad
            );
            assert!(load_project_canvas_in(root, "valid", bad).is_err());
            assert!(delete_project_canvas_in(root, "valid", bad).is_err());
            assert!(list_project_canvases_in(root, bad).is_err());
        }
    }

    #[test]
    fn rejects_invalid_json() {
        let guard = TempDirGuard::new();
        let err = save_project_canvas_in(&guard.path, "proj", "bad", "{not json").unwrap_err();
        assert!(err.contains("Invalid canvas JSON"));
    }

    #[test]
    fn rejects_missing_or_wrong_version() {
        let guard = TempDirGuard::new();
        let root = &guard.path;

        for bad_json in [
            r#"{}"#,
            r#"{"name":"No Version","nodes":[],"edges":[]}"#,
            r#"{"version":2,"nodes":[],"edges":[]}"#,
            r#"{"version":"1","nodes":[],"edges":[]}"#,
            r#"{"version":1.5,"nodes":[],"edges":[]}"#,
            r#"[]"#,
        ] {
            assert!(
                save_project_canvas_in(root, "proj", "bad-ver", bad_json).is_err(),
                "expected '{}' to be rejected",
                bad_json
            );
        }
    }

    #[test]
    fn save_rejects_non_array_nodes_or_edges() {
        let guard = TempDirGuard::new();
        assert!(
            save_project_canvas_in(&guard.path, "proj", "bad-n", r#"{"version":1,"nodes":{}}"#)
                .is_err()
        );
        assert!(
            save_project_canvas_in(&guard.path, "proj", "bad-e", r#"{"version":1,"edges":"x"}"#)
                .is_err()
        );
    }

    #[test]
    fn save_uses_fallbacks_for_minimal_v1_document() {
        let guard = TempDirGuard::new();
        let summary =
            save_project_canvas_in(&guard.path, "proj", "minimal_canvas", r#"{"version":1}"#)
                .unwrap();
        assert_eq!(summary.slug, "minimal_canvas");
        assert_eq!(summary.name, "minimal_canvas");
        assert_eq!(summary.node_count, 0);
        assert_eq!(summary.edge_count, 0);
        assert!(!summary.updated_at.is_empty());
    }

    #[test]
    fn list_skips_corrupt_and_non_nvcanvas_files() {
        let guard = TempDirGuard::new();
        let project = "proj-mixed";
        let valid = sample_canvas("Valid", "2026-12-03T00:00:00Z", 1, 0);
        save_project_canvas_in(&guard.path, project, "good", &valid).unwrap();

        let dir = guard.path.join(project);
        fs::write(dir.join("corrupt.nvcanvas"), "{broken").unwrap();
        fs::write(dir.join("wrongver.nvcanvas"), r#"{"version":9}"#).unwrap();
        fs::write(dir.join("readme.txt"), "ignore me").unwrap();

        let list = list_project_canvases_in(&guard.path, project).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].slug, "good");
    }

    #[test]
    fn summary_serializes_as_camel_case() {
        let summary = CanvasSummary {
            slug: "demo".to_string(),
            name: "Demo".to_string(),
            updated_at: "2026-12-03T00:00:00Z".to_string(),
            node_count: 4,
            edge_count: 2,
        };
        let value = serde_json::to_value(&summary).unwrap();
        assert_eq!(value["updatedAt"], "2026-12-03T00:00:00Z");
        assert_eq!(value["nodeCount"], 4);
        assert_eq!(value["edgeCount"], 2);
        assert!(value.get("updated_at").is_none());
    }
}

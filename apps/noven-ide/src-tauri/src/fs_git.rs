use noven_core::{locks, LockEntry};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use uuid::Uuid;

const SKIP_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    ".vite",
    ".next",
    ".godot",
    ".venv",
    "venv",
    "__pycache__",
    "build",
    "out",
    "bin",
    "obj",
    ".cache",
    ".vs",
    "Library",
    "Temp",
    ".cargo",
    ".gradle",
    ".idea",
    ".pytest_cache",
];
const MAX_SCAN_FILE_BYTES: u64 = 1_048_576; // 1 MiB
const MAX_PREVIEW_FILE_BYTES: u64 = 4 * 1024 * 1024; // 4 MiB
const BINARY_SNIFF_BYTES: usize = 8192;
pub const MAX_TREE_NODES: usize = 5000;
pub const MAX_TODO_FILES: usize = 1500;
pub const MAX_TODO_DEPTH: usize = 8;
pub const DEFAULT_INITIAL_TREE_DEPTH: usize = 2;
pub const MAX_DISCOVERED_PROJECTS: usize = 60;
const MAX_DISCOVERY_DEPTH: usize = 2;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct WorkspaceTreeNode {
    pub name: String,
    pub path: String,
    pub rel_path: String,
    pub is_dir: bool,
    pub extension: Option<String>,
    pub git_status: Option<String>,
    pub locked_by: Option<String>,
    #[serde(default)]
    pub has_children: bool,
    pub children: Vec<WorkspaceTreeNode>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct TodoNovenItem {
    pub file_path: String,
    pub rel_path: String,
    pub line: usize,
    pub task_id: Option<String>,
    pub title: String,
    pub raw_line: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct WorkspaceGitStatus {
    pub is_repo: bool,
    pub branch: Option<String>,
    pub modified_files: Vec<String>,
    pub untracked_files: Vec<String>,
    pub file_statuses: HashMap<String, String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct WorkspaceWriteResult {
    pub written: bool,
    pub locked_by: Option<LockEntry>,
    pub message: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct CreatedProjectResult {
    pub project_path: String,
    pub name: String,
    pub template: String,
    pub files_created: Vec<String>,
    pub git_initialized: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DiscoveredProject {
    pub name: String,
    pub path: String,
    pub stack: String,
    pub has_git: bool,
    pub markers: Vec<String>,
}

fn normalize_slashes(raw: &str) -> String {
    raw.trim()
        .replace('\\', "/")
        .trim_start_matches("./")
        .trim_end_matches('/')
        .to_string()
}

fn normalize_rel_path(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
        .trim_start_matches("./")
        .to_string()
}

fn normalize_for_compare(raw: &str) -> String {
    let s = normalize_slashes(raw);
    #[cfg(windows)]
    {
        s.to_ascii_lowercase()
    }
    #[cfg(not(windows))]
    {
        s
    }
}

fn path_segment_matches(candidate: &str, lock_pattern: &str) -> bool {
    let cand = normalize_for_compare(candidate);
    let pat = normalize_for_compare(lock_pattern);
    if cand.is_empty() || pat.is_empty() {
        return false;
    }

    if cand == pat
        || cand.starts_with(&format!("{pat}/"))
        || pat.starts_with(&format!("{cand}/"))
    {
        return true;
    }

    // If lock_pattern is relative (e.g. "apps/noven-ide/src") and candidate is absolute
    // (e.g. "c:/repo/apps/noven-ide/src/App.tsx"), match at "/" segment boundaries.
    if cand.ends_with(&format!("/{pat}")) || cand.contains(&format!("/{pat}/")) {
        return true;
    }

    false
}

fn lock_matches_paths(lock: &LockEntry, full_path: &str, rel_path: &str) -> bool {
    if path_segment_matches(full_path, &lock.resource)
        || (!rel_path.is_empty() && path_segment_matches(rel_path, &lock.resource))
    {
        return true;
    }

    lock.files.iter().any(|f| {
        path_segment_matches(full_path, f)
            || (!rel_path.is_empty() && path_segment_matches(rel_path, f))
    })
}

fn find_blocking_lock_for_write(path: &str) -> Option<LockEntry> {
    if let Some(lock) = locks::is_resource_locked(path, Some("noven_ide")) {
        return Some(lock);
    }

    locks::list_active_locks().into_iter().find(|lock| {
        lock.locked_by != "noven_ide" && lock_matches_paths(lock, path, "")
    })
}

fn should_skip_dir_name(name: &str) -> bool {
    SKIP_DIRS.iter().any(|skip| name.eq_ignore_ascii_case(skip))
}

fn dir_has_visible_children(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.flatten() {
        let file_type = match entry.file_type() {
            Ok(ft) => ft,
            Err(_) => continue,
        };
        if file_type.is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if file_type.is_dir() && should_skip_dir_name(&name) {
            continue;
        }
        return true;
    }
    false
}

fn sort_tree_nodes(nodes: &mut [WorkspaceTreeNode]) {
    nodes.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
            .then_with(|| a.name.cmp(&b.name))
    });
}

#[allow(clippy::too_many_arguments)]
fn build_tree_recursive(
    root: &Path,
    dir: &Path,
    depth: usize,
    max_depth: usize,
    max_nodes: usize,
    node_count: &mut usize,
    file_statuses: &HashMap<String, String>,
    active_locks: &[LockEntry],
    visited_dirs: &mut HashSet<PathBuf>,
) -> Vec<WorkspaceTreeNode> {
    if depth >= max_depth || *node_count >= max_nodes {
        return Vec::new();
    }

    if let Ok(canon) = fs::canonicalize(dir) {
        if !visited_dirs.insert(canon) {
            return Vec::new();
        }
    }

    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };

    let mut nodes = Vec::new();

    for entry in entries.flatten() {
        if *node_count >= max_nodes {
            break;
        }

        let entry_path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();

        let file_type = match entry.file_type() {
            Ok(ft) => ft,
            Err(_) => continue,
        };

        // Avoid infinite symlink traversal while still allowing regular files/dirs.
        if file_type.is_symlink() {
            continue;
        }

        let is_dir = file_type.is_dir();
        if is_dir && should_skip_dir_name(&name) {
            continue;
        }

        let full_str = strip_verbatim_prefix(&entry_path.to_string_lossy().replace('\\', "/"))
            .to_string();
        let rel_path = normalize_rel_path(root, &entry_path);

        let locked_by = active_locks
            .iter()
            .find(|lock| lock_matches_paths(lock, &full_str, &rel_path))
            .map(|lock| lock.locked_by.clone());

        let git_status = if is_dir {
            None
        } else {
            file_statuses.get(&rel_path).cloned()
        };

        let extension = if is_dir {
            None
        } else {
            entry_path
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| s.to_ascii_lowercase())
        };

        *node_count += 1;

        let children = if is_dir && depth + 1 < max_depth && *node_count < max_nodes {
            build_tree_recursive(
                root,
                &entry_path,
                depth + 1,
                max_depth,
                max_nodes,
                node_count,
                file_statuses,
                active_locks,
                visited_dirs,
            )
        } else {
            Vec::new()
        };

        let has_children = if is_dir {
            if !children.is_empty() {
                true
            } else if depth + 1 >= max_depth || *node_count >= max_nodes {
                dir_has_visible_children(&entry_path)
            } else {
                false
            }
        } else {
            false
        };

        nodes.push(WorkspaceTreeNode {
            name,
            path: full_str,
            rel_path,
            is_dir,
            extension,
            git_status,
            locked_by,
            has_children,
            children,
        });
    }

    sort_tree_nodes(&mut nodes);

    nodes
}

pub fn list_workspace_tree_impl(
    root_path: &str,
    max_depth: Option<usize>,
) -> Result<Vec<WorkspaceTreeNode>, String> {
    let root = Path::new(root_path);
    if !root.exists() {
        return Err(format!("Workspace path does not exist: '{root_path}'"));
    }
    if !root.is_dir() {
        return Err(format!("Workspace path is not a directory: '{root_path}'"));
    }

    let depth_limit = max_depth.unwrap_or(DEFAULT_INITIAL_TREE_DEPTH);
    if depth_limit == 0 {
        return Ok(Vec::new());
    }

    let git_status = get_workspace_git_status_impl(root_path).unwrap_or(WorkspaceGitStatus {
        is_repo: false,
        branch: None,
        modified_files: Vec::new(),
        untracked_files: Vec::new(),
        file_statuses: HashMap::new(),
    });
    let active_locks = locks::list_active_locks();
    let mut visited_dirs = HashSet::new();
    let mut node_count = 0usize;

    Ok(build_tree_recursive(
        root,
        root,
        0,
        depth_limit,
        MAX_TREE_NODES,
        &mut node_count,
        &git_status.file_statuses,
        &active_locks,
        &mut visited_dirs,
    ))
}

pub fn list_directory_children_impl(
    root_path: &str,
    dir_path: &str,
) -> Result<Vec<WorkspaceTreeNode>, String> {
    let canon_root = fs::canonicalize(root_path)
        .map_err(|e| format!("Failed to resolve workspace root '{root_path}': {e}"))?;
    if !canon_root.is_dir() {
        return Err(format!("Workspace path is not a directory: '{root_path}'"));
    }

    let canon_dir = fs::canonicalize(dir_path)
        .map_err(|e| format!("Failed to resolve directory '{dir_path}': {e}"))?;
    if !canon_dir.is_dir() {
        return Err(format!("Target path is not a directory: '{dir_path}'"));
    }

    if !(canon_dir == canon_root || canon_dir.starts_with(&canon_root)) {
        return Err(format!(
            "Path traversal rejected: '{dir_path}' is outside workspace root '{root_path}'"
        ));
    }

    let git_status = get_workspace_git_status_impl(root_path).unwrap_or(WorkspaceGitStatus {
        is_repo: false,
        branch: None,
        modified_files: Vec::new(),
        untracked_files: Vec::new(),
        file_statuses: HashMap::new(),
    });
    let active_locks = locks::list_active_locks();

    let Ok(entries) = fs::read_dir(&canon_dir) else {
        return Ok(Vec::new());
    };

    let canon_root_norm = normalize_slashes(strip_verbatim_prefix(&canon_root.to_string_lossy()));
    let mut nodes = Vec::new();

    for entry in entries.flatten() {
        if nodes.len() >= MAX_TREE_NODES {
            break;
        }

        let entry_path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();

        let file_type = match entry.file_type() {
            Ok(ft) => ft,
            Err(_) => continue,
        };

        if file_type.is_symlink() {
            continue;
        }

        let is_dir = file_type.is_dir();
        if is_dir && should_skip_dir_name(&name) {
            continue;
        }

        let full_str = strip_verbatim_prefix(&entry_path.to_string_lossy().replace('\\', "/"))
            .to_string();
        let rel_path = strip_root_prefix(&canon_root_norm, &full_str)
            .unwrap_or_else(|| normalize_rel_path(&canon_root, &entry_path));

        let locked_by = active_locks
            .iter()
            .find(|lock| lock_matches_paths(lock, &full_str, &rel_path))
            .map(|lock| lock.locked_by.clone());

        let git_status = if is_dir {
            None
        } else {
            git_status.file_statuses.get(&rel_path).cloned()
        };

        let extension = if is_dir {
            None
        } else {
            entry_path
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| s.to_ascii_lowercase())
        };

        let has_children = is_dir && dir_has_visible_children(&entry_path);

        nodes.push(WorkspaceTreeNode {
            name,
            path: full_str,
            rel_path,
            is_dir,
            extension,
            git_status,
            locked_by,
            has_children,
            children: Vec::new(),
        });
    }

    sort_tree_nodes(&mut nodes);
    Ok(nodes)
}

pub fn read_workspace_file_impl(path: &str) -> Result<String, String> {
    let target = Path::new(path);
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(path);

    let meta = fs::metadata(target)
        .map_err(|e| format!("Failed to read file '{path}': {e}"))?;
    if meta.len() > MAX_PREVIEW_FILE_BYTES {
        let size_mb = meta.len() as f64 / (1024.0 * 1024.0);
        return Ok(format!(
            "[Large file: {file_name} ({size_mb:.1} MB) — exceeds 4 MB inline preview limit]"
        ));
    }

    let bytes = fs::read(target)
        .map_err(|e| format!("Failed to read file '{path}': {e}"))?;
    if bytes.len() as u64 > MAX_PREVIEW_FILE_BYTES {
        let size_mb = bytes.len() as f64 / (1024.0 * 1024.0);
        return Ok(format!(
            "[Large file: {file_name} ({size_mb:.1} MB) — exceeds 4 MB inline preview limit]"
        ));
    }

    let sample_len = bytes.len().min(BINARY_SNIFF_BYTES);
    if bytes[..sample_len].contains(&0u8) {
        return Ok(format!(
            "[Binary file: {file_name} ({} bytes) — unsupported binary format. Use external editor or Noven Photo for images.]",
            bytes.len()
        ));
    }

    match String::from_utf8(bytes) {
        Ok(text) => Ok(text),
        Err(err) => Ok(String::from_utf8_lossy(err.as_bytes()).into_owned()),
    }
}

pub fn write_workspace_file_impl(
    path: &str,
    content: &str,
    force_override: bool,
) -> Result<WorkspaceWriteResult, String> {
    if !force_override {
        if let Some(lock) = find_blocking_lock_for_write(path) {
            return Ok(WorkspaceWriteResult {
                written: false,
                message: Some(format!(
                    "Resource '{}' is locked by '{}' until {}",
                    path, lock.locked_by, lock.until
                )),
                locked_by: Some(lock),
            });
        }
    }

    let target = Path::new(path);
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| {
                format!(
                    "Failed to create parent directory '{}': {e}",
                    parent.display()
                )
            })?;
        }
    }

    let parent_dir = target
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("workspace_file");
    let tmp_path = parent_dir.join(format!(".{file_name}.{}.tmp", Uuid::new_v4()));

    let write_res = (|| -> Result<(), String> {
        let mut file = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp file '{}': {e}", tmp_path.display()))?;
        file.write_all(content.as_bytes())
            .map_err(|e| format!("Failed to write temp file '{}': {e}", tmp_path.display()))?;
        file.sync_all()
            .map_err(|e| format!("Failed to sync temp file '{}': {e}", tmp_path.display()))?;
        drop(file);
        fs::rename(&tmp_path, target)
            .map_err(|e| format!("Failed to replace target file '{path}': {e}"))?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    Ok(WorkspaceWriteResult {
        written: true,
        locked_by: None,
        message: None,
    })
}

fn is_valid_task_id_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-')
}

fn extract_id_attr(text: &str) -> Option<(String, usize)> {
    let lower = text.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    let mut idx = 0usize;

    while idx + 2 < bytes.len() {
        let boundary_ok = idx == 0 || bytes[idx - 1].is_ascii_whitespace() || bytes[idx - 1] == b',';
        if boundary_ok && &bytes[idx..idx + 2] == b"id" {
            let mut pos = idx + 2;
            while pos < bytes.len() && bytes[pos].is_ascii_whitespace() {
                pos += 1;
            }
            if pos < bytes.len() && bytes[pos] == b'=' {
                pos += 1;
                while pos < bytes.len() && bytes[pos].is_ascii_whitespace() {
                    pos += 1;
                }
                let quote = if pos < bytes.len() && (bytes[pos] == b'"' || bytes[pos] == b'\'') {
                    let q = bytes[pos];
                    pos += 1;
                    Some(q)
                } else {
                    None
                };

                let id_start = pos;
                while pos < text.len() {
                    let ch = text[pos..].chars().next()?;
                    if is_valid_task_id_char(ch) {
                        pos += ch.len_utf8();
                    } else {
                        break;
                    }
                }

                if pos > id_start {
                    let id = text[id_start..pos].to_string();
                    if let Some(q) = quote {
                        if pos < bytes.len() && bytes[pos] == q {
                            pos += 1;
                        }
                    }
                    return Some((id, pos));
                }
            }
        }
        idx += 1;
    }

    None
}

fn parse_todo_noven_line(line_text: &str) -> Option<(Option<String>, String)> {
    let lower = line_text.to_ascii_lowercase();
    let marker = "todo(@noven";
    let marker_idx = lower.find(marker)?;

    // Ensure it is preceded on the line by `//` or `#` (ignoring horizontal whitespace).
    let before = line_text[..marker_idx].trim_end();
    if !(before.ends_with("//") || before.ends_with('#')) {
        return None;
    }

    let after_marker = &line_text[marker_idx + marker.len()..];
    let close_paren = after_marker.find(')')?;
    let args = after_marker[..close_paren].trim();
    let mut rest = after_marker[close_paren + 1..]
        .trim_start()
        .trim_start_matches(':')
        .trim()
        .to_string();

    let mut task_id: Option<String> = None;

    if !args.is_empty() {
        if let Some((id, _)) = extract_id_attr(args) {
            task_id = Some(id);
        } else {
            let trimmed_arg = args.strip_prefix('#').unwrap_or(args);
            if !trimmed_arg.is_empty() && trimmed_arg.chars().all(is_valid_task_id_char) {
                task_id = Some(trimmed_arg.to_string());
            }
        }
    }

    if task_id.is_none() && !rest.is_empty() {
        if let Some((id, consumed)) = extract_id_attr(&rest) {
            // Only treat as trailing id= if it appears right at the start of `rest`.
            let prefix_before_id = rest[..consumed].to_ascii_lowercase();
            if prefix_before_id.trim_start().starts_with("id") {
                task_id = Some(id);
                rest = rest[consumed..]
                    .trim_start()
                    .trim_start_matches(':')
                    .trim()
                    .to_string();
            }
        }
    }

    let title = if !rest.is_empty() {
        rest
    } else if let Some(ref id) = task_id {
        format!("Atom #{id}")
    } else {
        "TODO(@noven)".to_string()
    };

    Some((task_id, title))
}

#[allow(clippy::too_many_arguments)]
fn scan_todo_recursive(
    root: &Path,
    dir: &Path,
    depth: usize,
    max_depth: usize,
    max_files: usize,
    files_scanned: &mut usize,
    items: &mut Vec<TodoNovenItem>,
    visited_dirs: &mut HashSet<PathBuf>,
) {
    if depth >= max_depth || *files_scanned >= max_files {
        return;
    }

    if let Ok(canon) = fs::canonicalize(dir) {
        if !visited_dirs.insert(canon) {
            return;
        }
    }

    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };

    let mut sorted_entries: Vec<_> = entries.flatten().collect();
    sorted_entries.sort_by_key(|e| e.file_name());

    for entry in sorted_entries {
        if *files_scanned >= max_files {
            break;
        }

        let path = entry.path();
        let file_type = match entry.file_type() {
            Ok(ft) => ft,
            Err(_) => continue,
        };
        if file_type.is_symlink() {
            continue;
        }

        let name = entry.file_name().to_string_lossy().into_owned();
        if file_type.is_dir() {
            if !should_skip_dir_name(&name) {
                scan_todo_recursive(
                    root,
                    &path,
                    depth + 1,
                    max_depth,
                    max_files,
                    files_scanned,
                    items,
                    visited_dirs,
                );
            }
            continue;
        }

        if !file_type.is_file() {
            continue;
        }

        *files_scanned += 1;

        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.len() > MAX_SCAN_FILE_BYTES {
            continue;
        }

        let Ok(bytes) = fs::read(&path) else {
            continue;
        };
        if bytes.contains(&0) {
            continue;
        }
        let Ok(text) = std::str::from_utf8(&bytes) else {
            continue;
        };

        let file_path = path.to_string_lossy().replace('\\', "/");
        let rel_path = normalize_rel_path(root, &path);

        for (idx, raw) in text.lines().enumerate() {
            if let Some((task_id, title)) = parse_todo_noven_line(raw) {
                items.push(TodoNovenItem {
                    file_path: file_path.clone(),
                    rel_path: rel_path.clone(),
                    line: idx + 1,
                    task_id,
                    title,
                    raw_line: raw.to_string(),
                });
            }
        }
    }
}

pub fn scan_todo_noven_impl(root_path: &str) -> Result<Vec<TodoNovenItem>, String> {
    let root = Path::new(root_path);
    if !root.exists() {
        return Err(format!("Workspace path does not exist: '{root_path}'"));
    }
    if !root.is_dir() {
        return Err(format!("Workspace path is not a directory: '{root_path}'"));
    }

    let mut items = Vec::new();
    let mut visited_dirs = HashSet::new();
    let mut files_scanned = 0usize;
    scan_todo_recursive(
        root,
        root,
        0,
        MAX_TODO_DEPTH,
        MAX_TODO_FILES,
        &mut files_scanned,
        &mut items,
        &mut visited_dirs,
    );
    Ok(items)
}

const INHERITED_GIT_ENV_VARS: &[&str] = &[
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_PREFIX",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
];

fn is_windows_reserved_name(name: &str) -> bool {
    let base = name.split('.').next().unwrap_or(name).to_ascii_uppercase();
    matches!(
        base.as_str(),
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

fn validate_project_name(name: &str) -> Result<String, String> {
    if name.contains('\0') {
        return Err("Project name cannot contain null bytes".to_string());
    }
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Project name cannot be empty".to_string());
    }
    if trimmed == "." || trimmed.contains("..") {
        return Err(format!("Invalid project name '{trimmed}': traversal is not allowed"));
    }
    if trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains(':') {
        return Err(format!(
            "Invalid project name '{trimmed}': path separators and colons are not allowed"
        ));
    }
    if is_windows_reserved_name(trimmed) {
        return Err(format!(
            "Invalid project name '{trimmed}': reserved Windows device name"
        ));
    }
    Ok(trimmed.to_string())
}

fn sanitize_pkg_slug(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    for ch in name.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            out.push(ch.to_ascii_lowercase());
        } else if ch.is_whitespace() || ch == '.' {
            out.push('-');
        }
    }
    let trimmed = out.trim_matches('-').trim_matches('_');
    if trimmed.is_empty() {
        "noven-project".to_string()
    } else {
        trimmed.to_string()
    }
}

fn template_files(template: &str, name: &str) -> Result<Vec<(&'static str, String)>, String> {
    let slug = sanitize_pkg_slug(name);
    let readme = format!(
        "# {name}\n\nCreated with Noven IDE using the `{template}` template.\n\n## Next Steps\n\n- [ ] Review project structure\n- [ ] Configure build & tests\n"
    );

    let files = match template {
        "blank" => vec![("README.nvt", readme)],
        "rust" => vec![
            (
                "Cargo.toml",
                format!(
                    "[package]\nname = \"{slug}\"\nversion = \"0.1.0\"\nedition = \"2021\"\n\n[dependencies]\n"
                ),
            ),
            (
                "src/main.rs",
                format!("fn main() {{\n    println!(\"Hello from {name}!\");\n}}\n"),
            ),
            ("README.nvt", readme),
        ],
        "typescript" => vec![
            (
                "package.json",
                format!(
                    "{{\n  \"name\": \"{slug}\",\n  \"version\": \"0.1.0\",\n  \"private\": true,\n  \"type\": \"module\",\n  \"scripts\": {{\n    \"build\": \"tsc\",\n    \"start\": \"node dist/index.js\"\n  }}\n}}\n"
                ),
            ),
            (
                "src/index.ts",
                format!("console.log(\"Hello from {name}!\");\n"),
            ),
            (
                "tsconfig.json",
                "{\n  \"compilerOptions\": {\n    \"target\": \"ES2022\",\n    \"module\": \"NodeNext\",\n    \"moduleResolution\": \"NodeNext\",\n    \"outDir\": \"dist\",\n    \"rootDir\": \"src\",\n    \"strict\": true,\n    \"esModuleInterop\": true,\n    \"skipLibCheck\": true\n  },\n  \"include\": [\"src\"]\n}\n".to_string(),
            ),
            ("README.nvt", readme),
        ],
        "python" => vec![
            (
                "main.py",
                format!("def main() -> None:\n    print(\"Hello from {name}!\")\n\n\nif __name__ == \"__main__\":\n    main()\n"),
            ),
            (
                "pyproject.toml",
                format!(
                    "[project]\nname = \"{slug}\"\nversion = \"0.1.0\"\nrequires-python = \">=3.11\"\n"
                ),
            ),
            ("README.nvt", readme),
        ],
        "godot-csharp" => vec![
            (
                "project.godot",
                format!(
                    "; Engine configuration file.\nconfig_version=5\n\n[application]\nconfig/name=\"{name}\"\n\n[dotnet]\nproject/assembly_name=\"{slug}\"\n"
                ),
            ),
            (
                "Main.cs",
                "using Godot;\n\npublic partial class Main : Node\n{\n    public override void _Ready()\n    {\n        GD.Print(\"Hello from Godot C#!\");\n    }\n}\n".to_string(),
            ),
            ("README.nvt", readme),
        ],
        "cpp-cmake" => vec![
            (
                "CMakeLists.txt",
                format!(
                    "cmake_minimum_required(VERSION 3.20)\nproject({} LANGUAGES CXX)\n\nset(CMAKE_CXX_STANDARD 20)\nset(CMAKE_CXX_STANDARD_REQUIRED ON)\n\nadd_executable({} src/main.cpp)\n",
                    slug.replace('-', "_"),
                    slug.replace('-', "_")
                ),
            ),
            (
                "src/main.cpp",
                format!(
                    "#include <iostream>\n\nint main() {{\n    std::cout << \"Hello from {name}!\" << std::endl;\n    return 0;\n}}\n"
                ),
            ),
            ("README.nvt", readme),
        ],
        "go-service" => vec![
            (
                "go.mod",
                format!("module example.com/{slug}\n\ngo 1.22\n"),
            ),
            (
                "main.go",
                format!(
                    "package main\n\nimport \"fmt\"\n\nfunc main() {{\n\tfmt.Println(\"Hello from {name}!\")\n}}\n"
                ),
            ),
            ("README.nvt", readme),
        ],
        other => {
            return Err(format!("Unsupported project template '{other}'"));
        }
    };

    Ok(files)
}

pub fn create_workspace_project_impl(
    parent_dir: &str,
    name: &str,
    template: &str,
    init_git: bool,
) -> Result<CreatedProjectResult, String> {
    let clean_name = validate_project_name(name)?;
    let parent_trimmed = parent_dir.trim();
    if parent_trimmed.is_empty() {
        return Err("Parent directory cannot be empty".to_string());
    }

    let parent = Path::new(parent_trimmed);
    if parent.exists() && !parent.is_dir() {
        return Err(format!(
            "Parent path is not a directory: '{parent_trimmed}'"
        ));
    }

    let norm_template = template.trim().to_ascii_lowercase();
    let files = template_files(&norm_template, &clean_name)?;

    let project_dir = parent.join(&clean_name);
    if project_dir.exists() {
        if !project_dir.is_dir() {
            return Err(format!(
                "Target path already exists and is not a directory: '{}'",
                project_dir.display()
            ));
        }
        let mut entries = fs::read_dir(&project_dir).map_err(|e| {
            format!(
                "Failed to inspect target directory '{}': {e}",
                project_dir.display()
            )
        })?;
        if entries.next().is_some() {
            return Err(format!(
                "Project directory '{}' already exists and is not empty",
                project_dir.display()
            ));
        }
    }

    fs::create_dir_all(&project_dir).map_err(|e| {
        format!(
            "Failed to create project directory '{}': {e}",
            project_dir.display()
        )
    })?;

    let mut files_created = Vec::with_capacity(files.len());
    for (rel_path, content) in files {
        let dest = project_dir.join(rel_path);
        if let Some(dir) = dest.parent() {
            fs::create_dir_all(dir).map_err(|e| {
                format!(
                    "Failed to create directory '{}': {e}",
                    dir.display()
                )
            })?;
        }
        fs::write(&dest, content).map_err(|e| {
            format!("Failed to write file '{}': {e}", dest.display())
        })?;
        files_created.push(rel_path.to_string());
    }

    let project_path = project_dir.to_string_lossy().replace('\\', "/");
    let git_initialized = if init_git {
        run_git_command(&project_path, &["init"])
            .map(|out| out.status.success())
            .unwrap_or(false)
    } else {
        false
    };

    Ok(CreatedProjectResult {
        project_path,
        name: clean_name,
        template: norm_template,
        files_created,
        git_initialized,
    })
}

#[tauri::command]
pub async fn create_workspace_project(
    parent_dir: String,
    name: String,
    template: String,
    init_git: bool,
) -> Result<CreatedProjectResult, String> {
    tokio::task::spawn_blocking(move || {
        create_workspace_project_impl(&parent_dir, &name, &template, init_git)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

pub fn resolve_git_binary() -> PathBuf {
    let mut probe = Command::new("git");
    for var in INHERITED_GIT_ENV_VARS {
        probe.env_remove(var);
    }
    probe.arg("--version");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        probe.creation_flags(CREATE_NO_WINDOW);
    }
    if probe.output().map(|o| o.status.success()).unwrap_or(false) {
        return PathBuf::from("git");
    }

    #[cfg(windows)]
    {
        let mut candidates = vec![
            PathBuf::from(r"C:\Program Files\Git\cmd\git.exe"),
            PathBuf::from(r"C:\Program Files (x86)\Git\cmd\git.exe"),
        ];
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            if !local_app_data.trim().is_empty() {
                candidates.push(
                    PathBuf::from(local_app_data)
                        .join("Programs")
                        .join("Git")
                        .join("cmd")
                        .join("git.exe"),
                );
            }
        }
        if let Ok(program_w6432) = std::env::var("ProgramW6432") {
            if !program_w6432.trim().is_empty() {
                candidates.push(
                    PathBuf::from(program_w6432)
                        .join("Git")
                        .join("cmd")
                        .join("git.exe"),
                );
            }
        }
        for candidate in candidates {
            if candidate.is_file() {
                return candidate;
            }
        }
    }

    PathBuf::from("git")
}

fn run_git_command(root_path: &str, args: &[&str]) -> Option<std::process::Output> {
    let mut cmd = Command::new(resolve_git_binary());
    for var in INHERITED_GIT_ENV_VARS {
        cmd.env_remove(var);
    }
    cmd.args(["-c", "safe.directory=*"])
        .arg("-C")
        .arg(root_path)
        .args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.output().ok()
}

fn unquote_git_path(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.starts_with('"') && trimmed.ends_with('"') && trimmed.len() >= 2 {
        trimmed[1..trimmed.len() - 1]
            .replace("\\\\", "/")
            .replace('\\', "/")
    } else {
        trimmed.replace('\\', "/")
    }
}

pub fn get_workspace_git_status_impl(root_path: &str) -> Result<WorkspaceGitStatus, String> {
    let non_repo = WorkspaceGitStatus {
        is_repo: false,
        branch: None,
        modified_files: Vec::new(),
        untracked_files: Vec::new(),
        file_statuses: HashMap::new(),
    };

    if !Path::new(root_path).is_dir() {
        return Ok(non_repo);
    }

    let Some(rev_parse) = run_git_command(root_path, &["rev-parse", "--is-inside-work-tree"]) else {
        return Ok(non_repo);
    };
    if !rev_parse.status.success()
        || String::from_utf8_lossy(&rev_parse.stdout).trim() != "true"
    {
        return Ok(non_repo);
    }

    let branch = run_git_command(root_path, &["branch", "--show-current"])
        .filter(|out| out.status.success())
        .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_string())
        .filter(|b| !b.is_empty());

    let mut modified_files = Vec::new();
    let mut untracked_files = Vec::new();
    let mut file_statuses = HashMap::new();

    if let Some(status_out) = run_git_command(root_path, &["status", "--porcelain=v1", "-uall"]) {
        if status_out.status.success() {
            let stdout = String::from_utf8_lossy(&status_out.stdout);
            for line in stdout.lines() {
                if line.len() < 4 {
                    continue;
                }
                let xy = &line[..2];
                let path_part = line[3..].trim();
                let rel = if let Some((_, new_path)) = path_part.split_once(" -> ") {
                    unquote_git_path(new_path)
                } else {
                    unquote_git_path(path_part)
                };
                if rel.is_empty() {
                    continue;
                }

                if xy == "??" {
                    untracked_files.push(rel.clone());
                    file_statuses.insert(rel, "??".to_string());
                } else {
                    let code = xy.trim().to_string();
                    modified_files.push(rel.clone());
                    file_statuses.insert(rel, if code.is_empty() { "M".to_string() } else { code });
                }
            }
        }
    }

    Ok(WorkspaceGitStatus {
        is_repo: true,
        branch,
        modified_files,
        untracked_files,
        file_statuses,
    })
}

fn strip_verbatim_prefix(s: &str) -> &str {
    s.strip_prefix("//?/UNC/")
        .or_else(|| s.strip_prefix("//?/"))
        .unwrap_or(s)
}

fn strip_root_prefix(root_norm: &str, file_norm: &str) -> Option<String> {
    let root_clean = strip_verbatim_prefix(root_norm).trim_end_matches('/');
    let file_clean = strip_verbatim_prefix(file_norm);
    if root_clean.is_empty() || file_clean.len() <= root_clean.len() {
        return None;
    }

    #[cfg(windows)]
    let matches_prefix = file_clean
        .get(..root_clean.len())
        .is_some_and(|prefix| prefix.eq_ignore_ascii_case(root_clean));
    #[cfg(not(windows))]
    let matches_prefix = file_clean.starts_with(root_clean);

    if matches_prefix && file_clean.as_bytes().get(root_clean.len()) == Some(&b'/') {
        let rel = file_clean[root_clean.len() + 1..]
            .trim_start_matches('/')
            .to_string();
        if !rel.is_empty() {
            return Some(rel);
        }
    }
    None
}

fn to_git_rel_path(root_path: &str, file_path: &str) -> String {
    let root_norm = normalize_slashes(root_path);
    let file_norm = normalize_slashes(file_path);

    if let Some(rel) = strip_root_prefix(&root_norm, &file_norm) {
        return rel;
    }

    // Fallback via canonicalized paths in case of symlinks or relative segments.
    if Path::new(file_path).is_absolute() {
        if let (Ok(canon_root), Ok(canon_file)) =
            (fs::canonicalize(root_path), fs::canonicalize(file_path))
        {
            let canon_root_str = normalize_slashes(&canon_root.to_string_lossy());
            let canon_file_str = normalize_slashes(&canon_file.to_string_lossy());
            if let Some(rel) = strip_root_prefix(&canon_root_str, &canon_file_str) {
                return rel;
            }
        }
    }

    file_norm.trim_start_matches('/').to_string()
}

pub fn get_file_git_head_content_impl(
    root_path: &str,
    rel_path: String,
) -> Result<Option<String>, String> {
    let normalized = to_git_rel_path(root_path, &rel_path);
    if normalized.is_empty() {
        return Ok(None);
    }
    let spec = format!("HEAD:{normalized}");
    let Some(out) = run_git_command(root_path, &["show", &spec]) else {
        return Ok(None);
    };
    if !out.status.success() {
        return Ok(None);
    }
    Ok(Some(String::from_utf8_lossy(&out.stdout).into_owned()))
}

pub fn get_file_git_diff_impl(root_path: &str, rel_path: String) -> Result<String, String> {
    let normalized = to_git_rel_path(root_path, &rel_path);
    if normalized.is_empty() {
        return Ok(String::new());
    }
    let Some(out) = run_git_command(root_path, &["diff", "--", &normalized]) else {
        return Ok(String::new());
    };
    if !out.status.success() {
        return Ok(String::new());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

pub fn pick_workspace_folder_impl() -> Option<String> {
    rfd::FileDialog::new()
        .pick_folder()
        .map(|p| p.to_string_lossy().replace('\\', "/"))
}

pub fn pick_quick_file_impl() -> Option<String> {
    rfd::FileDialog::new()
        .pick_file()
        .map(|p| p.to_string_lossy().replace('\\', "/"))
}

pub async fn pick_workspace_folder_async() -> Option<String> {
    rfd::AsyncFileDialog::new()
        .set_title("Open Workspace Folder")
        .pick_folder()
        .await
        .map(|h| h.path().to_string_lossy().replace('\\', "/"))
}

pub async fn pick_quick_file_async() -> Option<String> {
    rfd::AsyncFileDialog::new()
        .set_title("Open File")
        .pick_file()
        .await
        .map(|h| h.path().to_string_lossy().replace('\\', "/"))
}

fn normalize_dir_path(raw: &str) -> String {
    let replaced = raw.trim().replace('\\', "/");
    let stripped = strip_verbatim_prefix(&replaced);
    if stripped == "/" {
        return "/".to_string();
    }
    if stripped.len() == 3
        && stripped.as_bytes()[0].is_ascii_alphabetic()
        && stripped.as_bytes()[1] == b':'
        && stripped.as_bytes()[2] == b'/'
    {
        return stripped.to_string();
    }
    let trimmed = stripped.trim_end_matches('/');
    if trimmed.len() == 2
        && trimmed.as_bytes()[0].is_ascii_alphabetic()
        && trimmed.as_bytes()[1] == b':'
    {
        return format!("{trimmed}/");
    }
    trimmed.to_string()
}

fn canonical_dedup_key(path: &Path) -> String {
    if let Ok(canon) = fs::canonicalize(path) {
        return normalize_dir_path(&canon.to_string_lossy()).to_ascii_lowercase();
    }
    normalize_dir_path(&path.to_string_lossy()).to_ascii_lowercase()
}

pub fn check_paths_exist_impl(paths: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut existing = Vec::new();

    for raw in paths {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let path = Path::new(trimmed);
        if !path.is_dir() {
            continue;
        }
        let normalized = normalize_dir_path(trimmed);
        if normalized.is_empty() {
            continue;
        }
        let key = normalized.to_ascii_lowercase();
        if seen.insert(key) {
            existing.push(normalized);
        }
    }

    existing
}

fn infer_project_stack(markers: &[String]) -> String {
    let has = |m: &str| markers.iter().any(|x| x == m);

    if has("project.godot") {
        if has(".csproj") || has(".sln") {
            return "Godot / C#".to_string();
        }
        return "Godot".to_string();
    }
    if has("Cargo.toml") {
        return "Rust".to_string();
    }
    if has("package.json") {
        return "TypeScript / Node".to_string();
    }
    if has("CMakeLists.txt") {
        return "C/C++".to_string();
    }
    if has("go.mod") {
        return "Go".to_string();
    }
    if has("pyproject.toml") {
        return "Python".to_string();
    }
    if has("pom.xml") || has("build.gradle") || has("build.gradle.kts") {
        return "Java".to_string();
    }
    if has(".sln") || has(".csproj") {
        return "C# / .NET".to_string();
    }
    if has(".git") {
        return "Git Repo".to_string();
    }
    "Project".to_string()
}

fn detect_marker_label(name: &str, file_type: &fs::FileType) -> Option<&'static str> {
    if name == ".git" && (file_type.is_dir() || file_type.is_file()) {
        return Some(".git");
    }
    if !file_type.is_file() {
        return None;
    }

    if name.eq_ignore_ascii_case("Cargo.toml") {
        return Some("Cargo.toml");
    }
    if name.eq_ignore_ascii_case("package.json") {
        return Some("package.json");
    }
    if name.eq_ignore_ascii_case("project.godot") {
        return Some("project.godot");
    }
    if name.eq_ignore_ascii_case("CMakeLists.txt") {
        return Some("CMakeLists.txt");
    }
    if name.eq_ignore_ascii_case("go.mod") {
        return Some("go.mod");
    }
    if name.eq_ignore_ascii_case("pyproject.toml") {
        return Some("pyproject.toml");
    }
    if name.eq_ignore_ascii_case("pom.xml") {
        return Some("pom.xml");
    }
    if name.eq_ignore_ascii_case("build.gradle") {
        return Some("build.gradle");
    }
    if name.eq_ignore_ascii_case("build.gradle.kts") {
        return Some("build.gradle.kts");
    }

    let path = Path::new(name);
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        if ext.eq_ignore_ascii_case("sln") {
            return Some(".sln");
        }
        if ext.eq_ignore_ascii_case("csproj") {
            return Some(".csproj");
        }
    }

    None
}

#[allow(clippy::too_many_arguments)]
fn scan_project_dir_recursive(
    dir: &Path,
    depth: usize,
    max_depth: usize,
    check_self_markers: bool,
    max_projects: usize,
    visited_dirs: &mut HashSet<String>,
    seen_projects: &mut HashSet<String>,
    discovered: &mut Vec<DiscoveredProject>,
) {
    if discovered.len() >= max_projects {
        return;
    }

    let dir_key = canonical_dedup_key(dir);
    if !visited_dirs.insert(dir_key.clone()) {
        return;
    }

    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };

    let mut markers: Vec<String> = Vec::new();
    let mut subdirs: Vec<(String, PathBuf)> = Vec::new();
    let should_check = depth >= 1 || check_self_markers;

    for entry in entries.flatten() {
        let file_type = match entry.file_type() {
            Ok(ft) => ft,
            Err(_) => continue,
        };
        let name = entry.file_name().to_string_lossy().into_owned();

        if should_check {
            if let Some(label) = detect_marker_label(&name, &file_type) {
                if !markers.iter().any(|m| m == label) {
                    markers.push(label.to_string());
                }
            }
        }

        if depth < max_depth
            && !file_type.is_symlink()
            && file_type.is_dir()
            && !name.starts_with('.')
            && !should_skip_dir_name(&name)
        {
            subdirs.push((name, entry.path()));
        }
    }

    if should_check && !markers.is_empty() {
        if seen_projects.insert(dir_key) {
            markers.sort_by_key(|m| m.to_ascii_lowercase());
            let has_git = markers.iter().any(|m| m == ".git");
            let stack = infer_project_stack(&markers);
            let display_path = normalize_dir_path(&dir.to_string_lossy());
            let name = dir
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| display_path.clone());

            discovered.push(DiscoveredProject {
                name,
                path: display_path,
                stack,
                has_git,
                markers,
            });
        }
        // Do not recurse inside an already-detected project root.
        return;
    }

    if depth >= max_depth {
        return;
    }

    subdirs.sort_by(|a, b| {
        a.0.to_ascii_lowercase()
            .cmp(&b.0.to_ascii_lowercase())
            .then_with(|| a.0.cmp(&b.0))
    });

    for (_, sub_path) in subdirs {
        if discovered.len() >= max_projects {
            break;
        }
        scan_project_dir_recursive(
            &sub_path,
            depth + 1,
            max_depth,
            true,
            max_projects,
            visited_dirs,
            seen_projects,
            discovered,
        );
    }
}

fn discover_projects_in_roots(
    candidate_roots: Vec<(PathBuf, bool)>,
    max_projects: usize,
) -> Vec<DiscoveredProject> {
    let mut seen_roots = HashSet::new();
    let mut deduped_roots: Vec<(PathBuf, bool)> = Vec::new();

    for (root, check_self) in candidate_roots {
        if !root.is_dir() {
            continue;
        }
        let key = canonical_dedup_key(&root);
        if seen_roots.insert(key) {
            deduped_roots.push((root, check_self));
        }
    }

    let mut visited_dirs = HashSet::new();
    let mut seen_projects = HashSet::new();
    let mut discovered = Vec::new();

    for (root, check_self) in deduped_roots {
        if discovered.len() >= max_projects {
            break;
        }
        scan_project_dir_recursive(
            &root,
            0,
            MAX_DISCOVERY_DEPTH,
            check_self,
            max_projects,
            &mut visited_dirs,
            &mut seen_projects,
            &mut discovered,
        );
    }

    discovered.sort_by(|a, b| {
        a.name
            .to_ascii_lowercase()
            .cmp(&b.name.to_ascii_lowercase())
            .then_with(|| a.name.cmp(&b.name))
            .then_with(|| a.path.to_ascii_lowercase().cmp(&b.path.to_ascii_lowercase()))
    });

    discovered
}

pub fn discover_local_projects_impl(extra_roots: Vec<String>) -> Vec<DiscoveredProject> {
    let mut candidate_roots: Vec<(PathBuf, bool)> = Vec::new();

    // User-configured roots come first so they take priority and may point directly to a project.
    for raw in extra_roots {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let path = PathBuf::from(trimmed);
        if path.is_dir() {
            candidate_roots.push((path, true));
        }
    }

    if let Some(doc_dir) = dirs::document_dir() {
        candidate_roots.push((doc_dir, false));
    }

    if let Some(home_dir) = dirs::home_dir() {
        for rel in [
            "Documents",
            "Projects",
            "source/repos",
            "dev",
            "Code",
            "GitHub",
            "workspace",
        ] {
            candidate_roots.push((home_dir.join(rel), false));
        }
    }

    if let Some(desktop_dir) = dirs::desktop_dir() {
        candidate_roots.push((desktop_dir, false));
    }

    discover_projects_in_roots(candidate_roots, MAX_DISCOVERED_PROJECTS)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct EnvRestore {
        key: &'static str,
        prev: Option<std::ffi::OsString>,
    }

    impl EnvRestore {
        fn set(key: &'static str, val: &Path) -> Self {
            let prev = std::env::var_os(key);
            std::env::set_var(key, val);
            Self { key, prev }
        }
    }

    impl Drop for EnvRestore {
        fn drop(&mut self) {
            if let Some(ref prev) = self.prev {
                std::env::set_var(self.key, prev);
            } else {
                std::env::remove_var(self.key);
            }
        }
    }

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("noven_fs_git_{label}_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_write_workspace_file_respects_agent_locks_and_force_override() {
        let _guard = crate::diff_locks::shared_locks_env_mutex().lock().unwrap();
        let locks_dir = make_temp_dir("locks");
        let work_dir = make_temp_dir("work");
        let _env = EnvRestore::set("NOVEN_LOCKS_DIR", &locks_dir);

        let target_file = work_dir.join("src/main.rs");
        fs::create_dir_all(target_file.parent().unwrap()).unwrap();
        fs::write(&target_file, "initial content\n").unwrap();

        let target_str = target_file.to_string_lossy().replace('\\', "/");
        locks::acquire_lock(&target_str, "kimi", Some(3600), true).unwrap();

        let blocked = write_workspace_file_impl(&target_str, "overwrite attempt\n", false)
            .expect("locked write should return structured WorkspaceWriteResult");
        assert!(!blocked.written);
        assert_eq!(
            blocked.locked_by.as_ref().map(|l| l.locked_by.as_str()),
            Some("kimi")
        );
        assert_eq!(fs::read_to_string(&target_file).unwrap(), "initial content\n");

        let forced = write_workspace_file_impl(&target_str, "forced update\n", true)
            .expect("force_override write should succeed");
        assert!(forced.written);
        assert_eq!(fs::read_to_string(&target_file).unwrap(), "forced update\n");

        // Own lock (noven_ide) does NOT block noven_ide writes.
        locks::acquire_lock(&target_str, "noven_ide", Some(3600), true).unwrap();
        let own = write_workspace_file_impl(&target_str, "ide own write\n", false).unwrap();
        assert!(own.written);
        assert_eq!(fs::read_to_string(&target_file).unwrap(), "ide own write\n");

        let _ = fs::remove_dir_all(&locks_dir);
        let _ = fs::remove_dir_all(&work_dir);
    }

    #[test]
    fn test_scan_todo_noven_impl_parses_comments_and_skips_ignored_dirs() {
        let work_dir = make_temp_dir("todo_scan");
        fs::create_dir_all(work_dir.join("src")).unwrap();
        fs::create_dir_all(work_dir.join("node_modules/pkg")).unwrap();
        fs::create_dir_all(work_dir.join("target/debug")).unwrap();

        fs::write(
            work_dir.join("src/lib.rs"),
            "fn a() {}\n// TODO(@noven id=NV-42) Implement PTY bridge\nlet x = 1; # TODO(@noven #NV-9): Python-style comment\n// TODO(@noven) Unlinked item\n",
        )
        .unwrap();
        fs::write(
            work_dir.join("node_modules/pkg/index.js"),
            "// TODO(@noven id=IGNORE) Should be skipped\n",
        )
        .unwrap();
        fs::write(
            work_dir.join("target/debug/out.rs"),
            "// TODO(@noven id=IGNORE2) Should be skipped\n",
        )
        .unwrap();
        fs::write(work_dir.join("src/bin.dat"), b"\x00\x01\x02// TODO(@noven id=BIN)\n").unwrap();

        let items = scan_todo_noven_impl(&work_dir.to_string_lossy()).unwrap();
        assert_eq!(items.len(), 3);

        assert_eq!(items[0].rel_path, "src/lib.rs");
        assert_eq!(items[0].line, 2);
        assert_eq!(items[0].task_id.as_deref(), Some("NV-42"));
        assert_eq!(items[0].title, "Implement PTY bridge");

        assert_eq!(items[1].line, 3);
        assert_eq!(items[1].task_id.as_deref(), Some("NV-9"));
        assert_eq!(items[1].title, "Python-style comment");

        assert_eq!(items[2].line, 4);
        assert_eq!(items[2].task_id, None);
        assert_eq!(items[2].title, "Unlinked item");

        let _ = fs::remove_dir_all(&work_dir);
    }

    #[test]
    fn test_list_workspace_tree_impl_sorts_skips_and_annotates_locks() {
        let _guard = crate::diff_locks::shared_locks_env_mutex().lock().unwrap();
        let locks_dir = make_temp_dir("tree_locks");
        let work_dir = make_temp_dir("tree_work");
        let _env = EnvRestore::set("NOVEN_LOCKS_DIR", &locks_dir);

        fs::create_dir_all(work_dir.join("zeta_dir")).unwrap();
        fs::create_dir_all(work_dir.join("alpha_dir")).unwrap();
        fs::create_dir_all(work_dir.join(".git")).unwrap();
        fs::create_dir_all(work_dir.join("node_modules")).unwrap();
        fs::create_dir_all(work_dir.join("target")).unwrap();
        fs::create_dir_all(work_dir.join("dist")).unwrap();
        fs::write(work_dir.join("b.txt"), "b").unwrap();
        fs::write(work_dir.join("a.rs"), "fn main() {}").unwrap();
        fs::write(work_dir.join("alpha_dir/inner.nvt"), "# Note").unwrap();

        locks::acquire_lock("alpha_dir/inner.nvt", "freebuff", Some(3600), true).unwrap();

        let tree = list_workspace_tree_impl(&work_dir.to_string_lossy(), Some(3)).unwrap();
        let names: Vec<&str> = tree.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, vec!["alpha_dir", "zeta_dir", "a.rs", "b.txt"]);
        assert!(tree[0].is_dir);
        assert!(tree[1].is_dir);
        assert!(!tree[2].is_dir);
        assert_eq!(tree[2].extension.as_deref(), Some("rs"));
        assert_eq!(tree[0].children.len(), 1);
        assert_eq!(tree[0].children[0].locked_by.as_deref(), Some("freebuff"));

        let _ = fs::remove_dir_all(&locks_dir);
        let _ = fs::remove_dir_all(&work_dir);
    }

    #[test]
    fn test_git_head_and_diff_handle_relative_and_absolute_paths() {
        let repo_dir = make_temp_dir("git_paths");
        let root_str = repo_dir.to_string_lossy().into_owned();

        let git_ok = |args: &[&str]| {
            let out = run_git_command(&root_str, args).expect("git binary should run");
            assert!(
                out.status.success(),
                "git {:?} failed: {}",
                args,
                String::from_utf8_lossy(&out.stderr)
            );
        };

        git_ok(&["init"]);
        git_ok(&["config", "user.email", "test@noven.local"]);
        git_ok(&["config", "user.name", "Noven Test"]);

        let file_path = repo_dir.join("src").join("demo.txt");
        fs::create_dir_all(file_path.parent().unwrap()).unwrap();
        fs::write(&file_path, "base line\n").unwrap();

        git_ok(&["add", "src/demo.txt"]);
        git_ok(&["commit", "-m", "init"]);

        // Modify file in working tree so git diff is non-empty.
        fs::write(&file_path, "modified line\n").unwrap();

        // 1. Relative path
        let head_rel = get_file_git_head_content_impl(&root_str, "src/demo.txt".to_string())
            .unwrap();
        assert_eq!(head_rel.as_deref(), Some("base line\n"));

        // 2. Absolute path (normalized forward slashes)
        let abs_forward = file_path.to_string_lossy().replace('\\', "/");
        let head_abs = get_file_git_head_content_impl(&root_str, abs_forward.clone()).unwrap();
        assert_eq!(head_abs.as_deref(), Some("base line\n"));

        // 3. Absolute path with backslashes / mixed case root on Windows
        #[cfg(windows)]
        let abs_alt = {
            let mut chars = abs_forward.chars();
            if let Some(first) = chars.next() {
                let flipped = if first.is_ascii_uppercase() {
                    first.to_ascii_lowercase()
                } else {
                    first.to_ascii_uppercase()
                };
                format!("{flipped}{}", chars.as_str()).replace('/', "\\")
            } else {
                abs_forward.replace('/', "\\")
            }
        };
        #[cfg(not(windows))]
        let abs_alt = abs_forward.clone();

        let head_alt = get_file_git_head_content_impl(&root_str, abs_alt.clone()).unwrap();
        assert_eq!(head_alt.as_deref(), Some("base line\n"));

        let diff_rel = get_file_git_diff_impl(&root_str, "src/demo.txt".to_string()).unwrap();
        let diff_abs = get_file_git_diff_impl(&root_str, abs_alt).unwrap();
        assert!(diff_rel.contains("-base line"));
        assert!(diff_rel.contains("+modified line"));
        assert_eq!(diff_rel, diff_abs);

        let _ = fs::remove_dir_all(&repo_dir);
    }

    #[test]
    fn test_run_git_command_ignores_inherited_git_dir_env() {
        let _guard = crate::diff_locks::shared_locks_env_mutex().lock().unwrap();
        let repo_dir = make_temp_dir("git_env_isolation");
        let bogus_git_dir = make_temp_dir("bogus_git_dir");
        let _env = EnvRestore::set("GIT_DIR", &bogus_git_dir);

        let root_str = repo_dir.to_string_lossy().into_owned();
        let init_out = run_git_command(&root_str, &["init"]).expect("git init should run");
        assert!(
            init_out.status.success(),
            "git init failed: {}",
            String::from_utf8_lossy(&init_out.stderr)
        );
        assert!(
            repo_dir.join(".git").exists(),
            "expected .git directory inside isolated temp repo, not in bogus GIT_DIR"
        );
        assert!(
            !bogus_git_dir.join("HEAD").exists(),
            "inherited bogus GIT_DIR must not be touched by run_git_command"
        );

        let _ = fs::remove_dir_all(&repo_dir);
        let _ = fs::remove_dir_all(&bogus_git_dir);
    }

    #[test]
    fn test_read_workspace_file_lossy_and_binary_notice() {
        let dir = make_temp_dir("read_preview");

        // Non-UTF-8 text file falls back cleanly via lossy UTF-8 decoding.
        let latin1_path = dir.join("legacy.txt");
        fs::write(&latin1_path, [b'h', b'e', b'l', b'l', b'o', b' ', 0xE9, b'\n']).unwrap();
        let text = read_workspace_file_impl(&latin1_path.to_string_lossy()).unwrap();
        assert!(text.starts_with("hello "));
        assert!(text.contains('\u{FFFD}'));
        assert!(text.ends_with('\n'));

        // Binary file with NUL byte returns a friendly notice instead of failing.
        let bin_path = dir.join("image.bin");
        fs::write(&bin_path, [0x89u8, b'P', b'N', b'G', 0x00, 0x01, 0x02, 0x03]).unwrap();
        let notice = read_workspace_file_impl(&bin_path.to_string_lossy()).unwrap();
        assert!(notice.starts_with("[Binary file: image.bin (8 bytes)"));
        assert!(notice.contains("Noven Photo"));

        // File exceeding 4 MiB preview cap returns a friendly large-file notice.
        let big_path = dir.join("huge.log");
        let big_file = fs::File::create(&big_path).unwrap();
        big_file.set_len(MAX_PREVIEW_FILE_BYTES + 1024).unwrap();
        let big_notice = read_workspace_file_impl(&big_path.to_string_lossy()).unwrap();
        assert!(big_notice.starts_with("[Large file: huge.log"));
        assert!(big_notice.contains("exceeds 4 MB inline preview limit"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_create_workspace_project_templates_and_validation() {
        let parent = make_temp_dir("project_creator");
        let parent_str = parent.to_string_lossy().into_owned();

        // Validation rejects invalid names and unknown templates.
        for bad_name in ["", "   ", "a/b", "a\\b", "..", "../escape", "C:foo", "CON", "nul.txt", "bad\0name"] {
            assert!(
                create_workspace_project_impl(&parent_str, bad_name, "blank", false).is_err(),
                "expected invalid name {bad_name:?} to fail"
            );
        }
        assert!(create_workspace_project_impl(&parent_str, "valid-proj", "unknown", false).is_err());

        let templates: &[(&str, &[&str])] = &[
            ("blank", &["README.nvt"]),
            ("rust", &["Cargo.toml", "src/main.rs", "README.nvt"]),
            ("typescript", &["package.json", "src/index.ts", "tsconfig.json", "README.nvt"]),
            ("python", &["main.py", "pyproject.toml", "README.nvt"]),
            ("godot-csharp", &["project.godot", "Main.cs", "README.nvt"]),
            ("cpp-cmake", &["CMakeLists.txt", "src/main.cpp", "README.nvt"]),
            ("go-service", &["go.mod", "main.go", "README.nvt"]),
        ];

        for (tpl, expected_files) in templates {
            let name = format!("demo-{tpl}");
            let init_git = *tpl == "rust";
            let res = create_workspace_project_impl(&parent_str, &name, tpl, init_git).unwrap();
            assert_eq!(res.name, name);
            assert_eq!(res.template, *tpl);
            let actual: Vec<&str> = res.files_created.iter().map(|s| s.as_str()).collect();
            assert_eq!(actual, *expected_files, "template {tpl} files mismatch");
            let proj_path = PathBuf::from(&res.project_path);
            for f in *expected_files {
                assert!(proj_path.join(f).is_file(), "missing {f} in {tpl}");
            }
            if init_git {
                assert!(res.git_initialized);
                assert!(proj_path.join(".git").exists());
            }
        }

        // Re-creating a non-empty project directory fails cleanly.
        assert!(create_workspace_project_impl(&parent_str, "demo-blank", "blank", false).is_err());

        let _ = fs::remove_dir_all(&parent);
    }

    #[test]
    fn test_resolve_git_binary_exists() {
        let bin = resolve_git_binary();
        assert!(!bin.as_os_str().is_empty());
        let out = Command::new(&bin)
            .arg("--version")
            .output()
            .expect("resolved git binary should execute --version");
        assert!(out.status.success());
        let stdout = String::from_utf8_lossy(&out.stdout);
        assert!(stdout.to_ascii_lowercase().contains("git version"));
    }

    #[test]
    fn test_max_tree_nodes_cap_and_lazy_children_has_children() {
        let work_dir = make_temp_dir("tree_cap");
        fs::create_dir_all(work_dir.join("dir_with_child/nested")).unwrap();
        fs::write(work_dir.join("dir_with_child/nested/deep.rs"), "fn f() {}").unwrap();
        fs::create_dir_all(work_dir.join("empty_dir")).unwrap();
        fs::create_dir_all(work_dir.join("only_skipped_dir/.godot")).unwrap();
        for i in 0..5 {
            fs::write(work_dir.join(format!("file_{i}.txt")), "x").unwrap();
        }

        // Verify build_tree_recursive respects node cap strictly.
        let mut count = 0usize;
        let mut visited = HashSet::new();
        let capped = build_tree_recursive(
            &work_dir,
            &work_dir,
            0,
            DEFAULT_INITIAL_TREE_DEPTH,
            3,
            &mut count,
            &HashMap::new(),
            &[],
            &mut visited,
        );
        assert_eq!(count, 3);
        let total_nodes: usize = capped
            .iter()
            .map(|n| 1 + n.children.len())
            .sum();
        assert_eq!(total_nodes, 3);

        // Verify single-level lazy load + accurate has_children flags.
        let root_str = work_dir.to_string_lossy().into_owned();
        let children = list_directory_children_impl(&root_str, &root_str).unwrap();
        let names: Vec<&str> = children.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(
            names,
            vec![
                "dir_with_child",
                "empty_dir",
                "only_skipped_dir",
                "file_0.txt",
                "file_1.txt",
                "file_2.txt",
                "file_3.txt",
                "file_4.txt",
            ]
        );
        assert!(children[0].has_children);
        assert!(children[0].children.is_empty());
        assert!(!children[1].has_children);
        assert!(!children[2].has_children);
        assert!(!children[3].has_children);
        assert!(!children[0].path.contains(r"\\?\"));
        assert!(!children[0].path.contains("//?/"));
        assert_eq!(children[0].rel_path, "dir_with_child");

        // Lazy load sub-directory returns only its immediate children.
        let sub_path = work_dir.join("dir_with_child").to_string_lossy().into_owned();
        let sub_children = list_directory_children_impl(&root_str, &sub_path).unwrap();
        assert_eq!(sub_children.len(), 1);
        assert_eq!(sub_children[0].name, "nested");
        assert_eq!(sub_children[0].rel_path, "dir_with_child/nested");
        assert!(sub_children[0].has_children);
        assert!(sub_children[0].children.is_empty());

        let _ = fs::remove_dir_all(&work_dir);
    }

    #[test]
    fn test_list_directory_children_rejects_path_traversal() {
        let parent = make_temp_dir("traversal_parent");
        let root = parent.join("workspace");
        let sibling = parent.join("workspace_secret");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&sibling).unwrap();
        fs::write(sibling.join("secret.txt"), "nope").unwrap();

        let root_str = root.to_string_lossy().into_owned();
        let parent_str = parent.to_string_lossy().into_owned();
        let sibling_str = sibling.to_string_lossy().into_owned();
        let dotdot_str = format!("{root_str}/..");

        assert!(list_directory_children_impl(&root_str, &parent_str).is_err());
        assert!(list_directory_children_impl(&root_str, &sibling_str).is_err());
        assert!(list_directory_children_impl(&root_str, &dotdot_str).is_err());

        let _ = fs::remove_dir_all(&parent);
    }

    #[test]
    fn test_expanded_skip_dirs_filtering() {
        let work_dir = make_temp_dir("expanded_skips");
        for skip in [
            ".godot",
            ".venv",
            "venv",
            "__pycache__",
            "build",
            "out",
            "bin",
            "obj",
            ".cache",
            ".vs",
            "Library",
            "Temp",
            ".cargo",
            ".gradle",
            ".idea",
            ".pytest_cache",
        ] {
            let p = work_dir.join(skip);
            fs::create_dir_all(&p).unwrap();
            fs::write(p.join("skip.rs"), "// TODO(@noven id=SKIP) nope\n").unwrap();
        }
        fs::create_dir_all(work_dir.join("src")).unwrap();
        fs::write(work_dir.join("src/ok.rs"), "// TODO(@noven id=OK) keep\n").unwrap();

        let tree = list_workspace_tree_impl(&work_dir.to_string_lossy(), None).unwrap();
        let names: Vec<&str> = tree.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, vec!["src"]);

        let todos = scan_todo_noven_impl(&work_dir.to_string_lossy()).unwrap();
        assert_eq!(todos.len(), 1);
        assert_eq!(todos[0].task_id.as_deref(), Some("OK"));

        let _ = fs::remove_dir_all(&work_dir);
    }

    #[test]
    fn test_scan_todo_noven_depth_and_file_limits() {
        let work_dir = make_temp_dir("todo_limits");
        fs::create_dir_all(work_dir.join("a/b/c")).unwrap();
        fs::write(work_dir.join("a/top.rs"), "// TODO(@noven id=D1) depth1\n").unwrap();
        fs::write(work_dir.join("a/b/mid.rs"), "// TODO(@noven id=D2) depth2\n").unwrap();
        fs::write(work_dir.join("a/b/c/deep.rs"), "// TODO(@noven id=D3) depth3\n").unwrap();

        // Depth cap of 2 scans root (0) and `a` (1), skips `a/b` (2) and deeper.
        let mut items = Vec::new();
        let mut visited = HashSet::new();
        let mut scanned = 0usize;
        scan_todo_recursive(&work_dir, &work_dir, 0, 2, 100, &mut scanned, &mut items, &mut visited);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].task_id.as_deref(), Some("D1"));

        // File cap of 2 stops cleanly without scanning everything.
        let mut items_capped = Vec::new();
        let mut visited_capped = HashSet::new();
        let mut scanned_capped = 0usize;
        fs::write(work_dir.join("01.rs"), "// TODO(@noven id=F1) one\n").unwrap();
        fs::write(work_dir.join("02.rs"), "// TODO(@noven id=F2) two\n").unwrap();
        fs::write(work_dir.join("03.rs"), "// TODO(@noven id=F3) three\n").unwrap();
        scan_todo_recursive(
            &work_dir,
            &work_dir,
            0,
            MAX_TODO_DEPTH,
            2,
            &mut scanned_capped,
            &mut items_capped,
            &mut visited_capped,
        );
        assert_eq!(scanned_capped, 2);
        assert_eq!(items_capped.len(), 2);

        // Verify exported constants.
        assert_eq!(MAX_TREE_NODES, 5000);
        assert_eq!(MAX_TODO_FILES, 1500);
        assert_eq!(MAX_TODO_DEPTH, 8);
        assert_eq!(DEFAULT_INITIAL_TREE_DEPTH, 2);
        assert_eq!(MAX_DISCOVERED_PROJECTS, 60);

        let _ = fs::remove_dir_all(&work_dir);
    }

    #[test]
    fn test_check_paths_exist_impl_filters_and_deduplicates() {
        let root = make_temp_dir("check_paths_exist");
        let dir_a = root.join("AlphaDir");
        let dir_b = root.join("BetaDir");
        let file_only = root.join("not_a_dir.txt");
        let missing = root.join("does_not_exist");

        fs::create_dir_all(&dir_a).unwrap();
        fs::create_dir_all(&dir_b).unwrap();
        fs::write(&file_only, "hello").unwrap();

        let dir_a_slashes = dir_a.to_string_lossy().replace('\\', "/");
        let dir_a_upper_trailing = format!("{}/", dir_a_slashes.to_ascii_uppercase());
        let dir_a_verbatim = format!("\\\\?\\{}", dir_a.to_string_lossy());
        let dir_b_str = dir_b.to_string_lossy().into_owned();

        let result = check_paths_exist_impl(vec![
            "   ".to_string(),
            "".to_string(),
            missing.to_string_lossy().into_owned(),
            file_only.to_string_lossy().into_owned(),
            format!("  {dir_a_verbatim}  "),
            dir_a_upper_trailing,
            dir_b_str.clone(),
            dir_b.to_string_lossy().replace('\\', "/") + "/",
        ]);

        assert_eq!(result.len(), 2);
        assert_eq!(result[0], dir_a_slashes);
        assert_eq!(result[1], dir_b.to_string_lossy().replace('\\', "/"));
        assert!(!result[0].contains(r"\\?\"));
        assert!(!result[0].contains("//?/"));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_discover_local_projects_markers_no_recurse_skips_and_dedup() {
        let root = make_temp_dir("discover_markers");

        // Depth 1 projects with different stacks
        let rust_proj = root.join("zeta-rust");
        fs::create_dir_all(rust_proj.join("crates/nested-subcrate")).unwrap();
        fs::write(rust_proj.join("Cargo.toml"), "[package]\nname = \"zeta\"\n").unwrap();
        fs::create_dir_all(rust_proj.join(".git")).unwrap();
        // Nested package inside detected project root MUST NOT be discovered
        fs::write(
            rust_proj.join("crates/nested-subcrate/Cargo.toml"),
            "[package]\nname = \"nested\"\n",
        )
        .unwrap();

        let godot_cs = root.join("AlphaGodot");
        fs::create_dir_all(&godot_cs).unwrap();
        fs::write(godot_cs.join("project.godot"), "config_version=5\n").unwrap();
        fs::write(godot_cs.join("Game.csproj"), "<Project />\n").unwrap();

        let node_proj = root.join("group/beta-web");
        fs::create_dir_all(&node_proj).unwrap();
        fs::write(node_proj.join("package.json"), "{}\n").unwrap();

        let git_only = root.join("group/gamma-git");
        fs::create_dir_all(git_only.join(".git")).unwrap();

        // Depth 3 project (too deep under `root`) should NOT be discovered
        let too_deep = root.join("group/sub/too-deep");
        fs::create_dir_all(&too_deep).unwrap();
        fs::write(too_deep.join("go.mod"), "module deep\n").unwrap();

        // Projects inside SKIP_DIRS and hidden dirs MUST be ignored
        let in_node_modules = root.join("node_modules/fake-pkg");
        fs::create_dir_all(&in_node_modules).unwrap();
        fs::write(in_node_modules.join("package.json"), "{}\n").unwrap();

        let in_hidden = root.join(".hidden-folder/secret-proj");
        fs::create_dir_all(&in_hidden).unwrap();
        fs::write(in_hidden.join("Cargo.toml"), "[package]\n").unwrap();

        // Direct project passed as an extra_root itself
        let direct_py = make_temp_dir("direct_py_proj");
        fs::write(direct_py.join("pyproject.toml"), "[project]\nname = \"py\"\n").unwrap();
        fs::create_dir_all(direct_py.join("sub_pkg")).unwrap();
        fs::write(direct_py.join("sub_pkg/package.json"), "{}\n").unwrap();

        // Pass duplicate roots (including trailing slash / case variation)
        let projects = discover_projects_in_roots(
            vec![
                (root.clone(), false),
                (root.clone(), false),
                (direct_py.clone(), true),
                (direct_py.clone(), true),
            ],
            MAX_DISCOVERED_PROJECTS,
        );

        let names: Vec<&str> = projects.iter().map(|p| p.name.as_str()).collect();
        let direct_name = direct_py.file_name().unwrap().to_string_lossy().into_owned();
        assert_eq!(projects.len(), 5, "found unexpected projects: {names:?}");
        assert!(names.contains(&"AlphaGodot"));
        assert!(names.contains(&"beta-web"));
        assert!(names.contains(&"gamma-git"));
        assert!(names.contains(&"zeta-rust"));
        assert!(names.contains(&direct_name.as_str()));
        assert!(!names.contains(&"nested-subcrate"));
        assert!(!names.contains(&"fake-pkg"));
        assert!(!names.contains(&"secret-proj"));
        assert!(!names.contains(&"too-deep"));
        assert!(!names.contains(&"sub_pkg"));

        // Verify case-insensitive alphabetical sort
        let mut expected_sorted = names.clone();
        expected_sorted.sort_by_key(|n| n.to_ascii_lowercase());
        assert_eq!(names, expected_sorted);

        let by_name: HashMap<&str, &DiscoveredProject> =
            projects.iter().map(|p| (p.name.as_str(), p)).collect();
        assert_eq!(by_name["AlphaGodot"].stack, "Godot / C#");
        assert!(!by_name["AlphaGodot"].has_git);
        assert_eq!(by_name["zeta-rust"].stack, "Rust");
        assert!(by_name["zeta-rust"].has_git);
        assert_eq!(by_name["beta-web"].stack, "TypeScript / Node");
        assert_eq!(by_name["gamma-git"].stack, "Git Repo");
        assert!(by_name["gamma-git"].has_git);
        assert_eq!(by_name[direct_name.as_str()].stack, "Python");

        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&direct_py);
    }

    #[test]
    fn test_discover_local_projects_respects_max_cap_and_extra_roots_priority() {
        let root = make_temp_dir("discover_cap");
        for i in 0..(MAX_DISCOVERED_PROJECTS + 10) {
            let dir = root.join(format!("proj_{i:03}"));
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join("go.mod"), format!("module example.com/p{i}\n")).unwrap();
        }

        // Calling the public impl with extra_roots containing > MAX_DISCOVERED_PROJECTS
        // hits the cap cleanly and prioritizes extra_roots ahead of OS default roots.
        let discovered = discover_local_projects_impl(vec![
            root.to_string_lossy().into_owned(),
            root.to_string_lossy().replace('\\', "/") + "/",
        ]);

        assert_eq!(discovered.len(), MAX_DISCOVERED_PROJECTS);
        assert!(discovered.iter().all(|p| p.stack == "Go"));
        assert!(discovered.iter().all(|p| p.name.starts_with("proj_")));

        let _ = fs::remove_dir_all(&root);
    }
}

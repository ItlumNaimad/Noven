use noven_core::{locks, LockEntry};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use uuid::Uuid;

const SKIP_DIRS: &[&str] = &[".git", "node_modules", "target", "dist", ".vite", ".next"];
const MAX_SCAN_FILE_BYTES: u64 = 1_048_576; // 1 MiB
const DEFAULT_MAX_TREE_DEPTH: usize = 16;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct WorkspaceTreeNode {
    pub name: String,
    pub path: String,
    pub rel_path: String,
    pub is_dir: bool,
    pub extension: Option<String>,
    pub git_status: Option<String>,
    pub locked_by: Option<String>,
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

fn build_tree_recursive(
    root: &Path,
    dir: &Path,
    depth: usize,
    max_depth: usize,
    file_statuses: &HashMap<String, String>,
    active_locks: &[LockEntry],
    visited_dirs: &mut HashSet<PathBuf>,
) -> Result<Vec<WorkspaceTreeNode>, String> {
    if depth >= max_depth {
        return Ok(Vec::new());
    }

    if let Ok(canon) = fs::canonicalize(dir) {
        if !visited_dirs.insert(canon) {
            return Ok(Vec::new());
        }
    }

    let entries = fs::read_dir(dir)
        .map_err(|e| format!("Failed to read directory '{}': {e}", dir.display()))?;

    let mut nodes = Vec::new();

    for entry in entries.flatten() {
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

        let full_str = entry_path.to_string_lossy().replace('\\', "/");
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

        let children = if is_dir && depth + 1 < max_depth {
            build_tree_recursive(
                root,
                &entry_path,
                depth + 1,
                max_depth,
                file_statuses,
                active_locks,
                visited_dirs,
            )?
        } else {
            Vec::new()
        };

        nodes.push(WorkspaceTreeNode {
            name,
            path: full_str,
            rel_path,
            is_dir,
            extension,
            git_status,
            locked_by,
            children,
        });
    }

    nodes.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
            .then_with(|| a.name.cmp(&b.name))
    });

    Ok(nodes)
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

    let depth_limit = max_depth.unwrap_or(DEFAULT_MAX_TREE_DEPTH);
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

    build_tree_recursive(
        root,
        root,
        0,
        depth_limit,
        &git_status.file_statuses,
        &active_locks,
        &mut visited_dirs,
    )
}

pub fn read_workspace_file_impl(path: &str) -> Result<String, String> {
    fs::read_to_string(path).map_err(|e| format!("Failed to read file '{path}': {e}"))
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

fn scan_todo_recursive(
    root: &Path,
    dir: &Path,
    items: &mut Vec<TodoNovenItem>,
    visited_dirs: &mut HashSet<PathBuf>,
) -> Result<(), String> {
    if let Ok(canon) = fs::canonicalize(dir) {
        if !visited_dirs.insert(canon) {
            return Ok(());
        }
    }

    let entries = fs::read_dir(dir)
        .map_err(|e| format!("Failed to read directory '{}': {e}", dir.display()))?;

    let mut sorted_entries: Vec<_> = entries.flatten().collect();
    sorted_entries.sort_by_key(|e| e.file_name());

    for entry in sorted_entries {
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
                scan_todo_recursive(root, &path, items, visited_dirs)?;
            }
            continue;
        }

        if !file_type.is_file() {
            continue;
        }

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

    Ok(())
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
    scan_todo_recursive(root, root, &mut items, &mut visited_dirs)?;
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

fn run_git_command(root_path: &str, args: &[&str]) -> Option<std::process::Output> {
    let mut cmd = Command::new("git");
    for var in INHERITED_GIT_ENV_VARS {
        cmd.env_remove(var);
    }
    cmd.arg("-C").arg(root_path).args(args);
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
}

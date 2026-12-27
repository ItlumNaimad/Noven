use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};

/// Inherited Git environment variables that must be stripped so child `git`
/// invocations always target the explicit `-C <root>` repository and never
/// leak into a caller's repository (for example, inside Git hooks or tests).
pub const INHERITED_GIT_ENV_VARS: &[&str] = &[
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_PREFIX",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GitChangeEntry {
    pub rel_path: String,
    pub index_status: String,
    pub worktree_status: String,
    pub staged: bool,
    pub untracked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GitChangesSummary {
    pub is_repo: bool,
    pub branch: Option<String>,
    pub staged: Vec<GitChangeEntry>,
    pub unstaged: Vec<GitChangeEntry>,
    pub untracked: Vec<GitChangeEntry>,
}

/// Validates and normalizes a repository-relative path.
///
/// Rejects empty strings, null bytes, absolute paths, Windows drive letters,
/// UNC prefixes, and any parent traversal (`..`) segment.
pub fn validate_repo_rel_path(rel_path: &str) -> Result<String, String> {
    if rel_path.contains('\0') {
        return Err("Invalid repository path: contains null byte".to_string());
    }

    let trimmed = rel_path.trim();
    if trimmed.is_empty() {
        return Err("Invalid repository path: path is empty".to_string());
    }

    // Reject Windows drive letters (e.g. "C:foo", "C:/foo", "c:\\foo").
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(format!(
            "Invalid repository path '{rel_path}': drive letters are not allowed"
        ));
    }

    // Reject leading path separators (POSIX root or Windows root/UNC).
    if trimmed.starts_with('/') || trimmed.starts_with('\\') {
        return Err(format!(
            "Invalid repository path '{rel_path}': absolute paths are not allowed"
        ));
    }

    let normalized = trimmed.replace('\\', "/");

    if Path::new(&normalized).is_absolute() {
        return Err(format!(
            "Invalid repository path '{rel_path}': absolute paths are not allowed"
        ));
    }

    let mut clean_segments = Vec::new();
    for part in normalized.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            return Err(format!(
                "Invalid repository path '{rel_path}': parent traversal ('..') is not allowed"
            ));
        }
        clean_segments.push(part);
    }

    if clean_segments.is_empty() {
        return Err(format!(
            "Invalid repository path '{rel_path}': resolves to repository root"
        ));
    }

    let result = clean_segments.join("/");
    for comp in Path::new(&result).components() {
        match comp {
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!(
                    "Invalid repository path '{rel_path}': forbidden path component"
                ));
            }
            Component::Normal(_) | Component::CurDir => {}
        }
    }

    Ok(result)
}

fn build_git_command(root: &Path, args: &[&str]) -> Command {
    let mut cmd = Command::new(crate::fs_git::resolve_git_binary());
    for var in INHERITED_GIT_ENV_VARS {
        cmd.env_remove(var);
    }
    cmd.args(["-c", "safe.directory=*"])
        .arg("-C")
        .arg(root)
        .args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Runs `git` inside `root` with all 7 inherited `GIT_*` variables stripped.
pub fn run_git_safe(root: &Path, args: &[&str]) -> Result<std::process::Output, String> {
    build_git_command(root, args)
        .output()
        .map_err(|e| format!("Failed to execute git {:?}: {e}", args))
}

fn ensure_success(output: std::process::Output, context: &str) -> Result<String, String> {
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        Err(if detail.is_empty() {
            format!("{context} failed (exit {:?})", output.status.code())
        } else {
            format!("{context} failed: {detail}")
        })
    }
}

fn is_git_worktree(root: &Path) -> bool {
    if !root.is_dir() {
        return false;
    }
    match run_git_safe(root, &["rev-parse", "--is-inside-work-tree"]) {
        Ok(out) => out.status.success() && String::from_utf8_lossy(&out.stdout).trim() == "true",
        Err(_) => false,
    }
}

fn has_head_commit(root: &Path) -> bool {
    run_git_safe(root, &["rev-parse", "--verify", "HEAD"])
        .map(|out| out.status.success())
        .unwrap_or(false)
}

fn current_branch(root: &Path) -> Option<String> {
    let out = run_git_safe(root, &["branch", "--show-current"]).ok()?;
    if !out.status.success() {
        return None;
    }
    let name = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if name.is_empty() {
        None
    } else {
        Some(name)
    }
}

fn parse_porcelain_z(raw: &[u8]) -> (Vec<GitChangeEntry>, Vec<GitChangeEntry>, Vec<GitChangeEntry>) {
    let mut staged = Vec::new();
    let mut unstaged = Vec::new();
    let mut untracked = Vec::new();

    let mut records = raw.split(|b| *b == 0);
    while let Some(rec) = records.next() {
        if rec.len() < 4 || rec[2] != b' ' {
            continue;
        }
        let x = rec[0] as char;
        let y = rec[1] as char;
        let rel_path = String::from_utf8_lossy(&rec[3..]).replace('\\', "/");

        // In porcelain=v1 -z, renames and copies emit an extra NUL-terminated source path.
        if matches!(x, 'R' | 'C') || matches!(y, 'R' | 'C') {
            let _orig = records.next();
        }

        if rel_path.is_empty() {
            continue;
        }

        let index_status = x.to_string();
        let worktree_status = y.to_string();

        if x == '?' && y == '?' {
            untracked.push(GitChangeEntry {
                rel_path,
                index_status,
                worktree_status,
                staged: false,
                untracked: true,
            });
            continue;
        }

        if x != ' ' {
            staged.push(GitChangeEntry {
                rel_path: rel_path.clone(),
                index_status: index_status.clone(),
                worktree_status: worktree_status.clone(),
                staged: true,
                untracked: false,
            });
        }

        if y != ' ' {
            unstaged.push(GitChangeEntry {
                rel_path,
                index_status,
                worktree_status,
                staged: false,
                untracked: false,
            });
        }
    }

    (staged, unstaged, untracked)
}

fn ensure_contained_file(root: &Path, safe_rel: &str) -> Result<PathBuf, String> {
    let canon_root = fs::canonicalize(root)
        .map_err(|e| format!("Failed to canonicalize repository root '{}': {e}", root.display()))?;
    let candidate = root.join(safe_rel);
    let meta = fs::symlink_metadata(&candidate)
        .map_err(|e| format!("Failed to inspect '{}': {e}", safe_rel))?;

    if meta.is_dir() {
        return Err(format!("Refusing to discard directory '{safe_rel}'"));
    }

    let parent = candidate
        .parent()
        .ok_or_else(|| format!("Invalid parent directory for '{safe_rel}'"))?;
    let canon_parent = fs::canonicalize(parent)
        .map_err(|e| format!("Failed to canonicalize parent directory for '{safe_rel}': {e}"))?;

    if !canon_parent.starts_with(&canon_root) {
        return Err(format!(
            "Refusing to discard '{safe_rel}': resolved path escapes repository root"
        ));
    }

    Ok(candidate)
}

pub fn git_list_changes_impl(root_path: &str) -> Result<GitChangesSummary, String> {
    let root = Path::new(root_path);
    if !is_git_worktree(root) {
        return Ok(GitChangesSummary {
            is_repo: false,
            branch: None,
            staged: Vec::new(),
            unstaged: Vec::new(),
            untracked: Vec::new(),
        });
    }

    let branch = current_branch(root);
    let output = run_git_safe(root, &["status", "--porcelain=v1", "-z", "-uall"])?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(format!("git status failed: {stderr}"));
    }

    let (staged, unstaged, untracked) = parse_porcelain_z(&output.stdout);
    Ok(GitChangesSummary {
        is_repo: true,
        branch,
        staged,
        unstaged,
        untracked,
    })
}

pub fn git_stage_file_impl(root_path: &str, rel_path: &str) -> Result<(), String> {
    let root = Path::new(root_path);
    let safe_rel = validate_repo_rel_path(rel_path)?;
    let out = run_git_safe(root, &["add", "--", &safe_rel])?;
    ensure_success(out, "git add")?;
    Ok(())
}

pub fn git_unstage_file_impl(root_path: &str, rel_path: &str) -> Result<(), String> {
    let root = Path::new(root_path);
    let safe_rel = validate_repo_rel_path(rel_path)?;
    let out = if has_head_commit(root) {
        run_git_safe(root, &["reset", "-q", "HEAD", "--", &safe_rel])?
    } else {
        run_git_safe(root, &["rm", "--cached", "-f", "--", &safe_rel])?
    };
    ensure_success(out, "git unstage")?;
    Ok(())
}

pub fn git_commit_staged_impl(root_path: &str, message: &str) -> Result<String, String> {
    let trimmed = message.trim();
    if trimmed.is_empty() {
        return Err("Commit message cannot be empty".to_string());
    }

    let root = Path::new(root_path);
    let out = run_git_safe(root, &["commit", "-m", trimmed])?;
    let stdout = ensure_success(out, "git commit")?;

    if let Ok(rev) = run_git_safe(root, &["rev-parse", "--short", "HEAD"]) {
        if rev.status.success() {
            let hash = String::from_utf8_lossy(&rev.stdout).trim().to_string();
            if !hash.is_empty() {
                return Ok(hash);
            }
        }
    }

    Ok(stdout.trim().to_string())
}

pub fn git_discard_file_impl(root_path: &str, rel_path: &str) -> Result<(), String> {
    let root = Path::new(root_path);
    let safe_rel = validate_repo_rel_path(rel_path)?;

    let status_out = run_git_safe(root, &["status", "--porcelain=v1", "-z", "--", &safe_rel])?;
    let status_ok = status_out.status.success();
    let is_untracked = status_ok
        && status_out
            .stdout
            .split(|b| *b == 0)
            .any(|rec| rec.len() >= 4 && rec[0] == b'?' && rec[1] == b'?');

    if is_untracked {
        let target = ensure_contained_file(root, &safe_rel)?;
        fs::remove_file(&target)
            .map_err(|e| format!("Failed to remove untracked file '{safe_rel}': {e}"))?;
        return Ok(());
    }

    let out = run_git_safe(root, &["checkout", "--", &safe_rel])?;
    ensure_success(out, "git checkout")?;
    Ok(())
}

pub fn git_init_repo_impl(root_path: &str) -> Result<bool, String> {
    let root = Path::new(root_path);
    if !root.exists() {
        return Err(format!("Directory does not exist: '{root_path}'"));
    }
    if !root.is_dir() {
        return Err(format!("Path is not a directory: '{root_path}'"));
    }
    let out = run_git_safe(root, &["init"])?;
    ensure_success(out, "git init")?;
    Ok(true)
}

#[tauri::command]
pub async fn git_init_repo(root_path: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || git_init_repo_impl(&root_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn git_list_changes(root_path: String) -> Result<GitChangesSummary, String> {
    tokio::task::spawn_blocking(move || git_list_changes_impl(&root_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn git_stage_file(root_path: String, rel_path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || git_stage_file_impl(&root_path, &rel_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn git_unstage_file(root_path: String, rel_path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || git_unstage_file_impl(&root_path, &rel_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn git_commit_staged(root_path: String, message: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || git_commit_staged_impl(&root_path, &message))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn git_discard_file(root_path: String, rel_path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || git_discard_file_impl(&root_path, &rel_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    struct TempDirGuard {
        path: PathBuf,
    }

    impl TempDirGuard {
        fn new(label: &str) -> Self {
            let path =
                std::env::temp_dir().join(format!("noven_git_actions_{label}_{}", Uuid::new_v4()));
            fs::create_dir_all(&path).expect("create temp dir");
            Self { path }
        }

        fn str_path(&self) -> String {
            self.path.to_string_lossy().into_owned()
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    fn init_temp_repo(label: &str) -> TempDirGuard {
        let guard = TempDirGuard::new(label);
        ensure_success(run_git_safe(&guard.path, &["init", "-b", "main"]).unwrap(), "init")
            .unwrap();
        ensure_success(
            run_git_safe(&guard.path, &["config", "user.name", "Noven Test"]).unwrap(),
            "config user.name",
        )
        .unwrap();
        ensure_success(
            run_git_safe(&guard.path, &["config", "user.email", "test@noven.local"]).unwrap(),
            "config user.email",
        )
        .unwrap();
        guard
    }

    #[test]
    fn test_build_git_command_strips_all_seven_git_env_vars() {
        let cmd = build_git_command(Path::new("."), &["status"]);
        let envs: Vec<(&str, Option<&std::ffi::OsStr>)> = cmd
            .get_envs()
            .filter_map(|(k, v)| k.to_str().map(|s| (s, v)))
            .collect();

        assert_eq!(INHERITED_GIT_ENV_VARS.len(), 7);
        for var in INHERITED_GIT_ENV_VARS {
            assert!(
                envs.iter().any(|(k, v)| k == var && v.is_none()),
                "expected {var} to be explicitly removed from child git command"
            );
        }

        let args: Vec<&str> = cmd.get_args().filter_map(|a| a.to_str()).collect();
        assert_eq!(&args[..4], &["-c", "safe.directory=*", "-C", "."]);
    }

    #[test]
    fn test_validate_repo_rel_path_guard() {
        assert_eq!(validate_repo_rel_path("src/main.rs").unwrap(), "src/main.rs");
        assert_eq!(validate_repo_rel_path("src\\lib.rs").unwrap(), "src/lib.rs");
        assert_eq!(validate_repo_rel_path("./docs/a.nvt").unwrap(), "docs/a.nvt");
        assert_eq!(validate_repo_rel_path("README.md").unwrap(), "README.md");

        let rejected = [
            "",
            "   ",
            ".",
            "./",
            "../secret.txt",
            "src/../../secret.txt",
            "/etc/passwd",
            "\\Windows\\System32\\cmd.exe",
            "C:/Windows/System32",
            "C:\\Windows\\System32",
            "c:relative.txt",
            "src/bad\0file.rs",
        ];
        for bad in rejected {
            assert!(
                validate_repo_rel_path(bad).is_err(),
                "expected path {bad:?} to be rejected"
            );
        }
    }

    #[test]
    fn test_list_changes_non_repo() {
        let dir = TempDirGuard::new("non_repo");
        let summary = git_list_changes_impl(&dir.str_path()).unwrap();
        assert!(!summary.is_repo);
        assert!(summary.branch.is_none());
        assert!(summary.staged.is_empty());
        assert!(summary.unstaged.is_empty());
        assert!(summary.untracked.is_empty());
    }

    #[test]
    fn test_stage_unstage_commit_lifecycle() {
        let repo = init_temp_repo("lifecycle");
        let file = repo.path.join("hello.txt");
        fs::write(&file, "v1\n").unwrap();

        // Untracked initially
        let s1 = git_list_changes_impl(&repo.str_path()).unwrap();
        assert!(s1.is_repo);
        assert_eq!(s1.branch.as_deref(), Some("main"));
        assert_eq!(s1.untracked.len(), 1);
        assert_eq!(s1.untracked[0].rel_path, "hello.txt");

        // Stage and unstage on unborn repo
        git_stage_file_impl(&repo.str_path(), "hello.txt").unwrap();
        let s2 = git_list_changes_impl(&repo.str_path()).unwrap();
        assert_eq!(s2.staged.len(), 1);
        assert!(s2.untracked.is_empty());

        git_unstage_file_impl(&repo.str_path(), "hello.txt").unwrap();
        let s3 = git_list_changes_impl(&repo.str_path()).unwrap();
        assert!(s3.staged.is_empty());
        assert_eq!(s3.untracked.len(), 1);

        // Reject blank commit message
        assert!(git_commit_staged_impl(&repo.str_path(), "   ").is_err());

        // Re-stage and commit
        git_stage_file_impl(&repo.str_path(), "hello.txt").unwrap();
        let hash = git_commit_staged_impl(&repo.str_path(), "feat: initial hello").unwrap();
        assert!(!hash.is_empty());

        let clean = git_list_changes_impl(&repo.str_path()).unwrap();
        assert!(clean.staged.is_empty());
        assert!(clean.unstaged.is_empty());
        assert!(clean.untracked.is_empty());

        // Modify committed file, stage, then unstage with HEAD present
        fs::write(&file, "v2\n").unwrap();
        git_stage_file_impl(&repo.str_path(), "hello.txt").unwrap();
        assert_eq!(git_list_changes_impl(&repo.str_path()).unwrap().staged.len(), 1);

        git_unstage_file_impl(&repo.str_path(), "hello.txt").unwrap();
        let after_unstage = git_list_changes_impl(&repo.str_path()).unwrap();
        assert!(after_unstage.staged.is_empty());
        assert_eq!(after_unstage.unstaged.len(), 1);
        assert_eq!(after_unstage.unstaged[0].rel_path, "hello.txt");

        let log_out =
            ensure_success(run_git_safe(&repo.path, &["log", "-1", "--pretty=%s"]).unwrap(), "log")
                .unwrap();
        assert_eq!(log_out.trim(), "feat: initial hello");
    }

    #[test]
    fn test_discard_safety_tracked_untracked_and_traversal() {
        let parent = TempDirGuard::new("discard_parent");
        let outside = parent.path.join("outside.txt");
        fs::write(&outside, "keep me\n").unwrap();

        let repo_dir = parent.path.join("repo");
        fs::create_dir_all(&repo_dir).unwrap();
        let repo_str = repo_dir.to_string_lossy().into_owned();
        ensure_success(run_git_safe(&repo_dir, &["init", "-b", "main"]).unwrap(), "init").unwrap();
        ensure_success(
            run_git_safe(&repo_dir, &["config", "user.name", "Noven Test"]).unwrap(),
            "user.name",
        )
        .unwrap();
        ensure_success(
            run_git_safe(&repo_dir, &["config", "user.email", "test@noven.local"]).unwrap(),
            "user.email",
        )
        .unwrap();

        let tracked = repo_dir.join("tracked.txt");
        fs::write(&tracked, "original\n").unwrap();
        git_stage_file_impl(&repo_str, "tracked.txt").unwrap();
        git_commit_staged_impl(&repo_str, "init tracked").unwrap();

        // 1. Tracked file modification is reverted
        fs::write(&tracked, "dirty\n").unwrap();
        git_discard_file_impl(&repo_str, "tracked.txt").unwrap();
        assert_eq!(
            fs::read_to_string(&tracked).unwrap().replace("\r\n", "\n"),
            "original\n"
        );

        // 2. Untracked file removal deletes only the targeted file
        let scratch1 = repo_dir.join("scratch1.txt");
        let scratch2 = repo_dir.join("scratch2.txt");
        fs::write(&scratch1, "remove me\n").unwrap();
        fs::write(&scratch2, "stay\n").unwrap();
        git_discard_file_impl(&repo_str, "scratch1.txt").unwrap();
        assert!(!scratch1.exists());
        assert!(scratch2.exists());

        // 3. Traversal outside repo is rejected and outside file stays untouched
        assert!(git_discard_file_impl(&repo_str, "../outside.txt").is_err());
        assert_eq!(fs::read_to_string(&outside).unwrap(), "keep me\n");
    }

    #[test]
    fn test_git_init_repo_creates_git_dir_and_is_detected() {
        let dir = TempDirGuard::new("init_repo");
        let root_str = dir.str_path();

        // Missing or non-directory paths fail cleanly.
        assert!(git_init_repo_impl(&dir.path.join("missing").to_string_lossy()).is_err());
        let file = dir.path.join("plain.txt");
        fs::write(&file, "hi").unwrap();
        assert!(git_init_repo_impl(&file.to_string_lossy()).is_err());

        let before = crate::fs_git::get_workspace_git_status_impl(&root_str).unwrap();
        assert!(!before.is_repo);

        let initialized = git_init_repo_impl(&root_str).unwrap();
        assert!(initialized);
        assert!(dir.path.join(".git").exists());

        let after = crate::fs_git::get_workspace_git_status_impl(&root_str).unwrap();
        assert!(after.is_repo);
    }
}

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub const NOVEN_PHOTO_BIN_ENV: &str = "NOVEN_PHOTO_BIN";

fn photo_binary_name() -> &'static str {
    if cfg!(windows) {
        "noven-photo.exe"
    } else {
        "noven-photo"
    }
}

fn is_existing_file(path: &Path) -> bool {
    path.exists() && path.is_file()
}

fn parse_env_override_path(raw: &OsStr) -> Option<PathBuf> {
    if let Some(s) = raw.to_str() {
        let trimmed = s.trim();
        if trimmed.is_empty() {
            return None;
        }
        return Some(PathBuf::from(trimmed));
    }
    if raw.is_empty() {
        return None;
    }
    Some(PathBuf::from(raw))
}

fn discover_noven_photo_binary_with(
    env_override: Option<&OsStr>,
    current_exe: Option<&Path>,
    path_var: Option<&OsStr>,
) -> Option<PathBuf> {
    // 1. NOVEN_PHOTO_BIN env var (if set & exists)
    if let Some(candidate) = env_override.and_then(parse_env_override_path) {
        if is_existing_file(&candidate) {
            return Some(candidate);
        }
    }

    let exe_name = photo_binary_name();

    // 2. Sibling of current executable
    if let Some(parent) = current_exe.and_then(Path::parent) {
        let sibling = parent.join(exe_name);
        if is_existing_file(&sibling) {
            return Some(sibling);
        }
    }

    // 3. Relative workspace paths (release first, then debug)
    let release_rel = PathBuf::from("target").join("release").join(exe_name);
    if is_existing_file(&release_rel) {
        return Some(release_rel);
    }
    let debug_rel = PathBuf::from("target").join("debug").join(exe_name);
    if is_existing_file(&debug_rel) {
        return Some(debug_rel);
    }

    // 4. PATH lookup
    if let Some(path_os) = path_var {
        for dir in std::env::split_paths(path_os) {
            if dir.as_os_str().is_empty() {
                continue;
            }
            let candidate = dir.join(exe_name);
            if is_existing_file(&candidate) {
                return Some(candidate);
            }
        }
    }

    None
}

/// Discovers the `noven-photo` executable in priority order:
/// 1. `NOVEN_PHOTO_BIN` environment variable (if set and exists)
/// 2. Sibling of the current executable (`noven-photo.exe` on Windows, `noven-photo` elsewhere)
/// 3. Relative workspace paths (`target/release/noven-photo[.exe]`, `target/debug/noven-photo[.exe]`)
/// 4. `PATH` lookup
pub fn discover_noven_photo_binary() -> Option<PathBuf> {
    let env_override = std::env::var_os(NOVEN_PHOTO_BIN_ENV);
    let current_exe = std::env::current_exe().ok();
    let path_var = std::env::var_os("PATH");

    discover_noven_photo_binary_with(
        env_override.as_deref(),
        current_exe.as_deref(),
        path_var.as_deref(),
    )
}

/// Builds CLI arguments for launching Noven Photo.
/// Blank or whitespace-only inputs are skipped.
pub fn build_photo_cli_args(
    file_path: Option<&str>,
    project_id: Option<&str>,
    new_size: Option<&str>,
) -> Vec<String> {
    let mut args = Vec::new();

    if let Some(file) = file_path.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--open".to_string());
        args.push(file.to_string());
    }
    if let Some(project) = project_id.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--project".to_string());
        args.push(project.to_string());
    }
    if let Some(size) = new_size.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--new".to_string());
        args.push(size.to_string());
    }

    args
}

/// Launches Noven Photo as a detached process and returns the resolved binary path.
#[tauri::command]
pub fn launch_noven_photo(
    file_path: Option<String>,
    project_id: Option<String>,
    new_size: Option<String>,
) -> Result<String, String> {
    let binary = discover_noven_photo_binary().ok_or_else(|| {
        "Nie znaleziono pliku wykonywalnego Noven Photo (noven-photo). Zbuduj aplikację Noven Photo (target/release lub target/debug), ustaw NOVEN_PHOTO_BIN albo dodaj ją do PATH."
            .to_string()
    })?;

    let args = build_photo_cli_args(
        file_path.as_deref(),
        project_id.as_deref(),
        new_size.as_deref(),
    );

    let mut command = Command::new(&binary);
    command
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }

    command.spawn().map_err(|e| {
        format!(
            "Nie udało się uruchomić Noven Photo ({}): {}",
            binary.display(),
            e
        )
    })?;

    Ok(binary.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::Mutex;
    use std::time::{SystemTime, UNIX_EPOCH};

    static ENV_MUTEX: Mutex<()> = Mutex::new(());

    struct EnvGuard {
        key: &'static str,
        previous: Option<std::ffi::OsString>,
    }

    impl EnvGuard {
        fn set(key: &'static str, value: &OsStr) -> Self {
            let previous = std::env::var_os(key);
            std::env::set_var(key, value);
            Self { key, previous }
        }

        fn remove(key: &'static str) -> Self {
            let previous = std::env::var_os(key);
            std::env::remove_var(key);
            Self { key, previous }
        }
    }

    impl Drop for EnvGuard {
        fn drop(&mut self) {
            if let Some(prev) = &self.previous {
                std::env::set_var(self.key, prev);
            } else {
                std::env::remove_var(self.key);
            }
        }
    }

    fn create_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "noven_photo_launcher_{}_{}_{}",
            label,
            std::process::id(),
            nanos
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    fn touch_file(path: &Path) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("create parent dirs");
        }
        fs::write(path, b"").expect("write dummy file");
    }

    #[test]
    fn build_args_empty_when_all_none() {
        assert!(build_photo_cli_args(None, None, None).is_empty());
    }

    #[test]
    fn build_args_skips_empty_and_whitespace() {
        assert!(build_photo_cli_args(Some(""), Some("   "), Some("\t\n")).is_empty());
    }

    #[test]
    fn build_args_single_flags() {
        assert_eq!(
            build_photo_cli_args(Some("assets/cover.png"), None, None),
            vec!["--open", "assets/cover.png"]
        );
        assert_eq!(
            build_photo_cli_args(None, Some("proj-42"), None),
            vec!["--project", "proj-42"]
        );
        assert_eq!(
            build_photo_cli_args(None, None, Some("1920x1080")),
            vec!["--new", "1920x1080"]
        );
    }

    #[test]
    fn build_args_all_flags_in_order_and_trimmed() {
        assert_eq!(
            build_photo_cli_args(
                Some("  C:\\img\\banner.webp  "),
                Some("  workspace-1 "),
                Some(" 1280x720 ")
            ),
            vec![
                "--open",
                r"C:\img\banner.webp",
                "--project",
                "workspace-1",
                "--new",
                "1280x720",
            ]
        );
    }

    #[test]
    fn build_args_partial_combinations() {
        assert_eq!(
            build_photo_cli_args(Some("pic.jpg"), Some("p1"), Some("   ")),
            vec!["--open", "pic.jpg", "--project", "p1"]
        );
        assert_eq!(
            build_photo_cli_args(Some(""), Some("p1"), Some("800x600")),
            vec!["--project", "p1", "--new", "800x600"]
        );
        assert_eq!(
            build_photo_cli_args(Some("a.png"), None, Some("64x64")),
            vec!["--open", "a.png", "--new", "64x64"]
        );
    }

    #[test]
    fn discover_prefers_env_override_when_file_exists() {
        let _lock = ENV_MUTEX.lock().expect("lock env mutex");
        let dir = create_temp_dir("env_override");
        let override_bin = dir.join("custom-photo.exe");
        touch_file(&override_bin);

        let _guard = EnvGuard::set(NOVEN_PHOTO_BIN_ENV, override_bin.as_os_str());
        let found = discover_noven_photo_binary();
        assert_eq!(found, Some(override_bin));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn discover_ignores_nonexistent_and_blank_env_override() {
        let dir = create_temp_dir("env_fallback");
        let current_exe = dir.join("app.exe");
        let sibling_bin = dir.join(photo_binary_name());
        touch_file(&current_exe);
        touch_file(&sibling_bin);

        let missing = dir.join("does-not-exist.exe");
        let found_after_missing = discover_noven_photo_binary_with(
            Some(missing.as_os_str()),
            Some(&current_exe),
            None,
        );
        assert_eq!(found_after_missing, Some(sibling_bin.clone()));

        let found_after_blank =
            discover_noven_photo_binary_with(Some(OsStr::new("   ")), Some(&current_exe), None);
        assert_eq!(found_after_blank, Some(sibling_bin));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn discover_falls_back_to_path_when_no_env_or_sibling() {
        let dir = create_temp_dir("path_fallback");
        let path_bin_dir = dir.join("bin");
        let path_bin = path_bin_dir.join(photo_binary_name());
        touch_file(&path_bin);

        let nonexistent_exe = dir.join("other").join("app.exe");
        let found = discover_noven_photo_binary_with(
            None,
            Some(&nonexistent_exe),
            Some(path_bin_dir.as_os_str()),
        );

        let release_rel = PathBuf::from("target").join("release").join(photo_binary_name());
        let debug_rel = PathBuf::from("target").join("debug").join(photo_binary_name());
        if release_rel.is_file() {
            assert_eq!(found, Some(release_rel));
        } else if debug_rel.is_file() {
            assert_eq!(found, Some(debug_rel));
        } else {
            assert_eq!(found, Some(path_bin));
        }

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn discover_returns_none_with_missing_env_when_uninstalled() {
        let _lock = ENV_MUTEX.lock().expect("lock env mutex");
        let _guard = EnvGuard::remove(NOVEN_PHOTO_BIN_ENV);
        let dir = create_temp_dir("none");
        let missing_exe = dir.join("app.exe");
        let empty_bin = dir.join("empty");
        fs::create_dir_all(&empty_bin).expect("create empty dir");

        let found = discover_noven_photo_binary_with(
            None,
            Some(&missing_exe),
            Some(empty_bin.as_os_str()),
        );
        let release_rel = PathBuf::from("target").join("release").join(photo_binary_name());
        let debug_rel = PathBuf::from("target").join("debug").join(photo_binary_name());
        if !release_rel.is_file() && !debug_rel.is_file() {
            assert_eq!(found, None);
        }

        let _ = fs::remove_dir_all(&dir);
    }
}

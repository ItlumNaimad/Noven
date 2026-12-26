use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

const EDITABLE_PHOTO_EXTENSIONS: &[&str] = &[
    "png", "webp", "jpg", "jpeg", "ico", "bmp", "nvphoto",
];

fn noven_photo_exe_name() -> &'static str {
    if cfg!(windows) {
        "noven-photo.exe"
    } else {
        "noven-photo"
    }
}

/// Returns `true` if `path` has a supported raster or Noven Photo extension (case-insensitive).
pub fn is_editable_photo_file(path: &str) -> bool {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return false;
    }

    Path::new(trimmed)
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| EDITABLE_PHOTO_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Builds candidate paths for discovering the `noven-photo` binary in priority order:
/// 1. `NOVEN_PHOTO_BIN` environment override
/// 2. Sibling executable in the same directory as `current_exe`
/// 3. Relative workspace dev/release paths (`target/release/...`, `target/debug/...`)
///    and monorepo `target/` ancestors derived from `current_exe`
pub(crate) fn resolve_noven_photo_binary_candidates(
    env_override: Option<&Path>,
    current_exe: Option<&Path>,
) -> Vec<PathBuf> {
    let exe_name = noven_photo_exe_name();
    let mut candidates: Vec<PathBuf> = Vec::new();
    let mut seen: HashSet<PathBuf> = HashSet::new();

    let mut push_unique = |path: PathBuf| {
        if seen.insert(path.clone()) {
            candidates.push(path);
        }
    };

    // 1. NOVEN_PHOTO_BIN override
    if let Some(path) = env_override {
        if !path.as_os_str().is_empty() && !path.to_string_lossy().trim().is_empty() {
            push_unique(path.to_path_buf());
        }
    }

    // 2. Sibling binary in same directory as current_exe
    if let Some(exe) = current_exe {
        if let Some(parent) = exe.parent() {
            push_unique(parent.join(exe_name));
        }
    }

    // 3. Relative workspace dev/release paths
    for profile in ["release", "debug"] {
        push_unique(PathBuf::from("target").join(profile).join(exe_name));
    }

    // Also inspect monorepo `target/` ancestors relative to current_exe (mirrors bridge.rs)
    if let Some(exe) = current_exe {
        let mut target_dirs: Vec<PathBuf> = Vec::new();
        for ancestor in exe.ancestors().skip(1).take(7) {
            if ancestor
                .file_name()
                .is_some_and(|n| n.eq_ignore_ascii_case("target"))
            {
                target_dirs.push(ancestor.to_path_buf());
            } else {
                let nested_target = ancestor.join("target");
                if nested_target.is_dir() {
                    target_dirs.push(nested_target);
                }
            }
        }
        for target_dir in target_dirs {
            for profile in ["release", "debug"] {
                push_unique(target_dir.join(profile).join(exe_name));
            }
        }
    }

    candidates
}

/// Discovers the `noven-photo` executable in priority order:
/// 1. `NOVEN_PHOTO_BIN` env var (if set & exists)
/// 2. Sibling of the current executable (`noven-photo.exe` on Windows, `noven-photo` elsewhere)
/// 3. Relative workspace dev/release path (`target/release/...`, `target/debug/...`)
/// 4. `PATH` lookup
pub fn discover_noven_photo_binary() -> Option<PathBuf> {
    let env_override = std::env::var_os("NOVEN_PHOTO_BIN").map(PathBuf::from);
    let current_exe = std::env::current_exe().ok();

    let candidates =
        resolve_noven_photo_binary_candidates(env_override.as_deref(), current_exe.as_deref());
    if let Some(found) = candidates.into_iter().find(|p| p.is_file()) {
        return Some(found);
    }

    if let Ok(path_var) = std::env::var("PATH") {
        let exe_name = noven_photo_exe_name();
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(exe_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    None
}

/// Builds CLI launch arguments for Noven Photo (`["--open", file, "--project", pid]`).
/// Empty or whitespace-only values are omitted.
pub fn build_photo_launch_args(file_path: Option<&str>, project_id: Option<&str>) -> Vec<String> {
    let mut args = Vec::new();
    if let Some(file) = file_path.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--open".to_string());
        args.push(file.to_string());
    }
    if let Some(pid) = project_id.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--project".to_string());
        args.push(pid.to_string());
    }
    args
}

/// Spawns Noven Photo as a detached process and returns the resolved binary path.
#[tauri::command]
pub fn launch_noven_photo(
    file_path: Option<String>,
    project_id: Option<String>,
) -> Result<String, String> {
    let bin_path = discover_noven_photo_binary().ok_or_else(|| {
        format!(
            "Nie znaleziono pliku wykonywalnego Noven Photo ({}). Ustaw NOVEN_PHOTO_BIN lub zainstaluj Noven Photo obok Noven IDE.",
            noven_photo_exe_name()
        )
    })?;

    let args = build_photo_launch_args(file_path.as_deref(), project_id.as_deref());

    Command::new(&bin_path)
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| {
            format!(
                "Nie udało się uruchomić Noven Photo ({}): {e}",
                bin_path.display()
            )
        })?;

    Ok(bin_path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "noven_photo_bridge_{label}_{}_{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).expect("create temp test dir");
        dir
    }

    #[test]
    fn is_editable_photo_file_matches_supported_extensions() {
        assert!(is_editable_photo_file("sprite.png"));
        assert!(is_editable_photo_file("assets/banner.webp"));
        assert!(is_editable_photo_file("photo.jpg"));
        assert!(is_editable_photo_file("photo.jpeg"));
        assert!(is_editable_photo_file("app.ico"));
        assert!(is_editable_photo_file("texture.bmp"));
        assert!(is_editable_photo_file("scene.nvphoto"));
    }

    #[test]
    fn is_editable_photo_file_is_case_insensitive_and_trims() {
        assert!(is_editable_photo_file("HERO.PNG"));
        assert!(is_editable_photo_file("ui/Card.NvPhoto"));
        assert!(is_editable_photo_file("  icon.JpEg  "));
        assert!(is_editable_photo_file(r"C:\project\assets\logo.ICO"));
    }

    #[test]
    fn is_editable_photo_file_rejects_unsupported_and_missing_extensions() {
        assert!(!is_editable_photo_file("src/main.rs"));
        assert!(!is_editable_photo_file("README.md"));
        assert!(!is_editable_photo_file("archive.png.bak"));
        assert!(!is_editable_photo_file("Makefile"));
        assert!(!is_editable_photo_file(".png"));
        assert!(!is_editable_photo_file(""));
        assert!(!is_editable_photo_file("   "));
    }

    #[test]
    fn build_photo_launch_args_formats_combinations_cleanly() {
        assert_eq!(
            build_photo_launch_args(Some("assets/logo.png"), Some("proj-1")),
            vec!["--open", "assets/logo.png", "--project", "proj-1"]
        );
        assert_eq!(
            build_photo_launch_args(Some("  assets/hero.nvphoto  "), None),
            vec!["--open", "assets/hero.nvphoto"]
        );
        assert_eq!(
            build_photo_launch_args(None, Some("  proj-2  ")),
            vec!["--project", "proj-2"]
        );
        assert_eq!(
            build_photo_launch_args(Some("   "), Some("")),
            Vec::<String>::new()
        );
        assert_eq!(build_photo_launch_args(None, None), Vec::<String>::new());
    }

    #[test]
    fn discover_noven_photo_binary_respects_env_override() {
        let dir = make_temp_dir("env_override");
        let fake_bin = dir.join(noven_photo_exe_name());
        fs::write(&fake_bin, b"fake").expect("write fake binary");

        let prev = std::env::var_os("NOVEN_PHOTO_BIN");
        std::env::set_var("NOVEN_PHOTO_BIN", &fake_bin);

        let discovered = discover_noven_photo_binary();

        match prev {
            Some(v) => std::env::set_var("NOVEN_PHOTO_BIN", v),
            None => std::env::remove_var("NOVEN_PHOTO_BIN"),
        }
        let _ = fs::remove_dir_all(&dir);

        assert_eq!(discovered.as_deref(), Some(fake_bin.as_path()));
    }

    #[test]
    fn resolve_noven_photo_binary_candidates_orders_priority_correctly() {
        let exe_name = noven_photo_exe_name();
        let override_bin = PathBuf::from("/custom/bin").join(exe_name);
        let current_exe = PathBuf::from("/workspace/target/debug/noven-ide");
        let candidates = resolve_noven_photo_binary_candidates(
            Some(&override_bin),
            Some(&current_exe),
        );

        let expected_sibling = PathBuf::from("/workspace/target/debug").join(exe_name);
        let expected_rel_release = PathBuf::from("target").join("release").join(exe_name);
        let expected_rel_debug = PathBuf::from("target").join("debug").join(exe_name);

        let idx_override = candidates.iter().position(|p| p == &override_bin).unwrap();
        let idx_sibling = candidates.iter().position(|p| p == &expected_sibling).unwrap();
        let idx_rel_release = candidates
            .iter()
            .position(|p| p == &expected_rel_release)
            .unwrap();
        let idx_rel_debug = candidates
            .iter()
            .position(|p| p == &expected_rel_debug)
            .unwrap();

        assert!(idx_override < idx_sibling);
        assert!(idx_sibling < idx_rel_release);
        assert!(idx_rel_release < idx_rel_debug);
    }
}

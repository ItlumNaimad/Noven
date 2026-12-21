use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LaunchContext {
    pub project_id: Option<String>,
    pub lite_path: Option<String>,
    pub workspace_path: Option<String>,
    /// `"welcome" | "lite" | "full"`
    pub initial_mode: String,
}

impl Default for LaunchContext {
    fn default() -> Self {
        Self {
            project_id: None,
            lite_path: None,
            workspace_path: None,
            initial_mode: "welcome".to_string(),
        }
    }
}

fn is_executable_arg0(arg: &str) -> bool {
    if let Ok(exe) = std::env::current_exe() {
        if exe == Path::new(arg) {
            return true;
        }
    }
    let file_name = Path::new(arg)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(arg)
        .to_ascii_lowercase();
    matches!(
        file_name.as_str(),
        "noven-ide" | "noven-ide.exe" | "noven_ide" | "noven_ide.exe" | "noven ide" | "noven ide.exe"
    )
}

fn classify_positional_path(raw: &str, lite_path: &mut Option<String>, workspace_path: &mut Option<String>) {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return;
    }
    let path = Path::new(trimmed);
    let treat_as_dir = if path.is_dir() {
        true
    } else if path.is_file() {
        false
    } else {
        path.extension().is_none()
    };

    if treat_as_dir {
        if workspace_path.is_none() {
            *workspace_path = Some(trimmed.to_string());
        }
    } else if lite_path.is_none() {
        *lite_path = Some(trimmed.to_string());
    }
}

pub fn parse_cli_args(args: &[String]) -> LaunchContext {
    let mut project_id: Option<String> = None;
    let mut lite_path: Option<String> = None;
    let mut workspace_path: Option<String> = None;

    let mut i = 0usize;
    if let Some(first) = args.first() {
        if !first.starts_with('-') && is_executable_arg0(first) {
            i = 1;
        }
    }

    let mut positional_only = false;

    while i < args.len() {
        let arg = args[i].trim();
        if arg.is_empty() {
            i += 1;
            continue;
        }

        if !positional_only && arg == "--" {
            positional_only = true;
            i += 1;
            continue;
        }

        if !positional_only {
            if let Some(val) = arg.strip_prefix("--project=") {
                let cleaned = val.trim();
                if !cleaned.is_empty() {
                    project_id = Some(cleaned.to_string());
                }
                i += 1;
                continue;
            }
            if arg == "--project" || arg == "-p" {
                if let Some(next) = args.get(i + 1) {
                    let cleaned = next.trim();
                    if !cleaned.is_empty() && !cleaned.starts_with('-') {
                        project_id = Some(cleaned.to_string());
                        i += 2;
                        continue;
                    }
                }
                i += 1;
                continue;
            }

            if let Some(val) = arg.strip_prefix("--lite=") {
                let cleaned = val.trim();
                if !cleaned.is_empty() {
                    lite_path = Some(cleaned.to_string());
                }
                i += 1;
                continue;
            }
            if arg == "--lite" || arg == "-l" {
                if let Some(next) = args.get(i + 1) {
                    let cleaned = next.trim();
                    if !cleaned.is_empty() && !cleaned.starts_with('-') {
                        lite_path = Some(cleaned.to_string());
                        i += 2;
                        continue;
                    }
                }
                i += 1;
                continue;
            }

            if let Some(val) = arg.strip_prefix("--workspace=") {
                let cleaned = val.trim();
                if !cleaned.is_empty() {
                    workspace_path = Some(cleaned.to_string());
                }
                i += 1;
                continue;
            }
            if arg == "--workspace" || arg == "-w" {
                if let Some(next) = args.get(i + 1) {
                    let cleaned = next.trim();
                    if !cleaned.is_empty() && !cleaned.starts_with('-') {
                        workspace_path = Some(cleaned.to_string());
                        i += 2;
                        continue;
                    }
                }
                i += 1;
                continue;
            }

            // Ignore unknown flags (e.g. macOS -psn_*, --minimized, --inspect)
            if arg.starts_with('-') {
                i += 1;
                continue;
            }
        }

        classify_positional_path(arg, &mut lite_path, &mut workspace_path);
        i += 1;
    }

    // Precedence: --lite (even when combined with --project) opens in "lite"
    // while preserving project_id for 1-click Expand to Full IDE.
    let initial_mode = if lite_path.is_some() {
        "lite".to_string()
    } else if project_id.is_some() || workspace_path.is_some() {
        "full".to_string()
    } else {
        "welcome".to_string()
    };

    LaunchContext {
        project_id,
        lite_path,
        workspace_path,
        initial_mode,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn vec_s(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn test_empty_and_exe_only_launch_welcome() {
        assert_eq!(parse_cli_args(&[]), LaunchContext::default());
        assert_eq!(
            parse_cli_args(&vec_s(&["noven-ide"])),
            LaunchContext::default()
        );
        assert_eq!(
            parse_cli_args(&vec_s(&["C:\\Apps\\noven-ide.exe"])),
            LaunchContext::default()
        );
    }

    #[test]
    fn test_project_flag_variants_launch_full() {
        let ctx1 = parse_cli_args(&vec_s(&["noven-ide", "--project", "proj-123"]));
        assert_eq!(ctx1.project_id.as_deref(), Some("proj-123"));
        assert_eq!(ctx1.lite_path, None);
        assert_eq!(ctx1.initial_mode, "full");

        let ctx2 = parse_cli_args(&vec_s(&["--project=proj-456"]));
        assert_eq!(ctx2.project_id.as_deref(), Some("proj-456"));
        assert_eq!(ctx2.initial_mode, "full");
    }

    #[test]
    fn test_lite_flag_variants_launch_lite() {
        let ctx1 = parse_cli_args(&vec_s(&["noven-ide", "--lite", "notes/arch.nvt"]));
        assert_eq!(ctx1.lite_path.as_deref(), Some("notes/arch.nvt"));
        assert_eq!(ctx1.project_id, None);
        assert_eq!(ctx1.initial_mode, "lite");

        let ctx2 = parse_cli_args(&vec_s(&["--lite=README.md"]));
        assert_eq!(ctx2.lite_path.as_deref(), Some("README.md"));
        assert_eq!(ctx2.initial_mode, "lite");
    }

    #[test]
    fn test_combined_project_and_lite_preserves_both_and_prefers_lite_mode() {
        let ctx = parse_cli_args(&vec_s(&[
            "noven-ide.exe",
            "--project",
            "proj-uuid-99",
            "--lite",
            "C:\\Vault\\spec.nvt",
        ]));
        assert_eq!(ctx.initial_mode, "lite");
        assert_eq!(ctx.project_id.as_deref(), Some("proj-uuid-99"));
        assert_eq!(ctx.lite_path.as_deref(), Some("C:\\Vault\\spec.nvt"));

        let ctx_rev = parse_cli_args(&vec_s(&[
            "--lite=docs/plan.nvt",
            "--project=proj-uuid-77",
        ]));
        assert_eq!(ctx_rev.initial_mode, "lite");
        assert_eq!(ctx_rev.project_id.as_deref(), Some("proj-uuid-77"));
        assert_eq!(ctx_rev.lite_path.as_deref(), Some("docs/plan.nvt"));
    }

    #[test]
    fn test_positional_file_and_dir_classification() {
        let temp_dir = std::env::temp_dir().join(format!(
            "noven_cli_test_{}_{}",
            std::process::id(),
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&temp_dir).unwrap();
        let extensionless_file = temp_dir.join("Makefile");
        fs::write(&extensionless_file, "all:\n\techo hi\n").unwrap();

        let dir_ctx = parse_cli_args(&vec_s(&[
            "noven-ide",
            &temp_dir.to_string_lossy(),
        ]));
        assert_eq!(dir_ctx.initial_mode, "full");
        assert_eq!(
            dir_ctx.workspace_path.as_deref(),
            Some(temp_dir.to_string_lossy().as_ref())
        );
        assert_eq!(dir_ctx.lite_path, None);

        let file_ctx = parse_cli_args(&vec_s(&[
            "noven-ide",
            &extensionless_file.to_string_lossy(),
        ]));
        assert_eq!(file_ctx.initial_mode, "lite");
        assert_eq!(
            file_ctx.lite_path.as_deref(),
            Some(extensionless_file.to_string_lossy().as_ref())
        );
        assert_eq!(file_ctx.workspace_path, None);

        let nonexist_nvt = parse_cli_args(&vec_s(&["notes/draft.nvt"]));
        assert_eq!(nonexist_nvt.initial_mode, "lite");
        assert_eq!(nonexist_nvt.lite_path.as_deref(), Some("notes/draft.nvt"));

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_minimized_flag_combinations_and_missing_value_safety() {
        // Standalone --minimized stays on welcome mode without crashing
        let min_only = parse_cli_args(&vec_s(&["noven-ide.exe", "--minimized"]));
        assert_eq!(min_only, LaunchContext::default());

        // --minimized combined with --project preserves project_id and opens full mode
        let min_proj = parse_cli_args(&vec_s(&[
            "noven-ide.exe",
            "--minimized",
            "--project",
            "proj-alpha",
        ]));
        assert_eq!(min_proj.initial_mode, "full");
        assert_eq!(min_proj.project_id.as_deref(), Some("proj-alpha"));

        // --project followed directly by --minimized must NOT swallow --minimized as project_id
        let missing_proj_val = parse_cli_args(&vec_s(&[
            "noven-ide.exe",
            "--project",
            "--minimized",
            "--lite",
            "docs/spec.nvt",
        ]));
        assert_eq!(missing_proj_val.project_id, None);
        assert_eq!(missing_proj_val.lite_path.as_deref(), Some("docs/spec.nvt"));
        assert_eq!(missing_proj_val.initial_mode, "lite");

        // All three flags together preserve project_id, lite_path, and prefer lite mode
        let combo = parse_cli_args(&vec_s(&[
            "noven-ide",
            "--project=proj-9",
            "--minimized",
            "--lite=docs/arch.nvt",
            "--workspace=C:/Repo/Noven",
        ]));
        assert_eq!(combo.initial_mode, "lite");
        assert_eq!(combo.project_id.as_deref(), Some("proj-9"));
        assert_eq!(combo.lite_path.as_deref(), Some("docs/arch.nvt"));
        assert_eq!(combo.workspace_path.as_deref(), Some("C:/Repo/Noven"));
    }
}

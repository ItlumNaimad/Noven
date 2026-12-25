use crate::db::connection::Database;
use crate::db::models::Project;
use crate::db::{columns, projects};
use crate::events::{EventBus, Source};
use crate::services::ProjectService;
use tauri::State;

#[tauri::command]
pub fn create_project(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    name: String,
    short_desc: String,
    cover_image: Option<String>,
    project_dir: Option<String>,
) -> Result<Project, String> {
    let project = Project {
        id: crate::utils::id::generate_uuid(),
        name,
        short_desc,
        icon_path: None,
        color: "#6366f1".to_string(),
        detailed_doc: None,
        has_sprints: false,
        created_at: chrono::Utc::now().to_rfc3339(),
        updated_at: chrono::Utc::now().to_rfc3339(),
        last_opened_at: None,
        sort_order: 0,
        is_archived: false,
        cover_image,
        project_dir,
        target_date: None,
    };

    ProjectService::create_project(&db, &event_bus, project.clone(), Source::Ui)
        .map_err(|e| e.to_string())?;
    columns::create_default_columns(&db, &project.id).map_err(|e| e.to_string())?;

    Ok(project)
}

#[tauri::command]
pub fn list_projects(db: State<'_, Database>) -> Result<Vec<Project>, String> {
    ProjectService::list_projects(&db).map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn update_project(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    id: String,
    name: String,
    short_desc: String,
    color: String,
    cover_image: Option<String>,
    project_dir: Option<String>,
) -> Result<(), String> {
    let mut proj = ProjectService::get_project(&db, &id).map_err(|e| e.to_string())?;
    proj.name = name;
    proj.short_desc = short_desc;
    proj.color = color;
    proj.cover_image = cover_image;
    proj.project_dir = project_dir;
    ProjectService::update_project(&db, &event_bus, proj, Source::Ui)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_project_dir(
    db: State<'_, Database>,
    id: String,
    project_dir: Option<String>,
) -> Result<(), String> {
    projects::set_project_dir(&db, &id, project_dir.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_folder_in_explorer(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn delete_project(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    id: String,
) -> Result<(), String> {
    ProjectService::delete_project(&db, &event_bus, &id, Source::Ui).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn pick_directory() -> Result<Option<String>, String> {
    let folder = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Wybierz katalog projektu Noven")
            .pick_folder()
    })
    .await
    .map_err(|e| e.to_string())?;

    Ok(folder.map(|p| p.to_string_lossy().to_string()))
}

use std::path::{Path, PathBuf};

fn push_unique_path(candidates: &mut Vec<PathBuf>, path: PathBuf) {
    if !candidates.contains(&path) {
        candidates.push(path);
    }
}

fn resolve_noven_ide_binary_candidates(
    env_override: Option<&str>,
    current_exe: Option<&Path>,
    local_app_data: Option<&str>,
    program_files: Option<&str>,
) -> Vec<PathBuf> {
    let exe_name = if cfg!(windows) {
        "noven-ide.exe"
    } else {
        "noven-ide"
    };
    let mut candidates: Vec<PathBuf> = Vec::new();

    // 1. Jawne nadpisanie przez zmienną środowiskową NOVEN_IDE_BIN
    if let Some(override_bin) = env_override.map(str::trim).filter(|s| !s.is_empty()) {
        push_unique_path(&mut candidates, PathBuf::from(override_bin));
    }

    if let Some(parent) = current_exe.and_then(Path::parent) {
        // 2. Binarny plik obok bieżącego pliku wykonywalnego (np. ta sama paczka / target/debug)
        push_unique_path(&mut candidates, parent.join(exe_name));
        #[cfg(windows)]
        push_unique_path(&mut candidates, parent.join("Noven IDE.exe"));

        // 3. Monorepo target/release oraz target/debug (najpierw release, potem debug)
        //    zarówno obok current_exe (target/), jak i w katalogach nadrzędnych workspace'u.
        for ancestor in parent.ancestors().filter(|p| p.parent().is_some()) {
            let target_dir = ancestor.join("target");
            push_unique_path(&mut candidates, target_dir.join("release").join(exe_name));
            push_unique_path(&mut candidates, target_dir.join("debug").join(exe_name));
        }
    }

    // 4. Standardowe katalogi instalacyjne dla bieżącego systemu
    #[cfg(windows)]
    {
        if let Some(local_dir) = local_app_data.map(str::trim).filter(|s| !s.is_empty()) {
            let install_dir = PathBuf::from(local_dir).join("Programs").join("Noven IDE");
            push_unique_path(&mut candidates, install_dir.join("noven-ide.exe"));
            push_unique_path(&mut candidates, install_dir.join("Noven IDE.exe"));
        }
        if let Some(pf_dir) = program_files.map(str::trim).filter(|s| !s.is_empty()) {
            let install_dir = PathBuf::from(pf_dir).join("Noven IDE");
            push_unique_path(&mut candidates, install_dir.join("noven-ide.exe"));
            push_unique_path(&mut candidates, install_dir.join("Noven IDE.exe"));
        }
        let default_pf = PathBuf::from(r"C:\Program Files").join("Noven IDE");
        push_unique_path(&mut candidates, default_pf.join("noven-ide.exe"));
        push_unique_path(&mut candidates, default_pf.join("Noven IDE.exe"));
    }

    #[cfg(not(windows))]
    {
        let _ = (local_app_data, program_files);
        push_unique_path(&mut candidates, PathBuf::from("/usr/local/bin/noven-ide"));
        push_unique_path(&mut candidates, PathBuf::from("/usr/bin/noven-ide"));
    }

    // 5. Fallback do PATH
    push_unique_path(&mut candidates, PathBuf::from(exe_name));

    candidates
}

#[tauri::command]
pub fn launch_noven_ide(
    project_id: Option<String>,
    lite_path: Option<String>,
) -> Result<(), String> {
    use std::process::Command;

    let mut args: Vec<String> = Vec::new();
    if let Some(pid) = project_id.filter(|s| !s.trim().is_empty()) {
        args.push("--project".to_string());
        args.push(pid);
    }
    if let Some(path) = lite_path.filter(|s| !s.trim().is_empty()) {
        args.push("--lite".to_string());
        args.push(path);
    }

    let env_override = std::env::var("NOVEN_IDE_BIN").ok();
    let current_exe = std::env::current_exe().ok();
    let local_app_data = std::env::var("LOCALAPPDATA").ok();
    let program_files = std::env::var("ProgramFiles").ok();

    let candidates = resolve_noven_ide_binary_candidates(
        env_override.as_deref(),
        current_exe.as_deref(),
        local_app_data.as_deref(),
        program_files.as_deref(),
    );

    let mut searched: Vec<String> = Vec::new();
    for bin in candidates {
        let is_path_fallback = !bin.is_absolute() && bin.components().count() == 1;
        if bin.is_absolute() && !bin.exists() {
            searched.push(bin.display().to_string());
            continue;
        }
        searched.push(if is_path_fallback {
            format!("{} (PATH)", bin.display())
        } else {
            bin.display().to_string()
        });
        if let Ok(_child) = Command::new(&bin).args(&args).spawn() {
            return Ok(());
        }
    }

    Err(format!(
        "Nie znaleziono pliku wykonywalnego Noven IDE (noven-ide). Upewnij się, że aplikacja Noven IDE jest zbudowana, ustaw NOVEN_IDE_BIN lub dodaj ją do PATH. Sprawdzone lokalizacje:\n- {}",
        searched.join("\n- ")
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn noven_ide_env_override_has_highest_priority() {
        let override_path = if cfg!(windows) {
            r"D:\custom\my-noven-ide.exe"
        } else {
            "/opt/custom/my-noven-ide"
        };
        let current_exe = if cfg!(windows) {
            Path::new(r"C:\repo\target\debug\app.exe")
        } else {
            Path::new("/repo/target/debug/app")
        };

        let candidates = resolve_noven_ide_binary_candidates(
            Some(override_path),
            Some(current_exe),
            Some(r"C:\Users\dev\AppData\Local"),
            Some(r"C:\Program Files"),
        );

        assert_eq!(candidates.first(), Some(&PathBuf::from(override_path)));
    }

    #[test]
    fn noven_ide_blank_env_override_is_ignored() {
        let current_exe = if cfg!(windows) {
            Path::new(r"C:\apps\noven\app.exe")
        } else {
            Path::new("/opt/noven/app")
        };
        let expected_first = if cfg!(windows) {
            PathBuf::from(r"C:\apps\noven\noven-ide.exe")
        } else {
            PathBuf::from("/opt/noven/noven-ide")
        };

        let candidates =
            resolve_noven_ide_binary_candidates(Some("   "), Some(current_exe), None, None);

        assert_eq!(candidates.first(), Some(&expected_first));
    }

    #[test]
    fn noven_ide_discovers_sibling_binaries_before_monorepo_and_install_dirs() {
        let current_exe = if cfg!(windows) {
            Path::new(r"C:\repo\dist\app.exe")
        } else {
            Path::new("/repo/dist/app")
        };

        let candidates = resolve_noven_ide_binary_candidates(
            None,
            Some(current_exe),
            Some(r"C:\Users\dev\AppData\Local"),
            Some(r"C:\Program Files"),
        );

        #[cfg(windows)]
        {
            assert_eq!(
                candidates[0],
                PathBuf::from(r"C:\repo\dist\noven-ide.exe")
            );
            assert_eq!(
                candidates[1],
                PathBuf::from(r"C:\repo\dist\Noven IDE.exe")
            );
            let release_idx = candidates
                .iter()
                .position(|p| p == &PathBuf::from(r"C:\repo\target\release\noven-ide.exe"))
                .expect("expected monorepo target/release candidate");
            assert!(release_idx > 1);
        }

        #[cfg(not(windows))]
        {
            assert_eq!(candidates[0], PathBuf::from("/repo/dist/noven-ide"));
        }
    }

    #[test]
    fn noven_ide_prefers_target_release_before_target_debug() {
        let current_exe = if cfg!(windows) {
            Path::new(r"C:\repo\apps\noven-app\bin\app.exe")
        } else {
            Path::new("/repo/apps/noven-app/bin/app")
        };

        let candidates = resolve_noven_ide_binary_candidates(None, Some(current_exe), None, None);

        let (sib_rel, sib_dbg, root_rel, root_dbg) = if cfg!(windows) {
            (
                PathBuf::from(r"C:\repo\apps\noven-app\bin\target\release\noven-ide.exe"),
                PathBuf::from(r"C:\repo\apps\noven-app\bin\target\debug\noven-ide.exe"),
                PathBuf::from(r"C:\repo\target\release\noven-ide.exe"),
                PathBuf::from(r"C:\repo\target\debug\noven-ide.exe"),
            )
        } else {
            (
                PathBuf::from("/repo/apps/noven-app/bin/target/release/noven-ide"),
                PathBuf::from("/repo/apps/noven-app/bin/target/debug/noven-ide"),
                PathBuf::from("/repo/target/release/noven-ide"),
                PathBuf::from("/repo/target/debug/noven-ide"),
            )
        };

        let pos = |target: &PathBuf| {
            candidates
                .iter()
                .position(|p| p == target)
                .unwrap_or_else(|| panic!("missing candidate: {}", target.display()))
        };

        assert!(pos(&sib_rel) < pos(&sib_dbg));
        assert!(pos(&root_rel) < pos(&root_dbg));
    }

    #[cfg(windows)]
    #[test]
    fn noven_ide_includes_standard_windows_install_dirs_and_path_fallback() {
        let candidates = resolve_noven_ide_binary_candidates(
            None,
            None,
            Some(r"C:\Users\dev\AppData\Local"),
            Some(r"C:\Program Files"),
        );

        let expected = vec![
            PathBuf::from(r"C:\Users\dev\AppData\Local\Programs\Noven IDE\noven-ide.exe"),
            PathBuf::from(r"C:\Users\dev\AppData\Local\Programs\Noven IDE\Noven IDE.exe"),
            PathBuf::from(r"C:\Program Files\Noven IDE\noven-ide.exe"),
            PathBuf::from(r"C:\Program Files\Noven IDE\Noven IDE.exe"),
            PathBuf::from("noven-ide.exe"),
        ];

        assert_eq!(candidates, expected);
    }

    #[cfg(windows)]
    #[test]
    fn noven_ide_defaults_to_c_program_files_when_env_missing() {
        let candidates = resolve_noven_ide_binary_candidates(None, None, None, None);

        assert_eq!(
            candidates,
            vec![
                PathBuf::from(r"C:\Program Files\Noven IDE\noven-ide.exe"),
                PathBuf::from(r"C:\Program Files\Noven IDE\Noven IDE.exe"),
                PathBuf::from("noven-ide.exe"),
            ]
        );
    }
}

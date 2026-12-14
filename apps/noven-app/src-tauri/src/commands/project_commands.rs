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

#[tauri::command]
pub fn launch_noven_ide(
    project_id: Option<String>,
    lite_path: Option<String>,
) -> Result<(), String> {
    use std::path::PathBuf;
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

    let exe_name = if cfg!(windows) { "noven-ide.exe" } else { "noven-ide" };
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(current_exe) = std::env::current_exe() {
        if let Some(parent) = current_exe.parent() {
            candidates.push(parent.join(exe_name));
            // W trybie dev w monorepo: target/debug/app.exe -> target/debug/noven-ide.exe
            if cfg!(windows) {
                candidates.push(parent.join("Noven IDE.exe"));
            }
        }
    }
    candidates.push(PathBuf::from(exe_name));

    for bin in candidates {
        if bin.is_absolute() && !bin.exists() {
            continue;
        }
        if let Ok(_child) = Command::new(&bin).args(&args).spawn() {
            return Ok(());
        }
    }

    Err("Nie znaleziono pliku wykonywalnego Noven IDE (noven-ide). Upewnij się, że aplikacja Noven IDE jest zbudowana lub dostępna w PATH.".to_string())
}

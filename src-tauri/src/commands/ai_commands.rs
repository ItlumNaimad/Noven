use crate::ai;
use crate::settings;
use tauri::command;

#[command]
pub async fn ai_test_connection(
    api_url: Option<String>,
    api_key: Option<String>,
    model: Option<String>,
    settings: Option<settings::AiSettings>,
) -> Result<String, String> {
    let (url, key, mdl) = if let Some(s) = settings {
        (s.api_url, s.api_key, s.model)
    } else {
        (
            api_url.unwrap_or_default(),
            api_key.unwrap_or_default(),
            model.unwrap_or_default(),
        )
    };
    ai::test_ai_connection(&url, &key, &mdl).await
}

#[command]
pub async fn ai_generate_subtasks(
    title: Option<String>,
    task_title: Option<String>,
    description: Option<String>,
    task_description: Option<String>,
) -> Result<Vec<String>, String> {
    let settings = settings::load_settings();
    let ai_cfg = settings.ai;

    if !ai_cfg.enabled {
        return Err("Integracja AI jest wyłączona w Ustawieniach aplikacji".to_string());
    }

    let t = title.or(task_title).unwrap_or_default();
    let d = description.or(task_description).unwrap_or_default();

    ai::generate_subtasks(
        &ai_cfg.api_url,
        &ai_cfg.api_key,
        &ai_cfg.model,
        &t,
        &d,
    )
    .await
}

#[command]
pub async fn ai_extract_tasks_from_note(
    note_content: String,
) -> Result<Vec<String>, String> {
    let settings = settings::load_settings();
    let ai_cfg = settings.ai;

    if !ai_cfg.enabled {
        return Err("Integracja AI jest wyłączona w Ustawieniach aplikacji".to_string());
    }

    ai::extract_tasks_from_note(
        &ai_cfg.api_url,
        &ai_cfg.api_key,
        &ai_cfg.model,
        &note_content,
    )
    .await
}

#[command]
pub async fn ai_novus_analyze(
    db: tauri::State<'_, crate::db::connection::Database>,
    query: Option<String>,
    project_id: Option<String>,
) -> Result<ai::NovusResponse, String> {
    let q = query.unwrap_or_default();
    ai::run_novus_analysis(&db, &q, project_id.as_deref()).await
}


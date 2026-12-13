use crate::ai;
use crate::db::connection::Database;
use crate::db::models::{Note, NovusConversation, NovusStoredMessage};
use crate::db::novus as db_novus;
use crate::events::{EventBus, Source};
use crate::services::NoteService;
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

fn derive_conversation_title(raw_query: &str) -> String {
    let clean = ai::clean_user_query(raw_query);
    let compact: String = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    if compact.is_empty() {
        return "Analiza Novus AI".to_string();
    }
    match compact.char_indices().nth(58) {
        Some((idx, _)) => format!("{}...", &compact[..idx]),
        None => compact,
    }
}

#[command]
pub async fn ai_novus_analyze(
    db: tauri::State<'_, Database>,
    query: Option<String>,
    project_id: Option<String>,
    conversation_id: Option<String>,
    spectrum_mode: Option<String>,
    persist: Option<bool>,
) -> Result<ai::NovusResponse, String> {
    let q = query.unwrap_or_default();
    let should_persist = persist.unwrap_or(true);
    let normalized_mode = ai::normalize_spectrum_mode(spectrum_mode.as_deref(), &q).to_string();

    // 1. Opcjonalne przygotowanie/rozwiązanie wątku konwersacji i pobranie historii wieloturowej
    let mut active_conv_id: Option<String> = None;
    let mut history_turns: Vec<(String, String)> = Vec::new();

    if should_persist {
        if let Some(cid) = conversation_id.as_deref().filter(|s| !s.trim().is_empty()) {
            if let Ok(Some(conv)) = db_novus::get_conversation(&db, cid) {
                active_conv_id = Some(conv.id.clone());
                history_turns = db_novus::list_recent_chat_turns(&db, &conv.id, 8).unwrap_or_default();
            }
        }
        if active_conv_id.is_none() {
            let title = derive_conversation_title(&q);
            let conv = db_novus::create_conversation(
                &db,
                project_id.as_deref(),
                &title,
                Some(&normalized_mode),
            )
            .map_err(|e| e.to_string())?;
            active_conv_id = Some(conv.id);
        }
    }

    // 2. Zapisz wiadomość użytkownika przed wywołaniem LLM
    if should_persist {
        if let Some(ref cid) = active_conv_id {
            let clean_display_query = ai::clean_user_query(&q);
            let user_msg = NovusStoredMessage {
                id: crate::utils::id::generate_uuid(),
                conversation_id: cid.clone(),
                role: "user".to_string(),
                content: clean_display_query,
                problems_json: "[]".to_string(),
                related_notes_json: "[]".to_string(),
                related_tasks_json: "[]".to_string(),
                suggested_tasks_json: "[]".to_string(),
                spectrum_mode: Some(normalized_mode.clone()),
                model_name: None,
                created_at: chrono::Utc::now().to_rfc3339(),
            };
            db_novus::append_message(&db, &user_msg).map_err(|e| e.to_string())?;
        }
    }

    // 3. Wywołanie zmodernizowanego analizatora Novus z kontekstem SQLite i historią rozmowy
    let mut response = ai::run_novus_analysis(
        &db,
        &q,
        project_id.as_deref(),
        Some(&normalized_mode),
        &history_turns,
    )
    .await?;

    // 4. Zapisz odpowiedź Novusa do bazy
    if should_persist {
        if let Some(ref cid) = active_conv_id {
            let assistant_msg = NovusStoredMessage {
                id: crate::utils::id::generate_uuid(),
                conversation_id: cid.clone(),
                role: "assistant".to_string(),
                content: response.message.clone(),
                problems_json: serde_json::to_string(&response.identified_problems)
                    .unwrap_or_else(|_| "[]".to_string()),
                related_notes_json: serde_json::to_string(&response.related_notes)
                    .unwrap_or_else(|_| "[]".to_string()),
                related_tasks_json: serde_json::to_string(&response.related_tasks)
                    .unwrap_or_else(|_| "[]".to_string()),
                suggested_tasks_json: serde_json::to_string(&response.suggested_tasks)
                    .unwrap_or_else(|_| "[]".to_string()),
                spectrum_mode: Some(normalized_mode),
                model_name: response.model_used.clone(),
                created_at: chrono::Utc::now().to_rfc3339(),
            };
            db_novus::append_message(&db, &assistant_msg).map_err(|e| e.to_string())?;
        }
    }

    response.conversation_id = active_conv_id;
    Ok(response)
}

#[command]
pub fn novus_list_conversations(
    db: tauri::State<'_, Database>,
    project_id: Option<String>,
    include_global: Option<bool>,
) -> Result<Vec<NovusConversation>, String> {
    db_novus::list_conversations(&db, project_id.as_deref(), include_global.unwrap_or(true))
        .map_err(|e| e.to_string())
}

#[command]
pub fn novus_create_conversation(
    db: tauri::State<'_, Database>,
    project_id: Option<String>,
    title: Option<String>,
    spectrum_mode: Option<String>,
) -> Result<NovusConversation, String> {
    db_novus::create_conversation(
        &db,
        project_id.as_deref(),
        title.as_deref().unwrap_or("Nowa rozmowa Novus"),
        spectrum_mode.as_deref(),
    )
    .map_err(|e| e.to_string())
}

#[command]
pub fn novus_rename_conversation(
    db: tauri::State<'_, Database>,
    conversation_id: String,
    title: String,
) -> Result<(), String> {
    db_novus::rename_conversation(&db, &conversation_id, &title).map_err(|e| e.to_string())
}

#[command]
pub fn novus_delete_conversation(
    db: tauri::State<'_, Database>,
    conversation_id: String,
) -> Result<(), String> {
    db_novus::delete_conversation(&db, &conversation_id).map_err(|e| e.to_string())
}

#[command]
pub fn novus_get_messages(
    db: tauri::State<'_, Database>,
    conversation_id: String,
) -> Result<Vec<NovusStoredMessage>, String> {
    db_novus::list_messages(&db, &conversation_id).map_err(|e| e.to_string())
}

#[command]
#[allow(clippy::too_many_arguments)]
pub fn novus_save_answer_to_note(
    db: tauri::State<'_, Database>,
    event_bus: tauri::State<'_, EventBus>,
    project_id: String,
    note_id: Option<String>,
    title: Option<String>,
    content: String,
    folder: Option<String>,
    append: Option<bool>,
) -> Result<Note, String> {
    if content.trim().is_empty() {
        return Err("Treść odpowiedzi do zapisania nie może być pusta".to_string());
    }

    let do_append = append.unwrap_or(false);
    if do_append {
        if let Some(nid) = note_id.as_deref().filter(|s| !s.trim().is_empty()) {
            let existing = NoteService::get_note(&db, nid).map_err(|e| e.to_string())?;
            let stamp = chrono::Local::now().format("%Y-%m-%d %H:%M").to_string();
            let section_heading = title
                .as_deref()
                .map(|t| t.trim())
                .filter(|t| !t.is_empty())
                .unwrap_or("Notatka z Novus AI");
            let merged = format!(
                "{}\n\n---\n\n## {} ({})\n\n{}",
                existing.content.trim_end(),
                section_heading,
                stamp,
                content.trim()
            );
            return NoteService::update_note(
                &db,
                &event_bus,
                nid,
                None,
                Some(&merged),
                None,
                Source::Novus,
            )
            .map_err(|e| e.to_string());
        }
    }

    let final_title = title
        .as_deref()
        .map(|t| t.trim())
        .filter(|t| !t.is_empty())
        .map(|t| t.to_string())
        .unwrap_or_else(|| {
            format!(
                "Novus AI — {}",
                chrono::Local::now().format("%Y-%m-%d %H:%M")
            )
        });

    let folder_clean = folder
        .as_deref()
        .map(|f| f.trim().trim_start_matches('/'))
        .filter(|f| !f.is_empty());

    NoteService::create_note(
        &db,
        &event_bus,
        &project_id,
        &final_title,
        content.trim(),
        folder_clean,
        Source::Novus,
    )
    .map_err(|e| e.to_string())
}

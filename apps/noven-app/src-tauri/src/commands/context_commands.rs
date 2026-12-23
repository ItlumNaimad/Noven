use crate::context::{ActiveContextStore, ActiveUiContext};
use tauri::State;

#[tauri::command]
pub fn set_active_ui_context(
    ctx_store: State<'_, ActiveContextStore>,
    project_id: Option<String>,
    active_view: Option<String>,
    active_note_id: Option<String>,
    active_task_id: Option<String>,
) -> Result<ActiveUiContext, String> {
    Ok(ctx_store.set(project_id, active_view, active_note_id, active_task_id))
}

#[tauri::command]
pub fn get_active_ui_context(
    ctx_store: State<'_, ActiveContextStore>,
) -> Result<ActiveUiContext, String> {
    Ok(ctx_store.get())
}

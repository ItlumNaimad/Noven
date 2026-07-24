use crate::db::connection::Database;
use crate::db::models::KanbanColumn;
use crate::db::columns;
use tauri::State;

#[tauri::command]
pub fn list_columns(db: State<'_, Database>, project_id: String) -> Result<Vec<KanbanColumn>, String> {
    columns::list_columns(&db, &project_id).map_err(|e| e.to_string())
}

use crate::db::connection::Database;
use crate::db::graph::{self, GraphData};
use tauri::State;

#[tauri::command]
pub fn get_project_graph(db: State<'_, Database>, project_id: String) -> Result<GraphData, String> {
    graph::get_project_graph(&db, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_global_graph(db: State<'_, Database>) -> Result<GraphData, String> {
    graph::get_global_graph(&db).map_err(|e| e.to_string())
}

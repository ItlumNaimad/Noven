use crate::db::connection::Database;
use crate::db::search_fts::{self, FtsSearchHit};
use tauri::State;

const DEFAULT_SEARCH_LIMIT: usize = 25;

#[tauri::command]
pub fn search_fts_bm25(
    query: String,
    project_id: Option<String>,
    limit: Option<usize>,
    db: State<'_, Database>,
) -> Result<Vec<FtsSearchHit>, String> {
    let effective_limit = limit.unwrap_or(DEFAULT_SEARCH_LIMIT);
    db.read(|conn| {
        search_fts::search_fts_bm25(conn, project_id.as_deref(), &query, effective_limit)
    })
    .map_err(|e| e.to_string())
}

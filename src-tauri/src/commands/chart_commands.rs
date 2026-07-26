use crate::db::connection::Database;
use crate::db::stats;
use tauri::State;

#[tauri::command]
pub fn get_daily_completed(db: State<'_, Database>, project_id: String, days: i32) -> Result<Vec<stats::DailyCompletedStat>, String> {
    stats::get_daily_completed(&db, &project_id, days).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_column_distribution(db: State<'_, Database>, project_id: String) -> Result<Vec<stats::ColumnDistributionStat>, String> {
    stats::get_column_distribution(&db, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_velocity_data(db: State<'_, Database>, project_id: String, limit: i32) -> Result<Vec<stats::SprintVelocityStat>, String> {
    stats::get_velocity_data(&db, &project_id, limit).map_err(|e| e.to_string())
}

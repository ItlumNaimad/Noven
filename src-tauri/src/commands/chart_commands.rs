use crate::db::connection::Database;
use crate::db::stats;
use tauri::State;

#[tauri::command]
pub fn get_daily_completed(
    db: State<'_, Database>,
    project_id: String,
    days: i32,
    group_slug: Option<String>,
) -> Result<Vec<stats::DailyCompletedStat>, String> {
    stats::get_daily_completed(&db, &project_id, days, group_slug.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_column_distribution(db: State<'_, Database>, project_id: String) -> Result<Vec<stats::ColumnDistributionStat>, String> {
    stats::get_column_distribution(&db, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_velocity_data(db: State<'_, Database>, project_id: String, limit: i32) -> Result<Vec<stats::SprintVelocityStat>, String> {
    stats::get_velocity_data(&db, &project_id, limit).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_burndown_data(
    db: State<'_, Database>,
    project_id: String,
    sprint_id: Option<String>,
) -> Result<Vec<stats::BurndownPoint>, String> {
    stats::get_burndown_data(&db, &project_id, sprint_id.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_task_groups(db: State<'_, Database>, project_id: String) -> Result<Vec<stats::TaskGroupInfo>, String> {
    stats::list_task_groups(&db, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_project_kpi_summary(db: State<'_, Database>, project_id: String) -> Result<stats::ProjectKpiSummary, String> {
    stats::get_project_kpi_summary(&db, &project_id).map_err(|e| e.to_string())
}


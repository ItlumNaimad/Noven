pub mod project_commands;
pub mod column_commands;
pub mod task_commands;
pub mod sprint_commands;
pub mod chart_commands;
pub mod note_commands;

use tauri::generate_handler;

pub fn get_handlers() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool {
    generate_handler![
        project_commands::create_project,
        project_commands::list_projects,
        column_commands::list_columns,
        task_commands::create_task,
        task_commands::list_tasks,
        task_commands::update_task,
        task_commands::move_task,
        sprint_commands::create_sprint,
        sprint_commands::list_sprints,
        sprint_commands::start_sprint,
        sprint_commands::end_sprint,
        sprint_commands::update_sprint,
        sprint_commands::delete_sprint,
        chart_commands::get_daily_completed,
        chart_commands::get_column_distribution,
        chart_commands::get_velocity_data,
        note_commands::parse_nvt_content,
        note_commands::list_notes,
        note_commands::get_note,
        note_commands::create_note,
        note_commands::update_note,
        note_commands::delete_note,
    ]
}

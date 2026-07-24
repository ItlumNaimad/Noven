pub mod project_commands;
pub mod column_commands;
pub mod task_commands;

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
    ]
}

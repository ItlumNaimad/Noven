pub mod project_commands;
pub mod column_commands;
pub mod task_commands;
pub mod sprint_commands;
pub mod chart_commands;
pub mod note_commands;
pub mod graph_commands;
pub mod settings_commands;
pub mod ai_commands;
pub mod team_commands;
pub mod timer_commands;
pub mod sync_commands;
pub mod pdf_commands;
pub mod calendar_commands;
pub mod github_commands;

use tauri::generate_handler;

pub fn get_handlers() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool {
    generate_handler![
        timer_commands::open_timer_window,
        timer_commands::close_timer_window,
        project_commands::create_project,
        project_commands::list_projects,
        project_commands::update_project,
        project_commands::delete_project,
        project_commands::set_project_dir,
        project_commands::open_folder_in_explorer,
        project_commands::pick_directory,
        sync_commands::sync_project_vault,
        sync_commands::export_project_vault,
        sync_commands::import_project_vault,
        sync_commands::get_git_status,
        sync_commands::git_init_repo,
        sync_commands::git_commit_changes,
        sync_commands::git_push_repo,
        sync_commands::git_pull_repo,
        sync_commands::git_get_log,
        sync_commands::open_github_desktop,
        column_commands::list_columns,
        task_commands::create_task,
        task_commands::create_tasks_batch,
        task_commands::list_tasks,
        task_commands::list_all_tasks,
        task_commands::update_task,
        task_commands::delete_task,
        task_commands::move_task,
        task_commands::log_task_work,
        task_commands::quick_complete_task,
        team_commands::list_team_members,
        team_commands::create_team_member,
        team_commands::update_team_member,
        team_commands::delete_team_member,
        sprint_commands::create_sprint,
        sprint_commands::list_sprints,
        sprint_commands::start_sprint,
        sprint_commands::end_sprint,
        sprint_commands::update_sprint,
        sprint_commands::delete_sprint,
        sprint_commands::assign_task_to_sprint,
        sprint_commands::get_sprint_tasks,
        sprint_commands::get_sprint,
        sprint_commands::get_active_sprint,
        chart_commands::get_daily_completed,
        chart_commands::get_column_distribution,
        chart_commands::get_velocity_data,
        chart_commands::get_burndown_data,
        chart_commands::list_task_groups,
        chart_commands::get_project_kpi_summary,
        note_commands::parse_nvt_content,
        note_commands::list_notes,
        note_commands::get_note,
        note_commands::create_note,
        note_commands::update_note,
        note_commands::move_note_to_folder,
        note_commands::list_note_folders,
        note_commands::delete_note,
        note_commands::toggle_nvt_task,
        note_commands::list_all_notes,
        note_commands::save_project_image,
        pdf_commands::pick_pdf_file,
        pdf_commands::extract_pdf_from_path,
        pdf_commands::extract_pdf_from_bytes,
        pdf_commands::convert_pdf_to_nvt_note,
        graph_commands::get_project_graph,
        graph_commands::get_global_graph,
        settings_commands::get_app_settings,
        settings_commands::save_app_settings,
        settings_commands::reset_app_settings,
        ai_commands::ai_test_connection,
        ai_commands::ai_generate_subtasks,
        ai_commands::ai_extract_tasks_from_note,
        ai_commands::ai_novus_analyze,
        calendar_commands::get_daily_cockpit_data,
        calendar_commands::list_calendar_events,
        calendar_commands::create_calendar_event,
        calendar_commands::update_calendar_event,
        calendar_commands::delete_calendar_event,
        calendar_commands::schedule_task,
        calendar_commands::set_project_target_date,
        github_commands::check_github_auth,
        github_commands::save_github_pat,
        github_commands::list_github_repos,
        github_commands::get_project_github_integration,
        github_commands::setup_project_github_integration,
        github_commands::disconnect_project_github,
        github_commands::sync_project_github,
        github_commands::get_project_github_links,
        github_commands::open_external_url,
    ]
}

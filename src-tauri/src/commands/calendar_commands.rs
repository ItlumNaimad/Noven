use crate::db::calendar;
use crate::db::connection::Database;
use crate::db::models::{CalendarEvent, DailyCockpitData, DaySchedule, Task};
use crate::events::{EventBus, Source};
use tauri::State;

#[tauri::command]
pub fn get_daily_cockpit_data(db: State<'_, Database>) -> Result<DailyCockpitData, String> {
    calendar::get_daily_cockpit_data(&db).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_week_schedule(
    db: State<'_, Database>,
    week_start: Option<String>,
    project_id: Option<String>,
) -> Result<Vec<DaySchedule>, String> {
    calendar::get_week_schedule(&db, week_start.as_deref(), project_id.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_calendar_event(
    db: State<'_, Database>,
    query: String,
) -> Result<Option<CalendarEvent>, String> {
    calendar::get_calendar_event(&db, &query).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_calendar_events(
    db: State<'_, Database>,
    start_date: Option<String>,
    end_date: Option<String>,
    project_id: Option<String>,
) -> Result<Vec<CalendarEvent>, String> {
    calendar::list_calendar_events(&db, start_date.as_deref(), end_date.as_deref(), project_id.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_calendar_event(
    db: State<'_, Database>,
    event: CalendarEvent,
) -> Result<CalendarEvent, String> {
    calendar::create_calendar_event(&db, event).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_calendar_event(
    db: State<'_, Database>,
    event: CalendarEvent,
) -> Result<(), String> {
    calendar::update_calendar_event(&db, event).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_calendar_event(
    db: State<'_, Database>,
    id: String,
) -> Result<(), String> {
    calendar::delete_calendar_event(&db, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn schedule_task(
    db: State<'_, Database>,
    event_bus: State<'_, EventBus>,
    task_id: String,
    scheduled_date: Option<String>,
) -> Result<Task, String> {
    let task = crate::db::tasks::schedule_task(&db, &task_id, scheduled_date.as_deref())
        .map_err(|e| e.to_string())?;
    event_bus.publish(crate::events::DomainEvent::TaskUpdated(task.clone()), Source::Ui);
    Ok(task)
}

#[tauri::command]
pub fn set_project_target_date(
    db: State<'_, Database>,
    project_id: String,
    target_date: Option<String>,
) -> Result<(), String> {
    crate::db::projects::set_project_target_date(&db, &project_id, target_date.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_ics_content(
    db: State<'_, Database>,
    ics_content: String,
    project_id: Option<String>,
) -> Result<usize, String> {
    calendar::import_ics_events(&db, &ics_content, project_id.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn pick_and_import_ics(
    db: State<'_, Database>,
    project_id: Option<String>,
) -> Result<usize, String> {
    let file = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Importuj kalendarz (.ics)")
            .add_filter("Pliki kalendarza iCalendar", &["ics"])
            .pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;

    let Some(path) = file else {
        return Ok(0);
    };

    let content = std::fs::read_to_string(&path).map_err(|e| format!("Nie udało się odczytać pliku .ics: {e}"))?;
    calendar::import_ics_events(&db, &content, project_id.as_deref()).map_err(|e| e.to_string())
}

use super::connection::Database;
use super::models::{CalendarEvent, CockpitProjectSummary, DailyCockpitData, DaySchedule};
use super::tasks::parse_task_row;
use chrono::{Datelike, Local, NaiveDate};
use rusqlite::params;

pub fn parse_event_row(row: &rusqlite::Row) -> Result<CalendarEvent, rusqlite::Error> {
    Ok(CalendarEvent {
        id: row.get(0)?,
        project_id: row.get(1)?,
        title: row.get(2)?,
        description: row.get::<_, Option<String>>(3)?.unwrap_or_default(),
        event_date: row.get(4)?,
        end_date: row.get(5)?,
        event_type: row.get::<_, Option<String>>(6)?.unwrap_or_else(|| "event".to_string()),
        color: row.get::<_, Option<String>>(7)?.unwrap_or_else(|| "#6366f1".to_string()),
        all_day: row.get::<_, Option<i32>>(8)?.unwrap_or(1) == 1,
        created_at: row.get(9)?,
        updated_at: row.get(10)?,
    })
}

pub fn list_calendar_events(
    db: &Database,
    start_date: Option<&str>,
    end_date: Option<&str>,
    project_id: Option<&str>,
) -> Result<Vec<CalendarEvent>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut sql = "SELECT id, project_id, title, description, event_date, end_date, event_type, color, all_day, created_at, updated_at FROM calendar_events WHERE 1=1".to_string();
    let mut params_vec: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

    if let Some(start) = start_date {
        sql.push_str(" AND event_date >= ?");
        params_vec.push(Box::new(start.to_string()));
    }
    if let Some(end) = end_date {
        sql.push_str(" AND event_date <= ?");
        params_vec.push(Box::new(end.to_string()));
    }
    if let Some(pid) = project_id {
        sql.push_str(" AND project_id = ?");
        params_vec.push(Box::new(pid.to_string()));
    }
    sql.push_str(" ORDER BY event_date ASC, created_at ASC");

    let mut stmt = conn.prepare(&sql)?;
    let params_slice: Vec<&dyn rusqlite::ToSql> = params_vec.iter().map(|b| b.as_ref()).collect();
    let iter = stmt.query_map(&params_slice[..], parse_event_row)?;

    let mut events = Vec::new();
    for e in iter {
        events.push(e?);
    }
    Ok(events)
}

pub fn create_calendar_event(db: &Database, mut event: CalendarEvent) -> Result<CalendarEvent, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    if event.id.is_empty() {
        event.id = crate::utils::id::generate_uuid();
    }
    let now = chrono::Utc::now().to_rfc3339();
    event.created_at = now.clone();
    event.updated_at = now;

    conn.execute(
        "INSERT INTO calendar_events (id, project_id, title, description, event_date, end_date, event_type, color, all_day, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            event.id,
            event.project_id,
            event.title,
            event.description,
            event.event_date,
            event.end_date,
            event.event_type,
            event.color,
            event.all_day as i32,
            event.created_at,
            event.updated_at,
        ],
    )?;
    Ok(event)
}

pub fn update_calendar_event(db: &Database, event: CalendarEvent) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE calendar_events SET project_id = ?1, title = ?2, description = ?3, event_date = ?4, end_date = ?5, event_type = ?6, color = ?7, all_day = ?8, updated_at = ?9
         WHERE id = ?10",
        params![
            event.project_id,
            event.title,
            event.description,
            event.event_date,
            event.end_date,
            event.event_type,
            event.color,
            event.all_day as i32,
            now,
            event.id,
        ],
    )?;
    Ok(())
}

pub fn delete_calendar_event(db: &Database, id: &str) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    conn.execute("DELETE FROM calendar_events WHERE id = ?1", [id])?;
    Ok(())
}

pub fn get_daily_cockpit_data(db: &Database) -> Result<DailyCockpitData, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let today = Local::now().naive_local().date();
    let today_str = today.format("%Y-%m-%d").to_string();

    // 1. Projects summaries with progress calculation and days remaining to deadline
    let mut stmt = conn.prepare(
        "SELECT p.id, p.name, p.color, p.cover_image, p.short_desc, p.target_date,
                (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) as total_tasks,
                (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.completed_at IS NOT NULL) as completed_tasks
         FROM projects p
         WHERE p.is_archived = 0
         ORDER BY p.sort_order ASC, p.created_at DESC"
    )?;

    let project_iter = stmt.query_map([], |row| {
        let id: String = row.get(0)?;
        let name: String = row.get(1)?;
        let color: String = row.get::<_, Option<String>>(2)?.unwrap_or_else(|| "#6366f1".to_string());
        let cover_image: Option<String> = row.get(3)?;
        let short_desc: String = row.get::<_, Option<String>>(4)?.unwrap_or_default();
        let target_date: Option<String> = row.get(5)?;
        let total_tasks: i64 = row.get(6)?;
        let completed_tasks: i64 = row.get(7)?;

        let progress_percent = if total_tasks > 0 {
            ((completed_tasks as f64 / total_tasks as f64) * 1000.0).round() / 10.0
        } else {
            0.0
        };

        let (days_remaining, status) = if let Some(ref td) = target_date {
            if let Ok(target) = NaiveDate::parse_from_str(td, "%Y-%m-%d") {
                let diff = (target - today).num_days();
                let s = if diff < 0 {
                    "overdue".to_string()
                } else if diff <= 7 {
                    "warning".to_string()
                } else {
                    "on_track".to_string()
                };
                (Some(diff), s)
            } else {
                (None, "no_deadline".to_string())
            }
        } else {
            (None, "no_deadline".to_string())
        };

        Ok(CockpitProjectSummary {
            id,
            name,
            color,
            cover_image,
            short_desc,
            target_date,
            total_tasks,
            completed_tasks,
            progress_percent,
            days_remaining,
            status,
        })
    })?;

    let mut projects = Vec::new();
    for p in project_iter {
        projects.push(p?);
    }

    // 2. Today's tasks (scheduled for today OR due today OR active OR completed today OR urgent)
    let mut task_stmt = conn.prepare(
        "SELECT id, project_id, column_id, sprint_id, title, description, priority, 
                sort_order, created_at, updated_at, completed_at, due_date, 
                estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, 
                source, sync_status, short_id, assignee_id, scheduled_date
         FROM tasks
         WHERE (
            scheduled_date = ?1
            OR due_date = ?1
            OR is_active = 1
            OR (date(completed_at) = ?1)
            OR (priority IN ('critical', 'high') AND completed_at IS NULL AND (due_date <= date(?1, '+3 days') OR due_date IS NULL))
         )
         ORDER BY 
            CASE WHEN completed_at IS NOT NULL THEN 1 ELSE 0 END ASC,
            CASE priority 
                WHEN 'critical' THEN 1 
                WHEN 'high' THEN 2 
                WHEN 'medium' THEN 3 
                WHEN 'low' THEN 4 
                ELSE 5 
            END ASC,
            sort_order ASC
         LIMIT 40"
    )?;
    let today_task_iter = task_stmt.query_map([&today_str], parse_task_row)?;
    let mut today_tasks = Vec::new();
    for t in today_task_iter {
        today_tasks.push(t?);
    }

    // 3. Urgent tasks across all projects
    let mut urgent_stmt = conn.prepare(
        "SELECT id, project_id, column_id, sprint_id, title, description, priority, 
                sort_order, created_at, updated_at, completed_at, due_date, 
                estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, 
                source, sync_status, short_id, assignee_id, scheduled_date
         FROM tasks
         WHERE priority IN ('critical', 'high') AND completed_at IS NULL
         ORDER BY 
            CASE priority WHEN 'critical' THEN 1 ELSE 2 END ASC,
            due_date ASC
         LIMIT 20"
    )?;
    let urgent_iter = urgent_stmt.query_map([], parse_task_row)?;
    let mut urgent_tasks = Vec::new();
    for t in urgent_iter {
        urgent_tasks.push(t?);
    }

    // 4. Calendar events upcoming
    let mut event_stmt = conn.prepare(
        "SELECT id, project_id, title, description, event_date, end_date, event_type, color, all_day, created_at, updated_at
         FROM calendar_events
         WHERE event_date >= date(?1, '-7 days')
         ORDER BY event_date ASC
         LIMIT 50"
    )?;
    let event_iter = event_stmt.query_map([&today_str], parse_event_row)?;
    let mut upcoming_events = Vec::new();
    for e in event_iter {
        upcoming_events.push(e?);
    }

    // 5. Week schedule: Monday to Sunday of current week
    let weekday_num = today.weekday().num_days_from_monday(); // 0 for Mon, 6 for Sun
    let monday = today - chrono::Duration::days(weekday_num as i64);

    let day_names = ["Poniedziałek", "Wtorek", "Środa", "Czwartek", "Piątek", "Sobota", "Niedziela"];
    let mut week_schedule = Vec::new();

    for i in 0..7 {
        let current_date = monday + chrono::Duration::days(i);
        let current_date_str = current_date.format("%Y-%m-%d").to_string();
        let is_today = current_date == today;

        // Fetch tasks scheduled for this day or due on this day
        let mut day_task_stmt = conn.prepare(
            "SELECT id, project_id, column_id, sprint_id, title, description, priority, 
                    sort_order, created_at, updated_at, completed_at, due_date, 
                    estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, 
                    source, sync_status, short_id, assignee_id, scheduled_date
             FROM tasks
             WHERE scheduled_date = ?1 OR (scheduled_date IS NULL AND due_date = ?1)
             ORDER BY 
                CASE WHEN completed_at IS NOT NULL THEN 1 ELSE 0 END ASC,
                sort_order ASC"
        )?;
        let day_tasks_iter = day_task_stmt.query_map([&current_date_str], parse_task_row)?;
        let mut day_tasks = Vec::new();
        for dt in day_tasks_iter {
            day_tasks.push(dt?);
        }

        // Fetch events for this day + virtual project deadlines
        let mut day_events = Vec::new();
        for ev in &upcoming_events {
            if ev.event_date.starts_with(&current_date_str) {
                day_events.push(ev.clone());
            }
        }

        // Add virtual event if a project deadline falls on this day
        for proj in &projects {
            if let Some(ref td) = proj.target_date {
                if td == &current_date_str {
                    day_events.push(CalendarEvent {
                        id: format!("deadline-{}", proj.id),
                        project_id: Some(proj.id.clone()),
                        title: format!("Oddanie projektu: {}", proj.name),
                        description: "Termin ostateczny oddania projektu".to_string(),
                        event_date: current_date_str.clone(),
                        end_date: None,
                        event_type: "deadline".to_string(),
                        color: "#ef4444".to_string(),
                        all_day: true,
                        created_at: String::new(),
                        updated_at: String::new(),
                    });
                }
            }
        }

        week_schedule.push(DaySchedule {
            date: current_date_str,
            day_name: day_names[i as usize].to_string(),
            is_today,
            tasks: day_tasks,
            events: day_events,
        });
    }

    Ok(DailyCockpitData {
        projects,
        today_tasks,
        week_schedule,
        upcoming_events,
        urgent_tasks,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_daily_cockpit_data_execution() {
        let db = Database::new_in_memory().unwrap();
        let data = get_daily_cockpit_data(&db).unwrap();
        assert_eq!(data.week_schedule.len(), 7);
    }

    #[test]
    fn test_calendar_event_crud() {
        let db = Database::new_in_memory().unwrap();
        let event = CalendarEvent {
            id: String::new(),
            project_id: None,
            title: "Test Event".to_string(),
            description: "Opis".to_string(),
            event_date: "2026-10-31".to_string(),
            end_date: None,
            event_type: "meeting".to_string(),
            color: "#6366f1".to_string(),
            all_day: true,
            created_at: String::new(),
            updated_at: String::new(),
        };

        let created = create_calendar_event(&db, event).unwrap();
        assert!(!created.id.is_empty());

        let events = list_calendar_events(&db, None, None, None).unwrap();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].title, "Test Event");

        delete_calendar_event(&db, &created.id).unwrap();
        let remaining = list_calendar_events(&db, None, None, None).unwrap();
        assert_eq!(remaining.len(), 0);
    }
}

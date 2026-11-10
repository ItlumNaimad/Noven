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


fn unescape_ics_text(raw: &str) -> String {
    raw.replace("\\n", "\n")
        .replace("\\N", "\n")
        .replace("\\,", ",")
        .replace("\\;", ";")
        .replace("\\\\", "\\")
}

fn parse_ics_datetime(raw: &str) -> Option<(String, bool)> {
    let val = raw.trim().trim_end_matches('Z');
    if val.len() >= 8 && val[..8].chars().all(|c| c.is_ascii_digit()) {
        let yyyy = &val[0..4];
        let mm = &val[4..6];
        let dd = &val[6..8];
        if val.len() >= 15 && val.as_bytes()[8] == b'T' && val[9..13].chars().all(|c| c.is_ascii_digit()) {
            let hh = &val[9..11];
            let min = &val[11..13];
            return Some((format!("{yyyy}-{mm}-{dd} {hh}:{min}"), false));
        }
        return Some((format!("{yyyy}-{mm}-{dd}"), true));
    }
    None
}

/// Parsuje zawartość pliku iCalendar (.ics, RFC 5545) na listę wydarzeń Noven
pub fn parse_ics_events(ics_content: &str, project_id: Option<&str>) -> Vec<CalendarEvent> {
    let normalized = ics_content.replace("\r\n", "\n").replace('\r', "\n");
    // Unfold wrapped lines per RFC 5545 (continuation line starts with space or tab)
    let mut unfolded_lines: Vec<String> = Vec::new();
    for line in normalized.lines() {
        if (line.starts_with(' ') || line.starts_with('\t')) && !unfolded_lines.is_empty() {
            if let Some(last) = unfolded_lines.last_mut() {
                last.push_str(&line[1..]);
            }
        } else {
            unfolded_lines.push(line.to_string());
        }
    }

    let mut events = Vec::new();
    let mut in_event = false;
    let mut title = String::new();
    let mut description = String::new();
    let mut event_date: Option<String> = None;
    let mut end_date: Option<String> = None;
    let mut all_day = true;

    for line in unfolded_lines {
        let trimmed = line.trim();
        if trimmed == "BEGIN:VEVENT" {
            in_event = true;
            title.clear();
            description.clear();
            event_date = None;
            end_date = None;
            all_day = true;
            continue;
        }
        if trimmed == "END:VEVENT" {
            if in_event && !title.is_empty() {
                if let Some(dt) = event_date.take() {
                    let evt_type = if title.to_lowercase().contains("deadline")
                        || title.to_lowercase().contains("oddanie")
                    {
                        "deadline".to_string()
                    } else if title.to_lowercase().contains("spotkanie")
                        || title.to_lowercase().contains("meeting")
                        || title.to_lowercase().contains("call")
                    {
                        "meeting".to_string()
                    } else {
                        "event".to_string()
                    };
                    let color = match evt_type.as_str() {
                        "deadline" => "#ef4444",
                        "meeting" => "#38bdf8",
                        _ => "#6366f1",
                    };
                    events.push(CalendarEvent {
                        id: String::new(),
                        project_id: project_id.map(|s| s.to_string()),
                        title: title.clone(),
                        description: description.clone(),
                        event_date: dt,
                        end_date: end_date.take(),
                        event_type: evt_type,
                        color: color.to_string(),
                        all_day,
                        created_at: String::new(),
                        updated_at: String::new(),
                    });
                }
            }
            in_event = false;
            continue;
        }
        if !in_event {
            continue;
        }
        if let Some((prop_raw, val)) = trimmed.split_once(':') {
            let prop_name = prop_raw.split(';').next().unwrap_or(prop_raw).to_uppercase();
            match prop_name.as_str() {
                "SUMMARY" => title = unescape_ics_text(val),
                "DESCRIPTION" => description = unescape_ics_text(val),
                "DTSTART" => {
                    if let Some((dt, is_all_day)) = parse_ics_datetime(val) {
                        event_date = Some(dt);
                        all_day = is_all_day;
                    }
                }
                "DTEND" => {
                    if let Some((dt, _)) = parse_ics_datetime(val) {
                        end_date = Some(dt);
                    }
                }
                _ => {}
            }
        }
    }

    events
}

pub fn import_ics_events(
    db: &Database,
    ics_content: &str,
    project_id: Option<&str>,
) -> Result<usize, rusqlite::Error> {
    let parsed = parse_ics_events(ics_content, project_id);
    if parsed.is_empty() {
        return Ok(0);
    }

    let mut imported = 0;
    let existing = list_calendar_events(db, None, None, None)?;
    for ev in parsed {
        let already_exists = existing.iter().any(|e| e.title == ev.title && e.event_date == ev.event_date);
        if !already_exists {
            create_calendar_event(db, ev)?;
            imported += 1;
        }
    }
    Ok(imported)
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

    #[test]
    fn test_ics_parsing_and_import_dedup() {
        let db = Database::new_in_memory().unwrap();
        let sample_ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Spotkanie z promotorem\r\nDESCRIPTION:Omówienie rozdziału\\, testy\r\nDTSTART;TZID=Europe/Warsaw:20261120T103000\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:Deadline oddania\r\nDTSTART;VALUE=DATE:20261128\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
        let first = import_ics_events(&db, sample_ics, None).unwrap();
        assert_eq!(first, 2);
        let second = import_ics_events(&db, sample_ics, None).unwrap();
        assert_eq!(second, 0, "Powtórny import tego samego .ics nie powinien tworzyć duplikatów");
        let all = list_calendar_events(&db, None, None, None).unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].event_date, "2026-11-20 10:30");
        assert!(!all[0].all_day);
        assert_eq!(all[1].event_date, "2026-11-28");
        assert!(all[1].all_day);
    }
}
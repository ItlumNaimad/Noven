use super::connection::Database;
use super::models::{CalendarEvent, CockpitProjectSummary, DailyCockpitData, DaySchedule};
use super::tasks::parse_task_row;
use chrono::{Datelike, Local, NaiveDate};
use rusqlite::params;

const EVENT_SELECT_COLS: &str = "id, project_id, title, description, event_date, end_date, event_type, color, all_day, created_at, updated_at, short_id, location";

fn normalize_event_datetime(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() >= 16 && trimmed.as_bytes()[10] == b' ' {
        let mut s = trimmed.to_string();
        s.replace_range(10..11, "T");
        s
    } else {
        trimmed.to_string()
    }
}

pub fn event_covers_date(ev: &CalendarEvent, day: &str) -> bool {
    let start_day = ev.event_date.get(..10).unwrap_or(ev.event_date.as_str());
    let raw_end_day = ev
        .end_date
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.get(..10).unwrap_or(s))
        .unwrap_or(start_day);
    let end_day = if raw_end_day < start_day { start_day } else { raw_end_day };
    start_day <= day && day <= end_day
}

pub fn parse_event_row(row: &rusqlite::Row) -> Result<CalendarEvent, rusqlite::Error> {
    let short_id: Option<String> = row.get(11).unwrap_or(None);
    let id: String = row.get(0)?;
    let resolved_short = short_id.filter(|s| !s.is_empty()).or_else(|| {
        let s: String = id.chars().take(4).collect::<String>().to_lowercase();
        if s.is_empty() { None } else { Some(s) }
    });
    Ok(CalendarEvent {
        id,
        short_id: resolved_short,
        project_id: row.get(1)?,
        title: row.get(2)?,
        description: row.get::<_, Option<String>>(3)?.unwrap_or_default(),
        event_date: row.get(4)?,
        end_date: row.get(5)?,
        event_type: row.get::<_, Option<String>>(6)?.unwrap_or_else(|| "event".to_string()),
        color: row.get::<_, Option<String>>(7)?.unwrap_or_else(|| "#6366f1".to_string()),
        all_day: row.get::<_, Option<i32>>(8)?.unwrap_or(1) == 1,
        location: row.get::<_, Option<String>>(12).unwrap_or(None).unwrap_or_default(),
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
    let mut sql = format!("SELECT {EVENT_SELECT_COLS} FROM calendar_events WHERE 1=1");
    let mut params_vec: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

    if let Some(start) = start_date.filter(|s| !s.trim().is_empty()) {
        let start_day = start.get(..10).unwrap_or(start).to_string();
        sql.push_str(" AND substr(COALESCE(NULLIF(end_date, ''), event_date), 1, 10) >= ?");
        params_vec.push(Box::new(start_day));
    }
    if let Some(end) = end_date.filter(|s| !s.trim().is_empty()) {
        let end_day = end.get(..10).unwrap_or(end).to_string();
        sql.push_str(" AND substr(event_date, 1, 10) <= ?");
        params_vec.push(Box::new(end_day));
    }
    if let Some(pid) = project_id.filter(|s| !s.trim().is_empty()) {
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

pub fn get_calendar_event_with_conn(conn: &rusqlite::Connection, query: &str) -> Result<Option<CalendarEvent>, rusqlite::Error> {
    let clean = query.trim().trim_start_matches('@').trim();
    let clean = clean.strip_prefix("id=").unwrap_or(clean).trim();
    if clean.is_empty() {
        return Ok(None);
    }

    let exact_sql = format!(
        "SELECT {EVENT_SELECT_COLS} FROM calendar_events
         WHERE id = ?1 OR lower(short_id) = lower(?1) OR lower(title) = lower(?1)
         LIMIT 1"
    );
    let exact: Result<CalendarEvent, rusqlite::Error> = conn.query_row(&exact_sql, [clean], parse_event_row);
    match exact {
        Ok(ev) => return Ok(Some(ev)),
        Err(rusqlite::Error::QueryReturnedNoRows) => {}
        Err(e) => return Err(e),
    }

    let fuzzy_sql = format!(
        "SELECT {EVENT_SELECT_COLS} FROM calendar_events
         WHERE lower(id) LIKE lower(?1) || '%' OR lower(title) LIKE '%' || lower(?1) || '%'
         ORDER BY event_date ASC
         LIMIT 1"
    );
    match conn.query_row(&fuzzy_sql, [clean], parse_event_row) {
        Ok(ev) => Ok(Some(ev)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(e) => Err(e),
    }
}

pub fn get_calendar_event(db: &Database, query: &str) -> Result<Option<CalendarEvent>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    get_calendar_event_with_conn(&conn, query)
}

pub fn create_calendar_event(db: &Database, mut event: CalendarEvent) -> Result<CalendarEvent, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    if event.id.is_empty() {
        event.id = crate::utils::id::generate_uuid();
    }
    if event.short_id.as_deref().map(|s| s.trim().is_empty()).unwrap_or(true) {
        let short = event.id.chars().take(4).collect::<String>().to_lowercase();
        event.short_id = Some(short);
    }
    event.event_date = normalize_event_datetime(&event.event_date);
    event.end_date = event
        .end_date
        .take()
        .map(|s| normalize_event_datetime(&s))
        .filter(|s| !s.is_empty());

    let now = chrono::Utc::now().to_rfc3339();
    event.created_at = now.clone();
    event.updated_at = now;

    conn.execute(
        "INSERT INTO calendar_events (id, project_id, title, description, event_date, end_date, event_type, color, all_day, created_at, updated_at, short_id, location)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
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
            event.short_id,
            event.location,
        ],
    )?;
    Ok(event)
}

pub fn update_calendar_event(db: &Database, mut event: CalendarEvent) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    event.event_date = normalize_event_datetime(&event.event_date);
    event.end_date = event
        .end_date
        .take()
        .map(|s| normalize_event_datetime(&s))
        .filter(|s| !s.is_empty());

    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE calendar_events
         SET project_id = ?1, title = ?2, description = ?3, event_date = ?4, end_date = ?5,
             event_type = ?6, color = ?7, all_day = ?8, updated_at = ?9, location = ?10,
             short_id = COALESCE(NULLIF(?11, ''), short_id, lower(substr(id, 1, 4)))
         WHERE id = ?12",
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
            event.location,
            event.short_id,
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

fn fetch_project_summaries(conn: &rusqlite::Connection, today: NaiveDate) -> Result<Vec<CockpitProjectSummary>, rusqlite::Error> {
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
    Ok(projects)
}

fn build_week_schedule_with_conn(
    conn: &rusqlite::Connection,
    monday: NaiveDate,
    today: NaiveDate,
    project_id: Option<&str>,
    projects: &[CockpitProjectSummary],
) -> Result<Vec<DaySchedule>, rusqlite::Error> {
    let sunday = monday + chrono::Duration::days(6);
    let monday_str = monday.format("%Y-%m-%d").to_string();
    let sunday_str = sunday.format("%Y-%m-%d").to_string();

    let mut ev_sql = format!(
        "SELECT {EVENT_SELECT_COLS} FROM calendar_events
         WHERE substr(COALESCE(NULLIF(end_date, ''), event_date), 1, 10) >= ?1
           AND substr(event_date, 1, 10) <= ?2"
    );
    let mut ev_params: Vec<Box<dyn rusqlite::ToSql>> = vec![
        Box::new(monday_str),
        Box::new(sunday_str),
    ];
    if let Some(pid) = project_id.filter(|s| !s.trim().is_empty()) {
        ev_sql.push_str(" AND project_id = ?3");
        ev_params.push(Box::new(pid.to_string()));
    }
    ev_sql.push_str(" ORDER BY event_date ASC, created_at ASC");

    let mut ev_stmt = conn.prepare(&ev_sql)?;
    let ev_slice: Vec<&dyn rusqlite::ToSql> = ev_params.iter().map(|b| b.as_ref()).collect();
    let ev_iter = ev_stmt.query_map(&ev_slice[..], parse_event_row)?;
    let mut week_events = Vec::new();
    for e in ev_iter {
        week_events.push(e?);
    }

    let day_names = ["Poniedziałek", "Wtorek", "Środa", "Czwartek", "Piątek", "Sobota", "Niedziela"];
    let mut week_schedule = Vec::new();

    for i in 0..7 {
        let current_date = monday + chrono::Duration::days(i);
        let current_date_str = current_date.format("%Y-%m-%d").to_string();
        let is_today = current_date == today;

        let mut task_sql =
            "SELECT id, project_id, column_id, sprint_id, title, description, priority, 
                    sort_order, created_at, updated_at, completed_at, due_date, 
                    estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, 
                    source, sync_status, short_id, assignee_id, scheduled_date
             FROM tasks
             WHERE (scheduled_date = ?1 OR (scheduled_date IS NULL AND due_date = ?1))"
                .to_string();
        let mut task_params: Vec<Box<dyn rusqlite::ToSql>> = vec![Box::new(current_date_str.clone())];
        if let Some(pid) = project_id.filter(|s| !s.trim().is_empty()) {
            task_sql.push_str(" AND project_id = ?2");
            task_params.push(Box::new(pid.to_string()));
        }
        task_sql.push_str(
            " ORDER BY CASE WHEN completed_at IS NOT NULL THEN 1 ELSE 0 END ASC, sort_order ASC",
        );

        let mut day_task_stmt = conn.prepare(&task_sql)?;
        let task_slice: Vec<&dyn rusqlite::ToSql> = task_params.iter().map(|b| b.as_ref()).collect();
        let day_tasks_iter = day_task_stmt.query_map(&task_slice[..], parse_task_row)?;
        let mut day_tasks = Vec::new();
        for dt in day_tasks_iter {
            day_tasks.push(dt?);
        }

        let mut day_events = Vec::new();
        for ev in &week_events {
            if event_covers_date(ev, &current_date_str) {
                day_events.push(ev.clone());
            }
        }

        for proj in projects {
            if let Some(pid) = project_id.filter(|s| !s.trim().is_empty()) {
                if proj.id != pid {
                    continue;
                }
            }
            if let Some(ref td) = proj.target_date {
                if td == &current_date_str {
                    day_events.push(CalendarEvent {
                        id: format!("deadline-{}", proj.id),
                        short_id: Some(format!("dl-{}", proj.id.chars().take(4).collect::<String>())),
                        project_id: Some(proj.id.clone()),
                        title: format!("Oddanie projektu: {}", proj.name),
                        description: "Termin ostateczny oddania projektu".to_string(),
                        event_date: current_date_str.clone(),
                        end_date: None,
                        event_type: "deadline".to_string(),
                        color: "#ef4444".to_string(),
                        all_day: true,
                        location: String::new(),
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

    Ok(week_schedule)
}

pub fn get_week_schedule(
    db: &Database,
    week_start: Option<&str>,
    project_id: Option<&str>,
) -> Result<Vec<DaySchedule>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let today = Local::now().naive_local().date();
    let anchor = week_start
        .filter(|s| !s.trim().is_empty())
        .and_then(|s| NaiveDate::parse_from_str(s.get(..10).unwrap_or(s), "%Y-%m-%d").ok())
        .unwrap_or(today);
    let weekday_num = anchor.weekday().num_days_from_monday();
    let monday = anchor - chrono::Duration::days(weekday_num as i64);

    let projects = fetch_project_summaries(&conn, today)?;
    build_week_schedule_with_conn(&conn, monday, today, project_id, &projects)
}

pub fn get_daily_cockpit_data(db: &Database) -> Result<DailyCockpitData, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let today = Local::now().naive_local().date();
    let today_str = today.format("%Y-%m-%d").to_string();

    // 1. Projects summaries with progress calculation and days remaining to deadline
    let projects = fetch_project_summaries(&conn, today)?;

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

    // 4. Calendar events upcoming (including ongoing multi-day events)
    let upcoming_sql = format!(
        "SELECT {EVENT_SELECT_COLS}
         FROM calendar_events
         WHERE substr(COALESCE(NULLIF(end_date, ''), event_date), 1, 10) >= date(?1, '-7 days')
         ORDER BY event_date ASC
         LIMIT 80"
    );
    let mut event_stmt = conn.prepare(&upcoming_sql)?;
    let event_iter = event_stmt.query_map([&today_str], parse_event_row)?;
    let mut upcoming_events = Vec::new();
    for e in event_iter {
        upcoming_events.push(e?);
    }

    // 5. Week schedule: Monday to Sunday of current week
    let weekday_num = today.weekday().num_days_from_monday(); // 0 for Mon, 6 for Sun
    let monday = today - chrono::Duration::days(weekday_num as i64);
    let week_schedule = build_week_schedule_with_conn(&conn, monday, today, None, &projects)?;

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
            return Some((format!("{yyyy}-{mm}-{dd}T{hh}:{min}"), false));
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
    let mut location = String::new();
    let mut event_date: Option<String> = None;
    let mut end_date: Option<String> = None;
    let mut all_day = true;
    let mut end_is_all_day = true;

    for line in unfolded_lines {
        let trimmed = line.trim();
        if trimmed == "BEGIN:VEVENT" {
            in_event = true;
            title.clear();
            description.clear();
            location.clear();
            event_date = None;
            end_date = None;
            all_day = true;
            end_is_all_day = true;
            continue;
        }
        if trimmed == "END:VEVENT" {
            if in_event && !title.is_empty() {
                if let Some(dt) = event_date.take() {
                    let mut final_end = end_date.take();
                    // W RFC 5545 DTEND dla VALUE=DATE jest ekskluzywne (np. 1-dniowe 11..12)
                    if all_day && end_is_all_day {
                        if let Some(ref ed) = final_end {
                            if let (Ok(sd_p), Ok(ed_p)) = (
                                NaiveDate::parse_from_str(&dt, "%Y-%m-%d"),
                                NaiveDate::parse_from_str(ed, "%Y-%m-%d"),
                            ) {
                                if ed_p > sd_p {
                                    let inclusive_end = ed_p - chrono::Duration::days(1);
                                    if inclusive_end <= sd_p {
                                        final_end = None;
                                    } else {
                                        final_end = Some(inclusive_end.format("%Y-%m-%d").to_string());
                                    }
                                }
                            }
                        }
                    }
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
                        short_id: None,
                        project_id: project_id.map(|s| s.to_string()),
                        title: title.clone(),
                        description: description.clone(),
                        event_date: dt,
                        end_date: final_end,
                        event_type: evt_type,
                        color: color.to_string(),
                        all_day,
                        location: location.clone(),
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
                "LOCATION" => location = unescape_ics_text(val),
                "DTSTART" => {
                    if let Some((dt, is_all_day)) = parse_ics_datetime(val) {
                        event_date = Some(dt);
                        all_day = is_all_day;
                    }
                }
                "DTEND" => {
                    if let Some((dt, is_all_day)) = parse_ics_datetime(val) {
                        end_date = Some(dt);
                        end_is_all_day = is_all_day;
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
            short_id: None,
            project_id: None,
            title: "Test Event".to_string(),
            description: "Opis".to_string(),
            event_date: "2026-10-31".to_string(),
            end_date: None,
            event_type: "meeting".to_string(),
            color: "#6366f1".to_string(),
            all_day: true,
            location: "Pokój 101".to_string(),
            created_at: String::new(),
            updated_at: String::new(),
        };

        let created = create_calendar_event(&db, event).unwrap();
        assert!(!created.id.is_empty());
        assert!(created.short_id.is_some());
        assert_eq!(created.location, "Pokój 101");

        let events = list_calendar_events(&db, None, None, None).unwrap();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].title, "Test Event");

        let fetched = get_calendar_event(&db, created.short_id.as_deref().unwrap()).unwrap();
        assert!(fetched.is_some());
        assert_eq!(fetched.unwrap().id, created.id);

        delete_calendar_event(&db, &created.id).unwrap();
        let remaining = list_calendar_events(&db, None, None, None).unwrap();
        assert_eq!(remaining.len(), 0);
    }

    #[test]
    fn test_multiday_overlap_and_week_schedule() {
        let db = Database::new_in_memory().unwrap();
        {
            let conn = db.writer.lock().unwrap();
            conn.execute(
                "INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p1', 'Proj A', '2026-11-01', '2026-11-01')",
                [],
            ).unwrap();
        }

        // Wydarzenie kilkudniowe zaczynające się w piątek przed analizowanym tygodniem (2026-11-09..2026-11-15)
        create_calendar_event(&db, CalendarEvent {
            id: "ev-multi-1".to_string(),
            short_id: Some("m001".to_string()),
            project_id: Some("p1".to_string()),
            title: "Hackathon".to_string(),
            description: String::new(),
            event_date: "2026-11-07".to_string(),
            end_date: Some("2026-11-11".to_string()),
            event_type: "event".to_string(),
            color: "#10b981".to_string(),
            all_day: true,
            location: "Aula".to_string(),
            created_at: String::new(),
            updated_at: String::new(),
        }).unwrap();

        // Wydarzenie z przedziałem godzinowym we wtorek
        create_calendar_event(&db, CalendarEvent {
            id: "ev-timed-1".to_string(),
            short_id: Some("t001".to_string()),
            project_id: None,
            title: "Wykład Algorytmy".to_string(),
            description: String::new(),
            event_date: "2026-11-10 10:15".to_string(),
            end_date: Some("2026-11-10T11:45".to_string()),
            event_type: "lecture".to_string(),
            color: "#38bdf8".to_string(),
            all_day: false,
            location: "C-13 s. 2.18".to_string(),
            created_at: String::new(),
            updated_at: String::new(),
        }).unwrap();

        // Sprawdzenie normalizacji ' ' -> 'T' oraz odczytu
        let timed = get_calendar_event(&db, "t001").unwrap().unwrap();
        assert_eq!(timed.event_date, "2026-11-10T10:15");
        assert_eq!(timed.end_date.as_deref(), Some("2026-11-10T11:45"));
        assert_eq!(timed.location, "C-13 s. 2.18");

        // Nakładanie w list_calendar_events na tydzień 2026-11-09 .. 2026-11-15
        let overlap = list_calendar_events(&db, Some("2026-11-09"), Some("2026-11-15"), None).unwrap();
        assert_eq!(overlap.len(), 2, "Hackathon zaczynający się wcześniej musi zostać wykryty");

        // Harmonogram tygodniowy dla wszystkich
        let week_all = get_week_schedule(&db, Some("2026-11-11"), None).unwrap();
        assert_eq!(week_all.len(), 7);
        assert_eq!(week_all[0].date, "2026-11-09"); // Poniedziałek
        assert_eq!(week_all[0].events.len(), 1); // Hackathon trwa pon-śr
        assert_eq!(week_all[1].events.len(), 2); // Wtorek: Hackathon + Wykład
        assert_eq!(week_all[2].events.len(), 1); // Środa: Hackathon
        assert_eq!(week_all[3].events.len(), 0); // Czwartek: pusto

        // Harmonogram tylko dla projektu p1
        let week_p1 = get_week_schedule(&db, Some("2026-11-09"), Some("p1")).unwrap();
        assert_eq!(week_p1[1].events.len(), 1); // Tylko Hackathon (Wykład nie należy do p1)
    }

    #[test]
    fn test_ics_parsing_and_import_dedup() {
        let db = Database::new_in_memory().unwrap();
        let sample_ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Spotkanie z promotorem\r\nDESCRIPTION:Omówienie rozdziału\\, testy\r\nLOCATION:Pokój 42\r\nDTSTART;TZID=Europe/Warsaw:20261120T103000\r\nDTEND;TZID=Europe/Warsaw:20261120T113000\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:Deadline oddania\r\nDTSTART;VALUE=DATE:20261128\r\nDTEND;VALUE=DATE:20261129\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
        let first = import_ics_events(&db, sample_ics, None).unwrap();
        assert_eq!(first, 2);
        let second = import_ics_events(&db, sample_ics, None).unwrap();
        assert_eq!(second, 0, "Powtórny import tego samego .ics nie powinien tworzyć duplikatów");
        let all = list_calendar_events(&db, None, None, None).unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].event_date, "2026-11-20T10:30");
        assert_eq!(all[0].end_date.as_deref(), Some("2026-11-20T11:30"));
        assert_eq!(all[0].location, "Pokój 42");
        assert!(!all[0].all_day);
        assert_eq!(all[1].event_date, "2026-11-28");
        assert_eq!(all[1].end_date, None);
        assert!(all[1].all_day);
    }
}
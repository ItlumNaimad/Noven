use axum::{
    extract::{Path, Query, State},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use chrono::{Local, NaiveDate};
use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::api_server::error::ApiError;
use crate::api_server::routes::AppState;
use crate::services::time_blocking::{analyze_day_time_blocks, DayCapacitySummary, TimeInterval};

pub const DEFAULT_WORK_START_MIN: u32 = 540; // 09:00
pub const DEFAULT_WORK_END_MIN: u32 = 1020; // 17:00
const MINUTES_PER_DAY: u32 = 24 * 60;
const DEFAULT_DURATION_MIN: u32 = 60;

pub fn router() -> Router<AppState> {
    Router::new().route("/api/projects/:pid/time-blocking", get(get_time_blocking))
}

#[derive(Debug, Deserialize, Default)]
pub struct TimeBlockingQuery {
    pub date: Option<String>,
    pub work_start: Option<u32>,
    pub work_end: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TimeBlockingResponse {
    pub project_id: String,
    pub date: String,
    pub work_start_min: u32,
    pub work_end_min: u32,
    pub summary: DayCapacitySummary,
}

/// Validates and resolves query parameters with defaults:
/// - `date`: today (`YYYY-MM-DD`, local time)
/// - `work_start`: `540` (09:00)
/// - `work_end`: `1020` (17:00)
pub fn validate_query(
    query: &TimeBlockingQuery,
    today: &str,
) -> Result<(String, u32, u32), ApiError> {
    let date = query
        .date
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(today);

    if date.len() != 10 || NaiveDate::parse_from_str(date, "%Y-%m-%d").is_err() {
        return Err(ApiError::BadRequest(format!(
            "Nieprawidłowy format daty '{}'. Oczekiwano YYYY-MM-DD.",
            date
        )));
    }

    let work_start_min = query.work_start.unwrap_or(DEFAULT_WORK_START_MIN);
    let work_end_min = query.work_end.unwrap_or(DEFAULT_WORK_END_MIN);

    if work_start_min > MINUTES_PER_DAY || work_end_min > MINUTES_PER_DAY {
        return Err(ApiError::BadRequest(
            "Parametry work_start i work_end muszą mieścić się w zakresie 0..=1440.".to_string(),
        ));
    }

    if work_end_min <= work_start_min {
        return Err(ApiError::BadRequest(
            "Parametr work_end musi być większy od work_start.".to_string(),
        ));
    }

    Ok((date.to_string(), work_start_min, work_end_min))
}

/// Safely extracts an `HH:MM` timestamp from either a bare time string or an
/// ISO-like datetime (`YYYY-MM-DDTHH:MM[:SS][Z|+00:00]` / `YYYY-MM-DD HH:MM`)
/// and converts it to minutes since midnight (`0..1440`).
pub fn parse_hhmm_to_minutes(raw: &str) -> Option<u32> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    let time_part = if let Some((_, rest)) = trimmed.split_once('T') {
        rest
    } else if let Some((_, rest)) = trimmed.split_once(' ') {
        rest
    } else {
        trimmed
    };

    // Strip optional timezone suffix (Z, z, +HH:MM, -HH:MM)
    let without_tz = time_part
        .split(['Z', 'z', '+', '-'])
        .next()
        .unwrap_or(time_part)
        .trim();

    let mut parts = without_tz.split(':');
    let hour_str = parts.next()?;
    let min_str = parts.next()?;

    if hour_str.is_empty()
        || hour_str.len() > 2
        || min_str.len() != 2
        || !hour_str.bytes().all(|b| b.is_ascii_digit())
        || !min_str.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }

    let hour: u32 = hour_str.parse().ok()?;
    let minute: u32 = min_str.parse().ok()?;

    if hour >= 24 || minute >= 60 {
        return None;
    }

    Some(hour * 60 + minute)
}

fn date_prefix(raw: &str) -> Option<&str> {
    let trimmed = raw.trim();
    if trimmed.len() >= 10 && trimmed.is_char_boundary(10) {
        let prefix = &trimmed[..10];
        if NaiveDate::parse_from_str(prefix, "%Y-%m-%d").is_ok() {
            return Some(prefix);
        }
    }
    None
}

async fn get_time_blocking(
    State(state): State<AppState>,
    Path(pid): Path<String>,
    Query(query): Query<TimeBlockingQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let project_id = pid.trim().to_string();
    if project_id.is_empty() {
        return Err(ApiError::BadRequest("Wymagany identyfikator projektu.".to_string()));
    }

    let today = Local::now().format("%Y-%m-%d").to_string();
    let (date, work_start_min, work_end_min) = validate_query(&query, &today)?;

    let (event_intervals, task_blocks, unscheduled_estimated_hours) = state.db.read(|conn| {
        let mut ev_stmt = conn.prepare(
            "SELECT title, event_date, end_date
             FROM calendar_events
             WHERE project_id = ?1
               AND COALESCE(all_day, 0) = 0
               AND substr(COALESCE(NULLIF(end_date, ''), event_date), 1, 10) >= ?2
               AND substr(event_date, 1, 10) <= ?2
             ORDER BY event_date ASC, created_at ASC",
        )?;

        let mut events = Vec::new();
        let ev_rows = ev_stmt.query_map(params![project_id, date], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?,
            ))
        })?;

        for row in ev_rows {
            let (title, event_date, end_date) = row?;
            let start_day = date_prefix(&event_date);
            let start_min = match start_day {
                Some(d) if d < date.as_str() => work_start_min,
                Some(_) => match parse_hhmm_to_minutes(&event_date) {
                    Some(m) => m,
                    None => continue,
                },
                None => continue,
            };

            let end_min = match end_date.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(end_raw) => match date_prefix(end_raw) {
                    Some(d) if d > date.as_str() => work_end_min,
                    Some(d) if d == date.as_str() => parse_hhmm_to_minutes(end_raw)
                        .unwrap_or_else(|| (start_min + DEFAULT_DURATION_MIN).min(MINUTES_PER_DAY)),
                    _ => (start_min + DEFAULT_DURATION_MIN).min(MINUTES_PER_DAY),
                },
                None => (start_min + DEFAULT_DURATION_MIN).min(MINUTES_PER_DAY),
            };

            if end_min > start_min {
                events.push(TimeInterval {
                    start_min,
                    end_min,
                    label: title,
                    source: "calendar".to_string(),
                });
            }
        }

        let mut task_stmt = conn.prepare(
            "SELECT title, scheduled_date, due_date, estimated_hours
             FROM tasks
             WHERE project_id = ?1
               AND completed_at IS NULL
               AND (substr(scheduled_date, 1, 10) = ?2 OR substr(due_date, 1, 10) = ?2)",
        )?;

        let mut task_blocks = Vec::new();
        let mut unscheduled_hours = 0.0_f64;

        let task_rows = task_stmt.query_map(params![project_id, date], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, Option<f64>>(3)?,
            ))
        })?;

        for row in task_rows {
            let (title, scheduled_date, _due_date, estimated_hours) = row?;
            let valid_est = estimated_hours.filter(|h| h.is_finite() && *h > 0.0);

            let timed_start = scheduled_date
                .as_deref()
                .filter(|raw| date_prefix(raw) == Some(date.as_str()))
                .and_then(parse_hhmm_to_minutes);

            if let Some(start_min) = timed_start {
                let duration_min = valid_est
                    .map(|h| (h * 60.0).round() as u32)
                    .unwrap_or(DEFAULT_DURATION_MIN)
                    .max(1);
                let end_min = (start_min + duration_min).min(MINUTES_PER_DAY);
                if end_min > start_min {
                    task_blocks.push(TimeInterval {
                        start_min,
                        end_min,
                        label: title,
                        source: "task".to_string(),
                    });
                }
            } else if let Some(h) = valid_est {
                unscheduled_hours += h;
            }
        }

        Ok((events, task_blocks, unscheduled_hours))
    })?;

    let summary = analyze_day_time_blocks(
        work_start_min,
        work_end_min,
        &event_intervals,
        &task_blocks,
        unscheduled_estimated_hours,
    );

    Ok(Json(TimeBlockingResponse {
        project_id,
        date,
        work_start_min,
        work_end_min,
        summary,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_hhmm_and_iso_timestamps_safely() {
        assert_eq!(parse_hhmm_to_minutes("09:00"), Some(540));
        assert_eq!(parse_hhmm_to_minutes("9:30"), Some(570));
        assert_eq!(parse_hhmm_to_minutes("2026-12-26T14:15"), Some(855));
        assert_eq!(parse_hhmm_to_minutes("2026-12-26 17:45:00"), Some(1065));
        assert_eq!(parse_hhmm_to_minutes("2026-12-26T08:05:30Z"), Some(485));
        assert_eq!(parse_hhmm_to_minutes("2026-12-26T11:20:00+02:00"), Some(680));

        assert_eq!(parse_hhmm_to_minutes("2026-12-26"), None);
        assert_eq!(parse_hhmm_to_minutes(""), None);
        assert_eq!(parse_hhmm_to_minutes("24:00"), None);
        assert_eq!(parse_hhmm_to_minutes("12:60"), None);
        assert_eq!(parse_hhmm_to_minutes("12:5"), None);
        assert_eq!(parse_hhmm_to_minutes("ab:cd"), None);
        assert_eq!(parse_hhmm_to_minutes("-1:00"), None);
    }

    #[test]
    fn validates_query_defaults_and_bounds() {
        let defaults = validate_query(&TimeBlockingQuery::default(), "2026-12-26").unwrap();
        assert_eq!(defaults, ("2026-12-26".to_string(), 540, 1020));

        let custom = validate_query(
            &TimeBlockingQuery {
                date: Some("2026-12-31".to_string()),
                work_start: Some(480),
                work_end: Some(1080),
            },
            "2026-12-26",
        )
        .unwrap();
        assert_eq!(custom, ("2026-12-31".to_string(), 480, 1080));

        assert!(validate_query(
            &TimeBlockingQuery {
                date: Some("2026-13-01".to_string()),
                ..Default::default()
            },
            "2026-12-26",
        )
        .is_err());

        assert!(validate_query(
            &TimeBlockingQuery {
                date: Some("2026-1-5".to_string()),
                ..Default::default()
            },
            "2026-12-26",
        )
        .is_err());

        assert!(validate_query(
            &TimeBlockingQuery {
                work_start: Some(1020),
                work_end: Some(540),
                ..Default::default()
            },
            "2026-12-26",
        )
        .is_err());

        assert!(validate_query(
            &TimeBlockingQuery {
                work_start: Some(600),
                work_end: Some(1500),
                ..Default::default()
            },
            "2026-12-26",
        )
        .is_err());
    }
}

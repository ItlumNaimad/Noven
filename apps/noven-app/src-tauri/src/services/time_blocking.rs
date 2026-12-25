use serde::{Deserialize, Serialize};

pub const DEFAULT_WORK_START_MIN: u32 = 9 * 60;
pub const DEFAULT_WORK_END_MIN: u32 = 18 * 60;
pub const MIN_FREE_WINDOW_MIN: u32 = 30;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TimeInterval {
    pub start_min: u32,
    pub end_min: u32,
    pub label: String,
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TimeConflict {
    pub a: TimeInterval,
    pub b: TimeInterval,
    pub overlap_start_min: u32,
    pub overlap_end_min: u32,
    pub overlap_minutes: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FreeWindow {
    pub start_min: u32,
    pub end_min: u32,
    pub duration_min: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DayCapacitySummary {
    pub total_busy_hours: f64,
    pub total_free_hours: f64,
    pub estimated_task_hours: f64,
    pub overloaded: bool,
    pub conflicts: Vec<TimeConflict>,
    pub free_windows: Vec<FreeWindow>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum GoogleCalendarSyncMode {
    #[default]
    ReadOnly,
    ReadWrite,
}

/// Phase 1 mapping configuration between a Noven project and a Google Calendar.
/// Contains strictly non-secret metadata; OAuth credentials/tokens are never stored here.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GoogleCalendarProjectMapping {
    pub project_id: String,
    pub calendar_id: String,
    pub calendar_label: String,
    pub sync_mode: GoogleCalendarSyncMode,
    pub enabled: bool,
}

impl GoogleCalendarProjectMapping {
    pub fn validate(&self) -> Result<(), String> {
        if self.project_id.trim().is_empty() {
            return Err("project_id nie może być puste".to_string());
        }
        if self.calendar_id.trim().is_empty() {
            return Err("calendar_id nie może być puste".to_string());
        }
        if self.calendar_label.trim().is_empty() {
            return Err("calendar_label nie może być puste".to_string());
        }
        Ok(())
    }
}

fn round_hours(minutes: u32) -> f64 {
    ((minutes as f64 / 60.0) * 100.0).round() / 100.0
}

fn clamp_interval(interval: &TimeInterval, work_start: u32, work_end: u32) -> Option<TimeInterval> {
    let start = interval.start_min.max(work_start);
    let end = interval.end_min.min(work_end);
    if end > start {
        Some(TimeInterval {
            start_min: start,
            end_min: end,
            label: interval.label.clone(),
            source: interval.source.clone(),
        })
    } else {
        None
    }
}

pub fn analyze_day_time_blocks(
    work_start_min: u32,
    work_end_min: u32,
    events: &[TimeInterval],
    task_blocks: &[TimeInterval],
    unscheduled_estimated_hours: f64,
) -> DayCapacitySummary {
    let estimated_task_hours =
        if unscheduled_estimated_hours.is_finite() && unscheduled_estimated_hours > 0.0 {
            ((unscheduled_estimated_hours) * 100.0).round() / 100.0
        } else {
            0.0
        };

    if work_end_min <= work_start_min {
        return DayCapacitySummary {
            total_busy_hours: 0.0,
            total_free_hours: 0.0,
            estimated_task_hours,
            overloaded: estimated_task_hours > 0.0,
            conflicts: Vec::new(),
            free_windows: Vec::new(),
        };
    }

    let mut clamped: Vec<TimeInterval> = events
        .iter()
        .chain(task_blocks.iter())
        .filter_map(|item| clamp_interval(item, work_start_min, work_end_min))
        .collect();

    clamped.sort_by(|a, b| a.start_min.cmp(&b.start_min).then(a.end_min.cmp(&b.end_min)));

    // Detect pairwise overlaps (back-to-back intervals where a.end_min == b.start_min are NOT conflicts)
    let mut conflicts = Vec::new();
    for i in 0..clamped.len() {
        for j in (i + 1)..clamped.len() {
            if clamped[j].start_min >= clamped[i].end_min {
                break;
            }
            let overlap_start = clamped[i].start_min.max(clamped[j].start_min);
            let overlap_end = clamped[i].end_min.min(clamped[j].end_min);
            if overlap_end > overlap_start {
                conflicts.push(TimeConflict {
                    a: clamped[i].clone(),
                    b: clamped[j].clone(),
                    overlap_start_min: overlap_start,
                    overlap_end_min: overlap_end,
                    overlap_minutes: overlap_end - overlap_start,
                });
            }
        }
    }

    // Merge overlapping or adjacent busy intervals
    let mut merged: Vec<(u32, u32)> = Vec::new();
    for item in &clamped {
        if let Some(last) = merged.last_mut() {
            if item.start_min <= last.1 {
                last.1 = last.1.max(item.end_min);
                continue;
            }
        }
        merged.push((item.start_min, item.end_min));
    }

    let total_busy_min: u32 = merged.iter().map(|(s, e)| e - s).sum();

    let mut free_windows = Vec::new();
    let mut cursor = work_start_min;
    for (busy_start, busy_end) in merged {
        if busy_start > cursor {
            let gap = busy_start - cursor;
            if gap >= MIN_FREE_WINDOW_MIN {
                free_windows.push(FreeWindow {
                    start_min: cursor,
                    end_min: busy_start,
                    duration_min: gap,
                });
            }
        }
        cursor = cursor.max(busy_end);
    }
    if work_end_min > cursor {
        let gap = work_end_min - cursor;
        if gap >= MIN_FREE_WINDOW_MIN {
            free_windows.push(FreeWindow {
                start_min: cursor,
                end_min: work_end_min,
                duration_min: gap,
            });
        }
    }

    let total_free_min: u32 = free_windows.iter().map(|w| w.duration_min).sum();
    let total_busy_hours = round_hours(total_busy_min);
    let total_free_hours = round_hours(total_free_min);
    let overloaded = estimated_task_hours > total_free_hours + 1e-9;

    DayCapacitySummary {
        total_busy_hours,
        total_free_hours,
        estimated_task_hours,
        overloaded,
        conflicts,
        free_windows,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn interval(start_min: u32, end_min: u32, label: &str, source: &str) -> TimeInterval {
        TimeInterval {
            start_min,
            end_min,
            label: label.to_string(),
            source: source.to_string(),
        }
    }

    #[test]
    fn detects_overlapping_events_and_task_blocks() {
        let events = vec![interval(9 * 60, 10 * 60 + 30, "Standup + Sync", "calendar")];
        let tasks = vec![interval(10 * 60, 11 * 60, "Spec review", "task")];

        let summary = analyze_day_time_blocks(9 * 60, 13 * 60, &events, &tasks, 1.5);

        assert_eq!(summary.conflicts.len(), 1);
        assert_eq!(summary.conflicts[0].overlap_start_min, 10 * 60);
        assert_eq!(summary.conflicts[0].overlap_end_min, 10 * 60 + 30);
        assert_eq!(summary.conflicts[0].overlap_minutes, 30);
        assert_eq!(summary.total_busy_hours, 2.0);
        assert_eq!(summary.total_free_hours, 2.0);
        assert!(!summary.overloaded);
    }

    #[test]
    fn back_to_back_events_have_no_conflicts() {
        let events = vec![
            interval(9 * 60, 10 * 60, "Block A", "calendar"),
            interval(10 * 60, 11 * 60 + 30, "Block B", "calendar"),
        ];

        let summary = analyze_day_time_blocks(9 * 60, 14 * 60, &events, &[], 2.0);

        assert!(summary.conflicts.is_empty());
        assert_eq!(summary.total_busy_hours, 2.5);
        assert_eq!(summary.total_free_hours, 2.5);
        assert_eq!(
            summary.free_windows,
            vec![FreeWindow {
                start_min: 11 * 60 + 30,
                end_min: 14 * 60,
                duration_min: 150,
            }]
        );
    }

    #[test]
    fn filters_out_free_gaps_shorter_than_30_minutes() {
        let events = vec![
            interval(9 * 60, 10 * 60, "Meeting 1", "calendar"),
            interval(10 * 60 + 20, 11 * 60, "Meeting 2", "calendar"), // 20m gap -> ignored
            interval(11 * 60 + 30, 12 * 60, "Meeting 3", "calendar"), // 30m gap -> kept
        ];

        let summary = analyze_day_time_blocks(9 * 60, 13 * 60, &events, &[], 0.0);

        assert_eq!(summary.free_windows.len(), 2);
        assert_eq!(summary.free_windows[0].start_min, 11 * 60);
        assert_eq!(summary.free_windows[0].duration_min, 30);
        assert_eq!(summary.free_windows[1].start_min, 12 * 60);
        assert_eq!(summary.free_windows[1].duration_min, 60);
        assert_eq!(summary.total_free_hours, 1.5);
    }

    #[test]
    fn detects_overload_threshold_accurately() {
        let events = vec![interval(9 * 60, 15 * 60, "Workshops", "calendar")];

        let at_limit = analyze_day_time_blocks(9 * 60, 18 * 60, &events, &[], 3.0);
        assert!(!at_limit.overloaded);

        let over_limit = analyze_day_time_blocks(9 * 60, 18 * 60, &events, &[], 3.25);
        assert!(over_limit.overloaded);
        assert_eq!(over_limit.total_free_hours, 3.0);
        assert_eq!(over_limit.estimated_task_hours, 3.25);
    }

    #[test]
    fn clamps_intervals_and_handles_invalid_workday() {
        let events = vec![interval(7 * 60, 10 * 60, "Early", "calendar")];
        let clamped = analyze_day_time_blocks(9 * 60, 11 * 60, &events, &[], 0.0);
        assert_eq!(clamped.total_busy_hours, 1.0);
        assert_eq!(clamped.total_free_hours, 1.0);

        let invalid = analyze_day_time_blocks(18 * 60, 9 * 60, &events, &[], 1.0);
        assert_eq!(invalid.total_busy_hours, 0.0);
        assert_eq!(invalid.total_free_hours, 0.0);
        assert!(invalid.overloaded);
    }

    #[test]
    fn validates_and_round_trips_gcal_project_mapping() {
        let mapping = GoogleCalendarProjectMapping {
            project_id: "proj-noven".to_string(),
            calendar_id: "primary".to_string(),
            calendar_label: "Praca / Noven".to_string(),
            sync_mode: GoogleCalendarSyncMode::ReadWrite,
            enabled: true,
        };
        assert!(mapping.validate().is_ok());

        let json = serde_json::to_string(&mapping).expect("serialize mapping");
        assert!(json.contains("\"sync_mode\":\"read_write\""));
        let decoded: GoogleCalendarProjectMapping =
            serde_json::from_str(&json).expect("deserialize mapping");
        assert_eq!(decoded, mapping);

        let ro_default = GoogleCalendarSyncMode::default();
        assert_eq!(ro_default, GoogleCalendarSyncMode::ReadOnly);

        let invalid = GoogleCalendarProjectMapping {
            project_id: "   ".to_string(),
            calendar_id: "".to_string(),
            calendar_label: "".to_string(),
            sync_mode: GoogleCalendarSyncMode::ReadOnly,
            enabled: false,
        };
        assert!(invalid.validate().is_err());
    }
}

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::str::FromStr;

fn default_color() -> String {
    "#6366f1".to_string()
}

fn default_priority() -> Priority {
    Priority::None
}

fn default_source() -> String {
    "ui".to_string()
}

fn default_sync_status() -> String {
    "synced".to_string()
}

fn default_event_type() -> String {
    "event".to_string()
}

fn default_all_day() -> bool {
    true
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Project {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub short_desc: String,
    #[serde(default)]
    pub icon_path: Option<String>,
    #[serde(default = "default_color")]
    pub color: String,
    #[serde(default)]
    pub detailed_doc: Option<String>,
    #[serde(default)]
    pub has_sprints: bool,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub last_opened_at: Option<String>,
    #[serde(default)]
    pub sort_order: i32,
    #[serde(default)]
    pub is_archived: bool,
    #[serde(default)]
    pub cover_image: Option<String>,
    #[serde(default)]
    pub project_dir: Option<String>,
    #[serde(default)]
    pub target_date: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct KanbanColumn {
    pub id: String,
    pub project_id: String,
    pub name: String,
    #[serde(default = "default_color")]
    pub color: String,
    #[serde(default)]
    pub sort_order: i32,
    #[serde(default)]
    pub is_done: bool,
    #[serde(default)]
    pub is_start: bool,
    #[serde(default)]
    pub wip_limit: i32,
    #[serde(default)]
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Priority {
    None,
    Low,
    Medium,
    High,
    Critical,
}

impl Priority {
    pub fn as_str(&self) -> &'static str {
        match self {
            Priority::None => "none",
            Priority::Low => "low",
            Priority::Medium => "medium",
            Priority::High => "high",
            Priority::Critical => "critical",
        }
    }
}

impl FromStr for Priority {
    type Err = ();

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.trim().to_ascii_lowercase().as_str() {
            "low" => Ok(Priority::Low),
            "medium" => Ok(Priority::Medium),
            "high" => Ok(Priority::High),
            "critical" => Ok(Priority::Critical),
            _ => Ok(Priority::None),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Task {
    pub id: String,
    #[serde(default)]
    pub short_id: Option<String>,
    pub project_id: String,
    pub column_id: String,
    #[serde(default)]
    pub sprint_id: Option<String>,
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_priority")]
    pub priority: Priority,
    #[serde(default)]
    pub sort_order: i32,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub completed_at: Option<String>,
    #[serde(default)]
    pub due_date: Option<String>,
    #[serde(default)]
    pub estimated_hours: Option<f64>,
    #[serde(default)]
    pub actual_hours: Option<f64>,
    #[serde(default)]
    pub is_active: bool,
    #[serde(default)]
    pub nvt_source_id: Option<String>,
    #[serde(default)]
    pub nvt_checkbox_id: Option<String>,
    #[serde(default = "default_source")]
    pub source: String,
    #[serde(default = "default_sync_status")]
    pub sync_status: String,
    #[serde(default)]
    pub assignee_id: Option<String>,
    #[serde(default)]
    pub scheduled_date: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Sprint {
    pub id: String,
    pub project_id: String,
    pub name: String,
    #[serde(default)]
    pub goal: String,
    pub start_date: String,
    pub end_date: String,
    #[serde(default)]
    pub is_active: bool,
    #[serde(default)]
    pub is_completed: bool,
    #[serde(default)]
    pub velocity: Option<f64>,
    #[serde(default)]
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TaskMovement {
    pub id: String,
    pub task_id: String,
    pub from_column_id: Option<String>,
    pub to_column_id: String,
    pub moved_at: String,
    #[serde(default)]
    pub source: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DailyStat {
    pub id: String,
    pub project_id: String,
    pub date: String,
    pub tasks_completed: i32,
    pub tasks_created: i32,
    pub tasks_moved: i32,
    pub hours_logged: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Note {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub content: String,
    pub content_hash: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub folder: Option<String>,
    #[serde(default)]
    pub file_path: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct NoteLink {
    pub id: String,
    pub from_note_id: String,
    pub to_note_id: String,
    pub link_type: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TeamMember {
    pub id: String,
    pub name: String,
    pub role: String,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default = "default_color")]
    pub avatar_color: String,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CalendarEvent {
    pub id: String,
    #[serde(default)]
    pub short_id: Option<String>,
    #[serde(default)]
    pub project_id: Option<String>,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub event_date: String,
    #[serde(default)]
    pub end_date: Option<String>,
    #[serde(default = "default_event_type")]
    pub event_type: String,
    #[serde(default = "default_color")]
    pub color: String,
    #[serde(default = "default_all_day")]
    pub all_day: bool,
    #[serde(default)]
    pub location: String,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CockpitProjectSummary {
    pub id: String,
    pub name: String,
    pub color: String,
    pub cover_image: Option<String>,
    pub short_desc: String,
    pub target_date: Option<String>,
    pub total_tasks: i64,
    pub completed_tasks: i64,
    pub progress_percent: f64,
    pub days_remaining: Option<i64>,
    pub status: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DaySchedule {
    pub date: String,
    pub day_name: String,
    pub is_today: bool,
    pub tasks: Vec<Task>,
    pub events: Vec<CalendarEvent>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DailyCockpitData {
    pub projects: Vec<CockpitProjectSummary>,
    pub today_tasks: Vec<Task>,
    pub week_schedule: Vec<DaySchedule>,
    pub upcoming_events: Vec<CalendarEvent>,
    pub urgent_tasks: Vec<Task>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub struct NvThemeV1 {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    pub variant: String,
    #[serde(default)]
    pub author: Option<String>,
    #[serde(default)]
    pub ui_tokens: HashMap<String, String>,
    #[serde(default)]
    pub syntax_tokens: HashMap<String, String>,
    #[serde(default)]
    pub terminal_ansi: HashMap<String, String>,
    #[serde(default)]
    pub icon_overrides: HashMap<String, String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub struct ContextColumnSummary {
    pub id: String,
    pub name: String,
    #[serde(default = "default_color")]
    pub color: String,
    #[serde(default)]
    pub is_done: bool,
    #[serde(default)]
    pub tasks_count: usize,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub struct ContextTaskSummary {
    #[serde(default)]
    pub short_id: Option<String>,
    pub title: String,
    pub column_id: String,
    #[serde(default)]
    pub column_name: String,
    #[serde(default = "default_priority")]
    pub priority: Priority,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub completed_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default, PartialEq, Eq)]
pub struct TasksSummary {
    pub total: usize,
    pub open: usize,
    pub done: usize,
    pub overdue: usize,
    #[serde(default)]
    pub by_id: HashMap<String, ContextTaskSummary>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub struct NoteIndexEntry {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub folder: Option<String>,
    #[serde(default)]
    pub file_path: Option<String>,
    #[serde(default)]
    pub content_hash: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ProjectContext {
    pub project: Project,
    #[serde(default)]
    pub columns: Vec<ContextColumnSummary>,
    #[serde(default)]
    pub active_sprint: Option<Sprint>,
    #[serde(default)]
    pub tasks_summary: TasksSummary,
    #[serde(default)]
    pub notes_index: Vec<NoteIndexEntry>,
    #[serde(default)]
    pub active_locks: Vec<crate::locks::LockEntry>,
}

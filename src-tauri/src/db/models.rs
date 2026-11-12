use serde::{Deserialize, Serialize};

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

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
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




fn default_event_type() -> String {
    "event".to_string()
}

fn default_all_day() -> bool {
    true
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

fn default_sync_direction() -> String {
    "bidirectional".to_string()
}

fn default_open_state() -> String {
    "open".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GitHubIntegration {
    pub id: String,
    pub project_id: String,
    pub repo_owner: String,
    pub repo_name: String,
    #[serde(default)]
    pub project_v2_number: Option<i64>,
    #[serde(default)]
    pub project_v2_node_id: Option<String>,
    #[serde(default = "default_sync_direction")]
    pub sync_direction: String,
    #[serde(default)]
    pub auto_sync_interval_mins: i32,
    #[serde(default = "default_true")]
    pub sync_labels: bool,
    #[serde(default = "default_true")]
    pub sync_milestones: bool,
    #[serde(default)]
    pub last_synced_at: Option<String>,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GitHubColumnMapping {
    pub id: String,
    pub integration_id: String,
    pub column_id: String,
    pub github_status_name: String,
    #[serde(default = "default_open_state")]
    pub github_state: String,
    #[serde(default)]
    pub status_label: Option<String>,
    #[serde(default)]
    pub github_field_option_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GitHubTaskLink {
    pub task_id: String,
    pub integration_id: String,
    pub github_issue_id: i64,
    pub github_issue_number: i64,
    pub github_node_id: String,
    #[serde(default)]
    pub github_project_item_id: Option<String>,
    pub github_html_url: String,
    pub github_updated_at: String,
    pub local_hash_at_sync: String,
    pub last_synced_at: String,
    #[serde(default = "default_sync_status")]
    pub sync_status: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GitHubAuthStatus {
    pub is_authenticated: bool,
    pub username: Option<String>,
    pub avatar_url: Option<String>,
    pub auth_method: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GitHubRepoInfo {
    pub id: i64,
    pub name: String,
    pub full_name: String,
    pub owner: String,
    pub is_private: bool,
    pub html_url: String,
    pub description: Option<String>,
    pub open_issues_count: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GitHubSyncSummary {
    pub pulled_issues: usize,
    pub pushed_tasks: usize,
    pub updated_tasks: usize,
    pub closed_issues: usize,
    pub conflicts: usize,
    pub message: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GitHubConflictDetail {
    pub task_id: String,
    pub github_issue_number: i64,
    pub github_html_url: String,
    pub local_title: String,
    pub local_description: String,
    pub local_column_name: String,
    pub local_updated_at: String,
    pub remote_title: String,
    pub remote_description: String,
    pub remote_state: String,
    pub remote_updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct NovusConversation {
    pub id: String,
    #[serde(default)]
    pub project_id: Option<String>,
    #[serde(default)]
    pub project_name: Option<String>,
    pub title: String,
    pub spectrum_mode: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub message_count: i32,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct NovusStoredMessage {
    pub id: String,
    pub conversation_id: String,
    pub role: String,
    pub content: String,
    #[serde(default)]
    pub problems_json: String,
    #[serde(default)]
    pub related_notes_json: String,
    #[serde(default)]
    pub related_tasks_json: String,
    #[serde(default)]
    pub suggested_tasks_json: String,
    #[serde(default)]
    pub spectrum_mode: Option<String>,
    #[serde(default)]
    pub model_name: Option<String>,
    pub created_at: String,
}

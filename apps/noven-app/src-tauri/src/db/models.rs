pub use noven_core::models::{
    CalendarEvent, CockpitProjectSummary, DailyCockpitData, DailyStat, DaySchedule, KanbanColumn,
    Note, NoteLink, Priority, Project, Sprint, Task, TaskMovement, TeamMember,
};
use serde::{Deserialize, Serialize};

fn default_sync_direction() -> String {
    "bidirectional".to_string()
}

fn default_open_state() -> String {
    "open".to_string()
}

fn default_true() -> bool {
    true
}

fn default_sync_status() -> String {
    "synced".to_string()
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

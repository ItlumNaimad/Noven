use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub short_desc: String,
    pub icon_path: Option<String>,
    pub color: String,
    pub detailed_doc: Option<String>,
    pub has_sprints: bool,
    pub created_at: String,
    pub updated_at: String,
    pub last_opened_at: Option<String>,
    pub sort_order: i32,
    pub is_archived: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct KanbanColumn {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub color: String,
    pub sort_order: i32,
    pub is_done: bool,
    pub is_start: bool,
    pub wip_limit: i32,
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

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Task {
    pub id: String,
    pub project_id: String,
    pub column_id: String,
    pub sprint_id: Option<String>,
    pub title: String,
    pub description: String,
    pub priority: Priority,
    pub sort_order: i32,
    pub created_at: String,
    pub updated_at: String,
    pub completed_at: Option<String>,
    pub due_date: Option<String>,
    pub estimated_hours: Option<f64>,
    pub actual_hours: Option<f64>,
    pub is_active: bool,
    pub source: String,
    pub sync_status: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Sprint {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub goal: String,
    pub start_date: String,
    pub end_date: String,
    pub is_active: bool,
    pub is_completed: bool,
    pub velocity: Option<f64>,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TaskMovement {
    pub id: String,
    pub task_id: String,
    pub from_column_id: Option<String>,
    pub to_column_id: String,
    pub moved_at: String,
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
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct NoteLink {
    pub id: String,
    pub from_note_id: String,
    pub to_note_id: String,
    pub link_type: String,
}


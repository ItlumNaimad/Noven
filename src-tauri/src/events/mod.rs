use serde::{Deserialize, Serialize};
use std::fmt;
use std::str::FromStr;
use std::sync::{Arc, RwLock};
use tauri::Emitter;
use tokio::sync::broadcast;

pub use crate::api_server::ws::NovenEvent;
use crate::db::models::{CalendarEvent, Note, Project, Sprint, Task};

/// Identyfikacja źródła pochodzenia zmiany w systemie zgodnie ze specyfikacją AGENTS.md (P4)
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    Ui,
    Freebuff,
    Kimi,
    Antigravity,
    Qodex,
    Novus,
    NvtEditor,
    Mcp,
    System,
}

impl fmt::Display for Source {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let s = match self {
            Source::Ui => "ui",
            Source::Freebuff => "freebuff",
            Source::Kimi => "kimi",
            Source::Antigravity => "antigravity",
            Source::Qodex => "qodex",
            Source::Novus => "novus",
            Source::NvtEditor => "nvt_editor",
            Source::Mcp => "mcp",
            Source::System => "system",
        };
        write!(f, "{}", s)
    }
}

impl FromStr for Source {
    type Err = std::convert::Infallible;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        let lower = s.trim().to_ascii_lowercase();
        Ok(match lower.as_str() {
            "ui" => Source::Ui,
            "freebuff" => Source::Freebuff,
            "kimi" => Source::Kimi,
            "antigravity" => Source::Antigravity,
            "qodex" => Source::Qodex,
            "novus" => Source::Novus,
            "nvt_editor" | "nvt" => Source::NvtEditor,
            "mcp" => Source::Mcp,
            _ => Source::System,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskMovedPayload {
    pub task: Task,
    pub from_column_id: String,
    pub to_column_id: String,
}

/// Zunifikowane zdarzenia domenowe systemu Noven
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", content = "payload")]
pub enum DomainEvent {
    #[serde(rename = "task.created")]
    TaskCreated(Task),
    #[serde(rename = "task.updated")]
    TaskUpdated(Task),
    #[serde(rename = "task.moved")]
    TaskMoved(TaskMovedPayload),
    #[serde(rename = "task.deleted")]
    TaskDeleted { id: String, project_id: String },
    #[serde(rename = "note.created")]
    NoteCreated(Note),
    #[serde(rename = "note.updated")]
    NoteUpdated(Note),
    #[serde(rename = "note.deleted")]
    NoteDeleted { id: String, project_id: String },
    #[serde(rename = "sprint.created")]
    SprintCreated(Sprint),
    #[serde(rename = "sprint.started")]
    SprintStarted(Sprint),
    #[serde(rename = "sprint.ended")]
    SprintEnded(Sprint),
    #[serde(rename = "project.created")]
    ProjectCreated(Project),
    #[serde(rename = "project.updated")]
    ProjectUpdated(Project),
    #[serde(rename = "project.deleted")]
    ProjectDeleted { id: String },
    #[serde(rename = "vault.changed")]
    VaultChanged { project_id: String },
    #[serde(rename = "calendar.created")]
    CalendarCreated(CalendarEvent),
    #[serde(rename = "calendar.updated")]
    CalendarUpdated(CalendarEvent),
    #[serde(rename = "calendar.deleted")]
    CalendarDeleted {
        id: String,
        short_id: Option<String>,
    },
    #[serde(rename = "calendar.imported")]
    CalendarImported {
        imported_count: usize,
        project_id: Option<String>,
    },
}

impl DomainEvent {
    pub fn event_type(&self) -> &'static str {
        match self {
            DomainEvent::TaskCreated(_) => "task.created",
            DomainEvent::TaskUpdated(_) => "task.updated",
            DomainEvent::TaskMoved(_) => "task.moved",
            DomainEvent::TaskDeleted { .. } => "task.deleted",
            DomainEvent::NoteCreated(_) => "note.created",
            DomainEvent::NoteUpdated(_) => "note.updated",
            DomainEvent::NoteDeleted { .. } => "note.deleted",
            DomainEvent::SprintCreated(_) => "sprint.created",
            DomainEvent::SprintStarted(_) => "sprint.started",
            DomainEvent::SprintEnded(_) => "sprint.ended",
            DomainEvent::ProjectCreated(_) => "project.created",
            DomainEvent::ProjectUpdated(_) => "project.updated",
            DomainEvent::ProjectDeleted { .. } => "project.deleted",
            DomainEvent::VaultChanged { .. } => "vault.changed",
            DomainEvent::CalendarCreated(_) => "calendar.created",
            DomainEvent::CalendarUpdated(_) => "calendar.updated",
            DomainEvent::CalendarDeleted { .. } => "calendar.deleted",
            DomainEvent::CalendarImported { .. } => "calendar.imported",
        }
    }

    pub fn to_payload_value(&self) -> serde_json::Value {
        match self {
            DomainEvent::TaskCreated(t) | DomainEvent::TaskUpdated(t) => {
                serde_json::to_value(t).unwrap_or(serde_json::Value::Null)
            }
            DomainEvent::TaskMoved(m) => {
                serde_json::to_value(m).unwrap_or(serde_json::Value::Null)
            }
            DomainEvent::TaskDeleted { id, project_id } => {
                serde_json::json!({ "id": id, "project_id": project_id })
            }
            DomainEvent::NoteCreated(n) | DomainEvent::NoteUpdated(n) => {
                serde_json::to_value(n).unwrap_or(serde_json::Value::Null)
            }
            DomainEvent::NoteDeleted { id, project_id } => {
                serde_json::json!({ "id": id, "project_id": project_id })
            }
            DomainEvent::SprintCreated(s)
            | DomainEvent::SprintStarted(s)
            | DomainEvent::SprintEnded(s) => {
                serde_json::to_value(s).unwrap_or(serde_json::Value::Null)
            }
            DomainEvent::ProjectCreated(p) | DomainEvent::ProjectUpdated(p) => {
                serde_json::to_value(p).unwrap_or(serde_json::Value::Null)
            }
            DomainEvent::ProjectDeleted { id } => {
                serde_json::json!({ "id": id })
            }
            DomainEvent::VaultChanged { project_id } => {
                serde_json::json!({ "project_id": project_id })
            }
            DomainEvent::CalendarCreated(ev) | DomainEvent::CalendarUpdated(ev) => {
                serde_json::to_value(ev).unwrap_or(serde_json::Value::Null)
            }
            DomainEvent::CalendarDeleted { id, short_id } => {
                serde_json::json!({ "id": id, "short_id": short_id })
            }
            DomainEvent::CalendarImported {
                imported_count,
                project_id,
            } => {
                serde_json::json!({ "imported_count": imported_count, "project_id": project_id })
            }
        }
    }
}

/// Centralna szyna zdarzeń łącząca WebSocket (agenci AI CLI) oraz Tauri IPC (interfejs aplikacji)
#[derive(Clone)]
pub struct EventBus {
    sender: broadcast::Sender<NovenEvent>,
    app_handle: Arc<RwLock<Option<tauri::AppHandle>>>,
}

impl EventBus {
    pub fn new(capacity: usize) -> Self {
        let (sender, _) = broadcast::channel(capacity);
        Self {
            sender,
            app_handle: Arc::new(RwLock::new(None)),
        }
    }

    pub fn set_app_handle(&self, handle: tauri::AppHandle) {
        if let Ok(mut lock) = self.app_handle.write() {
            *lock = Some(handle);
        }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<NovenEvent> {
        self.sender.subscribe()
    }

    pub fn sender(&self) -> broadcast::Sender<NovenEvent> {
        self.sender.clone()
    }

    pub fn publish(&self, event: DomainEvent, source: Source) {
        let event_type = event.event_type();
        let payload = event.to_payload_value();
        let noven_event = NovenEvent::new(event_type, payload.clone(), &source.to_string());

        // 1. Nadawanie do WebSocket (agenci CLI: Freebuff, Kimi, Qodex itp.)
        let _ = self.sender.send(noven_event.clone());

        // 2. Emisja zdarzeń reaktywnych do desktopowego UI Tauri
        if let Ok(guard) = self.app_handle.read() {
            if let Some(ref handle) = *guard {
                let _ = handle.emit("noven-event", &noven_event);
                let _ = handle.emit(&format!("noven:{}", event_type), &noven_event);

                // Emisja eventów kompatybilnych wstecznie dla komponentów SolidJS
                match event_type {
                    "task.created" => {
                        let _ = handle.emit("task-created", ());
                    }
                    "task.moved" => {
                        let _ = handle.emit("task-moved", &payload);
                    }
                    "task.updated" => {
                        let _ = handle.emit("task-updated", &payload);
                    }
                    "task.deleted" => {
                        let _ = handle.emit("task-deleted", &payload);
                        let _ = handle.emit("task-updated", &payload);
                    }
                    "calendar.created"
                    | "calendar.updated"
                    | "calendar.deleted"
                    | "calendar.imported" => {
                        let _ = handle.emit("calendar-updated", &payload);
                    }
                    "note.created" | "note.updated" | "note.deleted" => {
                        if let Some(nid) = payload.get("id").and_then(|v| v.as_str()) {
                            let _ = handle.emit("note-updated", nid);
                        }
                    }
                    "vault.changed" => {
                        let _ = handle.emit("vault-changed", &payload);
                    }
                    _ => {}
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_source_serialization_and_parsing() {
        assert_eq!(Source::Ui.to_string(), "ui");
        assert_eq!("freebuff".parse::<Source>().unwrap(), Source::Freebuff);
        assert_eq!("mcp".parse::<Source>().unwrap(), Source::Mcp);
        assert_eq!("unknown".parse::<Source>().unwrap(), Source::System);
    }

    #[test]
    fn test_event_bus_broadcast_without_tauri() {
        let bus = EventBus::new(10);
        let mut rx = bus.subscribe();

        bus.publish(
            DomainEvent::VaultChanged {
                project_id: "test-proj-123".to_string(),
            },
            Source::Freebuff,
        );

        let received = rx.try_recv().expect("Event should be received on channel");
        assert_eq!(received.event_type, "vault.changed");
        assert_eq!(received.source, "freebuff");
        assert_eq!(
            received.payload.get("project_id").and_then(|v| v.as_str()),
            Some("test-proj-123")
        );
    }

    #[test]
    fn test_calendar_events_broadcast() {
        let bus = EventBus::new(10);
        let mut rx = bus.subscribe();

        bus.publish(
            DomainEvent::CalendarDeleted {
                id: "ev-1".to_string(),
                short_id: Some("E-1".to_string()),
            },
            Source::Mcp,
        );

        let received = rx.try_recv().expect("CalendarDeleted should broadcast");
        assert_eq!(received.event_type, "calendar.deleted");
        assert_eq!(received.source, "mcp");
        assert_eq!(received.payload.get("id").and_then(|v| v.as_str()), Some("ev-1"));

        bus.publish(
            DomainEvent::CalendarImported {
                imported_count: 3,
                project_id: Some("proj-9".to_string()),
            },
            Source::Mcp,
        );

        let received_imp = rx.try_recv().expect("CalendarImported should broadcast");
        assert_eq!(received_imp.event_type, "calendar.imported");
        assert_eq!(
            received_imp.payload.get("imported_count").and_then(|v| v.as_u64()),
            Some(3)
        );
    }
}

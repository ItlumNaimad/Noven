use serde::{Deserialize, Serialize};
use std::sync::{Arc, RwLock};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ActiveUiContext {
    pub project_id: Option<String>,
    pub active_view: Option<String>,
    pub active_note_id: Option<String>,
    pub active_task_id: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Clone, Default)]
pub struct ActiveContextStore {
    inner: Arc<RwLock<ActiveUiContext>>,
}

impl ActiveContextStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn get(&self) -> ActiveUiContext {
        self.inner
            .read()
            .unwrap_or_else(|p| p.into_inner())
            .clone()
    }

    pub fn set(
        &self,
        project_id: Option<String>,
        active_view: Option<String>,
        active_note_id: Option<String>,
        active_task_id: Option<String>,
    ) -> ActiveUiContext {
        let next = ActiveUiContext {
            project_id: clean_opt(project_id),
            active_view: clean_opt(active_view),
            active_note_id: clean_opt(active_note_id),
            active_task_id: clean_opt(active_task_id),
            updated_at: Some(chrono::Utc::now().to_rfc3339()),
        };
        let mut guard = self.inner.write().unwrap_or_else(|p| p.into_inner());
        *guard = next.clone();
        next
    }
}

fn clean_opt(val: Option<String>) -> Option<String> {
    val.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_active_context_store_set_and_get() {
        let store = ActiveContextStore::new();
        let initial = store.get();
        assert!(initial.project_id.is_none());
        assert!(initial.updated_at.is_none());

        let updated = store.set(
            Some("proj-1".to_string()),
            Some("notes".to_string()),
            Some("note-9".to_string()),
            Some("  ".to_string()),
        );
        assert_eq!(updated.project_id.as_deref(), Some("proj-1"));
        assert_eq!(updated.active_view.as_deref(), Some("notes"));
        assert_eq!(updated.active_note_id.as_deref(), Some("note-9"));
        assert!(updated.active_task_id.is_none());
        assert!(updated.updated_at.is_some());

        let read_back = store.get();
        assert_eq!(read_back, updated);
    }
}

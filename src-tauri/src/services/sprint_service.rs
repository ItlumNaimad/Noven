use crate::db::connection::Database;
use crate::db::models::{Sprint, Task};
use crate::db::sprints;
use crate::errors::AppError;
use crate::events::{DomainEvent, EventBus, Source};

pub struct SprintService;

impl SprintService {
    pub fn list_sprints(db: &Database, project_id: &str) -> Result<Vec<Sprint>, AppError> {
        sprints::list_sprints(db, project_id).map_err(AppError::from)
    }

    pub fn get_active_sprint(db: &Database, project_id: &str) -> Result<Option<Sprint>, AppError> {
        sprints::get_active_sprint(db, Some(project_id)).map_err(AppError::from)
    }

    pub fn get_sprint_tasks(db: &Database, sprint_id: &str) -> Result<Vec<Task>, AppError> {
        sprints::get_sprint_tasks(db, sprint_id).map_err(AppError::from)
    }

    pub fn create_sprint(
        db: &Database,
        bus: &EventBus,
        mut sprint: Sprint,
        source: Source,
    ) -> Result<Sprint, AppError> {
        if sprint.name.trim().is_empty() {
            return Err(AppError::Validation("Nazwa sprintu nie może być pusta".to_string()));
        }

        if sprint.id.trim().is_empty() {
            sprint.id = uuid::Uuid::new_v4().to_string();
        }

        sprint.created_at = chrono::Utc::now().to_rfc3339();

        sprints::create_sprint(db, sprint.clone())?;
        bus.publish(DomainEvent::SprintCreated(sprint.clone()), source);
        Ok(sprint)
    }

    pub fn start_sprint(
        db: &Database,
        bus: &EventBus,
        sprint_id: &str,
        project_id: &str,
        source: Source,
    ) -> Result<(), AppError> {
        sprints::start_sprint(db, sprint_id, project_id)?;
        if let Ok(Some(sprint)) = sprints::get_active_sprint(db, Some(project_id)) {
            bus.publish(DomainEvent::SprintStarted(sprint), source);
        }
        Ok(())
    }

    pub fn end_sprint(
        db: &Database,
        bus: &EventBus,
        sprint_id: &str,
        project_id: &str,
        velocity: Option<f64>,
        source: Source,
    ) -> Result<(), AppError> {
        sprints::end_sprint(db, sprint_id, project_id, velocity)?;
        // Pobierz ukończony sprint
        let sprint_list = sprints::list_sprints(db, project_id)?;
        if let Some(sprint) = sprint_list.into_iter().find(|s| s.id == sprint_id) {
            bus.publish(DomainEvent::SprintEnded(sprint), source);
        }
        Ok(())
    }

    pub fn delete_sprint(db: &Database, sprint_id: &str) -> Result<(), AppError> {
        sprints::delete_sprint(db, sprint_id).map_err(AppError::from)
    }
}

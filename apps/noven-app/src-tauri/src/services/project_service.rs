use crate::db::connection::Database;
use crate::db::models::Project;
use crate::db::projects;
use crate::errors::AppError;
use crate::events::{DomainEvent, EventBus, Source};

pub struct ProjectService;

impl ProjectService {
    pub fn list_projects(db: &Database) -> Result<Vec<Project>, AppError> {
        projects::list_projects(db).map_err(AppError::from)
    }

    pub fn get_project(db: &Database, project_id: &str) -> Result<Project, AppError> {
        projects::get_project(db, project_id).map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                AppError::NotFound(format!("Nie znaleziono projektu o id {}", project_id))
            }
            other => AppError::from(other),
        })
    }

    pub fn create_project(
        db: &Database,
        bus: &EventBus,
        mut project: Project,
        source: Source,
    ) -> Result<Project, AppError> {
        if project.name.trim().is_empty() {
            return Err(AppError::Validation("Nazwa projektu nie może być pusta".to_string()));
        }

        if project.id.trim().is_empty() {
            project.id = uuid::Uuid::new_v4().to_string();
        }

        let now = chrono::Utc::now().to_rfc3339();
        project.created_at = now.clone();
        project.updated_at = now;

        projects::create_project(db, project.clone())?;
        bus.publish(DomainEvent::ProjectCreated(project.clone()), source);
        Ok(project)
    }

    pub fn update_project(
        db: &Database,
        bus: &EventBus,
        project: Project,
        source: Source,
    ) -> Result<Project, AppError> {
        projects::update_project(db, project.clone())?;
        bus.publish(DomainEvent::ProjectUpdated(project.clone()), source);
        Ok(project)
    }

    pub fn delete_project(
        db: &Database,
        bus: &EventBus,
        project_id: &str,
        source: Source,
    ) -> Result<(), AppError> {
        projects::delete_project(db, project_id)?;
        bus.publish(
            DomainEvent::ProjectDeleted {
                id: project_id.to_string(),
            },
            source,
        );
        Ok(())
    }
}

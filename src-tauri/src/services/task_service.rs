use crate::db::connection::Database;
use crate::db::models::Task;
use crate::db::tasks;
use crate::errors::AppError;
use crate::events::{DomainEvent, EventBus, Source, TaskMovedPayload};

pub struct TaskService;

impl TaskService {
    pub fn get_task(db: &Database, task_id: &str) -> Result<Task, AppError> {
        tasks::get_task(db, task_id).map_err(AppError::from)
    }

    pub fn list_tasks(db: &Database, project_id: &str) -> Result<Vec<Task>, AppError> {
        tasks::list_tasks(db, project_id).map_err(AppError::from)
    }

    pub fn list_all_tasks(db: &Database) -> Result<Vec<Task>, AppError> {
        tasks::list_all_tasks(db).map_err(AppError::from)
    }

    pub fn create_task(
        db: &Database,
        bus: &EventBus,
        mut task: Task,
        source: Source,
    ) -> Result<Task, AppError> {
        if task.title.trim().is_empty() {
            return Err(AppError::Validation("Tytuł zadania nie może być pusty".to_string()));
        }

        if task.id.trim().is_empty() {
            task.id = uuid::Uuid::new_v4().to_string();
        }

        task.source = source.to_string();

        let created_task = tasks::create_task(db, task)?;
        bus.publish(DomainEvent::TaskCreated(created_task.clone()), source);
        Ok(created_task)
    }

    pub fn create_tasks_batch(
        db: &Database,
        bus: &EventBus,
        tasks_list: Vec<Task>,
        source: Source,
    ) -> Result<Vec<Task>, AppError> {
        // Wszystkie zadania tworzone są atomowo w jednej transakcji SQLite (DATA-02)
        let created_tasks = db.transaction(|tx| {
            let mut out = Vec::with_capacity(tasks_list.len());
            for mut t in tasks_list {
                if t.id.trim().is_empty() {
                    t.id = uuid::Uuid::new_v4().to_string();
                }
                t.source = source.to_string();
                let created = tasks::create_task_tx(tx, t)?;
                out.push(created);
            }
            Ok(out)
        })?;

        for t in &created_tasks {
            bus.publish(DomainEvent::TaskCreated(t.clone()), source);
        }

        Ok(created_tasks)
    }

    pub fn update_task(
        db: &Database,
        bus: &EventBus,
        task: Task,
        source: Source,
    ) -> Result<Task, AppError> {
        tasks::update_task(db, task.clone())?;
        bus.publish(DomainEvent::TaskUpdated(task.clone()), source);
        Ok(task)
    }

    pub fn move_task(
        db: &Database,
        bus: &EventBus,
        task_id: &str,
        target_column_id: &str,
        sort_order: i32,
        source: Source,
    ) -> Result<Task, AppError> {
        // Pobierz starą kolumnę przed ruchem
        let old_task = tasks::get_task(db, task_id)?;
        let from_col = old_task.column_id.clone();

        let moved = tasks::move_task(db, task_id, target_column_id, sort_order, &source.to_string())?;

        bus.publish(
            DomainEvent::TaskMoved(TaskMovedPayload {
                task: moved.clone(),
                from_column_id: from_col,
                to_column_id: target_column_id.to_string(),
            }),
            source,
        );

        Ok(moved)
    }

    pub fn delete_task(
        db: &Database,
        bus: &EventBus,
        task_id: &str,
        project_id: Option<&str>,
        source: Source,
    ) -> Result<(), AppError> {
        let real_task = tasks::get_task(db, task_id)?;
        let pid = project_id.unwrap_or(&real_task.project_id).to_string();
        let tid = real_task.id.clone();

        tasks::delete_task(db, &tid)?;

        bus.publish(
            DomainEvent::TaskDeleted {
                id: tid,
                project_id: pid,
            },
            source,
        );

        Ok(())
    }
}

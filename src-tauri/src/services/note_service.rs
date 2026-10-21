use crate::db::connection::Database;
use crate::db::models::Note;
use crate::db::notes;
use crate::errors::AppError;
use crate::events::{DomainEvent, EventBus, Source};

pub struct NoteService;

impl NoteService {
    pub fn list_notes(db: &Database, project_id: &str) -> Result<Vec<Note>, AppError> {
        db.read(|conn| notes::list_notes(conn, project_id)).map_err(AppError::from)
    }

    pub fn list_all_notes(db: &Database, limit: u32) -> Result<Vec<Note>, AppError> {
        db.read(|conn| notes::list_all_notes(conn, limit)).map_err(AppError::from)
    }

    pub fn get_note(db: &Database, note_id: &str) -> Result<Note, AppError> {
        db.read(|conn| notes::get_note(conn, note_id)).map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                AppError::NotFound(format!("Nie znaleziono notatki o id {}", note_id))
            }
            other => AppError::from(other),
        })
    }

    pub fn create_note(
        db: &Database,
        bus: &EventBus,
        project_id: &str,
        title: &str,
        content: &str,
        folder: Option<&str>,
        source: Source,
    ) -> Result<Note, AppError> {
        if title.trim().is_empty() {
            return Err(AppError::Validation("Tytuł notatki nie może być pusty".to_string()));
        }

        let created = db.write(|tx| {
            notes::create_note_with_folder(tx, project_id, title, content, folder)
        })?;

        bus.publish(DomainEvent::NoteCreated(created.clone()), source);
        Ok(created)
    }

    pub fn update_note(
        db: &Database,
        bus: &EventBus,
        note_id: &str,
        title: Option<&str>,
        content: Option<&str>,
        folder: Option<&str>,
        source: Source,
    ) -> Result<Note, AppError> {
        let updated = db.write(|tx| {
            notes::update_note_full(tx, note_id, title, content, folder)
        })?;

        bus.publish(DomainEvent::NoteUpdated(updated.clone()), source);
        Ok(updated)
    }

    pub fn delete_note(
        db: &Database,
        bus: &EventBus,
        note_id: &str,
        source: Source,
    ) -> Result<(), AppError> {
        let note = Self::get_note(db, note_id)?;
        let project_id = note.project_id.clone();

        db.write(|tx| {
            notes::delete_note(tx, note_id)
        })?;

        bus.publish(
            DomainEvent::NoteDeleted {
                id: note_id.to_string(),
                project_id,
            },
            source,
        );

        Ok(())
    }

    pub fn list_folders(db: &Database, project_id: &str) -> Result<Vec<String>, AppError> {
        db.read(|conn| notes::list_folders(conn, project_id)).map_err(AppError::from)
    }
}

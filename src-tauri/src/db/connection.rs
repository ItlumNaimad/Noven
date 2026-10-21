use rusqlite::Connection;
use std::sync::{Arc, Mutex};
use std::path::PathBuf;

#[derive(Clone)]
pub struct Database {
    pub writer: Arc<Mutex<Connection>>,
}

impl Database {
    pub fn new() -> Result<Self, rusqlite::Error> {
        let mut data_dir = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
        data_dir.push("noven");
        std::fs::create_dir_all(&data_dir).ok();
        
        data_dir.push("data.db");
        
        // Utwórz kopię zapasową data.db.bak przed wykonaniem migracji, jeśli baza już istnieje
        if data_dir.exists() {
            let backup_path = data_dir.with_extension("db.bak");
            let _ = std::fs::copy(&data_dir, &backup_path);
        }

        let mut conn = Connection::open(&data_dir)?;
        
        // Optimizations
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;",
        )?;
        
        super::migrations::run_migrations(&mut conn)?;

        Ok(Self {
            writer: Arc::new(Mutex::new(conn)),
        })
    }

    pub fn new_in_memory() -> Result<Self, rusqlite::Error> {
        let mut conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        super::migrations::run_migrations(&mut conn)?;
        Ok(Self {
            writer: Arc::new(Mutex::new(conn)),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::models::{Project, Sprint, Task, Priority, TeamMember};

    #[test]
    fn test_full_database_lifecycle_in_memory() {
        let db = Database::new_in_memory().expect("In-memory database creation should succeed");

        // 1. Projects
        let proj = Project {
            id: "test-p1".to_string(),
            name: "Projekt Testowy".to_string(),
            short_desc: "Krótki opis".to_string(),
            icon_path: None,
            color: "#6366f1".to_string(),
            detailed_doc: None,
            has_sprints: true,
            created_at: "2026-10-01T00:00:00Z".to_string(),
            updated_at: "2026-10-01T00:00:00Z".to_string(),
            last_opened_at: None,
            sort_order: 0,
            is_archived: false,
            cover_image: None,
            project_dir: None,
        };
        crate::db::projects::create_project(&db, proj).unwrap();
        let projects = crate::db::projects::list_projects(&db).unwrap();
        assert_eq!(projects.len(), 1);
        assert_eq!(projects[0].name, "Projekt Testowy");

        // 2. Default columns
        crate::db::columns::create_default_columns(&db, "test-p1").unwrap();
        let cols = crate::db::columns::list_columns(&db, "test-p1").unwrap();
        assert_eq!(cols.len(), 5);
        let backlog_id = cols[0].id.clone();
        let done_id = cols.iter().find(|c| c.is_done).unwrap().id.clone();

        // 3. Team Member
        let member = TeamMember {
            id: "tm-1".to_string(),
            name: "Jan Kowalski".to_string(),
            role: "Developer".to_string(),
            email: Some("jan@noven.app".to_string()),
            avatar_color: "#6366f1".to_string(),
            avatar_url: None,
            created_at: "2026-10-01T00:00:00Z".to_string(),
        };
        crate::db::team::create_team_member(&db, member).unwrap();
        let members = crate::db::team::list_team_members(&db).unwrap();
        assert_eq!(members.len(), 1);
        assert_eq!(members[0].name, "Jan Kowalski");

        // 4. Tasks
        let task = Task {
            id: "task-1".to_string(),
            short_id: Some("t001".to_string()),
            project_id: "test-p1".to_string(),
            column_id: backlog_id.clone(),
            sprint_id: None,
            title: "Napisać testy bazy".to_string(),
            description: "Opis testu".to_string(),
            priority: Priority::High,
            sort_order: 0,
            created_at: "2026-10-01T00:00:00Z".to_string(),
            updated_at: "2026-10-01T00:00:00Z".to_string(),
            completed_at: None,
            due_date: None,
            estimated_hours: Some(2.0),
            actual_hours: None,
            is_active: false,
            nvt_source_id: None,
            nvt_checkbox_id: None,
            source: "test".to_string(),
            sync_status: "synced".to_string(),
            assignee_id: Some("tm-1".to_string()),
        };
        crate::db::tasks::create_task(&db, task).unwrap();
        let tasks = crate::db::tasks::list_tasks(&db, "test-p1").unwrap();
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].title, "Napisać testy bazy");
        assert_eq!(tasks[0].short_id.as_deref(), Some("t001"));

        // 5. Move task to Done
        let moved = crate::db::tasks::move_task(&db, "task-1", &done_id, 0, "test").unwrap();
        assert!(moved.completed_at.is_some());

        // 6. Sprint
        let sprint = Sprint {
            id: "sp-1".to_string(),
            project_id: "test-p1".to_string(),
            name: "Sprint 1 (Iskra)".to_string(),
            goal: "Dowiezienie bazy danych".to_string(),
            start_date: "2026-10-01".to_string(),
            end_date: "2026-10-15".to_string(),
            is_active: true,
            is_completed: false,
            velocity: None,
            created_at: "2026-10-01T00:00:00Z".to_string(),
        };
        crate::db::sprints::create_sprint(&db, sprint).unwrap();
        let sprints = crate::db::sprints::list_sprints(&db, "test-p1").unwrap();
        assert_eq!(sprints.len(), 1);
        assert_eq!(sprints[0].name, "Sprint 1 (Iskra)");

        // 7. Assign task to sprint
        crate::db::sprints::assign_task_to_sprint(&db, "task-1", Some("sp-1")).unwrap();
        let sprint_tasks = crate::db::sprints::get_sprint_tasks(&db, "sp-1").unwrap();
        assert_eq!(sprint_tasks.len(), 1);

        // 8. Stats queries
        let dist = crate::db::stats::get_column_distribution(&db, "test-p1").unwrap();
        assert_eq!(dist.len(), 5);

        let completed_stats = crate::db::stats::get_daily_completed(&db, "test-p1", 7, None).unwrap();
        assert!(!completed_stats.is_empty());
    }

    #[test]
    fn test_real_database_read_and_integrity_check() {
        let mut data_dir = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
        data_dir.push("noven");
        data_dir.push("data.db");
        if data_dir.exists() {
            let conn = rusqlite::Connection::open_with_flags(
                &data_dir,
                rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
            ).expect("Should be able to open real database in read-only mode");

            let integrity: String = conn
                .query_row("PRAGMA integrity_check;", [], |r| r.get(0))
                .expect("Integrity check query should execute");
            assert_eq!(integrity, "ok", "Database integrity check must be ok");

            let mut stmt = conn.prepare("PRAGMA foreign_key_check;").unwrap();
            let foreign_keys_valid: Vec<String> = stmt
                .query_map([], |r| r.get(0))
                .unwrap()
                .filter_map(|r| r.ok())
                .collect();
            assert!(foreign_keys_valid.is_empty(), "Foreign key violations detected!");
        }
    }
}

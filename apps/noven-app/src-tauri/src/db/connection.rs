use rusqlite::Connection;
use std::sync::{Arc, Mutex};
use std::path::PathBuf;

#[derive(Clone)]
pub struct Database {
    pub writer: Arc<Mutex<Connection>>,
    pub reader: Arc<Mutex<Connection>>,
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
             PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;",
        )?;
        
        super::migrations::run_migrations(&mut conn)?;

        let reader_conn = Connection::open_with_flags(
            &data_dir,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        reader_conn.execute_batch(
            "PRAGMA query_only = ON;
             PRAGMA busy_timeout = 5000;",
        )?;

        Ok(Self {
            writer: Arc::new(Mutex::new(conn)),
            reader: Arc::new(Mutex::new(reader_conn)),
        })
    }

    pub fn new_in_memory() -> Result<Self, rusqlite::Error> {
        let mut conn = Connection::open_in_memory()?;
        conn.execute_batch(
            "PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;",
        )?;
        super::migrations::run_migrations(&mut conn)?;
        let writer = Arc::new(Mutex::new(conn));
        let reader = writer.clone();
        Ok(Self {
            writer,
            reader,
        })
    }

    pub fn writer_conn(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.writer.lock().unwrap_or_else(|p| p.into_inner())
    }

    pub fn reader_conn(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.reader.lock().unwrap_or_else(|p| p.into_inner())
    }

    pub fn read<F, R>(&self, f: F) -> Result<R, rusqlite::Error>
    where
        F: FnOnce(&Connection) -> Result<R, rusqlite::Error>,
    {
        let conn = self.reader_conn();
        f(&conn)
    }

    pub fn write<F, R>(&self, f: F) -> Result<R, rusqlite::Error>
    where
        F: FnOnce(&mut Connection) -> Result<R, rusqlite::Error>,
    {
        let mut conn = self.writer_conn();
        f(&mut conn)
    }

    pub fn transaction<F, R>(&self, f: F) -> Result<R, rusqlite::Error>
    where
        F: FnOnce(&rusqlite::Transaction) -> Result<R, rusqlite::Error>,
    {
        let mut conn = self.writer_conn();
        let tx = conn.transaction()?;
        let res = f(&tx)?;
        tx.commit()?;
        Ok(res)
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
            target_date: None,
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
            scheduled_date: None,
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
        struct TempDirGuard(PathBuf);
        impl Drop for TempDirGuard {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }

        let noven_dir = dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("noven");
        let real_db = noven_dir.join("data.db");
        if !real_db.exists() {
            return;
        }

        let unique_suffix = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let tmp_dir = std::env::temp_dir().join(format!(
            "noven-db-integrity-{}-{}",
            std::process::id(),
            unique_suffix
        ));
        std::fs::create_dir_all(&tmp_dir).expect("Should create temp dir for DB integrity check");
        let _guard = TempDirGuard(tmp_dir.clone());

        let tmp_db = tmp_dir.join("data.db");
        if let Err(err) = std::fs::copy(&real_db, &tmp_db) {
            eprintln!("Skipping real DB integrity check (could not copy data.db): {err}");
            return;
        }
        for sidecar in ["data.db-wal", "data.db-shm"] {
            let src = noven_dir.join(sidecar);
            if src.exists() {
                if let Err(err) = std::fs::copy(&src, tmp_dir.join(sidecar)) {
                    if err.kind() != std::io::ErrorKind::NotFound {
                        eprintln!("Skipping real DB integrity check (could not copy {sidecar}): {err}");
                        return;
                    }
                }
            }
        }

        // Open the temporary copy read-write so SQLite can validate FTS5 inverted indexes
        // without touching the host database. Declared after `_guard` so it closes before cleanup.
        let conn = rusqlite::Connection::open(&tmp_db)
            .expect("Should be able to open temporary copy of real database");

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

    #[test]
    fn test_database_read_write_transaction_and_poison_recovery() {
        let db = Database::new_in_memory().expect("In-memory database should initialize");

        // 1. Write via db.write
        db.write(|conn| {
            conn.execute(
                "CREATE TABLE test_table (id INTEGER PRIMARY KEY, val TEXT);",
                [],
            )?;
            conn.execute(
                "INSERT INTO test_table (id, val) VALUES (1, 'initial');",
                [],
            )?;
            Ok(())
        }).unwrap();

        // 2. Read via db.read
        let val: String = db.read(|conn| {
            conn.query_row("SELECT val FROM test_table WHERE id = 1;", [], |r| r.get(0))
        }).unwrap();
        assert_eq!(val, "initial");

        // 3. Transaction rollback on error
        let tx_err = db.transaction(|tx| {
            tx.execute("INSERT INTO test_table (id, val) VALUES (2, 'tx_val');", [])?;
            Err::<(), rusqlite::Error>(rusqlite::Error::ExecuteReturnedResults)
        });
        assert!(tx_err.is_err());

        // Verify id 2 was NOT committed
        let count: i64 = db.read(|conn| {
            conn.query_row("SELECT count(*) FROM test_table WHERE id = 2;", [], |r| r.get(0))
        }).unwrap();
        assert_eq!(count, 0);

        // 4. Poison recovery test
        let db_clone = db.clone();
        let handle = std::thread::spawn(move || {
            let _lock = db_clone.writer.lock().unwrap();
            panic!("Intentional thread panic while holding lock");
        });
        let _ = handle.join(); // Expect thread panic

        // Mutex is now poisoned, but writer_conn and write must recover cleanly
        let recovered = db.write(|conn| {
            conn.execute("INSERT INTO test_table (id, val) VALUES (3, 'recovered');", [])?;
            Ok(true)
        }).unwrap();
        assert!(recovered);

        let rec_val: String = db.read(|conn| {
            conn.query_row("SELECT val FROM test_table WHERE id = 3;", [], |r| r.get(0))
        }).unwrap();
        assert_eq!(rec_val, "recovered");
    }
}

use crate::locks::list_active_locks;
use crate::models::{
    ContextColumnSummary, ContextTaskSummary, KanbanColumn, Note, NoteIndexEntry, Priority,
    Project, ProjectContext, Sprint, Task, TasksSummary,
};
use crate::paths::primary_noven_dir;
use rusqlite::{Connection, OpenFlags};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::str::FromStr;

fn is_missing_table_error(err: &rusqlite::Error) -> bool {
    match err {
        rusqlite::Error::SqliteFailure(_, Some(msg)) => {
            msg.to_ascii_lowercase().contains("no such table")
        }
        _ => false,
    }
}

pub struct OfflineDbReader {
    conn: Connection,
    source_path: PathBuf,
}

impl OfflineDbReader {
    pub fn open_default() -> Result<Self, rusqlite::Error> {
        let db_path = primary_noven_dir().join("data.db");
        Self::open_at(&db_path)
    }

    pub fn open_at(db_path: &Path) -> Result<Self, rusqlite::Error> {
        let bak_path = db_path.with_extension("db.bak");
        match Self::try_open_readonly(db_path) {
            Ok(conn) => Ok(Self {
                conn,
                source_path: db_path.to_path_buf(),
            }),
            Err(primary_err) => {
                if bak_path.exists() {
                    let conn = Self::try_open_readonly(&bak_path)?;
                    Ok(Self {
                        conn,
                        source_path: bak_path,
                    })
                } else {
                    Err(primary_err)
                }
            }
        }
    }

    fn try_open_readonly(path: &Path) -> Result<Connection, rusqlite::Error> {
        let conn = Connection::open_with_flags(
            path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        conn.execute_batch(
            "PRAGMA query_only = ON;
             PRAGMA busy_timeout = 2000;",
        )?;
        // Force SQLite to validate the database header immediately so corrupt/truncated
        // primary files fail fast and trigger the data.db.bak fallback.
        conn.query_row("SELECT 1 FROM sqlite_master LIMIT 1", [], |_| Ok(()))
            .or_else(|err| match err {
                rusqlite::Error::QueryReturnedNoRows => Ok(()),
                other => Err(other),
            })?;
        Ok(conn)
    }

    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    pub fn source_path(&self) -> &Path {
        &self.source_path
    }

    pub fn list_projects(&self) -> Result<Vec<Project>, rusqlite::Error> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, COALESCE(short_desc, ''), icon_path, COALESCE(color, '#6366f1'),
                    detailed_doc, COALESCE(has_sprints, 0), COALESCE(created_at, ''),
                    COALESCE(updated_at, ''), last_opened_at, COALESCE(sort_order, 0),
                    COALESCE(is_archived, 0), cover_image, project_dir, target_date
             FROM projects
             ORDER BY sort_order ASC, created_at DESC",
        )?;

        let rows = stmt.query_map([], |row| {
            Ok(Project {
                id: row.get(0)?,
                name: row.get(1)?,
                short_desc: row.get(2)?,
                icon_path: row.get(3)?,
                color: row.get(4)?,
                detailed_doc: row.get(5)?,
                has_sprints: row.get::<_, i32>(6)? == 1,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
                last_opened_at: row.get(9)?,
                sort_order: row.get(10)?,
                is_archived: row.get::<_, i32>(11)? == 1,
                cover_image: row.get(12)?,
                project_dir: row.get(13)?,
                target_date: row.get(14)?,
            })
        })?;

        rows.collect()
    }

    pub fn list_tasks(&self, project_id: &str) -> Result<Vec<Task>, rusqlite::Error> {
        let mut stmt = self.conn.prepare(
            "SELECT id, project_id, column_id, sprint_id, title, COALESCE(description, ''),
                    COALESCE(priority, 'none'), COALESCE(sort_order, 0), COALESCE(created_at, ''),
                    COALESCE(updated_at, ''), completed_at, due_date, estimated_hours, actual_hours,
                    COALESCE(is_active, 0), nvt_source_id, nvt_checkbox_id, COALESCE(source, 'ui'),
                    COALESCE(sync_status, 'synced'), short_id, assignee_id, scheduled_date
             FROM tasks
             WHERE project_id = ?1
             ORDER BY sort_order ASC, created_at DESC",
        )?;

        let rows = stmt.query_map([project_id], |row| {
            let prio_str: String = row.get(6)?;
            Ok(Task {
                id: row.get(0)?,
                project_id: row.get(1)?,
                column_id: row.get(2)?,
                sprint_id: row.get(3)?,
                title: row.get(4)?,
                description: row.get(5)?,
                priority: Priority::from_str(&prio_str).unwrap_or(Priority::None),
                sort_order: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
                completed_at: row.get(10)?,
                due_date: row.get(11)?,
                estimated_hours: row.get(12)?,
                actual_hours: row.get(13)?,
                is_active: row.get::<_, i32>(14)? == 1,
                nvt_source_id: row.get(15)?,
                nvt_checkbox_id: row.get(16)?,
                source: row.get(17)?,
                sync_status: row.get(18)?,
                short_id: row.get(19)?,
                assignee_id: row.get(20)?,
                scheduled_date: row.get(21)?,
            })
        })?;

        rows.collect()
    }

    pub fn list_notes(&self, project_id: &str) -> Result<Vec<Note>, rusqlite::Error> {
        let mut stmt = self.conn.prepare(
            "SELECT id, project_id, title, content, content_hash, created_at, updated_at, folder, file_path
             FROM notes
             WHERE project_id = ?1
             ORDER BY updated_at DESC",
        )?;

        let rows = stmt.query_map([project_id], |row| {
            Ok(Note {
                id: row.get(0)?,
                project_id: row.get(1)?,
                title: row.get(2)?,
                content: row.get(3)?,
                content_hash: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                folder: row.get(7)?,
                file_path: row.get(8)?,
            })
        })?;

        rows.collect()
    }

    pub fn list_columns(&self, project_id: &str) -> Result<Vec<KanbanColumn>, rusqlite::Error> {
        let mut stmt = match self.conn.prepare(
            "SELECT id, project_id, name, COALESCE(color, '#6366f1'), COALESCE(sort_order, 0),
                    COALESCE(is_done, 0), COALESCE(is_start, 0), COALESCE(wip_limit, 0),
                    COALESCE(created_at, '')
             FROM kanban_columns
             WHERE project_id = ?1
             ORDER BY sort_order ASC",
        ) {
            Ok(s) => s,
            Err(err) if is_missing_table_error(&err) => return Ok(Vec::new()),
            Err(err) => return Err(err),
        };

        let rows = stmt.query_map([project_id], |row| {
            Ok(KanbanColumn {
                id: row.get(0)?,
                project_id: row.get(1)?,
                name: row.get(2)?,
                color: row.get(3)?,
                sort_order: row.get(4)?,
                is_done: row.get::<_, i32>(5)? == 1,
                is_start: row.get::<_, i32>(6)? == 1,
                wip_limit: row.get(7)?,
                created_at: row.get(8)?,
            })
        })?;

        rows.collect()
    }

    pub fn get_active_sprint(&self, project_id: &str) -> Result<Option<Sprint>, rusqlite::Error> {
        let mut stmt = match self.conn.prepare(
            "SELECT id, project_id, name, COALESCE(goal, ''), start_date, end_date,
                    COALESCE(is_active, 0), COALESCE(is_completed, 0), velocity,
                    COALESCE(created_at, '')
             FROM sprints
             WHERE project_id = ?1 AND COALESCE(is_active, 0) = 1
             ORDER BY start_date DESC
             LIMIT 1",
        ) {
            Ok(s) => s,
            Err(err) if is_missing_table_error(&err) => return Ok(None),
            Err(err) => return Err(err),
        };

        let mut rows = stmt.query_map([project_id], |row| {
            Ok(Sprint {
                id: row.get(0)?,
                project_id: row.get(1)?,
                name: row.get(2)?,
                goal: row.get(3)?,
                start_date: row.get(4)?,
                end_date: row.get(5)?,
                is_active: row.get::<_, i32>(6)? == 1,
                is_completed: row.get::<_, i32>(7)? == 1,
                velocity: row.get(8)?,
                created_at: row.get(9)?,
            })
        })?;

        match rows.next() {
            Some(row) => Ok(Some(row?)),
            None => Ok(None),
        }
    }

    pub fn read_project_context(
        &self,
        project_id: &str,
    ) -> Result<Option<ProjectContext>, rusqlite::Error> {
        let projects = match self.list_projects() {
            Ok(list) => list,
            Err(err) if is_missing_table_error(&err) => return Ok(None),
            Err(err) => return Err(err),
        };

        let Some(project) = projects.into_iter().find(|p| p.id == project_id) else {
            return Ok(None);
        };

        let columns = self.list_columns(project_id)?;
        let all_tasks = match self.list_tasks(project_id) {
            Ok(tasks) => tasks,
            Err(err) if is_missing_table_error(&err) => Vec::new(),
            Err(err) => return Err(err),
        };
        let active_sprint = self.get_active_sprint(project_id)?;
        let notes = match self.list_notes(project_id) {
            Ok(notes) => notes,
            Err(err) if is_missing_table_error(&err) => Vec::new(),
            Err(err) => return Err(err),
        };

        let col_names: HashMap<String, String> = columns
            .iter()
            .map(|c| (c.id.clone(), c.name.clone()))
            .collect();

        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        let mut open_count = 0usize;
        let mut done_count = 0usize;
        let mut overdue_count = 0usize;
        let mut tasks_by_id = HashMap::new();

        for t in &all_tasks {
            let is_done = t.completed_at.is_some();
            if is_done {
                done_count += 1;
            } else {
                open_count += 1;
                if t.due_date
                    .as_deref()
                    .is_some_and(|d| !d.is_empty() && d < today.as_str())
                {
                    overdue_count += 1;
                }
            }

            let column_name = col_names.get(&t.column_id).cloned().unwrap_or_default();
            tasks_by_id.insert(
                t.id.clone(),
                ContextTaskSummary {
                    short_id: t.short_id.clone(),
                    title: t.title.clone(),
                    column_id: t.column_id.clone(),
                    column_name,
                    priority: t.priority.clone(),
                    updated_at: t.updated_at.clone(),
                    completed_at: t.completed_at.clone(),
                },
            );
        }

        let columns_summary: Vec<ContextColumnSummary> = columns
            .into_iter()
            .map(|c| {
                let tasks_count = all_tasks.iter().filter(|t| t.column_id == c.id).count();
                ContextColumnSummary {
                    id: c.id,
                    name: c.name,
                    color: c.color,
                    is_done: c.is_done,
                    tasks_count,
                }
            })
            .collect();

        let notes_index: Vec<NoteIndexEntry> = notes
            .into_iter()
            .map(|n| NoteIndexEntry {
                id: n.id,
                title: n.title,
                folder: n.folder,
                file_path: n.file_path,
                content_hash: n.content_hash,
                updated_at: n.updated_at,
            })
            .collect();

        let active_locks = list_active_locks()
            .into_iter()
            .filter(|lock| {
                if let Some(ref dir) = project.project_dir {
                    let norm_dir = dir.replace('\\', "/").to_ascii_lowercase();
                    let norm_res = lock.resource.replace('\\', "/").to_ascii_lowercase();
                    norm_res.starts_with(&norm_dir)
                        || norm_res.contains(&project_id.to_ascii_lowercase())
                } else {
                    lock.resource.contains(project_id)
                }
            })
            .collect();

        Ok(Some(ProjectContext {
            project,
            columns: columns_summary,
            active_sprint,
            tasks_summary: TasksSummary {
                total: all_tasks.len(),
                open: open_count,
                done: done_count,
                overdue: overdue_count,
                by_id: tasks_by_id,
            },
            notes_index,
            active_locks,
        }))
    }

    pub fn close(self) -> Result<(), rusqlite::Error> {
        self.conn.close().map_err(|(_conn, err)| err)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_offline_db_reader_readonly_and_bak_fallback() {
        let temp_dir = std::env::temp_dir().join(format!(
            "noven_rodb_test_{}_{}",
            std::process::id(),
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&temp_dir).unwrap();
        let db_path = temp_dir.join("data.db");
        let bak_path = temp_dir.join("data.db.bak");

        {
            let conn = Connection::open(&bak_path).unwrap();
            conn.execute_batch(
                "CREATE TABLE projects (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, short_desc TEXT, icon_path TEXT,
                    color TEXT, detailed_doc TEXT, has_sprints INTEGER, created_at TEXT,
                    updated_at TEXT, last_opened_at TEXT, sort_order INTEGER, is_archived INTEGER,
                    cover_image TEXT, project_dir TEXT, target_date TEXT
                );
                INSERT INTO projects (id, name, color) VALUES ('p-bak', 'Backup Project', '#38bdf8');",
            )
            .unwrap();
        }

        // Primary data.db doesn't exist -> falls back to data.db.bak
        let reader = OfflineDbReader::open_at(&db_path).expect("Should open .bak fallback");
        assert_eq!(reader.source_path(), bak_path.as_path());
        let projects = reader.list_projects().unwrap();
        assert_eq!(projects.len(), 1);
        assert_eq!(projects[0].name, "Backup Project");

        // Missing optional tables (kanban_columns, sprints, tasks, notes) handled gracefully
        assert!(reader.list_columns("p-bak").unwrap().is_empty());
        assert!(reader.get_active_sprint("p-bak").unwrap().is_none());
        let minimal_ctx = reader
            .read_project_context("p-bak")
            .unwrap()
            .expect("Project context should synthesize even with missing secondary tables");
        assert_eq!(minimal_ctx.project.id, "p-bak");
        assert_eq!(minimal_ctx.tasks_summary.total, 0);
        assert!(minimal_ctx.columns.is_empty());
        assert!(minimal_ctx.notes_index.is_empty());
        assert!(reader.read_project_context("missing-pid").unwrap().is_none());

        // Verify query_only = ON prevents writes
        let write_res = reader
            .conn()
            .execute("INSERT INTO projects (id, name) VALUES ('p2', 'Should Fail')", []);
        assert!(write_res.is_err());

        reader.close().expect("Reader should close cleanly");
        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_read_project_context_full_schema() {
        let temp_dir = std::env::temp_dir().join(format!(
            "noven_rodb_ctx_test_{}_{}",
            std::process::id(),
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&temp_dir).unwrap();
        let db_path = temp_dir.join("data.db");

        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute_batch(
                "CREATE TABLE projects (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, short_desc TEXT, icon_path TEXT,
                    color TEXT, detailed_doc TEXT, has_sprints INTEGER, created_at TEXT,
                    updated_at TEXT, last_opened_at TEXT, sort_order INTEGER, is_archived INTEGER,
                    cover_image TEXT, project_dir TEXT, target_date TEXT
                );
                CREATE TABLE kanban_columns (
                    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, color TEXT,
                    sort_order INTEGER, is_done INTEGER, is_start INTEGER, wip_limit INTEGER,
                    created_at TEXT
                );
                CREATE TABLE sprints (
                    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, goal TEXT,
                    start_date TEXT NOT NULL, end_date TEXT NOT NULL, is_active INTEGER,
                    is_completed INTEGER, velocity REAL, created_at TEXT
                );
                CREATE TABLE tasks (
                    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, column_id TEXT NOT NULL,
                    sprint_id TEXT, title TEXT NOT NULL, description TEXT, priority TEXT,
                    sort_order INTEGER, created_at TEXT, updated_at TEXT, completed_at TEXT,
                    due_date TEXT, estimated_hours REAL, actual_hours REAL, is_active INTEGER,
                    nvt_source_id TEXT, nvt_checkbox_id TEXT, source TEXT, sync_status TEXT,
                    short_id TEXT, assignee_id TEXT, scheduled_date TEXT
                );
                CREATE TABLE notes (
                    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, title TEXT NOT NULL,
                    content TEXT NOT NULL, content_hash TEXT NOT NULL, created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL, folder TEXT, file_path TEXT
                );

                INSERT INTO projects (id, name, has_sprints, project_dir)
                VALUES ('p1', 'Noven IDE', 1, 'C:/Users/naimad/Documents/Noven');

                INSERT INTO kanban_columns (id, project_id, name, color, sort_order, is_done, is_start)
                VALUES
                    ('c1', 'p1', 'In Progress', '#f59e0b', 1, 0, 0),
                    ('c2', 'p1', 'Done', '#22c55e', 2, 1, 0);

                INSERT INTO sprints (id, project_id, name, goal, start_date, end_date, is_active, is_completed)
                VALUES ('s1', 'p1', 'Sprint 1', 'MVP', '2026-12-01', '2026-12-20', 1, 0);

                INSERT INTO tasks (id, project_id, column_id, sprint_id, title, priority, updated_at, completed_at, due_date, short_id)
                VALUES
                    ('t1', 'p1', 'c1', 's1', 'Wire PTY', 'high', '2026-12-14T00:00:00Z', NULL, '2000-01-01', 'NV-1'),
                    ('t2', 'p1', 'c2', 's1', 'Setup Core', 'medium', '2026-12-13T00:00:00Z', '2026-12-13T12:00:00Z', NULL, 'NV-2');

                INSERT INTO notes (id, project_id, title, content, content_hash, created_at, updated_at, folder, file_path)
                VALUES ('n1', 'p1', 'Arch', '# Arch', 'hash123', '2026-12-10T00:00:00Z', '2026-12-14T01:00:00Z', 'docs', 'docs/arch.nvt');",
            )
            .unwrap();
        }

        let reader = OfflineDbReader::open_at(&db_path).unwrap();
        let ctx = reader.read_project_context("p1").unwrap().expect("Context exists");

        assert_eq!(ctx.project.name, "Noven IDE");
        assert_eq!(ctx.columns.len(), 2);
        assert_eq!(ctx.columns[0].name, "In Progress");
        assert_eq!(ctx.columns[0].tasks_count, 1);
        assert!(ctx.columns[1].is_done);
        assert_eq!(ctx.columns[1].tasks_count, 1);

        let sprint = ctx.active_sprint.as_ref().expect("Active sprint present");
        assert_eq!(sprint.id, "s1");
        assert!(sprint.is_active);

        assert_eq!(ctx.tasks_summary.total, 2);
        assert_eq!(ctx.tasks_summary.open, 1);
        assert_eq!(ctx.tasks_summary.done, 1);
        assert_eq!(ctx.tasks_summary.overdue, 1);
        assert_eq!(ctx.tasks_summary.by_id["t1"].column_name, "In Progress");
        assert_eq!(ctx.tasks_summary.by_id["t1"].short_id.as_deref(), Some("NV-1"));
        assert_eq!(ctx.tasks_summary.by_id["t1"].priority, Priority::High);

        assert_eq!(ctx.notes_index.len(), 1);
        assert_eq!(ctx.notes_index[0].file_path.as_deref(), Some("docs/arch.nvt"));

        // Verify JSON shape matches GET /api/projects/:pid/context
        let json_val = serde_json::to_value(&ctx).unwrap();
        assert!(json_val.get("project").is_some());
        assert!(json_val.get("columns").is_some());
        assert!(json_val.get("active_sprint").is_some());
        assert!(json_val.get("tasks_summary").is_some());
        assert!(json_val.get("notes_index").is_some());
        assert!(json_val.get("active_locks").is_some());

        reader.close().unwrap();
        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_corrupt_primary_db_falls_back_to_valid_bak() {
        let temp_dir = std::env::temp_dir().join(format!(
            "noven_rodb_corrupt_{}_{}",
            std::process::id(),
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&temp_dir).unwrap();
        let db_path = temp_dir.join("data.db");
        let bak_path = temp_dir.join("data.db.bak");

        // Write invalid non-SQLite bytes to primary data.db
        std::fs::write(&db_path, b"corrupted-not-a-sqlite-database-header").unwrap();

        {
            let conn = Connection::open(&bak_path).unwrap();
            conn.execute_batch(
                "CREATE TABLE projects (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, short_desc TEXT, icon_path TEXT,
                    color TEXT, detailed_doc TEXT, has_sprints INTEGER, created_at TEXT,
                    updated_at TEXT, last_opened_at TEXT, sort_order INTEGER, is_archived INTEGER,
                    cover_image TEXT, project_dir TEXT, target_date TEXT
                );
                INSERT INTO projects (id, name, color) VALUES ('p-recovered', 'Recovered Project', '#22c55e');",
            )
            .unwrap();
        }

        let reader =
            OfflineDbReader::open_at(&db_path).expect("Should fall back to valid .bak on corrupt db");
        assert_eq!(reader.source_path(), bak_path.as_path());
        let projects = reader.list_projects().unwrap();
        assert_eq!(projects.len(), 1);
        assert_eq!(projects[0].id, "p-recovered");

        reader.close().unwrap();

        // Corrupt primary with no backup must return an error
        let _ = std::fs::remove_file(&bak_path);
        assert!(OfflineDbReader::open_at(&db_path).is_err());

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_primary_db_preferred_over_bak_when_both_valid() {
        let temp_dir = std::env::temp_dir().join(format!(
            "noven_rodb_prefer_{}_{}",
            std::process::id(),
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&temp_dir).unwrap();
        let db_path = temp_dir.join("data.db");
        let bak_path = temp_dir.join("data.db.bak");

        for (path, pid, name) in [
            (&db_path, "p-primary", "Primary Project"),
            (&bak_path, "p-bak", "Stale Backup"),
        ] {
            let conn = Connection::open(path).unwrap();
            conn.execute_batch(&format!(
                "CREATE TABLE projects (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, short_desc TEXT, icon_path TEXT,
                    color TEXT, detailed_doc TEXT, has_sprints INTEGER, created_at TEXT,
                    updated_at TEXT, last_opened_at TEXT, sort_order INTEGER, is_archived INTEGER,
                    cover_image TEXT, project_dir TEXT, target_date TEXT
                );
                INSERT INTO projects (id, name, color) VALUES ('{pid}', '{name}', '#6366f1');"
            ))
            .unwrap();
        }

        let reader = OfflineDbReader::open_at(&db_path).unwrap();
        assert_eq!(reader.source_path(), db_path.as_path());
        let projects = reader.list_projects().unwrap();
        assert_eq!(projects.len(), 1);
        assert_eq!(projects[0].id, "p-primary");

        reader.close().unwrap();
        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}

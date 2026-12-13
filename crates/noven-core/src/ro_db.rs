use crate::models::{Note, Priority, Project, Task};
use crate::paths::primary_noven_dir;
use rusqlite::{Connection, OpenFlags};
use std::path::{Path, PathBuf};
use std::str::FromStr;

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

        // Verify query_only = ON prevents writes
        let write_res = reader
            .conn()
            .execute("INSERT INTO projects (id, name) VALUES ('p2', 'Should Fail')", []);
        assert!(write_res.is_err());

        reader.close().expect("Reader should close cleanly");
        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}

use rusqlite::Connection;

pub fn run_migrations(conn: &Connection) -> Result<(), rusqlite::Error> {
    conn.execute(
        "CREATE TABLE IF NOT EXISTS schema_version (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        )",
        [],
    )?;

    let current_version: i32 = conn
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_version",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0);

    if current_version < 1 {
        conn.execute_batch(
            "
            CREATE TABLE projects (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                short_desc TEXT DEFAULT '',
                icon_path TEXT,
                color TEXT DEFAULT '#6366f1',
                detailed_doc TEXT,
                has_sprints INTEGER DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                last_opened_at TEXT,
                sort_order INTEGER DEFAULT 0,
                is_archived INTEGER DEFAULT 0
            );

            CREATE TABLE tags (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                color TEXT DEFAULT '#8b5cf6'
            );

            CREATE TABLE project_tags (
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
                PRIMARY KEY (project_id, tag_id)
            );

            CREATE TABLE kanban_columns (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                color TEXT DEFAULT '#6366f1',
                sort_order INTEGER NOT NULL,
                is_done INTEGER DEFAULT 0,
                is_start INTEGER DEFAULT 0,
                wip_limit INTEGER DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE task_groups (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                slug TEXT NOT NULL,
                color TEXT DEFAULT '#6366f1',
                description TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                UNIQUE(project_id, slug)
            );

            CREATE TABLE tasks (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                column_id TEXT NOT NULL REFERENCES kanban_columns(id),
                sprint_id TEXT,
                title TEXT NOT NULL,
                description TEXT DEFAULT '',
                priority TEXT DEFAULT 'none',
                sort_order INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                completed_at TEXT,
                due_date TEXT,
                estimated_hours REAL,
                actual_hours REAL,
                is_active INTEGER DEFAULT 0,
                nvt_source_id TEXT,
                nvt_checkbox_id TEXT,
                source TEXT DEFAULT 'ui',
                sync_status TEXT DEFAULT 'synced'
            );
            
            CREATE TABLE task_group_members (
                task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                group_id TEXT NOT NULL REFERENCES task_groups(id) ON DELETE CASCADE,
                PRIMARY KEY (task_id, group_id)
            );
            
            CREATE TABLE task_tags (
                task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
                PRIMARY KEY (task_id, tag_id)
            );
            "
        )?;
        conn.execute("INSERT INTO schema_version (version) VALUES (1)", [])?;
    }

    Ok(())
}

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

    if current_version < 2 {
        conn.execute_batch(
            "
            CREATE TABLE sprints (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                goal TEXT DEFAULT '',
                start_date TEXT NOT NULL,
                end_date TEXT NOT NULL,
                is_active INTEGER DEFAULT 0,
                is_completed INTEGER DEFAULT 0,
                velocity REAL,
                created_at TEXT NOT NULL
            );

            CREATE INDEX idx_sprints_project ON sprints(project_id);
            CREATE INDEX idx_sprints_active ON sprints(project_id, is_active);

            CREATE TABLE task_movements (
                id TEXT PRIMARY KEY,
                task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                from_column_id TEXT REFERENCES kanban_columns(id),
                to_column_id TEXT NOT NULL REFERENCES kanban_columns(id),
                moved_at TEXT NOT NULL
            );

            CREATE INDEX idx_movements_task ON task_movements(task_id);
            CREATE INDEX idx_movements_date ON task_movements(moved_at);

            CREATE TABLE daily_stats (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                date TEXT NOT NULL,
                tasks_completed INTEGER DEFAULT 0,
                tasks_created INTEGER DEFAULT 0,
                tasks_moved INTEGER DEFAULT 0,
                hours_logged REAL DEFAULT 0,
                UNIQUE(project_id, date)
            );

            CREATE INDEX idx_stats_project_date ON daily_stats(project_id, date);

            -- Włączenie rekursywnych triggerów dla poprawnego działania wyzwalaczy
            PRAGMA recursive_triggers = on;

            -- Trigger: Inicjalizacja dziennego wiersza statystyk (jeśli nie istnieje) przed wszelkimi akcjami
            CREATE TRIGGER ensure_daily_stats_exists
            BEFORE INSERT ON tasks
            BEGIN
                INSERT OR IGNORE INTO daily_stats (id, project_id, date, tasks_created, tasks_completed, tasks_moved)
                VALUES (lower(hex(randomblob(16))), NEW.project_id, date('now'), 0, 0, 0);
            END;

            CREATE TRIGGER ensure_daily_stats_exists_update
            BEFORE UPDATE ON tasks
            BEGIN
                INSERT OR IGNORE INTO daily_stats (id, project_id, date, tasks_created, tasks_completed, tasks_moved)
                VALUES (lower(hex(randomblob(16))), NEW.project_id, date('now'), 0, 0, 0);
            END;

            CREATE TRIGGER ensure_daily_stats_exists_move
            BEFORE INSERT ON task_movements
            BEGIN
                INSERT OR IGNORE INTO daily_stats (id, project_id, date, tasks_created, tasks_completed, tasks_moved)
                SELECT lower(hex(randomblob(16))), project_id, date('now'), 0, 0, 0
                FROM tasks WHERE id = NEW.task_id;
            END;

            -- Trigger: Rejestrowanie utworzenia taska
            CREATE TRIGGER after_task_insert
            AFTER INSERT ON tasks
            BEGIN
                UPDATE daily_stats 
                SET tasks_created = tasks_created + 1
                WHERE project_id = NEW.project_id AND date = date('now');
            END;

            -- Trigger: Rejestrowanie ukończenia taska (zmiana completed_at na NOT NULL)
            CREATE TRIGGER after_task_update_completed
            AFTER UPDATE OF completed_at ON tasks
            WHEN OLD.completed_at IS NULL AND NEW.completed_at IS NOT NULL
            BEGIN
                UPDATE daily_stats 
                SET tasks_completed = tasks_completed + 1
                WHERE project_id = NEW.project_id AND date = date('now');
            END;

            -- Trigger: Cofnięcie ukończenia taska
            CREATE TRIGGER after_task_update_uncompleted
            AFTER UPDATE OF completed_at ON tasks
            WHEN OLD.completed_at IS NOT NULL AND NEW.completed_at IS NULL
            BEGIN
                UPDATE daily_stats 
                SET tasks_completed = max(0, tasks_completed - 1)
                WHERE project_id = NEW.project_id AND date = date('now');
            END;

            -- Trigger: Rejestrowanie ruchu taska
            CREATE TRIGGER after_movement_insert
            AFTER INSERT ON task_movements
            BEGIN
                UPDATE daily_stats 
                SET tasks_moved = tasks_moved + 1
                WHERE project_id = (SELECT project_id FROM tasks WHERE id = NEW.task_id) AND date = date('now');
            END;
            "
        )?;
        conn.execute("INSERT INTO schema_version (version) VALUES (2)", [])?;
    }

    if current_version < 3 {
        conn.execute_batch(
            "
            CREATE TABLE notes (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                content TEXT DEFAULT '',
                content_hash TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX idx_notes_project ON notes(project_id);

            CREATE TABLE note_links (
                id TEXT PRIMARY KEY,
                from_note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                to_note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                link_type TEXT DEFAULT 'point'
            );

            CREATE INDEX idx_note_links_from ON note_links(from_note_id);
            CREATE INDEX idx_note_links_to ON note_links(to_note_id);
            "
        )?;
        conn.execute("INSERT INTO schema_version (version) VALUES (3)", [])?;
    }

    if current_version < 4 {
        conn.execute_batch(
            "
            ALTER TABLE tasks ADD COLUMN short_id TEXT;
            UPDATE tasks SET short_id = lower(substr(id, 1, 4)) WHERE short_id IS NULL AND id IS NOT NULL;
            CREATE INDEX IF NOT EXISTS idx_tasks_short_id ON tasks(short_id);
            "
        )?;
        conn.execute("INSERT INTO schema_version (version) VALUES (4)", [])?;
    }

    if current_version < 5 {
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS team_members (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                role TEXT NOT NULL,
                email TEXT,
                avatar_color TEXT NOT NULL DEFAULT '#6366f1',
                avatar_url TEXT,
                created_at TEXT NOT NULL
            );

            ALTER TABLE tasks ADD COLUMN assignee_id TEXT REFERENCES team_members(id) ON DELETE SET NULL;
            CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id);

            ALTER TABLE projects ADD COLUMN cover_image TEXT;
            "
        )?;
        conn.execute("INSERT INTO schema_version (version) VALUES (5)", [])?;
    }

    if current_version < 6 {
        conn.execute_batch(
            "
            ALTER TABLE projects ADD COLUMN project_dir TEXT;
            "
        )?;
        conn.execute("INSERT INTO schema_version (version) VALUES (6)", [])?;
    }

    if current_version < 7 {
        conn.execute_batch(
            "
            ALTER TABLE notes ADD COLUMN folder TEXT DEFAULT '';
            CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(project_id, folder);
            "
        )?;
        conn.execute("INSERT INTO schema_version (version) VALUES (7)", [])?;
    }

    Ok(())
}

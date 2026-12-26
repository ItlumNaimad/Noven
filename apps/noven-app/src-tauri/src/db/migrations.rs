use rusqlite::Connection;

fn apply_migration(conn: &mut Connection, version: i32, sql: &str) -> Result<(), rusqlite::Error> {
    let tx = conn.transaction()?;
    tx.execute_batch(sql)?;
    tx.execute("INSERT INTO schema_version (version) VALUES (?1)", [version])?;
    tx.commit()?;
    Ok(())
}

pub fn run_migrations(conn: &mut Connection) -> Result<(), rusqlite::Error> {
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
        apply_migration(
            conn,
            1,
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
    }

    if current_version < 2 {
        apply_migration(
            conn,
            2,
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
                INSERT INTO daily_stats (id, project_id, date, tasks_created, tasks_completed, tasks_moved)
                VALUES (lower(hex(randomblob(16))), NEW.project_id, date('now'), 0, 0, 0)
                ON CONFLICT(project_id, date) DO NOTHING;
            END;

            CREATE TRIGGER ensure_daily_stats_exists_update
            BEFORE UPDATE OF completed_at ON tasks
            BEGIN
                INSERT INTO daily_stats (id, project_id, date, tasks_created, tasks_completed, tasks_moved)
                VALUES (lower(hex(randomblob(16))), NEW.project_id, date('now'), 0, 0, 0)
                ON CONFLICT(project_id, date) DO NOTHING;
            END;

            CREATE TRIGGER ensure_daily_stats_exists_move
            BEFORE INSERT ON task_movements
            BEGIN
                INSERT INTO daily_stats (id, project_id, date, tasks_created, tasks_completed, tasks_moved)
                SELECT lower(hex(randomblob(16))), project_id, date('now'), 0, 0, 0
                FROM tasks WHERE id = NEW.task_id
                ON CONFLICT(project_id, date) DO NOTHING;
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
    }

    if current_version < 3 {
        apply_migration(
            conn,
            3,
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
    }

    if current_version < 4 {
        apply_migration(
            conn,
            4,
            "
            ALTER TABLE tasks ADD COLUMN short_id TEXT;
            UPDATE tasks SET short_id = lower(substr(id, 1, 4)) WHERE short_id IS NULL AND id IS NOT NULL;
            CREATE INDEX IF NOT EXISTS idx_tasks_short_id ON tasks(short_id);
            "
        )?;
    }

    if current_version < 5 {
        apply_migration(
            conn,
            5,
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
    }

    if current_version < 6 {
        apply_migration(
            conn,
            6,
            "
            ALTER TABLE projects ADD COLUMN project_dir TEXT;
            "
        )?;
    }

    if current_version < 7 {
        apply_migration(
            conn,
            7,
            "
            ALTER TABLE notes ADD COLUMN folder TEXT DEFAULT '';
            CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(project_id, folder);
            "
        )?;
    }

    if current_version < 8 {
        apply_migration(
            conn,
            8,
            "
            -- 1. Poprawa triggerów daily_stats: zastąpienie kruchych INSERT OR IGNORE nowoczesnym ON CONFLICT DO NOTHING (fix błędu UPSERT z instrukcja.md)
            DROP TRIGGER IF EXISTS ensure_daily_stats_exists;
            DROP TRIGGER IF EXISTS ensure_daily_stats_exists_update;
            DROP TRIGGER IF EXISTS ensure_daily_stats_exists_move;

            CREATE TRIGGER ensure_daily_stats_exists
            BEFORE INSERT ON tasks
            BEGIN
                INSERT INTO daily_stats (id, project_id, date, tasks_created, tasks_completed, tasks_moved)
                VALUES (lower(hex(randomblob(16))), NEW.project_id, date('now'), 0, 0, 0)
                ON CONFLICT(project_id, date) DO NOTHING;
            END;

            CREATE TRIGGER ensure_daily_stats_exists_update
            BEFORE UPDATE OF completed_at ON tasks
            BEGIN
                INSERT INTO daily_stats (id, project_id, date, tasks_created, tasks_completed, tasks_moved)
                VALUES (lower(hex(randomblob(16))), NEW.project_id, date('now'), 0, 0, 0)
                ON CONFLICT(project_id, date) DO NOTHING;
            END;

            CREATE TRIGGER ensure_daily_stats_exists_move
            BEFORE INSERT ON task_movements
            BEGIN
                INSERT INTO daily_stats (id, project_id, date, tasks_created, tasks_completed, tasks_moved)
                SELECT lower(hex(randomblob(16))), project_id, date('now'), 0, 0, 0
                FROM tasks WHERE id = NEW.task_id
                ON CONFLICT(project_id, date) DO NOTHING;
            END;

            -- 2. Kolumna file_path w tabeli notes dla jednoznacznego powiązania z plikiem w Vault (MCP-05)
            ALTER TABLE notes ADD COLUMN file_path TEXT;

            -- 3. Kolumna source w tabeli task_movements do śledzenia źródła zmian (AGENTS.md P4 / DATA-07)
            ALTER TABLE task_movements ADD COLUMN source TEXT DEFAULT 'ui';

            -- 4. Indeksy dla gorących ścieżek zapytań (DATA-06)
            CREATE INDEX IF NOT EXISTS idx_tasks_project_sort ON tasks(project_id, sort_order);
            CREATE INDEX IF NOT EXISTS idx_tasks_column ON tasks(column_id);
            CREATE INDEX IF NOT EXISTS idx_tasks_sprint ON tasks(sprint_id);
            CREATE INDEX IF NOT EXISTS idx_tasks_completed ON tasks(project_id, completed_at);
            "
        )?;
    }

    if current_version < 9 {
        apply_migration(
            conn,
            9,
            "
            -- 1. Termin oddania projektu (target_date / deadline)
            ALTER TABLE projects ADD COLUMN target_date TEXT;

            -- 2. Data zaplanowania zadania na dany dzień w układzie tygodnia (scheduled_date)
            ALTER TABLE tasks ADD COLUMN scheduled_date TEXT;
            CREATE INDEX IF NOT EXISTS idx_tasks_scheduled_date ON tasks(scheduled_date);

            -- 3. Tabela wydarzeń, spotkań i terminów w kalendarzu
            CREATE TABLE IF NOT EXISTS calendar_events (
                id TEXT PRIMARY KEY,
                project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
                title TEXT NOT NULL,
                description TEXT DEFAULT '',
                event_date TEXT NOT NULL,
                end_date TEXT,
                event_type TEXT DEFAULT 'event',
                color TEXT DEFAULT '#6366f1',
                all_day INTEGER DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_calendar_events_date ON calendar_events(event_date);
            CREATE INDEX IF NOT EXISTS idx_calendar_events_project ON calendar_events(project_id);
            "
        )?;
    }

    if current_version < 10 {
        apply_migration(
            conn,
            10,
            "
            -- 1. Konfiguracja połączenia projektu z GitHubem
            CREATE TABLE IF NOT EXISTS github_integrations (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
                repo_owner TEXT NOT NULL,
                repo_name TEXT NOT NULL,
                sync_direction TEXT DEFAULT 'bidirectional',
                auto_sync_interval_mins INTEGER DEFAULT 0,
                sync_labels INTEGER DEFAULT 1,
                sync_milestones INTEGER DEFAULT 1,
                last_synced_at TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            -- 2. Mapowanie kolumn Kanbanu na statusy / etykiety GitHub
            CREATE TABLE IF NOT EXISTS github_column_mappings (
                id TEXT PRIMARY KEY,
                integration_id TEXT NOT NULL REFERENCES github_integrations(id) ON DELETE CASCADE,
                column_id TEXT NOT NULL REFERENCES kanban_columns(id) ON DELETE CASCADE,
                github_status_name TEXT NOT NULL,
                github_state TEXT DEFAULT 'open',
                status_label TEXT,
                UNIQUE(integration_id, column_id)
            );

            -- 3. Powiązanie zadań (Atomów) z GitHub Issues
            CREATE TABLE IF NOT EXISTS github_task_links (
                task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
                integration_id TEXT NOT NULL REFERENCES github_integrations(id) ON DELETE CASCADE,
                github_issue_id INTEGER NOT NULL,
                github_issue_number INTEGER NOT NULL,
                github_node_id TEXT NOT NULL,
                github_html_url TEXT NOT NULL,
                github_updated_at TEXT NOT NULL,
                local_hash_at_sync TEXT NOT NULL,
                last_synced_at TEXT NOT NULL,
                sync_status TEXT DEFAULT 'synced'
            );

            CREATE INDEX IF NOT EXISTS idx_github_task_links_issue ON github_task_links(github_issue_number);
            CREATE INDEX IF NOT EXISTS idx_github_task_links_integration ON github_task_links(integration_id);
            "
        )?;
    }

    if current_version < 11 {
        apply_migration(
            conn,
            11,
            "
            -- Rozszerzenie integracji GitHub o Projects v2 (Faza 2)
            ALTER TABLE github_integrations ADD COLUMN project_v2_number INTEGER;
            ALTER TABLE github_integrations ADD COLUMN project_v2_node_id TEXT;
            ALTER TABLE github_column_mappings ADD COLUMN github_field_option_id TEXT;
            ALTER TABLE github_task_links ADD COLUMN github_project_item_id TEXT;
            "
        )?;
    }

    if current_version < 12 {
        apply_migration(
            conn,
            12,
            "
            -- Rozszerzenie wydarzeń kalendarza o short_id (referencje @event{}) oraz lokalizację
            ALTER TABLE calendar_events ADD COLUMN short_id TEXT;
            ALTER TABLE calendar_events ADD COLUMN location TEXT DEFAULT '';
            UPDATE calendar_events SET short_id = lower(substr(id, 1, 4)) WHERE short_id IS NULL OR short_id = '';
            CREATE INDEX IF NOT EXISTS idx_calendar_events_short_id ON calendar_events(short_id);
            "
        )?;
    }

    if current_version < 13 {
        apply_migration(
            conn,
            13,
            "
            -- Historia konwersacji Novus AI (persystencja wątków i wiadomości w SQLite)
            CREATE TABLE IF NOT EXISTS novus_conversations (
                id TEXT PRIMARY KEY,
                project_id TEXT,
                title TEXT NOT NULL,
                spectrum_mode TEXT NOT NULL DEFAULT 'all',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS novus_messages (
                id TEXT PRIMARY KEY,
                conversation_id TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
                content TEXT NOT NULL,
                problems_json TEXT NOT NULL DEFAULT '[]',
                related_notes_json TEXT NOT NULL DEFAULT '[]',
                related_tasks_json TEXT NOT NULL DEFAULT '[]',
                suggested_tasks_json TEXT NOT NULL DEFAULT '[]',
                spectrum_mode TEXT,
                model_name TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (conversation_id) REFERENCES novus_conversations(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_novus_conversations_project_updated
                ON novus_conversations(project_id, updated_at DESC);
            CREATE INDEX IF NOT EXISTS idx_novus_messages_conversation_created
                ON novus_messages(conversation_id, created_at ASC);
            "
        )?;
    }

    if current_version < 14 {
        apply_migration(
            conn,
            14,
            "
            -- Tabela idempotentności mutacji Outbox (Noven IDE -> Noven App)
            CREATE TABLE IF NOT EXISTS processed_mutations (
                client_mutation_id TEXT PRIMARY KEY,
                source TEXT NOT NULL DEFAULT 'noven_ide',
                result_json TEXT NOT NULL,
                processed_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE INDEX IF NOT EXISTS idx_processed_mutations_processed_at
                ON processed_mutations(processed_at);
            "
        )?;
    }

    if current_version < 15 {
        apply_migration(
            conn,
            15,
            "
            -- Relacje strukturalne zadań: podzadania i blokery (IDEA-003)
            CREATE TABLE IF NOT EXISTS task_relations (
                id TEXT PRIMARY KEY,
                task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                related_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                relation_type TEXT NOT NULL CHECK(relation_type IN ('subtask', 'blocked_by')),
                created_at TEXT NOT NULL,
                CHECK(task_id != related_task_id)
            );

            CREATE UNIQUE INDEX IF NOT EXISTS idx_task_relations_unique
                ON task_relations(task_id, related_task_id, relation_type);
            CREATE INDEX IF NOT EXISTS idx_task_relations_task
                ON task_relations(task_id);
            CREATE INDEX IF NOT EXISTS idx_task_relations_related
                ON task_relations(related_task_id);
            "
        )?;
    }

    if matches!(super::search_fts::init_fts5_schema(conn), Ok(true)) {
        let _ = super::search_fts::rebuild_fts5_index(conn);
        let _ = super::search_fts::ensure_fts5_triggers(conn);
    }

    super::gcal_sync::init_gcal_sync_schema(conn)?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_migrations_apply_successfully() {
        let mut conn = Connection::open_in_memory().unwrap();
        run_migrations(&mut conn).unwrap();

        let version: i32 = conn
            .query_row(
                "SELECT COALESCE(MAX(version), 0) FROM schema_version",
                [],
                |row| row.get(0),
            )
            .unwrap();

        assert_eq!(version, 15);
    }

    #[test]
    fn test_upsert_on_conflict_with_triggers() {
        let mut conn = Connection::open_in_memory().unwrap();
        run_migrations(&mut conn).unwrap();

        // Stwórz projekt i kolumnę kanban
        conn.execute(
            "INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p-upsert', 'Test Upsert', '2026-10-21', '2026-10-21')",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO kanban_columns (id, project_id, name, sort_order, created_at) VALUES ('c-todo', 'p-upsert', 'To Do', 0, '2026-10-21')",
            [],
        ).unwrap();

        // 1. Pierwszy INSERT zadania (uruchamia BEFORE INSERT trigger)
        conn.execute(
            "INSERT INTO tasks (id, project_id, column_id, title, sort_order, created_at, updated_at)
             VALUES ('task-upsert-1', 'p-upsert', 'c-todo', 'Pierwotny tytuł', 0, '2026-10-21', '2026-10-21')",
            [],
        ).unwrap();

        // 2. Operacja UPSERT z ON CONFLICT (wcześniej rzucała IntegrityError na daily_stats z powodu triggerów)
        let upsert_res = conn.execute(
            "INSERT INTO tasks (id, project_id, column_id, title, sort_order, created_at, updated_at)
             VALUES ('task-upsert-1', 'p-upsert', 'c-todo', 'Zaktualizowany tytuł', 1, '2026-10-21', '2026-10-21')
             ON CONFLICT(id) DO UPDATE SET title = excluded.title, sort_order = excluded.sort_order",
            [],
        );

        assert!(upsert_res.is_ok(), "Operacja UPSERT powinna przejść bez błędów IntegrityError");

        let title: String = conn.query_row(
            "SELECT title FROM tasks WHERE id = 'task-upsert-1'",
            [],
            |r| r.get(0),
        ).unwrap();
        assert_eq!(title, "Zaktualizowany tytuł");
    }

    #[test]
    fn test_failed_migration_rolls_back_atomically() {
        let mut conn = Connection::open_in_memory().unwrap();
        run_migrations(&mut conn).unwrap();

        // Próba migracji z błędem w SQL
        let res = apply_migration(&mut conn, 16,
            "
            CREATE TABLE test_partial (id TEXT PRIMARY KEY);
            THIS_IS_INVALID_SQL_THAT_FAILS;
            ",
        );
        assert!(res.is_err());

        // Wersja 16 nie powinna zostać zarejestrowana (stan bazy pozostaje na v15)
        let version: i32 = conn
            .query_row(
                "SELECT COALESCE(MAX(version), 0) FROM schema_version",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(version, 15);

        // Tabela test_partial nie powinna istnieć w bazie (wycofana przez rollback transakcji)
        let table_exists: bool = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='test_partial'",
                [],
                |row| Ok(row.get::<_, i64>(0)? > 0),
            )
            .unwrap();
        assert!(!table_exists);
    }
}


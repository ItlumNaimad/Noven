---
name: sqlite-rusqlite-patterns
description: >-
  Establishes safe concurrency patterns, pragmas, single-writer mutex model, and migration rules for SQLite with rusqlite in the Noven project. Use this skill when modifying database schemas, writing SQL queries, or handling database transactions and connections.
---

# SQLite & Rusqlite Concurrency Patterns in Noven

This skill codifies the database practices adopted to solve architectural issues (specifically **P3: SQLite pool anti-pattern** and **P4: Author tracking** from `AGENTS.md`).

---

## 1. Concurrency Architecture: Single Writer with `Mutex<Connection>`

1. **Why No Connection Pool**:
   - SQLite uses file-level/page-level locking and only supports a single writer at any given moment.
   - Traditional client-server connection pools (like r2d2 for PostgreSQL) lead to `SQLITE_BUSY` errors and deadlocks when concurrent threads attempt to write.
   - **Noven Pattern**: Use a single `Mutex<rusqlite::Connection>` for write operations, wrapped in `Database`.

2. **Essential PRAGMAs on Startup**:
   Every connection initialization in `connection.rs` must execute:
   ```sql
   PRAGMA journal_mode = WAL;        -- Write-Ahead Logging for high concurrency
   PRAGMA synchronous = NORMAL;      -- Optimal balance of safety and speed in WAL mode
   PRAGMA foreign_keys = ON;         -- Enforce relational integrity
   PRAGMA busy_timeout = 5000;       -- Wait up to 5s instead of immediate SQLITE_BUSY
   ```

---

## 2. Source Tracking (Fixing Problem P4)

All mutating operations on tables (`tasks`, `notes`, `task_movements`) must include the `source` column to track who performed the mutation:
- `'ui'` — Human user interacting with the GUI
- `'freebuff'` — Freebuff CLI orchestrator
- `'kimi'` — Kimi CLI backend agent
- `'antigravity'` — Antigravity CLI agent
- `'qodex'` — Qodex API tester

Example:
```rust
pub fn create_task(
    &self,
    task: &NewTask,
    source: &str, // 'ui', 'kimi', etc.
) -> Result<Task, DbError> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
        "INSERT INTO tasks (id, project_id, column_id, title, description, priority, sort_order, created_at, updated_at, source)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![task.id, task.project_id, task.column_id, task.title, task.description, task.priority, task.sort_order, now, now, source],
    )?;
    // ...
}
```

---

## 3. Atomic Transactions for Task Movements

Moving a task touches multiple tables and must be wrapped in an explicit transaction:
1. Update `tasks.column_id`, `tasks.sort_order`, `tasks.updated_at`.
2. If `column.is_done == 1`, set `tasks.completed_at = now`. If moved away from Done, clear `tasks.completed_at`.
3. Insert record into `task_movements (id, task_id, from_column_id, to_column_id, moved_at)`.
4. Update or upsert `daily_stats`.

```rust
let mut conn = self.conn.lock().unwrap();
let tx = conn.transaction()?;

// 1. Update task
tx.execute("UPDATE tasks SET column_id = ?1, sort_order = ?2, completed_at = ?3 WHERE id = ?4", ...)?;

// 2. Log movement
tx.execute("INSERT INTO task_movements ...", ...)?;

// 3. Update stats
tx.execute("INSERT INTO daily_stats (id, project_id, date, tasks_moved) VALUES (...) ON CONFLICT(project_id, date) DO UPDATE SET tasks_moved = tasks_moved + 1", ...)?;

tx.commit()?;
```

---

## 4. Schema Migrations (`migrations.rs`)

- All changes to the database schema must be append-only migrations registered in `MIGRATIONS` with a version number.
- `schema_version` table keeps track of the latest applied migration.
- Never alter historical migration strings; create a new numbered migration step for alterations.

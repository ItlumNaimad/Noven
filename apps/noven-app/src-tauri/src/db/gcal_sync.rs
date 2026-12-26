//! SQLite persistence for Google Calendar OAuth client configuration and sync mappings.
//!
//! Security notes:
//! - Stores NO client secrets, access tokens, or refresh tokens in SQLite.
//! - Only stores the user-supplied Desktop OAuth `client_id`, loopback port,
//!   conflict resolution preference, and per-project calendar sync cursors.

use crate::errors::AppError;
use crate::services::google_calendar::DEFAULT_LOOPBACK_PORT;
use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

pub const DEFAULT_CONFLICT_STRATEGY: &str = "last_write_wins";
pub const DEFAULT_SYNC_MODE: &str = "read_only";

/// Persisted non-secret Google OAuth 2.0 Desktop client configuration (`id = 1`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GcalOAuthConfigRecord {
    pub client_id: String,
    pub loopback_port: u16,
    pub conflict_strategy: String,
    pub updated_at: String,
}

/// Persisted mapping between a Noven project and a Google Calendar resource.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GcalSyncMapping {
    pub project_id: String,
    pub calendar_id: String,
    pub calendar_label: String,
    pub sync_mode: String,
    pub sync_token: Option<String>,
    pub last_synced_at: Option<String>,
    pub enabled: bool,
}

fn validate_client_id(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.chars().any(char::is_whitespace) {
        return Err(AppError::Validation(
            "client_id cannot contain whitespace".to_string(),
        ));
    }
    if trimmed.starts_with("GOCSPX-") {
        return Err(AppError::Validation(
            "client_id must be an OAuth Client ID, not a client secret".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

fn validate_loopback_port(port: u16) -> Result<u16, AppError> {
    if port == 0 {
        return Err(AppError::Validation(
            "loopback_port must be greater than 0".to_string(),
        ));
    }
    Ok(port)
}

fn normalize_conflict_strategy(raw: &str) -> Result<&'static str, AppError> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "last_write_wins" => Ok("last_write_wins"),
        "prefer_local" => Ok("prefer_local"),
        "prefer_google" => Ok("prefer_google"),
        other => Err(AppError::Validation(format!(
            "Invalid conflict_strategy '{other}' (allowed: last_write_wins, prefer_local, prefer_google)"
        ))),
    }
}

fn normalize_sync_mode(raw: &str) -> Result<&'static str, AppError> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "read_only" => Ok("read_only"),
        "read_write" => Ok("read_write"),
        "bidirectional" => Ok("bidirectional"),
        "push_only" => Ok("push_only"),
        other => Err(AppError::Validation(format!(
            "Invalid sync_mode '{other}' (allowed: read_only, read_write, bidirectional, push_only)"
        ))),
    }
}

fn require_non_empty<'a>(value: &'a str, field_name: &str) -> Result<&'a str, AppError> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation(format!("{field_name} cannot be empty")));
    }
    Ok(trimmed)
}

fn map_mapping_row(row: &rusqlite::Row<'_>) -> Result<GcalSyncMapping, rusqlite::Error> {
    Ok(GcalSyncMapping {
        project_id: row.get(0)?,
        calendar_id: row.get(1)?,
        calendar_label: row.get(2)?,
        sync_mode: row.get(3)?,
        sync_token: row.get(4)?,
        last_synced_at: row.get(5)?,
        enabled: row.get::<_, i64>(6)? != 0,
    })
}

/// Idempotently creates the `gcal_oauth_config` and `gcal_sync_mappings` tables.
pub fn init_gcal_sync_schema(conn: &Connection) -> Result<(), rusqlite::Error> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS gcal_oauth_config (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            client_id TEXT NOT NULL DEFAULT '',
            loopback_port INTEGER NOT NULL DEFAULT 48921,
            conflict_strategy TEXT NOT NULL DEFAULT 'last_write_wins',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS gcal_sync_mappings (
            project_id TEXT NOT NULL,
            calendar_id TEXT NOT NULL,
            calendar_label TEXT NOT NULL DEFAULT '',
            sync_mode TEXT NOT NULL DEFAULT 'read_only',
            sync_token TEXT,
            last_synced_at TEXT,
            enabled INTEGER NOT NULL DEFAULT 1,
            PRIMARY KEY (project_id, calendar_id)
        );

        CREATE INDEX IF NOT EXISTS idx_gcal_sync_mappings_project
            ON gcal_sync_mappings(project_id);",
    )
}

/// Reads the singleton non-secret Google OAuth config row, if present.
pub fn get_gcal_config(conn: &Connection) -> Result<Option<GcalOAuthConfigRecord>, rusqlite::Error> {
    let result = conn.query_row(
        "SELECT client_id, loopback_port, conflict_strategy, updated_at
         FROM gcal_oauth_config
         WHERE id = 1",
        [],
        |row| {
            let port_i64: i64 = row.get(1)?;
            let loopback_port = u16::try_from(port_i64).unwrap_or(DEFAULT_LOOPBACK_PORT);
            Ok(GcalOAuthConfigRecord {
                client_id: row.get(0)?,
                loopback_port,
                conflict_strategy: row.get(2)?,
                updated_at: row.get(3)?,
            })
        },
    );

    match result {
        Ok(record) => Ok(Some(record)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(err) => Err(err),
    }
}

/// Validates and upserts the singleton non-secret Google OAuth config row (`id = 1`).
pub fn save_gcal_config(
    conn: &Connection,
    client_id: &str,
    loopback_port: u16,
    conflict_strategy: &str,
) -> Result<GcalOAuthConfigRecord, AppError> {
    let clean_client_id = validate_client_id(client_id)?;
    let valid_port = validate_loopback_port(loopback_port)?;
    let strategy = normalize_conflict_strategy(conflict_strategy)?;
    let updated_at = Utc::now().to_rfc3339();

    conn.execute(
        "INSERT INTO gcal_oauth_config (id, client_id, loopback_port, conflict_strategy, updated_at)
         VALUES (1, ?1, ?2, ?3, ?4)
         ON CONFLICT(id) DO UPDATE SET
             client_id = excluded.client_id,
             loopback_port = excluded.loopback_port,
             conflict_strategy = excluded.conflict_strategy,
             updated_at = excluded.updated_at",
        params![clean_client_id, i64::from(valid_port), strategy, updated_at],
    )?;

    Ok(GcalOAuthConfigRecord {
        client_id: clean_client_id,
        loopback_port: valid_port,
        conflict_strategy: strategy.to_string(),
        updated_at,
    })
}

/// Lists Google Calendar sync mappings, optionally filtered by `project_id`.
pub fn list_gcal_mappings(
    conn: &Connection,
    project_id: Option<&str>,
) -> Result<Vec<GcalSyncMapping>, rusqlite::Error> {
    let filtered = project_id.map(str::trim).filter(|s| !s.is_empty());

    if let Some(pid) = filtered {
        let mut stmt = conn.prepare(
            "SELECT project_id, calendar_id, calendar_label, sync_mode, sync_token, last_synced_at, enabled
             FROM gcal_sync_mappings
             WHERE project_id = ?1
             ORDER BY calendar_label ASC, calendar_id ASC",
        )?;
        let rows = stmt.query_map(params![pid], map_mapping_row)?;
        rows.collect()
    } else {
        let mut stmt = conn.prepare(
            "SELECT project_id, calendar_id, calendar_label, sync_mode, sync_token, last_synced_at, enabled
             FROM gcal_sync_mappings
             ORDER BY project_id ASC, calendar_label ASC, calendar_id ASC",
        )?;
        let rows = stmt.query_map([], map_mapping_row)?;
        rows.collect()
    }
}

/// Inserts or updates a project-to-calendar mapping while preserving existing sync cursor fields.
pub fn upsert_gcal_mapping(
    conn: &Connection,
    project_id: &str,
    calendar_id: &str,
    calendar_label: &str,
    sync_mode: &str,
    enabled: bool,
) -> Result<GcalSyncMapping, AppError> {
    let pid = require_non_empty(project_id, "project_id")?;
    let cid = require_non_empty(calendar_id, "calendar_id")?;
    let label = calendar_label.trim();
    let mode = normalize_sync_mode(sync_mode)?;
    let enabled_int: i64 = if enabled { 1 } else { 0 };

    conn.execute(
        "INSERT INTO gcal_sync_mappings (project_id, calendar_id, calendar_label, sync_mode, enabled)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(project_id, calendar_id) DO UPDATE SET
             calendar_label = excluded.calendar_label,
             sync_mode = excluded.sync_mode,
             enabled = excluded.enabled",
        params![pid, cid, label, mode, enabled_int],
    )?;

    let mapping = conn.query_row(
        "SELECT project_id, calendar_id, calendar_label, sync_mode, sync_token, last_synced_at, enabled
         FROM gcal_sync_mappings
         WHERE project_id = ?1 AND calendar_id = ?2",
        params![pid, cid],
        map_mapping_row,
    )?;

    Ok(mapping)
}

/// Deletes a project-to-calendar sync mapping. Returns `true` if a row was removed.
pub fn delete_gcal_mapping(
    conn: &Connection,
    project_id: &str,
    calendar_id: &str,
) -> Result<bool, AppError> {
    let pid = require_non_empty(project_id, "project_id")?;
    let cid = require_non_empty(calendar_id, "calendar_id")?;

    let affected = conn.execute(
        "DELETE FROM gcal_sync_mappings WHERE project_id = ?1 AND calendar_id = ?2",
        params![pid, cid],
    )?;

    Ok(affected > 0)
}

/// Updates the incremental `sync_token` and `last_synced_at` cursor for a mapping.
/// Passing `sync_token: None` clears the cursor to force a full resync on the next run.
/// Returns `true` if a matching mapping row was updated.
pub fn update_gcal_sync_cursor(
    conn: &Connection,
    project_id: &str,
    calendar_id: &str,
    sync_token: Option<&str>,
    last_synced_at: Option<&str>,
) -> Result<bool, AppError> {
    let pid = require_non_empty(project_id, "project_id")?;
    let cid = require_non_empty(calendar_id, "calendar_id")?;
    let clean_token = sync_token.map(str::trim).filter(|s| !s.is_empty());
    let clean_synced_at = last_synced_at.map(str::trim).filter(|s| !s.is_empty());

    let affected = conn.execute(
        "UPDATE gcal_sync_mappings
         SET sync_token = ?1, last_synced_at = ?2
         WHERE project_id = ?3 AND calendar_id = ?4",
        params![clean_token, clean_synced_at, pid, cid],
    )?;

    Ok(affected > 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_conn() -> Connection {
        let conn = Connection::open_in_memory().expect("in-memory sqlite should open");
        init_gcal_sync_schema(&conn).expect("schema init should succeed");
        conn
    }

    #[test]
    fn init_schema_is_idempotent() {
        let conn = setup_conn();
        init_gcal_sync_schema(&conn).expect("second schema init should succeed");

        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master
                 WHERE type = 'table' AND name IN ('gcal_oauth_config', 'gcal_sync_mappings')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 2);
    }

    #[test]
    fn config_crud_and_validation() {
        let conn = setup_conn();
        assert!(get_gcal_config(&conn).unwrap().is_none());

        let saved = save_gcal_config(
            &conn,
            "  123456.apps.googleusercontent.com  ",
            48921,
            "prefer_local",
        )
        .unwrap();
        assert_eq!(saved.client_id, "123456.apps.googleusercontent.com");
        assert_eq!(saved.loopback_port, 48921);
        assert_eq!(saved.conflict_strategy, "prefer_local");

        let fetched = get_gcal_config(&conn).unwrap().expect("config should exist");
        assert_eq!(fetched.client_id, saved.client_id);
        assert_eq!(fetched.conflict_strategy, "prefer_local");

        // Singleton row is updated in place
        save_gcal_config(&conn, "", 49000, "prefer_google").unwrap();
        let row_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM gcal_oauth_config", [], |r| r.get(0))
            .unwrap();
        assert_eq!(row_count, 1);
        let updated = get_gcal_config(&conn).unwrap().unwrap();
        assert_eq!(updated.client_id, "");
        assert_eq!(updated.loopback_port, 49000);
        assert_eq!(updated.conflict_strategy, "prefer_google");

        // Rejects client secrets, whitespace, zero port, and unknown strategy
        assert!(matches!(
            save_gcal_config(&conn, "GOCSPX-secret-value", 48921, "last_write_wins"),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            save_gcal_config(&conn, "bad client id", 48921, "last_write_wins"),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            save_gcal_config(&conn, "ok.apps.googleusercontent.com", 0, "last_write_wins"),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            save_gcal_config(&conn, "ok.apps.googleusercontent.com", 48921, "unknown"),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn mapping_crud_preserves_cursor_and_supports_reset_and_delete() {
        let conn = setup_conn();

        let created = upsert_gcal_mapping(
            &conn,
            "proj-1",
            "primary",
            "Primary Calendar",
            "read_only",
            true,
        )
        .unwrap();
        assert_eq!(created.sync_token, None);
        assert_eq!(created.last_synced_at, None);
        assert!(created.enabled);

        upsert_gcal_mapping(
            &conn,
            "proj-2",
            "team@group.calendar.google.com",
            "Team",
            "bidirectional",
            true,
        )
        .unwrap();

        let updated_cursor = update_gcal_sync_cursor(
            &conn,
            "proj-1",
            "primary",
            Some("sync-tok-abc"),
            Some("2026-12-26T12:00:00Z"),
        )
        .unwrap();
        assert!(updated_cursor);

        // Updating label/mode/enabled must preserve sync cursor columns
        let updated = upsert_gcal_mapping(
            &conn,
            "proj-1",
            "primary",
            "Personal",
            "bidirectional",
            false,
        )
        .unwrap();
        assert_eq!(updated.calendar_label, "Personal");
        assert_eq!(updated.sync_mode, "bidirectional");
        assert!(!updated.enabled);
        assert_eq!(updated.sync_token.as_deref(), Some("sync-tok-abc"));
        assert_eq!(
            updated.last_synced_at.as_deref(),
            Some("2026-12-26T12:00:00Z")
        );

        let proj1_only = list_gcal_mappings(&conn, Some("proj-1")).unwrap();
        assert_eq!(proj1_only.len(), 1);
        assert_eq!(proj1_only[0].calendar_id, "primary");

        let all = list_gcal_mappings(&conn, None).unwrap();
        assert_eq!(all.len(), 2);

        // Clearing sync_token resets incremental cursor while retaining timestamp
        assert!(update_gcal_sync_cursor(
            &conn,
            "proj-1",
            "primary",
            None,
            Some("2026-12-26T12:05:00Z")
        )
        .unwrap());
        let after_reset = list_gcal_mappings(&conn, Some("proj-1")).unwrap();
        assert_eq!(after_reset[0].sync_token, None);
        assert_eq!(
            after_reset[0].last_synced_at.as_deref(),
            Some("2026-12-26T12:05:00Z")
        );

        assert!(!update_gcal_sync_cursor(
            &conn,
            "proj-missing",
            "primary",
            Some("tok"),
            None
        )
        .unwrap());

        assert!(delete_gcal_mapping(&conn, "proj-1", "primary").unwrap());
        assert!(!delete_gcal_mapping(&conn, "proj-1", "primary").unwrap());
        assert_eq!(list_gcal_mappings(&conn, None).unwrap().len(), 1);

        let rw = upsert_gcal_mapping(
            &conn,
            "proj-rw",
            "primary",
            "ReadWrite",
            "read_write",
            true,
        )
        .unwrap();
        assert_eq!(rw.sync_mode, "read_write");
    }

    #[test]
    fn mapping_rejects_empty_ids_and_invalid_sync_mode() {
        let conn = setup_conn();
        assert!(matches!(
            upsert_gcal_mapping(&conn, "   ", "primary", "Label", "read_only", true),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            upsert_gcal_mapping(&conn, "proj-1", "", "Label", "read_only", true),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            upsert_gcal_mapping(&conn, "proj-1", "primary", "Label", "invalid", true),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            delete_gcal_mapping(&conn, "", "primary"),
            Err(AppError::Validation(_))
        ));
    }
}

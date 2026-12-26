use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FtsSearchHit {
    pub entity_type: String,
    pub id: String,
    pub title: String,
    pub snippet: String,
    pub score: f64,
}

fn is_fts5_unavailable_error(err: &rusqlite::Error) -> bool {
    let msg = err.to_string().to_ascii_lowercase();
    msg.contains("no such module") || msg.contains("fts5")
}

fn fts_tables_exist(conn: &Connection) -> bool {
    conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('notes_fts', 'tasks_fts')",
        [],
        |r| r.get::<_, i64>(0),
    )
    .map(|count| count == 2)
    .unwrap_or(false)
}

/// Idempotently creates the `notes_fts` and `tasks_fts` FTS5 virtual tables.
/// Returns `Ok(true)` if FTS5 is available and initialized, or `Ok(false)` if
/// the SQLite build lacks the FTS5 module.
pub fn init_fts5_schema(conn: &Connection) -> Result<bool, rusqlite::Error> {
    let sql = "
        CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
            note_id UNINDEXED,
            project_id UNINDEXED,
            title,
            content,
            tokenize='unicode61 remove_diacritics 2'
        );

        CREATE VIRTUAL TABLE IF NOT EXISTS tasks_fts USING fts5(
            task_id UNINDEXED,
            project_id UNINDEXED,
            short_id,
            title,
            description,
            tokenize='unicode61 remove_diacritics 2'
        );
    ";

    match conn.execute_batch(sql) {
        Ok(()) => Ok(true),
        Err(e) if is_fts5_unavailable_error(&e) => Ok(false),
        Err(e) => Err(e),
    }
}

/// Idempotently creates `AFTER INSERT`, `AFTER UPDATE`, and `AFTER DELETE`
/// triggers keeping `notes_fts` and `tasks_fts` automatically synchronized with
/// the authoritative `notes` and `tasks` tables.
///
/// Returns `Ok(true)` when triggers are installed, or `Ok(false)` if the FTS5
/// virtual tables do not exist or FTS5 is unavailable in this SQLite build.
pub fn ensure_fts5_triggers(conn: &Connection) -> Result<bool, rusqlite::Error> {
    if !fts_tables_exist(conn) {
        return Ok(false);
    }

    let sql = "
        CREATE TRIGGER IF NOT EXISTS notes_fts_ai
        AFTER INSERT ON notes
        BEGIN
            DELETE FROM notes_fts WHERE note_id = NEW.id;
            INSERT INTO notes_fts (note_id, project_id, title, content)
            VALUES (NEW.id, NEW.project_id, COALESCE(NEW.title, ''), COALESCE(NEW.content, ''));
        END;

        CREATE TRIGGER IF NOT EXISTS notes_fts_au
        AFTER UPDATE OF id, project_id, title, content ON notes
        BEGIN
            DELETE FROM notes_fts WHERE note_id = OLD.id;
            INSERT INTO notes_fts (note_id, project_id, title, content)
            VALUES (NEW.id, NEW.project_id, COALESCE(NEW.title, ''), COALESCE(NEW.content, ''));
        END;

        CREATE TRIGGER IF NOT EXISTS notes_fts_ad
        AFTER DELETE ON notes
        BEGIN
            DELETE FROM notes_fts WHERE note_id = OLD.id;
        END;

        CREATE TRIGGER IF NOT EXISTS tasks_fts_ai
        AFTER INSERT ON tasks
        BEGIN
            DELETE FROM tasks_fts WHERE task_id = NEW.id;
            INSERT INTO tasks_fts (task_id, project_id, short_id, title, description)
            VALUES (NEW.id, NEW.project_id, COALESCE(NEW.short_id, ''), COALESCE(NEW.title, ''), COALESCE(NEW.description, ''));
        END;

        CREATE TRIGGER IF NOT EXISTS tasks_fts_au
        AFTER UPDATE OF id, project_id, short_id, title, description ON tasks
        BEGIN
            DELETE FROM tasks_fts WHERE task_id = OLD.id;
            INSERT INTO tasks_fts (task_id, project_id, short_id, title, description)
            VALUES (NEW.id, NEW.project_id, COALESCE(NEW.short_id, ''), COALESCE(NEW.title, ''), COALESCE(NEW.description, ''));
        END;

        CREATE TRIGGER IF NOT EXISTS tasks_fts_ad
        AFTER DELETE ON tasks
        BEGIN
            DELETE FROM tasks_fts WHERE task_id = OLD.id;
        END;
    ";

    match conn.execute_batch(sql) {
        Ok(()) => Ok(true),
        Err(e) if is_fts5_unavailable_error(&e) => Ok(false),
        Err(e) => Err(e),
    }
}

/// Atomically rebuilds both FTS5 indexes from the authoritative `notes` and `tasks` tables.
pub fn rebuild_fts5_index(conn: &Connection) -> Result<(), rusqlite::Error> {
    let sql = "
        SAVEPOINT fts5_rebuild;
        DELETE FROM notes_fts;
        INSERT INTO notes_fts (note_id, project_id, title, content)
        SELECT id, project_id, COALESCE(title, ''), COALESCE(content, '')
        FROM notes;

        DELETE FROM tasks_fts;
        INSERT INTO tasks_fts (task_id, project_id, short_id, title, description)
        SELECT id, project_id, COALESCE(short_id, ''), COALESCE(title, ''), COALESCE(description, '')
        FROM tasks;
        RELEASE fts5_rebuild;
    ";

    if let Err(err) = conn.execute_batch(sql) {
        let _ = conn.execute_batch("ROLLBACK TO fts5_rebuild; RELEASE fts5_rebuild;");
        return Err(err);
    }

    Ok(())
}

pub fn upsert_note_fts(
    conn: &Connection,
    note_id: &str,
    project_id: &str,
    title: &str,
    content: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM notes_fts WHERE note_id = ?1", params![note_id])?;
    conn.execute(
        "INSERT INTO notes_fts (note_id, project_id, title, content) VALUES (?1, ?2, ?3, ?4)",
        params![note_id, project_id, title, content],
    )?;
    Ok(())
}

pub fn delete_note_fts(conn: &Connection, note_id: &str) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM notes_fts WHERE note_id = ?1", params![note_id])?;
    Ok(())
}

pub fn upsert_task_fts(
    conn: &Connection,
    task_id: &str,
    project_id: &str,
    short_id: Option<&str>,
    title: &str,
    description: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM tasks_fts WHERE task_id = ?1", params![task_id])?;
    conn.execute(
        "INSERT INTO tasks_fts (task_id, project_id, short_id, title, description) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![task_id, project_id, short_id.unwrap_or(""), title, description],
    )?;
    Ok(())
}

pub fn delete_task_fts(conn: &Connection, task_id: &str) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM tasks_fts WHERE task_id = ?1", params![task_id])?;
    Ok(())
}

/// Sanitizes arbitrary user/agent input into a safe FTS5 MATCH expression.
/// Each token is quoted and suffixed with `*` for prefix matching, stripping
/// FTS5 operator characters and standalone boolean keywords.
pub fn sanitize_fts5_query(raw: &str) -> String {
    let mut terms = Vec::new();
    for piece in raw.split_whitespace() {
        let cleaned: String = piece
            .chars()
            .filter(|c| c.is_alphanumeric() || *c == '_')
            .collect();
        if cleaned.is_empty() {
            continue;
        }
        let upper = cleaned.to_ascii_uppercase();
        if matches!(upper.as_str(), "AND" | "OR" | "NOT" | "NEAR") {
            continue;
        }
        terms.push(format!("\"{cleaned}\"*"));
    }
    terms.join(" ")
}

fn escape_like_pattern(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '\\' | '%' | '_' => {
                out.push('\\');
                out.push(ch);
            }
            _ => out.push(ch),
        }
    }
    format!("%{out}%")
}

fn make_snippet(text: &str, q_lower: &str, max_chars: usize) -> String {
    let normalized = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.is_empty() {
        return String::new();
    }

    let total_chars = normalized.chars().count();
    let lower = normalized.to_lowercase();

    if let Some(byte_idx) = lower.find(q_lower) {
        let char_pos = lower[..byte_idx].chars().count();
        let q_chars = q_lower.chars().count();
        let context_before = max_chars.saturating_sub(q_chars) / 2;
        let mut start_char = char_pos.saturating_sub(context_before);
        let end_char = (start_char + max_chars).min(total_chars);
        if end_char == total_chars && total_chars > max_chars {
            start_char = total_chars - max_chars;
        }

        let body: String = normalized
            .chars()
            .skip(start_char)
            .take(end_char.saturating_sub(start_char))
            .collect();

        let prefix = if start_char > 0 { "..." } else { "" };
        let suffix = if end_char < total_chars { "..." } else { "" };
        format!("{prefix}{body}{suffix}")
    } else {
        let mut chars = normalized.chars();
        let body: String = chars.by_ref().take(max_chars).collect();
        if chars.next().is_some() {
            format!("{body}...")
        } else {
            body
        }
    }
}

fn search_like_fallback(
    conn: &Connection,
    project_id: Option<&str>,
    query: &str,
    limit: usize,
) -> Result<Vec<FtsSearchHit>, rusqlite::Error> {
    let pattern = escape_like_pattern(query);
    let q_lower = query.to_lowercase();
    let mut hits = Vec::new();

    if let Some(pid) = project_id {
        let mut stmt = conn.prepare(
            "SELECT id, title, COALESCE(content, '')
             FROM notes
             WHERE project_id = ?1
               AND (LOWER(title) LIKE LOWER(?2) ESCAPE '\\' OR LOWER(COALESCE(content, '')) LIKE LOWER(?2) ESCAPE '\\')",
        )?;
        let rows = stmt.query_map(params![pid, pattern], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        for row in rows {
            let (id, title, content) = row?;
            let title_lower = title.to_lowercase();
            let score = if title_lower == q_lower {
                3.0
            } else if title_lower.contains(&q_lower) {
                2.0
            } else {
                1.0
            };
            hits.push(FtsSearchHit {
                entity_type: "note".to_string(),
                id,
                title,
                snippet: make_snippet(&content, &q_lower, 160),
                score,
            });
        }

        let mut tstmt = conn.prepare(
            "SELECT id, COALESCE(short_id, ''), title, COALESCE(description, '')
             FROM tasks
             WHERE project_id = ?1
               AND (LOWER(title) LIKE LOWER(?2) ESCAPE '\\'
                 OR LOWER(COALESCE(description, '')) LIKE LOWER(?2) ESCAPE '\\'
                 OR LOWER(COALESCE(short_id, '')) LIKE LOWER(?2) ESCAPE '\\')",
        )?;
        let trows = tstmt.query_map(params![pid, pattern], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })?;
        for row in trows {
            let (id, short_id, title, description) = row?;
            let title_lower = title.to_lowercase();
            let short_lower = short_id.to_lowercase();
            let score = if short_lower == q_lower || title_lower == q_lower {
                3.0
            } else if title_lower.contains(&q_lower) || short_lower.contains(&q_lower) {
                2.0
            } else {
                1.0
            };
            hits.push(FtsSearchHit {
                entity_type: "task".to_string(),
                id,
                title,
                snippet: make_snippet(&description, &q_lower, 160),
                score,
            });
        }
    } else {
        let mut stmt = conn.prepare(
            "SELECT id, title, COALESCE(content, '')
             FROM notes
             WHERE LOWER(title) LIKE LOWER(?1) ESCAPE '\\' OR LOWER(COALESCE(content, '')) LIKE LOWER(?1) ESCAPE '\\'",
        )?;
        let rows = stmt.query_map(params![pattern], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        for row in rows {
            let (id, title, content) = row?;
            let title_lower = title.to_lowercase();
            let score = if title_lower == q_lower {
                3.0
            } else if title_lower.contains(&q_lower) {
                2.0
            } else {
                1.0
            };
            hits.push(FtsSearchHit {
                entity_type: "note".to_string(),
                id,
                title,
                snippet: make_snippet(&content, &q_lower, 160),
                score,
            });
        }

        let mut tstmt = conn.prepare(
            "SELECT id, COALESCE(short_id, ''), title, COALESCE(description, '')
             FROM tasks
             WHERE LOWER(title) LIKE LOWER(?1) ESCAPE '\\'
                OR LOWER(COALESCE(description, '')) LIKE LOWER(?1) ESCAPE '\\'
                OR LOWER(COALESCE(short_id, '')) LIKE LOWER(?1) ESCAPE '\\'",
        )?;
        let trows = tstmt.query_map(params![pattern], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })?;
        for row in trows {
            let (id, short_id, title, description) = row?;
            let title_lower = title.to_lowercase();
            let short_lower = short_id.to_lowercase();
            let score = if short_lower == q_lower || title_lower == q_lower {
                3.0
            } else if title_lower.contains(&q_lower) || short_lower.contains(&q_lower) {
                2.0
            } else {
                1.0
            };
            hits.push(FtsSearchHit {
                entity_type: "task".to_string(),
                id,
                title,
                snippet: make_snippet(&description, &q_lower, 160),
                score,
            });
        }
    }

    hits.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(Ordering::Equal)
            .then_with(|| a.entity_type.cmp(&b.entity_type))
            .then_with(|| a.id.cmp(&b.id))
    });
    hits.truncate(limit);
    Ok(hits)
}

fn search_fts5_inner(
    conn: &Connection,
    project_id: Option<&str>,
    match_expr: &str,
    limit: usize,
) -> Result<Vec<FtsSearchHit>, rusqlite::Error> {
    let mut hits = Vec::new();
    let limit_i64 = limit as i64;

    if let Some(pid) = project_id {
        let mut nstmt = conn.prepare(
            "SELECT note_id, title,
                    snippet(notes_fts, 3, '[', ']', '...', 18),
                    bm25(notes_fts, 0.0, 0.0, 5.0, 1.0) AS rank
             FROM notes_fts
             WHERE notes_fts MATCH ?1 AND project_id = ?2
             ORDER BY rank ASC
             LIMIT ?3",
        )?;
        let nrows = nstmt.query_map(params![match_expr, pid, limit_i64], |r| {
            let rank: f64 = r.get(3)?;
            Ok(FtsSearchHit {
                entity_type: "note".to_string(),
                id: r.get(0)?,
                title: r.get(1)?,
                snippet: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                score: -rank,
            })
        })?;
        for row in nrows {
            hits.push(row?);
        }

        let mut tstmt = conn.prepare(
            "SELECT task_id, title,
                    snippet(tasks_fts, 4, '[', ']', '...', 18),
                    bm25(tasks_fts, 0.0, 0.0, 4.0, 5.0, 1.0) AS rank
             FROM tasks_fts
             WHERE tasks_fts MATCH ?1 AND project_id = ?2
             ORDER BY rank ASC
             LIMIT ?3",
        )?;
        let trows = tstmt.query_map(params![match_expr, pid, limit_i64], |r| {
            let rank: f64 = r.get(3)?;
            Ok(FtsSearchHit {
                entity_type: "task".to_string(),
                id: r.get(0)?,
                title: r.get(1)?,
                snippet: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                score: -rank,
            })
        })?;
        for row in trows {
            hits.push(row?);
        }
    } else {
        let mut nstmt = conn.prepare(
            "SELECT note_id, title,
                    snippet(notes_fts, 3, '[', ']', '...', 18),
                    bm25(notes_fts, 0.0, 0.0, 5.0, 1.0) AS rank
             FROM notes_fts
             WHERE notes_fts MATCH ?1
             ORDER BY rank ASC
             LIMIT ?2",
        )?;
        let nrows = nstmt.query_map(params![match_expr, limit_i64], |r| {
            let rank: f64 = r.get(3)?;
            Ok(FtsSearchHit {
                entity_type: "note".to_string(),
                id: r.get(0)?,
                title: r.get(1)?,
                snippet: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                score: -rank,
            })
        })?;
        for row in nrows {
            hits.push(row?);
        }

        let mut tstmt = conn.prepare(
            "SELECT task_id, title,
                    snippet(tasks_fts, 4, '[', ']', '...', 18),
                    bm25(tasks_fts, 0.0, 0.0, 4.0, 5.0, 1.0) AS rank
             FROM tasks_fts
             WHERE tasks_fts MATCH ?1
             ORDER BY rank ASC
             LIMIT ?2",
        )?;
        let trows = tstmt.query_map(params![match_expr, limit_i64], |r| {
            let rank: f64 = r.get(3)?;
            Ok(FtsSearchHit {
                entity_type: "task".to_string(),
                id: r.get(0)?,
                title: r.get(1)?,
                snippet: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                score: -rank,
            })
        })?;
        for row in trows {
            hits.push(row?);
        }
    }

    hits.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(Ordering::Equal)
            .then_with(|| a.entity_type.cmp(&b.entity_type))
            .then_with(|| a.id.cmp(&b.id))
    });
    hits.truncate(limit);
    Ok(hits)
}

/// Performs ranked full-text search across notes and tasks using FTS5 BM25.
/// Falls back gracefully to case-insensitive `LIKE` matching if FTS5 tables are
/// absent or the query triggers an FTS5 syntax error.
pub fn search_fts_bm25(
    conn: &Connection,
    project_id: Option<&str>,
    query: &str,
    limit: usize,
) -> Result<Vec<FtsSearchHit>, rusqlite::Error> {
    let trimmed = query.trim();
    if trimmed.is_empty() || limit == 0 {
        return Ok(Vec::new());
    }
    let clamped_limit = limit.min(200);
    let sanitized = sanitize_fts5_query(trimmed);

    if fts_tables_exist(conn) && !sanitized.is_empty() {
        match search_fts5_inner(conn, project_id, &sanitized, clamped_limit) {
            Ok(hits) => return Ok(hits),
            Err(err) if is_fts5_unavailable_error(&err) => {
                // Fall back to LIKE below
            }
            Err(_) => {
                // Any FTS5 parse/runtime error gracefully degrades to LIKE
            }
        }
    }

    search_like_fallback(conn, project_id, trimmed, clamped_limit)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_base_schema(conn: &Connection) {
        conn.execute_batch(
            "CREATE TABLE notes (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                title TEXT NOT NULL,
                content TEXT DEFAULT ''
            );
            CREATE TABLE tasks (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                short_id TEXT,
                title TEXT NOT NULL,
                description TEXT DEFAULT ''
            );",
        )
        .unwrap();
    }

    #[test]
    fn test_init_fts5_schema_is_idempotent() {
        let conn = Connection::open_in_memory().unwrap();
        setup_base_schema(&conn);
        assert!(init_fts5_schema(&conn).unwrap());
        assert!(init_fts5_schema(&conn).unwrap());
        assert!(fts_tables_exist(&conn));
    }

    #[test]
    fn test_sanitize_fts5_query_strips_operators_and_keywords() {
        assert_eq!(sanitize_fts5_query("hello world"), "\"hello\"* \"world\"*");
        assert_eq!(
            sanitize_fts5_query("foo* \"bar\": (baz) AND NOT OR NEAR"),
            "\"foo\"* \"bar\"* \"baz\"*"
        );
        assert_eq!(sanitize_fts5_query("*** \"\" :^()"), "");
    }

    #[test]
    fn test_rebuild_and_bm25_ranking_and_project_filter() {
        let conn = Connection::open_in_memory().unwrap();
        setup_base_schema(&conn);
        assert!(init_fts5_schema(&conn).unwrap());

        conn.execute(
            "INSERT INTO notes (id, project_id, title, content) VALUES
             ('n1', 'p1', 'Architektura FTS5', 'Wstęp do wyszukiwania pełnotekstowego'),
             ('n2', 'p1', 'Luźna notatka', 'Mentioned architektura only once in body'),
             ('n3', 'p2', 'Architektura innego projektu', 'Inny projekt')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO tasks (id, project_id, short_id, title, description) VALUES
             ('t1', 'p1', 'a1b2', 'Optymalizacja indeksu', 'Sprawdzić BM25 i architektura wyszukiwania')",
            [],
        )
        .unwrap();

        rebuild_fts5_index(&conn).unwrap();

        let hits = search_fts_bm25(&conn, Some("p1"), "architektura", 10).unwrap();
        assert_eq!(hits.len(), 3);
        // Title match (n1) must rank above body-only matches (n2, t1)
        assert_eq!(hits[0].entity_type, "note");
        assert_eq!(hits[0].id, "n1");
        assert!(hits[0].score > hits[1].score);
        assert!(hits.iter().all(|h| h.id != "n3"));

        // Global search includes p2 note
        let all_hits = search_fts_bm25(&conn, None, "architektura", 10).unwrap();
        assert_eq!(all_hits.len(), 4);
    }

    #[test]
    fn test_upsert_and_delete_sync_helpers() {
        let conn = Connection::open_in_memory().unwrap();
        setup_base_schema(&conn);
        assert!(init_fts5_schema(&conn).unwrap());

        upsert_note_fts(&conn, "n1", "p1", "Alpha", "First draft").unwrap();
        upsert_task_fts(&conn, "t1", "p1", Some("x9y8"), "Beta", "Task body").unwrap();

        let r1 = search_fts_bm25(&conn, Some("p1"), "draft", 5).unwrap();
        assert_eq!(r1.len(), 1);
        assert_eq!(r1[0].id, "n1");

        // Update replaces old index entry (no duplicates)
        upsert_note_fts(&conn, "n1", "p1", "Alpha v2", "Second revision").unwrap();
        assert!(search_fts_bm25(&conn, Some("p1"), "draft", 5).unwrap().is_empty());
        let r2 = search_fts_bm25(&conn, Some("p1"), "revision", 5).unwrap();
        assert_eq!(r2.len(), 1);

        // Task short_id searchable
        let r3 = search_fts_bm25(&conn, Some("p1"), "x9y8", 5).unwrap();
        assert_eq!(r3.len(), 1);
        assert_eq!(r3[0].entity_type, "task");

        delete_note_fts(&conn, "n1").unwrap();
        delete_task_fts(&conn, "t1").unwrap();
        assert!(search_fts_bm25(&conn, Some("p1"), "revision", 5).unwrap().is_empty());
        assert!(search_fts_bm25(&conn, Some("p1"), "x9y8", 5).unwrap().is_empty());
    }

    #[test]
    fn test_polish_diacritics_and_special_chars_safe() {
        let conn = Connection::open_in_memory().unwrap();
        setup_base_schema(&conn);
        assert!(init_fts5_schema(&conn).unwrap());

        upsert_note_fts(&conn, "n1", "p1", "Łączność", "Protokół między agentami").unwrap();

        let by_diacritic = search_fts_bm25(&conn, Some("p1"), "łączność", 5).unwrap();
        assert_eq!(by_diacritic.len(), 1);
        // SQLite unicode61 remove_diacritics 2 folds decomposing marks (ę->e, ó->o, ą->a, ć->c, ń->n, ś->s, ź->z, ż->z; Polish ł/Ł is distinct in Unicode)
        let by_ascii_decomposed = search_fts_bm25(&conn, Some("p1"), "miedzy agent", 5).unwrap();
        assert_eq!(by_ascii_decomposed.len(), 1);

        // Special FTS5 syntax chars do not error
        let tricky = search_fts_bm25(&conn, Some("p1"), "\"łą\"* (protokół):", 5).unwrap();
        assert_eq!(tricky.len(), 1);
    }

    #[test]
    fn test_like_fallback_without_fts5_tables_and_empty_query() {
        let conn = Connection::open_in_memory().unwrap();
        setup_base_schema(&conn);
        // Intentionally do NOT call init_fts5_schema

        conn.execute(
            "INSERT INTO notes (id, project_id, title, content) VALUES ('n1', 'p1', 'Fallback Note', '100% pure_sql match')",
            [],
        )
        .unwrap();

        let hits = search_fts_bm25(&conn, Some("p1"), "pure_sql", 5).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, "n1");

        // Punctuation-only query falls back to LIKE safely and matches literal %
        let pct = search_fts_bm25(&conn, Some("p1"), "%", 5).unwrap();
        assert_eq!(pct.len(), 1);

        assert!(search_fts_bm25(&conn, Some("p1"), "   ", 5).unwrap().is_empty());
        assert!(search_fts_bm25(&conn, Some("p1"), "Fallback", 0).unwrap().is_empty());
    }

    #[test]
    fn test_ensure_fts5_triggers_returns_false_without_fts_tables() {
        let conn = Connection::open_in_memory().unwrap();
        setup_base_schema(&conn);
        assert!(!ensure_fts5_triggers(&conn).unwrap());
    }

    #[test]
    fn test_fts5_triggers_keep_index_synced_without_rebuild() {
        let conn = Connection::open_in_memory().unwrap();
        setup_base_schema(&conn);
        assert!(init_fts5_schema(&conn).unwrap());
        // Idempotent installation
        assert!(ensure_fts5_triggers(&conn).unwrap());
        assert!(ensure_fts5_triggers(&conn).unwrap());

        // INSERT on notes and tasks without calling rebuild_fts5_index
        conn.execute(
            "INSERT INTO notes (id, project_id, title, content)
             VALUES ('n1', 'p1', 'Trigger Note', 'Initial livebody token')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO tasks (id, project_id, short_id, title, description)
             VALUES ('t1', 'p1', 'ab12', 'Trigger Task', 'Initial taskbody token')",
            [],
        )
        .unwrap();

        let note_hits = search_fts_bm25(&conn, Some("p1"), "livebody", 10).unwrap();
        assert_eq!(note_hits.len(), 1);
        assert_eq!(note_hits[0].entity_type, "note");
        assert_eq!(note_hits[0].id, "n1");

        let task_hits = search_fts_bm25(&conn, Some("p1"), "ab12", 10).unwrap();
        assert_eq!(task_hits.len(), 1);
        assert_eq!(task_hits[0].entity_type, "task");
        assert_eq!(task_hits[0].id, "t1");

        // UPDATE replaces index entries cleanly without duplicates
        conn.execute(
            "UPDATE notes SET title = 'Updated Note', content = 'Refreshed notebody' WHERE id = 'n1'",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE tasks SET short_id = 'cd34', title = 'Updated Task', description = 'Refreshed taskbody' WHERE id = 't1'",
            [],
        )
        .unwrap();

        assert!(search_fts_bm25(&conn, Some("p1"), "livebody", 10).unwrap().is_empty());
        assert!(search_fts_bm25(&conn, Some("p1"), "ab12", 10).unwrap().is_empty());
        assert_eq!(
            search_fts_bm25(&conn, Some("p1"), "notebody", 10).unwrap().len(),
            1
        );
        assert_eq!(
            search_fts_bm25(&conn, Some("p1"), "cd34", 10).unwrap().len(),
            1
        );

        // UPSERT (ON CONFLICT DO UPDATE) keeps index synced without duplicates
        conn.execute(
            "INSERT INTO tasks (id, project_id, short_id, title, description)
             VALUES ('t1', 'p1', 'ef56', 'Upserted Task', 'Upserted taskbody')
             ON CONFLICT(id) DO UPDATE SET
                 short_id = excluded.short_id,
                 title = excluded.title,
                 description = excluded.description",
            [],
        )
        .unwrap();
        assert!(search_fts_bm25(&conn, Some("p1"), "cd34", 10).unwrap().is_empty());
        assert_eq!(
            search_fts_bm25(&conn, Some("p1"), "ef56", 10).unwrap().len(),
            1
        );

        let notes_fts_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM notes_fts", [], |r| r.get(0))
            .unwrap();
        let tasks_fts_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM tasks_fts", [], |r| r.get(0))
            .unwrap();
        assert_eq!(notes_fts_count, 1);
        assert_eq!(tasks_fts_count, 1);

        // DELETE removes entries from FTS5 index
        conn.execute("DELETE FROM notes WHERE id = 'n1'", []).unwrap();
        conn.execute("DELETE FROM tasks WHERE id = 't1'", []).unwrap();

        assert!(search_fts_bm25(&conn, Some("p1"), "notebody", 10).unwrap().is_empty());
        assert!(search_fts_bm25(&conn, Some("p1"), "ef56", 10).unwrap().is_empty());
        let notes_fts_after: i64 = conn
            .query_row("SELECT COUNT(*) FROM notes_fts", [], |r| r.get(0))
            .unwrap();
        let tasks_fts_after: i64 = conn
            .query_row("SELECT COUNT(*) FROM tasks_fts", [], |r| r.get(0))
            .unwrap();
        assert_eq!(notes_fts_after, 0);
        assert_eq!(tasks_fts_after, 0);
    }
}

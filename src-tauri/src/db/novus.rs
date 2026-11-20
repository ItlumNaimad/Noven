use super::connection::Database;
use super::models::{NovusConversation, NovusStoredMessage};
use rusqlite::params;

/// Lista zapisanych rozmów Novus AI posortowana od najnowszej aktualizacji.
/// Gdy podano `project_id`, filtruje wątki powiązane z projektem lub globalne.
pub fn list_conversations(
    db: &Database,
    project_id: Option<&str>,
    include_global: bool,
) -> Result<Vec<NovusConversation>, rusqlite::Error> {
    let conn = db.writer_conn();
    let mut sql = String::from(
        "SELECT c.id, c.project_id, p.name, c.title, c.spectrum_mode, c.created_at, c.updated_at,
                (SELECT COUNT(*) FROM novus_messages m WHERE m.conversation_id = c.id) AS msg_count
         FROM novus_conversations c
         LEFT JOIN projects p ON p.id = c.project_id
         WHERE 1=1",
    );

    let mut pid_owned = String::new();
    let use_filter = if let Some(pid) = project_id.filter(|s| !s.trim().is_empty() && *s != "all") {
        pid_owned = pid.to_string();
        if include_global {
            sql.push_str(" AND (c.project_id = ?1 OR c.project_id IS NULL)");
        } else {
            sql.push_str(" AND c.project_id = ?1");
        }
        true
    } else {
        false
    };
    sql.push_str(" ORDER BY c.updated_at DESC, c.created_at DESC");

    let mut stmt = conn.prepare(&sql)?;
    let parse_row = |row: &rusqlite::Row| -> Result<NovusConversation, rusqlite::Error> {
        Ok(NovusConversation {
            id: row.get(0)?,
            project_id: row.get(1)?,
            project_name: row.get(2)?,
            title: row.get(3)?,
            spectrum_mode: row.get::<_, Option<String>>(4)?.unwrap_or_else(|| "all".to_string()),
            created_at: row.get(5)?,
            updated_at: row.get(6)?,
            message_count: row.get::<_, Option<i32>>(7)?.unwrap_or(0),
        })
    };

    let mut items = Vec::new();
    if use_filter {
        let rows = stmt.query_map(params![pid_owned], parse_row)?;
        for r in rows {
            items.push(r?);
        }
    } else {
        let rows = stmt.query_map([], parse_row)?;
        for r in rows {
            items.push(r?);
        }
    }
    Ok(items)
}

pub fn create_conversation(
    db: &Database,
    project_id: Option<&str>,
    title: &str,
    spectrum_mode: Option<&str>,
) -> Result<NovusConversation, rusqlite::Error> {
    let id = crate::utils::id::generate_uuid();
    let now = chrono::Utc::now().to_rfc3339();
    let clean_pid = project_id
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && *s != "all");
    let clean_title = if title.trim().is_empty() {
        "Nowa rozmowa Novus".to_string()
    } else {
        title.trim().to_string()
    };
    let mode = spectrum_mode
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("all")
        .to_string();

    let conn = db.writer_conn();
    conn.execute(
        "INSERT INTO novus_conversations (id, project_id, title, spectrum_mode, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![id, clean_pid, clean_title, mode, now, now],
    )?;

    let project_name: Option<String> = match clean_pid {
        Some(pid) => conn
            .query_row("SELECT name FROM projects WHERE id = ?1", params![pid], |r| r.get(0))
            .ok(),
        None => None,
    };

    Ok(NovusConversation {
        id,
        project_id: clean_pid.map(|s| s.to_string()),
        project_name,
        title: clean_title,
        spectrum_mode: mode,
        created_at: now.clone(),
        updated_at: now,
        message_count: 0,
    })
}

pub fn get_conversation(db: &Database, conversation_id: &str) -> Result<Option<NovusConversation>, rusqlite::Error> {
    let conn = db.writer_conn();
    let mut stmt = conn.prepare(
        "SELECT c.id, c.project_id, p.name, c.title, c.spectrum_mode, c.created_at, c.updated_at,
                (SELECT COUNT(*) FROM novus_messages m WHERE m.conversation_id = c.id) AS msg_count
         FROM novus_conversations c
         LEFT JOIN projects p ON p.id = c.project_id
         WHERE c.id = ?1",
    )?;
    let mut rows = stmt.query(params![conversation_id])?;
    if let Some(row) = rows.next()? {
        Ok(Some(NovusConversation {
            id: row.get(0)?,
            project_id: row.get(1)?,
            project_name: row.get(2)?,
            title: row.get(3)?,
            spectrum_mode: row.get::<_, Option<String>>(4)?.unwrap_or_else(|| "all".to_string()),
            created_at: row.get(5)?,
            updated_at: row.get(6)?,
            message_count: row.get::<_, Option<i32>>(7)?.unwrap_or(0),
        }))
    } else {
        Ok(None)
    }
}

pub fn rename_conversation(db: &Database, conversation_id: &str, title: &str) -> Result<(), rusqlite::Error> {
    let clean = title.trim();
    if clean.is_empty() {
        return Ok(());
    }
    let now = chrono::Utc::now().to_rfc3339();
    let conn = db.writer_conn();
    conn.execute(
        "UPDATE novus_conversations SET title = ?1, updated_at = ?2 WHERE id = ?3",
        params![clean, now, conversation_id],
    )?;
    Ok(())
}

pub fn delete_conversation(db: &Database, conversation_id: &str) -> Result<(), rusqlite::Error> {
    let conn = db.writer_conn();
    conn.execute(
        "DELETE FROM novus_conversations WHERE id = ?1",
        params![conversation_id],
    )?;
    Ok(())
}

pub fn append_message(db: &Database, msg: &NovusStoredMessage) -> Result<(), rusqlite::Error> {
    let conn = db.writer_conn();
    conn.execute(
        "INSERT INTO novus_messages (
            id, conversation_id, role, content, problems_json, related_notes_json,
            related_tasks_json, suggested_tasks_json, spectrum_mode, model_name, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            msg.id,
            msg.conversation_id,
            msg.role,
            msg.content,
            msg.problems_json,
            msg.related_notes_json,
            msg.related_tasks_json,
            msg.suggested_tasks_json,
            msg.spectrum_mode,
            msg.model_name,
            msg.created_at,
        ],
    )?;

    conn.execute(
        "UPDATE novus_conversations SET updated_at = ?1, spectrum_mode = COALESCE(?2, spectrum_mode) WHERE id = ?3",
        params![msg.created_at, msg.spectrum_mode, msg.conversation_id],
    )?;
    Ok(())
}

pub fn list_messages(db: &Database, conversation_id: &str) -> Result<Vec<NovusStoredMessage>, rusqlite::Error> {
    let conn = db.writer_conn();
    let mut stmt = conn.prepare(
        "SELECT id, conversation_id, role, content, problems_json, related_notes_json,
                related_tasks_json, suggested_tasks_json, spectrum_mode, model_name, created_at
         FROM novus_messages
         WHERE conversation_id = ?1
         ORDER BY created_at ASC, rowid ASC",
    )?;
    let rows = stmt.query_map(params![conversation_id], |row| {
        Ok(NovusStoredMessage {
            id: row.get(0)?,
            conversation_id: row.get(1)?,
            role: row.get(2)?,
            content: row.get(3)?,
            problems_json: row.get::<_, Option<String>>(4)?.unwrap_or_else(|| "[]".to_string()),
            related_notes_json: row.get::<_, Option<String>>(5)?.unwrap_or_else(|| "[]".to_string()),
            related_tasks_json: row.get::<_, Option<String>>(6)?.unwrap_or_else(|| "[]".to_string()),
            suggested_tasks_json: row.get::<_, Option<String>>(7)?.unwrap_or_else(|| "[]".to_string()),
            spectrum_mode: row.get(8)?,
            model_name: row.get(9)?,
            created_at: row.get(10)?,
        })
    })?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn list_recent_chat_turns(
    db: &Database,
    conversation_id: &str,
    limit: usize,
) -> Result<Vec<(String, String)>, rusqlite::Error> {
    let all = list_messages(db, conversation_id)?;
    let start = all.len().saturating_sub(limit);
    Ok(all[start..]
        .iter()
        .filter(|m| m.role == "user" || m.role == "assistant")
        .map(|m| (m.role.clone(), m.content.clone()))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::models::Project;
    use crate::db::projects;

    #[test]
    fn test_novus_conversation_and_messages_lifecycle() {
        let db = Database::new_in_memory().unwrap();
        let proj = Project {
            id: "proj-novus".to_string(),
            name: "Novus Hub".to_string(),
            short_desc: String::new(),
            icon_path: None,
            color: "#6366f1".to_string(),
            detailed_doc: None,
            has_sprints: false,
            created_at: "2026-11-12T00:00:00Z".to_string(),
            updated_at: "2026-11-12T00:00:00Z".to_string(),
            last_opened_at: None,
            sort_order: 0,
            is_archived: false,
            cover_image: None,
            project_dir: None,
            target_date: None,
        };
        projects::create_project(&db, proj).unwrap();

        let conv = create_conversation(&db, Some("proj-novus"), "Analiza sprintu", Some("iskra")).unwrap();
        assert_eq!(conv.project_id.as_deref(), Some("proj-novus"));
        assert_eq!(conv.project_name.as_deref(), Some("Novus Hub"));

        let msg1 = NovusStoredMessage {
            id: "m1".to_string(),
            conversation_id: conv.id.clone(),
            role: "user".to_string(),
            content: "Co jest do zrobienia w sprincie?".to_string(),
            problems_json: "[]".to_string(),
            related_notes_json: "[]".to_string(),
            related_tasks_json: "[]".to_string(),
            suggested_tasks_json: "[]".to_string(),
            spectrum_mode: Some("iskra".to_string()),
            model_name: None,
            created_at: "2026-11-12T00:01:00Z".to_string(),
        };
        append_message(&db, &msg1).unwrap();

        let msg2 = NovusStoredMessage {
            id: "m2".to_string(),
            conversation_id: conv.id.clone(),
            role: "assistant".to_string(),
            content: "Masz 2 otwarte zadania.".to_string(),
            problems_json: "[\"Brak szacunków\"]".to_string(),
            related_notes_json: "[]".to_string(),
            related_tasks_json: "[]".to_string(),
            suggested_tasks_json: "[]".to_string(),
            spectrum_mode: Some("iskra".to_string()),
            model_name: Some("llama3.2".to_string()),
            created_at: "2026-11-12T00:01:05Z".to_string(),
        };
        append_message(&db, &msg2).unwrap();

        let listed = list_conversations(&db, Some("proj-novus"), true).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].message_count, 2);

        rename_conversation(&db, &conv.id, "Sprint 5 — Podsumowanie").unwrap();
        let renamed = get_conversation(&db, &conv.id).unwrap().unwrap();
        assert_eq!(renamed.title, "Sprint 5 — Podsumowanie");

        let turns = list_recent_chat_turns(&db, &conv.id, 10).unwrap();
        assert_eq!(turns.len(), 2);
        assert_eq!(turns[0].0, "user");
        assert_eq!(turns[1].0, "assistant");

        delete_conversation(&db, &conv.id).unwrap();
        assert!(list_messages(&db, &conv.id).unwrap().is_empty());
    }
}

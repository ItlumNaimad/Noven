use super::connection::Database;
use super::tasks::resolve_task_id;
use crate::errors::AppError;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TaskRelationItem {
    pub id: String,
    pub task_id: String,
    pub related_task_id: String,
    pub related_short_id: Option<String>,
    pub related_title: String,
    pub related_priority: String,
    pub related_column_id: String,
    pub related_is_done: bool,
    pub relation_type: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
pub struct TaskRelationsSummary {
    pub task_id: String,
    pub subtasks_done: usize,
    pub subtasks_total: usize,
    pub open_blockers: usize,
    pub total_blockers: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TaskRelationsResponse {
    pub task_id: String,
    pub relations: Vec<TaskRelationItem>,
    pub subtasks: Vec<TaskRelationItem>,
    pub blockers: Vec<TaskRelationItem>,
    pub blocks: Vec<TaskRelationItem>,
    pub summary: TaskRelationsSummary,
}

fn normalize_relation_type(raw: &str) -> Result<&'static str, AppError> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "subtask" => Ok("subtask"),
        "blocked_by" => Ok("blocked_by"),
        other => Err(AppError::Validation(format!(
            "Nieprawidłowy typ relacji '{other}' (dozwolone: subtask, blocked_by)"
        ))),
    }
}

fn has_cycle(
    conn: &Connection,
    task_id: &str,
    related_task_id: &str,
    relation_type: &str,
) -> Result<bool, rusqlite::Error> {
    // Edge being added: task_id -> related_task_id.
    // Cycle exists iff task_id is reachable from related_task_id following existing edges of the same type.
    let mut visited = HashSet::new();
    let mut queue = VecDeque::new();
    queue.push_back(related_task_id.to_string());
    visited.insert(related_task_id.to_string());

    let mut stmt = conn.prepare(
        "SELECT related_task_id FROM task_relations WHERE task_id = ?1 AND relation_type = ?2",
    )?;

    while let Some(current) = queue.pop_front() {
        let rows = stmt.query_map(params![current, relation_type], |r| r.get::<_, String>(0))?;
        for next_res in rows {
            let next = next_res?;
            if next == task_id {
                return Ok(true);
            }
            if visited.insert(next.clone()) {
                queue.push_back(next);
            }
        }
    }

    Ok(false)
}

pub fn add_task_relation(
    db: &Database,
    task_id: &str,
    related_task_id: &str,
    relation_type: &str,
    project_id: Option<&str>,
) -> Result<(TaskRelationItem, String), AppError> {
    let rel_type = normalize_relation_type(relation_type)?;

    let conn = db.writer_conn();
    let real_task_id = resolve_task_id(&conn, task_id.trim(), project_id)
        .map_err(|_| AppError::NotFound(format!("Nie znaleziono zadania: {task_id}")))?;
    let real_related_id = resolve_task_id(&conn, related_task_id.trim(), project_id)
        .map_err(|_| AppError::NotFound(format!("Nie znaleziono powiązanego zadania: {related_task_id}")))?;

    if real_task_id == real_related_id {
        return Err(AppError::Validation(
            "Zadanie nie może mieć relacji samo ze sobą".to_string(),
        ));
    }

    let (task_proj, _): (String, String) = conn
        .query_row(
            "SELECT project_id, id FROM tasks WHERE id = ?1",
            [&real_task_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(AppError::from)?;
    let related_proj: String = conn
        .query_row(
            "SELECT project_id FROM tasks WHERE id = ?1",
            [&real_related_id],
            |r| r.get(0),
        )
        .map_err(AppError::from)?;

    if task_proj != related_proj {
        return Err(AppError::Validation(
            "Obie strony relacji muszą należeć do tego samego projektu".to_string(),
        ));
    }

    let exists: bool = conn
        .query_row(
            "SELECT COUNT(*) > 0 FROM task_relations
             WHERE task_id = ?1 AND related_task_id = ?2 AND relation_type = ?3",
            params![real_task_id, real_related_id, rel_type],
            |r| r.get(0),
        )
        .map_err(AppError::from)?;
    if exists {
        return Err(AppError::Conflict("Taka relacja już istnieje".to_string()));
    }

    if has_cycle(&conn, &real_task_id, &real_related_id, rel_type).map_err(AppError::from)? {
        return Err(AppError::Validation(format!(
            "Nie można dodać relacji '{rel_type}': wykryto cykl zależności"
        )));
    }

    let id = crate::utils::id::generate_uuid();
    let created_at = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO task_relations (id, task_id, related_task_id, relation_type, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id, real_task_id, real_related_id, rel_type, created_at],
    )
    .map_err(AppError::from)?;

    let item = fetch_relation_item(&conn, &id).map_err(AppError::from)?;
    Ok((item, task_proj))
}

fn fetch_relation_item(conn: &Connection, relation_id: &str) -> Result<TaskRelationItem, rusqlite::Error> {
    conn.query_row(
        "SELECT r.id, r.task_id, r.related_task_id, t.short_id, t.title, t.priority,
                t.column_id,
                (t.completed_at IS NOT NULL OR COALESCE(c.is_done, 0) = 1) AS is_done,
                r.relation_type, r.created_at
         FROM task_relations r
         JOIN tasks t ON t.id = r.related_task_id
         LEFT JOIN kanban_columns c ON c.id = t.column_id
         WHERE r.id = ?1",
        [relation_id],
        |row| {
            Ok(TaskRelationItem {
                id: row.get(0)?,
                task_id: row.get(1)?,
                related_task_id: row.get(2)?,
                related_short_id: row.get(3)?,
                related_title: row.get(4)?,
                related_priority: row.get(5)?,
                related_column_id: row.get(6)?,
                related_is_done: row.get::<_, i32>(7)? == 1,
                relation_type: row.get(8)?,
                created_at: row.get(9)?,
            })
        },
    )
}

pub fn list_task_relations(
    db: &Database,
    task_id: &str,
    project_id: Option<&str>,
) -> Result<TaskRelationsResponse, AppError> {
    let conn = db.reader_conn();
    let real_task_id = resolve_task_id(&conn, task_id.trim(), project_id)
        .map_err(|_| AppError::NotFound(format!("Nie znaleziono zadania: {task_id}")))?;

    let mut stmt = conn
        .prepare(
            "SELECT r.id, r.task_id, r.related_task_id, t.short_id, t.title, t.priority,
                    t.column_id,
                    (t.completed_at IS NOT NULL OR COALESCE(c.is_done, 0) = 1) AS is_done,
                    r.relation_type, r.created_at
             FROM task_relations r
             JOIN tasks t ON t.id = r.related_task_id
             LEFT JOIN kanban_columns c ON c.id = t.column_id
             WHERE r.task_id = ?1
             ORDER BY r.created_at ASC",
        )
        .map_err(AppError::from)?;

    let relations: Vec<TaskRelationItem> = stmt
        .query_map([&real_task_id], |row| {
            Ok(TaskRelationItem {
                id: row.get(0)?,
                task_id: row.get(1)?,
                related_task_id: row.get(2)?,
                related_short_id: row.get(3)?,
                related_title: row.get(4)?,
                related_priority: row.get(5)?,
                related_column_id: row.get(6)?,
                related_is_done: row.get::<_, i32>(7)? == 1,
                relation_type: row.get(8)?,
                created_at: row.get(9)?,
            })
        })
        .map_err(AppError::from)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(AppError::from)?;

    // Reverse lookup: tasks that are blocked BY this task
    let mut rev_stmt = conn
        .prepare(
            "SELECT r.id, r.task_id, r.related_task_id, t.short_id, t.title, t.priority,
                    t.column_id,
                    (t.completed_at IS NOT NULL OR COALESCE(c.is_done, 0) = 1) AS is_done,
                    r.relation_type, r.created_at
             FROM task_relations r
             JOIN tasks t ON t.id = r.task_id
             LEFT JOIN kanban_columns c ON c.id = t.column_id
             WHERE r.related_task_id = ?1 AND r.relation_type = 'blocked_by'
             ORDER BY r.created_at ASC",
        )
        .map_err(AppError::from)?;

    let blocks: Vec<TaskRelationItem> = rev_stmt
        .query_map([&real_task_id], |row| {
            Ok(TaskRelationItem {
                id: row.get(0)?,
                task_id: row.get(1)?,
                related_task_id: row.get(2)?,
                related_short_id: row.get(3)?,
                related_title: row.get(4)?,
                related_priority: row.get(5)?,
                related_column_id: row.get(6)?,
                related_is_done: row.get::<_, i32>(7)? == 1,
                relation_type: row.get(8)?,
                created_at: row.get(9)?,
            })
        })
        .map_err(AppError::from)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(AppError::from)?;

    let subtasks: Vec<TaskRelationItem> = relations
        .iter()
        .filter(|r| r.relation_type == "subtask")
        .cloned()
        .collect();
    let blockers: Vec<TaskRelationItem> = relations
        .iter()
        .filter(|r| r.relation_type == "blocked_by")
        .cloned()
        .collect();

    let subtasks_total = subtasks.len();
    let subtasks_done = subtasks.iter().filter(|s| s.related_is_done).count();
    let total_blockers = blockers.len();
    let open_blockers = blockers.iter().filter(|b| !b.related_is_done).count();

    Ok(TaskRelationsResponse {
        task_id: real_task_id.clone(),
        relations,
        subtasks,
        blockers,
        blocks,
        summary: TaskRelationsSummary {
            task_id: real_task_id,
            subtasks_done,
            subtasks_total,
            open_blockers,
            total_blockers,
        },
    })
}

pub fn remove_task_relation(
    db: &Database,
    task_id: &str,
    related_task_id: Option<&str>,
    relation_type: Option<&str>,
    relation_id: Option<&str>,
    project_id: Option<&str>,
) -> Result<(usize, String, String), AppError> {
    let conn = db.writer_conn();
    let real_task_id = resolve_task_id(&conn, task_id.trim(), project_id)
        .map_err(|_| AppError::NotFound(format!("Nie znaleziono zadania: {task_id}")))?;
    let task_proj: String = conn
        .query_row(
            "SELECT project_id FROM tasks WHERE id = ?1",
            [&real_task_id],
            |r| r.get(0),
        )
        .map_err(AppError::from)?;

    let deleted = if let Some(rid) = relation_id.map(str::trim).filter(|s| !s.is_empty()) {
        conn.execute(
            "DELETE FROM task_relations WHERE id = ?1 AND task_id = ?2",
            params![rid, real_task_id],
        )
        .map_err(AppError::from)?
    } else {
        let rel_id_raw = related_task_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                AppError::Validation("Wymagane relation_id lub related_task_id".to_string())
            })?;
        let real_related_id = resolve_task_id(&conn, rel_id_raw, project_id).map_err(|_| {
            AppError::NotFound(format!("Nie znaleziono powiązanego zadania: {rel_id_raw}"))
        })?;
        if let Some(rt) = relation_type.map(str::trim).filter(|s| !s.is_empty()) {
            let norm = normalize_relation_type(rt)?;
            conn.execute(
                "DELETE FROM task_relations WHERE task_id = ?1 AND related_task_id = ?2 AND relation_type = ?3",
                params![real_task_id, real_related_id, norm],
            )
            .map_err(AppError::from)?
        } else {
            conn.execute(
                "DELETE FROM task_relations WHERE task_id = ?1 AND related_task_id = ?2",
                params![real_task_id, real_related_id],
            )
            .map_err(AppError::from)?
        }
    };

    if deleted == 0 {
        return Err(AppError::NotFound("Nie znaleziono relacji do usunięcia".to_string()));
    }

    Ok((deleted, real_task_id, task_proj))
}

pub fn list_project_relation_summaries(
    db: &Database,
    project_id: &str,
) -> Result<Vec<TaskRelationsSummary>, AppError> {
    let conn = db.reader_conn();
    let mut stmt = conn
        .prepare(
            "SELECT r.task_id, r.relation_type,
                    (rt.completed_at IS NOT NULL OR COALESCE(rc.is_done, 0) = 1) AS is_done
             FROM task_relations r
             JOIN tasks t ON t.id = r.task_id
             JOIN tasks rt ON rt.id = r.related_task_id
             LEFT JOIN kanban_columns rc ON rc.id = rt.column_id
             WHERE t.project_id = ?1",
        )
        .map_err(AppError::from)?;

    let mut map: HashMap<String, TaskRelationsSummary> = HashMap::new();
    let rows = stmt
        .query_map([project_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i32>(2)? == 1,
            ))
        })
        .map_err(AppError::from)?;

    for r in rows {
        let (task_id, rel_type, is_done) = r.map_err(AppError::from)?;
        let entry = map
            .entry(task_id.clone())
            .or_insert_with(|| TaskRelationsSummary {
                task_id,
                ..Default::default()
            });
        match rel_type.as_str() {
            "subtask" => {
                entry.subtasks_total += 1;
                if is_done {
                    entry.subtasks_done += 1;
                }
            }
            "blocked_by" => {
                entry.total_blockers += 1;
                if !is_done {
                    entry.open_blockers += 1;
                }
            }
            _ => {}
        }
    }

    Ok(map.into_values().collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::models::{Priority, Task};
    use crate::db::tasks;

    fn seed_project_and_tasks(db: &Database) -> (String, String, String, String, String, String) {
        let conn = db.writer_conn();
        let pid = "proj-rel-1".to_string();
        let todo_col = "col-todo".to_string();
        let done_col = "col-done".to_string();
        conn.execute(
            "INSERT INTO projects (id, name, created_at, updated_at) VALUES (?1, 'Rel Test', '2026-12-23', '2026-12-23')",
            [&pid],
        ).unwrap();
        conn.execute(
            "INSERT INTO kanban_columns (id, project_id, name, sort_order, is_start, is_done, created_at) VALUES (?1, ?2, 'To Do', 0, 1, 0, '2026-12-23')",
            params![todo_col, pid],
        ).unwrap();
        conn.execute(
            "INSERT INTO kanban_columns (id, project_id, name, sort_order, is_start, is_done, created_at) VALUES (?1, ?2, 'Done', 1, 0, 1, '2026-12-23')",
            params![done_col, pid],
        ).unwrap();
        drop(conn);

        let make = |id: &str, title: &str, col: &str, completed: Option<&str>| Task {
            id: id.to_string(),
            short_id: Some(id.chars().take(4).collect()),
            project_id: pid.clone(),
            column_id: col.to_string(),
            sprint_id: None,
            title: title.to_string(),
            description: String::new(),
            priority: Priority::Medium,
            sort_order: 0,
            created_at: String::new(),
            updated_at: String::new(),
            completed_at: completed.map(str::to_string),
            due_date: None,
            estimated_hours: None,
            actual_hours: None,
            is_active: false,
            nvt_source_id: None,
            nvt_checkbox_id: None,
            source: "ui".to_string(),
            sync_status: "synced".to_string(),
            assignee_id: None,
            scheduled_date: None,
        };

        let a = tasks::create_task(db, make("task-aaa", "Task A", &todo_col, None)).unwrap().id;
        let b = tasks::create_task(db, make("task-bbb", "Task B", &todo_col, None)).unwrap().id;
        let c = tasks::create_task(db, make("task-ccc", "Task C", &done_col, Some("2026-12-23T10:00:00Z"))).unwrap().id;
        (pid, todo_col, done_col, a, b, c)
    }

    #[test]
    fn test_add_list_summary_and_remove_relations() {
        let db = Database::new_in_memory().unwrap();
        let (pid, _todo, _done, a, b, c) = seed_project_and_tasks(&db);

        add_task_relation(&db, &a, &b, "subtask", Some(&pid)).unwrap();
        add_task_relation(&db, &a, &c, "subtask", Some(&pid)).unwrap();
        add_task_relation(&db, &a, &b, "blocked_by", Some(&pid)).unwrap();

        let resp = list_task_relations(&db, &a, Some(&pid)).unwrap();
        assert_eq!(resp.subtasks.len(), 2);
        assert_eq!(resp.blockers.len(), 1);
        assert_eq!(resp.summary.subtasks_total, 2);
        assert_eq!(resp.summary.subtasks_done, 1);
        assert_eq!(resp.summary.open_blockers, 1);
        assert_eq!(resp.summary.total_blockers, 1);

        let rev = list_task_relations(&db, &b, Some(&pid)).unwrap();
        assert_eq!(rev.blocks.len(), 1);
        assert_eq!(rev.blocks[0].task_id, a);

        let summaries = list_project_relation_summaries(&db, &pid).unwrap();
        assert_eq!(summaries.len(), 1);
        assert_eq!(summaries[0].subtasks_done, 1);
        assert_eq!(summaries[0].subtasks_total, 2);
        assert_eq!(summaries[0].open_blockers, 1);

        let (deleted, _, _) = remove_task_relation(&db, &a, Some(&b), Some("blocked_by"), None, Some(&pid)).unwrap();
        assert_eq!(deleted, 1);
        let resp_after = list_task_relations(&db, &a, Some(&pid)).unwrap();
        assert_eq!(resp_after.summary.open_blockers, 0);
        assert_eq!(resp_after.summary.subtasks_total, 2);
    }

    #[test]
    fn test_rejects_self_ref_cycle_duplicate_and_invalid_type() {
        let db = Database::new_in_memory().unwrap();
        let (pid, _todo, _done, a, b, c) = seed_project_and_tasks(&db);

        assert!(add_task_relation(&db, &a, &a, "subtask", Some(&pid)).is_err());
        assert!(add_task_relation(&db, &a, &b, "invalid", Some(&pid)).is_err());

        add_task_relation(&db, &a, &b, "blocked_by", Some(&pid)).unwrap();
        // Duplicate
        assert!(matches!(
            add_task_relation(&db, &a, &b, "blocked_by", Some(&pid)),
            Err(AppError::Conflict(_))
        ));
        // Indirect cycle: A blocked_by B, B blocked_by C, C blocked_by A
        add_task_relation(&db, &b, &c, "blocked_by", Some(&pid)).unwrap();
        assert!(matches!(
            add_task_relation(&db, &c, &a, "blocked_by", Some(&pid)),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn test_cascade_delete_cleans_relations() {
        let db = Database::new_in_memory().unwrap();
        let (pid, _todo, _done, a, b, _c) = seed_project_and_tasks(&db);
        add_task_relation(&db, &a, &b, "subtask", Some(&pid)).unwrap();
        add_task_relation(&db, &a, &b, "blocked_by", Some(&pid)).unwrap();

        tasks::delete_task(&db, &b).unwrap();
        let resp = list_task_relations(&db, &a, Some(&pid)).unwrap();
        assert!(resp.relations.is_empty());
        assert_eq!(resp.summary.subtasks_total, 0);
        assert_eq!(resp.summary.open_blockers, 0);
    }
}

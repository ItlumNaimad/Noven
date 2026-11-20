use rusqlite::{params, Connection};
use std::collections::HashMap;
use uuid::Uuid;
use chrono::Utc;
use crate::db::connection::Database;
use crate::db::models::{
    GitHubIntegration, GitHubColumnMapping, GitHubTaskLink,
    GitHubSyncSummary, GitHubConflictDetail,
};
use crate::settings::AppSettings;
use crate::github::auth;
use crate::github::client::GitHubClient;
use crate::github::graphql_client::GitHubGraphQLClient;

pub fn compute_task_hash(title: &str, description: &str, column_id: &str, priority: &str) -> String {
    let raw = format!("{}:{}:{}:{}", title.trim(), description.trim(), column_id.trim(), priority.trim());
    format!("{:x}", md5::compute(raw))
}

pub fn get_integration(conn: &Connection, project_id: &str) -> Result<Option<GitHubIntegration>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, project_id, repo_owner, repo_name, sync_direction, 
                auto_sync_interval_mins, sync_labels, sync_milestones, 
                last_synced_at, created_at, updated_at,
                project_v2_number, project_v2_node_id
         FROM github_integrations WHERE project_id = ?1",
    )?;

    let mut rows = stmt.query([project_id])?;
    if let Some(row) = rows.next()? {
        Ok(Some(GitHubIntegration {
            id: row.get(0)?,
            project_id: row.get(1)?,
            repo_owner: row.get(2)?,
            repo_name: row.get(3)?,
            sync_direction: row.get(4)?,
            auto_sync_interval_mins: row.get(5)?,
            sync_labels: row.get::<_, i32>(6)? == 1,
            sync_milestones: row.get::<_, i32>(7)? == 1,
            last_synced_at: row.get(8)?,
            created_at: row.get(9)?,
            updated_at: row.get(10)?,
            project_v2_number: row.get(11).unwrap_or(None),
            project_v2_node_id: row.get(12).unwrap_or(None),
        }))
    } else {
        Ok(None)
    }
}

pub fn save_integration(conn: &Connection, integration: &GitHubIntegration) -> Result<(), rusqlite::Error> {
    conn.execute(
        "INSERT INTO github_integrations (
            id, project_id, repo_owner, repo_name, sync_direction, 
            auto_sync_interval_mins, sync_labels, sync_milestones, 
            last_synced_at, created_at, updated_at,
            project_v2_number, project_v2_node_id
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
        ON CONFLICT(project_id) DO UPDATE SET
            repo_owner = excluded.repo_owner,
            repo_name = excluded.repo_name,
            sync_direction = excluded.sync_direction,
            auto_sync_interval_mins = excluded.auto_sync_interval_mins,
            sync_labels = excluded.sync_labels,
            sync_milestones = excluded.sync_milestones,
            last_synced_at = COALESCE(excluded.last_synced_at, github_integrations.last_synced_at),
            updated_at = excluded.updated_at,
            project_v2_number = excluded.project_v2_number,
            project_v2_node_id = excluded.project_v2_node_id",
        params![
            integration.id,
            integration.project_id,
            integration.repo_owner,
            integration.repo_name,
            integration.sync_direction,
            integration.auto_sync_interval_mins,
            if integration.sync_labels { 1 } else { 0 },
            if integration.sync_milestones { 1 } else { 0 },
            integration.last_synced_at,
            integration.created_at,
            integration.updated_at,
            integration.project_v2_number,
            integration.project_v2_node_id,
        ],
    )?;
    Ok(())
}

pub fn delete_integration(conn: &Connection, project_id: &str) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM github_integrations WHERE project_id = ?1", [project_id])?;
    Ok(())
}

pub fn get_column_mappings(conn: &Connection, integration_id: &str) -> Result<Vec<GitHubColumnMapping>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, integration_id, column_id, github_status_name, github_state, status_label, github_field_option_id
         FROM github_column_mappings WHERE integration_id = ?1",
    )?;

    let rows = stmt.query_map([integration_id], |row| {
        Ok(GitHubColumnMapping {
            id: row.get(0)?,
            integration_id: row.get(1)?,
            column_id: row.get(2)?,
            github_status_name: row.get(3)?,
            github_state: row.get(4)?,
            status_label: row.get(5)?,
            github_field_option_id: row.get(6).unwrap_or(None),
        })
    })?;

    let mut result = Vec::new();
    for r in rows {
        result.push(r?);
    }
    Ok(result)
}

pub fn save_column_mappings(
    conn: &Connection,
    integration_id: &str,
    mappings: &[GitHubColumnMapping],
) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM github_column_mappings WHERE integration_id = ?1", [integration_id])?;
    let mut stmt = conn.prepare(
        "INSERT INTO github_column_mappings (
            id, integration_id, column_id, github_status_name, github_state, status_label, github_field_option_id
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    )?;

    for m in mappings {
        stmt.execute(params![
            m.id,
            integration_id,
            m.column_id,
            m.github_status_name,
            m.github_state,
            m.status_label,
            m.github_field_option_id,
        ])?;
    }
    Ok(())
}

pub fn get_project_task_links(conn: &Connection, project_id: &str) -> Result<Vec<GitHubTaskLink>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT g.task_id, g.integration_id, g.github_issue_id, g.github_issue_number, 
                g.github_node_id, g.github_project_item_id, g.github_html_url, 
                g.github_updated_at, g.local_hash_at_sync, g.last_synced_at, g.sync_status
         FROM github_task_links g
         JOIN tasks t ON t.id = g.task_id
         WHERE t.project_id = ?1",
    )?;

    let rows = stmt.query_map([project_id], |row| {
        Ok(GitHubTaskLink {
            task_id: row.get(0)?,
            integration_id: row.get(1)?,
            github_issue_id: row.get(2)?,
            github_issue_number: row.get(3)?,
            github_node_id: row.get(4)?,
            github_project_item_id: row.get(5).unwrap_or(None),
            github_html_url: row.get(6)?,
            github_updated_at: row.get(7)?,
            local_hash_at_sync: row.get(8)?,
            last_synced_at: row.get(9)?,
            sync_status: row.get(10)?,
        })
    })?;

    let mut result = Vec::new();
    for r in rows {
        result.push(r?);
    }
    Ok(result)
}

/// Główny silnik dwukierunkowej synchronizacji projektu z GitHub Issues & Projects v2
pub async fn sync_project(
    db: &Database,
    project_id: &str,
    settings: &AppSettings,
) -> Result<GitHubSyncSummary, String> {
    // 1. Sprawdź integrację w bazie
    let (integration, mut mappings) = {
        let conn = db.writer.lock().map_err(|e| e.to_string())?;
        let integ = get_integration(&conn, project_id)
            .map_err(|e| format!("Błąd odczytu integracji: {}", e))?
            .ok_or_else(|| "Projekt nie posiada skonfigurowanego połączenia z repozytorium GitHub.".to_string())?;

        let maps = get_column_mappings(&conn, &integ.id)
            .map_err(|e| format!("Błąd odczytu mapowania kolumn: {}", e))?;
        (integ, maps)
    };

    // 2. Jeśli brakuje mapowań, wygeneruj domyślne na podstawie istniejących kolumn Kanbanu
    if mappings.is_empty() {
        let conn = db.writer.lock().map_err(|e| e.to_string())?;
        let mut col_stmt = conn.prepare(
            "SELECT id, name, is_done, sort_order FROM kanban_columns WHERE project_id = ?1 ORDER BY sort_order ASC",
        ).map_err(|e| e.to_string())?;

        let cols: Vec<(String, String, bool)> = col_stmt.query_map([project_id], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get::<_, i32>(2)? == 1))
        }).map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();

        let mut auto_mappings = Vec::new();
        for (col_id, col_name, is_done) in cols {
            let (state, status_label) = if is_done {
                ("closed".to_string(), None)
            } else if col_name.to_lowercase().contains("w trakcie") || col_name.to_lowercase().contains("progress") {
                ("open".to_string(), Some("status:in-progress".to_string()))
            } else if col_name.to_lowercase().contains("review") {
                ("open".to_string(), Some("status:in-review".to_string()))
            } else {
                ("open".to_string(), None)
            };

            auto_mappings.push(GitHubColumnMapping {
                id: Uuid::new_v4().to_string(),
                integration_id: integration.id.clone(),
                column_id: col_id,
                github_status_name: col_name,
                github_state: state,
                status_label,
                github_field_option_id: None,
            });
        }

        save_column_mappings(&conn, &integration.id, &auto_mappings).map_err(|e| e.to_string())?;
        mappings = auto_mappings;
    }

    // 3. Rozpoznaj token i zbuduj klientów REST + GraphQL (Projects v2)
    let (token, _) = auth::resolve_token(settings)?;
    let client = GitHubClient::new(&token)?;
    let gql_client = GitHubGraphQLClient::new(&token).ok();

    let v2_status_field_id: Option<String> = if let (Some(ref gql), Some(ref p_node_id)) = (&gql_client, &integration.project_v2_node_id) {
        if !p_node_id.is_empty() {
            gql.get_status_field(p_node_id)
                .await
                .ok()
                .flatten()
                .map(|f| f.field_id)
        } else {
            None
        }
    } else {
        None
    };

    // 4. Upewnij się, że wymagane etykiety statusu istnieją w repozytorium GitHub
    if integration.sync_labels {
        for map in &mappings {
            if let Some(lbl) = &map.status_label {
                let color = if lbl.contains("progress") {
                    "fbca04"
                } else if lbl.contains("review") {
                    "d4c5f9"
                } else {
                    "1d76db"
                };
                let _ = client.ensure_label_exists(
                    &integration.repo_owner,
                    &integration.repo_name,
                    lbl,
                    color,
                    Some("Automatyczna etykieta statusu z Noven"),
                ).await;
            }
        }
    }

    // 4b. Synchronizacja Milestones -> Sprinty (jeśli włączona)
    let mut milestone_to_sprint: HashMap<String, String> = HashMap::new();
    if integration.sync_milestones {
        if let Ok(milestones) = client.list_milestones(&integration.repo_owner, &integration.repo_name).await {
            let conn = db.writer.lock().map_err(|e| e.to_string())?;
            for ms in milestones {
                let existing_sprint_id: Option<String> = conn.query_row(
                    "SELECT id FROM sprints WHERE project_id = ?1 AND name = ?2 LIMIT 1",
                    params![project_id, ms.title],
                    |r| r.get(0),
                ).ok();

                let sprint_id = if let Some(sid) = existing_sprint_id {
                    sid
                } else {
                    let sid = Uuid::new_v4().to_string();
                    let now_date = Utc::now().format("%Y-%m-%d").to_string();
                    let start_date = ms.created_at
                        .as_deref()
                        .and_then(|s| s.get(0..10))
                        .unwrap_or(&now_date)
                        .to_string();
                    let end_date = ms.due_on
                        .as_deref()
                        .and_then(|s| s.get(0..10))
                        .unwrap_or(&now_date)
                        .to_string();
                    let is_completed = if ms.state.as_deref() == Some("closed") { 1 } else { 0 };

                    let _ = conn.execute(
                        "INSERT INTO sprints (id, project_id, name, goal, start_date, end_date, is_active, is_completed, created_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8)",
                        params![
                            sid,
                            project_id,
                            ms.title,
                            ms.description.unwrap_or_default(),
                            start_date,
                            end_date,
                            is_completed,
                            Utc::now().to_rfc3339(),
                        ],
                    );
                    let _ = conn.execute(
                        "UPDATE projects SET has_sprints = 1 WHERE id = ?1",
                        [project_id],
                    );
                    sid
                };
                milestone_to_sprint.insert(ms.title, sprint_id);
            }
        }
    }

    let mut pulled_issues = 0;
    let mut pushed_tasks = 0;
    let mut updated_tasks = 0;
    let mut conflicts = 0;

    let default_open_col_id = mappings.iter()
        .find(|m| m.github_state == "open" && m.status_label.is_none())
        .map(|m| m.column_id.clone())
        .unwrap_or_else(|| mappings[0].column_id.clone());

    let default_done_col_id = mappings.iter()
        .find(|m| m.github_state == "closed")
        .map(|m| m.column_id.clone())
        .unwrap_or_else(|| default_open_col_id.clone());

    // 5. PULL: Pobierz Issues z GitHuba
    if integration.sync_direction != "push_only" {
        let gh_issues = client.list_issues(&integration.repo_owner, &integration.repo_name).await?;
        let conn = db.writer.lock().map_err(|e| e.to_string())?;

        for issue in gh_issues {
            let link_opt: Option<(String, String, String, String)> = conn.query_row(
                "SELECT task_id, github_updated_at, local_hash_at_sync, sync_status 
                 FROM github_task_links WHERE github_issue_id = ?1",
                params![issue.id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            ).ok();

            let target_col_id = if issue.state == "closed" {
                default_done_col_id.clone()
            } else {
                let mut found_col = None;
                for map in &mappings {
                    if let Some(lbl) = &map.status_label {
                        if issue.labels.iter().any(|l| l.name.eq_ignore_ascii_case(lbl)) {
                            found_col = Some(map.column_id.clone());
                            break;
                        }
                    }
                }
                found_col.unwrap_or_else(|| default_open_col_id.clone())
            };

            let matched_sprint_id = issue.milestone.as_ref().and_then(|ms| milestone_to_sprint.get(&ms.title).cloned());

            if let Some((task_id, saved_gh_updated_at, local_hash_at_sync, _)) = link_opt {
                if issue.updated_at != saved_gh_updated_at {
                    let local_state: Option<(String, String, String, String)> = conn.query_row(
                        "SELECT title, description, column_id, priority FROM tasks WHERE id = ?1",
                        [&task_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                    ).ok();

                    if let Some((loc_title, loc_desc, loc_col, loc_priority)) = local_state {
                        let current_loc_hash = compute_task_hash(&loc_title, &loc_desc, &loc_col, &loc_priority);
                        if current_loc_hash == local_hash_at_sync {
                            let now_str = Utc::now().to_rfc3339();
                            let completed_at = if issue.state == "closed" {
                                Some(issue.closed_at.clone().unwrap_or(now_str.clone()))
                            } else {
                                None
                            };
                            let body_text = issue.body.unwrap_or_default();

                            conn.execute(
                                "UPDATE tasks SET 
                                    title = ?1, 
                                    description = ?2, 
                                    column_id = ?3, 
                                    completed_at = ?4,
                                    sprint_id = COALESCE(?5, sprint_id),
                                    updated_at = ?6 
                                 WHERE id = ?7",
                                params![
                                    issue.title,
                                    body_text,
                                    target_col_id,
                                    completed_at,
                                    matched_sprint_id,
                                    now_str,
                                    task_id,
                                ],
                            ).map_err(|e| e.to_string())?;

                            let new_hash = compute_task_hash(&issue.title, &body_text, &target_col_id, &loc_priority);
                            conn.execute(
                                "UPDATE github_task_links SET 
                                    github_updated_at = ?1, 
                                    local_hash_at_sync = ?2, 
                                    last_synced_at = ?3, 
                                    sync_status = 'synced' 
                                 WHERE task_id = ?4",
                                params![issue.updated_at, new_hash, now_str, task_id],
                            ).map_err(|e| e.to_string())?;

                            updated_tasks += 1;
                        } else {
                            conn.execute(
                                "UPDATE github_task_links SET sync_status = 'conflict' WHERE task_id = ?1",
                                [&task_id],
                            ).map_err(|e| e.to_string())?;
                            conflicts += 1;
                        }
                    }
                }
            } else {
                let new_task_id = Uuid::new_v4().to_string();
                let now_str = Utc::now().to_rfc3339();
                let completed_at = if issue.state == "closed" {
                    Some(issue.closed_at.clone().unwrap_or(now_str.clone()))
                } else {
                    None
                };
                let body_str = issue.body.unwrap_or_default();
                let priority_str = if issue.labels.iter().any(|l| l.name.contains("critical") || l.name.contains("urgent")) {
                    "critical"
                } else if issue.labels.iter().any(|l| l.name.contains("high")) {
                    "high"
                } else {
                    "none"
                };

                conn.execute(
                    "INSERT INTO tasks (
                        id, project_id, column_id, sprint_id, title, description, priority, 
                        sort_order, created_at, updated_at, completed_at, source, sync_status
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, ?10, 'github', 'synced')",
                    params![
                        new_task_id,
                        project_id,
                        target_col_id,
                        matched_sprint_id,
                        issue.title,
                        body_str,
                        priority_str,
                        issue.created_at,
                        issue.updated_at,
                        completed_at,
                    ],
                ).map_err(|e| e.to_string())?;

                let hash = compute_task_hash(&issue.title, &body_str, &target_col_id, priority_str);
                conn.execute(
                    "INSERT INTO github_task_links (
                        task_id, integration_id, github_issue_id, github_issue_number, 
                        github_node_id, github_html_url, github_updated_at, local_hash_at_sync, 
                        last_synced_at, sync_status
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'synced')",
                    params![
                        new_task_id,
                        integration.id,
                        issue.id,
                        issue.number,
                        issue.node_id,
                        issue.html_url,
                        issue.updated_at,
                        hash,
                        now_str,
                    ],
                ).map_err(|e| e.to_string())?;

                pulled_issues += 1;
            }
        }
    }

    // 6. PUSH: Wyślij lokalne zadania i aktualizacje (+ Projects v2 Status)
    if integration.sync_direction != "pull_only" {
        let unlinked_tasks: Vec<(String, String, String, String, String)> = {
            let conn = db.writer.lock().map_err(|e| e.to_string())?;
            let mut stmt = conn.prepare(
                "SELECT t.id, t.title, t.description, t.column_id, t.priority
                 FROM tasks t
                 LEFT JOIN github_task_links g ON t.id = g.task_id
                 WHERE t.project_id = ?1 AND g.task_id IS NULL",
            ).map_err(|e| e.to_string())?;

            let rows = stmt.query_map([project_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            }).map_err(|e| e.to_string())?;

            rows.filter_map(|r| r.ok()).collect()
        };

        for (task_id, title, desc, col_id, priority) in unlinked_tasks {
            let mut labels = Vec::new();
            let col_map = mappings.iter().find(|m| m.column_id == col_id);
            if let Some(map) = col_map {
                if let Some(lbl) = &map.status_label {
                    labels.push(lbl.clone());
                }
            }
            if priority == "high" || priority == "critical" {
                labels.push(format!("priority:{}", priority));
            }

            if let Ok(created_issue) = client.create_issue(&integration.repo_owner, &integration.repo_name, &title, &desc, &labels).await {
                if let Some(map) = col_map {
                    if map.github_state == "closed" {
                        let _ = client.update_issue(&integration.repo_owner, &integration.repo_name, created_issue.number, None, None, Some("closed"), None).await;
                    }
                }

                // Opcjonalnie przypisz do GitHub Project v2
                let mut project_item_id: Option<String> = None;
                if let (Some(ref gql), Some(ref p_node_id), Some(ref field_id), Some(ref map)) = (
                    &gql_client,
                    &integration.project_v2_node_id,
                    &v2_status_field_id,
                    col_map,
                ) {
                    if let Some(ref opt_id) = map.github_field_option_id {
                        if let Ok(pid) = gql.sync_item_status(p_node_id, &created_issue.node_id, None, field_id, opt_id).await {
                            project_item_id = Some(pid);
                        }
                    }
                }

                let hash = compute_task_hash(&title, &desc, &col_id, &priority);
                let now_str = Utc::now().to_rfc3339();
                let conn = db.writer.lock().map_err(|e| e.to_string())?;
                conn.execute(
                    "INSERT INTO github_task_links (
                        task_id, integration_id, github_issue_id, github_issue_number, 
                        github_node_id, github_project_item_id, github_html_url, github_updated_at, 
                        local_hash_at_sync, last_synced_at, sync_status
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'synced')",
                    params![
                        task_id,
                        integration.id,
                        created_issue.id,
                        created_issue.number,
                        created_issue.node_id,
                        project_item_id,
                        created_issue.html_url,
                        created_issue.updated_at,
                        hash,
                        now_str,
                    ],
                ).map_err(|e| e.to_string())?;

                pushed_tasks += 1;
            }
        }

        let modified_tasks: Vec<(String, String, String, String, String, i64, String, Option<String>, String)> = {
            let conn = db.writer.lock().map_err(|e| e.to_string())?;
            let mut stmt = conn.prepare(
                "SELECT t.id, t.title, t.description, t.column_id, t.priority, 
                        g.github_issue_number, g.github_node_id, g.github_project_item_id, g.local_hash_at_sync
                 FROM tasks t
                 JOIN github_task_links g ON t.id = g.task_id
                 WHERE t.project_id = ?1 AND g.sync_status != 'conflict'",
            ).map_err(|e| e.to_string())?;

            let rows = stmt.query_map([project_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, Option<String>>(7)?,
                    r.get::<_, String>(8)?,
                ))
            }).map_err(|e| e.to_string())?;

            let mut list = Vec::new();
            for r in rows.flatten() {
                let cur_hash = compute_task_hash(&r.1, &r.2, &r.3, &r.4);
                if cur_hash != r.8 {
                    list.push((r.0, r.1, r.2, r.3, r.4, r.5, r.6, r.7, cur_hash));
                }
            }
            list
        };

        for (task_id, title, desc, col_id, priority, issue_num, issue_node_id, existing_item_id, new_hash) in modified_tasks {
            let col_map = mappings.iter().find(|m| m.column_id == col_id);
            let state = col_map.map(|m| m.github_state.as_str()).unwrap_or("open");

            let mut labels = Vec::new();
            if let Some(m) = col_map {
                if let Some(lbl) = &m.status_label {
                    labels.push(lbl.clone());
                }
            }
            if priority == "high" || priority == "critical" {
                labels.push(format!("priority:{}", priority));
            }

            if let Ok(updated_issue) = client.update_issue(
                &integration.repo_owner,
                &integration.repo_name,
                issue_num,
                Some(&title),
                Some(&desc),
                Some(state),
                Some(&labels),
            ).await {
                let mut new_item_id = existing_item_id;
                if let (Some(ref gql), Some(ref p_node_id), Some(ref field_id), Some(ref map)) = (
                    &gql_client,
                    &integration.project_v2_node_id,
                    &v2_status_field_id,
                    col_map,
                ) {
                    if let Some(ref opt_id) = map.github_field_option_id {
                        if let Ok(pid) = gql.sync_item_status(p_node_id, &issue_node_id, new_item_id.as_deref(), field_id, opt_id).await {
                            new_item_id = Some(pid);
                        }
                    }
                }

                let now_str = Utc::now().to_rfc3339();
                let conn = db.writer.lock().map_err(|e| e.to_string())?;
                conn.execute(
                    "UPDATE github_task_links SET 
                        github_updated_at = ?1, 
                        github_project_item_id = COALESCE(?2, github_project_item_id),
                        local_hash_at_sync = ?3, 
                        last_synced_at = ?4, 
                        sync_status = 'synced' 
                     WHERE task_id = ?5",
                    params![updated_issue.updated_at, new_item_id, new_hash, now_str, task_id],
                ).map_err(|e| e.to_string())?;
                pushed_tasks += 1;
            }
        }
    }

    // 7. Zapisz timestamp ostatniej synchronizacji
    {
        let conn = db.writer.lock().map_err(|e| e.to_string())?;
        let now_str = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE github_integrations SET last_synced_at = ?1, updated_at = ?1 WHERE id = ?2",
            params![now_str, integration.id],
        ).map_err(|e| e.to_string())?;
    }

    Ok(GitHubSyncSummary {
        pulled_issues,
        pushed_tasks,
        updated_tasks,
        closed_issues: 0,
        conflicts,
        message: format!(
            "Synchronizacja zakończona: pobrano {}, wysłano {}, zaktualizowano {}, kolizje: {}.",
            pulled_issues, pushed_tasks, updated_tasks, conflicts
        ),
    })
}

/// Pobiera szczegółowe porównanie dla wszystkich zadań w stanie 'conflict'
pub async fn get_project_conflicts(
    db: &Database,
    project_id: &str,
    settings: &AppSettings,
) -> Result<Vec<GitHubConflictDetail>, String> {
    let (integration, local_conflicts) = {
        let conn = db.writer.lock().map_err(|e| e.to_string())?;
        let integ = get_integration(&conn, project_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Projekt nie ma integracji GitHub.".to_string())?;

        let mut stmt = conn.prepare(
            "SELECT t.id, g.github_issue_number, g.github_html_url, t.title, t.description, c.name, t.updated_at
             FROM tasks t
             JOIN github_task_links g ON t.id = g.task_id
             JOIN kanban_columns c ON t.column_id = c.id
             WHERE t.project_id = ?1 AND g.sync_status = 'conflict'",
        ).map_err(|e| e.to_string())?;

        let rows = stmt.query_map([project_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
            ))
        }).map_err(|e| e.to_string())?;

        let list: Vec<_> = rows.filter_map(|r| r.ok()).collect();
        (integ, list)
    };

    if local_conflicts.is_empty() {
        return Ok(Vec::new());
    }

    let (token, _) = auth::resolve_token(settings)?;
    let client = GitHubClient::new(&token)?;
    let mut details = Vec::new();

    for (task_id, issue_num, html_url, l_title, l_desc, l_col_name, l_updated) in local_conflicts {
        if let Ok(remote) = client.get_issue(&integration.repo_owner, &integration.repo_name, issue_num).await {
            details.push(GitHubConflictDetail {
                task_id,
                github_issue_number: issue_num,
                github_html_url: html_url,
                local_title: l_title,
                local_description: l_desc,
                local_column_name: l_col_name,
                local_updated_at: l_updated,
                remote_title: remote.title,
                remote_description: remote.body.unwrap_or_default(),
                remote_state: remote.state,
                remote_updated_at: remote.updated_at,
            });
        }
    }

    Ok(details)
}

/// Rozwiązuje pojedynczy konflikt ("keep_local" wypycha wersję Noven na GitHub, "use_github" pobiera wersję z GitHuba)
pub async fn resolve_task_conflict(
    db: &Database,
    task_id: &str,
    resolution: &str,
    settings: &AppSettings,
) -> Result<(), String> {
    let (project_id, title, desc, col_id, priority, issue_num, owner, repo, mappings) = {
        let conn = db.writer.lock().map_err(|e| e.to_string())?;
        let (pid, title, desc, col_id, priority, issue_num, owner, repo, integ_id): (
            String, String, String, String, String, i64, String, String, String
        ) = conn.query_row(
            "SELECT t.project_id, t.title, t.description, t.column_id, t.priority,
                    g.github_issue_number, i.repo_owner, i.repo_name, i.id
             FROM tasks t
             JOIN github_task_links g ON t.id = g.task_id
             JOIN github_integrations i ON g.integration_id = i.id
             WHERE t.id = ?1",
            [task_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?)),
        ).map_err(|e| format!("Nie znaleziono zadania lub powiązania GitHub: {}", e))?;

        let maps = get_column_mappings(&conn, &integ_id).map_err(|e| e.to_string())?;
        (pid, title, desc, col_id, priority, issue_num, owner, repo, maps)
    };

    let (token, _) = auth::resolve_token(settings)?;
    let client = GitHubClient::new(&token)?;
    let now_str = Utc::now().to_rfc3339();

    if resolution == "keep_local" {
        let col_map = mappings.iter().find(|m| m.column_id == col_id);
        let state = col_map.map(|m| m.github_state.as_str()).unwrap_or("open");
        let mut labels = Vec::new();
        if let Some(m) = col_map {
            if let Some(lbl) = &m.status_label {
                labels.push(lbl.clone());
            }
        }
        let updated_issue = client.update_issue(&owner, &repo, issue_num, Some(&title), Some(&desc), Some(state), Some(&labels)).await?;
        let new_hash = compute_task_hash(&title, &desc, &col_id, &priority);

        let conn = db.writer.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE github_task_links SET github_updated_at = ?1, local_hash_at_sync = ?2, last_synced_at = ?3, sync_status = 'synced' WHERE task_id = ?4",
            params![updated_issue.updated_at, new_hash, now_str, task_id],
        ).map_err(|e| e.to_string())?;
    } else {
        // "use_github"
        let remote = client.get_issue(&owner, &repo, issue_num).await?;
        let default_open = mappings.iter().find(|m| m.github_state == "open" && m.status_label.is_none()).map(|m| m.column_id.clone()).unwrap_or_else(|| col_id.clone());
        let default_done = mappings.iter().find(|m| m.github_state == "closed").map(|m| m.column_id.clone()).unwrap_or_else(|| col_id.clone());
        let target_col = if remote.state == "closed" {
            default_done
        } else {
            mappings.iter()
                .find(|m| m.status_label.as_ref().map(|lbl| remote.labels.iter().any(|l| l.name.eq_ignore_ascii_case(lbl))).unwrap_or(false))
                .map(|m| m.column_id.clone())
                .unwrap_or(default_open)
        };
        let remote_body = remote.body.unwrap_or_default();
        let completed_at = if remote.state == "closed" { Some(remote.closed_at.unwrap_or(now_str.clone())) } else { None };

        let conn = db.writer.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE tasks SET title = ?1, description = ?2, column_id = ?3, completed_at = ?4, updated_at = ?5 WHERE id = ?6 AND project_id = ?7",
            params![remote.title, remote_body, target_col, completed_at, now_str, task_id, project_id],
        ).map_err(|e| e.to_string())?;

        let new_hash = compute_task_hash(&remote.title, &remote_body, &target_col, &priority);
        conn.execute(
            "UPDATE github_task_links SET github_updated_at = ?1, local_hash_at_sync = ?2, last_synced_at = ?3, sync_status = 'synced' WHERE task_id = ?4",
            params![remote.updated_at, new_hash, now_str, task_id],
        ).map_err(|e| e.to_string())?;
    }

    Ok(())
}

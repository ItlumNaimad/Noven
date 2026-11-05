use rusqlite::{params, Connection};
use uuid::Uuid;
use chrono::Utc;
use crate::db::connection::Database;
use crate::db::models::{GitHubIntegration, GitHubColumnMapping, GitHubTaskLink, GitHubSyncSummary};
use crate::settings::AppSettings;
use crate::github::auth;
use crate::github::client::GitHubClient;

pub fn compute_task_hash(title: &str, description: &str, column_id: &str, priority: &str) -> String {
    let raw = format!("{}:{}:{}:{}", title.trim(), description.trim(), column_id.trim(), priority.trim());
    format!("{:x}", md5::compute(raw))
}

pub fn get_integration(conn: &Connection, project_id: &str) -> Result<Option<GitHubIntegration>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, project_id, repo_owner, repo_name, sync_direction, 
                auto_sync_interval_mins, sync_labels, sync_milestones, 
                last_synced_at, created_at, updated_at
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
            last_synced_at, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
        ON CONFLICT(project_id) DO UPDATE SET
            repo_owner = excluded.repo_owner,
            repo_name = excluded.repo_name,
            sync_direction = excluded.sync_direction,
            auto_sync_interval_mins = excluded.auto_sync_interval_mins,
            sync_labels = excluded.sync_labels,
            sync_milestones = excluded.sync_milestones,
            last_synced_at = excluded.last_synced_at,
            updated_at = excluded.updated_at",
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
        "SELECT id, integration_id, column_id, github_status_name, github_state, status_label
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
            id, integration_id, column_id, github_status_name, github_state, status_label
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    )?;

    for m in mappings {
        stmt.execute(params![
            m.id,
            integration_id,
            m.column_id,
            m.github_status_name,
            m.github_state,
            m.status_label,
        ])?;
    }
    Ok(())
}

pub fn get_project_task_links(conn: &Connection, project_id: &str) -> Result<Vec<GitHubTaskLink>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT g.task_id, g.integration_id, g.github_issue_id, g.github_issue_number, 
                g.github_node_id, g.github_html_url, g.github_updated_at, g.local_hash_at_sync, 
                g.last_synced_at, g.sync_status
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
            github_html_url: row.get(5)?,
            github_updated_at: row.get(6)?,
            local_hash_at_sync: row.get(7)?,
            last_synced_at: row.get(8)?,
            sync_status: row.get(9)?,
        })
    })?;

    let mut result = Vec::new();
    for r in rows {
        result.push(r?);
    }
    Ok(result)
}

/// Główny silnik dwukierunkowej synchronizacji projektu z GitHubem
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
            });
        }

        save_column_mappings(&conn, &integration.id, &auto_mappings).map_err(|e| e.to_string())?;
        mappings = auto_mappings;
    }

    // 3. Rozpoznaj token i zbuduj klienta GitHub
    let (token, _) = auth::resolve_token(settings)?;
    let client = GitHubClient::new(&token)?;

    // 4. Upewnij się, że wymagane etykiety statusu istnieją w repozytorium GitHub
    for map in &mappings {
        if let Some(lbl) = &map.status_label {
            let color = if lbl.contains("progress") {
                "fbca04" // żółty / bursztynowy
            } else if lbl.contains("review") {
                "d4c5f9" // fiolet
            } else {
                "1d76db" // niebieski
            };
            let _ = client.ensure_label_exists(&integration.repo_owner, &integration.repo_name, lbl, color, Some("Automatyczna etykieta statusu z Noven")).await;
        }
    }

    let mut pulled_issues = 0;
    let mut pushed_tasks = 0;
    let mut updated_tasks = 0;
    let mut conflicts = 0;

    // Znajdź domyślne kolumny: startową i zakończoną
    let default_open_col_id = mappings.iter()
        .find(|m| m.github_state == "open" && m.status_label.is_none())
        .map(|m| m.column_id.clone())
        .unwrap_or_else(|| mappings[0].column_id.clone());

    let default_done_col_id = mappings.iter()
        .find(|m| m.github_state == "closed")
        .map(|m| m.column_id.clone())
        .unwrap_or_else(|| default_open_col_id.clone());

    // 5. PULL: Pobierz Issues z GitHuba
    let gh_issues = client.list_issues(&integration.repo_owner, &integration.repo_name).await?;

    {
        let conn = db.writer.lock().map_err(|e| e.to_string())?;

        for issue in gh_issues {
            // Sprawdź czy mamy powiązanie w github_task_links
            let link_opt: Option<(String, String, String, String)> = conn.query_row(
                "SELECT task_id, github_updated_at, local_hash_at_sync, sync_status 
                 FROM github_task_links WHERE github_issue_id = ?1",
                params![issue.id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            ).ok();

            // Ustal odpowiednią kolumnę na podstawie stanu i etykiet Issue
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

            if let Some((task_id, saved_gh_updated_at, local_hash_at_sync, _)) = link_opt {
                // Task już istnieje. Sprawdź czy zmienił się na GitHubie
                if issue.updated_at != saved_gh_updated_at {
                    // Pobierz aktualny lokalny stan zadania
                    let local_state: Option<(String, String, String, String)> = conn.query_row(
                        "SELECT title, description, column_id, priority FROM tasks WHERE id = ?1",
                        [&task_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                    ).ok();

                    if let Some((loc_title, loc_desc, loc_col, loc_priority)) = local_state {
                        let current_loc_hash = compute_task_hash(&loc_title, &loc_desc, &loc_col, &loc_priority);
                        if current_loc_hash == local_hash_at_sync {
                            // Brak lokalnych zmian -> bezpieczny PULL
                            let now_str = Utc::now().to_rfc3339();
                            let completed_at = if issue.state == "closed" { Some(issue.closed_at.clone().unwrap_or(now_str.clone())) } else { None };
                            
                            let body_text = issue.body.unwrap_or_default();
                            conn.execute(
                                "UPDATE tasks SET 
                                    title = ?1, 
                                    description = ?2, 
                                    column_id = ?3, 
                                    completed_at = ?4, 
                                    updated_at = ?5 
                                 WHERE id = ?6",
                                params![
                                    issue.title,
                                    body_text,
                                    target_col_id,
                                    completed_at,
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
                            // Konflikt: edycja zarówno lokalna, jak i na GitHubie!
                            conn.execute(
                                "UPDATE github_task_links SET sync_status = 'conflict' WHERE task_id = ?1",
                                [&task_id],
                            ).map_err(|e| e.to_string())?;
                            conflicts += 1;
                        }
                    }
                }
            } else {
                // Nowe Issue z GitHuba -> stwórz Atom w Novenie
                let new_task_id = Uuid::new_v4().to_string();
                let now_str = Utc::now().to_rfc3339();
                let completed_at = if issue.state == "closed" { Some(issue.closed_at.clone().unwrap_or(now_str.clone())) } else { None };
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
                        id, project_id, column_id, title, description, priority, 
                        sort_order, created_at, updated_at, completed_at, source, sync_status
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8, ?9, 'github', 'synced')",
                    params![
                        new_task_id,
                        project_id,
                        target_col_id,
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

    // 6. PUSH: Wyślij lokalne zadania niepowiązane z GitHubem lub zmodyfikowane lokalnie
    if integration.sync_direction != "pull_only" {
        // A. Zadania bez powiązania (nowe Atomy stworzone w Novenie)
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

            let mut list = Vec::new();
            for r in rows {
                if let Ok(item) = r { list.push(item); }
            }
            list
        };

        for (task_id, title, desc, col_id, priority) in unlinked_tasks {
            // Ustal etykiety dla nowego Issue
            let mut labels = Vec::new();
            if let Some(map) = mappings.iter().find(|m| m.column_id == col_id) {
                if let Some(lbl) = &map.status_label {
                    labels.push(lbl.clone());
                }
            }
            if priority == "high" || priority == "critical" {
                labels.push(format!("priority:{}", priority));
            }

            match client.create_issue(&integration.repo_owner, &integration.repo_name, &title, &desc, &labels).await {
                Ok(created_issue) => {
                    // Jeśli zadanie od razu znajduje się w kolumnie zamkniętej
                    if let Some(map) = mappings.iter().find(|m| m.column_id == col_id) {
                        if map.github_state == "closed" {
                            let _ = client.update_issue(&integration.repo_owner, &integration.repo_name, created_issue.number, None, None, Some("closed"), None).await;
                        }
                    }

                    let hash = compute_task_hash(&title, &desc, &col_id, &priority);
                    let now_str = Utc::now().to_rfc3339();
                    let conn = db.writer.lock().map_err(|e| e.to_string())?;
                    conn.execute(
                        "INSERT INTO github_task_links (
                            task_id, integration_id, github_issue_id, github_issue_number, 
                            github_node_id, github_html_url, github_updated_at, local_hash_at_sync, 
                            last_synced_at, sync_status
                        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'synced')",
                        params![
                            task_id,
                            integration.id,
                            created_issue.id,
                            created_issue.number,
                            created_issue.node_id,
                            created_issue.html_url,
                            created_issue.updated_at,
                            hash,
                            now_str,
                        ],
                    ).map_err(|e| e.to_string())?;

                    pushed_tasks += 1;
                }
                Err(e) => {
                    eprintln!("Błąd wypychania zadania {} do GitHuba: {}", task_id, e);
                }
            }
        }

        // B. Zadania zmodyfikowane lokalnie (np. przesunięte do innej kolumny)
        let modified_tasks: Vec<(String, String, String, String, String, i64, String)> = {
            let conn = db.writer.lock().map_err(|e| e.to_string())?;
            let mut stmt = conn.prepare(
                "SELECT t.id, t.title, t.description, t.column_id, t.priority, 
                        g.github_issue_number, g.local_hash_at_sync
                 FROM tasks t
                 JOIN github_task_links g ON t.id = g.task_id
                 WHERE t.project_id = ?1 AND g.sync_status != 'conflict'",
            ).map_err(|e| e.to_string())?;

            let rows = stmt.query_map([project_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?))
            }).map_err(|e| e.to_string())?;

            let mut list = Vec::new();
            for r in rows {
                if let Ok(item) = r {
                    let (tid, title, desc, col_id, priority, issue_num, prev_hash): (String, String, String, String, String, i64, String) = item;
                    let cur_hash = compute_task_hash(&title, &desc, &col_id, &priority);
                    if cur_hash != prev_hash {
                        list.push((tid, title, desc, col_id, priority, issue_num, cur_hash));
                    }
                }
            }
            list
        };

        for (task_id, title, desc, col_id, priority, issue_num, new_hash) in modified_tasks {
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

            match client.update_issue(
                &integration.repo_owner,
                &integration.repo_name,
                issue_num,
                Some(&title),
                Some(&desc),
                Some(state),
                Some(&labels),
            ).await {
                Ok(updated_issue) => {
                    let now_str = Utc::now().to_rfc3339();
                    let conn = db.writer.lock().map_err(|e| e.to_string())?;
                    conn.execute(
                        "UPDATE github_task_links SET 
                            github_updated_at = ?1, 
                            local_hash_at_sync = ?2, 
                            last_synced_at = ?3, 
                            sync_status = 'synced' 
                         WHERE task_id = ?4",
                        params![updated_issue.updated_at, new_hash, now_str, task_id],
                    ).map_err(|e| e.to_string())?;
                    pushed_tasks += 1;
                }
                Err(e) => {
                    eprintln!("Błąd aktualizacji zdalnego Issue #{}: {}", issue_num, e);
                }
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

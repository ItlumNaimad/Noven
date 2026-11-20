use super::connection::Database;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use chrono::{NaiveDate, Duration};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DailyCompletedStat {
    pub date: String,
    pub completed: i32,
}

pub fn get_daily_completed(
    db: &Database,
    project_id: &str,
    days: i32,
    group_slug: Option<&str>,
) -> Result<Vec<DailyCompletedStat>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    
    if let Some(slug) = group_slug {
        if !slug.is_empty() && slug != "all" {
            let mut stmt = conn.prepare("
                SELECT substr(t.completed_at, 1, 10) as day, COUNT(t.id) as cnt
                FROM tasks t
                JOIN task_group_members tgm ON t.id = tgm.task_id
                JOIN task_groups tg ON tgm.group_id = tg.id
                WHERE t.project_id = ?1 AND tg.slug = ?2 AND t.completed_at IS NOT NULL
                  AND substr(t.completed_at, 1, 10) >= date('now', '-' || ?3 || ' days')
                GROUP BY day
                ORDER BY day ASC
            ")?;

            let iter = stmt.query_map(params![project_id, slug, days], |row| {
                Ok(DailyCompletedStat {
                    date: row.get(0)?,
                    completed: row.get(1)?,
                })
            })?;

            let mut result = Vec::new();
            for item in iter {
                result.push(item?);
            }
            return Ok(result);
        }
    }

    let mut stmt = conn.prepare("
        SELECT date, tasks_completed 
        FROM daily_stats 
        WHERE project_id = ?1 
        ORDER BY date DESC 
        LIMIT ?2
    ")?;
    
    let iter = stmt.query_map(params![project_id, days], |row| {
        Ok(DailyCompletedStat {
            date: row.get(0)?,
            completed: row.get(1)?,
        })
    })?;

    let mut result = Vec::new();
    for item in iter {
        result.push(item?);
    }
    // Zwróćmy w kolejności chronologicznej (od najstarszego)
    result.reverse();
    Ok(result)
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ColumnDistributionStat {
    pub column_id: String,
    pub column_name: String,
    pub count: i32,
}

pub fn get_column_distribution(db: &Database, project_id: &str) -> Result<Vec<ColumnDistributionStat>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare("
        SELECT c.id, c.name, COUNT(t.id) as count
        FROM kanban_columns c
        LEFT JOIN tasks t ON c.id = t.column_id
        WHERE c.project_id = ?1
        GROUP BY c.id, c.name, c.sort_order
        ORDER BY c.sort_order ASC
    ")?;
    
    let iter = stmt.query_map(params![project_id], |row| {
        Ok(ColumnDistributionStat {
            column_id: row.get(0)?,
            column_name: row.get(1)?,
            count: row.get(2)?,
        })
    })?;

    let mut result = Vec::new();
    for item in iter {
        result.push(item?);
    }
    Ok(result)
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SprintVelocityStat {
    pub sprint_name: String,
    pub velocity: f64,
}

pub fn get_velocity_data(db: &Database, project_id: &str, limit: i32) -> Result<Vec<SprintVelocityStat>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare("
        SELECT name, IFNULL(velocity, 0.0) 
        FROM sprints 
        WHERE project_id = ?1 AND is_completed = 1 
        ORDER BY end_date DESC 
        LIMIT ?2
    ")?;
    
    let iter = stmt.query_map(params![project_id, limit], |row| {
        Ok(SprintVelocityStat {
            sprint_name: row.get(0)?,
            velocity: row.get(1)?,
        })
    })?;

    let mut result = Vec::new();
    for item in iter {
        result.push(item?);
    }
    result.reverse();
    Ok(result)
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BurndownPoint {
    pub date: String,
    pub remaining: i32,
    pub ideal: f64,
}

pub fn get_burndown_data(
    db: &Database,
    project_id: &str,
    sprint_id: Option<&str>,
) -> Result<Vec<BurndownPoint>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();

    // 1. Znajdź sprint
    let (found_sprint_id, start_date_str, end_date_str): (String, String, String) = if let Some(sid) = sprint_id {
        conn.query_row(
            "SELECT id, start_date, end_date FROM sprints WHERE id = ?1 AND project_id = ?2",
            params![sid, project_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?
    } else {
        // Spróbuj pobrać aktywny sprint
        let active_opt = conn.query_row(
            "SELECT id, start_date, end_date FROM sprints WHERE project_id = ?1 AND is_active = 1 LIMIT 1",
            params![project_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        ).ok();

        if let Some(active) = active_opt {
            active
        } else {
            // Pobierz najnowszy sprint
            let latest_opt = conn.query_row(
                "SELECT id, start_date, end_date FROM sprints WHERE project_id = ?1 ORDER BY created_at DESC LIMIT 1",
                params![project_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            ).ok();

            match latest_opt {
                Some(latest) => latest,
                None => return Ok(Vec::new()),
            }
        }
    };

    // 2. Pobierz zadania przypisane do tego sprintu
    let mut stmt = conn.prepare("SELECT id, completed_at FROM tasks WHERE sprint_id = ?1")?;
    let task_rows = stmt.query_map(params![found_sprint_id], |row| {
        let completed_at: Option<String> = row.get(1)?;
        Ok(completed_at)
    })?;

    let mut tasks_completed_dates = Vec::new();
    for r in task_rows {
        tasks_completed_dates.push(r?);
    }
    let total_tasks = tasks_completed_dates.len() as i32;

    // 3. Oblicz zakres dat
    let parse_date = |s: &str| -> Option<NaiveDate> {
        let prefix = match s.char_indices().nth(10) {
            Some((idx, _)) => &s[..idx],
            None => s,
        };
        NaiveDate::parse_from_str(prefix, "%Y-%m-%d").ok()
    };

    let start_date = match parse_date(&start_date_str) {
        Some(d) => d,
        None => return Ok(Vec::new()),
    };
    let end_date = match parse_date(&end_date_str) {
        Some(d) => d,
        None => start_date + Duration::days(14),
    };

    let mut current_day = start_date;
    let mut dates = Vec::new();
    while current_day <= end_date {
        dates.push(current_day);
        current_day += Duration::days(1);
        if dates.len() > 100 {
            break; // ochrona przed błędną pętlą
        }
    }

    if dates.is_empty() {
        dates.push(start_date);
    }

    let days_count = dates.len();
    let _today = chrono::Utc::now().naive_utc().date();

    let mut burndown = Vec::new();
    for (i, d) in dates.iter().enumerate() {
        let date_str = d.format("%Y-%m-%d").to_string();

        let ideal = if days_count > 1 {
            total_tasks as f64 * (1.0 - (i as f64 / (days_count - 1) as f64))
        } else {
            0.0
        };

        // Oblicz pozostałe zadania dla danego dnia
        // Liczba zadań ukończonych do danego dnia włącznie
        let completed_by_date = tasks_completed_dates.iter().filter(|comp_opt| {
            if let Some(comp_str) = comp_opt {
                let comp_prefix = match comp_str.char_indices().nth(10) {
                    Some((idx, _)) => &comp_str[..idx],
                    None => comp_str.as_str(),
                };
                comp_prefix <= date_str.as_str()
            } else {
                false
            }
        }).count() as i32;

        let remaining = (total_tasks - completed_by_date).max(0);

        burndown.push(BurndownPoint {
            date: date_str,
            remaining,
            ideal: (ideal * 100.0).round() / 100.0,
        });
    }

    Ok(burndown)
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TaskGroupInfo {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub slug: String,
    pub color: String,
    pub description: String,
}

pub fn list_task_groups(db: &Database, project_id: &str) -> Result<Vec<TaskGroupInfo>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare("
        SELECT id, project_id, name, slug, color, description 
        FROM task_groups 
        WHERE project_id = ?1 
        ORDER BY name ASC
    ")?;

    let iter = stmt.query_map(params![project_id], |row| {
        Ok(TaskGroupInfo {
            id: row.get(0)?,
            project_id: row.get(1)?,
            name: row.get(2)?,
            slug: row.get(3)?,
            color: row.get(4)?,
            description: row.get(5)?,
        })
    })?;

    let mut result = Vec::new();
    for item in iter {
        result.push(item?);
    }
    Ok(result)
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ProjectKpiSummary {
    pub cycle_time_days: Option<f64>,
    pub cycle_time_delta_days: Option<f64>,
    pub completed_tasks_count: i32,
    pub total_tasks_count: i32,
    pub delivery_rate_pct: f64,
    pub active_sprint_name: Option<String>,
    pub sprint_completed_sp: f64,
    pub sprint_total_sp: f64,
    pub tech_debt_pct: f64,
    pub tech_debt_count: i32,
    pub tech_debt_status: String,
    pub ai_assistance_pct: f64,
    pub ai_tasks_count: i32,
    pub has_ai_run: bool,
}

pub fn get_project_kpi_summary(db: &Database, project_id: &str) -> Result<ProjectKpiSummary, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();

    // 1. Zliczenia ogólne zadań projektu
    let (total_tasks, completed_tasks): (i32, i32) = conn.query_row(
        "SELECT 
            COUNT(*), 
            COALESCE(SUM(CASE WHEN completed_at IS NOT NULL THEN 1 ELSE 0 END), 0)
         FROM tasks 
         WHERE project_id = ?1",
        params![project_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    ).unwrap_or((0, 0));

    let delivery_rate_pct = if total_tasks > 0 {
        ((completed_tasks as f64 / total_tasks as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    // 2. Obliczenie Cycle Time na podstawie ukończonych zadań (julianday)
    let cycle_times: Vec<f64> = {
        let mut stmt = conn.prepare("
            SELECT (julianday(completed_at) - julianday(created_at))
            FROM tasks
            WHERE project_id = ?1 AND completed_at IS NOT NULL AND created_at IS NOT NULL
            ORDER BY completed_at DESC
        ")?;
        let rows = stmt.query_map(params![project_id], |r| r.get::<_, f64>(0))?;
        rows.filter_map(|r| r.ok()).map(|d| d.max(0.05)).collect()
    };

    let (cycle_time_days, cycle_time_delta_days) = if cycle_times.is_empty() {
        (None, None)
    } else {
        let avg = cycle_times.iter().sum::<f64>() / (cycle_times.len() as f64);
        let delta = if cycle_times.len() >= 2 {
            let recent_count = (cycle_times.len() / 2).max(1);
            let recent_avg = cycle_times.iter().take(recent_count).sum::<f64>() / (recent_count as f64);
            let older_avg = cycle_times.iter().skip(recent_count).sum::<f64>() / ((cycle_times.len() - recent_count).max(1) as f64);
            Some(((recent_avg - older_avg) * 10.0).round() / 10.0)
        } else {
            None
        };
        (Some((avg * 10.0).round() / 10.0), delta)
    };

    // 3. Aktywny sprint lub ogólny bilans SP
    let active_sprint: Option<(String, String)> = conn.query_row(
        "SELECT id, name FROM sprints WHERE project_id = ?1 AND is_active = 1 LIMIT 1",
        params![project_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    ).ok();

    let (active_sprint_name, sprint_total_sp, sprint_completed_sp) = if let Some((sprint_id, sprint_name)) = active_sprint {
        let (tot, comp): (f64, f64) = conn.query_row(
            "SELECT 
                COALESCE(SUM(COALESCE(estimated_hours, 1.0)), 0.0),
                COALESCE(SUM(CASE WHEN completed_at IS NOT NULL THEN COALESCE(estimated_hours, 1.0) ELSE 0.0 END), 0.0)
             FROM tasks 
             WHERE project_id = ?1 AND sprint_id = ?2",
            params![project_id, sprint_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        ).unwrap_or((0.0, 0.0));
        (Some(sprint_name), tot, comp)
    } else {
        let (tot, comp): (f64, f64) = conn.query_row(
            "SELECT 
                COALESCE(SUM(COALESCE(estimated_hours, 1.0)), 0.0),
                COALESCE(SUM(CASE WHEN completed_at IS NOT NULL THEN COALESCE(estimated_hours, 1.0) ELSE 0.0 END), 0.0)
             FROM tasks 
             WHERE project_id = ?1",
            params![project_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        ).unwrap_or((0.0, 0.0));
        (None, tot, comp)
    };

    // 4. Dług Techniczny (Zadania otwarte przeterminowane, krytyczne lub z tagami długu/refaktoru)
    let open_tasks = (total_tasks - completed_tasks).max(0);
    let tech_debt_count: i32 = conn.query_row(
        "SELECT COUNT(*) FROM tasks 
         WHERE project_id = ?1 
           AND completed_at IS NULL 
           AND (
               (due_date IS NOT NULL AND substr(due_date, 1, 10) < date('now'))
               OR priority IN ('critical', 'high')
               OR estimated_hours IS NULL
               OR lower(title) LIKE '%refactor%'
               OR lower(title) LIKE '%debt%'
               OR lower(title) LIKE '%dług%'
               OR lower(title) LIKE '%bug%'
               OR lower(title) LIKE '%fix%'
               OR lower(description) LIKE '%refactor%'
               OR lower(description) LIKE '%debt%'
           )",
        params![project_id],
        |r| r.get(0),
    ).unwrap_or(0);

    let tech_debt_pct = if open_tasks > 0 {
        ((tech_debt_count as f64 / open_tasks as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    let tech_debt_status = if open_tasks == 0 {
        "CLEAN".to_string()
    } else if tech_debt_pct <= 15.0 {
        "LOW RISK".to_string()
    } else if tech_debt_pct <= 40.0 {
        "MODERATE".to_string()
    } else {
        "HIGH RISK".to_string()
    };

    // 5. Asystencja AI (Zadania i notatki wygenerowane przez modele AI / Novusa)
    let ai_tasks_count: i32 = conn.query_row(
        "SELECT COUNT(*) FROM tasks 
         WHERE project_id = ?1 AND lower(source) NOT IN ('ui', '')",
        params![project_id],
        |r| r.get(0),
    ).unwrap_or(0);

    let ai_assistance_pct = if total_tasks > 0 {
        ((ai_tasks_count as f64 / total_tasks as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    let has_ai_run = ai_tasks_count > 0;

    Ok(ProjectKpiSummary {
        cycle_time_days,
        cycle_time_delta_days,
        completed_tasks_count: completed_tasks,
        total_tasks_count: total_tasks,
        delivery_rate_pct,
        active_sprint_name,
        sprint_completed_sp,
        sprint_total_sp,
        tech_debt_pct,
        tech_debt_count,
        tech_debt_status,
        ai_assistance_pct,
        ai_tasks_count,
        has_ai_run,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::models::{Project, Sprint, Task, Priority};
    use crate::db::projects;
    use crate::db::columns;
    use crate::db::sprints;
    use crate::db::tasks;

    #[test]
    fn test_burndown_data_calculation() {
        let db = Database::new_in_memory().unwrap();
        let project_id = "test-proj-burndown";

        let proj = Project {
            id: project_id.to_string(),
            name: "Burndown Proj".to_string(),
            short_desc: "".to_string(),
            icon_path: None,
            color: "#6366f1".to_string(),
            detailed_doc: None,
            has_sprints: true,
            created_at: "2026-09-01T00:00:00Z".to_string(),
            updated_at: "2026-09-01T00:00:00Z".to_string(),
            last_opened_at: None,
            sort_order: 0,
            is_archived: false,
            cover_image: None,
            project_dir: None,
            target_date: None,
        };
        projects::create_project(&db, proj).unwrap();

        columns::create_default_columns(&db, project_id).unwrap();
        let cols = columns::list_columns(&db, project_id).unwrap();
        let col_id = cols[0].id.clone();

        let sprint = Sprint {
            id: "sprint-1".to_string(),
            project_id: project_id.to_string(),
            name: "Sprint 1".to_string(),
            goal: "Dostarczyć burndown".to_string(),
            start_date: "2026-09-01".to_string(),
            end_date: "2026-09-05".to_string(),
            is_active: true,
            is_completed: false,
            velocity: None,
            created_at: "2026-09-01T00:00:00Z".to_string(),
        };
        sprints::create_sprint(&db, sprint).unwrap();

        // Dodaj 2 zadania: jedno ukończone w dniu 2026-09-02, drugie nieukończone
        let task1 = Task {
            id: "task-1".to_string(),
            short_id: None,
            project_id: project_id.to_string(),
            column_id: col_id.clone(),
            sprint_id: Some("sprint-1".to_string()),
            title: "Task 1".to_string(),
            description: "".to_string(),
            priority: Priority::Medium,
            sort_order: 0,
            created_at: "2026-09-01T10:00:00Z".to_string(),
            updated_at: "2026-09-02T12:00:00Z".to_string(),
            completed_at: Some("2026-09-02T12:00:00Z".to_string()),
            due_date: None,
            estimated_hours: Some(4.0),
            actual_hours: Some(3.5),
            is_active: false,
            nvt_source_id: None,
            nvt_checkbox_id: None,
            source: "ui".to_string(),
            sync_status: "synced".to_string(),
            assignee_id: None,
            scheduled_date: None,
        };
        tasks::create_task(&db, task1).unwrap();

        let task2 = Task {
            id: "task-2".to_string(),
            short_id: None,
            project_id: project_id.to_string(),
            column_id: col_id.clone(),
            sprint_id: Some("sprint-1".to_string()),
            title: "Task 2".to_string(),
            description: "".to_string(),
            priority: Priority::High,
            sort_order: 1,
            created_at: "2026-09-01T10:00:00Z".to_string(),
            updated_at: "2026-09-01T10:00:00Z".to_string(),
            completed_at: None,
            due_date: None,
            estimated_hours: Some(6.0),
            actual_hours: None,
            is_active: false,
            nvt_source_id: None,
            nvt_checkbox_id: None,
            source: "ui".to_string(),
            sync_status: "synced".to_string(),
            assignee_id: None,
            scheduled_date: None,
        };
        tasks::create_task(&db, task2).unwrap();

        let burndown = get_burndown_data(&db, project_id, Some("sprint-1")).unwrap();
        assert_eq!(burndown.len(), 5); // 01, 02, 03, 04, 05

        // Dzień 1 (2026-09-01): oba zadania otwarte -> remaining = 2
        assert_eq!(burndown[0].date, "2026-09-01");
        assert_eq!(burndown[0].remaining, 2);
        assert_eq!(burndown[0].ideal, 2.0);

        // Dzień 2 (2026-09-02): task1 ukończony -> remaining = 1
        assert_eq!(burndown[1].date, "2026-09-02");
        assert_eq!(burndown[1].remaining, 1);

        // Dzień 5 (2026-09-05): idealna linia dochodzi do 0.0
        assert_eq!(burndown[4].date, "2026-09-05");
        assert_eq!(burndown[4].ideal, 0.0);
        assert_eq!(burndown[4].remaining, 1);
    }

    #[test]
    fn test_project_kpi_summary_calculation() {
        let db = Database::new_in_memory().unwrap();
        let project_id = "test-proj-kpi";

        let proj = Project {
            id: project_id.to_string(),
            name: "KPI Proj".to_string(),
            short_desc: "".to_string(),
            icon_path: None,
            color: "#6366f1".to_string(),
            detailed_doc: None,
            has_sprints: true,
            created_at: "2026-09-01T00:00:00Z".to_string(),
            updated_at: "2026-09-01T00:00:00Z".to_string(),
            last_opened_at: None,
            sort_order: 0,
            is_archived: false,
            cover_image: None,
            project_dir: None,
            target_date: None,
        };
        projects::create_project(&db, proj).unwrap();

        columns::create_default_columns(&db, project_id).unwrap();
        let cols = columns::list_columns(&db, project_id).unwrap();

        // 1 ukończony task (utworzony 2026-09-01 10:00, ukończony 2026-09-02 22:00 -> ~1.5 dnia)
        let t1 = Task {
            id: "kpi-1".to_string(),
            short_id: None,
            project_id: project_id.to_string(),
            column_id: cols[0].id.clone(),
            sprint_id: None,
            title: "Task Refactor Architecture".to_string(),
            description: "Dług techniczny i refaktoring".to_string(),
            priority: Priority::High,
            sort_order: 0,
            created_at: "2026-09-01T10:00:00Z".to_string(),
            updated_at: "2026-09-02T22:00:00Z".to_string(),
            completed_at: Some("2026-09-02T22:00:00Z".to_string()),
            due_date: None,
            estimated_hours: Some(5.0),
            actual_hours: Some(5.0),
            is_active: false,
            nvt_source_id: None,
            nvt_checkbox_id: None,
            source: "novus".to_string(),
            sync_status: "synced".to_string(),
            assignee_id: None,
            scheduled_date: None,
        };
        tasks::create_task(&db, t1).unwrap();

        // 1 otwarty task z długiem (przypisany do UI)
        let t2 = Task {
            id: "kpi-2".to_string(),
            short_id: None,
            project_id: project_id.to_string(),
            column_id: cols[0].id.clone(),
            sprint_id: None,
            title: "Task Open Bug Fix".to_string(),
            description: "".to_string(),
            priority: Priority::Critical,
            sort_order: 1,
            created_at: "2026-09-01T10:00:00Z".to_string(),
            updated_at: "2026-09-01T10:00:00Z".to_string(),
            completed_at: None,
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
        tasks::create_task(&db, t2).unwrap();

        let kpi = get_project_kpi_summary(&db, project_id).unwrap();
        assert_eq!(kpi.total_tasks_count, 2);
        assert_eq!(kpi.completed_tasks_count, 1);
        assert_eq!(kpi.delivery_rate_pct, 50.0);
        assert!(kpi.cycle_time_days.is_some());
        assert_eq!(kpi.ai_tasks_count, 1);
        assert_eq!(kpi.ai_assistance_pct, 50.0);
        assert!(kpi.has_ai_run);
        assert_eq!(kpi.tech_debt_count, 1); // t2 is open bug fix / critical / unestimated
        assert_eq!(kpi.tech_debt_pct, 100.0);
    }
}


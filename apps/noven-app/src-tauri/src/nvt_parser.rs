pub use noven_nvt_core::{
    ast, lexer, live_data, options, parser, renderer, table_parser, tokens,
};

use crate::db::connection::Database;
use noven_nvt_core::ast::AstNode;
use noven_nvt_core::live_data::{
    BurndownPointData, BurndownSeriesData, CalendarEventData, ColumnDistributionPoint,
    DailyCompletedPoint, KanbanCardPreviewData, KanbanColumnPreviewData, NvtLiveDataProvider,
    SprintProgressData, TaskListItemData, TaskListQuery, TaskWidgetOptions, VelocityPointData,
};
use noven_nvt_core::renderer::{format_short_id, Renderer};
use std::collections::HashMap;

pub struct DbNvtLiveDataProvider<'a>(pub &'a Database);

impl<'a> NvtLiveDataProvider for DbNvtLiveDataProvider<'a> {
    fn get_sprint_progress(
        &self,
        project_id: &str,
        sprint_query: &str,
    ) -> Option<SprintProgressData> {
        let conn = self.0.writer.lock().ok()?;
        let sprint_row: Option<(String, String)> = if sprint_query.eq_ignore_ascii_case("active") {
            conn.query_row(
                "SELECT id, name FROM sprints WHERE project_id = ?1 AND is_active = 1 LIMIT 1",
                rusqlite::params![project_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .ok()
        } else {
            conn.query_row(
                "SELECT id, name FROM sprints WHERE project_id = ?1 AND (id = ?2 OR name = ?2) LIMIT 1",
                rusqlite::params![project_id, sprint_query],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .ok()
        };

        let (s_id, s_name) = sprint_row?;
        let counts: Option<(i64, i64)> = conn
            .query_row(
                "SELECT COUNT(id), SUM(CASE WHEN completed_at IS NOT NULL THEN 1 ELSE 0 END) FROM tasks WHERE sprint_id = ?1",
                rusqlite::params![s_id],
                |r| Ok((r.get(0)?, r.get::<_, Option<i64>>(1)?.unwrap_or(0))),
            )
            .ok();

        let (total_tasks, completed_tasks) = counts.unwrap_or((0, 0));
        Some(SprintProgressData {
            sprint_name: s_name,
            total_tasks,
            completed_tasks,
        })
    }

    fn get_daily_completed(
        &self,
        project_id: &str,
        days: i32,
        group: Option<&str>,
    ) -> Vec<DailyCompletedPoint> {
        crate::db::stats::get_daily_completed(self.0, project_id, days, group)
            .unwrap_or_default()
            .into_iter()
            .map(|s| DailyCompletedPoint {
                date: s.date,
                completed: s.completed,
            })
            .collect()
    }

    fn get_column_distribution(&self, project_id: &str) -> Vec<ColumnDistributionPoint> {
        crate::db::stats::get_column_distribution(self.0, project_id)
            .unwrap_or_default()
            .into_iter()
            .map(|c| ColumnDistributionPoint {
                column_id: c.column_id,
                column_name: c.column_name,
                count: c.count,
            })
            .collect()
    }

    fn get_burndown(
        &self,
        project_id: &str,
        sprint_query: Option<&str>,
    ) -> Option<BurndownSeriesData> {
        let mut resolved_name = None;
        let target_sprint_id = if let Some(sp) = sprint_query {
            if sp.eq_ignore_ascii_case("active") {
                None
            } else {
                let conn = self.0.writer.lock().ok();
                if let Some(c) = conn {
                    c.query_row(
                        "SELECT id, name FROM sprints WHERE project_id = ?1 AND (id = ?2 OR name = ?2) LIMIT 1",
                        rusqlite::params![project_id, sp],
                        |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
                    )
                    .ok()
                    .map(|(id, name)| {
                        resolved_name = Some(name);
                        id
                    })
                } else {
                    None
                }
            }
        } else {
            None
        };

        let points =
            crate::db::stats::get_burndown_data(self.0, project_id, target_sprint_id.as_deref())
                .ok()?;

        Some(BurndownSeriesData {
            sprint_name: resolved_name,
            points: points
                .into_iter()
                .map(|p| BurndownPointData {
                    date: p.date,
                    remaining: p.remaining,
                    ideal: p.ideal,
                })
                .collect(),
        })
    }

    fn get_velocity(&self, project_id: &str, limit: i32) -> Vec<VelocityPointData> {
        crate::db::stats::get_velocity_data(self.0, project_id, limit)
            .unwrap_or_default()
            .into_iter()
            .map(|s| VelocityPointData {
                sprint_name: s.sprint_name,
                velocity: s.velocity,
            })
            .collect()
    }

    fn query_task_list(&self, query: &TaskListQuery<'_>) -> Vec<TaskListItemData> {
        self.query_task_list_ext(query, &TaskWidgetOptions::default())
    }

    fn query_task_list_ext(
        &self,
        query: &TaskListQuery<'_>,
        opts: &TaskWidgetOptions<'_>,
    ) -> Vec<TaskListItemData> {
        self.0
            .read(|conn| {
                let mut sql = String::from(
                    "SELECT
                        t.id,
                        t.short_id,
                        t.title,
                        COALESCE(t.priority, 'none'),
                        t.due_date,
                        CASE WHEN (t.completed_at IS NOT NULL OR COALESCE(c.is_done, 0) = 1) THEN 1 ELSE 0 END AS is_done,
                        COALESCE(t.is_active, 0),
                        COALESCE(c.name, 'Brak kolumny'),
                        COALESCE(c.color, '#6366f1')
                     FROM tasks t
                     LEFT JOIN kanban_columns c ON t.column_id = c.id
                     WHERE 1 = 1",
                );
                let mut sql_params: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

                if let Some(pid) = query.project_id {
                    sql.push_str(" AND t.project_id = ?");
                    sql_params.push(Box::new(pid.to_string()));
                }

                if let Some(sp) = opts.sprint.map(str::trim).filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all")) {
                    if sp.eq_ignore_ascii_case("active") {
                        sql.push_str(
                            " AND EXISTS (
                                SELECT 1 FROM sprints s
                                WHERE s.id = t.sprint_id AND s.is_active = 1
                                  AND (t.project_id = s.project_id)
                            )",
                        );
                    } else {
                        sql.push_str(
                            " AND EXISTS (
                                SELECT 1 FROM sprints s
                                WHERE s.id = t.sprint_id
                                  AND (s.id = ? OR LOWER(s.name) = LOWER(?))
                            )",
                        );
                        sql_params.push(Box::new(sp.to_string()));
                        sql_params.push(Box::new(sp.to_string()));
                    }
                }

                match query.filter {
                    "incomplete" => {
                        sql.push_str(
                            " AND (t.completed_at IS NULL AND COALESCE(c.is_done, 0) = 0)",
                        );
                    }
                    "completed" => {
                        sql.push_str(
                            " AND (t.completed_at IS NOT NULL OR COALESCE(c.is_done, 0) = 1)",
                        );
                    }
                    "overdue" => {
                        sql.push_str(
                            " AND (t.completed_at IS NULL AND COALESCE(c.is_done, 0) = 0) \
                              AND t.due_date IS NOT NULL AND trim(t.due_date) != '' \
                              AND substr(t.due_date, 1, 10) < ?",
                        );
                        sql_params.push(Box::new(query.today.to_string()));
                    }
                    _ => {}
                }

                if let Some(prio) = query.priority {
                    sql.push_str(" AND LOWER(COALESCE(t.priority, 'none')) = ?");
                    sql_params.push(Box::new(prio.to_string()));
                }

                if let Some(grp) = query.group {
                    sql.push_str(
                        " AND EXISTS (
                            SELECT 1 FROM task_group_members tgm
                            JOIN task_groups tg ON tg.id = tgm.group_id
                            WHERE tgm.task_id = t.id AND (LOWER(tg.slug) = LOWER(?) OR LOWER(tg.name) = LOWER(?))
                        )",
                    );
                    sql_params.push(Box::new(grp.to_string()));
                    sql_params.push(Box::new(grp.to_string()));
                }

                let order_clause = match opts.sort {
                    Some("due_date") => {
                        " ORDER BY is_done ASC,
                            CASE WHEN t.due_date IS NULL OR trim(t.due_date) = '' THEN 1 ELSE 0 END ASC,
                            t.due_date ASC,
                            CASE LOWER(COALESCE(t.priority, 'none'))
                                WHEN 'critical' THEN 0
                                WHEN 'high' THEN 1
                                WHEN 'medium' THEN 2
                                WHEN 'low' THEN 3
                                ELSE 4
                            END ASC,
                            t.sort_order ASC,
                            t.created_at DESC"
                    }
                    _ => {
                        " ORDER BY is_done ASC,
                            CASE LOWER(COALESCE(t.priority, 'none'))
                                WHEN 'critical' THEN 0
                                WHEN 'high' THEN 1
                                WHEN 'medium' THEN 2
                                WHEN 'low' THEN 3
                                ELSE 4
                            END ASC,
                            CASE WHEN t.due_date IS NULL OR trim(t.due_date) = '' THEN 1 ELSE 0 END ASC,
                            t.due_date ASC,
                            t.sort_order ASC,
                            t.created_at DESC"
                    }
                };
                sql.push_str(order_clause);
                sql.push_str(" LIMIT ?");
                sql_params.push(Box::new(query.limit as i64));

                let param_refs: Vec<&dyn rusqlite::ToSql> =
                    sql_params.iter().map(|p| p.as_ref()).collect();
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map(param_refs.as_slice(), |row| {
                    let id: String = row.get(0)?;
                    let raw_short: Option<String> = row.get(1)?;
                    let short_id = format_short_id(&id, raw_short.as_deref());
                    Ok(TaskListItemData {
                        id,
                        short_id,
                        title: row.get(2)?,
                        priority: row.get(3)?,
                        due_date: row.get(4)?,
                        is_done: row.get::<_, i32>(5)? == 1,
                        is_active: row.get::<_, i32>(6)? == 1,
                        column_name: row.get(7)?,
                        column_color: row.get(8)?,
                    })
                })?;

                let mut out = Vec::new();
                for item in rows {
                    out.push(item?);
                }
                Ok(out)
            })
            .unwrap_or_default()
    }

    fn query_kanban_board(
        &self,
        project_id: &str,
        group: Option<&str>,
        limit: usize,
    ) -> Vec<KanbanColumnPreviewData> {
        self.query_kanban_board_ext(project_id, group, limit, &TaskWidgetOptions::default())
    }

    fn query_kanban_board_ext(
        &self,
        project_id: &str,
        group: Option<&str>,
        limit: usize,
        opts: &TaskWidgetOptions<'_>,
    ) -> Vec<KanbanColumnPreviewData> {
        self.0
            .read(|conn| {
                let mut col_stmt = conn.prepare(
                    "SELECT id, name, COALESCE(color, '#6366f1'), COALESCE(is_done, 0)
                     FROM kanban_columns
                     WHERE project_id = ?1
                     ORDER BY sort_order ASC, created_at ASC",
                )?;
                let col_rows = col_stmt.query_map(rusqlite::params![project_id], |row| {
                    Ok(KanbanColumnPreviewData {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        color: row.get(2)?,
                        is_done: row.get::<_, i32>(3)? == 1,
                        total_count: 0,
                        cards: Vec::new(),
                    })
                })?;

                let mut cols = Vec::new();
                for col in col_rows {
                    cols.push(col?);
                }
                if cols.is_empty() {
                    return Ok(cols);
                }

                let mut task_sql = String::from(
                    "SELECT
                        t.id,
                        t.short_id,
                        t.column_id,
                        t.title,
                        COALESCE(t.priority, 'none'),
                        t.due_date,
                        COALESCE(t.is_active, 0),
                        CASE WHEN (t.completed_at IS NOT NULL OR COALESCE(c.is_done, 0) = 1) THEN 1 ELSE 0 END
                     FROM tasks t
                     LEFT JOIN kanban_columns c ON t.column_id = c.id
                     WHERE t.project_id = ?",
                );
                let mut sql_params: Vec<Box<dyn rusqlite::ToSql>> =
                    vec![Box::new(project_id.to_string())];

                if let Some(sp) = opts.sprint.map(str::trim).filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all")) {
                    if sp.eq_ignore_ascii_case("active") {
                        task_sql.push_str(
                            " AND EXISTS (
                                SELECT 1 FROM sprints s
                                WHERE s.id = t.sprint_id AND s.is_active = 1
                                  AND s.project_id = t.project_id
                            )",
                        );
                    } else {
                        task_sql.push_str(
                            " AND EXISTS (
                                SELECT 1 FROM sprints s
                                WHERE s.id = t.sprint_id
                                  AND (s.id = ? OR LOWER(s.name) = LOWER(?))
                            )",
                        );
                        sql_params.push(Box::new(sp.to_string()));
                        sql_params.push(Box::new(sp.to_string()));
                    }
                }

                if let Some(grp) = group {
                    task_sql.push_str(
                        " AND EXISTS (
                            SELECT 1 FROM task_group_members tgm
                            JOIN task_groups tg ON tg.id = tgm.group_id
                            WHERE tgm.task_id = t.id AND (LOWER(tg.slug) = LOWER(?) OR LOWER(tg.name) = LOWER(?))
                        )",
                    );
                    sql_params.push(Box::new(grp.to_string()));
                    sql_params.push(Box::new(grp.to_string()));
                }

                let order_clause = match opts.sort {
                    Some("priority") => {
                        " ORDER BY
                            CASE LOWER(COALESCE(t.priority, 'none'))
                                WHEN 'critical' THEN 0
                                WHEN 'high' THEN 1
                                WHEN 'medium' THEN 2
                                WHEN 'low' THEN 3
                                ELSE 4
                            END ASC,
                            CASE WHEN t.due_date IS NULL OR trim(t.due_date) = '' THEN 1 ELSE 0 END ASC,
                            t.due_date ASC,
                            t.sort_order ASC,
                            t.created_at DESC"
                    }
                    Some("due_date") => {
                        " ORDER BY
                            CASE WHEN t.due_date IS NULL OR trim(t.due_date) = '' THEN 1 ELSE 0 END ASC,
                            t.due_date ASC,
                            CASE LOWER(COALESCE(t.priority, 'none'))
                                WHEN 'critical' THEN 0
                                WHEN 'high' THEN 1
                                WHEN 'medium' THEN 2
                                WHEN 'low' THEN 3
                                ELSE 4
                            END ASC,
                            t.sort_order ASC,
                            t.created_at DESC"
                    }
                    _ => " ORDER BY t.sort_order ASC, t.created_at DESC",
                };
                task_sql.push_str(order_clause);

                let param_refs: Vec<&dyn rusqlite::ToSql> =
                    sql_params.iter().map(|p| p.as_ref()).collect();
                let mut task_stmt = conn.prepare(&task_sql)?;
                let task_rows = task_stmt.query_map(param_refs.as_slice(), |row| {
                    let id: String = row.get(0)?;
                    let raw_short: Option<String> = row.get(1)?;
                    let short_id = format_short_id(&id, raw_short.as_deref());
                    Ok(KanbanCardPreviewData {
                        id,
                        short_id,
                        column_id: row.get(2)?,
                        title: row.get(3)?,
                        priority: row.get(4)?,
                        due_date: row.get(5)?,
                        is_active: row.get::<_, i32>(6)? == 1,
                        is_done: row.get::<_, i32>(7)? == 1,
                    })
                })?;

                let mut by_col: HashMap<String, Vec<KanbanCardPreviewData>> = HashMap::new();
                for t in task_rows {
                    let card = t?;
                    by_col.entry(card.column_id.clone()).or_default().push(card);
                }

                for col in &mut cols {
                    if let Some(mut list) = by_col.remove(&col.id) {
                        col.total_count = list.len();
                        list.truncate(limit);
                        col.cards = list;
                    }
                }

                Ok(cols)
            })
            .unwrap_or_default()
    }

    fn get_calendar_event(&self, query: &str) -> Option<CalendarEventData> {
        crate::db::calendar::get_calendar_event(self.0, query)
            .ok()
            .flatten()
            .map(map_calendar_event)
    }

    fn list_calendar_events(
        &self,
        start_day: &str,
        end_day: &str,
        project_id: Option<&str>,
    ) -> Vec<CalendarEventData> {
        crate::db::calendar::list_calendar_events(
            self.0,
            Some(start_day),
            Some(end_day),
            project_id,
        )
        .unwrap_or_default()
        .into_iter()
        .map(map_calendar_event)
        .collect()
    }
}

fn map_calendar_event(ev: crate::db::models::CalendarEvent) -> CalendarEventData {
    CalendarEventData {
        id: ev.id,
        short_id: ev.short_id,
        title: ev.title,
        description: ev.description,
        event_date: ev.event_date,
        end_date: ev.end_date,
        color: ev.color,
        all_day: ev.all_day,
        location: ev.location,
    }
}

pub fn render_with_db(node: &AstNode, db: Option<&Database>, project_id: Option<&str>) -> String {
    let provider = db.map(DbNvtLiveDataProvider);
    Renderer::render_with_provider(
        node,
        provider.as_ref().map(|p| p as &dyn NvtLiveDataProvider),
        project_id,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nvt_parser::{lexer::Lexer, parser::Parser};

    #[test]
    fn test_live_event_and_calendar_widget_with_db() {
        let db = Database::new_in_memory().unwrap();
        let created = crate::db::calendar::create_calendar_event(
            &db,
            crate::db::models::CalendarEvent {
                id: "ev-nvt-001".to_string(),
                short_id: Some("ev01".to_string()),
                project_id: None,
                title: "Obrona Projektu".to_string(),
                description: "Prezentacja końcowa".to_string(),
                event_date: "2026-11-15T10:00".to_string(),
                end_date: Some("2026-11-15T11:30".to_string()),
                event_type: "exam".to_string(),
                color: "#fbbf24".to_string(),
                all_day: false,
                location: "Sala A1".to_string(),
                created_at: String::new(),
                updated_at: String::new(),
            },
        )
        .unwrap();

        let src = format!(
            "Spotkanie: @event{{{}}} oraz całość:\ncalendar{{from=\"2026-11-01\", to=\"2026-11-30\", project=\"all\"}}",
            created.short_id.unwrap()
        );
        let mut lexer = Lexer::new(&src);
        let ast = Parser::parse(lexer.tokenize());
        let html = render_with_db(&ast, Some(&db), None);

        assert!(html.contains("nvt-event-chip"));
        assert!(html.contains("Obrona Projektu"));
        assert!(html.contains("10:00–11:30"));
        assert!(html.contains("Sala A1"));
        assert!(html.contains("nvt-widget-calendar"));
        assert!(html.contains("@ev01"));
    }

    fn seed_widget_test_db() -> Database {
        let db = Database::new_in_memory().unwrap();
        db.write(|conn| {
            conn.execute(
                "INSERT INTO projects (id, name, color, created_at, updated_at)
                 VALUES ('proj-nvt', 'Noven Test', '#6366f1', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z')",
                [],
            )?;
            conn.execute(
                "INSERT INTO kanban_columns (id, project_id, name, color, sort_order, is_done, is_start, created_at)
                 VALUES
                    ('col-backlog', 'proj-nvt', 'Backlog', '#64748b', 0, 0, 1, '2026-10-01'),
                    ('col-wip', 'proj-nvt', 'W toku', '#f59e0b', 1, 0, 0, '2026-10-01'),
                    ('col-done', 'proj-nvt', 'Ukończone', '#22c55e', 2, 1, 0, '2026-10-01')",
                [],
            )?;
            conn.execute(
                "INSERT INTO tasks (id, short_id, project_id, column_id, title, priority, sort_order, created_at, updated_at, completed_at, due_date, is_active)
                 VALUES
                    ('task-1', 't101', 'proj-nvt', 'col-backlog', 'Naprawić <script>alert(1)</script>', 'critical', 0, '2026-10-01', '2026-10-01', NULL, '2020-01-15', 0),
                    ('task-2', 't102', 'proj-nvt', 'col-wip', 'Dodać indeksy SQLite', 'high', 1, '2026-10-02', '2026-10-02', NULL, '2099-12-31', 1),
                    ('task-3', 't103', 'proj-nvt', 'col-backlog', 'Sprawdzić logi MCP', 'medium', 2, '2026-10-03', '2026-10-03', NULL, NULL, 0),
                    ('task-4', 't104', 'proj-nvt', 'col-backlog', 'Porządki CSS', 'low', 3, '2026-10-04', '2026-10-04', NULL, NULL, 0),
                    ('task-5', 't105', 'proj-nvt', 'col-done', 'Zainicjować projekt', 'medium', 0, '2026-10-01', '2026-10-05', '2026-10-05T12:00:00Z', '2026-10-04', 0)",
                [],
            )?;
            Ok(())
        })
        .unwrap();
        db
    }

    #[test]
    fn test_task_list_widget_filters_and_html_with_db() {
        let db = seed_widget_test_db();

        // 1. Default filter=incomplete
        let mut lexer = Lexer::new("task_list{}");
        let ast = Parser::parse(lexer.tokenize());
        let html_inc = render_with_db(&ast, Some(&db), Some("proj-nvt"));

        assert!(html_inc.contains("nvt-widget-task-list"));
        assert!(html_inc.contains("lucide-nvt-icon"));
        assert!(html_inc.contains("#t101"));
        assert!(html_inc.contains("#t102"));
        assert!(!html_inc.contains("#t105"));
        assert!(html_inc.contains("Naprawić &lt;script&gt;alert(1)&lt;/script&gt;"));
        assert!(!html_inc.contains("<script>alert(1)</script>"));
        assert!(html_inc.contains("nvt-prio-critical"));
        assert!(html_inc.contains("is-overdue"));
        assert!(html_inc.contains("Backlog"));
        assert!(html_inc.contains("W toku"));
        assert!(html_inc.contains("nvt-task-check"));

        // 2. filter=completed with custom title
        let mut lexer_done = Lexer::new("task_list{filter=completed, title=\"Zamknięte\"}");
        let ast_done = Parser::parse(lexer_done.tokenize());
        let html_done = render_with_db(&ast_done, Some(&db), Some("proj-nvt"));

        assert!(html_done.contains("Zamknięte"));
        assert!(html_done.contains("#t105"));
        assert!(html_done.contains("is-checked"));
        assert!(!html_done.contains("#t101"));

        // 3. filter=overdue
        let mut lexer_ov = Lexer::new("task_list{filter=overdue}");
        let ast_ov = Parser::parse(lexer_ov.tokenize());
        let html_ov = render_with_db(&ast_ov, Some(&db), Some("proj-nvt"));

        assert!(html_ov.contains("#t101"));
        assert!(!html_ov.contains("#t102"));
        assert!(!html_ov.contains("#t105"));

        // 4. filter=all + priority=high + limit=1
        let mut lexer_prio = Lexer::new("task_list{filter=all, priority=high, limit=1}");
        let ast_prio = Parser::parse(lexer_prio.tokenize());
        let html_prio = render_with_db(&ast_prio, Some(&db), Some("proj-nvt"));

        assert!(html_prio.contains("#t102"));
        assert!(!html_prio.contains("#t101"));
        assert!(!html_prio.contains("#t103"));
    }

    #[test]
    fn test_kanban_widget_with_db_columns_counts_and_compact() {
        let db = seed_widget_test_db();

        let mut lexer = Lexer::new("kanban{limit=2, compact=true, title=\"Sprint Board\"}");
        let ast = Parser::parse(lexer.tokenize());
        let html = render_with_db(&ast, Some(&db), Some("proj-nvt"));

        assert!(html.contains("nvt-widget-kanban-embed is-compact"));
        assert!(html.contains("data-compact=\"true\""));
        assert!(html.contains("Sprint Board"));
        assert!(html.contains("lucide-nvt-icon"));
        assert!(!html.contains("📌"));

        // Column ordering by sort_order
        let pos_backlog = html.find("Backlog").expect("Backlog column missing");
        let pos_wip = html.find("W toku").expect("W toku column missing");
        let pos_done = html.find("Ukończone").expect("Ukończone column missing");
        assert!(pos_backlog < pos_wip && pos_wip < pos_done);

        // Backlog has 3 tasks total, limit=2 renders 2 + "+1 więcej"
        assert!(html.contains("<span class=\"nvt-col-badge\">3</span>"));
        assert!(html.contains("+1 więcej"));
        assert!(html.contains("#t101"));
        assert!(html.contains("#t102"));
        assert!(html.contains("#t103"));
        assert!(!html.contains("#t104")); // truncated by limit=2 in Backlog
        assert!(html.contains("#t105"));
        assert!(html.contains("nvt-prio-accent-critical"));
        assert!(html.contains("nvt-kanban-card"));
        assert!(html.contains("is-done"));
    }

    #[test]
    fn test_task_list_and_kanban_sprint_active_filter_with_db() {
        let db = seed_widget_test_db();
        db.write(|conn| {
            conn.execute(
                "INSERT INTO sprints (id, project_id, name, goal, start_date, end_date, is_active, is_completed, created_at)
                 VALUES
                    ('sp-active', 'proj-nvt', 'Sprint Active', 'Ship', '2026-10-01', '2026-10-14', 1, 0, '2026-10-01'),
                    ('sp-old', 'proj-nvt', 'Sprint Old', 'Done', '2026-09-01', '2026-09-14', 0, 1, '2026-09-01')",
                [],
            )?;
            conn.execute("UPDATE tasks SET sprint_id = 'sp-active' WHERE id = 'task-2'", [])?;
            conn.execute("UPDATE tasks SET sprint_id = 'sp-old' WHERE id = 'task-1'", [])?;
            Ok(())
        })
        .unwrap();

        let mut lexer = Lexer::new("task_list{sprint=active, sort=due_date}");
        let ast = Parser::parse(lexer.tokenize());
        let html = render_with_db(&ast, Some(&db), Some("proj-nvt"));

        assert!(html.contains("#t102"));
        assert!(!html.contains("#t101"));
        assert!(!html.contains("#t103"));
        assert!(html.contains("data-sprint=\"active\""));
        assert!(html.contains("data-sort=\"due_date\""));
        assert!(html.contains("data-nvt-action=\"toggle-task\""));
        assert!(html.contains("data-nvt-action=\"open-task\""));

        let mut lexer_k = Lexer::new("kanban{sprint=active, sort=priority}");
        let ast_k = Parser::parse(lexer_k.tokenize());
        let html_k = render_with_db(&ast_k, Some(&db), Some("proj-nvt"));

        assert!(html_k.contains("#t102"));
        assert!(!html_k.contains("#t101"));
        assert!(html_k.contains("data-sprint=\"active\""));
        assert!(html_k.contains("data-sort=\"priority\""));
    }
}

use chrono::{Duration, NaiveDate};
use noven_core::{OfflineDbReader, ProjectContext};
use noven_nvt_core::renderer::format_short_id;
use noven_nvt_core::{
    AstNode, BurndownPointData, BurndownSeriesData, ColumnDistributionPoint, DailyCompletedPoint,
    KanbanCardPreviewData, KanbanColumnPreviewData, Lexer, NvtLiveDataProvider, Parser, Renderer,
    SprintProgressData, TaskListItemData, TaskListQuery, VelocityPointData,
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::time::Instant;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct NvtPreviewResult {
    pub html: String,
    pub node_count: usize,
    pub directive_count: usize,
    pub task_count: usize,
    pub parse_ms: f64,
}

pub fn collect_ast_metrics(
    node: &AstNode,
    node_count: &mut usize,
    directive_count: &mut usize,
    task_count: &mut usize,
) {
    *node_count += 1;
    match node {
        AstNode::Document(children)
        | AstNode::Paragraph(children)
        | AstNode::List(children)
        | AstNode::ListItem(children)
        | AstNode::EnumList(children)
        | AstNode::Bold(children)
        | AstNode::Italic(children)
        | AstNode::Strikethrough(children)
        | AstNode::Underline(children) => {
            for child in children {
                collect_ast_metrics(child, node_count, directive_count, task_count);
            }
        }
        AstNode::Heading { content, .. }
        | AstNode::EnumItem(_, content)
        | AstNode::SizePlus(_, content)
        | AstNode::SizeMinus(_, content)
        | AstNode::ColoredText { content, .. }
        | AstNode::TextAlign { content, .. } => {
            for child in content {
                collect_ast_metrics(child, node_count, directive_count, task_count);
            }
        }
        AstNode::Checkbox { content, .. } => {
            *task_count += 1;
            for child in content {
                collect_ast_metrics(child, node_count, directive_count, task_count);
            }
        }
        AstNode::Callout { content, .. } => {
            *directive_count += 1;
            for child in content {
                collect_ast_metrics(child, node_count, directive_count, task_count);
            }
        }
        AstNode::LiveWidget { .. } => {
            *directive_count += 1;
        }
        AstNode::Table { rows, .. } => {
            for row in rows {
                for cell in row {
                    for child in &cell.content {
                        collect_ast_metrics(child, node_count, directive_count, task_count);
                    }
                }
            }
        }
        AstNode::HorizontalRule(_)
        | AstNode::VerticalRule(_)
        | AstNode::CodeBlock(_, _)
        | AstNode::LiveEvent(_)
        | AstNode::PointLink(_)
        | AstNode::RawBlock(_)
        | AstNode::ModuleHeader(_)
        | AstNode::FontBase(_)
        | AstNode::Text(_)
        | AstNode::LineBreak
        | AstNode::InlineCode(_)
        | AstNode::MermaidBlock(_) => {}
    }
}

pub struct IdeLiveDataProvider {
    cached_context: Option<ProjectContext>,
    db_path: Option<PathBuf>,
}

impl IdeLiveDataProvider {
    pub fn new(cached_context: Option<ProjectContext>) -> Self {
        Self {
            cached_context,
            db_path: None,
        }
    }

    pub fn with_db_path(cached_context: Option<ProjectContext>, db_path: Option<PathBuf>) -> Self {
        Self {
            cached_context,
            db_path,
        }
    }

    /// Opens a transient read-only SQLite reader, executes `f`, and closes the handle immediately
    /// so Windows `data.db` / `data.db.bak` rotation is never blocked.
    fn with_ro_db<T, F>(&self, f: F) -> Option<T>
    where
        F: FnOnce(&OfflineDbReader) -> T,
    {
        let reader = match &self.db_path {
            Some(path) => OfflineDbReader::open_at(path).ok()?,
            None => OfflineDbReader::open_default().ok()?,
        };
        let result = f(&reader);
        let _ = reader.close();
        Some(result)
    }

    fn context_for(&self, project_id: &str) -> Option<&ProjectContext> {
        self.cached_context
            .as_ref()
            .filter(|ctx| ctx.project.id == project_id)
    }

    fn priority_rank(priority: &str) -> u8 {
        match priority.trim().to_ascii_lowercase().as_str() {
            "critical" => 0,
            "high" => 1,
            "medium" => 2,
            "low" => 3,
            _ => 4,
        }
    }
}

impl NvtLiveDataProvider for IdeLiveDataProvider {
    fn get_sprint_progress(
        &self,
        project_id: &str,
        sprint_query: &str,
    ) -> Option<SprintProgressData> {
        if let Some(res) = self.with_ro_db(|reader| {
            let sprint = reader.get_active_sprint(project_id).ok().flatten()?;
            let matches = sprint_query.eq_ignore_ascii_case("active")
                || sprint.id == sprint_query
                || sprint.name.eq_ignore_ascii_case(sprint_query);
            if !matches {
                return None;
            }
            let tasks = reader.list_tasks(project_id).ok()?;
            let sprint_tasks: Vec<_> = tasks
                .into_iter()
                .filter(|t| t.sprint_id.as_deref() == Some(sprint.id.as_str()))
                .collect();
            let total_tasks = sprint_tasks.len() as i64;
            let completed_tasks = sprint_tasks
                .iter()
                .filter(|t| t.completed_at.is_some())
                .count() as i64;
            Some(SprintProgressData {
                sprint_name: sprint.name,
                total_tasks,
                completed_tasks,
            })
        }) {
            if res.is_some() {
                return res;
            }
        }

        let ctx = self.context_for(project_id)?;
        let sprint = ctx.active_sprint.as_ref()?;
        let matches = sprint_query.eq_ignore_ascii_case("active")
            || sprint.id == sprint_query
            || sprint.name.eq_ignore_ascii_case(sprint_query);
        if !matches {
            return None;
        }
        Some(SprintProgressData {
            sprint_name: sprint.name.clone(),
            total_tasks: ctx.tasks_summary.total as i64,
            completed_tasks: ctx.tasks_summary.done as i64,
        })
    }

    fn get_daily_completed(
        &self,
        project_id: &str,
        days: i32,
        _group: Option<&str>,
    ) -> Vec<DailyCompletedPoint> {
        let cutoff = (chrono::Local::now().naive_local().date()
            - Duration::days(days.max(1) as i64))
        .format("%Y-%m-%d")
        .to_string();

        if let Some(points) = self.with_ro_db(|reader| {
            let tasks = reader.list_tasks(project_id).unwrap_or_default();
            let mut counts: BTreeMap<String, i32> = BTreeMap::new();
            for task in tasks {
                if let Some(ref comp) = task.completed_at {
                    let day = comp.get(..10).unwrap_or(comp.as_str()).to_string();
                    if day >= cutoff {
                        *counts.entry(day).or_insert(0) += 1;
                    }
                }
            }
            counts
                .into_iter()
                .map(|(date, completed)| DailyCompletedPoint { date, completed })
                .collect::<Vec<_>>()
        }) {
            return points;
        }

        let Some(ctx) = self.context_for(project_id) else {
            return Vec::new();
        };
        let mut counts: BTreeMap<String, i32> = BTreeMap::new();
        for task in ctx.tasks_summary.by_id.values() {
            if let Some(ref comp) = task.completed_at {
                let day = comp.get(..10).unwrap_or(comp.as_str()).to_string();
                if day >= cutoff {
                    *counts.entry(day).or_insert(0) += 1;
                }
            }
        }
        counts
            .into_iter()
            .map(|(date, completed)| DailyCompletedPoint { date, completed })
            .collect()
    }

    fn get_column_distribution(&self, project_id: &str) -> Vec<ColumnDistributionPoint> {
        if let Some(ctx) = self.context_for(project_id) {
            if !ctx.columns.is_empty() {
                return ctx
                    .columns
                    .iter()
                    .map(|c| ColumnDistributionPoint {
                        column_id: c.id.clone(),
                        column_name: c.name.clone(),
                        count: c.tasks_count as i32,
                    })
                    .collect();
            }
        }

        self.with_ro_db(|reader| {
            let cols = reader.list_columns(project_id).unwrap_or_default();
            let tasks = reader.list_tasks(project_id).unwrap_or_default();
            cols.into_iter()
                .map(|c| {
                    let count = tasks.iter().filter(|t| t.column_id == c.id).count() as i32;
                    ColumnDistributionPoint {
                        column_id: c.id,
                        column_name: c.name,
                        count,
                    }
                })
                .collect()
        })
        .unwrap_or_default()
    }

    fn get_burndown(
        &self,
        project_id: &str,
        sprint_query: Option<&str>,
    ) -> Option<BurndownSeriesData> {
        let parse_date = |s: &str| -> Option<NaiveDate> {
            let prefix = s.get(..10).unwrap_or(s);
            NaiveDate::parse_from_str(prefix, "%Y-%m-%d").ok()
        };

        let build_series =
            |sprint_name: Option<String>,
             start_str: &str,
             end_str: &str,
             completed_dates: &[Option<String>]|
             -> Option<BurndownSeriesData> {
                let start_date = parse_date(start_str)?;
                let end_date = parse_date(end_str).unwrap_or(start_date + Duration::days(14));
                let mut dates = Vec::new();
                let mut cur = start_date;
                while cur <= end_date && dates.len() <= 100 {
                    dates.push(cur);
                    cur += Duration::days(1);
                }
                if dates.is_empty() {
                    dates.push(start_date);
                }
                let total = completed_dates.len() as i32;
                let days_count = dates.len();
                let points = dates
                    .iter()
                    .enumerate()
                    .map(|(i, d)| {
                        let date_str = d.format("%Y-%m-%d").to_string();
                        let ideal = if days_count > 1 {
                            total as f64 * (1.0 - (i as f64 / (days_count - 1) as f64))
                        } else {
                            0.0
                        };
                        let done_by_day = completed_dates
                            .iter()
                            .filter(|opt| {
                                opt.as_deref().is_some_and(|c| {
                                    let day = c.get(..10).unwrap_or(c);
                                    day <= date_str.as_str()
                                })
                            })
                            .count() as i32;
                        BurndownPointData {
                            date: date_str,
                            remaining: (total - done_by_day).max(0),
                            ideal: (ideal * 100.0).round() / 100.0,
                        }
                    })
                    .collect();
                Some(BurndownSeriesData {
                    sprint_name,
                    points,
                })
            };

        if let Some(res) = self.with_ro_db(|reader| {
            let sprint = reader.get_active_sprint(project_id).ok().flatten()?;
            if let Some(q) = sprint_query {
                if !q.eq_ignore_ascii_case("active")
                    && sprint.id != q
                    && !sprint.name.eq_ignore_ascii_case(q)
                {
                    return None;
                }
            }
            let tasks = reader.list_tasks(project_id).ok()?;
            let completed_dates: Vec<Option<String>> = tasks
                .into_iter()
                .filter(|t| t.sprint_id.as_deref() == Some(sprint.id.as_str()))
                .map(|t| t.completed_at)
                .collect();
            build_series(
                Some(sprint.name),
                &sprint.start_date,
                &sprint.end_date,
                &completed_dates,
            )
        }) {
            if res.is_some() {
                return res;
            }
        }

        let ctx = self.context_for(project_id)?;
        let sprint = ctx.active_sprint.as_ref()?;
        let completed_dates: Vec<Option<String>> = ctx
            .tasks_summary
            .by_id
            .values()
            .map(|t| t.completed_at.clone())
            .collect();
        build_series(
            Some(sprint.name.clone()),
            &sprint.start_date,
            &sprint.end_date,
            &completed_dates,
        )
    }

    fn get_velocity(&self, project_id: &str, limit: i32) -> Vec<VelocityPointData> {
        if limit <= 0 {
            return Vec::new();
        }
        if let Some(ctx) = self.context_for(project_id) {
            if let Some(ref sprint) = ctx.active_sprint {
                if let Some(v) = sprint.velocity {
                    return vec![VelocityPointData {
                        sprint_name: sprint.name.clone(),
                        velocity: v,
                    }];
                }
            }
        }

        self.with_ro_db(|reader| {
            reader
                .get_active_sprint(project_id)
                .ok()
                .flatten()
                .and_then(|s| {
                    s.velocity.map(|v| {
                        vec![VelocityPointData {
                            sprint_name: s.name,
                            velocity: v,
                        }]
                    })
                })
                .unwrap_or_default()
        })
        .unwrap_or_default()
    }

    fn query_task_list(&self, query: &TaskListQuery<'_>) -> Vec<TaskListItemData> {
        if let Some(items) = self.with_ro_db(|reader| {
            let pids: Vec<String> = match query.project_id {
                Some(pid) => vec![pid.to_string()],
                None => reader
                    .list_projects()
                    .unwrap_or_default()
                    .into_iter()
                    .map(|p| p.id)
                    .collect(),
            };

            let mut collected: Vec<(i32, String, TaskListItemData)> = Vec::new();
            for pid in pids {
                let cols = reader.list_columns(&pid).unwrap_or_default();
                let col_map: HashMap<String, (String, String, bool)> = cols
                    .into_iter()
                    .map(|c| (c.id, (c.name, c.color, c.is_done)))
                    .collect();

                for task in reader.list_tasks(&pid).unwrap_or_default() {
                    let (col_name, col_color, col_is_done) = col_map
                        .get(&task.column_id)
                        .cloned()
                        .unwrap_or_else(|| ("Brak kolumny".to_string(), "#6366f1".to_string(), false));
                    let is_done = task.completed_at.is_some() || col_is_done;

                    match query.filter {
                        "incomplete" if is_done => continue,
                        "completed" if !is_done => continue,
                        "overdue" => {
                            let overdue = !is_done
                                && task.due_date.as_deref().is_some_and(|d| {
                                    let trimmed = d.trim();
                                    !trimmed.is_empty()
                                        && trimmed.get(..10).unwrap_or(trimmed) < query.today
                                });
                            if !overdue {
                                continue;
                            }
                        }
                        _ => {}
                    }

                    if let Some(prio_filter) = query.priority {
                        if !task.priority.as_str().eq_ignore_ascii_case(prio_filter) {
                            continue;
                        }
                    }

                    let short_id = format_short_id(&task.id, task.short_id.as_deref());
                    let item = TaskListItemData {
                        id: task.id,
                        short_id,
                        title: task.title,
                        priority: task.priority.as_str().to_string(),
                        due_date: task.due_date,
                        is_done,
                        is_active: task.is_active,
                        column_name: col_name,
                        column_color: col_color,
                    };
                    collected.push((task.sort_order, task.created_at, item));
                }
            }

            collected.sort_by(|a, b| {
                a.2.is_done
                    .cmp(&b.2.is_done)
                    .then_with(|| {
                        Self::priority_rank(&a.2.priority).cmp(&Self::priority_rank(&b.2.priority))
                    })
                    .then_with(|| {
                        let a_missing = a.2.due_date.as_deref().map_or(true, |d| d.trim().is_empty());
                        let b_missing = b.2.due_date.as_deref().map_or(true, |d| d.trim().is_empty());
                        a_missing.cmp(&b_missing)
                    })
                    .then_with(|| a.2.due_date.cmp(&b.2.due_date))
                    .then_with(|| a.0.cmp(&b.0))
                    .then_with(|| b.1.cmp(&a.1))
            });

            collected
                .into_iter()
                .take(query.limit)
                .map(|(_, _, item)| item)
                .collect::<Vec<_>>()
        }) {
            return items;
        }

        let Some(ref ctx) = self.cached_context else {
            return Vec::new();
        };
        if let Some(pid) = query.project_id {
            if ctx.project.id != pid {
                return Vec::new();
            }
        }

        let col_map: HashMap<&str, (&str, &str, bool)> = ctx
            .columns
            .iter()
            .map(|c| (c.id.as_str(), (c.name.as_str(), c.color.as_str(), c.is_done)))
            .collect();

        let mut items: Vec<TaskListItemData> = ctx
            .tasks_summary
            .by_id
            .iter()
            .filter_map(|(id, t)| {
                let (col_name, col_color, col_is_done) = col_map
                    .get(t.column_id.as_str())
                    .copied()
                    .unwrap_or((t.column_name.as_str(), "#6366f1", false));
                let is_done = t.completed_at.is_some() || col_is_done;

                match query.filter {
                    "incomplete" if is_done => return None,
                    "completed" if !is_done => return None,
                    "overdue" => return None,
                    _ => {}
                }

                if let Some(prio_filter) = query.priority {
                    if !t.priority.as_str().eq_ignore_ascii_case(prio_filter) {
                        return None;
                    }
                }

                Some(TaskListItemData {
                    id: id.clone(),
                    short_id: format_short_id(id, t.short_id.as_deref()),
                    title: t.title.clone(),
                    priority: t.priority.as_str().to_string(),
                    due_date: None,
                    is_done,
                    is_active: false,
                    column_name: if col_name.is_empty() {
                        t.column_name.clone()
                    } else {
                        col_name.to_string()
                    },
                    column_color: col_color.to_string(),
                })
            })
            .collect();

        items.sort_by(|a, b| {
            a.is_done
                .cmp(&b.is_done)
                .then_with(|| Self::priority_rank(&a.priority).cmp(&Self::priority_rank(&b.priority)))
                .then_with(|| a.title.cmp(&b.title))
        });
        items.truncate(query.limit);
        items
    }

    fn query_kanban_board(
        &self,
        project_id: &str,
        _group: Option<&str>,
        limit: usize,
    ) -> Vec<KanbanColumnPreviewData> {
        if let Some(board) = self.with_ro_db(|reader| {
            let cols = reader.list_columns(project_id).unwrap_or_default();
            if cols.is_empty() {
                return Vec::new();
            }
            let tasks = reader.list_tasks(project_id).unwrap_or_default();
            let done_col_ids: HashMap<String, bool> =
                cols.iter().map(|c| (c.id.clone(), c.is_done)).collect();

            let mut by_col: HashMap<String, Vec<KanbanCardPreviewData>> = HashMap::new();
            for task in tasks {
                let col_done = done_col_ids.get(&task.column_id).copied().unwrap_or(false);
                let is_done = task.completed_at.is_some() || col_done;
                let short_id = format_short_id(&task.id, task.short_id.as_deref());
                by_col
                    .entry(task.column_id.clone())
                    .or_default()
                    .push(KanbanCardPreviewData {
                        id: task.id,
                        short_id,
                        column_id: task.column_id,
                        title: task.title,
                        priority: task.priority.as_str().to_string(),
                        due_date: task.due_date,
                        is_active: task.is_active,
                        is_done,
                    });
            }

            cols.into_iter()
                .map(|c| {
                    let mut cards = by_col.remove(&c.id).unwrap_or_default();
                    let total_count = cards.len();
                    cards.truncate(limit);
                    KanbanColumnPreviewData {
                        id: c.id,
                        name: c.name,
                        color: c.color,
                        is_done: c.is_done,
                        total_count,
                        cards,
                    }
                })
                .collect::<Vec<_>>()
        }) {
            if !board.is_empty() {
                return board;
            }
        }

        let Some(ctx) = self.context_for(project_id) else {
            return Vec::new();
        };
        let done_col_ids: HashMap<&str, bool> = ctx
            .columns
            .iter()
            .map(|c| (c.id.as_str(), c.is_done))
            .collect();

        let mut by_col: HashMap<String, Vec<KanbanCardPreviewData>> = HashMap::new();
        for (id, t) in &ctx.tasks_summary.by_id {
            let col_done = done_col_ids.get(t.column_id.as_str()).copied().unwrap_or(false);
            let is_done = t.completed_at.is_some() || col_done;
            by_col
                .entry(t.column_id.clone())
                .or_default()
                .push(KanbanCardPreviewData {
                    id: id.clone(),
                    short_id: format_short_id(id, t.short_id.as_deref()),
                    column_id: t.column_id.clone(),
                    title: t.title.clone(),
                    priority: t.priority.as_str().to_string(),
                    due_date: None,
                    is_active: false,
                    is_done,
                });
        }

        ctx.columns
            .iter()
            .map(|c| {
                let mut cards = by_col.remove(&c.id).unwrap_or_default();
                cards.sort_by(|a, b| a.title.cmp(&b.title));
                let total_count = cards.len().max(c.tasks_count);
                cards.truncate(limit);
                KanbanColumnPreviewData {
                    id: c.id.clone(),
                    name: c.name.clone(),
                    color: c.color.clone(),
                    is_done: c.is_done,
                    total_count,
                    cards,
                }
            })
            .collect()
    }
}

pub fn render_nvt_preview_with_context(
    content: &str,
    project_id: Option<&str>,
    cached_context: Option<&ProjectContext>,
) -> NvtPreviewResult {
    render_nvt_preview_with_provider(
        content,
        project_id,
        &IdeLiveDataProvider::new(cached_context.cloned()),
    )
}

pub fn render_nvt_preview_with_provider(
    content: &str,
    project_id: Option<&str>,
    provider: &IdeLiveDataProvider,
) -> NvtPreviewResult {
    let started = Instant::now();
    let mut lexer = Lexer::new(content);
    let tokens = lexer.tokenize();
    let ast = Parser::parse(tokens);
    let html = Renderer::render_with_provider(&ast, Some(provider), project_id);

    let mut node_count = 0usize;
    let mut directive_count = 0usize;
    let mut task_count = 0usize;
    collect_ast_metrics(&ast, &mut node_count, &mut directive_count, &mut task_count);

    NvtPreviewResult {
        html,
        node_count,
        directive_count,
        task_count,
        parse_ms: started.elapsed().as_secs_f64() * 1000.0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use noven_core::{
        ContextColumnSummary, ContextTaskSummary, Priority, Project, Sprint, TasksSummary,
    };

    fn sample_context() -> ProjectContext {
        let mut by_id = HashMap::new();
        by_id.insert(
            "task-1".to_string(),
            ContextTaskSummary {
                short_id: Some("NV-1".to_string()),
                title: "Zbudować Bridge".to_string(),
                column_id: "col-wip".to_string(),
                column_name: "In Progress".to_string(),
                priority: Priority::High,
                updated_at: "2026-12-14T01:00:00Z".to_string(),
                completed_at: None,
            },
        );
        by_id.insert(
            "task-2".to_string(),
            ContextTaskSummary {
                short_id: Some("NV-2".to_string()),
                title: "Dodać CLI".to_string(),
                column_id: "col-done".to_string(),
                column_name: "Done".to_string(),
                priority: Priority::Medium,
                updated_at: "2026-12-14T00:00:00Z".to_string(),
                completed_at: Some("2026-12-14T00:00:00Z".to_string()),
            },
        );

        ProjectContext {
            project: Project {
                id: "proj-live-1".to_string(),
                name: "Noven IDE".to_string(),
                short_desc: String::new(),
                icon_path: None,
                color: "#6366f1".to_string(),
                detailed_doc: None,
                has_sprints: true,
                created_at: "2026-12-01T00:00:00Z".to_string(),
                updated_at: "2026-12-14T01:00:00Z".to_string(),
                last_opened_at: None,
                sort_order: 0,
                is_archived: false,
                cover_image: None,
                project_dir: Some("C:/Projects/Noven".to_string()),
                target_date: None,
            },
            columns: vec![
                ContextColumnSummary {
                    id: "col-wip".to_string(),
                    name: "In Progress".to_string(),
                    color: "#f59e0b".to_string(),
                    is_done: false,
                    tasks_count: 1,
                },
                ContextColumnSummary {
                    id: "col-done".to_string(),
                    name: "Done".to_string(),
                    color: "#22c55e".to_string(),
                    is_done: true,
                    tasks_count: 1,
                },
            ],
            active_sprint: Some(Sprint {
                id: "sp-1".to_string(),
                project_id: "proj-live-1".to_string(),
                name: "Iskra 1".to_string(),
                goal: "MVP".to_string(),
                start_date: "2026-12-01".to_string(),
                end_date: "2026-12-20".to_string(),
                is_active: true,
                is_completed: false,
                velocity: Some(12.0),
                created_at: "2026-12-01T00:00:00Z".to_string(),
            }),
            tasks_summary: TasksSummary {
                total: 2,
                open: 1,
                done: 1,
                overdue: 0,
                by_id,
            },
            notes_index: Vec::new(),
            active_locks: Vec::new(),
        }
    }

    #[test]
    fn test_render_nvt_preview_with_cached_context_live_widgets() {
        let ctx = sample_context();
        let non_existent_db = std::env::temp_dir().join("noven_nvt_live_nonexistent.db");
        let provider = IdeLiveDataProvider::with_db_path(Some(ctx), Some(non_existent_db));
        let nvt = "# Live IDE Preview\nkanban{title=\"Iskra Board\"}\ntask_list{filter=incomplete}\nprogress_bar{sprint=active}\n";

        let res = render_nvt_preview_with_provider(nvt, Some("proj-live-1"), &provider);
        assert!(res.html.contains("Iskra Board"));
        assert!(res.html.contains("In Progress"));
        assert!(res.html.contains("#NV-1"));
        assert!(res.html.contains("Zbudować Bridge"));
        assert!(res.html.contains("Iskra 1"));
        assert!(res.directive_count >= 3);
    }

    #[test]
    fn test_render_nvt_preview_without_context_or_db() {
        let non_existent_db = std::env::temp_dir().join("noven_nvt_live_missing.db");
        let provider = IdeLiveDataProvider::with_db_path(None, Some(non_existent_db));
        let res = render_nvt_preview_with_provider(
            "# Demo\n+[ ] Task A\nkanban{}\n",
            None,
            &provider,
        );
        assert!(res.html.contains("Demo"));
        assert!(res.html.contains("nvt-checkbox"));
        assert!(res.task_count >= 1);
        assert!(res.directive_count >= 1);
    }
}

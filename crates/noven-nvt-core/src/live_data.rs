#[derive(Debug, Clone)]
pub struct SprintProgressData {
    pub sprint_name: String,
    pub total_tasks: i64,
    pub completed_tasks: i64,
}

#[derive(Debug, Clone)]
pub struct DailyCompletedPoint {
    pub date: String,
    pub completed: i32,
}

#[derive(Debug, Clone)]
pub struct ColumnDistributionPoint {
    pub column_id: String,
    pub column_name: String,
    pub count: i32,
}

#[derive(Debug, Clone)]
pub struct BurndownPointData {
    pub date: String,
    pub remaining: i32,
    pub ideal: f64,
}

#[derive(Debug, Clone)]
pub struct BurndownSeriesData {
    pub sprint_name: Option<String>,
    pub points: Vec<BurndownPointData>,
}

#[derive(Debug, Clone)]
pub struct VelocityPointData {
    pub sprint_name: String,
    pub velocity: f64,
}

#[derive(Debug, Clone)]
pub struct TaskListQuery<'a> {
    pub project_id: Option<&'a str>,
    pub filter: &'a str,
    pub priority: Option<&'a str>,
    pub group: Option<&'a str>,
    pub today: &'a str,
    pub limit: usize,
}

#[derive(Debug, Clone, Default)]
pub struct TaskWidgetOptions<'a> {
    pub sprint: Option<&'a str>,
    pub sort: Option<&'a str>,
}

#[derive(Debug, Clone)]
pub struct TaskListItemData {
    pub id: String,
    pub short_id: String,
    pub title: String,
    pub priority: String,
    pub due_date: Option<String>,
    pub is_done: bool,
    pub is_active: bool,
    pub column_name: String,
    pub column_color: String,
}

#[derive(Debug, Clone)]
pub struct KanbanCardPreviewData {
    pub id: String,
    pub short_id: String,
    pub column_id: String,
    pub title: String,
    pub priority: String,
    pub due_date: Option<String>,
    pub is_active: bool,
    pub is_done: bool,
}

#[derive(Debug, Clone)]
pub struct KanbanColumnPreviewData {
    pub id: String,
    pub name: String,
    pub color: String,
    pub is_done: bool,
    pub total_count: usize,
    pub cards: Vec<KanbanCardPreviewData>,
}

#[derive(Debug, Clone)]
pub struct CalendarEventData {
    pub id: String,
    pub short_id: Option<String>,
    pub title: String,
    pub description: String,
    pub event_date: String,
    pub end_date: Option<String>,
    pub color: String,
    pub all_day: bool,
    pub location: String,
}

pub trait NvtLiveDataProvider {
    fn get_sprint_progress(&self, _project_id: &str, _sprint_query: &str) -> Option<SprintProgressData> {
        None
    }

    fn get_daily_completed(
        &self,
        _project_id: &str,
        _days: i32,
        _group: Option<&str>,
    ) -> Vec<DailyCompletedPoint> {
        Vec::new()
    }

    fn get_column_distribution(&self, _project_id: &str) -> Vec<ColumnDistributionPoint> {
        Vec::new()
    }

    fn get_burndown(
        &self,
        _project_id: &str,
        _sprint_query: Option<&str>,
    ) -> Option<BurndownSeriesData> {
        None
    }

    fn get_velocity(&self, _project_id: &str, _limit: i32) -> Vec<VelocityPointData> {
        Vec::new()
    }

    fn query_task_list(&self, _query: &TaskListQuery<'_>) -> Vec<TaskListItemData> {
        Vec::new()
    }

    fn query_task_list_ext(
        &self,
        query: &TaskListQuery<'_>,
        _opts: &TaskWidgetOptions<'_>,
    ) -> Vec<TaskListItemData> {
        self.query_task_list(query)
    }

    fn query_kanban_board(
        &self,
        _project_id: &str,
        _group: Option<&str>,
        _limit: usize,
    ) -> Vec<KanbanColumnPreviewData> {
        Vec::new()
    }

    fn query_kanban_board_ext(
        &self,
        project_id: &str,
        group: Option<&str>,
        limit: usize,
        _opts: &TaskWidgetOptions<'_>,
    ) -> Vec<KanbanColumnPreviewData> {
        self.query_kanban_board(project_id, group, limit)
    }

    fn get_calendar_event(&self, _query: &str) -> Option<CalendarEventData> {
        None
    }

    fn list_calendar_events(
        &self,
        _start_day: &str,
        _end_day: &str,
        _project_id: Option<&str>,
    ) -> Vec<CalendarEventData> {
        Vec::new()
    }
}

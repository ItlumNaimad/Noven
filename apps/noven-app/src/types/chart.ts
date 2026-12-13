export interface DailyCompletedStat {
  date: string;
  completed: number;
}

export interface ColumnDistributionStat {
  column_id: string;
  column_name: string;
  count: number;
}

export interface SprintVelocityStat {
  sprint_name: string;
  velocity: number;
}

export interface BurndownPoint {
  date: string;
  remaining: number;
  ideal: number;
}

export interface TaskGroupInfo {
  id: string;
  project_id: string;
  name: string;
  slug: string;
  color: string;
  description: string;
}

export interface ProjectKpiSummary {
  cycle_time_days: number | null;
  cycle_time_delta_days: number | null;
  completed_tasks_count: number;
  total_tasks_count: number;
  delivery_rate_pct: number;
  active_sprint_name: string | null;
  sprint_completed_sp: number;
  sprint_total_sp: number;
  tech_debt_pct: number;
  tech_debt_count: number;
  tech_debt_status: string;
  ai_assistance_pct: number;
  ai_tasks_count: number;
  has_ai_run: boolean;
}


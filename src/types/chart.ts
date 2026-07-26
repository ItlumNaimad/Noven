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

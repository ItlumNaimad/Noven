export interface Project {
  id: string;
  name: string;
  short_desc: string;
  color: string;
}

export interface KanbanColumn {
  id: string;
  project_id: string;
  name: string;
  color: string;
  sort_order: number;
  is_done: boolean;
  is_start: boolean;
  wip_limit: number;
}

export type Priority = 'none' | 'low' | 'medium' | 'high' | 'critical';

export interface Task {
  id: string;
  project_id: string;
  column_id: string;
  title: string;
  description: string;
  priority: Priority;
  sort_order: number;
  completed_at: string | null;
  due_date: string | null;
  estimated_hours: number | null;
  actual_hours: number | null;
}

export interface Project {
  id: string;
  name: string;
  short_desc: string;
  color: string;
  cover_image?: string | null;
  project_dir?: string | null;
  target_date?: string | null;
  has_sprints?: boolean;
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
  sprint_id?: string | null;
  short_id?: string | null;
  assignee_id?: string | null;
  scheduled_date?: string | null;
  created_at?: string;
  updated_at?: string;
  source?: string;
  sync_status?: string;
  nvt_source_id?: string | null;
}

export type TaskRelationType = 'subtask' | 'blocked_by';

export interface TaskRelationItem {
  id: string;
  task_id: string;
  related_task_id: string;
  related_short_id?: string | null;
  related_title: string;
  related_priority: string;
  related_column_id: string;
  related_is_done: boolean;
  relation_type: TaskRelationType;
  created_at: string;
}

export interface TaskRelationsSummary {
  task_id: string;
  subtasks_done: number;
  subtasks_total: number;
  open_blockers: number;
  total_blockers: number;
}

export interface TaskRelationsResponse {
  task_id: string;
  relations: TaskRelationItem[];
  subtasks: TaskRelationItem[];
  blockers: TaskRelationItem[];
  blocks: TaskRelationItem[];
  summary: TaskRelationsSummary;
}

export interface TeamMember {
  id: string;
  name: string;
  role: string;
  email?: string | null;
  avatar_color: string;
  avatar_url?: string | null;
  created_at: string;
}

export interface Note {
  id: string;
  project_id: string;
  title: string;
  content: string;
  content_hash: string;
  created_at: string;
  updated_at: string;
  folder?: string | null;
  file_path?: string | null;
}


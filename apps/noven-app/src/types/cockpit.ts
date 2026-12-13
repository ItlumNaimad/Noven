import type { Task } from './kanban';

export interface CalendarEvent {
  id: string;
  short_id?: string | null;
  project_id?: string | null;
  title: string;
  description: string;
  event_date: string;
  end_date?: string | null;
  event_type: 'event' | 'meeting' | 'deadline' | 'exam' | 'lecture' | 'call';
  color: string;
  all_day: boolean;
  location: string;
  created_at?: string;
  updated_at?: string;
}

export interface CockpitProjectSummary {
  id: string;
  name: string;
  color: string;
  cover_image?: string | null;
  short_desc: string;
  target_date?: string | null;
  total_tasks: number;
  completed_tasks: number;
  progress_percent: number;
  days_remaining?: number | null;
  status: 'on_track' | 'warning' | 'overdue' | 'no_deadline';
}

export interface DaySchedule {
  date: string; // YYYY-MM-DD
  day_name: string; // Poniedziałek, Wtorek, etc.
  is_today: boolean;
  tasks: Task[];
  events: CalendarEvent[];
}

export interface DailyCockpitData {
  projects: CockpitProjectSummary[];
  today_tasks: Task[];
  week_schedule: DaySchedule[];
  upcoming_events: CalendarEvent[];
  urgent_tasks: Task[];
}

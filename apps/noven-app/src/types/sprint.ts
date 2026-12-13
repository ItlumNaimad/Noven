export interface Sprint {
  id: string;
  project_id: string;
  name: string;
  goal: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
  is_completed: boolean;
  velocity: number | null;
  created_at: string;
}

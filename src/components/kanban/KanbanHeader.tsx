import { type Component } from 'solid-js';
import type { Task } from '../../types/kanban';

interface KanbanHeaderProps {
  projectId: string;
  tasks: Task[];
}

export const KanbanHeader: Component<KanbanHeaderProps> = (props) => {
  const total = () => props.tasks.length;
  const done = () => props.tasks.filter(t => t.completed_at != null).length;
  const progress = () => total() > 0 ? (done() / total()) * 100 : 0;

  return (
    <div class="kanban-header">
      <div class="kanban-header-title">Widok Tablicy</div>
      <div class="kanban-header-stats">
        <div class="stat-item">
          <span class="stat-label">Ukończono</span>
          <span class="stat-value">{done()} / {total()}</span>
        </div>
        <div class="stat-item progress-wrapper">
          <div class="progress-bg">
            <div class="progress-fill" style={{ width: `${progress()}%` }}></div>
          </div>
          <span class="stat-label">{progress().toFixed(0)}%</span>
        </div>
      </div>
    </div>
  );
};

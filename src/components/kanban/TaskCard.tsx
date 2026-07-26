import { type Component, createSignal } from 'solid-js';
import type { Task } from '../../types/kanban';

interface TaskCardProps {
  task: Task;
  onDragStart: () => void;
  onClick: () => void;
}

export const TaskCard: Component<TaskCardProps> = (props) => {
  const [isDragging, setIsDragging] = createSignal(false);

  const handleDragStart = (e: DragEvent) => {
    setIsDragging(true);
    if (e.dataTransfer) {
      e.dataTransfer.setData('text/plain', props.task.id);
      e.dataTransfer.effectAllowed = 'move';
    }
    props.onDragStart();
  };

  const handleDragEnd = () => {
    setIsDragging(false);
  };

  return (
    <div 
      class={`task-card ${isDragging() ? 'dragging' : ''}`}
      draggable={true}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onClick={props.onClick}
    >
      <div class="task-card-title">{props.task.title}</div>
      <div class="task-card-footer">
        <span class={`priority-badge priority-${props.task.priority}`}>
          {props.task.priority}
        </span>
      </div>
    </div>
  );
};

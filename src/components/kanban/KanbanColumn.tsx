import { type Component, For } from 'solid-js';
import type { KanbanColumn, Task } from '../../types/kanban';
import { TaskCard } from './TaskCard';

interface KanbanColumnProps {
  column: KanbanColumn;
  tasks: Task[];
  onDragStart: (taskId: string) => void;
  onDrop: () => void;
  onAddTask: (title: string) => void;
  onTaskClick: (task: Task) => void;
}

export const KanbanColumnView: Component<KanbanColumnProps> = (props) => {
  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'move';
    }
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    props.onDrop();
  };
  
  const promptAddTask = () => {
    const title = prompt('Nowe zadanie:');
    if (title) props.onAddTask(title);
  };

  return (
    <div 
      class="kanban-column"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <div class="column-header">
        <div class="column-title">
          <span class="column-dot" style={{ "background-color": props.column.color }}></span>
          {props.column.name}
        </div>
        <div class="column-count">{props.tasks.length}</div>
      </div>
      
      <div class="column-task-list">
        <For each={props.tasks}>
          {(task) => (
            <TaskCard 
              task={task} 
              onDragStart={() => props.onDragStart(task.id)} 
              onClick={() => props.onTaskClick(task)}
            />
          )}
        </For>
      </div>
      
      <button class="quick-add-btn" onClick={promptAddTask}>
        + Dodaj zadanie
      </button>
    </div>
  );
};

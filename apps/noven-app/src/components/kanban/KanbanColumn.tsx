import { type Component, createSignal, For, Show } from 'solid-js';
import { Inbox } from 'lucide-solid';
import type { KanbanColumn, Task, TaskRelationsSummary } from '../../types/kanban';
import { TaskCard } from './TaskCard';
import { draggedTaskId } from '../../stores/kanbanDragStore';

interface KanbanColumnProps {
  column: KanbanColumn;
  tasks: Task[];
  cardSize?: 'compact' | 'normal' | 'detailed';
  showDescription?: boolean;
  relationSummaries?: Record<string, TaskRelationsSummary>;
  onDragStart: (taskId: string) => void;
  onDrop: (droppedTaskId?: string) => void;
  onRequestAddTask: () => void;
  onTaskClick: (task: Task) => void;
  onUpdateTaskPriority?: (task: Task, priority: any) => void;
  onDeleteTask?: (taskId: string) => void;
  onOpenNote?: (noteId: string) => void;
}

export const KanbanColumnView: Component<KanbanColumnProps> = (props) => {
  const [isDragOver, setIsDragOver] = createSignal(false);
  let dragCounter = 0;

  const handleDragEnter = (e: DragEvent) => {
    e.preventDefault();
    dragCounter++;
    setIsDragOver(true);
  };

  const handleDragLeave = (e: DragEvent) => {
    e.preventDefault();
    dragCounter--;
    if (dragCounter <= 0) {
      dragCounter = 0;
      setIsDragOver(false);
    }
  };

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'move';
    }
    if (!isDragOver()) {
      setIsDragOver(true);
    }
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter = 0;
    setIsDragOver(false);

    const explicitId = e.dataTransfer?.getData('application/noven-task-id') || e.dataTransfer?.getData('text/plain');
    const taskId = explicitId || draggedTaskId();
    props.onDrop(taskId || undefined);
  };

  return (
    <div 
      class={`kanban-column ${isDragOver() ? 'column-drag-over' : ''}`}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {/* Neon Top Accent Strip */}
      <div 
        class="kanban-column-neon-strip" 
        style={{ 
          background: props.column.color,
          "box-shadow": `0 0 10px ${props.column.color}` 
        }} 
      />

      <div class="column-header">
        <div class="column-title">
          <span 
            class="column-dot" 
            style={{ 
              "background-color": props.column.color,
              "box-shadow": `0 0 6px ${props.column.color}`
            }}
          />
          {props.column.name}
        </div>
        <div class="column-count">
          {props.column.wip_limit > 0 ? `${props.tasks.length} / ${props.column.wip_limit}` : `${props.tasks.length}`}
        </div>
      </div>
      
      <div 
        class={`column-task-list ${isDragOver() ? 'list-drag-over' : ''}`}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      >
        <Show 
          when={props.tasks.length > 0} 
          fallback={
            <div class="empty-column-dropzone">
              <span class="empty-dropzone-icon"><Inbox size={26} color="#64748b" /></span>
              <span class="empty-dropzone-text">Brak atomów zadań</span>
              <span class="empty-dropzone-sub">Przeciągnij zadanie tutaj</span>
            </div>
          }
        >
          <For each={props.tasks}>
            {(task) => (
              <TaskCard 
                task={task} 
                cardSize={props.cardSize}
                showDescription={props.showDescription}
                relationSummary={props.relationSummaries?.[task.id] ?? null}
                onDragStart={() => props.onDragStart(task.id)} 
                onClick={() => props.onTaskClick(task)}
                onDropOnCard={handleDrop}
                onUpdatePriority={(p) => props.onUpdateTaskPriority?.(task, p)}
                onDelete={() => props.onDeleteTask?.(task.id)}
                onOpenNote={props.onOpenNote}
              />
            )}
          </For>
        </Show>
      </div>
      
      <div style={{ padding: '0 10px 10px 10px' }}>
        <button class="quick-add-btn" style={{ width: '100%' }} onClick={props.onRequestAddTask}>
          + Dodaj atom
        </button>
      </div>
    </div>
  );
};

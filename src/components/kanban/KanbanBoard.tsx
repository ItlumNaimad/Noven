import { type Component, createSignal, onMount, For } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import type { KanbanColumn, Task } from '../../types/kanban';
import { KanbanColumnView } from './KanbanColumn';
import { TaskModal } from './TaskModal';
import { KanbanHeader } from './KanbanHeader';
import { MemberWorkloadWidget } from './MemberWorkloadWidget';
import '../../styles/kanban.css';

interface KanbanBoardProps {
  projectId: string;
}

export const KanbanBoard: Component<KanbanBoardProps> = (props) => {
  const [columns, setColumns] = createSignal<KanbanColumn[]>([]);
  const [tasks, setTasks] = createSignal<Task[]>([]);
  const [draggedTaskId, setDraggedTaskId] = createSignal<string | null>(null);
  const [editingTask, setEditingTask] = createSignal<Task | null>(null);

  const fetchData = async () => {
    try {
      const cols = await invoke<KanbanColumn[]>('list_columns', { projectId: props.projectId });
      setColumns(cols);
      
      const ts = await invoke<Task[]>('list_tasks', { projectId: props.projectId });
      setTasks(ts);
    } catch (e) {
      console.error('Failed to load board data:', e);
      setColumns([
        { id: 'c1', project_id: props.projectId, name: 'To Do', color: '#3b82f6', sort_order: 1, is_done: false, is_start: false, wip_limit: 0 },
        { id: 'c2', project_id: props.projectId, name: 'Done', color: '#22c55e', sort_order: 2, is_done: true, is_start: false, wip_limit: 0 }
      ]);
      setTasks([
        { id: 't1', project_id: props.projectId, column_id: 'c1', title: 'Example Task', description: '', priority: 'high', sort_order: 1, completed_at: null, due_date: null, estimated_hours: null, actual_hours: null }
      ]);
    }
  };

  onMount(() => {
    fetchData();
  });

  const handleDragStart = (taskId: string) => {
    setDraggedTaskId(taskId);
  };

  const handleDrop = async (columnId: string) => {
    const taskId = draggedTaskId();
    if (!taskId) return;
    
    // Optymistyczna aktualizacja interfejsu (UX)
    const prevTasks = [...tasks()];
    const currentTaskIndex = prevTasks.findIndex(t => t.id === taskId);
    
    if (currentTaskIndex > -1) {
      if (prevTasks[currentTaskIndex].column_id === columnId) {
          setDraggedTaskId(null);
          return;
      }
      const newTasks = [...prevTasks];
      newTasks[currentTaskIndex] = { ...newTasks[currentTaskIndex], column_id: columnId };
      setTasks(newTasks);
    }

    setDraggedTaskId(null);

    // Zapis w bazie przez IPC Tauri
    try {
      await invoke('move_task', {
        taskId,
        newColumnId: columnId,
        newSortOrder: 0,
        source: 'ui'
      });
    } catch (e) {
      console.error('Failed to move task', e);
      setTasks(prevTasks); // Cofnięcie zmiany w razie błędu
    }
  };

  const handleAddTask = async (columnId: string, title: string) => {
    try {
      await invoke('create_task', {
        projectId: props.projectId,
        columnId,
        title,
        description: '',
        priority: 'none',
        source: 'ui'
      });
      fetchData(); // Odśwież widok by pokazać nowe zadanie
    } catch (e) {
      console.error('Failed to create task', e);
    }
  };

  const handleUpdateTask = async (updatedTask: Task) => {
    try {
      await invoke('update_task', { task: updatedTask });
      setEditingTask(null);
      fetchData();
    } catch (e) {
      console.error('Failed to update task', e);
    }
  };

  return (
    <div class="kanban-container">
      <KanbanHeader projectId={props.projectId} tasks={tasks()} />
      <div class="kanban-board">
        <For each={columns()}>
          {(column) => (
            <KanbanColumnView 
              column={column} 
              tasks={tasks().filter(t => t.column_id === column.id)}
              onDragStart={handleDragStart}
              onDrop={() => handleDrop(column.id)}
              onAddTask={(title) => handleAddTask(column.id, title)}
              onTaskClick={(task) => setEditingTask(task)}
            />
          )}
        </For>
      </div>
      
      <MemberWorkloadWidget tasks={tasks()} />
      
      {editingTask() && (
        <TaskModal 
          task={editingTask()!} 
          onClose={() => setEditingTask(null)}
          onSave={handleUpdateTask}
        />
      )}
    </div>
  );
};

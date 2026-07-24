import { Component, createSignal, onMount, For } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { KanbanColumn, Task } from '../../types/kanban';
import { KanbanColumnView } from './KanbanColumn';
import { TaskModal } from './TaskModal';
import { ProjectContextPanel } from './ProjectContextPanel';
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
    <div style="display: flex; flex-direction: column; height: 100%;">
      <ProjectContextPanel />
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

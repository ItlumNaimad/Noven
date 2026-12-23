import { type Component, createSignal, createEffect, onMount, onCleanup, For } from 'solid-js';
import { confirmAction } from '../../stores/confirmStore';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Task, KanbanColumn, TaskRelationsSummary } from '../../types/kanban';
import { KanbanColumnView } from './KanbanColumn';
import { KanbanHeader } from './KanbanHeader';
import { TaskModal } from './TaskModal';
import { CreateTaskModal } from './CreateTaskModal';
import { GitHubProjectModal } from '../github/GitHubProjectModal';
import { SyncConflictModal } from '../github/SyncConflictModal';
import { githubStore } from '../../stores/githubStore';
import { MemberWorkloadWidget } from './MemberWorkloadWidget';
import { toastStore } from '../../services/toastStore';
import { loadTeamMembers } from '../../stores/teamStore';
import { draggedTaskId, startDraggingTask, clearDraggingTaskImmediate } from '../../stores/kanbanDragStore';
import { matchesSourceFilter, type TaskSourceFilter } from '../../utils/taskFilters';
import '../../styles/kanban.css';

export const KanbanBoard: Component<{
  projectId: string;
  projectName?: string;
  cardSize?: 'compact' | 'normal' | 'detailed';
  showDescription?: boolean;
  onOpenNote?: (noteId: string) => void;
}> = (props) => {
  const [columns, setColumns] = createSignal<KanbanColumn[]>([]);
  const [tasks, setTasks] = createSignal<Task[]>([]);
  const [relationSummaries, setRelationSummaries] = createSignal<Record<string, TaskRelationsSummary>>({});
  const [editingTask, setEditingTask] = createSignal<Task | null>(null);
  const [searchQuery, setSearchQuery] = createSignal<string>('');
  const [selectedPriority, setSelectedPriority] = createSignal<string>('all');
  const [selectedSource, setSelectedSource] = createSignal<TaskSourceFilter>('all');

  // Modal tworzenia zadania
  const [isCreateTaskModalOpen, setIsCreateTaskModalOpen] = createSignal(false);
  const [createTaskColumnId, setCreateTaskColumnId] = createSignal<string>('');
  const [isGitHubModalOpen, setIsGitHubModalOpen] = createSignal(false);
  const [isConflictModalOpen, setIsConflictModalOpen] = createSignal(false);

  const fetchRelationSummaries = async () => {
    try {
      const summaries = await invoke<TaskRelationsSummary[]>('list_project_relation_summaries', {
        projectId: props.projectId,
      });
      const map: Record<string, TaskRelationsSummary> = {};
      for (const s of summaries || []) {
        map[s.task_id] = s;
      }
      setRelationSummaries(map);
    } catch {
      // Non-fatal: keep existing summaries on transient error
    }
  };

  const fetchData = async () => {
    try {
      const cols: KanbanColumn[] = await invoke('list_columns', { projectId: props.projectId });
      const t: Task[] = await invoke('list_tasks', { projectId: props.projectId });
      
      setColumns(cols);
      setTasks(t);
      void fetchRelationSummaries();
      githubStore.registerSyncCallback(fetchData);
      githubStore.loadForProject(props.projectId);
    } catch (e: any) {
      console.error('Failed to load board data:', e);
      toastStore.error(`Błąd ładowania zadań: ${e?.message || e}`);
    }
  };

  createEffect(() => {
    if (props.projectId) {
      setSearchQuery('');
      setSelectedPriority('all');
      setSelectedSource('all');
      setEditingTask(null);
      fetchData();
    }
  });

  onMount(async () => {
    loadTeamMembers();

    let unlistenCreated: (() => void) | undefined;
    let unlistenMoved: (() => void) | undefined;
    let unlistenUpdated: (() => void) | undefined;
    let unlistenDeleted: (() => void) | undefined;
    let unlistenRelations: (() => void) | undefined;

    try {
      unlistenCreated = await listen('task-created', (event: any) => {
        const createdTask: any = event.payload?.task || event.payload;
        if (createdTask && createdTask.project_id === props.projectId) {
          setTasks((prev) => {
            if (prev.some((t) => t.id === createdTask.id)) return prev;
            return [...prev, createdTask];
          });
        }
      });

      unlistenMoved = await listen('task-moved', (event: any) => {
        const movedTask: any = event.payload?.task || event.payload;
        if (movedTask && movedTask.project_id === props.projectId) {
          setTasks((prev) => {
            const idx = prev.findIndex((t) => t.id === movedTask.id || (movedTask.short_id && t.short_id === movedTask.short_id));
            if (idx !== -1) {
              const next = [...prev];
              next[idx] = { ...next[idx], ...movedTask };
              return next;
            } else {
              return [...prev, movedTask];
            }
          });
          void fetchRelationSummaries();
        }
      });

      unlistenUpdated = await listen('task-updated', (event: any) => {
        const updatedTask: any = event.payload;
        if (updatedTask && updatedTask.project_id === props.projectId) {
          setTasks((prev) => {
            const idx = prev.findIndex((t) => t.id === updatedTask.id || (updatedTask.short_id && t.short_id === updatedTask.short_id));
            if (idx !== -1) {
              const next = [...prev];
              next[idx] = { ...next[idx], ...updatedTask };
              return next;
            }
            return prev;
          });
          void fetchRelationSummaries();
        }
      });

      unlistenDeleted = await listen('task-deleted', (event: any) => {
        const deletedId: string | undefined = typeof event.payload === 'string' ? event.payload : event.payload?.id;
        if (deletedId) {
          setTasks((prev) => prev.filter((t) => t.id !== deletedId));
          void fetchRelationSummaries();
        }
      });

      unlistenRelations = await listen('task-relations-updated', (event: any) => {
        const payload: any = event.payload;
        if (!payload?.project_id || payload.project_id === props.projectId) {
          void fetchRelationSummaries();
        }
      });
    } catch (err) {
      console.error('Failed to attach Kanban live sync listeners:', err);
    }

    onCleanup(() => {
      unlistenCreated?.();
      unlistenMoved?.();
      unlistenUpdated?.();
      unlistenDeleted?.();
      unlistenRelations?.();
    });
  });

  const handleDragStart = (taskId: string) => {
    startDraggingTask(taskId);
  };

  const handleDrop = async (columnId: string, explicitTaskId?: string) => {
    const taskId = explicitTaskId || draggedTaskId();
    if (!taskId) return;
    
    // Optymistyczna aktualizacja interfejsu (UX)
    const prevTasks = [...tasks()];
    const currentTaskIndex = prevTasks.findIndex(t => t.id === taskId);
    
    if (currentTaskIndex > -1) {
      if (prevTasks[currentTaskIndex].column_id === columnId) {
          clearDraggingTaskImmediate();
          return;
      }
      const newTasks = [...prevTasks];
      newTasks[currentTaskIndex] = { ...newTasks[currentTaskIndex], column_id: columnId };
      setTasks(newTasks);
    }

    clearDraggingTaskImmediate();

    // Zapis w bazie przez IPC Tauri
    try {
      await invoke('move_task', {
        taskId,
        newColumnId: columnId,
        newSortOrder: 0,
        source: 'ui'
      });
      fetchData(); // Odśwież dane z bazy dla spójności
      toastStore.success('Przeniesiono atom zadania');
    } catch (e) {
      console.error('Failed to move task', e);
      setTasks(prevTasks); // Cofnięcie zmiany w razie błędu
      toastStore.error('Nie udało się przenieść zadania');
    }
  };

  const openCreateTaskModal = (colId?: string) => {
    const target = colId || (columns().length > 0 ? columns()[0].id : '');
    setCreateTaskColumnId(target);
    setIsCreateTaskModalOpen(true);
  };

  const handleUpdateTask = async (updatedTask: Task) => {
    try {
      await invoke('update_task', { task: updatedTask });
      setEditingTask(null);
      fetchData();
      toastStore.success('Zaktualizowano atom zadania');
    } catch (e) {
      console.error('Failed to update task', e);
      toastStore.error('Błąd aktualizacji zadania');
    }
  };

  const handleUpdateTaskPriority = async (task: Task, newPriority: any) => {
    try {
      await invoke('update_task', { task: { ...task, priority: newPriority } });
      fetchData();
      toastStore.success(`Zmieniono priorytet na: ${newPriority}`);
    } catch (e) {
      console.error('Failed to update task priority', e);
      toastStore.error('Błąd aktualizacji priorytetu');
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!(await confirmAction({ title: 'Usuń atom', message: 'Czy na pewno chcesz usunąć ten atom zadania?', confirmLabel: 'Usuń', variant: 'danger' }))) return;
    try {
      await invoke('delete_task', { taskId });
      fetchData();
      toastStore.info('Usunięto atom zadania');
    } catch (e) {
      console.error('Failed to delete task', e);
      toastStore.error('Błąd usuwania zadania');
    }
  };

  // Filtrowanie zadań po zapytaniu, priorytecie i źródle
  const filteredTasks = () => {
    return tasks().filter(t => {
      // 1. Filtr priorytetu
      if (selectedPriority() !== 'all' && t.priority !== selectedPriority()) {
        return false;
      }
      // 2. Filtr źródła (UI / AI / MCP / Novus / NVT)
      if (!matchesSourceFilter(t.source, selectedSource())) {
        return false;
      }
      // 3. Filtr wyszukiwania
      const q = searchQuery().trim().toLowerCase();
      if (!q) return true;
      const matchTitle = t.title.toLowerCase().includes(q);
      const matchDesc = t.description?.toLowerCase().includes(q) ?? false;
      const matchShortId = (t.short_id || t.id).toLowerCase().includes(q);
      return matchTitle || matchDesc || matchShortId;
    });
  };

  return (
    <div class="kanban-container">
      <KanbanHeader 
        projectId={props.projectId} 
        tasks={tasks()} 
        searchQuery={searchQuery()}
        onSearchChange={setSearchQuery}
        selectedPriority={selectedPriority()}
        onSelectPriority={setSelectedPriority}
        selectedSource={selectedSource()}
        onSelectSource={setSelectedSource}
        onQuickTask={() => openCreateTaskModal()}
        onOpenGitHubModal={() => setIsGitHubModalOpen(true)}
        onOpenConflicts={() => setIsConflictModalOpen(true)}
        onSyncCompleted={fetchData}
      />
      <div class="kanban-board">
        <For each={columns()}>
          {(column) => (
            <KanbanColumnView 
              column={column} 
              tasks={filteredTasks().filter(t => t.column_id === column.id)}
              cardSize={props.cardSize}
              showDescription={props.showDescription}
              relationSummaries={relationSummaries()}
              onDragStart={handleDragStart}
              onDrop={(droppedId) => handleDrop(column.id, droppedId)}
              onRequestAddTask={() => openCreateTaskModal(column.id)}
              onTaskClick={(task) => setEditingTask(task)}
              onUpdateTaskPriority={handleUpdateTaskPriority}
              onDeleteTask={handleDeleteTask}
              onOpenNote={props.onOpenNote}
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
          onOpenNote={props.onOpenNote}
        />
      )}

      <CreateTaskModal
        isOpen={isCreateTaskModalOpen()}
        projectId={props.projectId}
        columns={columns()}
        initialColumnId={createTaskColumnId()}
        onClose={() => setIsCreateTaskModalOpen(false)}
        onTaskCreated={fetchData}
      />

      <GitHubProjectModal
        isOpen={isGitHubModalOpen()}
        projectId={props.projectId}
        projectName={props.projectName || props.projectId}
        columns={columns()}
        onClose={() => setIsGitHubModalOpen(false)}
        onSyncCompleted={fetchData}
        onOpenConflicts={() => setIsConflictModalOpen(true)}
      />

      <SyncConflictModal
        isOpen={isConflictModalOpen()}
        projectId={props.projectId}
        onClose={() => setIsConflictModalOpen(false)}
        onResolved={fetchData}
      />
    </div>
  );
};

import { type Component, createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { 
  Check, 
  ListTodo, 
  Kanban, 
  Plus, 
  Flame, 
  Clock, 
  FolderKanban,
  CheckCircle2,
  CircleDot,
  Zap,
  Eye
} from 'lucide-solid';
import { invoke } from '@tauri-apps/api/core';
import type { KanbanColumn, Task } from '../../types/kanban';
import type { CockpitProjectSummary } from '../../types/cockpit';
import { toastStore } from '../../services/toastStore';
import { GitHubBadge } from '../github/GitHubBadge';
import { formatLocalDateISO } from '../../utils/dateLocal';

export const REVIEW_COLUMN_PATTERN = /\b(review|in review|code review|do sprawdzenia|weryfikacja|qa|testing)\b/i;

export function isReviewColumnName(name?: string | null): boolean {
  if (!name) return false;
  return REVIEW_COLUMN_PATTERN.test(name.trim());
}

export function findReviewColumnId<T extends { id: string; name: string; is_done?: boolean }>(
  columns: readonly T[]
): string | null {
  const match = columns.find((col) => !col.is_done && isReviewColumnName(col.name));
  return match ? match.id : null;
}

type TodayTaskFilter = 'all' | 'high' | 'review';

interface TodayTasksSectionProps {
  tasks: Task[];
  projects: CockpitProjectSummary[];
  selectedProjectId: string | null;
  onToggleComplete: (taskId: string) => void;
  onScheduleTask: (taskId: string, date: string | null) => void;
  onQuickAddTask: (title: string, projectId: string) => void;
  onOpenTaskDetails?: (task: Task) => void;
  onTaskMoved?: (task: Task) => void;
}

export const TodayTasksSection: Component<TodayTasksSectionProps> = (props) => {
  const [viewMode, setViewMode] = createSignal<'todo' | 'kanban'>('todo');
  const [priorityFilter, setPriorityFilter] = createSignal<TodayTaskFilter>('all');
  const [newTaskTitle, setNewTaskTitle] = createSignal('');
  const [selectedQuickProject, setSelectedQuickProject] = createSignal<string>('');
  const [columnsByProject, setColumnsByProject] = createSignal<Record<string, KanbanColumn[]>>({});
  const [movingTaskId, setMovingTaskId] = createSignal<string | null>(null);
  const [movedColumnOverrides, setMovedColumnOverrides] = createSignal<
    Record<string, { fromColumnId: string; toColumnId: string }>
  >({});

  const requestedProjects = new Set<string>();
  let isDisposed = false;
  onCleanup(() => {
    isDisposed = true;
  });

  const projectIdsKey = createMemo(() => {
    const ids = new Set<string>();
    for (const task of props.tasks) {
      if (task.project_id) ids.add(task.project_id);
    }
    return Array.from(ids).sort().join('\0');
  });

  createEffect(() => {
    const key = projectIdsKey();
    if (!key) return;
    const missingIds = key.split('\0').filter((id) => !requestedProjects.has(id));
    if (missingIds.length === 0) return;

    for (const projectId of missingIds) {
      requestedProjects.add(projectId);
      invoke<KanbanColumn[]>('list_columns', { projectId })
        .then((cols) => {
          if (isDisposed) return;
          setColumnsByProject((prev) => ({ ...prev, [projectId]: cols || [] }));
        })
        .catch(() => {
          requestedProjects.delete(projectId);
          if (isDisposed) return;
          setColumnsByProject((prev) => (prev[projectId] ? prev : { ...prev, [projectId]: [] }));
        });
    }
  });

  const getEffectiveColumnId = (task: Task): string => {
    const override = movedColumnOverrides()[task.id];
    if (override && task.column_id === override.fromColumnId) {
      return override.toColumnId;
    }
    return task.column_id;
  };

  const getProjectReviewColumnId = (projectId: string): string | null => {
    const cols = columnsByProject()[projectId];
    if (!cols || cols.length === 0) return null;
    return findReviewColumnId(cols);
  };

  const isTaskInReview = (task: Task): boolean => {
    if (task.completed_at) return false;
    const cols = columnsByProject()[task.project_id];
    if (!cols || cols.length === 0) return false;
    const effectiveColId = getEffectiveColumnId(task);
    const col = cols.find((c) => c.id === effectiveColId);
    return !!col && !col.is_done && isReviewColumnName(col.name);
  };

  const isTaskInDoneColumn = (task: Task): boolean => {
    if (task.completed_at) return true;
    const cols = columnsByProject()[task.project_id];
    if (!cols || cols.length === 0) return false;
    const effectiveColId = getEffectiveColumnId(task);
    return !!cols.find((c) => c.id === effectiveColId)?.is_done;
  };

  const projectScopedTasks = createMemo(() => {
    if (props.selectedProjectId) {
      return props.tasks.filter((t) => t.project_id === props.selectedProjectId);
    }
    return props.tasks;
  });

  const reviewCount = createMemo(() => projectScopedTasks().filter((t) => isTaskInReview(t)).length);

  const filteredTasks = createMemo(() => {
    const list = projectScopedTasks();
    if (priorityFilter() === 'high') {
      return list.filter((t) => t.priority === 'critical' || t.priority === 'high');
    }
    if (priorityFilter() === 'review') {
      return list.filter((t) => isTaskInReview(t));
    }
    return list;
  });

  const handleMoveToReview = async (task: Task) => {
    if (movingTaskId() === task.id) return;
    if (isTaskInDoneColumn(task) || isTaskInReview(task)) return;

    const reviewColId = getProjectReviewColumnId(task.project_id);
    if (!reviewColId) return;

    const cols = columnsByProject()[task.project_id] || [];
    const reviewColName = cols.find((c) => c.id === reviewColId)?.name || 'Review';

    setMovingTaskId(task.id);
    try {
      const moved = await invoke<Task>('move_task', {
        taskId: task.id,
        newColumnId: reviewColId,
        newSortOrder: 0,
        source: 'ui',
      });
      setMovedColumnOverrides((prev) => ({
        ...prev,
        [task.id]: { fromColumnId: task.column_id, toColumnId: reviewColId },
      }));
      toastStore.success(`Przeniesiono do kolumny „${reviewColName}”`);
      props.onTaskMoved?.(moved);
    } catch (err) {
      toastStore.error('Nie udało się przenieść zadania do Review');
      void err;
    } finally {
      if (movingTaskId() === task.id) {
        setMovingTaskId(null);
      }
    }
  };

  const getProject = (projectId: string) => {
    return props.projects.find((p) => p.id === projectId);
  };

  const handleQuickAdd = (e: Event) => {
    e.preventDefault();
    const title = newTaskTitle().trim();
    if (!title) return;

    // Pick first available project if none chosen
    const projId = selectedQuickProject() || props.selectedProjectId || props.projects[0]?.id;
    if (!projId) return;

    props.onQuickAddTask(title, projId);
    setNewTaskTitle('');
  };

  const handlePostponeTomorrow = (taskId: string) => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dateStr = formatLocalDateISO(tomorrow);
    props.onScheduleTask(taskId, dateStr);
  };

  return (
    <div class="today-tasks-panel">
      {/* Section Toolbar */}
      <div class="today-tasks-toolbar">
        <div style={{ display: 'flex', 'align-items': 'center', gap: '10px' }}>
          <h3 class="cockpit-section-title">
            <Flame size={18} color="#f59e0b" />
            Atomy na Dziś (Focus)
          </h3>
          <span class="cockpit-section-count">
            {filteredTasks().filter((t) => !t.completed_at).length} do zrobienia
          </span>
        </div>

        <div style={{ display: 'flex', 'align-items': 'center', gap: '12px' }}>
          {/* Priority Filter */}
          <div class="today-filters-group">
            <button
              type="button"
              class="filter-chip"
              classList={{ active: priorityFilter() === 'all' }}
              onClick={() => setPriorityFilter('all')}
            >
              Wszystkie
            </button>
            <button
              type="button"
              class="filter-chip"
              classList={{ active: priorityFilter() === 'high' }}
              onClick={() => setPriorityFilter('high')}
            >
              Krytyczne & Wysokie
            </button>
            <button
              type="button"
              class="filter-chip"
              classList={{ active: priorityFilter() === 'review' }}
              onClick={() => setPriorityFilter('review')}
            >
              <Eye size={12} />
              W Review
              <Show when={reviewCount() > 0}>
                <span
                  style={{
                    padding: '0 5px',
                    'border-radius': '999px',
                    background: 'var(--accent-subtle)',
                    color: 'var(--text-primary)',
                    'font-size': '10px',
                    'font-weight': '700',
                    'line-height': '16px',
                  }}
                >
                  {reviewCount()}
                </span>
              </Show>
            </button>
          </div>

          {/* View Mode Toggle */}
          <div class="view-mode-toggle">
            <button
              type="button"
              class="view-mode-btn"
              classList={{ active: viewMode() === 'todo' }}
              onClick={() => setViewMode('todo')}
              title="Widok listy kontrolnej TODO"
            >
              <ListTodo size={14} />
              Lista
            </button>
            <button
              type="button"
              class="view-mode-btn"
              classList={{ active: viewMode() === 'kanban' }}
              onClick={() => setViewMode('kanban')}
              title="Mini-Kanban na dziś"
            >
              <Kanban size={14} />
              Kanban
            </button>
          </div>
        </div>
      </div>

      {/* Quick Add Form */}
      <form class="quick-add-task-form" onSubmit={handleQuickAdd}>
        <Plus size={16} color="var(--text-muted)" />
        <input
          type="text"
          class="quick-add-task-input"
          placeholder="Dodaj nowe zadanie na dziś... (wpisz tytuł i wciśnij Enter)"
          value={newTaskTitle()}
          onInput={(e) => setNewTaskTitle(e.currentTarget.value)}
        />
        <Show when={props.projects.length > 0}>
          <select
            class="form-select form-select-sm"
            style={{ width: '175px', 'flex-shrink': 0 }}
            value={selectedQuickProject() || props.selectedProjectId || props.projects[0]?.id}
            onChange={(e) => setSelectedQuickProject(e.currentTarget.value)}
          >
            <For each={props.projects}>
              {(proj) => <option value={proj.id}>{proj.name}</option>}
            </For>
          </select>
        </Show>
      </form>

      {/* Content: TODO List or Mini Kanban */}
      <Show
        when={viewMode() === 'todo'}
        fallback={
          <div class="today-mini-kanban">
            {/* Column 1: Do zrobienia */}
            <div class="mini-kanban-col">
              <div class="mini-col-header">
                <span style={{ display: "inline-flex", "align-items": "center", gap: "5px" }}><CircleDot size={12} color="var(--text-muted)" /> DO ZROBIENIA</span>
                <span>{filteredTasks().filter((t) => !t.completed_at && !t.actual_hours).length}</span>
              </div>
              <div class="mini-kanban-cards">
                <For each={filteredTasks().filter((t) => !t.completed_at && !t.actual_hours)}>
                  {(task) => {
                    const proj = getProject(task.project_id);
                    return (
                      <div
                        class="mini-kanban-card"
                        onClick={() => props.onOpenTaskDetails?.(task)}
                        title="Kliknij, aby otworzyć szczegóły zadania"
                      >
                        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', gap: '6px' }}>
                          <span class="project-tag-pill" style={{ color: proj?.color, 'font-size': '10px' }}>
                            {proj?.name || 'Projekt'}
                          </span>
                          <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                            <span class={`priority-pill priority-${task.priority}`}>{task.priority}</span>
                            <button
                              type="button"
                              class="task-checkbox-btn task-check-btn mini-task-check-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                props.onToggleComplete(task.id);
                              }}
                              title="Oznacz jako ukończone"
                              aria-label="Oznacz zadanie jako ukończone"
                            />
                          </div>
                        </div>
                        <div class="mini-kanban-card-title">
                          <Show when={task.short_id}>
                            <span class="task-short-id-inline">#{task.short_id}</span>
                          </Show>
                          {task.title}
                        </div>
                      </div>
                    );
                  }}
                </For>
              </div>
            </div>

            {/* Column 2: W trakcie */}
            <div class="mini-kanban-col">
              <div class="mini-col-header">
                <span style={{ display: "inline-flex", "align-items": "center", gap: "5px" }}><Zap size={12} color="#f59e0b" /> W TRAKCIE</span>
                <span>{filteredTasks().filter((t) => !t.completed_at && (t.actual_hours || 0) > 0).length}</span>
              </div>
              <div class="mini-kanban-cards">
                <For each={filteredTasks().filter((t) => !t.completed_at && (t.actual_hours || 0) > 0)}>
                  {(task) => {
                    const proj = getProject(task.project_id);
                    return (
                      <div
                        class="mini-kanban-card"
                        onClick={() => props.onOpenTaskDetails?.(task)}
                        title="Kliknij, aby otworzyć szczegóły zadania"
                      >
                        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', gap: '6px' }}>
                          <span class="project-tag-pill" style={{ color: proj?.color, 'font-size': '10px' }}>
                            {proj?.name || 'Projekt'}
                          </span>
                          <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                            <span class={`priority-pill priority-${task.priority}`}>{task.priority}</span>
                            <button
                              type="button"
                              class="task-checkbox-btn task-check-btn mini-task-check-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                props.onToggleComplete(task.id);
                              }}
                              title="Oznacz jako ukończone"
                              aria-label="Oznacz zadanie jako ukończone"
                            />
                          </div>
                        </div>
                        <div class="mini-kanban-card-title">
                          <Show when={task.short_id}>
                            <span class="task-short-id-inline">#{task.short_id}</span>
                          </Show>
                          {task.title}
                        </div>
                      </div>
                    );
                  }}
                </For>
              </div>
            </div>

            {/* Column 3: Zrobione dzisiaj */}
            <div class="mini-kanban-col">
              <div class="mini-col-header">
                <span style={{ display: "inline-flex", "align-items": "center", gap: "5px" }}><CheckCircle2 size={12} color="#10b981" /> UKOŃCZONE</span>
                <span>{filteredTasks().filter((t) => !!t.completed_at).length}</span>
              </div>
              <div class="mini-kanban-cards">
                <For each={filteredTasks().filter((t) => !!t.completed_at)}>
                  {(task) => {
                    const proj = getProject(task.project_id);
                    return (
                      <div
                        class="mini-kanban-card is-completed"
                        onClick={() => props.onOpenTaskDetails?.(task)}
                        title="Kliknij, aby otworzyć szczegóły zadania"
                      >
                        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', gap: '6px' }}>
                          <span class="project-tag-pill" style={{ color: proj?.color, 'font-size': '10px' }}>
                            {proj?.name || 'Projekt'}
                          </span>
                          <button
                            type="button"
                            class="task-checkbox-btn task-check-btn mini-task-check-btn checked"
                            onClick={(e) => {
                              e.stopPropagation();
                              props.onToggleComplete(task.id);
                            }}
                            title="Cofnij ukończenie"
                            aria-label="Cofnij ukończenie zadania"
                          >
                            <Check size={12} stroke-width={3} />
                          </button>
                        </div>
                        <div class="mini-kanban-card-title completed">
                          <Show when={task.short_id}>
                            <span class="task-short-id-inline">#{task.short_id}</span>
                          </Show>
                          {task.title}
                        </div>
                      </div>
                    );
                  }}
                </For>
              </div>
            </div>
          </div>
        }
      >
        <Show
          when={filteredTasks().length > 0}
          fallback={
            <div class="cockpit-empty-state">
              <CheckCircle2 size={36} color="#10b981" />
              <p>
                {priorityFilter() === 'review'
                  ? 'Brak zadań w kolumnie Review na dzisiaj.'
                  : 'Wszystko zrobione! Brak zaplanowanych zadań na dzisiaj w tym widoku.'}
              </p>
            </div>
          }
        >
          <div class="tasks-todo-list">
            <For each={filteredTasks()}>
              {(task) => {
                const proj = getProject(task.project_id);
                const isCompleted = () => !!task.completed_at;

                return (
                  <div
                    class="cockpit-task-row"
                    classList={{ completed: isCompleted() }}
                    onClick={() => props.onOpenTaskDetails?.(task)}
                    title="Kliknij, aby otworzyć szczegóły zadania"
                  >
                    <div class="task-row-left">
                      <button
                        type="button"
                        class="task-checkbox-btn task-check-btn"
                        classList={{ checked: isCompleted() }}
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onToggleComplete(task.id);
                        }}
                        title={isCompleted() ? 'Kliknij, aby cofnąć ukończenie' : 'Kliknij, aby oznaczyć jako ukończone'}
                        aria-label={isCompleted() ? 'Cofnij ukończenie' : 'Oznacz jako ukończone'}
                      >
                        <Show when={isCompleted()}>
                          <Check size={13} stroke-width={3} />
                        </Show>
                      </button>

                      <button
                        type="button"
                        class="task-row-title"
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onOpenTaskDetails?.(task);
                        }}
                        title={task.title}
                      >
                        <Show when={task.short_id}>
                          <span class="task-short-id-inline">[{task.short_id}]</span>
                        </Show>
                        {task.title}
                      </button>
                    </div>

                    <div class="task-row-badges" onClick={(e) => e.stopPropagation()}>
                      <GitHubBadge taskId={task.id} />
                      {/* Priority */}
                      <span class={`priority-pill priority-${task.priority}`}>
                        {task.priority}
                      </span>

                      {/* Project Tag */}
                      <Show when={proj}>
                        <span 
                          class="project-tag-pill"
                          style={{ 'border-color': `${proj?.color}44`, color: proj?.color }}
                        >
                          <FolderKanban size={11} />
                          {proj?.name}
                        </span>
                      </Show>

                      {/* Review status badge */}
                      <Show when={isTaskInReview(task)}>
                        <span
                          class="project-tag-pill"
                          style={{
                            background: 'var(--accent-subtle)',
                            'border-color': 'var(--accent-border)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <Eye size={10} />
                          W Review
                        </span>
                      </Show>

                      {/* Quick move to Review action */}
                      <Show
                        when={
                          !isTaskInDoneColumn(task) &&
                          !isTaskInReview(task) &&
                          getProjectReviewColumnId(task.project_id)
                        }
                      >
                        <button
                          type="button"
                          class="task-schedule-btn"
                          disabled={movingTaskId() === task.id}
                          style={{
                            'border-color': 'var(--accent-border)',
                            background: 'var(--accent-subtle)',
                            color: 'var(--text-primary)',
                            opacity: movingTaskId() === task.id ? '0.6' : '1',
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleMoveToReview(task);
                          }}
                          title="Przenieś zadanie do kolumny Review"
                          aria-label="Przenieś zadanie do Review"
                        >
                          <Eye size={11} />
                          Do Review
                        </button>
                      </Show>

                      {/* Postpone button */}
                      <Show when={!isCompleted()}>
                        <button
                          type="button"
                          class="task-schedule-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePostponeTomorrow(task.id);
                          }}
                          title="Przełóż na jutro"
                        >
                          <Clock size={11} />
                          Na jutro
                        </button>
                      </Show>
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>
      </Show>
    </div>
  );
};

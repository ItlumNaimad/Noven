import { type Component, createSignal, For, Show } from 'solid-js';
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
  Zap
} from 'lucide-solid';
import type { Task } from '../../types/kanban';
import type { CockpitProjectSummary } from '../../types/cockpit';
import { GitHubBadge } from '../github/GitHubBadge';
import { formatLocalDateISO } from '../../utils/dateLocal';

interface TodayTasksSectionProps {
  tasks: Task[];
  projects: CockpitProjectSummary[];
  selectedProjectId: string | null;
  onToggleComplete: (taskId: string) => void;
  onScheduleTask: (taskId: string, date: string | null) => void;
  onQuickAddTask: (title: string, projectId: string) => void;
  onOpenTaskDetails?: (task: Task) => void;
}

export const TodayTasksSection: Component<TodayTasksSectionProps> = (props) => {
  const [viewMode, setViewMode] = createSignal<'todo' | 'kanban'>('todo');
  const [priorityFilter, setPriorityFilter] = createSignal<'all' | 'urgent'>('all');
  const [newTaskTitle, setNewTaskTitle] = createSignal('');
  const [selectedQuickProject, setSelectedQuickProject] = createSignal<string>('');

  const filteredTasks = () => {
    let list = props.tasks;

    if (props.selectedProjectId) {
      list = list.filter((t) => t.project_id === props.selectedProjectId);
    }

    if (priorityFilter() === 'urgent') {
      list = list.filter((t) => t.priority === 'critical' || t.priority === 'high');
    }

    return list;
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
              classList={{ active: priorityFilter() === 'urgent' }}
              onClick={() => setPriorityFilter('urgent')}
            >
              Krytyczne & Wysokie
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
              <p>Wszystko zrobione! Brak zaplanowanych zadań na dzisiaj w tym widoku.</p>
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

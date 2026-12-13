import { type Component, createSignal, createEffect, onMount, For, Show, createMemo } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Calendar,
  CheckCircle2,
  Pin,
  FolderKanban,
  Sparkles,
  User,
  Layers,
  Clock,
} from 'lucide-solid';
import type { Task, Project } from '../../types/kanban';
import { teamMembers, loadTeamMembers, getTeamMember, getInitials } from '../../stores/teamStore';
import { TaskModal } from '../kanban/TaskModal';
import { toastStore } from '../../services/toastStore';
import { parseLocalDate, formatLocalDateISO } from '../../utils/dateLocal';
import '../../styles/timeline.css';

interface TimelineViewProps {
  projectId?: string;
}

export const TimelineView: Component<TimelineViewProps> = (props) => {
  const [tasks, setTasks] = createSignal<Task[]>([]);
  const [projects, setProjects] = createSignal<Project[]>([]);
  const [loading, setLoading] = createSignal(true);
  const [editingTask, setEditingTask] = createSignal<Task | null>(null);

  // Time navigation
  const [startDate, setStartDate] = createSignal(new Date());
  const [daysCount, setDaysCount] = createSignal(14); // 14 days default, or 30

  // Multi-filters
  const [selectedProjectId, setSelectedProjectId] = createSignal(props.projectId || 'all');
  const [selectedPriority, setSelectedPriority] = createSignal('all');
  const [selectedAssignee, setSelectedAssignee] = createSignal('all');

  const loadData = async () => {
    setLoading(true);
    try {
      await loadTeamMembers().catch((err) => console.error('Failed to load team members:', err));
      const [projs, allTasks] = await Promise.all([
        invoke<Project[]>('list_projects').catch((err) => {
          console.error('list_projects failed:', err);
          return [] as Project[];
        }),
        invoke<Task[]>('list_all_tasks').catch((err) => {
          console.error('list_all_tasks failed:', err);
          return [] as Task[];
        }),
      ]);
      setProjects(projs || []);
      setTasks(allTasks || []);
    } catch (err) {
      console.error('Failed to load timeline data:', err);
    } finally {
      setLoading(false);
    }
  };

  onMount(() => {
    const d = new Date();
    d.setDate(d.getDate() - 3);
    setStartDate(d);
  });

  createEffect(() => {
    setSelectedProjectId(props.projectId || 'all');
    loadData();
  });

  const days = createMemo(() => {
    const list: Date[] = [];
    const base = new Date(startDate());
    for (let i = 0; i < daysCount(); i++) {
      const day = new Date(base);
      day.setDate(base.getDate() + i);
      list.push(day);
    }
    return list;
  });

  const isToday = (d: Date): boolean => {
    const today = new Date();
    return (
      d.getDate() === today.getDate() &&
      d.getMonth() === today.getMonth() &&
      d.getFullYear() === today.getFullYear()
    );
  };

  const getDayName = (d: Date): string => {
    const names = ['Nd', 'Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So'];
    return names[d.getDay()];
  };

  const shiftDays = (delta: number) => {
    const d = new Date(startDate());
    d.setDate(d.getDate() + delta);
    setStartDate(d);
  };

  const jumpToToday = () => {
    const d = new Date();
    d.setDate(d.getDate() - 3);
    setStartDate(d);
  };

  // Filter tasks
  const filteredTasks = createMemo(() => {
    let result = tasks();

    if (selectedProjectId() !== 'all') {
      result = result.filter((t) => t.project_id === selectedProjectId());
    }
    if (selectedPriority() !== 'all') {
      result = result.filter((t) => t.priority === selectedPriority());
    }
    if (selectedAssignee() === 'unassigned') {
      result = result.filter((t) => !t.assignee_id);
    } else if (selectedAssignee() !== 'all') {
      result = result.filter((t) => t.assignee_id === selectedAssignee());
    }

    return result;
  });

  const scheduledTasks = createMemo(() => {
    return filteredTasks().filter((t) => t.due_date != null);
  });

  const unscheduledTasks = createMemo(() => {
    return filteredTasks().filter((t) => t.due_date == null);
  });

  const getTaskBarStyle = (task: Task) => {
    if (!task.due_date) return null;

    const baseDate = new Date(days()[0]);
    baseDate.setHours(0, 0, 0, 0);
    const baseTime = baseDate.getTime();
    const lastDayDate = new Date(days()[days().length - 1]);
    lastDayDate.setHours(23, 59, 59, 999);
    const cellWidth = 48; // px

    const due = parseLocalDate(task.due_date);
    if (!due) return null;
    due.setHours(23, 59, 59, 999);

    const created = parseLocalDate(task.created_at || task.due_date) || new Date(due);
    created.setHours(0, 0, 0, 0);

    const startOffsetMs = Math.max(0, created.getTime() - baseTime);
    const endOffsetMs = due.getTime() - baseTime;

    if (endOffsetMs < 0 || created.getTime() > lastDayDate.getTime()) {
      return null; // outside current view
    }

    const startDayIndex = Math.max(0, Math.floor(startOffsetMs / (1000 * 60 * 60 * 24)));
    const endDayIndex = Math.min(days().length - 1, Math.floor(endOffsetMs / (1000 * 60 * 60 * 24)));

    const left = startDayIndex * cellWidth + 4;
    const width = Math.max(cellWidth - 8, (endDayIndex - startDayIndex + 1) * cellWidth - 8);

    let bg = 'linear-gradient(135deg, rgba(99, 102, 241, 0.95), rgba(79, 70, 229, 0.95))';
    let borderCol = 'rgba(129, 140, 248, 0.6)';
    let shadow = '0 2px 10px rgba(99, 102, 241, 0.35)';

    if (task.completed_at) {
      bg = 'linear-gradient(135deg, rgba(16, 185, 129, 0.95), rgba(5, 150, 105, 0.95))';
      borderCol = 'rgba(52, 211, 153, 0.6)';
      shadow = '0 2px 10px rgba(16, 185, 129, 0.35)';
    } else if (task.priority === 'critical') {
      bg = 'linear-gradient(135deg, rgba(239, 68, 68, 0.95), rgba(185, 28, 28, 0.95))';
      borderCol = 'rgba(248, 113, 113, 0.6)';
      shadow = '0 2px 10px rgba(239, 68, 68, 0.35)';
    } else if (task.priority === 'high') {
      bg = 'linear-gradient(135deg, rgba(249, 115, 22, 0.95), rgba(194, 65, 12, 0.95))';
      borderCol = 'rgba(251, 146, 60, 0.6)';
      shadow = '0 2px 10px rgba(249, 115, 22, 0.35)';
    } else if (task.priority === 'medium') {
      bg = 'linear-gradient(135deg, rgba(99, 102, 241, 0.95), rgba(79, 70, 229, 0.95))';
      borderCol = 'rgba(129, 140, 248, 0.6)';
      shadow = '0 2px 10px rgba(99, 102, 241, 0.35)';
    } else if (task.priority === 'low') {
      bg = 'linear-gradient(135deg, rgba(59, 130, 246, 0.95), rgba(29, 78, 216, 0.95))';
      borderCol = 'rgba(96, 165, 250, 0.6)';
      shadow = '0 2px 10px rgba(59, 130, 246, 0.35)';
    }

    return {
      left: `${left}px`,
      width: `${width}px`,
      background: bg,
      'border-color': borderCol,
      'box-shadow': shadow,
    };
  };

  const handleSetDueToday = async (task: Task, e: MouseEvent) => {
    e.stopPropagation();
    const todayStr = formatLocalDateISO();
    const updated = { ...task, due_date: todayStr };
    try {
      await invoke('update_task', { task: updated });
      setTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
      toastStore.success('Ustawiono termin na dzisiaj');
    } catch (err) {
      console.error(err);
      toastStore.error(`Nie udało się ustawić terminu: ${err}`);
    }
  };

  return (
    <div class="timeline-container">
      {/* Pasek Nawigacji i Filtrów */}
      <div class="timeline-controls">
        <div class="timeline-nav-group">
          <button
            class="timeline-nav-btn"
            onClick={() => shiftDays(-7)}
            title="Cofnij o 7 dni"
          >
            <ChevronLeft size={13} />
            <span>7 dni</span>
          </button>
          <button
            class="timeline-nav-btn today-btn"
            onClick={jumpToToday}
            title="Przejdź do dnia dzisiejszego"
          >
            <RotateCcw size={13} />
            <span>Dziś</span>
          </button>
          <button
            class="timeline-nav-btn"
            onClick={() => shiftDays(7)}
            title="Przesuń o 7 dni naprzód"
          >
            <span>7 dni</span>
            <ChevronRight size={13} />
          </button>

          <div class="timeline-range-badge">
            <Calendar size={13} />
            <span>
              {days()[0].toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })} —{' '}
              {days()[days().length - 1].toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' })}
            </span>
          </div>
        </div>

        {/* Zakres dni: 14 vs 30 */}
        <div class="timeline-pills-group">
          <button
            class={`timeline-pill ${daysCount() === 14 ? 'active' : ''}`}
            onClick={() => setDaysCount(14)}
          >
            <Clock size={12} />
            <span>2 Tygodnie</span>
          </button>
          <button
            class={`timeline-pill ${daysCount() === 30 ? 'active' : ''}`}
            onClick={() => setDaysCount(30)}
          >
            <Calendar size={12} />
            <span>Miesiąc</span>
          </button>
        </div>

        {/* Multi-filtry */}
        <div class="timeline-filters-group">
          <div class="timeline-filter-wrapper">
            <FolderKanban size={13} class="filter-icon" />
            <select
              class="timeline-select"
              value={selectedProjectId()}
              onChange={(e) => setSelectedProjectId(e.currentTarget.value)}
            >
              <option value="all">Wszystkie projekty</option>
              <For each={projects()}>
                {(p) => <option value={p.id}>{p.name}</option>}
              </For>
            </select>
          </div>

          <div class="timeline-filter-wrapper">
            <Sparkles size={13} class="filter-icon" />
            <select
              class="timeline-select"
              value={selectedPriority()}
              onChange={(e) => setSelectedPriority(e.currentTarget.value)}
            >
              <option value="all">Wszystkie priorytety</option>
              <option value="critical">Krytyczny</option>
              <option value="high">Wysoki</option>
              <option value="medium">Średni</option>
              <option value="low">Niski</option>
            </select>
          </div>

          <div class="timeline-filter-wrapper">
            <User size={13} class="filter-icon" />
            <select
              class="timeline-select"
              value={selectedAssignee()}
              onChange={(e) => setSelectedAssignee(e.currentTarget.value)}
            >
              <option value="all">Wszyscy przypisani</option>
              <option value="unassigned">Nieprzypisane</option>
              <For each={teamMembers()}>
                {(m) => <option value={m.id}>{m.name}</option>}
              </For>
            </select>
          </div>
        </div>
      </div>

      {/* Tablica Osi Czasu (Quantum Gantt) */}
      <div class="timeline-board">
        <Show
          when={!loading()}
          fallback={<div class="timeline-loading"><Clock size={16} /><span>Ładowanie terminarza kwantowego...</span></div>}
        >
          {/* Nagłówek Dni */}
          <div class="timeline-header-row">
            <div class="timeline-task-col-header">
              <Layers size={13} />
              <span>Zadanie / Członek Zespołu</span>
            </div>
            <For each={days()}>
              {(d) => {
                const today = isToday(d);
                return (
                  <div class={`timeline-day-header ${today ? 'today' : ''}`}>
                    <span class="timeline-day-name">{getDayName(d)}</span>
                    <span class="timeline-day-num">{d.getDate()}</span>
                  </div>
                );
              }}
            </For>
          </div>

          {/* Rzędy Zadań w Terminarzu */}
          <Show
            when={scheduledTasks().length > 0}
            fallback={
              <div class="timeline-empty-notice">
                <Clock size={24} />
                <p>Brak zaplanowanych zadań z wyznaczonym terminem w wybranym oknie czasowym.</p>
              </div>
            }
          >
            <For each={scheduledTasks()}>
              {(task) => {
                const barStyle = getTaskBarStyle(task);
                const shortId = task.short_id || (task.id.length >= 4 ? task.id.slice(0, 4) : task.id);
                const member = getTeamMember(task.assignee_id);

                return (
                  <div class="timeline-row">
                    {/* Lewa kolumna: informacja o zadaniu */}
                    <div
                      class="timeline-task-info"
                      onClick={() => setEditingTask(task)}
                      title="Kliknij, aby otworzyć szczegóły zadania"
                    >
                      <span class="task-short-id">
                        #{shortId}
                      </span>
                      <span class="timeline-task-title">
                        {task.title}
                      </span>
                      <Show when={member}>
                        {(m) => (
                          <div
                            class="team-avatar-mini"
                            style={{ background: m().avatar_color }}
                            title={`Przypisany: ${m().name}`}
                          >
                            <Show
                              when={m().avatar_url}
                              fallback={<span>{getInitials(m().name)}</span>}
                            >
                              <img src={m().avatar_url!} alt={m().name} onError={(e) => (e.currentTarget.style.display = 'none')} />
                            </Show>
                          </div>
                        )}
                      </Show>
                    </div>

                    {/* Prawa kolumna: siatka dni + pasek zadania */}
                    <div class="timeline-days-track">
                      <For each={days()}>
                        {(d) => (
                          <div class={`timeline-day-cell ${isToday(d) ? 'today' : ''}`} />
                        )}
                      </For>

                      <Show when={barStyle}>
                        <div
                          class="timeline-bar"
                          style={barStyle!}
                          onClick={() => setEditingTask(task)}
                          title={`${task.title} (Termin: ${task.due_date})`}
                        >
                          <Show when={task.completed_at}>
                            <CheckCircle2 size={12} class="timeline-bar-check" />
                          </Show>
                          <span class="timeline-bar-label">{task.title}</span>
                        </div>
                      </Show>
                    </div>
                  </div>
                );
              }}
            </For>
          </Show>

          {/* Sekcja Zadań Niezaplanowanych */}
          <Show when={unscheduledTasks().length > 0}>
            <div class="timeline-unscheduled-section">
              <div class="timeline-unscheduled-header">
                <Pin size={13} class="pin-icon" />
                <span>
                  Zadania bez wyznaczonego terminu ({unscheduledTasks().length}
                  {unscheduledTasks().length > 20 ? ' — pokazano pierwsze 20' : ''})
                </span>
              </div>
              <div class="timeline-unscheduled-grid">
                <For each={unscheduledTasks().slice(0, 20)}>
                  {(task) => {
                    const shortId = task.short_id || (task.id.length >= 4 ? task.id.slice(0, 4) : task.id);
                    return (
                      <div class="timeline-unscheduled-card">
                        <span class="task-short-id">#{shortId}</span>
                        <span
                          class="unscheduled-title"
                          onClick={() => setEditingTask(task)}
                          title={task.title}
                        >
                          {task.title}
                        </span>
                        <button
                          class="timeline-set-today-btn"
                          onClick={(e) => handleSetDueToday(task, e)}
                          title="Wyznacz termin wykonania na dzisiaj"
                        >
                          <Calendar size={11} />
                          <span>Dziś</span>
                        </button>
                      </div>
                    );
                  }}
                </For>
              </div>
            </div>
          </Show>
        </Show>
      </div>

      {/* Modal Edycji Zadania */}
      <Show when={editingTask()}>
        <TaskModal
          task={editingTask()!}
          onClose={() => setEditingTask(null)}
          onSave={async (updatedTask) => {
            try {
              await invoke('update_task', { task: updatedTask });
              setTasks((prev) => prev.map((t) => (t.id === updatedTask.id ? updatedTask : t)));
              setEditingTask(null);
              toastStore.success('Zaktualizowano termin zadania!');
            } catch (err) {
              console.error('Failed to update task in timeline:', err);
              toastStore.error(`Nie udało się zaktualizować zadania: ${err}`);
            }
          }}
        />
      </Show>
    </div>
  );
};


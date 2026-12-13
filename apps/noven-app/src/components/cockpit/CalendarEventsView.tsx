import { type Component, createSignal, createEffect, For, Show } from 'solid-js';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Plus,
  Clock,
  Flag,
  Trash2,
  Upload,
  MapPin,
  Check,
  Filter,
  Eye,
  EyeOff,
  CircleDot,
  Tag,
} from 'lucide-solid';
import type { CalendarEvent, CockpitProjectSummary } from '../../types/cockpit';
import type { Task } from '../../types/kanban';
import { confirmAction } from '../../stores/confirmStore';
import {
  eventCoversDate,
  formatEventTimeRange,
  formatLocalDate,
  parseLocalDate,
} from '../../utils/calendarLayout';

interface CalendarEventsViewProps {
  events: CalendarEvent[];
  tasks?: Task[];
  projects: CockpitProjectSummary[];
  lockedProjectId?: string | null;
  onAddEvent: (date?: string) => void;
  onAddTask?: (date?: string) => void;
  onEditEvent?: (event: CalendarEvent) => void;
  onDeleteEvent: (id: string) => void;
  onInspectTask?: (task: Task) => void;
  onToggleCompleteTask?: (taskId: string) => void;
  onImportIcs?: () => void;
}

type CalendarDensity = 'dots' | 'chips';

const EVENT_TYPE_FILTERS: { type: CalendarEvent['event_type']; label: string; color: string }[] = [
  { type: 'meeting', label: 'Spotkanie', color: '#38bdf8' },
  { type: 'lecture', label: 'Zajęcia', color: '#a855f7' },
  { type: 'deadline', label: 'Deadline', color: '#ef4444' },
  { type: 'exam', label: 'Egzamin', color: '#f59e0b' },
  { type: 'call', label: 'Konsultacje', color: '#10b981' },
  { type: 'event', label: 'Inne', color: '#6366f1' },
];

const STORAGE_PREFIX = 'noven.cockpit.calendar.';

function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writePref<T>(key: string, value: T): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

function getTaskDate(task: Task): string {
  const raw = task.scheduled_date || task.due_date || '';
  return raw.slice(0, 10);
}

function getPriorityColor(priority: Task['priority']): string {
  switch (priority) {
    case 'critical':
      return '#ef4444';
    case 'high':
      return '#f97316';
    case 'medium':
      return '#f59e0b';
    case 'low':
      return '#38bdf8';
    default:
      return '#94a3b8';
  }
}

export const CalendarEventsView: Component<CalendarEventsViewProps> = (props) => {
  const [currentYear, setCurrentYear] = createSignal(new Date().getFullYear());
  const [currentMonth, setCurrentMonth] = createSignal(new Date().getMonth()); // 0-11
  const [selectedDate, setSelectedDate] = createSignal(formatLocalDate(new Date()));

  const [density, setDensity] = createSignal<CalendarDensity>(
    readPref<CalendarDensity>('density', 'chips')
  );
  const [selectedProjectFilter, setSelectedProjectFilter] = createSignal<string>(
    readPref<string>('projectFilter', '')
  );
  const [selectedEventTypes, setSelectedEventTypes] = createSignal<CalendarEvent['event_type'][]>(
    readPref<CalendarEvent['event_type'][]>('eventTypes', [])
  );
  const [hideCompletedTasks, setHideCompletedTasks] = createSignal<boolean>(
    readPref<boolean>('hideCompleted', false)
  );
  const [showProjectDeadlines, setShowProjectDeadlines] = createSignal<boolean>(
    readPref<boolean>('showDeadlines', true)
  );

  createEffect(() => writePref('density', density()));
  createEffect(() => writePref('projectFilter', selectedProjectFilter()));
  createEffect(() => writePref('eventTypes', selectedEventTypes()));
  createEffect(() => writePref('hideCompleted', hideCompletedTasks()));
  createEffect(() => writePref('showDeadlines', showProjectDeadlines()));

  const monthNames = [
    'Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec',
    'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień',
  ];

  const weekdays = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];

  const prevMonth = () => {
    if (currentMonth() === 0) {
      setCurrentMonth(11);
      setCurrentYear((y) => y - 1);
    } else {
      setCurrentMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (currentMonth() === 11) {
      setCurrentMonth(0);
      setCurrentYear((y) => y + 1);
    } else {
      setCurrentMonth((m) => m + 1);
    }
  };

  const jumpToToday = () => {
    const now = new Date();
    setCurrentYear(now.getFullYear());
    setCurrentMonth(now.getMonth());
    setSelectedDate(formatLocalDate(now));
  };

  const calendarDays = () => {
    const year = currentYear();
    const month = currentMonth();

    const firstDayIndex = new Date(year, month, 1).getDay();
    const startOffset = (firstDayIndex + 6) % 7;

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const days: { dateStr: string; dayNum: number; isCurrentMonth: boolean; isToday: boolean }[] = [];
    const todayStr = formatLocalDate(new Date());

    for (let i = startOffset - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i;
      const prevM = month === 0 ? 12 : month;
      const prevY = month === 0 ? year - 1 : year;
      const dateStr = `${prevY}-${String(prevM).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({ dateStr, dayNum: d, isCurrentMonth: false, isToday: dateStr === todayStr });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({ dateStr, dayNum: d, isCurrentMonth: true, isToday: dateStr === todayStr });
    }

    const remaining = (7 - (days.length % 7)) % 7;
    for (let d = 1; d <= remaining; d++) {
      const nextM = month === 11 ? 1 : month + 2;
      const nextY = month === 11 ? year + 1 : year;
      const dateStr = `${nextY}-${String(nextM).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({ dateStr, dayNum: d, isCurrentMonth: false, isToday: dateStr === todayStr });
    }

    return days;
  };

  const allEventsCombined = () => {
    const combined = [...props.events];

    if (showProjectDeadlines()) {
      for (const proj of props.projects) {
        if (proj.target_date) {
          combined.push({
            id: `proj-deadline-${proj.id}`,
            project_id: proj.id,
            title: `Oddanie projektu: ${proj.name}`,
            description: `Twardy termin oddania projektu (${proj.progress_percent}% postępów)`,
            event_date: proj.target_date,
            end_date: null,
            event_type: 'deadline',
            color: '#ef4444',
            all_day: true,
            location: '',
          });
        }
      }
    }

    const projFilter = props.lockedProjectId ? '' : selectedProjectFilter();
    const typeFilters = selectedEventTypes();

    return combined.filter((ev) => {
      if (projFilter && ev.project_id !== projFilter) return false;
      if (typeFilters.length > 0 && !typeFilters.includes(ev.event_type)) return false;
      return true;
    });
  };

  const filteredTasks = () => {
    const list = props.tasks || [];
    const projFilter = props.lockedProjectId ? '' : selectedProjectFilter();
    const hideDone = hideCompletedTasks();

    return list.filter((t) => {
      const dateStr = getTaskDate(t);
      if (!dateStr) return false;
      if (hideDone && t.completed_at) return false;
      if (projFilter && t.project_id !== projFilter) return false;
      return true;
    });
  };

  const getEventsForDate = (dateStr: string) => {
    return allEventsCombined().filter((e) => eventCoversDate(e, dateStr));
  };

  const getTasksForDate = (dateStr: string) => {
    return filteredTasks().filter((t) => getTaskDate(t) === dateStr);
  };

  const selectedDateEvents = () => getEventsForDate(selectedDate());
  const selectedDateTasks = () => getTasksForDate(selectedDate());

  const formattedSelectedDate = () => {
    return parseLocalDate(selectedDate()).toLocaleDateString('pl-PL', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  };

  const getProject = (projectId?: string | null) => {
    if (!projectId) return undefined;
    return props.projects.find((p) => p.id === projectId);
  };

  const toggleEventTypeFilter = (type: CalendarEvent['event_type']) => {
    setSelectedEventTypes((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]
    );
  };

  return (
    <div style={{ display: 'flex', 'flex-direction': 'column', gap: '14px', height: '100%' }}>
      {/* Unified Filter Bar */}
      <div class="cockpit-filter-bar">
        <div class="cockpit-filter-group">
          <span class="cockpit-filter-label">
            <Filter size={12} />
            Filtry:
          </span>

          <Show when={!props.lockedProjectId && props.projects.length > 0}>
            <select
              class="cockpit-filter-select"
              value={selectedProjectFilter()}
              onChange={(e) => setSelectedProjectFilter(e.currentTarget.value)}
              aria-label="Filtruj po projekcie"
            >
              <option value="">Wszystkie projekty</option>
              <For each={props.projects}>
                {(proj) => <option value={proj.id}>{proj.name}</option>}
              </For>
            </select>
          </Show>
        </div>

        <div class="cockpit-filter-group">
          <For each={EVENT_TYPE_FILTERS}>
            {(item) => {
              const isActive = () => selectedEventTypes().includes(item.type);
              return (
                <button
                  type="button"
                  class="filter-chip filter-chip-sm"
                  classList={{ active: isActive() }}
                  style={{
                    'border-color': isActive() ? item.color : undefined,
                    color: isActive() ? item.color : undefined,
                  }}
                  onClick={() => toggleEventTypeFilter(item.type)}
                >
                  <span class="filter-chip-dot" style={{ background: item.color }} />
                  {item.label}
                </button>
              );
            }}
          </For>
          <Show when={selectedEventTypes().length > 0}>
            <button
              type="button"
              class="filter-chip filter-chip-sm"
              onClick={() => setSelectedEventTypes([])}
            >
              Wyczyść typy
            </button>
          </Show>
        </div>

        <div class="cockpit-filter-group">
          <button
            type="button"
            class="filter-chip filter-chip-sm"
            classList={{ active: !hideCompletedTasks() }}
            onClick={() => setHideCompletedTasks((v) => !v)}
          >
            <Show when={!hideCompletedTasks()} fallback={<EyeOff size={11} />}>
              <Eye size={11} />
            </Show>
            Pokaż ukończone
          </button>

          <button
            type="button"
            class="filter-chip filter-chip-sm"
            classList={{ active: showProjectDeadlines() }}
            onClick={() => setShowProjectDeadlines((v) => !v)}
          >
            <Flag size={11} />
            Deadline'y projektów
          </button>
        </div>
      </div>

      <div class="calendar-view-container">
        {/* Main Grid View */}
        <div class="calendar-main-grid">
          <div class="calendar-month-header">
            <div style={{ display: 'flex', 'align-items': 'center', gap: '12px', 'flex-wrap': 'wrap' }}>
              <h3 class="calendar-month-title">
                {monthNames[currentMonth()]} {currentYear()}
              </h3>
              <button type="button" class="project-card-action-btn" onClick={jumpToToday}>
                Dzisiaj
              </button>
            </div>

            <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex-wrap': 'wrap' }}>
              {/* Density toggle: Kropki / Etykiety */}
              <div class="view-mode-toggle calendar-density-toggle" title="Tryb wyświetlania w komórkach miesiąca">
                <button
                  type="button"
                  class="view-mode-btn"
                  classList={{ active: density() === 'dots' }}
                  onClick={() => setDensity('dots')}
                >
                  <CircleDot size={12} />
                  Kropki
                </button>
                <button
                  type="button"
                  class="view-mode-btn"
                  classList={{ active: density() === 'chips' }}
                  onClick={() => setDensity('chips')}
                >
                  <Tag size={12} />
                  Etykiety
                </button>
              </div>

              <Show when={props.onImportIcs}>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  onClick={props.onImportIcs}
                  title="Importuj wydarzenia z pliku kalendarza (.ics)"
                >
                  <Upload size={13} />
                  Importuj .ics
                </button>
              </Show>
              <button type="button" class="btn btn-secondary btn-icon" onClick={prevMonth} title="Poprzedni miesiąc">
                <ChevronLeft size={16} />
              </button>
              <button type="button" class="btn btn-secondary btn-icon" onClick={nextMonth} title="Następny miesiąc">
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          {/* Weekdays Row */}
          <div class="calendar-weekdays-row">
            <For each={weekdays}>{(w) => <div>{w}</div>}</For>
          </div>

          {/* Days Grid */}
          <div class="calendar-days-matrix">
            <For each={calendarDays()}>
              {(day) => {
                const dayEvents = () => getEventsForDate(day.dateStr);
                const dayTasks = () => getTasksForDate(day.dateStr);
                const isSelected = () => selectedDate() === day.dateStr;
                const totalItems = () => dayEvents().length + dayTasks().length;

                return (
                  <div
                    class="calendar-day-cell"
                    classList={{
                      'is-today': day.isToday,
                      selected: isSelected(),
                    }}
                    style={{ opacity: day.isCurrentMonth ? 1 : 0.38 }}
                    onClick={() => setSelectedDate(day.dateStr)}
                    onDblClick={() => props.onAddEvent(day.dateStr)}
                    title="Kliknij, aby otworzyć agendę; kliknij dwukrotnie, aby dodać wydarzenie"
                  >
                    <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center' }}>
                      <span class="calendar-day-num">{day.dayNum}</span>
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '4px' }}>
                        <Show when={dayTasks().length > 0}>
                          <span class="calendar-task-count-badge" title={`${dayTasks().length} zadań`}>
                            {dayTasks().length}z
                          </span>
                        </Show>
                        <Show when={dayEvents().some((e) => e.event_type === 'deadline')}>
                          <Flag size={10} color="#ef4444" />
                        </Show>
                      </div>
                    </div>

                    <Show
                      when={density() === 'chips'}
                      fallback={
                        <div class="calendar-cell-dots">
                          <For each={dayEvents().slice(0, 4)}>
                            {(ev) => (
                              <div
                                class="calendar-dot"
                                style={{ background: ev.color || '#6366f1' }}
                                title={ev.title}
                              />
                            )}
                          </For>
                          <For each={dayTasks().slice(0, 4)}>
                            {(task) => (
                              <div
                                class="calendar-task-dot"
                                classList={{ completed: !!task.completed_at }}
                                style={{ background: getProject(task.project_id)?.color || getPriorityColor(task.priority) }}
                                title={`Zadanie: ${task.title}`}
                              />
                            )}
                          </For>
                        </div>
                      }
                    >
                      <div class="calendar-cell-chips">
                        <For each={dayEvents().slice(0, 2)}>
                          {(ev) => (
                            <div
                              class="calendar-chip-item"
                              style={{
                                'border-left': `2.5px solid ${ev.color || '#6366f1'}`,
                                background: `${ev.color || '#6366f1'}1f`,
                              }}
                              title={ev.title}
                            >
                              {ev.title}
                            </div>
                          )}
                        </For>
                        <For each={dayTasks().slice(0, Math.max(0, 3 - Math.min(2, dayEvents().length)))}>
                          {(task) => {
                            const proj = getProject(task.project_id);
                            return (
                              <div
                                class="calendar-chip-item is-task"
                                classList={{ completed: !!task.completed_at }}
                                style={{
                                  'border-left': `2.5px solid ${proj?.color || getPriorityColor(task.priority)}`,
                                }}
                                title={`Zadanie: ${task.title}`}
                              >
                                {task.title}
                              </div>
                            );
                          }}
                        </For>
                        <Show when={totalItems() > 3}>
                          <div class="calendar-cell-more">+{totalItems() - 3} więcej</div>
                        </Show>
                      </div>
                    </Show>
                  </div>
                );
              }}
            </For>
          </div>
        </div>

        {/* Agenda Panel on Right */}
        <div class="calendar-agenda-panel">
          <div class="agenda-header">
            <div style={{ 'min-width': 0 }}>
              <div class="agenda-header-kicker">Agenda dnia</div>
              <div class="agenda-header-date">{formattedSelectedDate()}</div>
            </div>

            <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'flex-shrink': 0 }}>
              <Show when={props.onAddTask}>
                <button
                  type="button"
                  class="project-card-action-btn"
                  onClick={() => props.onAddTask?.(selectedDate())}
                  title="Dodaj zadanie zaplanowane na ten dzień"
                >
                  <Plus size={12} />
                  Zadanie
                </button>
              </Show>
              <button
                type="button"
                class="cockpit-action-btn"
                style={{ padding: '6px 12px', 'font-size': '12px' }}
                onClick={() => props.onAddEvent(selectedDate())}
              >
                <Plus size={14} />
                Wydarzenie
              </button>
            </div>
          </div>

          <div class="agenda-items-list">
            <Show
              when={selectedDateEvents().length > 0 || selectedDateTasks().length > 0}
              fallback={
                <div class="cockpit-empty-state">
                  <CalendarIcon size={32} color="var(--text-muted)" />
                  <p>Brak wydarzeń i zadań zaplanowanych na ten dzień.</p>
                </div>
              }
            >
              {/* Events section */}
              <Show when={selectedDateEvents().length > 0}>
                <div class="agenda-section-label">
                  Wydarzenia ({selectedDateEvents().length})
                </div>
                <For each={selectedDateEvents()}>
                  {(ev) => {
                    const proj = getProject(ev.project_id);
                    const isVirtualDeadline = ev.id.startsWith('proj-deadline-');

                    return (
                      <div
                        class="agenda-item-card"
                        style={{
                          'border-left': `4px solid ${ev.color || '#6366f1'}`,
                          cursor: !isVirtualDeadline && props.onEditEvent ? 'pointer' : undefined,
                        }}
                        onClick={() => {
                          if (!isVirtualDeadline && props.onEditEvent) {
                            props.onEditEvent(ev);
                          }
                        }}
                      >
                        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-start', gap: '8px' }}>
                          <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'min-width': 0 }}>
                            <span class="agenda-item-title">{ev.title}</span>
                            <Show when={ev.short_id}>
                              <span class="agenda-short-id">@{ev.short_id}</span>
                            </Show>
                          </div>
                          <Show when={!isVirtualDeadline}>
                            <button
                              type="button"
                              class="project-card-action-btn"
                              style={{ padding: '2px 4px', border: 'none' }}
                              onClick={async (e) => {
                                e.stopPropagation();
                                const ok = await confirmAction({
                                  title: 'Usuń wydarzenie',
                                  message: `Czy na pewno chcesz usunąć „${ev.title}”?`,
                                  confirmLabel: 'Usuń',
                                  variant: 'danger',
                                });
                                if (ok) props.onDeleteEvent(ev.id);
                              }}
                              title="Usuń wydarzenie"
                            >
                              <Trash2 size={12} color="var(--text-muted)" />
                            </button>
                          </Show>
                        </div>

                        <div class="agenda-item-meta" style={{ 'flex-wrap': 'wrap' }}>
                          <Clock size={11} />
                          <span>{formatEventTimeRange(ev)}</span>

                          <Show when={ev.location}>
                            <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '3px', color: 'var(--text-secondary)', 'margin-left': '6px' }}>
                              <MapPin size={10} />
                              {ev.location}
                            </span>
                          </Show>

                          <Show when={proj}>
                            <span style={{ color: proj?.color, 'margin-left': '6px', 'font-weight': '600' }}>
                              • {proj?.name}
                            </span>
                          </Show>
                        </div>

                        <Show when={ev.description}>
                          <div style={{ 'font-size': '11px', color: 'var(--text-muted)', 'margin-top': '4px' }}>
                            {ev.description}
                          </div>
                        </Show>
                      </div>
                    );
                  }}
                </For>
              </Show>

              {/* Tasks section */}
              <Show when={selectedDateTasks().length > 0}>
                <div class="agenda-section-label">
                  Zadania na ten dzień ({selectedDateTasks().length})
                </div>
                <For each={selectedDateTasks()}>
                  {(task) => {
                    const proj = getProject(task.project_id);
                    const isCompleted = () => !!task.completed_at;
                    return (
                      <div
                        class="agenda-item-card agenda-task-card"
                        classList={{ 'is-completed': isCompleted() }}
                        style={{
                          'border-left': `4px solid ${proj?.color || getPriorityColor(task.priority)}`,
                        }}
                        onClick={() => props.onInspectTask?.(task)}
                        title="Kliknij, aby otworzyć szczegóły zadania"
                      >
                        <div style={{ display: 'flex', 'align-items': 'flex-start', gap: '8px' }}>
                          <Show when={props.onToggleCompleteTask}>
                            <button
                              type="button"
                              class="task-checkbox-btn task-check-btn mini-task-check-btn"
                              classList={{ checked: isCompleted() }}
                              onClick={(e) => {
                                e.stopPropagation();
                                props.onToggleCompleteTask?.(task.id);
                              }}
                              title={isCompleted() ? 'Cofnij ukończenie' : 'Oznacz jako ukończone'}
                              aria-label={isCompleted() ? 'Cofnij ukończenie' : 'Oznacz jako ukończone'}
                            >
                              <Show when={isCompleted()}>
                                <Check size={11} stroke-width={3} />
                              </Show>
                            </button>
                          </Show>

                          <div style={{ flex: 1, 'min-width': 0 }}>
                            <div
                              class="agenda-item-title"
                              classList={{ completed: isCompleted() }}
                            >
                              <Show when={task.short_id}>
                                <span class="task-short-id-inline">#{task.short_id}</span>
                              </Show>
                              {task.title}
                            </div>

                            <div class="agenda-item-meta" style={{ 'margin-top': '4px', 'flex-wrap': 'wrap' }}>
                              <span class={`priority-pill priority-${task.priority}`}>{task.priority}</span>
                              <Show when={proj}>
                                <span style={{ color: proj?.color, 'font-weight': '600' }}>
                                  • {proj?.name}
                                </span>
                              </Show>
                              <Show when={task.scheduled_date && task.due_date && task.scheduled_date !== task.due_date}>
                                <span>• Termin: {task.due_date}</span>
                              </Show>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  }}
                </For>
              </Show>
            </Show>
          </div>
        </div>
      </div>
    </div>
  );
};

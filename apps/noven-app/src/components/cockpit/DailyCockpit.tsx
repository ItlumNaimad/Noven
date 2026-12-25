import { type Component, createSignal, createEffect, onMount, onCleanup, Show, Switch, Match, For } from 'solid-js';
import {
  Sun,
  CalendarDays,
  Calendar,
  Plus,
  Target,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Clock,
  Check,
  MapPin,
} from 'lucide-solid';
import { ProjectProgressCards } from './ProjectProgressCards';
import { TodayTasksSection } from './TodayTasksSection';
import { MorningBriefingCard } from './MorningBriefingCard';
import { TimeBlockingCard } from './TimeBlockingCard';
import { WeeklyPlannerView } from './WeeklyPlannerView';
import { CalendarEventsView } from './CalendarEventsView';
import { CreateEventModal } from './CreateEventModal';
import { TaskModal } from '../kanban/TaskModal';
import { QuickTaskModal } from '../kanban/QuickTaskModal';
import { cockpitService } from '../../services/cockpitService';
import { classifyCockpitSyncChannel } from '../../services/activeContextService';
import { toastStore } from '../../services/toastStore';
import {
  formatEventTimeRange,
  formatLocalDate,
  formatShortDate,
  getMondayOfWeek,
  minutesToHHMM,
  shiftDateDays,
  splitDateTime,
} from '../../utils/calendarLayout';
import type { SuggestedFocusBlock } from '../../utils/morningBriefing';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { DailyCockpitData, CalendarEvent, DaySchedule } from '../../types/cockpit';
import type { Task, KanbanColumn } from '../../types/kanban';
import '../../styles/cockpit.css';

interface DailyCockpitProps {
  onSelectProject: (projectId: string) => void;
  onOpenQuickTask?: () => void;
}

type CockpitSubTab = 'my_day' | 'week' | 'calendar';

const STORAGE_PREFIX = 'noven.cockpit.main.';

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

export const DailyCockpit: Component<DailyCockpitProps> = (props) => {
  const [cockpitData, setCockpitData] = createSignal<DailyCockpitData | null>(null);
  const [allEvents, setAllEvents] = createSignal<CalendarEvent[]>([]);
  const [allTasks, setAllTasks] = createSignal<Task[]>([]);
  const [weekStart, setWeekStart] = createSignal<string>(getMondayOfWeek());
  const [weekSchedule, setWeekSchedule] = createSignal<DaySchedule[]>([]);
  const [activeSubTab, setActiveSubTab] = createSignal<CockpitSubTab>(
    readPref<CockpitSubTab>('activeSubTab', 'my_day')
  );
  const [selectedProjectId, setSelectedProjectId] = createSignal<string | null>(null);

  const [showProjectsSection, setShowProjectsSection] = createSignal<boolean>(
    readPref<boolean>('showProjectsSection', true)
  );
  const [showBriefingCard, setShowBriefingCard] = createSignal<boolean>(
    readPref<boolean>('showBriefingCard', true)
  );
  const [showTimeBlockingCard, setShowTimeBlockingCard] = createSignal<boolean>(
    readPref<boolean>('showTimeBlockingCard', true)
  );
  const [showUpcomingWidget, setShowUpcomingWidget] = createSignal<boolean>(
    readPref<boolean>('showUpcomingWidget', true)
  );
  const [showUrgentWidget, setShowUrgentWidget] = createSignal<boolean>(
    readPref<boolean>('showUrgentWidget', true)
  );

  const [isEventModalOpen, setIsEventModalOpen] = createSignal(false);
  const [modalDefaultDate, setModalDefaultDate] = createSignal<string | undefined>();
  const [modalDefaultTime, setModalDefaultTime] = createSignal<string | undefined>();
  const [editingEvent, setEditingEvent] = createSignal<CalendarEvent | null>(null);

  const [inspectedTask, setInspectedTask] = createSignal<Task | null>(null);
  const [, setInspectedTaskColumns] = createSignal<KanbanColumn[]>([]);

  const [isQuickTaskOpen, setIsQuickTaskOpen] = createSignal(false);
  const [quickTaskScheduledDate, setQuickTaskScheduledDate] = createSignal<string | undefined>();

  const [isLoading, setIsLoading] = createSignal(false);

  createEffect(() => writePref('activeSubTab', activeSubTab()));
  createEffect(() => writePref('showProjectsSection', showProjectsSection()));
  createEffect(() => writePref('showBriefingCard', showBriefingCard()));
  createEffect(() => writePref('showTimeBlockingCard', showTimeBlockingCard()));
  createEffect(() => writePref('showUpcomingWidget', showUpcomingWidget()));
  createEffect(() => writePref('showUrgentWidget', showUrgentWidget()));

  const fetchCalendarChannels = async () => {
    try {
      const [eventsList, weekData] = await Promise.all([
        cockpitService.listCalendarEvents(),
        cockpitService.getWeekSchedule(weekStart()),
      ]);
      setAllEvents(eventsList);
      setWeekSchedule(weekData);
    } catch (e) {
      console.error('Failed to refresh calendar channels:', e);
    }
  };

  const fetchTaskChannels = async () => {
    try {
      const [data, tasksList] = await Promise.all([
        cockpitService.getCockpitData(),
        invoke<Task[]>('list_all_tasks').catch(() => [] as Task[]),
      ]);
      setCockpitData(data);
      setAllTasks(tasksList || []);
    } catch (e) {
      console.error('Failed to refresh task channels:', e);
    }
  };

  const fetchCockpit = async () => {
    setIsLoading(true);
    try {
      await Promise.all([fetchTaskChannels(), fetchCalendarChannels()]);
    } catch (e: any) {
      console.error('Failed to load cockpit data:', e);
      toastStore.error('Nie udało się załadować danych Kokpitu Dnia');
    } finally {
      setIsLoading(false);
    }
  };

  const handleNavigateWeek = async (target: 'prev' | 'today' | 'next') => {
    const nextStart =
      target === 'today'
        ? getMondayOfWeek()
        : shiftDateDays(weekStart(), target === 'prev' ? -7 : 7);
    setWeekStart(nextStart);
    try {
      const weekData = await cockpitService.getWeekSchedule(nextStart);
      setWeekSchedule(weekData);
    } catch (e: any) {
      toastStore.error(`Błąd zmiany tygodnia: ${e}`);
    }
  };

  onMount(() => {
    fetchCockpit();

    let disposed = false;
    let taskRefreshTimer: number | undefined;
    let calendarRefreshTimer: number | undefined;
    const unlisteners: Array<() => void> = [];

    const scheduleChannelRefresh = (channel: 'tasks' | 'calendar') => {
      if (disposed) return;
      if (channel === 'calendar') {
        if (calendarRefreshTimer !== undefined) {
          window.clearTimeout(calendarRefreshTimer);
        }
        calendarRefreshTimer = window.setTimeout(() => {
          calendarRefreshTimer = undefined;
          if (!disposed) {
            void fetchCalendarChannels();
          }
        }, 250);
      } else {
        if (taskRefreshTimer !== undefined) {
          window.clearTimeout(taskRefreshTimer);
        }
        taskRefreshTimer = window.setTimeout(() => {
          taskRefreshTimer = undefined;
          if (!disposed) {
            void fetchTaskChannels();
          }
        }, 250);
      }
    };

    const syncEvents = [
      'task-created',
      'task-updated',
      'task-moved',
      'task-deleted',
      'task-relations-updated',
      'calendar-updated',
    ] as const;

    for (const eventName of syncEvents) {
      listen(eventName, () => {
        const channel = classifyCockpitSyncChannel(eventName);
        if (channel) {
          scheduleChannelRefresh(channel);
        }
      })
        .then((unlisten) => {
          if (disposed) {
            unlisten();
          } else {
            unlisteners.push(unlisten);
          }
        })
        .catch(() => {});
    }

    onCleanup(() => {
      disposed = true;
      if (taskRefreshTimer !== undefined) {
        window.clearTimeout(taskRefreshTimer);
      }
      if (calendarRefreshTimer !== undefined) {
        window.clearTimeout(calendarRefreshTimer);
      }
      for (const unlisten of unlisteners) {
        unlisten();
      }
    });
  });

  const openInspectTask = async (task: Task) => {
    setInspectedTask(task);
    if (task.project_id) {
      try {
        const cols = await invoke<KanbanColumn[]>('list_columns', { projectId: task.project_id });
        setInspectedTaskColumns(cols || []);
      } catch {
        setInspectedTaskColumns([]);
      }
    } else {
      setInspectedTaskColumns([]);
    }
  };

  const handleSaveInspectedTask = async (updatedTask: Task) => {
    try {
      await invoke('update_task', { task: updatedTask });
      setInspectedTask(null);
      toastStore.success('Zaktualizowano zadanie');
      fetchCockpit();
    } catch (e: any) {
      console.error('Failed to update task:', e);
      toastStore.error(`Błąd zapisu zadania: ${e}`);
    }
  };

  const handleToggleComplete = async (taskId: string) => {
    try {
      await cockpitService.quickCompleteTask(taskId);
      toastStore.success('Zaktualizowano stan zadania');
      fetchCockpit();
    } catch (e: any) {
      console.error('Failed to toggle task:', e);
      toastStore.error(`Błąd zmiany stanu zadania: ${e}`);
    }
  };

  const handleScheduleTask = async (taskId: string, targetDate: string | null) => {
    try {
      await cockpitService.scheduleTask(taskId, targetDate);
      toastStore.success(targetDate ? `Zaplanowano zadanie na ${targetDate}` : 'Wyczyszczono termin zadania');
      fetchCockpit();
    } catch (e: any) {
      console.error('Failed to schedule task:', e);
      toastStore.error(`Błąd planowania zadania: ${e}`);
    }
  };

  const handleTimeBlockTask = async (task: Task, date: string, startTime: string) => {
    try {
      await cockpitService.scheduleTask(task.id, date);
      const parsed = splitDateTime(`${date}T${startTime}`);
      const startMin = parsed.minutes ?? 9 * 60;
      const endMin = Math.min(23 * 60 + 59, startMin + 60);
      const endTime = minutesToHHMM(endMin);
      const proj = cockpitData()?.projects.find((p) => p.id === task.project_id);

      await cockpitService.createCalendarEvent({
        title: task.title,
        description: task.description || '',
        event_date: `${date}T${startTime}`,
        end_date: `${date}T${endTime}`,
        event_type: 'event',
        project_id: task.project_id || null,
        color: proj?.color || '#6366f1',
        all_day: false,
        location: '',
      });

      toastStore.success(`Zaplanowano „${task.title}” na ${date} (${startTime}–${endTime})`);
      fetchCockpit();
    } catch (e: any) {
      console.error('Failed to time-block task:', e);
      toastStore.error(`Błąd planowania bloku czasu: ${e}`);
    }
  };

  const handleApplyFocusBlock = async (block: SuggestedFocusBlock) => {
    try {
      await cockpitService.scheduleTask(block.task.id, block.date);
      await cockpitService.createCalendarEvent({
        title: `Focus: ${block.task.title}`,
        description: block.task.description || '',
        event_date: `${block.date}T${block.startTime}`,
        end_date: `${block.date}T${block.endTime}`,
        event_type: 'event',
        project_id: block.task.project_id || null,
        color: block.projectColor || '#6366f1',
        all_day: false,
        location: '',
      });
      toastStore.success(
        `Zaplanowano blok fokusu „${block.task.title}” (${block.startTime}–${block.endTime})`
      );
      await fetchCockpit();
    } catch (e: any) {
      toastStore.error(`Nie udało się zastosować bloku fokusu: ${e?.message || e}`);
    }
  };

  const handleSetTargetDate = async (projectId: string, date: string | null) => {
    try {
      await cockpitService.setProjectTargetDate(projectId, date);
      toastStore.success(date ? `Ustawiono termin oddania projektu na ${date}` : 'Usunięto deadline projektu');
      fetchCockpit();
    } catch (e: any) {
      console.error('Failed to set target date:', e);
      toastStore.error(`Błąd ustawiania terminu: ${e}`);
    }
  };

  const handleQuickAddTask = async (title: string, projectId: string) => {
    try {
      const cols = await invoke<KanbanColumn[]>('list_columns', { projectId });
      const targetCol = cols.find((c) => c.is_start) || cols[0];
      if (!targetCol) {
        toastStore.error('Brak kolumn w wybranym projekcie');
        return;
      }

      const todayStr = formatLocalDate(new Date());

      await invoke<Task>('create_task', {
        projectId,
        columnId: targetCol.id,
        title,
        description: '',
        priority: 'medium',
        source: 'ui',
        assigneeId: null,
        dueDate: todayStr,
        estimatedHours: null,
        sprintId: null,
      });

      toastStore.success('Dodano zadanie do projektu na dziś');
      fetchCockpit();
    } catch (e: any) {
      console.error('Failed to quick add task:', e);
      toastStore.error(`Błąd dodawania zadania: ${e}`);
    }
  };

  const handleSaveEvent = async (eventPayload: Partial<CalendarEvent>) => {
    try {
      if (eventPayload.id) {
        await cockpitService.updateCalendarEvent(eventPayload as CalendarEvent);
        toastStore.success('Zaktualizowano wydarzenie');
      } else {
        await cockpitService.createCalendarEvent(eventPayload);
        toastStore.success('Dodano nowe wydarzenie');
      }
      setEditingEvent(null);
      fetchCockpit();
    } catch (e: any) {
      console.error('Failed to save event:', e);
      toastStore.error(`Błąd zapisu wydarzenia: ${e}`);
    }
  };

  const handleUpdateEvent = async (ev: CalendarEvent) => {
    try {
      await cockpitService.updateCalendarEvent(ev);
      toastStore.success('Zaktualizowano termin wydarzenia');
      fetchCockpit();
    } catch (e: any) {
      console.error('Failed to update event:', e);
      toastStore.error(`Błąd aktualizacji wydarzenia: ${e}`);
    }
  };

  const openNewEventModal = (date?: string, time?: string) => {
    setEditingEvent(null);
    setModalDefaultDate(date);
    setModalDefaultTime(time);
    setIsEventModalOpen(true);
  };

  const openEditEventModal = (ev: CalendarEvent) => {
    setEditingEvent(ev);
    setModalDefaultDate(undefined);
    setModalDefaultTime(undefined);
    setIsEventModalOpen(true);
  };

  const openQuickTaskForDate = (date?: string) => {
    setQuickTaskScheduledDate(date);
    setIsQuickTaskOpen(true);
  };

  const handleImportIcs = async () => {
    try {
      const count = await cockpitService.pickAndImportIcs(selectedProjectId() || undefined);
      if (count > 0) {
        toastStore.success(`Zaimportowano ${count} wydarzeń z pliku .ics`);
        fetchCockpit();
      } else {
        toastStore.info('Brak nowych wydarzeń do zaimportowania');
      }
    } catch (e: any) {
      toastStore.error(`Błąd importu .ics: ${e}`);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    try {
      await cockpitService.deleteCalendarEvent(eventId);
      toastStore.info('Usunięto wydarzenie');
      fetchCockpit();
    } catch (e: any) {
      console.error('Failed to delete event:', e);
      toastStore.error(`Błąd usuwania wydarzenia: ${e}`);
    }
  };

  const formattedToday = () => {
    const now = new Date();
    return now.toLocaleDateString('pl-PL', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  };

  const getProject = (projectId?: string | null) => {
    if (!projectId) return undefined;
    return cockpitData()?.projects.find((p) => p.id === projectId);
  };

  return (
    <div class="cockpit-container">
      {/* Header */}
      <header class="cockpit-header">
        <div class="cockpit-greeting">
          <div class="cockpit-title-row">
            <h1 class="cockpit-title">Dzień dobry!</h1>
            <span class="cockpit-date-badge">
              <Sun size={14} color="#f59e0b" />
              {formattedToday()}
            </span>
          </div>
          <p class="cockpit-subtitle">
            Twój osobisty kokpit operacyjny — postępy projektów, zadania na dziś i rozkład tygodnia.
          </p>
        </div>

        <div class="cockpit-header-actions">
          {/* Subtabs Selector */}
          <div class="cockpit-subtabs">
            <button
              type="button"
              class="cockpit-subtab-btn"
              classList={{ active: activeSubTab() === 'my_day' }}
              onClick={() => setActiveSubTab('my_day')}
            >
              <Sun size={15} />
              Mój Dzień
            </button>
            <button
              type="button"
              class="cockpit-subtab-btn"
              classList={{ active: activeSubTab() === 'week' }}
              onClick={() => setActiveSubTab('week')}
            >
              <CalendarDays size={15} />
              Układ Tygodnia
            </button>
            <button
              type="button"
              class="cockpit-subtab-btn"
              classList={{ active: activeSubTab() === 'calendar' }}
              onClick={() => setActiveSubTab('calendar')}
            >
              <Calendar size={15} />
              Kalendarz
            </button>
          </div>

          <button
            type="button"
            class="cockpit-action-btn"
            onClick={() => openNewEventModal()}
          >
            <Plus size={15} />
            Wydarzenie / Spotkanie
          </button>

          <button
            type="button"
            class="project-card-action-btn"
            onClick={fetchCockpit}
            title="Odśwież dane"
          >
            <RefreshCw size={13} classList={{ 'spin-animation': isLoading() }} />
          </button>
        </div>
      </header>

      {/* Main Content Switcher */}
      <Show when={cockpitData()} fallback={<div class="cockpit-empty-state"><p>Ładowanie kokpitu...</p></div>}>
        <Switch>
          {/* 1. MÓJ DZIEŃ (Progresy Projektów + Zadania na Dziś + Collapsible Widżety) */}
          <Match when={activeSubTab() === 'my_day'}>
            <MorningBriefingCard
              tasks={allTasks()}
              events={allEvents()}
              projects={cockpitData()!.projects}
              expanded={showBriefingCard()}
              onToggleExpanded={() => setShowBriefingCard((v) => !v)}
              onOpenTask={openInspectTask}
              onApplyFocusBlock={handleApplyFocusBlock}
            />

            <TimeBlockingCard
              tasks={allTasks()}
              events={allEvents()}
              expanded={showTimeBlockingCard()}
              onToggleExpanded={() => setShowTimeBlockingCard((v) => !v)}
            />

            {/* Top: Projects Progress & Deadlines (collapsible) */}
            <section>
              <div class="cockpit-section-header">
                <button
                  type="button"
                  class="cockpit-collapsible-btn"
                  onClick={() => setShowProjectsSection((v) => !v)}
                  aria-expanded={showProjectsSection()}
                >
                  <Show when={showProjectsSection()} fallback={<ChevronDown size={16} />}>
                    <ChevronUp size={16} />
                  </Show>
                  <Target size={18} color="#818cf8" />
                  <h3 class="cockpit-section-title">Kluczowe Projekty & Terminy Oddania</h3>
                </button>
                <span class="cockpit-section-count">
                  {cockpitData()!.projects.length} aktywnych
                </span>
              </div>

              <Show when={showProjectsSection()}>
                <ProjectProgressCards
                  projects={cockpitData()!.projects}
                  selectedProjectId={selectedProjectId()}
                  onFilterProject={setSelectedProjectId}
                  onOpenProject={props.onSelectProject}
                  onSetTargetDate={handleSetTargetDate}
                />
              </Show>
            </section>

            {/* Middle: Today's Focus Tasks */}
            <section style={{ 'margin-top': '4px' }}>
              <TodayTasksSection
                tasks={cockpitData()!.today_tasks}
                projects={cockpitData()!.projects}
                selectedProjectId={selectedProjectId()}
                onToggleComplete={handleToggleComplete}
                onScheduleTask={handleScheduleTask}
                onQuickAddTask={handleQuickAddTask}
                onOpenTaskDetails={openInspectTask}
              />
            </section>

            {/* Bottom: Collapsible Upcoming Events & Urgent Tasks */}
            <section class="cockpit-widgets-grid">
              {/* Upcoming Events */}
              <div class="cockpit-widget-card">
                <div class="cockpit-section-header" style={{ 'margin-bottom': showUpcomingWidget() ? '10px' : '0' }}>
                  <button
                    type="button"
                    class="cockpit-collapsible-btn"
                    onClick={() => setShowUpcomingWidget((v) => !v)}
                    aria-expanded={showUpcomingWidget()}
                  >
                    <Show when={showUpcomingWidget()} fallback={<ChevronDown size={15} />}>
                      <ChevronUp size={15} />
                    </Show>
                    <Clock size={16} color="#38bdf8" />
                    <h4 class="cockpit-section-title" style={{ 'font-size': '15px' }}>
                      Nadchodzące Wydarzenia
                    </h4>
                  </button>
                  <span class="cockpit-section-count">{cockpitData()!.upcoming_events.length}</span>
                </div>

                <Show when={showUpcomingWidget()}>
                  <Show
                    when={cockpitData()!.upcoming_events.length > 0}
                    fallback={<p class="cockpit-widget-empty">Brak nadchodzących wydarzeń.</p>}
                  >
                    <div class="cockpit-widget-list">
                      <For each={cockpitData()!.upcoming_events.slice(0, 8)}>
                        {(ev) => {
                          const proj = getProject(ev.project_id);
                          return (
                            <div
                              class="cockpit-widget-row clickable"
                              style={{ 'border-left': `3px solid ${ev.color || '#6366f1'}` }}
                              onClick={() => openEditEventModal(ev)}
                            >
                              <div class="cockpit-widget-row-main">
                                <span class="cockpit-widget-row-title">{ev.title}</span>
                                <span class="cockpit-widget-row-meta">
                                  {formatShortDate(ev.event_date)} • {formatEventTimeRange(ev)}
                                  <Show when={ev.location}>
                                    <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '3px', 'margin-left': '6px' }}>
                                      <MapPin size={10} />
                                      {ev.location}
                                    </span>
                                  </Show>
                                </span>
                              </div>
                              <Show when={proj}>
                                <span class="project-tag-pill" style={{ color: proj!.color, 'font-size': '10px' }}>
                                  {proj!.name}
                                </span>
                              </Show>
                            </div>
                          );
                        }}
                      </For>
                    </div>
                  </Show>
                </Show>
              </div>

              {/* Urgent Tasks */}
              <div class="cockpit-widget-card">
                <div class="cockpit-section-header" style={{ 'margin-bottom': showUrgentWidget() ? '10px' : '0' }}>
                  <button
                    type="button"
                    class="cockpit-collapsible-btn"
                    onClick={() => setShowUrgentWidget((v) => !v)}
                    aria-expanded={showUrgentWidget()}
                  >
                    <Show when={showUrgentWidget()} fallback={<ChevronDown size={15} />}>
                      <ChevronUp size={15} />
                    </Show>
                    <AlertTriangle size={16} color="#f59e0b" />
                    <h4 class="cockpit-section-title" style={{ 'font-size': '15px' }}>
                      Pilne Zadania
                    </h4>
                  </button>
                  <span class="cockpit-section-count">{cockpitData()!.urgent_tasks.length}</span>
                </div>

                <Show when={showUrgentWidget()}>
                  <Show
                    when={cockpitData()!.urgent_tasks.length > 0}
                    fallback={<p class="cockpit-widget-empty">Brak pilnych zadań o wysokim priorytecie.</p>}
                  >
                    <div class="cockpit-widget-list">
                      <For each={cockpitData()!.urgent_tasks.slice(0, 8)}>
                        {(task) => {
                          const proj = getProject(task.project_id);
                          const isCompleted = () => !!task.completed_at;
                          return (
                            <div
                              class="cockpit-widget-row clickable"
                              style={{ 'border-left': `3px solid ${proj?.color || '#f59e0b'}` }}
                              onClick={() => openInspectTask(task)}
                              title="Kliknij, aby otworzyć szczegóły zadania"
                            >
                              <button
                                type="button"
                                class="task-checkbox-btn task-check-btn mini-task-check-btn"
                                classList={{ checked: isCompleted() }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleComplete(task.id);
                                }}
                                title={isCompleted() ? 'Cofnij ukończenie' : 'Oznacz jako ukończone'}
                                aria-label={isCompleted() ? 'Cofnij ukończenie' : 'Oznacz jako ukończone'}
                              >
                                <Show when={isCompleted()}>
                                  <Check size={11} stroke-width={3} />
                                </Show>
                              </button>

                              <div class="cockpit-widget-row-main">
                                <span
                                  class="cockpit-widget-row-title"
                                  style={{ 'text-decoration': isCompleted() ? 'line-through' : 'none' }}
                                >
                                  <Show when={task.short_id}>
                                    <span class="task-short-id-inline">#{task.short_id}</span>
                                  </Show>
                                  {task.title}
                                </span>
                                <span class="cockpit-widget-row-meta">
                                  {proj?.name || 'Projekt'}
                                  {task.due_date ? ` • Termin: ${formatShortDate(task.due_date)}` : ''}
                                </span>
                              </div>

                              <span class={`priority-pill priority-${task.priority}`}>{task.priority}</span>
                            </div>
                          );
                        }}
                      </For>
                    </div>
                  </Show>
                </Show>
              </div>
            </section>
          </Match>

          {/* 2. UKŁAD TYGODNIA (Weekly Timetable) */}
          <Match when={activeSubTab() === 'week'}>
            <WeeklyPlannerView
              weekSchedule={weekSchedule().length > 0 ? weekSchedule() : cockpitData()!.week_schedule}
              projects={cockpitData()!.projects}
              onToggleCompleteTask={handleToggleComplete}
              onPostponeTask={handleScheduleTask}
              onInspectTask={openInspectTask}
              onAddTaskForDay={(date) => openQuickTaskForDate(date)}
              onAddEventForDay={(date, time) => openNewEventModal(date, time)}
              onEditEvent={openEditEventModal}
              onUpdateEvent={handleUpdateEvent}
              onTimeBlockTask={handleTimeBlockTask}
              onNavigateWeek={handleNavigateWeek}
            />
          </Match>

          {/* 3. KALENDARZ & WYDARZENIA (Calendar Grid) */}
          <Match when={activeSubTab() === 'calendar'}>
            <CalendarEventsView
              events={allEvents()}
              tasks={allTasks()}
              projects={cockpitData()!.projects}
              onAddEvent={(date) => openNewEventModal(date)}
              onAddTask={(date) => openQuickTaskForDate(date)}
              onEditEvent={openEditEventModal}
              onDeleteEvent={handleDeleteEvent}
              onInspectTask={openInspectTask}
              onToggleCompleteTask={handleToggleComplete}
              onImportIcs={handleImportIcs}
            />
          </Match>
        </Switch>
      </Show>

      {/* Modal: Create / Edit Event */}
      <CreateEventModal
        isOpen={isEventModalOpen()}
        projects={cockpitData()?.projects || []}
        defaultDate={modalDefaultDate()}
        defaultTime={modalDefaultTime()}
        editingEvent={editingEvent()}
        onClose={() => {
          setIsEventModalOpen(false);
          setEditingEvent(null);
        }}
        onSave={handleSaveEvent}
        onDelete={handleDeleteEvent}
      />

      {/* Modal: Quick Task scheduled to specific day */}
      <QuickTaskModal
        isOpen={isQuickTaskOpen()}
        projects={cockpitData()?.projects || []}
        activeProjectId={selectedProjectId()}
        defaultScheduledDate={quickTaskScheduledDate()}
        onClose={() => setIsQuickTaskOpen(false)}
        onTaskCreated={fetchCockpit}
      />

      {/* Modal: Inspect / Edit Task Details */}
      <Show when={inspectedTask()}>
        {(task) => (
          <TaskModal
            task={task()}
            onClose={() => setInspectedTask(null)}
            onSave={handleSaveInspectedTask}
          />
        )}
      </Show>
    </div>
  );
};

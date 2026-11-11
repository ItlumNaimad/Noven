import { type Component, createSignal, onMount, Show, Switch, Match } from 'solid-js';
import {
  Sun,
  CalendarDays,
  Calendar,
  Plus,
  Target,
  RefreshCw,
} from 'lucide-solid';
import { ProjectProgressCards } from './ProjectProgressCards';
import { TodayTasksSection } from './TodayTasksSection';
import { WeeklyPlannerView } from './WeeklyPlannerView';
import { CalendarEventsView } from './CalendarEventsView';
import { CreateEventModal } from './CreateEventModal';
import { cockpitService } from '../../services/cockpitService';
import { toastStore } from '../../services/toastStore';
import { formatLocalDate, getMondayOfWeek, shiftDateDays } from '../../utils/calendarLayout';
import { invoke } from '@tauri-apps/api/core';
import type { DailyCockpitData, CalendarEvent, DaySchedule } from '../../types/cockpit';
import type { Task, KanbanColumn } from '../../types/kanban';
import '../../styles/cockpit.css';

interface DailyCockpitProps {
  onSelectProject: (projectId: string) => void;
  onOpenQuickTask?: () => void;
}

export const DailyCockpit: Component<DailyCockpitProps> = (props) => {
  const [cockpitData, setCockpitData] = createSignal<DailyCockpitData | null>(null);
  const [allEvents, setAllEvents] = createSignal<CalendarEvent[]>([]);
  const [weekStart, setWeekStart] = createSignal<string>(getMondayOfWeek());
  const [weekSchedule, setWeekSchedule] = createSignal<DaySchedule[]>([]);
  const [activeSubTab, setActiveSubTab] = createSignal<'my_day' | 'week' | 'calendar'>('my_day');
  const [selectedProjectId, setSelectedProjectId] = createSignal<string | null>(null);
  const [isEventModalOpen, setIsEventModalOpen] = createSignal(false);
  const [modalDefaultDate, setModalDefaultDate] = createSignal<string | undefined>();
  const [modalDefaultTime, setModalDefaultTime] = createSignal<string | undefined>();
  const [editingEvent, setEditingEvent] = createSignal<CalendarEvent | null>(null);
  const [isLoading, setIsLoading] = createSignal(false);

  const fetchCockpit = async () => {
    setIsLoading(true);
    try {
      const [data, eventsList, weekData] = await Promise.all([
        cockpitService.getCockpitData(),
        cockpitService.listCalendarEvents(),
        cockpitService.getWeekSchedule(weekStart()),
      ]);
      setCockpitData(data);
      setAllEvents(eventsList);
      setWeekSchedule(weekData);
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
  });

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
      // Find columns for project to get default start column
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

      toastStore.success(`Dodano zadanie do projektu na dziś`);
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
          {/* 1. MÓJ DZIEŃ (Progresy Projektów + Zadania na Dziś) */}
          <Match when={activeSubTab() === 'my_day'}>
            {/* Top: Projects Progress & Deadlines */}
            <section>
              <div class="cockpit-section-header">
                <h3 class="cockpit-section-title">
                  <Target size={18} color="#818cf8" />
                  Kluczowe Projekty & Terminy Oddania
                </h3>
                <span class="cockpit-section-count">
                  {cockpitData()!.projects.length} aktywnych
                </span>
              </div>

              <ProjectProgressCards
                projects={cockpitData()!.projects}
                selectedProjectId={selectedProjectId()}
                onFilterProject={setSelectedProjectId}
                onOpenProject={props.onSelectProject}
                onSetTargetDate={handleSetTargetDate}
              />
            </section>

            {/* Bottom: Today's Focus Tasks */}
            <section style={{ 'margin-top': '8px' }}>
              <TodayTasksSection
                tasks={cockpitData()!.today_tasks}
                projects={cockpitData()!.projects}
                selectedProjectId={selectedProjectId()}
                onToggleComplete={handleToggleComplete}
                onScheduleTask={handleScheduleTask}
                onQuickAddTask={handleQuickAddTask}
              />
            </section>
          </Match>

          {/* 2. UKŁAD TYGODNIA (Weekly Timetable) */}
          <Match when={activeSubTab() === 'week'}>
            <WeeklyPlannerView
              weekSchedule={weekSchedule().length > 0 ? weekSchedule() : cockpitData()!.week_schedule}
              projects={cockpitData()!.projects}
              onToggleCompleteTask={handleToggleComplete}
              onPostponeTask={handleScheduleTask}
              onAddTaskForDay={(date) => openNewEventModal(date)}
              onAddEventForDay={(date, time) => openNewEventModal(date, time)}
              onEditEvent={openEditEventModal}
              onNavigateWeek={handleNavigateWeek}
            />
          </Match>

          {/* 3. KALENDARZ & WYDARZENIA (Calendar Grid) */}
          <Match when={activeSubTab() === 'calendar'}>
            <CalendarEventsView
              events={allEvents()}
              projects={cockpitData()!.projects}
              onAddEvent={(date) => openNewEventModal(date)}
              onEditEvent={openEditEventModal}
              onDeleteEvent={handleDeleteEvent}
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
    </div>
  );
};

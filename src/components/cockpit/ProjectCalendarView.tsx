import { type Component, createSignal, createEffect, Show, For, Switch, Match } from 'solid-js';
import {
  Calendar,
  CalendarDays,
  Plus,
  RefreshCw,
  Upload,
  Flag,
  Globe,
  Briefcase,
  Flame,
} from 'lucide-solid';
import { WeeklyPlannerView } from './WeeklyPlannerView';
import { CalendarEventsView } from './CalendarEventsView';
import { CreateEventModal } from './CreateEventModal';
import { cockpitService } from '../../services/cockpitService';
import { toastStore } from '../../services/toastStore';
import { getMondayOfWeek, shiftDateDays } from '../../utils/calendarLayout';
import { invoke } from '@tauri-apps/api/core';
import type { CalendarEvent, CockpitProjectSummary, DaySchedule } from '../../types/cockpit';
import type { Project } from '../../types/kanban';
import '../../styles/cockpit.css';

interface SprintSummary {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
}

interface ProjectCalendarViewProps {
  projectId: string;
  project?: Project;
  projects: Project[];
  onProjectsChange?: () => void;
}

export const ProjectCalendarView: Component<ProjectCalendarViewProps> = (props) => {
  const [subView, setSubView] = createSignal<'week' | 'month'>('week');
  const [includeGlobal, setIncludeGlobal] = createSignal(false);
  const [weekStart, setWeekStart] = createSignal<string>(getMondayOfWeek());
  const [weekSchedule, setWeekSchedule] = createSignal<DaySchedule[]>([]);
  const [events, setEvents] = createSignal<CalendarEvent[]>([]);
  const [projectSummaries, setProjectSummaries] = createSignal<CockpitProjectSummary[]>([]);
  const [sprints, setSprints] = createSignal<SprintSummary[]>([]);
  const [isLoading, setIsLoading] = createSignal(false);

  const [isEventModalOpen, setIsEventModalOpen] = createSignal(false);
  const [modalDefaultDate, setModalDefaultDate] = createSignal<string | undefined>();
  const [modalDefaultTime, setModalDefaultTime] = createSignal<string | undefined>();
  const [editingEvent, setEditingEvent] = createSignal<CalendarEvent | null>(null);

  const loadData = async () => {
    const pid = props.projectId;
    if (!pid) return;
    setIsLoading(true);
    try {
      const ws = weekStart();
      const showGlobal = includeGlobal();
      const [weekData, eventsList, cockpit, projectSprints] = await Promise.all([
        cockpitService.getWeekSchedule(ws, showGlobal ? undefined : pid),
        cockpitService.listCalendarEvents(undefined, undefined, showGlobal ? undefined : pid),
        cockpitService.getCockpitData(),
        invoke<SprintSummary[]>('list_sprints', { projectId: pid }).catch(() => []),
      ]);

      // Jeśli włączone globalne wydarzenia w projekcie, filtrujemy obce projekty (zostają tego projektu + ogólne)
      const filteredEvents = showGlobal
        ? eventsList.filter((e) => !e.project_id || e.project_id === pid)
        : eventsList;
      const filteredWeek = showGlobal
        ? weekData.map((day) => ({
            ...day,
            events: day.events.filter((e) => !e.project_id || e.project_id === pid),
            tasks: day.tasks.filter((t) => t.project_id === pid),
          }))
        : weekData;

      setWeekSchedule(filteredWeek);
      setEvents(filteredEvents);
      setProjectSummaries(cockpit.projects);
      setSprints(projectSprints || []);
    } catch (e: any) {
      console.error('Failed to load project calendar:', e);
      toastStore.error(`Błąd ładowania kalendarza projektu: ${e}`);
    } finally {
      setIsLoading(false);
    }
  };

  createEffect(() => {
    void props.projectId;
    void weekStart();
    void includeGlobal();
    loadData();
  });

  const scopedProjects = (): CockpitProjectSummary[] => {
    const fromCockpit = projectSummaries();
    if (fromCockpit.length > 0) return fromCockpit;
    return props.projects.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      cover_image: p.cover_image,
      short_desc: p.short_desc,
      target_date: p.target_date,
      total_tasks: 0,
      completed_tasks: 0,
      progress_percent: 0,
      days_remaining: null,
      status: 'no_deadline',
    }));
  };

  const activeProjectsOnly = () =>
    scopedProjects().filter((p) => p.id === props.projectId);

  const handleNavigateWeek = (target: 'prev' | 'today' | 'next') => {
    const next =
      target === 'today'
        ? getMondayOfWeek()
        : shiftDateDays(weekStart(), target === 'prev' ? -7 : 7);
    setWeekStart(next);
  };

  const handleToggleComplete = async (taskId: string) => {
    try {
      await cockpitService.quickCompleteTask(taskId);
      toastStore.success('Zaktualizowano stan zadania');
      loadData();
    } catch (e: any) {
      toastStore.error(`Błąd zmiany stanu zadania: ${e}`);
    }
  };

  const handleScheduleTask = async (taskId: string, targetDate: string | null) => {
    try {
      await cockpitService.scheduleTask(taskId, targetDate);
      toastStore.success(targetDate ? `Zaplanowano zadanie na ${targetDate}` : 'Wyczyszczono termin');
      loadData();
    } catch (e: any) {
      toastStore.error(`Błąd planowania zadania: ${e}`);
    }
  };

  const handleSaveEvent = async (eventPayload: Partial<CalendarEvent>) => {
    try {
      if (eventPayload.id) {
        await cockpitService.updateCalendarEvent(eventPayload as CalendarEvent);
        toastStore.success('Zaktualizowano wydarzenie');
      } else {
        await cockpitService.createCalendarEvent({
          ...eventPayload,
          project_id: eventPayload.project_id ?? props.projectId,
        });
        toastStore.success('Dodano wydarzenie do kalendarza projektu');
      }
      setEditingEvent(null);
      loadData();
    } catch (e: any) {
      toastStore.error(`Błąd zapisu wydarzenia: ${e}`);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    try {
      await cockpitService.deleteCalendarEvent(eventId);
      toastStore.info('Usunięto wydarzenie');
      loadData();
    } catch (e: any) {
      toastStore.error(`Błąd usuwania wydarzenia: ${e}`);
    }
  };

  const handleImportIcs = async () => {
    try {
      const count = await cockpitService.pickAndImportIcs(props.projectId);
      if (count > 0) {
        toastStore.success(`Zaimportowano ${count} wydarzeń dla projektu`);
        loadData();
      } else {
        toastStore.info('Brak nowych wydarzeń do zaimportowania');
      }
    } catch (e: any) {
      toastStore.error(`Błąd importu .ics: ${e}`);
    }
  };

  const handleTargetDateChange = async (dateVal: string) => {
    try {
      await cockpitService.setProjectTargetDate(props.projectId, dateVal || null);
      toastStore.success(dateVal ? `Ustawiono deadline projektu na ${dateVal}` : 'Usunięto deadline projektu');
      props.onProjectsChange?.();
      loadData();
    } catch (e: any) {
      toastStore.error(`Błąd aktualizacji deadline: ${e}`);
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

  return (
    <div class="cockpit-container">
      <header class="cockpit-header">
        <div class="cockpit-greeting">
          <div class="cockpit-title-row">
            <Calendar size={20} color={props.project?.color || '#38bdf8'} />
            <h2 class="cockpit-title" style={{ 'font-size': '20px' }}>
              Kalendarz projektu: {props.project?.name || 'Projekt'}
            </h2>
          </div>
          <p class="cockpit-subtitle">
            Plan lekcji i terminarz wydarzeń zsynchronizowany z globalnym Kokpitem oraz notatkami NovumText (@event&#123;&#125;).
          </p>
        </div>

        <div class="cockpit-header-actions" style={{ 'flex-wrap': 'wrap' }}>
          {/* Deadline projektu */}
          <label
            style={{
              display: 'inline-flex',
              'align-items': 'center',
              gap: '6px',
              padding: '5px 10px',
              'border-radius': '8px',
              background: 'rgba(239, 68, 68, 0.08)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              'font-size': '12px',
              color: '#fca5a5',
            }}
            title="Twardy termin oddania projektu"
          >
            <Flag size={13} color="#ef4444" />
            <span>Deadline:</span>
            <input
              type="date"
              class="form-input"
              style={{ width: 'auto', padding: '2px 6px', 'font-size': '12px', height: '24px' }}
              value={props.project?.target_date || ''}
              onChange={(e) => handleTargetDateChange(e.currentTarget.value)}
            />
          </label>

          {/* Przełącznik: tylko projekt vs + ogólne */}
          <button
            type="button"
            class="cockpit-subtab-btn"
            classList={{ active: includeGlobal() }}
            style={{
              border: '1px solid rgba(255,255,255,0.08)',
              background: includeGlobal() ? 'rgba(56, 189, 248, 0.16)' : 'rgba(255,255,255,0.03)',
            }}
            onClick={() => setIncludeGlobal((v) => !v)}
            title="Pokaż również wydarzenia ogólne (bez przypisanego projektu)"
          >
            <Show when={includeGlobal()} fallback={<Briefcase size={14} />}>
              <Globe size={14} color="#38bdf8" />
            </Show>
            {includeGlobal() ? 'Projekt + Ogólne' : 'Tylko ten projekt'}
          </button>

          {/* Subtabs: Plan tygodnia / Kalendarz miesiąca */}
          <div class="cockpit-subtabs">
            <button
              type="button"
              class="cockpit-subtab-btn"
              classList={{ active: subView() === 'week' }}
              onClick={() => setSubView('week')}
            >
              <CalendarDays size={14} />
              Plan tygodnia
            </button>
            <button
              type="button"
              class="cockpit-subtab-btn"
              classList={{ active: subView() === 'month' }}
              onClick={() => setSubView('month')}
            >
              <Calendar size={14} />
              Kalendarz
            </button>
          </div>

          <button type="button" class="cockpit-action-btn" onClick={() => openNewEventModal()}>
            <Plus size={14} />
            Wydarzenie
          </button>

          <button
            type="button"
            class="project-card-action-btn"
            onClick={handleImportIcs}
            title="Importuj wydarzenia z pliku .ics do tego projektu"
          >
            <Upload size={13} />
            .ics
          </button>

          <button
            type="button"
            class="project-card-action-btn"
            onClick={loadData}
            title="Odśwież"
          >
            <RefreshCw size={13} classList={{ 'spin-animation': isLoading() }} />
          </button>
        </div>
      </header>

      {/* Pasek Sprintów projektu jako punkty odniesienia */}
      <Show when={sprints().length > 0}>
        <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex-wrap': 'wrap' }}>
          <span style={{ 'font-size': '11px', color: '#94a3b8', 'font-weight': '700', display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
            <Flame size={12} color="#f59e0b" />
            Sprinty projektu:
          </span>
          <For each={sprints().slice(0, 6)}>
            {(sp) => (
              <span
                style={{
                  'font-size': '11px',
                  padding: '3px 8px',
                  'border-radius': '6px',
                  background: sp.is_active ? 'rgba(245, 158, 11, 0.16)' : 'rgba(255, 255, 255, 0.04)',
                  border: sp.is_active ? '1px solid rgba(245, 158, 11, 0.4)' : '1px solid rgba(255, 255, 255, 0.08)',
                  color: sp.is_active ? '#fcd34d' : '#cbd5e1',
                }}
              >
                {sp.name}: {sp.start_date} → {sp.end_date}
              </span>
            )}
          </For>
        </div>
      </Show>

      <Switch>
        <Match when={subView() === 'week'}>
          <WeeklyPlannerView
            weekSchedule={weekSchedule()}
            projects={scopedProjects()}
            onToggleCompleteTask={handleToggleComplete}
            onPostponeTask={handleScheduleTask}
            onAddEventForDay={(date, time) => openNewEventModal(date, time)}
            onEditEvent={openEditEventModal}
            onNavigateWeek={handleNavigateWeek}
          />
        </Match>
        <Match when={subView() === 'month'}>
          <CalendarEventsView
            events={events()}
            projects={activeProjectsOnly()}
            onAddEvent={(date) => openNewEventModal(date)}
            onEditEvent={openEditEventModal}
            onDeleteEvent={handleDeleteEvent}
            onImportIcs={handleImportIcs}
          />
        </Match>
      </Switch>

      <CreateEventModal
        isOpen={isEventModalOpen()}
        projects={scopedProjects()}
        defaultDate={modalDefaultDate()}
        defaultTime={modalDefaultTime()}
        defaultProjectId={props.projectId}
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

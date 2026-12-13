import {
  type Component,
  createSignal,
  createMemo,
  createEffect,
  For,
  Show,
  onMount,
  onCleanup,
} from 'solid-js';
import {
  Clock,
  Plus,
  Flag,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Calendar,
  LayoutGrid,
  MapPin,
  Check,
  ZoomIn,
  ZoomOut,
  ArrowLeft,
  Filter,
  Eye,
  EyeOff,
} from 'lucide-solid';
import type { CalendarEvent, DaySchedule, CockpitProjectSummary } from '../../types/cockpit';
import type { Task } from '../../types/kanban';
import {
  adaptivePxToMinutes,
  buildAdaptiveTimetableMetrics,
  buildResizedEventEnd,
  buildShiftedEventDates,
  computeAdaptiveTimetableLayout,
  computeWeekHourBounds,
  formatEventTimeRange,
  formatLocalDate,
  formatShortDate,
  minutesToAdaptivePx,
  minutesToHHMM,
  snapMinutesFromOffset,
} from '../../utils/calendarLayout';

interface WeeklyPlannerViewProps {
  weekSchedule: DaySchedule[];
  projects: CockpitProjectSummary[];
  lockedProjectId?: string | null;
  onToggleCompleteTask: (taskId: string) => void;
  onPostponeTask: (taskId: string, targetDate: string) => void;
  onInspectTask?: (task: Task) => void;
  onAddTaskForDay?: (date: string) => void;
  onAddEventForDay: (date: string, defaultTime?: string) => void;
  onEditEvent?: (event: CalendarEvent) => void;
  onUpdateEvent?: (event: CalendarEvent) => Promise<void> | void;
  onTimeBlockTask?: (task: Task, date: string, startTime: string) => Promise<void> | void;
  onNavigateWeek?: (target: 'prev' | 'today' | 'next') => void;
}

type ViewMode = 'timetable' | 'cards';
type DayRangeMode = 'day' | '3days' | 'workweek' | 'week';
type VisibleHourRange = 'auto' | '08-20' | '07-22' | '00-24';

const ZOOM_PRESETS = [
  { label: 'Kompaktowy', px: 44 },
  { label: 'Standard', px: 68 },
  { label: 'Rozszerzony', px: 104 },
  { label: 'Fokus', px: 140 },
] as const;

const EVENT_TYPE_FILTERS: { type: CalendarEvent['event_type']; label: string; color: string }[] = [
  { type: 'meeting', label: 'Spotkanie', color: '#38bdf8' },
  { type: 'lecture', label: 'Zajęcia', color: '#a855f7' },
  { type: 'deadline', label: 'Deadline', color: '#ef4444' },
  { type: 'exam', label: 'Egzamin', color: '#f59e0b' },
  { type: 'call', label: 'Konsultacje', color: '#10b981' },
  { type: 'event', label: 'Inne', color: '#6366f1' },
];

const STORAGE_PREFIX = 'noven.cockpit.weekly.';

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
    // ignore storage quota errors
  }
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

export const WeeklyPlannerView: Component<WeeklyPlannerViewProps> = (props) => {
  const [viewMode, setViewMode] = createSignal<ViewMode>(readPref<ViewMode>('viewMode', 'timetable'));
  const [dayRange, setDayRange] = createSignal<DayRangeMode>(readPref<DayRangeMode>('dayRange', 'week'));
  const [hourHeightPx, setHourHeightPx] = createSignal<number>(readPref<number>('hourHeightPx', 68));
  const [expandedHour, setExpandedHour] = createSignal<number | null>(readPref<number | null>('expandedHour', null));
  const [visibleHourRange, setVisibleHourRange] = createSignal<VisibleHourRange>(
    readPref<VisibleHourRange>('visibleHourRange', 'auto')
  );
  const [hideCompletedTasks, setHideCompletedTasks] = createSignal<boolean>(
    readPref<boolean>('hideCompletedTasks', false)
  );
  const [showProjectDeadlines, setShowProjectDeadlines] = createSignal<boolean>(
    readPref<boolean>('showProjectDeadlines', true)
  );
  const [selectedProjectFilter, setSelectedProjectFilter] = createSignal<string>(
    readPref<string>('selectedProjectFilter', '')
  );
  const [selectedEventTypes, setSelectedEventTypes] = createSignal<CalendarEvent['event_type'][]>(
    readPref<CalendarEvent['event_type'][]>('selectedEventTypes', [])
  );

  const [focusedDate, setFocusedDate] = createSignal<string>(formatLocalDate(new Date()));
  const [expandedDayStrips, setExpandedDayStrips] = createSignal<Record<string, boolean>>({});
  const [dragPayload, setDragPayload] = createSignal<
    { kind: 'task'; task: Task } | { kind: 'event'; event: CalendarEvent } | null
  >(null);
  const [dragOverDate, setDragOverDate] = createSignal<string | null>(null);
  const [dropPreview, setDropPreview] = createSignal<{
    date: string;
    minutes: number;
    topPx: number;
    label: string;
  } | null>(null);
  const [resizingState, setResizingState] = createSignal<{
    eventId: string;
    date: string;
    previewEndMinutes: number;
    previewHeightPx: number;
  } | null>(null);

  let justResizedEventId: string | null = null;
  let scrollBodyRef: HTMLDivElement | undefined;
  let didInitialAutoScroll = false;

  const [nowMinutes, setNowMinutes] = createSignal<number>(
    new Date().getHours() * 60 + new Date().getMinutes()
  );

  // Persist user preferences
  createEffect(() => writePref('viewMode', viewMode()));
  createEffect(() => writePref('dayRange', dayRange()));
  createEffect(() => writePref('hourHeightPx', hourHeightPx()));
  createEffect(() => writePref('expandedHour', expandedHour()));
  createEffect(() => writePref('visibleHourRange', visibleHourRange()));
  createEffect(() => writePref('hideCompletedTasks', hideCompletedTasks()));
  createEffect(() => writePref('showProjectDeadlines', showProjectDeadlines()));
  createEffect(() => writePref('selectedProjectFilter', selectedProjectFilter()));
  createEffect(() => writePref('selectedEventTypes', selectedEventTypes()));

  // Keep focusedDate valid for current weekSchedule
  createEffect(() => {
    const schedule = props.weekSchedule;
    if (!schedule.length) return;
    const cur = focusedDate();
    if (!schedule.some((d) => d.date === cur)) {
      const todayDay = schedule.find((d) => d.is_today);
      setFocusedDate(todayDay ? todayDay.date : schedule[0].date);
    }
  });

  onMount(() => {
    const timer = setInterval(() => {
      const n = new Date();
      setNowMinutes(n.getHours() * 60 + n.getMinutes());
    }, 60000);
    onCleanup(() => clearInterval(timer));
  });

  const getProject = (projectId?: string | null) => {
    if (!projectId) return undefined;
    return props.projects.find((p) => p.id === projectId);
  };

  const isVirtualDeadline = (ev: CalendarEvent) =>
    ev.id.startsWith('deadline-') || ev.id.startsWith('proj-deadline-');

  const filterDayEvents = (events: CalendarEvent[]): CalendarEvent[] => {
    const projFilter = props.lockedProjectId ? '' : selectedProjectFilter();
    const typeFilters = selectedEventTypes();
    const includeDeadlines = showProjectDeadlines();

    return events.filter((ev) => {
      if (!includeDeadlines && isVirtualDeadline(ev)) return false;
      if (projFilter && ev.project_id !== projFilter) return false;
      if (typeFilters.length > 0 && !typeFilters.includes(ev.event_type)) return false;
      return true;
    });
  };

  const filterDayTasks = (tasks: Task[]): Task[] => {
    const projFilter = props.lockedProjectId ? '' : selectedProjectFilter();
    const hideDone = hideCompletedTasks();

    return tasks.filter((t) => {
      if (hideDone && t.completed_at) return false;
      if (projFilter && t.project_id !== projFilter) return false;
      return true;
    });
  };

  const displayedDays = createMemo<DaySchedule[]>(() => {
    const schedule = props.weekSchedule;
    if (!schedule.length) return [];
    if (viewMode() === 'cards') return schedule;

    const mode = dayRange();
    if (mode === 'week') return schedule;
    if (mode === 'workweek') return schedule.slice(0, 5);

    const anchorIdx = Math.max(
      0,
      schedule.findIndex((d) => d.date === focusedDate())
    );
    if (mode === 'day') {
      return [schedule[anchorIdx] || schedule[0]];
    }
    // 3days
    const startIdx = Math.min(anchorIdx, Math.max(0, schedule.length - 3));
    return schedule.slice(startIdx, startIdx + 3);
  });

  const hourBounds = createMemo(() => {
    const range = visibleHourRange();
    if (range === '08-20') return { startHour: 8, endHour: 20 };
    if (range === '07-22') return { startHour: 7, endHour: 22 };
    if (range === '00-24') return { startHour: 0, endHour: 24 };
    return computeWeekHourBounds(displayedDays().map((d) => filterDayEvents(d.events || [])));
  });

  const adaptiveMetrics = createMemo(() => {
    const { startHour, endHour } = hourBounds();
    return buildAdaptiveTimetableMetrics(startHour, endHour, hourHeightPx(), expandedHour());
  });

  const scrollToCurrentTime = () => {
    if (!scrollBodyRef) return;
    const metrics = adaptiveMetrics();
    const targetMinutes = Math.max(metrics.startHour * 60, nowMinutes() - 60);
    const targetTop = Math.max(0, minutesToAdaptivePx(targetMinutes, metrics));
    scrollBodyRef.scrollTo({ top: targetTop, behavior: 'smooth' });
  };

  createEffect(() => {
    const isTimetable = viewMode() === 'timetable';
    const hasDays = displayedDays().length > 0;
    if (isTimetable && hasDays && !didInitialAutoScroll) {
      didInitialAutoScroll = true;
      requestAnimationFrame(() => scrollToCurrentTime());
    }
  });

  const nowTopPx = createMemo(() => {
    const metrics = adaptiveMetrics();
    const cur = nowMinutes();
    if (cur < metrics.startHour * 60 || cur > metrics.endHour * 60) return null;
    return minutesToAdaptivePx(cur, metrics);
  });

  const weekRangeLabel = () => {
    const days = viewMode() === 'timetable' ? displayedDays() : props.weekSchedule;
    if (!days.length) return '';
    const first = days[0].date;
    const last = days[days.length - 1].date;
    if (first === last) {
      return `${days[0].day_name}, ${formatShortDate(first)}.${first.slice(0, 4)}`;
    }
    return `${formatShortDate(first)} – ${formatShortDate(last)}.${last.slice(0, 4)}`;
  };

  const handleEventClick = (ev: CalendarEvent) => {
    if (justResizedEventId === ev.id) {
      justResizedEventId = null;
      return;
    }
    if (isVirtualDeadline(ev)) return;
    props.onEditEvent?.(ev);
  };

  const toggleEventTypeFilter = (type: CalendarEvent['event_type']) => {
    setSelectedEventTypes((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]
    );
  };

  const stepZoom = (direction: -1 | 1) => {
    const current = hourHeightPx();
    const presetIdx = ZOOM_PRESETS.findIndex((p) => p.px === current);
    if (presetIdx >= 0) {
      const nextIdx = Math.max(0, Math.min(ZOOM_PRESETS.length - 1, presetIdx + direction));
      setHourHeightPx(ZOOM_PRESETS[nextIdx].px);
      return;
    }
    const nextPx = Math.max(36, Math.min(180, current + direction * 20));
    setHourHeightPx(nextPx);
  };

  const findTaskById = (taskId: string): Task | undefined => {
    for (const day of props.weekSchedule) {
      const found = (day.tasks || []).find((t) => t.id === taskId);
      if (found) return found;
    }
    return undefined;
  };

  const handleDayHeaderDrop = (e: DragEvent, targetDate: string) => {
    e.preventDefault();
    e.stopPropagation();
    const payload = dragPayload();
    setDragOverDate(null);
    setDropPreview(null);
    setDragPayload(null);

    if (payload?.kind === 'event') {
      const ev = payload.event;
      const startParsed = ev.all_day ? null : ev.event_date;
      if (startParsed && !ev.all_day) {
        const currentStartMin =
          parseInt(startParsed.slice(11, 13) || '9', 10) * 60 +
          parseInt(startParsed.slice(14, 16) || '0', 10);
        const shifted = buildShiftedEventDates(ev, targetDate, currentStartMin);
        props.onUpdateEvent?.({ ...ev, ...shifted });
      }
      return;
    }

    const dtId = e.dataTransfer?.getData('text/plain');
    const tid = payload?.kind === 'task' ? payload.task.id : dtId;
    if (tid) {
      props.onPostponeTask(tid, targetDate);
    }
  };

  const handleHourColumnDragOver = (e: DragEvent, dayDate: string) => {
    e.preventDefault();
    if (dragOverDate() !== dayDate) setDragOverDate(dayDate);

    const colEl = e.currentTarget as HTMLElement;
    const rect = colEl.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;
    const snapStep = expandedHour() !== null || hourHeightPx() >= 104 ? 15 : 30;
    const metrics = adaptiveMetrics();
    const snappedMin = adaptivePxToMinutes(offsetY, metrics, snapStep);
    const snappedMinClamped = Math.min(metrics.endHour * 60 - 15, snappedMin);

    setDropPreview({
      date: dayDate,
      minutes: snappedMinClamped,
      topPx: minutesToAdaptivePx(snappedMinClamped, metrics),
      label: minutesToHHMM(snappedMinClamped),
    });
  };

  const handleHourTaskOrEventDrop = (e: DragEvent, dayDate: string) => {
    e.preventDefault();
    e.stopPropagation();

    const colEl = e.currentTarget as HTMLElement;
    const rect = colEl.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;
    const snapStep = expandedHour() !== null || hourHeightPx() >= 104 ? 15 : 30;
    const metrics = adaptiveMetrics();
    const snappedMin = Math.min(
      metrics.endHour * 60 - 15,
      adaptivePxToMinutes(offsetY, metrics, snapStep)
    );
    const snappedTime = minutesToHHMM(snappedMin);

    const payload = dragPayload();
    const dtTaskId = e.dataTransfer?.getData('text/plain');

    setDragOverDate(null);
    setDropPreview(null);
    setDragPayload(null);

    if (payload?.kind === 'event') {
      const ev = payload.event;
      if (isVirtualDeadline(ev)) return;
      const shifted = buildShiftedEventDates(ev, dayDate, snappedMin);
      props.onUpdateEvent?.({ ...ev, ...shifted });
      return;
    }

    const task = payload?.kind === 'task' ? payload.task : dtTaskId ? findTaskById(dtTaskId) : undefined;
    if (task) {
      if (props.onTimeBlockTask) {
        props.onTimeBlockTask(task, dayDate, snappedTime);
      } else {
        props.onPostponeTask(task.id, dayDate);
      }
    }
  };

  const startResizeEvent = (
    e: PointerEvent,
    ev: CalendarEvent,
    dayDate: string,
    startMinutes: number,
    endMinutes: number,
    startTopPx: number,
    initialHeightPx: number
  ) => {
    if (isVirtualDeadline(ev) || !props.onUpdateEvent) return;
    e.stopPropagation();
    e.preventDefault();

    const startClientY = e.clientY;
    const origEndPx = startTopPx + initialHeightPx;
    const metrics = adaptiveMetrics();
    const snapStep = expandedHour() !== null || hourHeightPx() >= 104 ? 15 : 30;
    const minEndMin = startMinutes + (snapStep === 15 ? 15 : 30);

    setResizingState({
      eventId: ev.id,
      date: dayDate,
      previewEndMinutes: endMinutes,
      previewHeightPx: initialHeightPx,
    });

    const onPointerMove = (moveEv: PointerEvent) => {
      const deltaY = moveEv.clientY - startClientY;
      const targetEndPx = origEndPx + deltaY;
      const rawSnap = adaptivePxToMinutes(targetEndPx, metrics, snapStep);
      const nextEndMin = Math.max(minEndMin, Math.min(23 * 60 + 59, rawSnap));
      const nextEndPx = minutesToAdaptivePx(nextEndMin, metrics);
      setResizingState({
        eventId: ev.id,
        date: dayDate,
        previewEndMinutes: nextEndMin,
        previewHeightPx: Math.max(20, nextEndPx - startTopPx),
      });
    };

    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      const finalState = resizingState();
      setResizingState(null);
      justResizedEventId = ev.id;
      setTimeout(() => {
        if (justResizedEventId === ev.id) justResizedEventId = null;
      }, 150);

      if (finalState && finalState.previewEndMinutes !== endMinutes) {
        const nextEndDate = buildResizedEventEnd(ev, finalState.previewEndMinutes, 15);
        props.onUpdateEvent?.({
          ...ev,
          end_date: nextEndDate,
        });
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const toggleDayStripExpanded = (date: string) => {
    setExpandedDayStrips((prev) => ({
      ...prev,
      [date]: !prev[date],
    }));
  };

  const focusDay = (date: string) => {
    setFocusedDate(date);
    setDayRange('day');
    setViewMode('timetable');
  };

  return (
    <div class="weekly-planner-container">
      {/* Górny pasek nawigacji + Zoom + Zakres kolumn */}
      <div class="weekly-nav-bar">
        <div class="weekly-nav-left">
          <Show when={props.onNavigateWeek}>
            <div class="weekly-nav-arrows">
              <button
                type="button"
                class="calendar-nav-btn"
                onClick={() => props.onNavigateWeek!('prev')}
                title="Poprzedni tydzień"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                class="cockpit-action-btn"
                style={{ padding: '5px 12px', 'font-size': '12px' }}
                onClick={() => props.onNavigateWeek!('today')}
                title="Wróć do bieżącego tygodnia"
              >
                Ten tydzień
              </button>
              <button
                type="button"
                class="calendar-nav-btn"
                onClick={() => props.onNavigateWeek!('next')}
                title="Następny tydzień"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </Show>

          <span class="weekly-range-badge">
            <Calendar size={14} color="var(--accent)" />
            {weekRangeLabel()}
          </span>

          <Show when={viewMode() === 'timetable' && (dayRange() === 'day' || dayRange() === '3days')}>
            <button
              type="button"
              class="timetable-focus-back-btn"
              onClick={() => setDayRange('week')}
              title="Wróć do pełnego widoku 7 dni"
            >
              <ArrowLeft size={13} />
              Powrót do tygodnia
            </button>
          </Show>
        </div>

        <div class="weekly-nav-right">
          {/* Zoom godzinowy (tylko w trybie godzinowym) */}
          <Show when={viewMode() === 'timetable'}>
            <div class="timetable-zoom-controls" title="Skala wysokości godzin">
              <button
                type="button"
                class="timetable-zoom-btn"
                onClick={() => stepZoom(-1)}
                title="Zmniejsz skalę godzinową"
                aria-label="Zmniejsz skalę godzinową"
              >
                <ZoomOut size={13} />
              </button>
              <select
                class="timetable-zoom-select"
                value={String(hourHeightPx())}
                onChange={(e) => setHourHeightPx(parseInt(e.currentTarget.value, 10) || 68)}
                aria-label="Preset wysokości godziny"
              >
                <For each={ZOOM_PRESETS}>
                  {(preset) => (
                    <option value={String(preset.px)}>
                      {preset.label} ({preset.px}px)
                    </option>
                  )}
                </For>
                <Show when={!ZOOM_PRESETS.some((p) => p.px === hourHeightPx())}>
                  <option value={String(hourHeightPx())}>{`Własny (${hourHeightPx()}px)`}</option>
                </Show>
              </select>
              <button
                type="button"
                class="timetable-zoom-btn"
                onClick={() => stepZoom(1)}
                title="Zwiększ skalę godzinową"
                aria-label="Zwiększ skalę godzinową"
              >
                <ZoomIn size={13} />
              </button>
            </div>
          </Show>

          {/* Przełącznik zakresu kolumn + Lista kart */}
          <div class="cockpit-subtabs timetable-range-switcher">
            <button
              type="button"
              class="cockpit-subtab-btn"
              classList={{ active: viewMode() === 'timetable' && dayRange() === 'day' }}
              onClick={() => {
                setViewMode('timetable');
                setDayRange('day');
              }}
              title="Widok skupienia na 1 dniu"
            >
              1 dzień
            </button>
            <button
              type="button"
              class="cockpit-subtab-btn"
              classList={{ active: viewMode() === 'timetable' && dayRange() === '3days' }}
              onClick={() => {
                setViewMode('timetable');
                setDayRange('3days');
              }}
              title="Widok 3 kolejnych dni"
            >
              3 dni
            </button>
            <button
              type="button"
              class="cockpit-subtab-btn"
              classList={{ active: viewMode() === 'timetable' && dayRange() === 'workweek' }}
              onClick={() => {
                setViewMode('timetable');
                setDayRange('workweek');
              }}
              title="Tydzień roboczy (Poniedziałek–Piątek)"
            >
              Pn–Pt
            </button>
            <button
              type="button"
              class="cockpit-subtab-btn"
              classList={{ active: viewMode() === 'timetable' && dayRange() === 'week' }}
              onClick={() => {
                setViewMode('timetable');
                setDayRange('week');
              }}
              title="Pełny tydzień (7 dni)"
            >
              7 dni
            </button>
            <button
              type="button"
              class="cockpit-subtab-btn"
              classList={{ active: viewMode() === 'cards' }}
              onClick={() => setViewMode('cards')}
              title="Widok listy kart i zadań"
            >
              <LayoutGrid size={13} />
              Kartki
            </button>
          </div>
        </div>
      </div>

      {/* Pasek filtrów (projekt, typy wydarzeń, ukończone, deadline'y, zakres godzin) */}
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

          <Show when={viewMode() === 'timetable'}>
            <select
              class="cockpit-filter-select"
              value={visibleHourRange()}
              onChange={(e) => setVisibleHourRange(e.currentTarget.value as VisibleHourRange)}
              aria-label="Zakres godzin"
              title="Zakres godzin siatki"
            >
              <option value="auto">Godziny: Auto (07–22+)</option>
              <option value="08-20">Godziny: 08:00–20:00</option>
              <option value="07-22">Godziny: 07:00–22:00</option>
              <option value="00-24">Godziny: Cała doba (00–24)</option>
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
            title="Pokaż lub ukryj ukończone zadania"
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
            title="Pokaż lub ukryj deadline'y projektów"
          >
            <Flag size={11} />
            Deadline'y projektów
          </button>
        </div>
      </div>

      {/* WIDOK 1: PLAN LEKCJI (GODZINOWY TIMETABLE) */}
      <Show
        when={viewMode() === 'timetable'}
        fallback={
          /* WIDOK 2: KOMPAKTOWA LISTA KART (CARDS) */
          <div class="weekly-days-grid">
            <For each={displayedDays()}>
              {(day) => {
                const dayEvents = () => filterDayEvents(day.events || []);
                const dayTasks = () => filterDayTasks(day.tasks || []);

                return (
                  <div
                    class="weekly-day-col"
                    classList={{
                      'is-today': day.is_today,
                      'drag-over': dragOverDate() === day.date,
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverDate() !== day.date) setDragOverDate(day.date);
                    }}
                    onDragLeave={() => {
                      if (dragOverDate() === day.date) setDragOverDate(null);
                    }}
                    onDrop={(e) => handleDayHeaderDrop(e, day.date)}
                  >
                    <div
                      class="weekly-day-header clickable"
                      onClick={() => focusDay(day.date)}
                      title="Kliknij, aby otworzyć widok godzinowy 1 dnia"
                    >
                      <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center' }}>
                        <span class="weekly-day-name">{day.day_name}</span>
                        <Show when={day.is_today}>
                          <span class="weekly-today-pill">DZIŚ</span>
                        </Show>
                      </div>
                      <span class="weekly-day-date">{formatShortDate(day.date)}</span>
                    </div>

                    <div class="weekly-day-body">
                      <For each={dayEvents()}>
                        {(event) => (
                          <div
                            class="weekly-event-pill"
                            classList={{
                              deadline: event.event_type === 'deadline',
                              clickable: !isVirtualDeadline(event) && !!props.onEditEvent,
                            }}
                            style={{
                              'border-left': `3px solid ${event.color || '#6366f1'}`,
                            }}
                            title={`${formatEventTimeRange(event)} • ${event.title}${event.location ? ` (${event.location})` : ''}`}
                            onClick={() => handleEventClick(event)}
                          >
                            <Show when={event.event_type === 'deadline'} fallback={<Clock size={11} />}>
                              <Flag size={11} color="#ef4444" />
                            </Show>
                            <div style={{ display: 'flex', 'flex-direction': 'column', 'min-width': 0 }}>
                              <span style={{ 'white-space': 'nowrap', overflow: 'hidden', 'text-overflow': 'ellipsis' }}>
                                {event.title}
                              </span>
                              <span style={{ 'font-size': '10px', opacity: 0.78 }}>
                                {formatEventTimeRange(event)}
                                {event.location ? ` • ${event.location}` : ''}
                              </span>
                            </div>
                          </div>
                        )}
                      </For>

                      <For each={dayTasks()}>
                        {(task) => {
                          const proj = getProject(task.project_id);
                          const isCompleted = () => !!task.completed_at;
                          return (
                            <div
                              class="weekly-task-card"
                              classList={{ 'is-completed': isCompleted() }}
                              draggable={true}
                              onDragStart={(e) => {
                                setDragPayload({ kind: 'task', task });
                                e.dataTransfer?.setData('text/plain', task.id);
                              }}
                              onDragEnd={() => {
                                setDragPayload(null);
                                setDragOverDate(null);
                                setDropPreview(null);
                              }}
                              onClick={() => props.onInspectTask?.(task)}
                              style={{
                                opacity: isCompleted() ? 0.58 : dragPayload()?.kind === 'task' && (dragPayload() as { kind: 'task'; task: Task }).task.id === task.id ? 0.45 : 1,
                                'border-left': `3px solid ${proj?.color || getPriorityColor(task.priority)}`,
                              }}
                              title="Kliknij kartę, aby otworzyć szczegóły lub przeciągnij na inny dzień"
                            >
                              <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', gap: '6px' }}>
                                <span style={{ 'font-size': '10px', color: proj?.color || 'var(--text-muted)', 'font-weight': '600' }}>
                                  {proj?.name || 'Zadanie'}
                                </span>
                                <div style={{ display: 'flex', 'align-items': 'center', gap: '5px' }}>
                                  <span class={`priority-pill priority-${task.priority}`} style={{ 'font-size': '9px', padding: '1px 4px' }}>
                                    {task.priority}
                                  </span>
                                  <button
                                    type="button"
                                    class="task-checkbox-btn task-check-btn mini-task-check-btn"
                                    classList={{ checked: isCompleted() }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      props.onToggleCompleteTask(task.id);
                                    }}
                                    title={isCompleted() ? 'Cofnij ukończenie' : 'Oznacz jako ukończone'}
                                    aria-label={isCompleted() ? 'Cofnij ukończenie' : 'Oznacz jako ukończone'}
                                  >
                                    <Show when={isCompleted()}>
                                      <Check size={11} stroke-width={3} />
                                    </Show>
                                  </button>
                                </div>
                              </div>

                              <div
                                class="weekly-task-card-title"
                                classList={{ completed: isCompleted() }}
                              >
                                <Show when={task.short_id}>
                                  <span class="task-short-id-inline">#{task.short_id}</span>
                                </Show>
                                {task.title}
                              </div>
                            </div>
                          );
                        }}
                      </For>

                      <div style={{ display: 'flex', gap: '6px', 'margin-top': 'auto' }}>
                        <Show when={props.onAddTaskForDay}>
                          <button
                            type="button"
                            class="project-card-action-btn"
                            style={{ flex: 1, 'justify-content': 'center' }}
                            onClick={() => props.onAddTaskForDay?.(day.date)}
                            title="Dodaj zadanie zaplanowane na ten dzień"
                          >
                            <Plus size={11} />
                            Zadanie
                          </button>
                        </Show>
                        <button
                          type="button"
                          class="project-card-action-btn"
                          style={{ flex: 1, 'justify-content': 'center' }}
                          onClick={() => props.onAddEventForDay(day.date)}
                          title="Dodaj wydarzenie lub spotkanie w tym dniu"
                        >
                          <Plus size={11} />
                          Wydarz.
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
        }
      >
        <div
          class="timetable-wrapper"
          style={{ '--day-cols': String(Math.max(1, displayedDays().length)) }}
        >
          {/* Wspólny kontener scrollowania utrzymuje równe kolumny nagłówka i godzin */}
          <div class="timetable-scroll-body" ref={scrollBodyRef}>
            {/* Nagłówek dni + Pasek całodniowy / wielodniowy & zadania */}
            <div
              class="timetable-header-row"
              classList={{ 'is-compact-range': displayedDays().length <= 3 }}
            >
              <div class="timetable-gutter-head">
                <Clock size={12} color="var(--text-muted)" />
                <span>Godz.</span>
                <Show when={expandedHour() !== null}>
                  <button
                    type="button"
                    class="timetable-collapse-hour-btn"
                    onClick={() => setExpandedHour(null)}
                    title="Zwiń rozszerzoną godzinę"
                  >
                    Zwiń
                  </button>
                </Show>
              </div>

              <For each={displayedDays()}>
                {(day) => {
                  const dayEvents = createMemo(() => filterDayEvents(day.events || []));
                  const dayTasks = createMemo(() => filterDayTasks(day.tasks || []));
                  const layout = createMemo(() =>
                    computeAdaptiveTimetableLayout(
                      dayEvents(),
                      day.date,
                      hourBounds().startHour,
                      hourBounds().endHour,
                      hourHeightPx(),
                      expandedHour()
                    )
                  );

                  const totalStripItems = () => layout().bannerEvents.length + dayTasks().length;
                  const isStripExpanded = () => !!expandedDayStrips()[day.date];
                  const visibleTasks = () => {
                    if (isStripExpanded() || totalStripItems() <= 3) return dayTasks();
                    const remainingSlots = Math.max(0, 3 - layout().bannerEvents.length);
                    return dayTasks().slice(0, remainingSlots);
                  };
                  const visibleBanners = () => {
                    if (isStripExpanded() || totalStripItems() <= 3) return layout().bannerEvents;
                    return layout().bannerEvents.slice(0, 3);
                  };
                  const hiddenCount = () =>
                    Math.max(0, totalStripItems() - (visibleBanners().length + visibleTasks().length));

                  return (
                    <div
                      class="timetable-day-head-col"
                      classList={{
                        'is-today': day.is_today,
                        'drag-over': dragOverDate() === day.date,
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverDate() !== day.date) setDragOverDate(day.date);
                      }}
                      onDragLeave={() => {
                        if (dragOverDate() === day.date) setDragOverDate(null);
                      }}
                      onDrop={(e) => handleDayHeaderDrop(e, day.date)}
                    >
                      <div
                        class="timetable-day-head-top"
                        onClick={() => focusDay(day.date)}
                        title="Kliknij nagłówek dnia, aby skupić się na widoku 1 dnia"
                      >
                        <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'min-width': 0 }}>
                          <span class="weekly-day-name">{day.day_name}</span>
                          <Show when={day.is_today}>
                            <span class="weekly-today-pill">DZIŚ</span>
                          </Show>
                        </div>
                        <div
                          style={{ display: 'flex', 'align-items': 'center', gap: '4px' }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span class="weekly-day-date">{formatShortDate(day.date)}</span>
                          <Show when={props.onAddTaskForDay}>
                            <button
                              type="button"
                              class="timetable-add-task-mini-btn"
                              onClick={() => props.onAddTaskForDay?.(day.date)}
                              title={`Dodaj zadanie na ${formatShortDate(day.date)}`}
                            >
                              <Plus size={10} />
                              <span>Zadanie</span>
                            </button>
                          </Show>
                          <button
                            type="button"
                            class="timetable-add-mini-btn"
                            onClick={() => props.onAddEventForDay(day.date)}
                            title={`Dodaj wydarzenie w dniu ${formatShortDate(day.date)}`}
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      </div>

                      {/* Pasek całodniowy / wielodniowy + zadania na ten dzień */}
                      <div
                        class="timetable-allday-strip"
                        classList={{ 'is-expanded': isStripExpanded() }}
                      >
                        <For each={visibleBanners()}>
                          {({ event, spanLabel }) => (
                            <div
                              class="timetable-banner-pill"
                              classList={{
                                deadline: event.event_type === 'deadline',
                                clickable: !isVirtualDeadline(event) && !!props.onEditEvent,
                              }}
                              style={{
                                'border-left': `3px solid ${event.color || '#6366f1'}`,
                                background: `${event.color || '#6366f1'}22`,
                              }}
                              title={`${event.title}${spanLabel ? ` (${spanLabel})` : ''}${event.location ? ` • ${event.location}` : ''}`}
                              onClick={() => handleEventClick(event)}
                            >
                              <Show when={event.event_type === 'deadline'}>
                                <Flag size={10} color="#ef4444" />
                              </Show>
                              <span class="timetable-banner-title">{event.title}</span>
                              <Show when={spanLabel}>
                                <span class="timetable-banner-span">{spanLabel}</span>
                              </Show>
                            </div>
                          )}
                        </For>

                        <For each={visibleTasks()}>
                          {(task) => {
                            const proj = getProject(task.project_id);
                            const isCompleted = () => !!task.completed_at;
                            return (
                              <div
                                class="timetable-task-pill"
                                classList={{ 'is-completed': isCompleted() }}
                                draggable={true}
                                onDragStart={(e) => {
                                  setDragPayload({ kind: 'task', task });
                                  e.dataTransfer?.setData('text/plain', task.id);
                                }}
                                onDragEnd={() => {
                                  setDragPayload(null);
                                  setDragOverDate(null);
                                  setDropPreview(null);
                                }}
                                onClick={() => props.onInspectTask?.(task)}
                                style={{
                                  opacity: isCompleted() ? 0.56 : 1,
                                  'border-left': `3px solid ${proj?.color || '#94a3b8'}`,
                                }}
                                title="Kliknij, aby otworzyć szczegóły zadania lub przeciągnij na siatkę godzinową, aby zaplanować blok czasu"
                              >
                                <button
                                  type="button"
                                  class="timetable-task-check-btn task-check-btn"
                                  classList={{ checked: isCompleted() }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    props.onToggleCompleteTask(task.id);
                                  }}
                                  title={isCompleted() ? 'Cofnij ukończenie' : 'Oznacz jako ukończone'}
                                  aria-label={isCompleted() ? 'Cofnij ukończenie' : 'Oznacz jako ukończone'}
                                >
                                  <Show when={isCompleted()}>
                                    <Check size={10} stroke-width={3} />
                                  </Show>
                                </button>

                                <span
                                  class="timetable-task-priority-dot"
                                  style={{ background: getPriorityColor(task.priority) }}
                                  title={`Priorytet: ${task.priority}`}
                                />

                                <span
                                  class="timetable-task-title"
                                  classList={{ completed: isCompleted() }}
                                >
                                  <Show when={task.short_id}>
                                    <span class="task-short-id-inline">#{task.short_id}</span>
                                  </Show>
                                  {task.title}
                                </span>
                              </div>
                            );
                          }}
                        </For>

                        <Show when={totalStripItems() > 3}>
                          <button
                            type="button"
                            class="timetable-strip-expand-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleDayStripExpanded(day.date);
                            }}
                          >
                            <Show
                              when={isStripExpanded()}
                              fallback={
                                <>
                                  <ChevronDown size={11} />
                                  <span>Rozwiń zadania (+{hiddenCount()} / {totalStripItems()})</span>
                                </>
                              }
                            >
                              <>
                                <ChevronUp size={11} />
                                <span>Zwiń ({totalStripItems()})</span>
                              </>
                            </Show>
                          </button>
                        </Show>
                      </div>
                    </div>
                  );
                }}
              </For>
            </div>

            {/* Siatka godzinowa */}
            <div
              class="timetable-grid-inner"
              classList={{ 'is-compact-range': displayedDays().length <= 3 }}
              style={{ height: `${adaptiveMetrics().totalHeightPx}px` }}
            >
              {/* Oś godzin po lewej (klikalne do rozwijania pojedynczych godzin) */}
              <div class="timetable-time-axis">
                <For each={adaptiveMetrics().rows}>
                  {(row) => {
                    const label = `${String(row.hour).padStart(2, '0')}:00`;
                    return (
                      <button
                        type="button"
                        class="timetable-time-label"
                        classList={{ 'is-expanded': row.isExpanded }}
                        style={{ height: `${row.heightPx}px` }}
                        onClick={() => setExpandedHour((prev) => (prev === row.hour ? null : row.hour))}
                        title={
                          row.isExpanded
                            ? `Kliknij, aby zwinąć godzinę ${label}`
                            : `Kliknij, aby rozwinąć godzinę ${label} (podgląd co 15 min)`
                        }
                      >
                        <div class="timetable-time-label-top">
                          <span>{label}</span>
                          <Show when={row.isExpanded} fallback={<ChevronDown size={10} class="timetable-hour-chevron" />}>
                            <ChevronUp size={10} class="timetable-hour-chevron" />
                          </Show>
                        </div>

                        <Show when={row.isExpanded}>
                          <div class="timetable-quarter-labels">
                            <span>:15</span>
                            <span>:30</span>
                            <span>:45</span>
                          </div>
                        </Show>
                      </button>
                    );
                  }}
                </For>

                {/* Live HH:MM badge na osi czasu */}
                <Show when={nowTopPx() !== null}>
                  <div class="timetable-now-badge" style={{ top: `${nowTopPx()!}px` }}>
                    {minutesToHHMM(nowMinutes())}
                  </div>
                </Show>
              </div>

              {/* Kolumny dniowe */}
              <For each={displayedDays()}>
                {(day) => {
                  const layout = createMemo(() =>
                    computeAdaptiveTimetableLayout(
                      filterDayEvents(day.events || []),
                      day.date,
                      hourBounds().startHour,
                      hourBounds().endHour,
                      hourHeightPx(),
                      expandedHour()
                    )
                  );

                  return (
                    <div
                      class="timetable-day-column"
                      classList={{
                        'is-today': day.is_today,
                        'drag-over': dragOverDate() === day.date,
                      }}
                      onDragOver={(e) => handleHourColumnDragOver(e, day.date)}
                      onDragLeave={() => {
                        if (dragOverDate() === day.date) {
                          setDragOverDate(null);
                          setDropPreview(null);
                        }
                      }}
                      onDrop={(e) => handleHourTaskOrEventDrop(e, day.date)}
                    >
                      {/* Puste sloty godzinowe z precyzyjnym snapowaniem kliknięcia */}
                      <For each={adaptiveMetrics().rows}>
                        {(row) => {
                          const hourLabel = `${String(row.hour).padStart(2, '0')}:00`;
                          return (
                            <div
                              class="timetable-hour-cell"
                              classList={{ 'is-expanded': row.isExpanded }}
                              style={{ height: `${row.heightPx}px` }}
                              onClick={(e) => {
                                const rect = e.currentTarget.getBoundingClientRect();
                                const offsetY = e.clientY - rect.top;
                                const granularity = row.isExpanded || hourHeightPx() >= 104 ? 15 : 30;
                                const snapped = snapMinutesFromOffset(
                                  offsetY,
                                  rect.height,
                                  row.hour,
                                  granularity
                                );
                                props.onAddEventForDay(day.date, snapped.time);
                              }}
                              title={`Kliknij, aby dodać wydarzenie ${formatShortDate(day.date)} (${hourLabel})`}
                            >
                              <Show when={row.isExpanded}>
                                <div class="timetable-quarter-line" style={{ top: '25%' }} />
                                <div class="timetable-quarter-line is-half" style={{ top: '50%' }} />
                                <div class="timetable-quarter-line" style={{ top: '75%' }} />
                              </Show>
                            </div>
                          );
                        }}
                      </For>

                      {/* Podgląd miejsca upuszczenia (drag preview) */}
                      <Show when={dropPreview() && dropPreview()!.date === day.date}>
                        <div
                          class="timetable-drop-preview"
                          style={{ top: `${dropPreview()!.topPx}px` }}
                        >
                          <span>{dropPreview()!.label}</span>
                        </div>
                      </Show>

                      {/* Wskaźnik aktualnej godziny na kolumnie DZIŚ */}
                      <Show when={day.is_today && nowTopPx() !== null}>
                        <div class="timetable-now-line" style={{ top: `${nowTopPx()!}px` }}>
                          <span class="timetable-now-dot" />
                        </div>
                      </Show>

                      {/* Warstwa bloków wydarzeń (pixel-exact + drag + bottom resize) */}
                      <div class="timetable-blocks-layer">
                        <For each={layout().timedBlocks}>
                          {(block) => {
                            const proj = getProject(block.event.project_id);
                            const baseColor = block.event.color || '#6366f1';
                            const currentResize = () => {
                              const r = resizingState();
                              return r && r.eventId === block.event.id && r.date === day.date ? r : null;
                            };
                            const effectiveHeightPx = () => currentResize()?.previewHeightPx ?? block.heightPx;
                            const effectiveEndLabel = () => {
                              const r = currentResize();
                              return r ? minutesToHHMM(r.previewEndMinutes) : block.endLabel;
                            };
                            const isCompact = () => effectiveHeightPx() < 44;
                            const isDraggable = () => !isVirtualDeadline(block.event) && !!props.onUpdateEvent;

                            return (
                              <div
                                class="timetable-event-block"
                                classList={{
                                  'is-resizing': !!currentResize(),
                                  'is-draggable': isDraggable(),
                                }}
                                draggable={isDraggable()}
                                onDragStart={(e) => {
                                  if (!isDraggable()) return;
                                  e.stopPropagation();
                                  setDragPayload({ kind: 'event', event: block.event });
                                  e.dataTransfer?.setData('application/x-noven-event', block.event.id);
                                }}
                                onDragEnd={() => {
                                  setDragPayload(null);
                                  setDragOverDate(null);
                                  setDropPreview(null);
                                }}
                                style={{
                                  top: `${block.topPx + 1}px`,
                                  height: `${Math.max(18, effectiveHeightPx() - 2)}px`,
                                  left: `calc(${block.leftPercent}% + 2px)`,
                                  width: `calc(${block.widthPercent}% - 4px)`,
                                  'border-left': `3.5px solid ${baseColor}`,
                                  'border-color': `${baseColor}66`,
                                  'border-left-color': baseColor,
                                  background: `linear-gradient(135deg, ${baseColor}38, ${baseColor}1c)`,
                                }}
                                title={`${block.startLabel}–${effectiveEndLabel()} • ${block.event.title}${block.event.location ? `\nMiejsce: ${block.event.location}` : ''}${block.event.description ? `\n${block.event.description}` : ''}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleEventClick(block.event);
                                }}
                              >
                                <div class="timetable-block-time">
                                  <span>{`${block.startLabel}–${effectiveEndLabel()}`}</span>
                                  <Show when={proj}>
                                    <span
                                      class="timetable-block-proj-dot"
                                      style={{ background: proj!.color }}
                                      title={proj!.name}
                                    />
                                  </Show>
                                </div>

                                <div class="timetable-block-title">{block.event.title}</div>

                                <Show when={!isCompact() && block.event.location}>
                                  <div class="timetable-block-loc">
                                    <MapPin size={10} />
                                    <span>{block.event.location}</span>
                                  </div>
                                </Show>

                                <Show when={isDraggable()}>
                                  <div
                                    class="timetable-resize-handle"
                                    onPointerDown={(e) =>
                                      startResizeEvent(
                                        e,
                                        block.event,
                                        day.date,
                                        block.startMinutes,
                                        block.endMinutes,
                                        block.topPx,
                                        block.heightPx
                                      )
                                    }
                                    onClick={(e) => e.stopPropagation()}
                                    title="Przeciągnij dolną krawędź, aby zmienić czas zakończenia"
                                  />
                                </Show>
                              </div>
                            );
                          }}
                        </For>
                      </div>
                    </div>
                  );
                }}
              </For>
            </div>
          </div>
        </div>
      </Show>
    </div>
  );
};

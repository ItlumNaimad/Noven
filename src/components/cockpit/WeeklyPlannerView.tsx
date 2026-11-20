import { type Component, createSignal, createMemo, For, Show, onMount, onCleanup } from 'solid-js';
import {
  Clock,
  Plus,
  Flag,
  ChevronLeft,
  ChevronRight,
  Calendar,
  LayoutGrid,
  MapPin,
} from 'lucide-solid';
import type { CalendarEvent, DaySchedule, CockpitProjectSummary } from '../../types/cockpit';
import {
  computeDayTimetableLayout,
  computeWeekHourBounds,
  formatEventTimeRange,
  formatShortDate,
} from '../../utils/calendarLayout';

interface WeeklyPlannerViewProps {
  weekSchedule: DaySchedule[];
  projects: CockpitProjectSummary[];
  onToggleCompleteTask: (taskId: string) => void;
  onPostponeTask: (taskId: string, targetDate: string) => void;
  onAddTaskForDay?: (date: string) => void;
  onAddEventForDay: (date: string, defaultTime?: string) => void;
  onEditEvent?: (event: CalendarEvent) => void;
  onNavigateWeek?: (target: 'prev' | 'today' | 'next') => void;
}

const HOUR_HEIGHT_PX = 52;

export const WeeklyPlannerView: Component<WeeklyPlannerViewProps> = (props) => {
  const [draggedTaskId, setDraggedTaskId] = createSignal<string | null>(null);
  const [dragOverDate, setDragOverDate] = createSignal<string | null>(null);
  const [viewMode, setViewMode] = createSignal<'timetable' | 'cards'>('timetable');
  const [nowMinutes, setNowMinutes] = createSignal<number>(
    new Date().getHours() * 60 + new Date().getMinutes()
  );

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

  const hourBounds = createMemo(() =>
    computeWeekHourBounds(props.weekSchedule.map((d) => d.events || []))
  );

  const hoursList = createMemo(() => {
    const { startHour, endHour } = hourBounds();
    const arr: number[] = [];
    for (let h = startHour; h < endHour; h++) {
      arr.push(h);
    }
    return arr;
  });

  const gridTotalHeightPx = () => Math.max(240, hoursList().length * HOUR_HEIGHT_PX);

  const weekRangeLabel = () => {
    if (!props.weekSchedule.length) return '';
    const first = props.weekSchedule[0].date;
    const last = props.weekSchedule[props.weekSchedule.length - 1].date;
    const year = last.slice(0, 4);
    return `${formatShortDate(first)} – ${formatShortDate(last)}.${year}`;
  };

  const isVirtualDeadline = (ev: CalendarEvent) =>
    ev.id.startsWith('deadline-') || ev.id.startsWith('proj-deadline-');

  const handleEventClick = (ev: CalendarEvent) => {
    if (isVirtualDeadline(ev)) return;
    props.onEditEvent?.(ev);
  };

  const nowTopPercent = () => {
    const { startHour, endHour } = hourBounds();
    const startMin = startHour * 60;
    const endMin = endHour * 60;
    const cur = nowMinutes();
    if (cur < startMin || cur > endMin) return null;
    return ((cur - startMin) / (endMin - startMin)) * 100;
  };

  const handleDayDrop = (e: DragEvent, targetDate: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverDate(null);
    const dtId = e.dataTransfer?.getData('text/plain');
    const tid = draggedTaskId() || dtId;
    setDraggedTaskId(null);
    if (tid) {
      props.onPostponeTask(tid, targetDate);
    }
  };

  return (
    <div class="weekly-planner-container">
      {/* Górny pasek nawigacji tygodnia + trybu Plan lekcji / Karty */}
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
            <Calendar size={14} color="#38bdf8" />
            {weekRangeLabel()}
          </span>
        </div>

        <div class="weekly-nav-right">
          <div class="cockpit-subtabs">
            <button
              type="button"
              class="cockpit-subtab-btn"
              classList={{ active: viewMode() === 'timetable' }}
              onClick={() => setViewMode('timetable')}
              title="Widok godzinowy typu plan lekcji"
            >
              <Clock size={14} />
              Plan lekcji
            </button>
            <button
              type="button"
              class="cockpit-subtab-btn"
              classList={{ active: viewMode() === 'cards' }}
              onClick={() => setViewMode('cards')}
              title="Widok listy kart i zadań"
            >
              <LayoutGrid size={14} />
              Lista kart
            </button>
          </div>
        </div>
      </div>

      {/* WIDOK 1: PLAN LEKCJI (GODZINOWY TIMETABLE) */}
      <Show
        when={viewMode() === 'timetable'}
        fallback={
          /* WIDOK 2: KOMPAKTOWA LISTA KART (CLASSIC) */
          <div class="weekly-days-grid">
            <For each={props.weekSchedule}>
              {(day) => (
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
                  onDrop={(e) => handleDayDrop(e, day.date)}
                >
                  <div class="weekly-day-header">
                    <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center' }}>
                      <span class="weekly-day-name">{day.day_name}</span>
                      <Show when={day.is_today}>
                        <span class="weekly-today-pill">DZIŚ</span>
                      </Show>
                    </div>
                    <span class="weekly-day-date">{formatShortDate(day.date)}</span>
                  </div>

                  <div class="weekly-day-body">
                    <For each={day.events}>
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

                    <For each={day.tasks}>
                      {(task) => {
                        const proj = getProject(task.project_id);
                        const isCompleted = () => !!task.completed_at;
                        return (
                          <div
                            class="weekly-task-card"
                            draggable={true}
                            onDragStart={(e) => {
                              setDraggedTaskId(task.id);
                              e.dataTransfer?.setData('text/plain', task.id);
                            }}
                            onDragEnd={() => {
                              setDraggedTaskId(null);
                              setDragOverDate(null);
                            }}
                            style={{
                              opacity: isCompleted() ? 0.5 : draggedTaskId() === task.id ? 0.4 : 1,
                              'border-left': `3px solid ${proj?.color || '#94a3b8'}`,
                            }}
                            title="Przeciągnij na inny dzień tygodnia lub kliknij tytuł, aby ukończyć"
                          >
                            <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', 'pointer-events': 'none' }}>
                              <span style={{ 'font-size': '10px', color: proj?.color, 'font-weight': '600' }}>
                                {proj?.name}
                              </span>
                              <span class={`priority-pill priority-${task.priority}`} style={{ 'font-size': '9px', padding: '1px 4px' }}>
                                {task.priority}
                              </span>
                            </div>

                            <div
                              style={{
                                'font-size': '12px',
                                'font-weight': '500',
                                color: '#f1f5f9',
                                'text-decoration': isCompleted() ? 'line-through' : 'none',
                                cursor: 'pointer',
                              }}
                              onClick={() => props.onToggleCompleteTask(task.id)}
                              title="Kliknij, aby oznaczyć jako ukończone"
                            >
                              {task.title}
                            </div>
                          </div>
                        );
                      }}
                    </For>

                    <button
                      type="button"
                      class="project-card-action-btn"
                      style={{ width: '100%', 'justify-content': 'center', 'margin-top': 'auto' }}
                      onClick={() => props.onAddEventForDay(day.date)}
                      title="Dodaj wydarzenie lub spotkanie w tym dniu"
                    >
                      <Plus size={11} />
                      Dodaj
                    </button>
                  </div>
                </div>
              )}
            </For>
          </div>
        }
      >
        <div class="timetable-wrapper">
          {/* Wspólny kontener scrollowania utrzymuje równe kolumny nagłówka i godzin */}
          <div class="timetable-scroll-body">
            {/* Nagłówek dni + Pasek całodniowy / wielodniowy & atomy */}
            <div class="timetable-header-row">
            <div class="timetable-gutter-head">
              <Clock size={12} color="#64748b" />
              <span>Godz.</span>
            </div>
            <For each={props.weekSchedule}>
              {(day) => {
                const layout = createMemo(() =>
                  computeDayTimetableLayout(
                    day.events || [],
                    day.date,
                    hourBounds().startHour,
                    hourBounds().endHour
                  )
                );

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
                    onDrop={(e) => handleDayDrop(e, day.date)}
                  >
                    <div class="timetable-day-head-top">
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                        <span class="weekly-day-name">{day.day_name}</span>
                        <Show when={day.is_today}>
                          <span class="weekly-today-pill">DZIŚ</span>
                        </Show>
                      </div>
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                        <span class="weekly-day-date">{formatShortDate(day.date)}</span>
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
                    <div class="timetable-allday-strip">
                      <For each={layout().bannerEvents}>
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

                      <For each={day.tasks}>
                        {(task) => {
                          const proj = getProject(task.project_id);
                          const isCompleted = () => !!task.completed_at;
                          return (
                            <div
                              class="timetable-task-pill"
                              draggable={true}
                              onDragStart={(e) => {
                                setDraggedTaskId(task.id);
                                e.dataTransfer?.setData('text/plain', task.id);
                              }}
                              onDragEnd={() => {
                                setDraggedTaskId(null);
                                setDragOverDate(null);
                              }}
                              onClick={() => props.onToggleCompleteTask(task.id)}
                              style={{
                                opacity: isCompleted() ? 0.5 : draggedTaskId() === task.id ? 0.4 : 1,
                                'border-left': `3px solid ${proj?.color || '#94a3b8'}`,
                                'text-decoration': isCompleted() ? 'line-through' : 'none',
                              }}
                              title="Atom zadania — przeciągnij na inny dzień lub kliknij, aby ukończyć"
                            >
                              {task.title}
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

          {/* Siatka godzinowa (puste miejsca zostają puste, bloki czasowe zamalowane proporcjonalnie) */}
            <div class="timetable-grid-inner" style={{ height: `${gridTotalHeightPx()}px` }}>
              {/* Oś godzin po lewej */}
              <div class="timetable-time-axis">
                <For each={hoursList()}>
                  {(hour) => (
                    <div class="timetable-time-label" style={{ height: `${HOUR_HEIGHT_PX}px` }}>
                      <span>{`${String(hour).padStart(2, '0')}:00`}</span>
                    </div>
                  )}
                </For>
              </div>

              {/* 7 kolumn dniowych z slotami godzinowymi i prostokątami wydarzeń */}
              <For each={props.weekSchedule}>
                {(day) => {
                  const layout = createMemo(() =>
                    computeDayTimetableLayout(
                      day.events || [],
                      day.date,
                      hourBounds().startHour,
                      hourBounds().endHour
                    )
                  );

                  return (
                    <div
                      class="timetable-day-column"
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
                      onDrop={(e) => handleDayDrop(e, day.date)}
                    >
                      {/* Puste sloty godzinowe — kliknięcie otwiera dodawanie wydarzenia na tę godzinę */}
                      <For each={hoursList()}>
                        {(hour) => {
                          const hourLabel = `${String(hour).padStart(2, '0')}:00`;
                          return (
                            <div
                              class="timetable-hour-cell"
                              style={{ height: `${HOUR_HEIGHT_PX}px` }}
                              onClick={() => props.onAddEventForDay(day.date, hourLabel)}
                              title={`Kliknij, aby dodać wydarzenie ${formatShortDate(day.date)} o ${hourLabel}`}
                            />
                          );
                        }}
                      </For>

                      {/* Wskaźnik aktualnej godziny na kolumnie DZIŚ */}
                      <Show when={day.is_today && nowTopPercent() !== null}>
                        <div
                          class="timetable-now-line"
                          style={{ top: `${nowTopPercent()}%` }}
                        >
                          <span class="timetable-now-dot" />
                        </div>
                      </Show>

                      {/* Warstwa zamalowanych prostokątów wydarzeń */}
                      <div class="timetable-blocks-layer">
                        <For each={layout().timedBlocks}>
                          {(block) => {
                            const proj = getProject(block.event.project_id);
                            const baseColor = block.event.color || '#6366f1';
                            const isCompact = block.heightPercent < 7;

                            return (
                              <div
                                class="timetable-event-block"
                                style={{
                                  top: `calc(${block.topPercent}% + 1px)`,
                                  height: `calc(${block.heightPercent}% - 2px)`,
                                  left: `calc(${block.leftPercent}% + 2px)`,
                                  width: `calc(${block.widthPercent}% - 4px)`,
                                  'border-left': `3.5px solid ${baseColor}`,
                                  'border-color': `${baseColor}66`,
                                  'border-left-color': baseColor,
                                  background: `linear-gradient(135deg, ${baseColor}38, ${baseColor}1c)`,
                                }}
                                title={`${block.startLabel}–${block.endLabel} • ${block.event.title}${block.event.location ? `\nMiejsce: ${block.event.location}` : ''}${block.event.description ? `\n${block.event.description}` : ''}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleEventClick(block.event);
                                }}
                              >
                                <div class="timetable-block-time" style={{ color: '#e2e8f0' }}>
                                  <span>{`${block.startLabel}–${block.endLabel}`}</span>
                                  <Show when={proj}>
                                    <span
                                      class="timetable-block-proj-dot"
                                      style={{ background: proj!.color }}
                                      title={proj!.name}
                                    />
                                  </Show>
                                </div>

                                <div class="timetable-block-title">{block.event.title}</div>

                                <Show when={!isCompact && block.event.location}>
                                  <div class="timetable-block-loc">
                                    <MapPin size={10} />
                                    <span>{block.event.location}</span>
                                  </div>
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

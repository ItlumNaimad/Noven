import { type Component, createSignal, For, Show } from 'solid-js';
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
} from 'lucide-solid';
import type { CalendarEvent, CockpitProjectSummary } from '../../types/cockpit';
import { confirmAction } from '../../stores/confirmStore';
import {
  eventCoversDate,
  formatEventTimeRange,
  formatLocalDate,
} from '../../utils/calendarLayout';

interface CalendarEventsViewProps {
  events: CalendarEvent[];
  projects: CockpitProjectSummary[];
  onAddEvent: (date?: string) => void;
  onEditEvent?: (event: CalendarEvent) => void;
  onDeleteEvent: (id: string) => void;
  onImportIcs?: () => void;
}

export const CalendarEventsView: Component<CalendarEventsViewProps> = (props) => {
  const [currentYear, setCurrentYear] = createSignal(new Date().getFullYear());
  const [currentMonth, setCurrentMonth] = createSignal(new Date().getMonth()); // 0-11
  const [selectedDate, setSelectedDate] = createSignal(formatLocalDate(new Date()));

  const monthNames = [
    'Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec',
    'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'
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

  // Generate calendar days for current month view
  const calendarDays = () => {
    const year = currentYear();
    const month = currentMonth();

    const firstDayIndex = new Date(year, month, 1).getDay(); // 0 is Sunday
    const startOffset = (firstDayIndex + 6) % 7; // Convert to Monday = 0

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const days: { dateStr: string; dayNum: number; isCurrentMonth: boolean; isToday: boolean }[] = [];
    const todayStr = formatLocalDate(new Date());

    // Previous month padding
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i;
      const prevM = month === 0 ? 12 : month;
      const prevY = month === 0 ? year - 1 : year;
      const dateStr = `${prevY}-${String(prevM).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({ dateStr, dayNum: d, isCurrentMonth: false, isToday: dateStr === todayStr });
    }

    // Current month days
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({ dateStr, dayNum: d, isCurrentMonth: true, isToday: dateStr === todayStr });
    }

    // Next month padding to fill complete grid (up to 35 or 42 cells)
    const remaining = (7 - (days.length % 7)) % 7;
    for (let d = 1; d <= remaining; d++) {
      const nextM = month === 11 ? 1 : month + 2;
      const nextY = month === 11 ? year + 1 : year;
      const dateStr = `${nextY}-${String(nextM).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({ dateStr, dayNum: d, isCurrentMonth: false, isToday: dateStr === todayStr });
    }

    return days;
  };

  // All events including project deadlines
  const allEventsCombined = () => {
    const combined = [...props.events];

    // Add project target dates as virtual deadline events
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

    return combined;
  };

  const getEventsForDate = (dateStr: string) => {
    return allEventsCombined().filter((e) => eventCoversDate(e, dateStr));
  };

  const selectedDateEvents = () => {
    return getEventsForDate(selectedDate());
  };

  const getProject = (projectId?: string | null) => {
    if (!projectId) return undefined;
    return props.projects.find((p) => p.id === projectId);
  };

  return (
    <div class="calendar-view-container">
      {/* Main Grid View */}
      <div class="calendar-main-grid">
        <div class="calendar-month-header">
          <div style={{ display: 'flex', 'align-items': 'center', gap: '12px' }}>
            <h3 class="calendar-month-title">
              {monthNames[currentMonth()]} {currentYear()}
            </h3>
            <button type="button" class="project-card-action-btn" onClick={jumpToToday}>
              Dzisiaj
            </button>
          </div>

          <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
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
              const isSelected = () => selectedDate() === day.dateStr;

              return (
                <div
                  class="calendar-day-cell"
                  classList={{
                    'is-today': day.isToday,
                    selected: isSelected(),
                  }}
                  style={{ opacity: day.isCurrentMonth ? 1 : 0.35 }}
                  onClick={() => setSelectedDate(day.dateStr)}
                >
                  <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center' }}>
                    <span class="calendar-day-num">{day.dayNum}</span>
                    <Show when={dayEvents().some((e) => e.event_type === 'deadline')}>
                      <Flag size={10} color="#ef4444" />
                    </Show>
                  </div>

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
                  </div>
                </div>
              );
            }}
          </For>
        </div>
      </div>

      {/* Agenda Panel on Right */}
      <div class="calendar-agenda-panel">
        <div class="agenda-header">
          <div>
            <div style={{ 'font-size': '11px', 'text-transform': 'uppercase', color: '#94a3b8', 'font-weight': '700' }}>
              Agenda dnia
            </div>
            <div style={{ 'font-size': '16px', 'font-weight': '700', color: '#f8fafc' }}>
              {selectedDate()}
            </div>
          </div>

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

        {/* Events list */}
        <div class="agenda-items-list">
          <Show
            when={selectedDateEvents().length > 0}
            fallback={
              <div class="cockpit-empty-state">
                <CalendarIcon size={32} color="#64748b" />
                <p>Brak wydarzeń i spotkań zaplanowanych na ten dzień.</p>
              </div>
            }
          >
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
                          <span
                            style={{
                              'font-size': '10px',
                              padding: '1px 5px',
                              'border-radius': '4px',
                              background: 'rgba(255, 255, 255, 0.06)',
                              color: '#94a3b8',
                              'font-family': "'JetBrains Mono', monospace",
                            }}
                          >
                            @{ev.short_id}
                          </span>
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
                          <Trash2 size={12} color="#94a3b8" />
                        </button>
                      </Show>
                    </div>

                    <div class="agenda-item-meta" style={{ 'flex-wrap': 'wrap' }}>
                      <Clock size={11} />
                      <span>{formatEventTimeRange(ev)}</span>

                      <Show when={ev.location}>
                        <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '3px', color: '#cbd5e1', 'margin-left': '6px' }}>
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
                      <div style={{ 'font-size': '11px', color: '#94a3b8', 'margin-top': '4px' }}>
                        {ev.description}
                      </div>
                    </Show>
                  </div>
                );
              }}
            </For>
          </Show>
        </div>
      </div>
    </div>
  );
};

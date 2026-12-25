import { type Component, createMemo, For, Show } from 'solid-js';
import {
  CalendarClock,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Clock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-solid';
import {
  buildDayCapacityFromCockpit,
  validateGCalMapping,
  type GoogleCalendarProjectMapping,
} from '../../utils/timeBlocking';
import { minutesToHHMM } from '../../utils/calendarLayout';
import type { Task } from '../../types/kanban';
import type { CalendarEvent } from '../../types/cockpit';

interface TimeBlockingCardProps {
  tasks: Task[];
  events: CalendarEvent[];
  expanded: boolean;
  onToggleExpanded: () => void;
  gcalMappings?: GoogleCalendarProjectMapping[];
  workStartMin?: number;
  workEndMin?: number;
  todayStr?: string;
}

function formatHours(hours: number): string {
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1).replace(/\.0$/, '')} h`;
}

export const TimeBlockingCard: Component<TimeBlockingCardProps> = (props) => {
  const capacity = createMemo(() =>
    buildDayCapacityFromCockpit({
      events: props.events,
      tasks: props.tasks,
      todayStr: props.todayStr,
      workStartMin: props.workStartMin,
      workEndMin: props.workEndMin,
    })
  );

  const activeMappings = createMemo(() =>
    (props.gcalMappings ?? []).filter((m) => m.enabled && validateGCalMapping(m).valid)
  );

  const summaryText = createMemo(() => {
    const c = capacity();
    const parts = [
      `Wolne okna: ${formatHours(c.total_free_hours)}`,
      `Zajęte: ${formatHours(c.total_busy_hours)}`,
    ];
    if (c.conflicts.length > 0) {
      parts.push(`Konflikty: ${c.conflicts.length}`);
    }
    if (c.overloaded) {
      parts.push('Przeciążenie dnia');
    }
    return parts.join(' · ');
  });

  return (
    <section class="morning-briefing-card" aria-label="Time-Blocking i Google Calendar">
      <div class="morning-briefing-header">
        <button
          type="button"
          class="cockpit-collapsible-btn"
          onClick={props.onToggleExpanded}
          aria-expanded={props.expanded}
        >
          <Show when={props.expanded} fallback={<ChevronDown size={16} />}>
            <ChevronUp size={16} />
          </Show>
          <CalendarClock size={16} color="var(--accent, #6366f1)" />
          <h3 class="cockpit-section-title" style={{ margin: 0 }}>
            Time-Blocking &amp; GCal
          </h3>
          <span
            class="morning-briefing-offline-pill"
            title="Gotowość konfiguracji mapowań Google Calendar (bez przechowywania tokenów OAuth w UI)"
            style={{
              display: 'inline-flex',
              'align-items': 'center',
              gap: '4px',
              color:
                activeMappings().length > 0
                  ? 'var(--success, #10b981)'
                  : 'var(--text-muted)',
              'border-color':
                activeMappings().length > 0
                  ? 'color-mix(in srgb, var(--success, #10b981) 45%, transparent)'
                  : 'var(--border)',
            }}
          >
            <Show
              when={activeMappings().length > 0}
              fallback={<RefreshCw size={11} />}
            >
              <ShieldCheck size={11} />
            </Show>
            <span>
              {activeMappings().length > 0
                ? `GCal: ${activeMappings().length} map.`
                : 'GCal: gotowość'}
            </span>
          </span>
        </button>
        <span class="morning-briefing-summary">{summaryText()}</span>
      </div>

      <Show when={props.expanded}>
        <div class="morning-briefing-grid">
          {/* Free deep-work windows */}
          <div class="morning-briefing-col">
            <div class="morning-briefing-col-title">
              <Clock size={13} color="var(--success, #10b981)" />
              <span>Wolne okna deep-work (≥30 min)</span>
            </div>
            <Show
              when={capacity().free_windows.length > 0}
              fallback={
                <p class="morning-briefing-empty">
                  Brak wolnych okien deep-work w dzisiejszym planie.
                </p>
              }
            >
              <For each={capacity().free_windows}>
                {(win) => (
                  <div class="morning-briefing-focus-row">
                    <span class="morning-briefing-focus-time">
                      {minutesToHHMM(win.start_min)}–{minutesToHHMM(win.end_min)}
                    </span>
                    <span class="morning-briefing-item-meta">
                      {win.duration_min} min
                    </span>
                  </div>
                )}
              </For>
            </Show>
          </div>

          {/* Conflict alerts & overload */}
          <div class="morning-briefing-col">
            <div class="morning-briefing-col-title">
              <AlertTriangle
                size={13}
                color={
                  capacity().conflicts.length > 0 || capacity().overloaded
                    ? 'var(--warning, #f59e0b)'
                    : 'var(--text-muted)'
                }
              />
              <span>Konflikty i obciążenie</span>
            </div>
            <Show when={capacity().overloaded}>
              <div
                class="morning-briefing-item is-risk"
                style={{ cursor: 'default' }}
              >
                <AlertTriangle size={12} color="var(--danger, #ef4444)" />
                <div class="morning-briefing-item-body">
                  <span class="morning-briefing-item-title">
                    Plan przekracza pojemność dnia
                  </span>
                  <span class="morning-briefing-item-meta">
                    Estymowane: {formatHours(capacity().estimated_task_hours)} / wolne:{' '}
                    {formatHours(capacity().total_free_hours)}
                  </span>
                </div>
              </div>
            </Show>
            <Show
              when={capacity().conflicts.length > 0}
              fallback={
                <Show when={!capacity().overloaded}>
                  <p class="morning-briefing-empty">
                    Brak kolizji w harmonogramie — estymacje mieszczą się w oknie dnia.
                  </p>
                </Show>
              }
            >
              <For each={capacity().conflicts}>
                {(conflict) => (
                  <div
                    class="morning-briefing-item is-risk"
                    style={{ cursor: 'default' }}
                  >
                    <AlertTriangle size={12} color="var(--danger, #ef4444)" />
                    <div class="morning-briefing-item-body">
                      <span class="morning-briefing-item-title">
                        {conflict.a.label} ↔ {conflict.b.label}
                      </span>
                      <span class="morning-briefing-item-meta">
                        {minutesToHHMM(conflict.overlap_start_min)}–
                        {minutesToHHMM(conflict.overlap_end_min)} ({conflict.overlap_minutes} min)
                      </span>
                    </div>
                  </div>
                )}
              </For>
            </Show>
          </div>

          {/* Google Calendar mapping readiness */}
          <div class="morning-briefing-col">
            <div class="morning-briefing-col-title">
              <RefreshCw size={13} color="var(--accent, #6366f1)" />
              <span>Mapowania Google Calendar</span>
            </div>
            <Show
              when={activeMappings().length > 0}
              fallback={
                <p class="morning-briefing-empty">
                  Faza 1 gotowa: model mapowań projekt ↔ kalendarz jest dostępny lokalnie. Brak
                  aktywnych połączeń OAuth.
                </p>
              }
            >
              <For each={activeMappings()}>
                {(mapping) => (
                  <div class="morning-briefing-focus-row">
                    <div class="morning-briefing-focus-info">
                      <span class="morning-briefing-item-title">
                        {mapping.calendar_label}
                      </span>
                      <span class="morning-briefing-item-meta">
                        {mapping.project_id} · {mapping.calendar_id}
                      </span>
                    </div>
                    <span class="morning-briefing-offline-pill">
                      {mapping.sync_mode === 'read_write' ? 'RW' : 'RO'}
                    </span>
                  </div>
                )}
              </For>
            </Show>
          </div>
        </div>
      </Show>
    </section>
  );
};

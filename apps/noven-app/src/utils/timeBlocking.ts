import type { Task } from '../types/kanban';
import type { CalendarEvent } from '../types/cockpit';
import { eventCoversDate, formatLocalDate, splitDateTime } from './calendarLayout';

export const DEFAULT_WORK_START_MIN = 9 * 60;
export const DEFAULT_WORK_END_MIN = 18 * 60;
export const MIN_FREE_WINDOW_MIN = 30;

export interface TimeInterval {
  start_min: number;
  end_min: number;
  label: string;
  source: string;
}

export interface TimeConflict {
  a: TimeInterval;
  b: TimeInterval;
  overlap_start_min: number;
  overlap_end_min: number;
  overlap_minutes: number;
}

export interface FreeWindow {
  start_min: number;
  end_min: number;
  duration_min: number;
}

export interface DayCapacitySummary {
  total_busy_hours: number;
  total_free_hours: number;
  estimated_task_hours: number;
  overloaded: boolean;
  conflicts: TimeConflict[];
  free_windows: FreeWindow[];
}

export type GoogleCalendarSyncMode = 'read_only' | 'read_write';

/**
 * Phase 1 mapping configuration between a Noven project and a Google Calendar.
 * Contains strictly non-secret metadata; OAuth credentials/tokens are never stored here.
 */
export interface GoogleCalendarProjectMapping {
  project_id: string;
  calendar_id: string;
  calendar_label: string;
  sync_mode: GoogleCalendarSyncMode;
  enabled: boolean;
}

function roundHours(minutes: number): number {
  return Math.round((minutes / 60) * 100) / 100;
}

function clampInterval(
  interval: TimeInterval,
  workStartMin: number,
  workEndMin: number
): TimeInterval | null {
  const start = Math.max(interval.start_min, workStartMin);
  const end = Math.min(interval.end_min, workEndMin);
  if (end <= start) return null;
  return {
    start_min: start,
    end_min: end,
    label: interval.label,
    source: interval.source,
  };
}

export function analyzeDayTimeBlocks(
  workStartMin: number,
  workEndMin: number,
  events: TimeInterval[],
  taskBlocks: TimeInterval[],
  unscheduledEstimatedHours: number
): DayCapacitySummary {
  const estimatedTaskHours =
    Number.isFinite(unscheduledEstimatedHours) && unscheduledEstimatedHours > 0
      ? Math.round(unscheduledEstimatedHours * 100) / 100
      : 0;

  if (workEndMin <= workStartMin) {
    return {
      total_busy_hours: 0,
      total_free_hours: 0,
      estimated_task_hours: estimatedTaskHours,
      overloaded: estimatedTaskHours > 0,
      conflicts: [],
      free_windows: [],
    };
  }

  const clamped: TimeInterval[] = [...events, ...taskBlocks]
    .map((item) => clampInterval(item, workStartMin, workEndMin))
    .filter((item): item is TimeInterval => item !== null)
    .sort((a, b) => a.start_min - b.start_min || a.end_min - b.end_min);

  // Pairwise overlap detection; back-to-back intervals (a.end_min === b.start_min) are NOT conflicts.
  const conflicts: TimeConflict[] = [];
  for (let i = 0; i < clamped.length; i++) {
    for (let j = i + 1; j < clamped.length; j++) {
      if (clamped[j].start_min >= clamped[i].end_min) break;
      const overlapStart = Math.max(clamped[i].start_min, clamped[j].start_min);
      const overlapEnd = Math.min(clamped[i].end_min, clamped[j].end_min);
      if (overlapEnd > overlapStart) {
        conflicts.push({
          a: clamped[i],
          b: clamped[j],
          overlap_start_min: overlapStart,
          overlap_end_min: overlapEnd,
          overlap_minutes: overlapEnd - overlapStart,
        });
      }
    }
  }

  // Merge overlapping or adjacent busy intervals.
  const merged: Array<[number, number]> = [];
  for (const item of clamped) {
    const last = merged[merged.length - 1];
    if (last && item.start_min <= last[1]) {
      last[1] = Math.max(last[1], item.end_min);
    } else {
      merged.push([item.start_min, item.end_min]);
    }
  }

  const totalBusyMin = merged.reduce((acc, [s, e]) => acc + (e - s), 0);

  const freeWindows: FreeWindow[] = [];
  let cursor = workStartMin;
  for (const [busyStart, busyEnd] of merged) {
    if (busyStart > cursor) {
      const gap = busyStart - cursor;
      if (gap >= MIN_FREE_WINDOW_MIN) {
        freeWindows.push({
          start_min: cursor,
          end_min: busyStart,
          duration_min: gap,
        });
      }
    }
    cursor = Math.max(cursor, busyEnd);
  }
  if (workEndMin > cursor) {
    const gap = workEndMin - cursor;
    if (gap >= MIN_FREE_WINDOW_MIN) {
      freeWindows.push({
        start_min: cursor,
        end_min: workEndMin,
        duration_min: gap,
      });
    }
  }

  const totalFreeMin = freeWindows.reduce((acc, w) => acc + w.duration_min, 0);
  const totalBusyHours = roundHours(totalBusyMin);
  const totalFreeHours = roundHours(totalFreeMin);
  const overloaded = estimatedTaskHours > totalFreeHours + 1e-9;

  return {
    total_busy_hours: totalBusyHours,
    total_free_hours: totalFreeHours,
    estimated_task_hours: estimatedTaskHours,
    overloaded,
    conflicts,
    free_windows: freeWindows,
  };
}

export function validateGCalMapping(mapping: GoogleCalendarProjectMapping): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!mapping.project_id.trim()) errors.push('project_id nie może być puste');
  if (!mapping.calendar_id.trim()) errors.push('calendar_id nie może być puste');
  if (!mapping.calendar_label.trim()) errors.push('calendar_label nie może być puste');
  return { valid: errors.length === 0, errors };
}

export function buildDayCapacityFromCockpit(input: {
  events: CalendarEvent[];
  tasks: Task[];
  todayStr?: string;
  workStartMin?: number;
  workEndMin?: number;
}): DayCapacitySummary {
  const todayStr = input.todayStr ?? formatLocalDate(new Date());
  const workStartMin = input.workStartMin ?? DEFAULT_WORK_START_MIN;
  const workEndMin = input.workEndMin ?? DEFAULT_WORK_END_MIN;

  const eventIntervals: TimeInterval[] = [];
  for (const ev of input.events) {
    if (ev.all_day) continue;
    if (!eventCoversDate(ev, todayStr)) continue;
    const startParsed = splitDateTime(ev.event_date);
    if (startParsed.minutes === null) continue;
    const endParsed = ev.end_date ? splitDateTime(ev.end_date) : null;

    const startMin = startParsed.date === todayStr ? startParsed.minutes : workStartMin;
    const endMin =
      endParsed && endParsed.date === todayStr && endParsed.minutes !== null
        ? endParsed.minutes
        : startMin + 60;

    if (endMin > startMin) {
      eventIntervals.push({
        start_min: startMin,
        end_min: endMin,
        label: ev.title,
        source: 'calendar',
      });
    }
  }

  let unscheduledEstimatedHours = 0;
  for (const task of input.tasks) {
    if (task.completed_at) continue;
    const schedDay = task.scheduled_date ? task.scheduled_date.slice(0, 10) : null;
    const dueDay = task.due_date ? task.due_date.slice(0, 10) : null;
    if (schedDay === todayStr || dueDay === todayStr) {
      if (task.estimated_hours && Number.isFinite(task.estimated_hours) && task.estimated_hours > 0) {
        unscheduledEstimatedHours += task.estimated_hours;
      }
    }
  }

  return analyzeDayTimeBlocks(workStartMin, workEndMin, eventIntervals, [], unscheduledEstimatedHours);
}

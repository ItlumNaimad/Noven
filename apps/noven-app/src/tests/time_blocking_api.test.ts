import { describe, it, expect } from 'vitest';
import {
  analyzeDayTimeBlocks,
  buildDayCapacityFromCockpit,
  type DayCapacitySummary,
} from '../utils/timeBlocking';
import type { CalendarEvent } from '../types/cockpit';
import type { Task } from '../types/kanban';

interface TimeBlockingApiResponse {
  project_id: string;
  date: string;
  work_start_min: number;
  work_end_min: number;
  summary: DayCapacitySummary;
}

const DEFAULT_API_WORK_START_MIN = 540; // 09:00
const DEFAULT_API_WORK_END_MIN = 1020; // 17:00

function parseHhmmToMinutes(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const timePart = trimmed.includes('T')
    ? trimmed.split('T', 2)[1]
    : trimmed.includes(' ')
      ? trimmed.split(' ', 2)[1]
      : trimmed;
  const clean = timePart.split(/[Zz+\-]/, 1)[0].trim();
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(clean);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour >= 24 || minute >= 60) return null;
  return hour * 60 + minute;
}

function buildApiPayload(
  projectId: string,
  date: string,
  events: CalendarEvent[],
  tasks: Task[],
  workStartMin = DEFAULT_API_WORK_START_MIN,
  workEndMin = DEFAULT_API_WORK_END_MIN
): TimeBlockingApiResponse {
  const summary = buildDayCapacityFromCockpit({
    events,
    tasks,
    todayStr: date,
    workStartMin,
    workEndMin,
  });

  return {
    project_id: projectId,
    date,
    work_start_min: workStartMin,
    work_end_min: workEndMin,
    summary,
  };
}

describe('Time-Blocking API Contract (#62)', () => {
  it('returns the expected payload shape with default 09:00-17:00 bounds', () => {
    const events: CalendarEvent[] = [
      {
        id: 'ev-1',
        project_id: 'proj-1',
        title: 'Sprint Sync',
        description: '',
        event_date: '2026-12-26T10:00',
        end_date: '2026-12-26T11:30',
        event_type: 'meeting',
        color: '#6366f1',
        all_day: false,
        location: '',
      },
    ];
    const tasks: Task[] = [
      {
        id: 'task-1',
        project_id: 'proj-1',
        column_id: 'col-1',
        title: 'Implement MCP route',
        description: '',
        priority: 'high',
        sort_order: 0,
        created_at: '2026-12-26T08:00:00Z',
        updated_at: '2026-12-26T08:00:00Z',
        scheduled_date: '2026-12-26',
        estimated_hours: 3,
      } as Task,
    ];

    const payload = buildApiPayload('proj-1', '2026-12-26', events, tasks);

    expect(Object.keys(payload).sort()).toEqual([
      'date',
      'project_id',
      'summary',
      'work_end_min',
      'work_start_min',
    ]);
    expect(payload.project_id).toBe('proj-1');
    expect(payload.date).toBe('2026-12-26');
    expect(payload.work_start_min).toBe(540);
    expect(payload.work_end_min).toBe(1020);
    expect(payload.summary.total_busy_hours).toBe(1.5);
    expect(payload.summary.total_free_hours).toBe(6.5);
    expect(payload.summary.estimated_task_hours).toBe(3);
    expect(payload.summary.overloaded).toBe(false);
    expect(payload.summary.conflicts).toEqual([]);
    expect(payload.summary.free_windows).toEqual([
      { start_min: 540, end_min: 600, duration_min: 60 },
      { start_min: 690, end_min: 1020, duration_min: 330 },
    ]);
  });

  it('parses HH:MM and ISO timestamps and rejects malformed values', () => {
    expect(parseHhmmToMinutes('09:00')).toBe(540);
    expect(parseHhmmToMinutes('2026-12-26T14:15')).toBe(855);
    expect(parseHhmmToMinutes('2026-12-26 17:45:00')).toBe(1065);
    expect(parseHhmmToMinutes('2026-12-26T08:05:30Z')).toBe(485);
    expect(parseHhmmToMinutes('2026-12-26T11:20:00+02:00')).toBe(680);

    expect(parseHhmmToMinutes('2026-12-26')).toBeNull();
    expect(parseHhmmToMinutes('24:00')).toBeNull();
    expect(parseHhmmToMinutes('12:60')).toBeNull();
    expect(parseHhmmToMinutes('12:5')).toBeNull();
    expect(parseHhmmToMinutes('invalid')).toBeNull();
  });

  it('flags conflicts and overload when scheduled task blocks exceed capacity', () => {
    const summary = analyzeDayTimeBlocks(
      540,
      1020,
      [{ start_min: 600, end_min: 780, label: 'Architecture Review', source: 'calendar' }],
      [{ start_min: 720, end_min: 840, label: 'API Wiring', source: 'task' }],
      4.5
    );

    expect(summary.conflicts).toHaveLength(1);
    expect(summary.conflicts[0].overlap_minutes).toBe(60);
    expect(summary.total_busy_hours).toBe(4);
    expect(summary.total_free_hours).toBe(4);
    expect(summary.overloaded).toBe(true);
  });
});

import { describe, it, expect } from 'vitest';
import {
  analyzeDayTimeBlocks,
  buildDayCapacityFromCockpit,
  validateGCalMapping,
  type GoogleCalendarProjectMapping,
  type TimeInterval,
} from '../utils/timeBlocking';
import type { CalendarEvent } from '../types/cockpit';
import type { Task } from '../types/kanban';

function iv(start_min: number, end_min: number, label: string, source = 'calendar'): TimeInterval {
  return { start_min, end_min, label, source };
}

describe('Time-Blocking & Google Calendar Phase 1 Foundation', () => {
  it('detects overlapping events and task blocks with exact overlap range', () => {
    const summary = analyzeDayTimeBlocks(
      9 * 60,
      13 * 60,
      [iv(9 * 60, 10 * 60 + 30, 'Standup')],
      [iv(10 * 60, 11 * 60, 'Spec review', 'task')],
      1.5
    );

    expect(summary.conflicts).toHaveLength(1);
    expect(summary.conflicts[0].overlap_start_min).toBe(10 * 60);
    expect(summary.conflicts[0].overlap_end_min).toBe(10 * 60 + 30);
    expect(summary.conflicts[0].overlap_minutes).toBe(30);
    expect(summary.total_busy_hours).toBe(2);
    expect(summary.total_free_hours).toBe(2);
    expect(summary.overloaded).toBe(false);
  });

  it('treats back-to-back events as conflict-free and merges busy time', () => {
    const summary = analyzeDayTimeBlocks(
      9 * 60,
      14 * 60,
      [iv(9 * 60, 10 * 60, 'A'), iv(10 * 60, 11 * 60 + 30, 'B')],
      [],
      2
    );

    expect(summary.conflicts).toHaveLength(0);
    expect(summary.total_busy_hours).toBe(2.5);
    expect(summary.total_free_hours).toBe(2.5);
    expect(summary.free_windows).toEqual([
      { start_min: 11 * 60 + 30, end_min: 14 * 60, duration_min: 150 },
    ]);
  });

  it('excludes free windows shorter than 30 minutes', () => {
    const summary = analyzeDayTimeBlocks(
      9 * 60,
      13 * 60,
      [
        iv(9 * 60, 10 * 60, 'M1'),
        iv(10 * 60 + 20, 11 * 60, 'M2'), // 20m gap ignored
        iv(11 * 60 + 30, 12 * 60, 'M3'), // 30m gap included
      ],
      [],
      0
    );

    expect(summary.free_windows).toEqual([
      { start_min: 11 * 60, end_min: 11 * 60 + 30, duration_min: 30 },
      { start_min: 12 * 60, end_min: 13 * 60, duration_min: 60 },
    ]);
    expect(summary.total_free_hours).toBe(1.5);
  });

  it('detects overload threshold and sanitizes negative/NaN estimates', () => {
    const events = [iv(9 * 60, 15 * 60, 'Workshops')];
    expect(analyzeDayTimeBlocks(9 * 60, 18 * 60, events, [], 3).overloaded).toBe(false);
    expect(analyzeDayTimeBlocks(9 * 60, 18 * 60, events, [], 3.25).overloaded).toBe(true);
    expect(analyzeDayTimeBlocks(9 * 60, 18 * 60, events, [], -2).estimated_task_hours).toBe(0);
    expect(analyzeDayTimeBlocks(9 * 60, 18 * 60, events, [], Number.NaN).estimated_task_hours).toBe(0);
  });

  it('clamps out-of-bounds intervals and handles inverted workdays', () => {
    const clamped = analyzeDayTimeBlocks(9 * 60, 11 * 60, [iv(7 * 60, 10 * 60, 'Early')], [], 0);
    expect(clamped.total_busy_hours).toBe(1);
    expect(clamped.total_free_hours).toBe(1);

    const inverted = analyzeDayTimeBlocks(18 * 60, 9 * 60, [iv(10 * 60, 11 * 60, 'Mid')], [], 1);
    expect(inverted.total_busy_hours).toBe(0);
    expect(inverted.total_free_hours).toBe(0);
    expect(inverted.overloaded).toBe(true);
  });

  it('builds day capacity from cockpit events and tasks', () => {
    const events: CalendarEvent[] = [
      {
        id: 'e1',
        title: 'Sync',
        description: '',
        event_date: '2026-12-25T10:00',
        end_date: '2026-12-25T11:00',
        event_type: 'meeting',
        color: '#6366f1',
        all_day: false,
        location: '',
      },
      {
        id: 'e2',
        title: 'All-day holiday',
        description: '',
        event_date: '2026-12-25',
        end_date: '2026-12-25',
        event_type: 'event',
        color: '#10b981',
        all_day: true,
        location: '',
      },
    ];
    const tasks: Task[] = [
      {
        id: 't1',
        project_id: 'p1',
        column_id: 'c1',
        title: 'Build API',
        description: '',
        priority: 'high',
        sort_order: 0,
        completed_at: null,
        due_date: '2026-12-25',
        estimated_hours: 4,
        actual_hours: null,
        scheduled_date: '2026-12-25',
      },
      {
        id: 't2',
        project_id: 'p1',
        column_id: 'c1',
        title: 'Done task',
        description: '',
        priority: 'low',
        sort_order: 1,
        completed_at: '2026-12-25T08:00:00Z',
        due_date: '2026-12-25',
        estimated_hours: 5,
        actual_hours: 5,
        scheduled_date: '2026-12-25',
      },
    ];

    const summary = buildDayCapacityFromCockpit({
      events,
      tasks,
      todayStr: '2026-12-25',
      workStartMin: 9 * 60,
      workEndMin: 14 * 60,
    });

    expect(summary.total_busy_hours).toBe(1);
    expect(summary.total_free_hours).toBe(4);
    expect(summary.estimated_task_hours).toBe(4);
    expect(summary.overloaded).toBe(false);
    expect(summary.conflicts).toHaveLength(0);
  });

  it('validates Google Calendar project mapping metadata', () => {
    const valid: GoogleCalendarProjectMapping = {
      project_id: 'proj-noven',
      calendar_id: 'primary',
      calendar_label: 'Praca',
      sync_mode: 'read_only',
      enabled: true,
    };
    expect(validateGCalMapping(valid)).toEqual({ valid: true, errors: [] });

    const invalid: GoogleCalendarProjectMapping = {
      project_id: ' ',
      calendar_id: '',
      calendar_label: '',
      sync_mode: 'read_write',
      enabled: false,
    };
    const res = validateGCalMapping(invalid);
    expect(res.valid).toBe(false);
    expect(res.errors).toHaveLength(3);
  });
});

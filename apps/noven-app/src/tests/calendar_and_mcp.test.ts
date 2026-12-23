import { describe, it, expect } from 'vitest';
import {
  adaptivePxToMinutes,
  buildAdaptiveTimetableMetrics,
  buildResizedEventEnd,
  buildShiftedEventDates,
  computeAdaptiveTimetableLayout,
  computeDayTimetableLayout,
  computeWeekHourBounds,
  eventCoversDate,
  formatEventTimeRange,
  getExpandedHourHeightPx,
  getMondayOfWeek,
  minutesToAdaptivePx,
  shiftDateDays,
  snapMinutesFromOffset,
  splitDateTime,
} from '../utils/calendarLayout';
import type { CalendarEvent } from '../types/cockpit';
// @ts-expect-error JS module without .d.ts declarations
import { TOOLS as RAW_TOOLS, RESOURCES as RAW_RESOURCES } from '../../../../mcp-server/schema.js';

interface McpToolDef {
  name: string;
  description: string;
  inputSchema?: { type?: string };
}

interface McpResourceDef {
  uri: string;
  name: string;
}

const TOOLS = RAW_TOOLS as McpToolDef[];
const RESOURCES = RAW_RESOURCES as McpResourceDef[];

describe('Calendar Timetable Layout & Multi-day Logic', () => {
  it('parses ISO T and space date-times consistently', () => {
    expect(splitDateTime('2026-11-11T10:15')).toEqual({
      date: '2026-11-11',
      time: '10:15',
      minutes: 615,
    });
    expect(splitDateTime('2026-11-11 08:30')).toEqual({
      date: '2026-11-11',
      time: '08:30',
      minutes: 510,
    });
    expect(splitDateTime('2026-11-11')).toEqual({
      date: '2026-11-11',
      time: null,
      minutes: null,
    });
  });

  it('detects multi-day event coverage across all spanned days', () => {
    const hackathon: CalendarEvent = {
      id: 'ev-hack',
      title: 'Hackathon',
      description: '',
      event_date: '2026-11-11',
      end_date: '2026-11-14',
      event_type: 'event',
      color: '#10b981',
      all_day: true,
      location: 'Aula',
    };

    expect(eventCoversDate(hackathon, '2026-11-10')).toBe(false);
    expect(eventCoversDate(hackathon, '2026-11-11')).toBe(true);
    expect(eventCoversDate(hackathon, '2026-11-12')).toBe(true);
    expect(eventCoversDate(hackathon, '2026-11-14')).toBe(true);
    expect(eventCoversDate(hackathon, '2026-11-15')).toBe(false);
    expect(formatEventTimeRange(hackathon)).toBe('11.11 → 14.11 • Cały dzień');
  });

  it('computes non-overlapping timetable blocks and parallel lanes for simultaneous events', () => {
    const events: CalendarEvent[] = [
      {
        id: 'e1',
        title: 'Wykład',
        description: '',
        event_date: '2026-11-11T09:00',
        end_date: '2026-11-11T11:00',
        event_type: 'lecture',
        color: '#a855f7',
        all_day: false,
        location: 'A1',
      },
      {
        id: 'e2',
        title: 'Call projektowy',
        description: '',
        event_date: '2026-11-11T10:00',
        end_date: '2026-11-11T11:30',
        event_type: 'meeting',
        color: '#38bdf8',
        all_day: false,
        location: '',
      },
      {
        id: 'e3',
        title: 'Oddzielne spotkanie',
        description: '',
        event_date: '2026-11-11T14:00',
        end_date: '2026-11-11T15:00',
        event_type: 'call',
        color: '#10b981',
        all_day: false,
        location: '',
      },
      {
        id: 'e4',
        title: 'Delegacja kilkudniowa',
        description: '',
        event_date: '2026-11-10',
        end_date: '2026-11-12',
        event_type: 'event',
        color: '#6366f1',
        all_day: true,
        location: 'Kraków',
      },
    ];

    const layout = computeDayTimetableLayout(events, '2026-11-11', 7, 22);
    expect(layout.bannerEvents).toHaveLength(1);
    expect(layout.bannerEvents[0].event.id).toBe('e4');
    expect(layout.bannerEvents[0].spanLabel).toBe('10.11→12.11');

    expect(layout.timedBlocks).toHaveLength(3);
    const b1 = layout.timedBlocks.find((b) => b.event.id === 'e1')!;
    const b2 = layout.timedBlocks.find((b) => b.event.id === 'e2')!;
    const b3 = layout.timedBlocks.find((b) => b.event.id === 'e3')!;

    // Nakładające się wydarzenia dzielą szerokość na 2 pasma
    expect(b1.totalLanes).toBe(2);
    expect(b2.totalLanes).toBe(2);
    expect(b1.laneIndex).not.toBe(b2.laneIndex);
    expect(b1.widthPercent).toBe(50);

    // Oddzielne wydarzenie zajmuje pełne 100% szerokości
    expect(b3.totalLanes).toBe(1);
    expect(b3.widthPercent).toBe(100);
    expect(b3.startLabel).toBe('14:00');
    expect(b3.endLabel).toBe('15:00');
  });

  it('auto-expands timetable hours and computes Monday anchors without UTC shift', () => {
    const earlyLate: CalendarEvent[] = [
      {
        id: 'early',
        title: 'Ranny trening',
        description: '',
        event_date: '2026-11-11T05:30',
        end_date: '2026-11-11T06:30',
        event_type: 'event',
        color: '#6366f1',
        all_day: false,
        location: '',
      },
      {
        id: 'late',
        title: 'Release nocny',
        description: '',
        event_date: '2026-11-11T22:15',
        end_date: '2026-11-11T23:30',
        event_type: 'deadline',
        color: '#ef4444',
        all_day: false,
        location: '',
      },
    ];

    expect(computeWeekHourBounds([earlyLate])).toEqual({ startHour: 5, endHour: 24 });
    // 2026-11-11 to środa -> poniedziałek to 2026-11-09
    expect(getMondayOfWeek('2026-11-11')).toBe('2026-11-09');
    expect(shiftDateDays('2026-11-09', 7)).toBe('2026-11-16');
  });

  it('snaps click Y offsets to 30-min and 15-min slots accurately', () => {
    // 30-min granularity inside 68px hour cell at 09:00
    expect(snapMinutesFromOffset(5, 68, 9, 30)).toEqual({ minutes: 540, time: '09:00' });
    expect(snapMinutesFromOffset(40, 68, 9, 30)).toEqual({ minutes: 570, time: '09:30' });

    // 15-min granularity inside 160px expanded hour cell at 14:00
    expect(snapMinutesFromOffset(10, 160, 14, 15)).toEqual({ minutes: 840, time: '14:00' });
    expect(snapMinutesFromOffset(45, 160, 14, 15)).toEqual({ minutes: 855, time: '14:15' });
    expect(snapMinutesFromOffset(90, 160, 14, 15)).toEqual({ minutes: 870, time: '14:30' });
    expect(snapMinutesFromOffset(150, 160, 14, 15)).toEqual({ minutes: 885, time: '14:45' });
    // Out-of-bounds clamping stays inside the clicked hour
    expect(snapMinutesFromOffset(999, 160, 14, 15)).toEqual({ minutes: 885, time: '14:45' });
    expect(snapMinutesFromOffset(-20, 160, 14, 15)).toEqual({ minutes: 840, time: '14:00' });
  });

  it('computes adaptive pixel layout when an individual hour is expanded', () => {
    const baseHeight = 60;
    const expandedHeight = getExpandedHourHeightPx(baseHeight); // max(152, 144) = 152
    expect(expandedHeight).toBe(152);

    const metrics = buildAdaptiveTimetableMetrics(8, 12, baseHeight, 9, expandedHeight);
    // Rows: 8 (60px), 9 (152px), 10 (60px), 11 (60px) -> total = 332px
    expect(metrics.totalHeightPx).toBe(332);
    expect(metrics.rows[0]).toEqual({ hour: 8, topPx: 0, heightPx: 60, isExpanded: false });
    expect(metrics.rows[1]).toEqual({ hour: 9, topPx: 60, heightPx: 152, isExpanded: true });
    expect(metrics.rows[2]).toEqual({ hour: 10, topPx: 212, heightPx: 60, isExpanded: false });

    // Pixel mapping for 09:30 should be 60 + 76 = 136px
    expect(minutesToAdaptivePx(9 * 60 + 30, metrics)).toBe(136);
    // Inverse pixel-to-minutes mapping
    expect(adaptivePxToMinutes(136, metrics, 30)).toBe(9 * 60 + 30);
    expect(adaptivePxToMinutes(212, metrics, 30)).toBe(10 * 60);

    const events: CalendarEvent[] = [
      {
        id: 'ev-in-expanded',
        title: 'Standup',
        description: '',
        event_date: '2026-11-11T09:15',
        end_date: '2026-11-11T09:45',
        event_type: 'meeting',
        color: '#38bdf8',
        all_day: false,
        location: '',
      },
      {
        id: 'ev-after-expanded',
        title: 'Review',
        description: '',
        event_date: '2026-11-11T10:30',
        end_date: '2026-11-11T11:30',
        event_type: 'call',
        color: '#10b981',
        all_day: false,
        location: '',
      },
    ];

    const adaptive = computeAdaptiveTimetableLayout(events, '2026-11-11', 8, 12, baseHeight, 9, expandedHeight);
    const b1 = adaptive.timedBlocks.find((b) => b.event.id === 'ev-in-expanded')!;
    const b2 = adaptive.timedBlocks.find((b) => b.event.id === 'ev-after-expanded')!;

    // 09:15 -> 60 + 38 = 98px; 09:45 -> 60 + 114 = 174px; height = 76px
    expect(b1.topPx).toBe(98);
    expect(b1.heightPx).toBe(76);
    // 10:30 -> 212 + 30 = 242px; 11:30 -> 272 + 30 = 302px; height = 60px
    expect(b2.topPx).toBe(242);
    expect(b2.heightPx).toBe(60);
  });

  it('builds shifted and resized event timestamps preserving duration and bounds', () => {
    const ev: CalendarEvent = {
      id: 'ev-drag',
      title: 'Warsztat',
      description: '',
      event_date: '2026-11-11T10:00',
      end_date: '2026-11-11T11:30',
      event_type: 'meeting',
      color: '#6366f1',
      all_day: false,
      location: '',
    };

    expect(buildShiftedEventDates(ev, '2026-11-12', 14 * 60 + 30)).toEqual({
      event_date: '2026-11-12T14:30',
      end_date: '2026-11-12T16:00',
    });

    expect(buildResizedEventEnd(ev, 12 * 60 + 15)).toBe('2026-11-11T12:15');
    // Enforces minimum 15-minute duration
    expect(buildResizedEventEnd(ev, 9 * 60)).toBe('2026-11-11T10:15');
  });
});

describe('Noven MCP Server Tooling Contract', () => {
  it('exposes complete unique AI agent tools including calendar, cockpit, tasks, sprints, notes, locks & schema', () => {
    const names = TOOLS.map((t) => t.name);
    const uniqueNames = new Set(names);
    expect(uniqueNames.size).toBe(names.length);

    const expectedTools = [
      'noven_get_status',
      'noven_get_active_context',
      'noven_inspect_schema',
      'noven_list_locks',
      'noven_acquire_lock',
      'noven_release_lock',
      'noven_list_projects',
      'noven_get_project',
      'noven_create_project',
      'noven_update_project',
      'noven_set_project_target_date',
      'noven_list_columns',
      'noven_list_tasks',
      'noven_get_task',
      'noven_get_kanban_board',
      'noven_create_task',
      'noven_update_task',
      'noven_manage_task_relations',
      'noven_move_task',
      'noven_schedule_task',
      'noven_complete_task',
      'noven_delete_task',
      'noven_get_cockpit',
      'noven_get_week_schedule',
      'noven_list_events',
      'noven_get_event',
      'noven_create_event',
      'noven_update_event',
      'noven_delete_event',
      'noven_import_ics',
      'noven_list_sprints',
      'noven_get_active_sprint',
      'noven_create_sprint',
      'noven_start_sprint',
      'noven_end_sprint',
      'noven_assign_task_to_sprint',
      'noven_get_kpi_summary',
      'noven_get_burndown',
      'noven_get_velocity',
      'noven_list_notes',
      'noven_get_note',
      'noven_create_note',
      'noven_update_note',
      'noven_delete_note',
      'noven_get_graph',
      'noven_get_global_graph',
      'noven_parse_nvt',
      'noven_vault_sync',
      'noven_git_status',
      'noven_git_commit',
      'noven_sync_project_files',
    ];

    for (const toolName of expectedTools) {
      expect(names).toContain(toolName);
    }

    for (const t of TOOLS) {
      expect(t.description.length).toBeGreaterThan(10);
      expect(t.inputSchema?.type).toBe('object');
    }

    const resUris = RESOURCES.map((r) => r.uri);
    expect(resUris).toContain('noven://projects');
    expect(resUris).toContain('noven://cockpit');
    expect(resUris).toContain('noven://nvt-syntax');
  });
});

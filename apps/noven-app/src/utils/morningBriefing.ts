import type { Task } from '../types/kanban';
import type { CalendarEvent, CockpitProjectSummary } from '../types/cockpit';
import { eventCoversDate, formatLocalDate, minutesToHHMM, splitDateTime } from './calendarLayout';

export interface BriefingTask {
  task: Task;
  projectName: string;
  projectColor: string;
  isOverdue: boolean;
  score: number;
  reason: string;
}

export interface FreeWorkWindow {
  date: string;
  startMinutes: number;
  endMinutes: number;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

export interface SuggestedFocusBlock {
  task: Task;
  projectName: string;
  projectColor: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

export interface MorningBriefingData {
  date: string;
  topPriorities: BriefingTask[];
  overdueRisks: BriefingTask[];
  freeWindows: FreeWorkWindow[];
  suggestedFocusBlocks: SuggestedFocusBlock[];
  summaryText: string;
}

const WORKDAY_START_MIN = 9 * 60;
const WORKDAY_END_MIN = 18 * 60;
const MIN_FREE_WINDOW_MIN = 30;
const DEFAULT_FOCUS_BLOCK_MIN = 60;
const MAX_FOCUS_BLOCK_MIN = 90;

const PRIORITY_WEIGHT: Record<string, number> = {
  critical: 50,
  high: 35,
  medium: 18,
  low: 8,
  none: 0,
};

function mergeIntervals(intervals: Array<[number, number]>): Array<[number, number]> {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], curr[1]);
    } else {
      merged.push([curr[0], curr[1]]);
    }
  }
  return merged;
}

export function computeFreeWorkWindows(
  events: CalendarEvent[],
  todayStr: string,
  workStartMin = WORKDAY_START_MIN,
  workEndMin = WORKDAY_END_MIN
): FreeWorkWindow[] {
  const busy: Array<[number, number]> = [];

  for (const ev of events) {
    if (ev.all_day) continue;
    if (!eventCoversDate(ev, todayStr)) continue;
    const startParsed = splitDateTime(ev.event_date);
    if (startParsed.minutes === null) continue;
    const endParsed = ev.end_date ? splitDateTime(ev.end_date) : null;

    let s = startParsed.date === todayStr ? startParsed.minutes : workStartMin;
    let e =
      endParsed && endParsed.date === todayStr && endParsed.minutes !== null
        ? endParsed.minutes
        : s + 60;

    s = Math.max(workStartMin, s);
    e = Math.min(workEndMin, e);
    if (e > s) {
      busy.push([s, e]);
    }
  }

  const mergedBusy = mergeIntervals(busy);
  const windows: FreeWorkWindow[] = [];
  let cursor = workStartMin;

  for (const [bStart, bEnd] of mergedBusy) {
    if (bStart - cursor >= MIN_FREE_WINDOW_MIN) {
      windows.push({
        date: todayStr,
        startMinutes: cursor,
        endMinutes: bStart,
        startTime: minutesToHHMM(cursor),
        endTime: minutesToHHMM(bStart),
        durationMinutes: bStart - cursor,
      });
    }
    cursor = Math.max(cursor, bEnd);
  }

  if (workEndMin - cursor >= MIN_FREE_WINDOW_MIN) {
    windows.push({
      date: todayStr,
      startMinutes: cursor,
      endMinutes: workEndMin,
      startTime: minutesToHHMM(cursor),
      endTime: minutesToHHMM(workEndMin),
      durationMinutes: workEndMin - cursor,
    });
  }

  return windows;
}

export function buildMorningBriefing(input: {
  tasks: Task[];
  events: CalendarEvent[];
  projects: CockpitProjectSummary[];
  now?: Date;
}): MorningBriefingData {
  const todayStr = formatLocalDate(input.now ?? new Date());
  const projectMap = new Map<string, CockpitProjectSummary>();
  for (const p of input.projects) {
    projectMap.set(p.id, p);
  }

  const openTasks = input.tasks.filter((t) => !t.completed_at);

  const scored: BriefingTask[] = openTasks.map((task) => {
    const proj = projectMap.get(task.project_id);
    const dueDay = task.due_date ? task.due_date.slice(0, 10) : null;
    const schedDay = task.scheduled_date ? task.scheduled_date.slice(0, 10) : null;
    const isOverdue = Boolean(dueDay && dueDay < todayStr);
    const isDueToday = dueDay === todayStr;
    const isScheduledToday = schedDay === todayStr;

    let score = PRIORITY_WEIGHT[task.priority] ?? 0;
    const reasons: string[] = [];

    if (isOverdue) {
      score += 100;
      reasons.push(`zaległe (${dueDay})`);
    } else if (isDueToday) {
      score += 45;
      reasons.push('termin dziś');
    }

    if (isScheduledToday) {
      score += 25;
      reasons.push('zaplanowane na dziś');
    }

    if (task.priority === 'critical') reasons.push('krytyczny');
    else if (task.priority === 'high') reasons.push('wysoki');

    return {
      task,
      projectName: proj?.name || 'Projekt',
      projectColor: proj?.color || '#6366f1',
      isOverdue,
      score,
      reason: reasons.length > 0 ? reasons.join(' · ') : 'do realizacji',
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (a.task.due_date || '9999-99-99').localeCompare(b.task.due_date || '9999-99-99');
  });

  const overdueRisks = scored.filter((item) => item.isOverdue).slice(0, 5);
  const topPriorities = scored.filter((item) => item.score > 0).slice(0, 3);
  if (topPriorities.length === 0 && scored.length > 0) {
    topPriorities.push(...scored.slice(0, 3));
  }

  const freeWindows = computeFreeWorkWindows(input.events, todayStr);
  const suggestedFocusBlocks: SuggestedFocusBlock[] = [];

  // Allocate top priorities deterministically into available free windows
  let windowIdx = 0;
  let windowCursor = freeWindows[0]?.startMinutes ?? WORKDAY_START_MIN;

  for (const prio of topPriorities) {
    const estMinutes =
      prio.task.estimated_hours && prio.task.estimated_hours > 0
        ? Math.min(MAX_FOCUS_BLOCK_MIN, Math.max(30, Math.round(prio.task.estimated_hours * 60)))
        : DEFAULT_FOCUS_BLOCK_MIN;

    while (windowIdx < freeWindows.length) {
      const win = freeWindows[windowIdx];
      if (windowCursor < win.startMinutes) {
        windowCursor = win.startMinutes;
      }
      const remaining = win.endMinutes - windowCursor;
      if (remaining >= MIN_FREE_WINDOW_MIN) {
        const dur = Math.min(estMinutes, remaining);
        suggestedFocusBlocks.push({
          task: prio.task,
          projectName: prio.projectName,
          projectColor: prio.projectColor,
          date: todayStr,
          startTime: minutesToHHMM(windowCursor),
          endTime: minutesToHHMM(windowCursor + dur),
          durationMinutes: dur,
        });
        windowCursor += dur + 15; // 15-min break buffer
        break;
      }
      windowIdx++;
      windowCursor = freeWindows[windowIdx]?.startMinutes ?? WORKDAY_END_MIN;
    }
  }

  const totalFreeMin = freeWindows.reduce((acc, w) => acc + w.durationMinutes, 0);
  const freeHoursLabel = (totalFreeMin / 60).toFixed(1).replace(/\.0$/, '');
  const summaryText =
    topPriorities.length === 0
      ? `Brak otwartych pilnych zadań. Masz ${freeHoursLabel} h wolnego czasu w oknie roboczym 09:00–18:00.`
      : `Priorytety na dziś: ${topPriorities.length}, zaległe ryzyka: ${overdueRisks.length}, wolne okna: ${freeHoursLabel} h.`;

  return {
    date: todayStr,
    topPriorities,
    overdueRisks,
    freeWindows,
    suggestedFocusBlocks,
    summaryText,
  };
}

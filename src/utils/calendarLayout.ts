import type { CalendarEvent } from '../types/cockpit';

export interface ParsedDateTime {
  date: string; // YYYY-MM-DD
  time: string | null; // HH:MM
  minutes: number | null; // 0..1439
}

export interface TimetableBlock {
  event: CalendarEvent;
  startMinutes: number;
  endMinutes: number;
  startLabel: string;
  endLabel: string;
  topPercent: number;
  heightPercent: number;
  leftPercent: number;
  widthPercent: number;
  laneIndex: number;
  totalLanes: number;
}

export interface BannerEventItem {
  event: CalendarEvent;
  spanLabel?: string;
}

export interface DayTimetableLayout {
  bannerEvents: BannerEventItem[];
  timedBlocks: TimetableBlock[];
}

export function formatLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseLocalDate(dateStr: string): Date {
  const clean = dateStr.slice(0, 10);
  const [y, m, d] = clean.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

export function shiftDateDays(dateStr: string, deltaDays: number): string {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + deltaDays);
  return formatLocalDate(d);
}

export function getMondayOfWeek(anchor?: Date | string): string {
  const d =
    typeof anchor === 'string'
      ? parseLocalDate(anchor)
      : anchor
      ? new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())
      : new Date();
  const day = d.getDay(); // 0=Sun .. 6=Sat
  const diffToMon = (day + 6) % 7;
  d.setDate(d.getDate() - diffToMon);
  return formatLocalDate(d);
}

export function splitDateTime(raw?: string | null): ParsedDateTime {
  if (!raw || !raw.trim()) {
    return { date: '', time: null, minutes: null };
  }
  const s = raw.trim();
  const sepIdx = s.indexOf('T') >= 0 ? s.indexOf('T') : s.indexOf(' ');
  if (sepIdx >= 10) {
    const date = s.slice(0, 10);
    const timeRaw = s.slice(sepIdx + 1, sepIdx + 6);
    const [hhStr, mmStr] = timeRaw.split(':');
    const hh = parseInt(hhStr, 10);
    const mm = parseInt(mmStr, 10);
    if (!Number.isNaN(hh) && !Number.isNaN(mm) && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      const hhPadded = String(hh).padStart(2, '0');
      const mmPadded = String(mm).padStart(2, '0');
      return {
        date,
        time: `${hhPadded}:${mmPadded}`,
        minutes: hh * 60 + mm,
      };
    }
    return { date, time: null, minutes: null };
  }
  return { date: s.slice(0, 10), time: null, minutes: null };
}

export function getEffectiveDateBounds(ev: Pick<CalendarEvent, 'event_date' | 'end_date'>): {
  startDay: string;
  endDay: string;
} {
  const start = splitDateTime(ev.event_date);
  const end = splitDateTime(ev.end_date);
  const startDay = start.date;
  const endDay = end.date && end.date >= startDay ? end.date : startDay;
  return { startDay, endDay };
}

export function eventCoversDate(ev: Pick<CalendarEvent, 'event_date' | 'end_date'>, dateStr: string): boolean {
  const { startDay, endDay } = getEffectiveDateBounds(ev);
  if (!startDay) return false;
  return startDay <= dateStr && dateStr <= endDay;
}

export function formatShortDate(dateStr: string): string {
  const parts = dateStr.slice(0, 10).split('-');
  if (parts.length === 3) {
    return `${parts[2]}.${parts[1]}`;
  }
  return dateStr;
}

export function formatEventTimeRange(ev: CalendarEvent): string {
  const start = splitDateTime(ev.event_date);
  const end = splitDateTime(ev.end_date);
  const isMultiDay = Boolean(end.date && end.date > start.date);

  if (ev.all_day || !start.time) {
    if (isMultiDay) {
      return `${formatShortDate(start.date)} → ${formatShortDate(end.date)} • Cały dzień`;
    }
    return 'Cały dzień';
  }

  if (end.date) {
    if (isMultiDay) {
      const eTime = end.time || '23:59';
      return `${formatShortDate(start.date)} ${start.time} → ${formatShortDate(end.date)} ${eTime}`;
    }
    if (end.time && end.time !== start.time) {
      return `${start.time}–${end.time}`;
    }
  }
  return start.time;
}

export function computeWeekHourBounds(daysEvents: CalendarEvent[][]): {
  startHour: number;
  endHour: number;
} {
  let minHour = 7;
  let maxHour = 22;

  for (const list of daysEvents) {
    for (const ev of list) {
      if (ev.all_day) continue;
      const start = splitDateTime(ev.event_date);
      const end = splitDateTime(ev.end_date);
      if (start.minutes !== null) {
        minHour = Math.min(minHour, Math.floor(start.minutes / 60));
        const endM =
          end.date === start.date && end.minutes !== null && end.minutes > start.minutes
            ? end.minutes
            : start.minutes + 60;
        maxHour = Math.max(maxHour, Math.ceil(endM / 60));
      }
      if (end.minutes !== null && (!end.date || end.date === start.date)) {
        maxHour = Math.max(maxHour, Math.ceil(end.minutes / 60));
      }
    }
  }

  return {
    startHour: Math.max(0, minHour),
    endHour: Math.min(24, Math.max(minHour + 4, maxHour)),
  };
}

function minutesToHHMM(mins: number): string {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(mins)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function computeDayTimetableLayout(
  events: CalendarEvent[],
  dateStr: string,
  gridStartHour: number,
  gridEndHour: number
): DayTimetableLayout {
  const gridStartMin = gridStartHour * 60;
  const gridEndMin = gridEndHour * 60;
  const totalSpanMin = Math.max(60, gridEndMin - gridStartMin);

  const bannerEvents: BannerEventItem[] = [];
  const rawTimed: Array<{
    event: CalendarEvent;
    startMinutes: number;
    endMinutes: number;
    startLabel: string;
    endLabel: string;
  }> = [];

  for (const ev of events) {
    if (!eventCoversDate(ev, dateStr)) continue;
    const { startDay, endDay } = getEffectiveDateBounds(ev);
    const isMultiDay = endDay > startDay;
    const startParsed = splitDateTime(ev.event_date);
    const endParsed = splitDateTime(ev.end_date);

    if (ev.all_day || startParsed.minutes === null) {
      const spanLabel = isMultiDay
        ? `${formatShortDate(startDay)}→${formatShortDate(endDay)}`
        : undefined;
      bannerEvents.push({ event: ev, spanLabel });
      continue;
    }

    if (isMultiDay) {
      // Multi-day timed event: show multi-day context banner + interval on boundary days
      bannerEvents.push({
        event: ev,
        spanLabel: `${formatShortDate(startDay)} ${startParsed.time}→${formatShortDate(endDay)} ${endParsed.time || '23:59'}`,
      });
      if (dateStr > startDay && dateStr < endDay) {
        continue; // Full middle day represented cleanly in multi-day banner strip
      }
      if (dateStr === startDay) {
        const s = startParsed.minutes;
        const e = gridEndMin;
        if (e > s) {
          const cs = Math.max(gridStartMin, s);
          const ce = Math.min(gridEndMin, Math.max(cs + 30, e));
          rawTimed.push({
            event: ev,
            startMinutes: cs,
            endMinutes: ce,
            startLabel: startParsed.time!,
            endLabel: '24:00',
          });
        }
        continue;
      }
      if (dateStr === endDay && endParsed.minutes !== null && endParsed.minutes > gridStartMin) {
        const cs = gridStartMin;
        const ce = Math.min(gridEndMin, Math.max(cs + 30, endParsed.minutes));
        rawTimed.push({
          event: ev,
          startMinutes: cs,
          endMinutes: ce,
          startLabel: minutesToHHMM(cs),
          endLabel: endParsed.time!,
        });
        continue;
      }
      continue;
    }

    // Single-day timed event
    const rawStart = startParsed.minutes;
    const rawEnd =
      endParsed.minutes !== null && endParsed.minutes > rawStart
        ? endParsed.minutes
        : rawStart + 60;

    const clampedStart = Math.max(gridStartMin, Math.min(gridEndMin - 30, rawStart));
    const clampedEnd = Math.min(gridEndMin, Math.max(clampedStart + 30, rawEnd));

    rawTimed.push({
      event: ev,
      startMinutes: clampedStart,
      endMinutes: clampedEnd,
      startLabel: startParsed.time!,
      endLabel: endParsed.minutes !== null && endParsed.minutes > rawStart ? endParsed.time! : minutesToHHMM(rawEnd),
    });
  }

  // Sort by start time ascending, then longer duration first
  rawTimed.sort((a, b) => {
    if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
    return b.endMinutes - b.startMinutes - (a.endMinutes - a.startMinutes);
  });

  // Pack overlapping events into connected clusters with greedy lane assignment
  const timedBlocks: TimetableBlock[] = [];
  let i = 0;
  while (i < rawTimed.length) {
    // Find connected overlap component
    let clusterEnd = rawTimed[i].endMinutes;
    let j = i + 1;
    while (j < rawTimed.length && rawTimed[j].startMinutes < clusterEnd) {
      clusterEnd = Math.max(clusterEnd, rawTimed[j].endMinutes);
      j++;
    }

    const cluster = rawTimed.slice(i, j);
    const laneEndTimes: number[] = [];
    const assignedLanes: number[] = [];

    for (const item of cluster) {
      let placedLane = laneEndTimes.findIndex((endT) => endT <= item.startMinutes);
      if (placedLane === -1) {
        placedLane = laneEndTimes.length;
        laneEndTimes.push(item.endMinutes);
      } else {
        laneEndTimes[placedLane] = item.endMinutes;
      }
      assignedLanes.push(placedLane);
    }

    const totalLanes = Math.max(1, laneEndTimes.length);
    const widthPercent = 100 / totalLanes;

    cluster.forEach((item, idx) => {
      const laneIndex = assignedLanes[idx];
      const topPercent = ((item.startMinutes - gridStartMin) / totalSpanMin) * 100;
      const heightPercent = Math.max(
        ((item.endMinutes - item.startMinutes) / totalSpanMin) * 100,
        (25 / totalSpanMin) * 100
      );
      timedBlocks.push({
        event: item.event,
        startMinutes: item.startMinutes,
        endMinutes: item.endMinutes,
        startLabel: item.startLabel,
        endLabel: item.endLabel,
        topPercent,
        heightPercent,
        leftPercent: laneIndex * widthPercent,
        widthPercent,
        laneIndex,
        totalLanes,
      });
    });

    i = j;
  }

  return { bannerEvents, timedBlocks };
}

/**
 * Lokalne helpery dat (unikają pułapki `new Date("YYYY-MM-DD")`, które JS parsuje jako UTC 00:00,
 * powodując przesunięcie o -1 dzień w strefach takich jak Europe/Warsaw).
 */

export function formatLocalDateISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDate(dateStr?: string | null): Date | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const dt = new Date(year, month - 1, day);
    if (
      dt.getFullYear() === year &&
      dt.getMonth() === month - 1 &&
      dt.getDate() === day
    ) {
      return dt;
    }
    return null;
  }

  // Jeśli string zaczyna się od YYYY-MM-DD (np. timestamp ISO), a potrzebujemy dnia kalendarzowego:
  const prefixMatch = /^(\d{4})-(\d{2})-(\d{2})T/.exec(trimmed);
  if (prefixMatch) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
    }
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

export function startOfLocalToday(now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function isDateOverdue(
  dateStr?: string | null,
  isCompleted = false,
  now: Date = new Date()
): boolean {
  if (!dateStr || isCompleted) return false;
  const target = parseLocalDate(dateStr);
  if (!target) return false;
  return target.getTime() < startOfLocalToday(now).getTime();
}

export function diffLocalDaysFromToday(
  dateStr?: string | null,
  now: Date = new Date()
): number | null {
  const target = parseLocalDate(dateStr);
  if (!target) return null;
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((target.getTime() - startOfLocalToday(now).getTime()) / msPerDay);
}

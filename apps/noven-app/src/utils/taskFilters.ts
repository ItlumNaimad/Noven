export type TaskSourceFilter = 'all' | 'ui' | 'ai' | 'mcp' | 'novus' | 'nvt';

export const TASK_SOURCE_FILTER_OPTIONS: { id: TaskSourceFilter; label: string }[] = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'ui', label: 'UI' },
  { id: 'ai', label: 'AI' },
  { id: 'mcp', label: 'MCP' },
  { id: 'novus', label: 'Novus' },
  { id: 'nvt', label: 'NVT' },
];

export interface ChecklistProgress {
  done: number;
  total: number;
  percent: number;
}

const CHECKBOX_RE = /^(?:[-*]\s+\[([ xX])\]|\+\[([ xX]?)\])\s+/;

/**
 * Counts Markdown (`- [x]` / `- [ ]` / `* [x]`) and NVT (`+[x]` / `+[]` / `+[ ]`)
 * checklist items in a task description, ignoring fenced code blocks.
 */
export function getChecklistProgress(description?: string | null): ChecklistProgress {
  if (!description) {
    return { done: 0, total: 0, percent: 0 };
  }

  let done = 0;
  let total = 0;
  let inFence = false;

  for (const rawLine of description.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const match = trimmed.match(CHECKBOX_RE);
    if (!match) continue;

    total += 1;
    const state = (match[1] ?? match[2] ?? '').trim().toLowerCase();
    if (state === 'x') {
      done += 1;
    }
  }

  return {
    done,
    total,
    percent: total > 0 ? Math.round((done / total) * 100) : 0,
  };
}

/**
 * Matches a task's `source` value against the Kanban board source filter.
 */
export function matchesSourceFilter(source: string | null | undefined, filter: TaskSourceFilter): boolean {
  if (filter === 'all') return true;
  const normalized = (source ?? '').trim().toLowerCase();

  switch (filter) {
    case 'ui':
      return normalized === '' || normalized === 'ui';
    case 'mcp':
      return normalized === 'mcp';
    case 'novus':
      return normalized === 'novus';
    case 'nvt':
      return normalized === 'nvt' || normalized === 'nvt_editor' || normalized === 'nvt_repair';
    case 'ai':
      return (
        normalized !== '' &&
        normalized !== 'ui' &&
        normalized !== 'nvt' &&
        normalized !== 'nvt_editor' &&
        normalized !== 'nvt_repair'
      );
    default:
      return true;
  }
}

export interface RelationBadgeState {
  subtaskLabel: string | null;
  subtasksComplete: boolean;
  openBlockers: number;
}

export function getRelationBadgeState(
  summary?: { task_id?: string; subtasks_done: number; subtasks_total: number; open_blockers: number; total_blockers?: number } | null
): RelationBadgeState {
  if (!summary) {
    return { subtaskLabel: null, subtasksComplete: false, openBlockers: 0 };
  }
  const hasSubtasks = summary.subtasks_total > 0;
  return {
    subtaskLabel: hasSubtasks ? `${summary.subtasks_done}/${summary.subtasks_total}` : null,
    subtasksComplete: hasSubtasks && summary.subtasks_done >= summary.subtasks_total,
    openBlockers: summary.open_blockers,
  };
}

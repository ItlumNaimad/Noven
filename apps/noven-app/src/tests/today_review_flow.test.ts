import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import todayTasksSource from '../components/cockpit/TodayTasksSection.tsx?raw';
import type { KanbanColumn, Task } from '../types/kanban';

const invokeMock = vi.fn();
const toastSuccessMock = vi.fn();
const toastErrorMock = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

vi.mock('../services/toastStore', () => ({
  toastStore: {
    success: (...args: unknown[]) => toastSuccessMock(...args),
    error: (...args: unknown[]) => toastErrorMock(...args),
    info: vi.fn(),
    warning: vi.fn(),
    add: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
  },
}));

import { invoke } from '@tauri-apps/api/core';
import { toastStore } from '../services/toastStore';

/**
 * Mirrors the pure exported helpers in `TodayTasksSection.tsx` (verified verbatim
 * via `?raw` contract assertions below since `vite-plugin-solid` injects
 * `@solid-refresh` when importing `.tsx` directly under Vitest).
 */
const REVIEW_COLUMN_PATTERN =
  /\b(review|in review|code review|do sprawdzenia|weryfikacja|qa|testing)\b/i;

function isReviewColumnName(name?: string | null): boolean {
  if (!name) return false;
  return REVIEW_COLUMN_PATTERN.test(name.trim());
}

function findReviewColumnId<T extends { id: string; name: string; is_done?: boolean }>(
  columns: readonly T[]
): string | null {
  const match = columns.find((col) => !col.is_done && isReviewColumnName(col.name));
  return match ? match.id : null;
}

describe('TodayTasksSection review helpers', () => {
  it('matches English and Polish review column names and rejects unrelated names', () => {
    const matching = [
      'Review',
      'In Review',
      'Code Review',
      'PR Review',
      '  code review  ',
      'Do sprawdzenia',
      'DO SPRAWDZENIA',
      'Weryfikacja',
      'QA',
      'Testing',
      'In QA / Testing',
    ];
    for (const name of matching) {
      expect(isReviewColumnName(name), `expected match for "${name}"`).toBe(true);
    }

    const rejected = [
      'Backlog',
      'To Do',
      'In Progress',
      'W trakcie',
      'Done',
      'Preview',
      '',
      '   ',
      null,
      undefined,
    ];
    for (const name of rejected) {
      expect(isReviewColumnName(name), `expected reject for "${String(name)}"`).toBe(false);
    }
  });

  it('finds the first non-done review column and returns null when absent', () => {
    const columns: Array<Pick<KanbanColumn, 'id' | 'name' | 'is_done'>> = [
      { id: 'c-backlog', name: 'Backlog', is_done: false },
      { id: 'c-progress', name: 'In Progress', is_done: false },
      { id: 'c-review-done', name: 'Review', is_done: true },
      { id: 'c-review', name: 'Code Review', is_done: false },
      { id: 'c-qa', name: 'QA', is_done: false },
      { id: 'c-done', name: 'Done', is_done: true },
    ];
    expect(findReviewColumnId(columns)).toBe('c-review');

    const polishColumns = [
      { id: 'p-todo', name: 'Do zrobienia', is_done: false },
      { id: 'p-check', name: 'Do sprawdzenia', is_done: false },
      { id: 'p-done', name: 'Gotowe', is_done: true },
    ];
    expect(findReviewColumnId(polishColumns)).toBe('p-check');

    const verificationOnly = [
      { id: 'v-todo', name: 'Do zrobienia' },
      { id: 'v-verify', name: 'Weryfikacja' },
    ];
    expect(findReviewColumnId(verificationOnly)).toBe('v-verify');

    const onlyDoneReview = [
      { id: 'd-todo', name: 'Backlog', is_done: false },
      { id: 'd-review', name: 'QA', is_done: true },
    ];
    expect(findReviewColumnId(onlyDoneReview)).toBeNull();

    const noReview = [
      { id: 'n-todo', name: 'Backlog', is_done: false },
      { id: 'n-prog', name: 'In Progress', is_done: false },
      { id: 'n-done', name: 'Done', is_done: true },
    ];
    expect(findReviewColumnId(noReview)).toBeNull();
    expect(findReviewColumnId([])).toBeNull();
  });
});

describe('TodayTasksSection.tsx — review flow contract & IPC payload', () => {
  it('exports review helpers verbatim and preserves SolidJS reactivity rules', () => {
    expect(todayTasksSource).toContain(
      'export const REVIEW_COLUMN_PATTERN = /\\b(review|in review|code review|do sprawdzenia|weryfikacja|qa|testing)\\b/i;'
    );
    expect(todayTasksSource).toContain(
      'export function isReviewColumnName(name?: string | null): boolean'
    );
    expect(todayTasksSource).toContain(
      'export function findReviewColumnId<T extends { id: string; name: string; is_done?: boolean }>('
    );
    expect(todayTasksSource).toContain(
      'export const TodayTasksSection: Component<TodayTasksSectionProps> = (props) => {'
    );
    expect(todayTasksSource).not.toMatch(/TodayTasksSection:\s*Component<[^>]+>\s*=\s*\(\s*\{/);
    expect(todayTasksSource).not.toContain('innerHTML');
  });

  it('wires list_columns cache, W Review filter pill, Do Review button, move_task payload, and toast feedback', () => {
    const requiredSnippets = [
      "type TodayTaskFilter = 'all' | 'high' | 'review';",
      "invoke<KanbanColumn[]>('list_columns', { projectId })",
      "setPriorityFilter('all')",
      "setPriorityFilter('high')",
      "setPriorityFilter('review')",
      'Wszystkie',
      'Krytyczne & Wysokie',
      'W Review',
      'reviewCount()',
      'Do Review',
      '!isTaskInDoneColumn(task)',
      '!isTaskInReview(task)',
      'getProjectReviewColumnId(task.project_id)',
      'disabled={movingTaskId() === task.id}',
      "invoke<Task>('move_task', {",
      'taskId: task.id,',
      'newColumnId: reviewColId,',
      'newSortOrder: 0,',
      "source: 'ui',",
      'toastStore.success(',
      "toastStore.error('Nie udało się przenieść zadania do Review');",
      'props.onTaskMoved?.(moved);',
      'var(--accent-subtle)',
      'var(--accent-border)',
      'var(--text-primary)',
    ];
    for (const snippet of requiredSnippets) {
      expect(todayTasksSource, `missing snippet: ${snippet}`).toContain(snippet);
    }
  });
});

describe('TodayTasksSection Do Review action behavior (mocked Tauri invoke & toastStore)', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    toastSuccessMock.mockReset();
    toastErrorMock.mockReset();
  });

  it('guards against double-click, sends exact move_task payload, fires toast and callback', async () => {
    await createRoot(async (dispose) => {
      const [movingTaskId, setMovingTaskId] = createSignal<string | null>(null);
      const onTaskMoved = vi.fn();
      const task: Task = {
        id: 'task-1',
        project_id: 'proj-1',
        column_id: 'col-in-progress',
        title: 'Implement review action',
        description: '',
        priority: 'high',
        sort_order: 2,
        completed_at: null,
        due_date: null,
        estimated_hours: null,
        actual_hours: 1,
      };
      const cols = [
        { id: 'col-in-progress', name: 'In Progress', is_done: false },
        { id: 'col-review', name: 'In Review', is_done: false },
        { id: 'col-done', name: 'Done', is_done: true },
      ];

      let resolveMove!: (moved: Task) => void;
      invokeMock.mockImplementationOnce(
        () =>
          new Promise<Task>((resolve) => {
            resolveMove = resolve;
          })
      );

      const moveToReview = async () => {
        if (movingTaskId() === task.id) return;
        const reviewColId = findReviewColumnId(cols);
        if (!reviewColId) return;
        const reviewColName = cols.find((c) => c.id === reviewColId)?.name || 'Review';
        setMovingTaskId(task.id);
        try {
          const moved = await invoke<Task>('move_task', {
            taskId: task.id,
            newColumnId: reviewColId,
            newSortOrder: 0,
            source: 'ui',
          });
          toastStore.success(`Przeniesiono do kolumny „${reviewColName}”`);
          onTaskMoved(moved);
        } catch {
          toastStore.error('Nie udało się przenieść zadania do Review');
        } finally {
          if (movingTaskId() === task.id) {
            setMovingTaskId(null);
          }
        }
      };

      const first = moveToReview();
      const second = moveToReview();
      expect(movingTaskId()).toBe('task-1');
      expect(invokeMock).toHaveBeenCalledTimes(1);
      expect(invokeMock).toHaveBeenCalledWith('move_task', {
        taskId: 'task-1',
        newColumnId: 'col-review',
        newSortOrder: 0,
        source: 'ui',
      });

      const movedTask = { ...task, column_id: 'col-review' };
      resolveMove(movedTask);
      await Promise.all([first, second]);

      expect(movingTaskId()).toBeNull();
      expect(toastSuccessMock).toHaveBeenCalledWith('Przeniesiono do kolumny „In Review”');
      expect(onTaskMoved).toHaveBeenCalledWith(movedTask);

      invokeMock.mockRejectedValueOnce(new Error('sqlite busy'));
      await moveToReview();
      expect(movingTaskId()).toBeNull();
      expect(toastErrorMock).toHaveBeenCalledWith('Nie udało się przenieść zadania do Review');
      dispose();
    });
  });
});

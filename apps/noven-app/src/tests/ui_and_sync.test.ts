import { describe, it, expect, vi, beforeEach } from 'vitest';

const invokeMock = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: any[]) => invokeMock(...args),
}));

import { confirmAction, confirmState, resolveConfirm } from '../stores/confirmStore';
import { getContrastTextColor } from '../utils/colorContrast';
import { cockpitService } from '../services/cockpitService';
import { githubStore } from '../stores/githubStore';
import { getRelationBadgeState } from '../utils/taskFilters';
import {
  classifyCockpitSyncChannel,
  toAiActivityBanner,
} from '../services/activeContextService';

describe('Confirm Store (Custom Modal Replacement)', () => {
  beforeEach(() => {
    resolveConfirm(false);
  });

  it('opens confirmation state and resolves true on accept', async () => {
    const promise = confirmAction({
      title: 'Usuń zadanie',
      message: 'Czy na pewno?',
      confirmLabel: 'Usuń',
      variant: 'danger',
    });

    const state = confirmState();
    expect(state).not.toBeNull();
    expect(state?.options.title).toBe('Usuń zadanie');
    expect(state?.options.variant).toBe('danger');

    resolveConfirm(true);
    await expect(promise).resolves.toBe(true);
    expect(confirmState()).toBeNull();
  });

  it('resolves false on cancel', async () => {
    const promise = confirmAction('Potwierdź akcję');
    expect(confirmState()?.options.message).toBe('Potwierdź akcję');

    resolveConfirm(false);
    await expect(promise).resolves.toBe(false);
    expect(confirmState()).toBeNull();
  });
});

describe('Color Contrast Helper', () => {
  it('returns white text for dark or saturated colors', () => {
    expect(getContrastTextColor('#6366f1')).toBe('#ffffff');
    expect(getContrastTextColor('#ef4444')).toBe('#ffffff');
    expect(getContrastTextColor('#000000')).toBe('#ffffff');
  });

  it('returns dark text for bright pastel/cyan/amber backgrounds', () => {
    expect(getContrastTextColor('#38bdf8')).toBe('#0f172a');
    expect(getContrastTextColor('#fbbf24')).toBe('#0f172a');
    expect(getContrastTextColor('#fff')).toBe('#0f172a');
  });

  it('handles invalid/empty inputs gracefully', () => {
    expect(getContrastTextColor('')).toBe('#ffffff');
    expect(getContrastTextColor(null)).toBe('#ffffff');
  });
});

describe('Cockpit Service & ICS Import', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it('invokes pick_and_import_ics and import_ics_content properly', async () => {
    invokeMock.mockResolvedValueOnce(3);
    const count = await cockpitService.pickAndImportIcs('proj-1');
    expect(count).toBe(3);
    expect(invokeMock).toHaveBeenCalledWith('pick_and_import_ics', { projectId: 'proj-1' });

    invokeMock.mockResolvedValueOnce(2);
    const count2 = await cockpitService.importIcsContent('BEGIN:VCALENDAR', undefined);
    expect(count2).toBe(2);
    expect(invokeMock).toHaveBeenCalledWith('import_ics_content', {
      icsContent: 'BEGIN:VCALENDAR',
      projectId: null,
    });
  });
});

describe('GitHub Store (Phase 2 Links & Conflicts)', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it('tracks linked tasks and counts conflicts accurately', async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'get_project_github_integration') {
        return Promise.resolve({
          integration: {
            id: 'int-1',
            project_id: 'p-1',
            repo_owner: 'ItlumNaimad',
            repo_name: 'Noven',
            sync_direction: 'bidirectional',
            auto_sync_interval_mins: 0,
            sync_labels: true,
            sync_milestones: true,
            created_at: '2026-11-10',
            updated_at: '2026-11-10',
          },
          mappings: [],
        });
      }
      if (cmd === 'get_project_github_links') {
        return Promise.resolve([
          {
            task_id: 't-1',
            integration_id: 'int-1',
            github_issue_id: 101,
            github_issue_number: 12,
            github_node_id: 'node-1',
            github_html_url: 'https://github.com/ItlumNaimad/Noven/issues/12',
            github_updated_at: '2026-11-10',
            local_hash_at_sync: 'abc',
            last_synced_at: '2026-11-10',
            sync_status: 'synced',
          },
          {
            task_id: 't-2',
            integration_id: 'int-1',
            github_issue_id: 102,
            github_issue_number: 13,
            github_node_id: 'node-2',
            github_html_url: 'https://github.com/ItlumNaimad/Noven/issues/13',
            github_updated_at: '2026-11-10',
            local_hash_at_sync: 'def',
            last_synced_at: '2026-11-10',
            sync_status: 'conflict',
          },
        ]);
      }
      return Promise.resolve(null);
    });

    await githubStore.loadForProject('p-1');
    expect(githubStore.integration()?.integration.repo_name).toBe('Noven');
    expect(githubStore.getLinkForTask('t-1')?.github_issue_number).toBe(12);
    expect(githubStore.conflictCount()).toBe(1);
  });
});

import { sprints, activeSprint, loadSprints } from '../stores/sprintStore';

describe('Sprint Store (Project Switch Race Safety)', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it('clears previous project sprint immediately and loads new project active sprint', async () => {
    invokeMock.mockResolvedValueOnce([
      {
        id: 'sp-a',
        project_id: 'proj-a',
        name: 'Sprint Testowy',
        goal: '',
        start_date: '2026-11-01',
        end_date: '2026-11-10',
        is_active: true,
        is_completed: false,
        velocity: null,
        created_at: '2026-11-01',
      },
    ]);
    await loadSprints('proj-a');
    expect(activeSprint()?.id).toBe('sp-a');

    invokeMock.mockResolvedValueOnce([]);
    const switchPromise = loadSprints('proj-b');
    expect(activeSprint()).toBeNull();
    expect(sprints()).toEqual([]);
    await switchPromise;
    expect(activeSprint()).toBeNull();
  });
});

import { formatProjectsV2Warning } from '../utils/githubErrorHint';

describe('GitHub Projects v2 Warning Formatter', () => {
  it('condenses verbose GitHub scope errors into clear CLI guidance', () => {
    const raw =
      "Brak uprawnienia (scope 'project') do odczytu GitHub Projects v2: Your token has not been granted the required scopes to execute this query. The 'id' field requires ['read:project']...";
    const info = formatProjectsV2Warning(raw, 'cli');

    expect(info?.isScopeError).toBe(true);
    expect(info?.cliCommand).toBe('gh auth refresh -s project');
    expect(info?.actionSummary).not.toContain("The 'id' field");
    expect(info?.actionSummary).toContain('GitHub CLI');
  });

  it('tailors instructions when authenticated via PAT', () => {
    const info = formatProjectsV2Warning(
      "Brak uprawnienia „project” w aktywnym tokenie GitHub.",
      'pat'
    );

    expect(info?.isScopeError).toBe(true);
    expect(info?.cliCommand).toBeUndefined();
    expect(info?.actionSummary).toContain('Token PAT');
    expect(info?.actionSummary).toContain('Projects: Read & write');
  });

  it('simplifies generic GraphQL errors concisely', () => {
    const info = formatProjectsV2Warning('GitHub GraphQL błąd: API rate limit exceeded', 'cli');

    expect(info?.isScopeError).toBe(false);
    expect(info?.title).toBe('Nie udało się pobrać tablic Projects v2');
    expect(info?.actionSummary).toBe('API rate limit exceeded');
  });
});

import { getChecklistProgress, matchesSourceFilter } from '../utils/taskFilters';
import { computeLineDiff } from '../utils/lineDiff';

describe('TaskCard Checklist Progress Helper', () => {
  it('returns 0/0 when description has no checkboxes', () => {
    expect(getChecklistProgress('')).toEqual({ done: 0, total: 0, percent: 0 });
    expect(getChecklistProgress('Zwykły opis bez listy')).toEqual({ done: 0, total: 0, percent: 0 });
  });

  it('counts Markdown and NVT checkboxes accurately and ignores fenced code blocks', () => {
    const desc = [
      '# Plan',
      '- [x] Krok 1',
      '- [ ] Krok 2',
      '* [X] Krok 3',
      '+[x] NVT gotowe',
      '+[] NVT otwarte',
      '+[ ] NVT otwarte ze spacją',
      '```md',
      '- [x] Nie liczyć w bloku kodu',
      '```',
    ].join('\n');

    expect(getChecklistProgress(desc)).toEqual({ done: 3, total: 6, percent: 50 });
  });

  it('reports 100% when all items are completed', () => {
    expect(getChecklistProgress('- [x] A\n+[x] B')).toEqual({ done: 2, total: 2, percent: 100 });
  });
});

describe('Kanban Source Filter Helper', () => {
  it('filters UI, AI, MCP, Novus, and NVT sources accurately', () => {
    expect(matchesSourceFilter('ui', 'all')).toBe(true);
    expect(matchesSourceFilter(null, 'ui')).toBe(true);
    expect(matchesSourceFilter('ui', 'ui')).toBe(true);
    expect(matchesSourceFilter('mcp', 'ui')).toBe(false);

    expect(matchesSourceFilter('mcp', 'mcp')).toBe(true);
    expect(matchesSourceFilter('mcp', 'ai')).toBe(true);
    expect(matchesSourceFilter('novus', 'novus')).toBe(true);
    expect(matchesSourceFilter('novus', 'ai')).toBe(true);
    expect(matchesSourceFilter('kimi', 'ai')).toBe(true);
    expect(matchesSourceFilter('antigravity', 'ai')).toBe(true);

    expect(matchesSourceFilter('nvt_editor', 'nvt')).toBe(true);
    expect(matchesSourceFilter('nvt_repair', 'nvt')).toBe(true);
    expect(matchesSourceFilter('nvt_editor', 'ai')).toBe(false);
    expect(matchesSourceFilter('ui', 'ai')).toBe(false);
  });
});

describe('External-Edit Line Diff Helper', () => {
  it('handles identical texts with zero added/removed lines', () => {
    const res = computeLineDiff('a\nb\nc', 'a\nb\nc');
    expect(res.added).toBe(0);
    expect(res.removed).toBe(0);
    expect(res.unchanged).toBe(3);
  });

  it('detects added, removed, and modified lines cleanly', () => {
    const local = 'linia 1\nstara linia\nlinia 3';
    const remote = 'linia 1\nnowa linia\ndopisana\nlinia 3';
    const res = computeLineDiff(local, remote);

    expect(res.removed).toBe(1);
    expect(res.added).toBe(2);
    expect(res.unchanged).toBe(2);
    expect(res.entries.some((e) => e.kind === 'removed' && e.text === 'stara linia')).toBe(true);
    expect(res.entries.some((e) => e.kind === 'added' && e.text === 'nowa linia')).toBe(true);
    expect(res.entries.some((e) => e.kind === 'added' && e.text === 'dopisana')).toBe(true);
  });
});

describe('Task Relations Badge State (IDEA-003)', () => {
  it('returns empty state when summary is missing', () => {
    expect(getRelationBadgeState(null)).toEqual({
      subtaskLabel: null,
      subtasksComplete: false,
      openBlockers: 0,
    });
  });

  it('formats subtask progress and open blockers accurately', () => {
    expect(
      getRelationBadgeState({
        task_id: 't1',
        subtasks_done: 1,
        subtasks_total: 3,
        open_blockers: 2,
        total_blockers: 3,
      })
    ).toEqual({
      subtaskLabel: '1/3',
      subtasksComplete: false,
      openBlockers: 2,
    });

    expect(
      getRelationBadgeState({
        task_id: 't2',
        subtasks_done: 2,
        subtasks_total: 2,
        open_blockers: 0,
        total_blockers: 1,
      })
    ).toEqual({
      subtaskLabel: '2/2',
      subtasksComplete: true,
      openBlockers: 0,
    });
  });
});

describe('Active Context AI Activity & Selective Live-Sync Channels (IDEA-004, IDEA-007, IDEA-008)', () => {
  it('ignores local ui echoes and theme events for AI activity indicator', () => {
    expect(toAiActivityBanner(null)).toBeNull();
    expect(toAiActivityBanner({ type: 'task.updated', source: 'ui' })).toBeNull();
    expect(toAiActivityBanner({ type: 'task.updated', source: 'UI' })).toBeNull();
    expect(toAiActivityBanner({ type: 'theme.changed', source: 'mcp' })).toBeNull();

    const banner = toAiActivityBanner({
      type: 'task.created',
      source: 'mcp',
      timestamp: '2026-12-23T19:00:00Z',
    });
    expect(banner?.sourceLabel).toBe('AI · MCP');
    expect(banner?.actionLabel).toBe('utworzył zadanie');
  });

  it('classifies DailyCockpit sync events strictly into calendar vs tasks channels', () => {
    expect(classifyCockpitSyncChannel('calendar-updated')).toBe('calendar');
    expect(classifyCockpitSyncChannel('task-created')).toBe('tasks');
    expect(classifyCockpitSyncChannel('task-updated')).toBe('tasks');
    expect(classifyCockpitSyncChannel('task-moved')).toBe('tasks');
    expect(classifyCockpitSyncChannel('task-deleted')).toBe('tasks');
    expect(classifyCockpitSyncChannel('task-relations-updated')).toBe('tasks');
    expect(classifyCockpitSyncChannel('note-updated')).toBeNull();
  });
});

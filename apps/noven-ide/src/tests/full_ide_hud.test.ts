import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent } from 'solid-js';
import { isolateHistory, redo, undo } from '@codemirror/commands';
import App from '../App';
import { resolvePrimaryTaskAction } from '../components/ContextHudPanel';
import { ideApi } from '../services/ideApi';
import { editorStore } from '../stores/editorStore';
import { ideStore } from '../stores/ideStore';
import type { ContextColumnSummary, ContextTaskSummary } from '../types/ide';
import {
  flushPromises,
  getMountedEditorView,
  installJsdomPolyfills,
  makeDefaultSyncState,
  makeSampleGitStatus,
  makeSampleProjectContext,
  makeSampleTodos,
  makeSampleWorkspaceTree,
  resetIdeStoresForTest,
} from './testHelpers';

beforeAll(() => {
  installJsdomPolyfills();
});

beforeEach(async () => {
  await resetIdeStoresForTest();
});

describe('Milestone M5: Full IDE Workspace (IDE-02), Context HUD & Lite↔Full Preservation', () => {
  it('preserves open tab content, cursor/selection, and independent CM6 undo/redo stacks across Lite ↔ Full and per-tab switches', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    // Enter Noven Lite (IDE-03)
    const liteBtn = container.querySelector('[data-testid="select-lite-mode"]') as HTMLButtonElement;
    liteBtn.click();
    await flushPromises();

    // Tab 1: tab-spec
    const liteView1 = getMountedEditorView(container, '[data-testid="lite-editor-pane"]');
    const originalSpec = liteView1.state.doc.toString();
    liteView1.dispatch({
      changes: { from: originalSpec.length, insert: '\n## Lite Edit Spec' },
      selection: { anchor: 10, head: 15 },
      annotations: isolateHistory.of('before'),
    });
    const specAfterLite = liteView1.state.doc.toString();
    expect(specAfterLite).toContain('## Lite Edit Spec');

    // Switch to Tab 2: tab-theme and make an independent edit + cursor
    const themeTabBtn = container.querySelector('[data-testid="lite-tab-tab-theme"]') as HTMLButtonElement;
    themeTabBtn.click();
    await flushPromises();

    const liteView2 = getMountedEditorView(container, '[data-testid="lite-editor-pane"]');
    const originalTheme = liteView2.state.doc.toString();
    expect(originalTheme).toContain('"obsidian-indigo"');
    liteView2.dispatch({
      changes: { from: 0, insert: '// theme comment\n' },
      selection: { anchor: 4 },
      annotations: isolateHistory.of('before'),
    });
    const themeAfterEdit = liteView2.state.doc.toString();

    // Verify Tab 1 was not clobbered when switching back & forth in Lite
    const specTabBtn = container.querySelector('[data-testid="lite-tab-tab-spec"]') as HTMLButtonElement;
    specTabBtn.click();
    await flushPromises();
    const specRecheck = getMountedEditorView(container, '[data-testid="lite-editor-pane"]');
    expect(specRecheck.state.doc.toString()).toBe(specAfterLite);
    expect(specRecheck.state.selection.main.anchor).toBe(10);
    expect(specRecheck.state.selection.main.head).toBe(15);

    // Switch back to Tab 2 before expanding to Full IDE (re-query because <For> recreates node on dirty update)
    (container.querySelector('[data-testid="lite-tab-tab-theme"]') as HTMLButtonElement).click();
    await flushPromises();

    // Expand Lite -> Full IDE (IDE-02)
    const expandBtn = container.querySelector('[data-testid="expand-to-full-ide"]') as HTMLButtonElement;
    expandBtn.click();
    await flushPromises();

    expect(container.querySelector('[data-testid="full-ide-view"]')).not.toBeNull();
    const fullViewTheme = getMountedEditorView(container, '[data-testid="full-editor-pane"]');
    expect(fullViewTheme.state.doc.toString()).toBe(themeAfterEdit);
    expect(fullViewTheme.state.selection.main.anchor).toBe(4);

    // Undo + Redo Tab 2 in Full IDE -> only Tab 2 is affected; post-redo cursor (17) is preserved
    expect(undo(fullViewTheme)).toBe(true);
    expect(fullViewTheme.state.doc.toString()).toBe(originalTheme);
    expect(redo(fullViewTheme)).toBe(true);
    expect(fullViewTheme.state.doc.toString()).toBe(themeAfterEdit);
    const themeCursorAfterRedo = fullViewTheme.state.selection.main.anchor;
    expect(themeCursorAfterRedo).toBe(17);

    // Switch to Tab 1 in Full IDE -> preserves Tab 1 content, selection (10..15), and undo stack
    const fullSpecTab = container.querySelector('[data-testid="full-tab-tab-spec"]') as HTMLButtonElement;
    fullSpecTab.click();
    await flushPromises();

    const fullViewSpec = getMountedEditorView(container, '[data-testid="full-editor-pane"]');
    expect(fullViewSpec.state.doc.toString()).toBe(specAfterLite);
    expect(fullViewSpec.state.selection.main.anchor).toBe(10);
    expect(fullViewSpec.state.selection.main.head).toBe(15);

    // Add a Full IDE edit on Tab 1 with isolated history and move cursor to 22
    fullViewSpec.dispatch({
      changes: { from: fullViewSpec.state.doc.length, insert: '\n## Full Edit Spec' },
      selection: { anchor: 22 },
      annotations: isolateHistory.of('before'),
    });
    const specAfterFull = fullViewSpec.state.doc.toString();

    // Return Full IDE -> Noven Lite (IDE-03)
    const backToLiteBtn = container.querySelector('[data-testid="full-switch-to-lite"]') as HTMLButtonElement;
    backToLiteBtn.click();
    await flushPromises();

    expect(container.querySelector('[data-testid="lite-workspace-shell"]')).not.toBeNull();
    const liteSpecFinal = getMountedEditorView(container, '[data-testid="lite-editor-pane"]');
    expect(liteSpecFinal.state.doc.toString()).toBe(specAfterFull);
    expect(liteSpecFinal.state.selection.main.anchor).toBe(22);

    // Undo across both Full and Lite edits sequentially!
    expect(undo(liteSpecFinal)).toBe(true);
    expect(liteSpecFinal.state.doc.toString()).toBe(specAfterLite);
    expect(undo(liteSpecFinal)).toBe(true);
    expect(liteSpecFinal.state.doc.toString()).toBe(originalSpec);
    expect(redo(liteSpecFinal)).toBe(true);
    expect(liteSpecFinal.state.doc.toString()).toBe(specAfterLite);

    // Switch to Tab 2 in Lite -> still untouched with its own content & post-redo cursor
    const liteThemeTabAgain = container.querySelector('[data-testid="lite-tab-tab-theme"]') as HTMLButtonElement;
    liteThemeTabAgain.click();
    await flushPromises();
    const liteThemeFinal = getMountedEditorView(container, '[data-testid="lite-editor-pane"]');
    expect(liteThemeFinal.state.doc.toString()).toBe(themeAfterEdit);
    expect(liteThemeFinal.state.selection.main.anchor).toBe(themeCursorAfterRedo);

    dispose();
    container.remove();
  });

  it('operates Dual Explorer, split .nvt preview, inline TODO(@noven) CodeLens, PTY terminal tabs, Kanban tab, and unified sync-state pills', async () => {
    const sampleCtx = makeSampleProjectContext();
    const sampleTree = makeSampleWorkspaceTree();
    const sampleGit = makeSampleGitStatus();
    const sampleTodos = makeSampleTodos();

    vi.spyOn(ideApi, 'fetchProjectContext').mockResolvedValue({
      project_id: sampleCtx.project.id,
      context: sampleCtx,
      sync: makeDefaultSyncState({ status: 'offline', outbox_count: 0 }),
      conflicts: [],
    });
    vi.spyOn(ideApi, 'listWorkspaceTree').mockResolvedValue(sampleTree);
    vi.spyOn(ideApi, 'getWorkspaceGitStatus').mockResolvedValue(sampleGit);
    vi.spyOn(ideApi, 'scanTodoNoven').mockResolvedValue(sampleTodos);
    vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue([]);
    vi.spyOn(ideApi, 'parseNvtPreview').mockResolvedValue({
      html: '<h1>Krystalizacja Preview</h1><p>Live atom @NV-42</p>',
      node_count: 4,
      directive_count: 1,
      task_count: 1,
      parse_ms: 0.42,
    });
    const mutationSpy = vi.spyOn(ideApi, 'queueOrSendMutation').mockResolvedValue({
      status: 'queued',
      replay: false,
      response: null,
      conflict: null,
      sync: makeDefaultSyncState({ status: 'offline', outbox_count: 1 }),
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    await ideStore.openWorkspace('C:/Projects/LightlessVR', sampleCtx.project.id, 'full');
    await flushPromises(6);

    expect(container.querySelector('[data-testid="full-ide-view"]')).not.toBeNull();

    // 1. Single shared syncState() signal across TitleBar, Context HUD, and StatusBar
    const assertAllSyncPillsMatch = (expectedSubstring: string) => {
      const titlePill = container.querySelector('[data-testid="sync-pill-titlebar"]')?.textContent ?? '';
      const hudPill = container.querySelector('[data-testid="sync-pill-hud"]')?.textContent ?? '';
      const statusPill = container.querySelector('[data-testid="sync-pill-statusbar"]')?.textContent ?? '';
      expect(titlePill).toBe(hudPill);
      expect(hudPill).toBe(statusPill);
      expect(titlePill).toContain(expectedSubstring);
    };

    assertAllSyncPillsMatch('Offline (Outbox: 0)');

    ideStore.setSyncState(makeDefaultSyncState({ status: 'offline', outbox_count: 2 }));
    await flushPromises();
    assertAllSyncPillsMatch('Offline (Outbox: 2)');

    ideStore.setSyncState(makeDefaultSyncState({ status: 'reconnecting', outbox_count: 2 }));
    await flushPromises();
    assertAllSyncPillsMatch('Reconnecting...');

    ideStore.setSyncState(makeDefaultSyncState({ status: 'online', outbox_count: 0, api_port: 48901 }));
    await flushPromises();
    assertAllSyncPillsMatch('Synced');

    // 2. Dual Explorer: Files tree with git & lock badges + Noven Tree + Pinned ACTIVE ISKRA ATOMS
    const explorer = container.querySelector('[data-testid="dual-explorer"]')!;
    expect(explorer.textContent).toContain('PlayerController.cs');
    expect(explorer.querySelector('.tree-git-badge')?.textContent).toBe('M');
    expect(explorer.querySelector('.tree-lock-icon')).not.toBeNull();

    const novenTreeTab = container.querySelector('[data-testid="explorer-tab-noven"]') as HTMLButtonElement;
    novenTreeTab.click();
    await flushPromises();
    expect(explorer.textContent).toContain('00-Architecture.nvt');
    expect(explorer.textContent).toContain('01-HRTF-Design.nvt');

    const pinnedAtoms = container.querySelector('[data-testid="sidebar-iskra-atoms"]')!;
    expect(pinnedAtoms.textContent).toContain('#NV-42');
    expect(pinnedAtoms.textContent).toContain('#NV-43');

    // 3. CM6 Split Editor + Live .nvt Preview (Krystalizacja)
    expect(container.querySelector('[data-testid="full-editor-pane"]')).not.toBeNull();
    const previewPane = container.querySelector('[data-testid="full-preview-pane"]');
    expect(previewPane).not.toBeNull();
    expect(previewPane!.textContent).toContain('Krystalizacja Preview');

    // 4. Inline // TODO(@noven id=NV-42) CodeLens -> Open in HUD updates selectedAtomId & HUD
    editorStore.openFileTab(
      'C:/Projects/LightlessVR/src/SonarEmitter.cs',
      [
        'public class SonarEmitter {',
        '  // TODO(@noven id=NV-42): Wire PTY resize & Job Object cleanup',
        '  public void Pulse() {}',
        '}',
      ].join('\n'),
      { activate: true }
    );
    await flushPromises(6);

    const codeLensBtn = container.querySelector('.cm-noven-codelens-btn') as HTMLButtonElement | null;
    expect(codeLensBtn).not.toBeNull();
    expect(codeLensBtn!.textContent).toContain('Atom #NV-42');
    expect(codeLensBtn!.textContent).toContain('In Progress');
    expect(codeLensBtn!.textContent).toContain('Open in HUD');

    codeLensBtn!.click();
    await flushPromises();
    expect(ideStore.selectedAtomId()).toBe('NV-42');
    const affectedAtomCard = container.querySelector('[data-testid="hud-affected-atom"]');
    expect(affectedAtomCard).not.toBeNull();
    expect(affectedAtomCard!.textContent).toContain('AFFECTED ATOM #NV-42');
    expect(affectedAtomCard!.textContent).toContain('Wire PTY resize & Job Object cleanup');

    // 5. Interactive PTY Terminal Panel (jsdom fallback) + Problems / Output / Git tabs
    const bottomPanel = container.querySelector('[data-testid="bottom-panel"]')!;
    expect(bottomPanel).not.toBeNull();
    const fallbackTerm = container.querySelector('[data-testid="terminal-dom-fallback"]');
    expect(fallbackTerm).not.toBeNull();

    const termInput = fallbackTerm!.querySelector('.terminal-dom-input') as HTMLInputElement;
    termInput.value = 'cargo test';
    termInput.dispatchEvent(new Event('input', { bubbles: true }));
    const termForm = fallbackTerm!.querySelector('form') as HTMLFormElement;
    termForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flushPromises();
    expect(fallbackTerm!.textContent).toContain('$ cargo test');

    // Switch to Problems tab
    (container.querySelector('[data-testid="bottom-tab-problems"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(container.querySelector('[data-testid="problems-panel"]')?.textContent).toContain(
      'Wire PTY resize & Job Object cleanup'
    );

    // Switch to Output tab
    (container.querySelector('[data-testid="bottom-tab-output"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(container.querySelector('[data-testid="output-panel"]')?.textContent).toContain(
      'Opened LightlessVR'
    );

    // Switch to Git tab
    (container.querySelector('[data-testid="bottom-tab-git"]') as HTMLButtonElement).click();
    await flushPromises();
    const gitPanel = container.querySelector('[data-testid="git-panel"]');
    expect(gitPanel?.textContent).toContain('antigravity/feat/noven-ide-phase1');
    expect(gitPanel?.textContent).toContain('src/PlayerController.cs');

    // 6. Optional Kanban Tab & Task Move mutation
    (container.querySelector('[data-testid="activity-kanban"]') as HTMLButtonElement).click();
    await flushPromises();
    const kanbanView = container.querySelector('[data-testid="kanban-tab-view"]');
    expect(kanbanView).not.toBeNull();
    expect(kanbanView!.textContent).toContain('Wire PTY resize & Job Object cleanup');

    const moveBtn = container.querySelector('[data-testid="move-NV-42-to-col-done"]') as HTMLButtonElement;
    moveBtn.click();
    await flushPromises();

    expect(mutationSpy).toHaveBeenCalledTimes(1);
    expect(mutationSpy.mock.calls[0][0]).toMatchObject({
      project_id: sampleCtx.project.id,
      op: 'move_task',
      method: 'POST',
      endpoint: `/api/projects/${sampleCtx.project.id}/tasks/task-42/move`,
    });
    expect(ideStore.projectContext()?.tasks_summary.done).toBe(2);
    expect(ideStore.projectContext()?.tasks_summary.open).toBe(1);
    // Mutation result updated shared syncState across all 3 pills simultaneously
    assertAllSyncPillsMatch('Offline (Outbox: 1)');

    dispose();
    container.remove();
  });

  it('falls back cleanly without crashing when Tauri invoke or bridge endpoints return 404/offline errors', async () => {
    const unhandledErrors: unknown[] = [];
    const onUnhandled = (e: PromiseRejectionEvent) => {
      unhandledErrors.push(e.reason);
    };
    window.addEventListener('unhandledrejection', onUnhandled);

    // Simulate active Tauri runtime where backend commands reject with 404 / offline errors
    const win = window as unknown as Record<string, unknown>;
    win.__TAURI_INTERNALS__ = {
      invoke: vi.fn(async (cmd: string) => {
        if (cmd === 'fetch_project_context') {
          throw new Error('404 Not Found: /api/projects/unknown/context');
        }
        if (cmd === 'list_themes_bridge') {
          throw new Error('501 Not Implemented: /api/themes');
        }
        if (cmd === 'start_noven_app_background') {
          throw new Error('Noven App binary not found (--minimized unavailable)');
        }
        if (cmd === 'get_launch_context') {
          throw new Error('IPC error');
        }
        if (cmd === 'list_active_locks') {
          return [];
        }
        if (cmd === 'get_ide_status') {
          throw new Error('status unavailable');
        }
        if (cmd === 'connect_app_ws') {
          throw new Error('WS offline');
        }
        if (cmd.startsWith('plugin:event|')) {
          return 0;
        }
        return null;
      }),
      transformCallback: () => 1,
    };
    win.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener: vi.fn(),
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    await flushPromises(6);

    // App still renders Catalyst Welcome without throwing
    expect(container.querySelector('[data-testid="catalyst-welcome"]')).not.toBeNull();

    // Switching to Full IDE and triggering refreshContext + startAppAndFlush degrades cleanly to offline
    const fullBtn = container.querySelector('[data-testid="select-full-mode"]') as HTMLButtonElement;
    fullBtn.click();
    await flushPromises(6);

    expect(container.querySelector('[data-testid="full-ide-view"]')).not.toBeNull();
    expect(ideStore.syncState().status).toBe('offline');
    expect(ideStore.syncState().last_error).toContain('404 Not Found');

    const startAppBtn = container.querySelector('[data-testid="hud-start-app-btn"]') as HTMLButtonElement;
    startAppBtn.click();
    await flushPromises(6);

    expect(ideStore.syncState().status).toBe('offline');
    expect(ideStore.syncState().last_error).toContain('Noven App binary not found');
    expect(container.querySelector('[data-testid="sync-pill-hud"]')?.textContent).toContain('Offline');
    expect(unhandledErrors).toEqual([]);

    window.removeEventListener('unhandledrejection', onUnhandled);
    dispose();
    container.remove();
  });

  it('closeTab does not leak closed NovenEditorSession back into sessionRegistry after tab and Lite↔Full switches', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    // 1. Open Lite and edit tab-spec
    (container.querySelector('[data-testid="select-lite-mode"]') as HTMLButtonElement).click();
    await flushPromises();

    const liteView = getMountedEditorView(container, '[data-testid="lite-editor-pane"]');
    liteView.dispatch({
      changes: { from: liteView.state.doc.length, insert: '\n# Session Leak Check' },
      selection: { anchor: 6 },
    });

    // 2. Switch tabs A -> B -> A and Lite -> Full -> Lite
    (container.querySelector('[data-testid="lite-tab-tab-theme"]') as HTMLButtonElement).click();
    await flushPromises();
    (container.querySelector('[data-testid="lite-tab-tab-spec"]') as HTMLButtonElement).click();
    await flushPromises();
    (container.querySelector('[data-testid="expand-to-full-ide"]') as HTMLButtonElement).click();
    await flushPromises();
    (container.querySelector('[data-testid="full-switch-to-lite"]') as HTMLButtonElement).click();
    await flushPromises();

    expect(editorStore.activeTabId()).toBe('tab-spec');

    // 3. Close active tab-spec while it is mounted -> must NOT re-save session into sessionRegistry
    editorStore.closeTab('tab-spec', 1);
    await flushPromises();

    expect(editorStore.tabs().some((t) => t.id === 'tab-spec')).toBe(false);
    expect(editorStore.hasSession('tab-spec')).toBe(false);

    dispose();
    container.remove();
  });

  it('resolvePrimaryTaskAction resolves Review vs Done targets across standard, 2-column, fallback, and Polish boards', () => {
    const makeTask = (column_id: string, column_name: string): ContextTaskSummary => ({
      short_id: 'NV-99',
      title: 'Sample task',
      column_id,
      column_name,
      priority: 'medium',
      updated_at: '2026-12-20T10:00:00Z',
      completed_at: null,
    });

    const fourCols: ContextColumnSummary[] = [
      { id: 'col-backlog', name: 'Backlog', color: '#64748b', is_done: false, tasks_count: 1 },
      { id: 'col-prog', name: 'In Progress', color: '#6366f1', is_done: false, tasks_count: 1 },
      { id: 'col-review', name: 'Review', color: '#f59e0b', is_done: false, tasks_count: 0 },
      { id: 'col-done', name: 'Done', color: '#34d399', is_done: true, tasks_count: 0 },
    ];

    // Backlog & In Progress -> Move to Review
    expect(resolvePrimaryTaskAction(makeTask('col-backlog', 'Backlog'), fourCols)).toEqual({
      targetColumn: fourCols[2],
      label: 'Move to Review',
      kind: 'review',
    });
    expect(resolvePrimaryTaskAction(makeTask('col-prog', 'In Progress'), fourCols)).toEqual({
      targetColumn: fourCols[2],
      label: 'Move to Review',
      kind: 'review',
    });

    // Task already in Review -> Move to Done
    expect(resolvePrimaryTaskAction(makeTask('col-review', 'Review'), fourCols)).toEqual({
      targetColumn: fourCols[3],
      label: 'Move to Done',
      kind: 'done',
    });

    // Task already in Done -> null
    expect(resolvePrimaryTaskAction(makeTask('col-done', 'Done'), fourCols)).toBeNull();

    // 2-column board with no Review -> Move to Done
    const twoCols: ContextColumnSummary[] = [
      { id: 'col-todo', name: 'To Do', color: '#64748b', is_done: false, tasks_count: 1 },
      { id: 'col-done', name: 'Done', color: '#34d399', is_done: true, tasks_count: 0 },
    ];
    expect(resolvePrimaryTaskAction(makeTask('col-todo', 'To Do'), twoCols)).toEqual({
      targetColumn: twoCols[1],
      label: 'Move to Done',
      kind: 'done',
    });
    expect(resolvePrimaryTaskAction(makeTask('col-done', 'Done'), twoCols)).toBeNull();

    // Polish column name "Do sprawdzenia" -> matched as Review
    const polishCols: ContextColumnSummary[] = [
      { id: 'pl-todo', name: 'Do zrobienia', color: '#64748b', is_done: false, tasks_count: 1 },
      { id: 'pl-prog', name: 'W trakcie', color: '#6366f1', is_done: false, tasks_count: 1 },
      { id: 'pl-rev', name: 'Do sprawdzenia', color: '#f59e0b', is_done: false, tasks_count: 0 },
      { id: 'pl-done', name: 'Zakończone', color: '#34d399', is_done: true, tasks_count: 0 },
    ];
    expect(resolvePrimaryTaskAction(makeTask('pl-prog', 'W trakcie'), polishCols)).toEqual({
      targetColumn: polishCols[2],
      label: 'Move to Review',
      kind: 'review',
    });
    expect(resolvePrimaryTaskAction(makeTask('pl-rev', 'Do sprawdzenia'), polishCols)).toEqual({
      targetColumn: polishCols[3],
      label: 'Move to Done',
      kind: 'done',
    });

    // 3-column board without explicit Review name falls back to column immediately preceding Done
    const threeCols: ContextColumnSummary[] = [
      { id: 'c1', name: 'Backlog', color: '#64748b', is_done: false, tasks_count: 1 },
      { id: 'c2', name: 'Implementing', color: '#6366f1', is_done: false, tasks_count: 0 },
      { id: 'c3', name: 'Done', color: '#34d399', is_done: true, tasks_count: 0 },
    ];
    expect(resolvePrimaryTaskAction(makeTask('c1', 'Backlog'), threeCols)).toEqual({
      targetColumn: threeCols[1],
      label: 'Move to Review',
      kind: 'review',
    });
    expect(resolvePrimaryTaskAction(makeTask('c2', 'Implementing'), threeCols)).toEqual({
      targetColumn: threeCols[2],
      label: 'Move to Done',
      kind: 'done',
    });
  });

  it('Context HUD renders Move to Review, transitions to Move to Done once in Review, and supports quick column select', async () => {
    const sampleCtx = makeSampleProjectContext({
      columns: [
        { id: 'col-backlog', name: 'Backlog', color: '#64748b', is_done: false, tasks_count: 1 },
        { id: 'col-prog', name: 'In Progress', color: '#6366f1', is_done: false, tasks_count: 1 },
        { id: 'col-review', name: 'Review', color: '#f59e0b', is_done: false, tasks_count: 0 },
        { id: 'col-done', name: 'Done', color: '#34d399', is_done: true, tasks_count: 1 },
      ],
    });
    sampleCtx.tasks_summary.by_id['task-43'] = {
      ...sampleCtx.tasks_summary.by_id['task-43'],
      column_id: 'col-backlog',
      column_name: 'Backlog',
    };

    vi.spyOn(ideApi, 'fetchProjectContext').mockResolvedValue({
      project_id: sampleCtx.project.id,
      context: sampleCtx,
      sync: makeDefaultSyncState({ status: 'online', outbox_count: 0, api_port: 48901 }),
      conflicts: [],
    });
    vi.spyOn(ideApi, 'listWorkspaceTree').mockResolvedValue(makeSampleWorkspaceTree());
    vi.spyOn(ideApi, 'getWorkspaceGitStatus').mockResolvedValue(makeSampleGitStatus());
    vi.spyOn(ideApi, 'scanTodoNoven').mockResolvedValue([]);
    vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue([]);
    const mutationSpy = vi.spyOn(ideApi, 'queueOrSendMutation').mockResolvedValue({
      status: 'applied',
      replay: false,
      response: null,
      conflict: null,
      sync: makeDefaultSyncState({ status: 'online', outbox_count: 0, api_port: 48901 }),
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    await ideStore.openWorkspace('C:/Projects/LightlessVR', sampleCtx.project.id, 'full');
    await flushPromises(6);

    // Task in In Progress shows Move to Review with --review class
    const moveToReviewBtn = container.querySelector(
      '[data-testid="move-to-review-NV-42"]'
    ) as HTMLButtonElement | null;
    expect(moveToReviewBtn).not.toBeNull();
    expect(moveToReviewBtn!.textContent).toBe('Move to Review');
    expect(moveToReviewBtn!.classList.contains('hud-mini-btn--review')).toBe(true);

    // Quick column select reflects current column and lists all 4 columns
    const colSelect = container.querySelector(
      '[data-testid="task-col-select-NV-42"]'
    ) as HTMLSelectElement | null;
    expect(colSelect).not.toBeNull();
    expect(colSelect!.options.length).toBe(4);
    expect(colSelect!.value).toBe('col-prog');

    // Clicking Move to Review dispatches move_task to col-review and keeps task open
    moveToReviewBtn!.click();
    await flushPromises();

    expect(mutationSpy).toHaveBeenCalledTimes(1);
    expect(mutationSpy.mock.calls[0][0]).toMatchObject({
      project_id: sampleCtx.project.id,
      op: 'move_task',
      endpoint: `/api/projects/${sampleCtx.project.id}/tasks/task-42/move`,
      payload: { target_column_id: 'col-review', source: 'noven_ide' },
    });
    expect(ideStore.projectContext()?.tasks_summary.by_id['task-42'].column_id).toBe('col-review');

    // Now that NV-42 is in Review, its primary button becomes Move to Done
    const moveToDoneBtn = container.querySelector(
      '[data-testid="move-to-done-NV-42"]'
    ) as HTMLButtonElement | null;
    expect(moveToDoneBtn).not.toBeNull();
    expect(moveToDoneBtn!.textContent).toBe('Move to Done');
    expect(moveToDoneBtn!.classList.contains('hud-mini-btn--review')).toBe(false);

    // Quick column select moves NV-43 directly to In Progress
    const select43 = container.querySelector(
      '[data-testid="task-col-select-NV-43"]'
    ) as HTMLSelectElement;
    expect(select43.value).toBe('col-backlog');
    select43.value = 'col-prog';
    select43.dispatchEvent(new Event('change', { bubbles: true }));
    await flushPromises();

    expect(mutationSpy).toHaveBeenCalledTimes(2);
    expect(mutationSpy.mock.calls[1][0]).toMatchObject({
      endpoint: `/api/projects/${sampleCtx.project.id}/tasks/task-43/move`,
      payload: { target_column_id: 'col-prog', source: 'noven_ide' },
    });
    expect(ideStore.projectContext()?.tasks_summary.by_id['task-43'].column_id).toBe('col-prog');

    dispose();
    container.remove();
  });
});

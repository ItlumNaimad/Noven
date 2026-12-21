import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent } from 'solid-js';
import App from '../App';
import { ideApi } from '../services/ideApi';
import { editorStore } from '../stores/editorStore';
import { ideStore } from '../stores/ideStore';
import type { LockEntry, SyncConflictRecord } from '../types/ide';
import {
  flushPromises,
  getMountedEditorView,
  installJsdomPolyfills,
  makeDefaultSyncState,
  makeSampleConflict,
  makeSampleProjectContext,
  resetIdeStoresForTest,
} from './testHelpers';

beforeAll(() => {
  installJsdomPolyfills();
});

beforeEach(async () => {
  await resetIdeStoresForTest();
});

describe('Milestone M5: Soft-Readonly Lock Guard & IDE-05 3-Way Conflict Resolution', () => {
  it('enforces Soft-Readonly Lock Guard with non-overlapping ACTIVE LOCKS layout, Force Unlock, and Activity Feed logging', async () => {
    const longFileName =
      'extremely_long_configuration_document_name_for_lock_guard_verification.nvt';
    const lockedResource = `C:/Projects/LightlessVR/packages/deeply/nested/${longFileName}`;
    const activeLock: LockEntry = {
      resource: lockedResource,
      locked_by: 'kimi',
      created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
      until: new Date(Date.now() + 45 * 60_000).toISOString(),
      ttl_seconds: 3000,
    };

    let currentLocks: LockEntry[] = [activeLock];
    const sampleCtx = makeSampleProjectContext({ active_locks: currentLocks });

    vi.spyOn(ideApi, 'fetchProjectContext').mockImplementation(async () => ({
      project_id: sampleCtx.project.id,
      context: { ...sampleCtx, active_locks: currentLocks },
      sync: makeDefaultSyncState(),
      conflicts: [],
    }));
    vi.spyOn(ideApi, 'listActiveLocks').mockImplementation(async () => currentLocks);
    vi.spyOn(ideApi, 'checkResourceLock').mockImplementation(async (res: string) => {
      return currentLocks.find((l) => l.resource.toLowerCase() === res.toLowerCase()) ?? null;
    });
    const releaseSpy = vi
      .spyOn(ideApi, 'releaseIdeLock')
      .mockImplementation(async (res: string, force = false) => {
        if (force) {
          currentLocks = currentLocks.filter((l) => l.resource.toLowerCase() !== res.toLowerCase());
        }
        return true;
      });
    const writeSpy = vi.spyOn(ideApi, 'writeWorkspaceFile').mockResolvedValue({
      written: true,
      locked_by: null,
      message: null,
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    await ideStore.openWorkspace('C:/Projects/LightlessVR', sampleCtx.project.id, 'full');
    editorStore.openFileTab(lockedResource, '# Locked Document\nInitial line', {
      projectId: sampleCtx.project.id,
      lockedBy: activeLock,
      activate: true,
    });
    await flushPromises(6);

    // 1. ACTIVE LOCKS renders long filename + TTL badge with non-overlapping flex/ellipsis classes
    const lockRow = container.querySelector(`[data-testid="hud-lock-row-${longFileName}"]`);
    expect(lockRow).not.toBeNull();
    expect(lockRow!.classList.contains('hud-lock-row')).toBe(true);
    const resourceEl = lockRow!.querySelector('.hud-lock-resource');
    const badgeEl = lockRow!.querySelector('.hud-lock-badge');
    expect(resourceEl).not.toBeNull();
    expect(badgeEl).not.toBeNull();
    expect(resourceEl?.getAttribute('title')).toBe(lockedResource);
    expect(resourceEl?.querySelector('span')?.textContent).toBe(longFileName);
    expect(badgeEl?.textContent).toMatch(/kimi \(\d+m\)/);

    // 2. Soft-Readonly banner is shown & CM6 editor is read-only
    const banner = container.querySelector('[data-testid="soft-readonly-badge"]');
    expect(banner).not.toBeNull();
    expect(banner!.textContent).toContain('Soft-Readonly (kimi)');

    const view = getMountedEditorView(container, '[data-testid="full-editor-pane"]');
    expect(view.state.readOnly).toBe(true);

    // 3. Attempting save while locked is blocked and logs to Agent Activity Feed
    const blockedResult = await editorStore.saveActiveTab(false);
    expect(blockedResult.saved).toBe(false);
    expect(blockedResult.lockedBy?.locked_by).toBe('kimi');
    expect(writeSpy).not.toHaveBeenCalled();

    await flushPromises();
    const activityFeed = container.querySelector('[data-testid="hud-agent-activity"]');
    expect(activityFeed?.textContent).toContain('Write blocked');

    // 4. Force Unlock invokes releaseIdeLock(resource, true), clears guard, and records activity
    const forceUnlockBtn = container.querySelector(
      '[data-testid="full-force-unlock-btn"]'
    ) as HTMLButtonElement;
    forceUnlockBtn.click();
    await flushPromises(6);

    expect(releaseSpy).toHaveBeenCalledWith(lockedResource, true);
    expect(container.querySelector('[data-testid="soft-readonly-badge"]')).toBeNull();
    expect(container.querySelector(`[data-testid="hud-lock-row-${longFileName}"]`)).toBeNull();
    expect(getMountedEditorView(container, '[data-testid="full-editor-pane"]').state.readOnly).toBe(
      false
    );
    expect(activityFeed?.textContent).toContain('Force unlocked');

    dispose();
    container.remove();
  });

  it('routes 409 Conflict to IDE-05 3-Way Diff and resolves with refreshed base_updated_at via Apply & Queue to Outbox', async () => {
    const conflict = makeSampleConflict();
    const sampleCtx = makeSampleProjectContext();

    vi.spyOn(ideApi, 'fetchProjectContext').mockResolvedValue({
      project_id: sampleCtx.project.id,
      context: sampleCtx,
      sync: makeDefaultSyncState({ status: 'online', api_port: 48901 }),
      conflicts: [],
    });
    vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue([]);
    vi.spyOn(ideApi, 'checkResourceLock').mockResolvedValue(null);
    vi.spyOn(ideApi, 'getFileGitHeadContent').mockResolvedValue(conflict.base_snapshot);
    const writeSpy = vi.spyOn(ideApi, 'writeWorkspaceFile').mockResolvedValue({
      written: true,
      locked_by: null,
      message: null,
    });
    const resolvePersistedSpy = vi
      .spyOn(ideApi, 'resolvePersistedConflict')
      .mockResolvedValue(true);

    // First mutation returns 409 Conflict; second (resolution) returns queued/applied
    const mutationSpy = vi
      .spyOn(ideApi, 'queueOrSendMutation')
      .mockResolvedValueOnce({
        status: 'conflict',
        replay: false,
        response: null,
        conflict,
        sync: makeDefaultSyncState({
          status: 'online',
          api_port: 48901,
          conflict_count: 1,
        }),
      })
      .mockResolvedValueOnce({
        status: 'queued',
        replay: false,
        response: null,
        conflict: null,
        sync: makeDefaultSyncState({
          status: 'offline',
          outbox_count: 1,
          conflict_count: 0,
        }),
      });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    await ideStore.openWorkspace('C:/Projects/LightlessVR', sampleCtx.project.id, 'full');
    editorStore.openFileTab(conflict.resource_path!, conflict.disk_agent, {
      projectId: conflict.project_id,
      noteId: conflict.entity_id,
      updatedAt: conflict.base_updated_at,
      activate: true,
    });
    await flushPromises(4);

    // Trigger save -> 409 Conflict -> automatically opens IDE-05 ConflictDiffView
    const saveRes = await editorStore.saveActiveTab(false);
    expect(saveRes.conflict?.conflict_id).toBe(conflict.conflict_id);
    await flushPromises(6);

    const conflictView = container.querySelector('[data-testid="conflict-diff-view"]');
    expect(conflictView).not.toBeNull();
    expect(container.querySelector('[data-testid="conflict-lock-banner"]')?.textContent).toContain(
      'File locked by AI Agent: kimi'
    );
    expect(container.querySelector('[data-testid="sync-pill-titlebar"]')?.textContent).toContain(
      'Conflicts: 1'
    );

    // 3 columns render SQLite Truth, Base Snapshot, and Disk / Agent
    const sqliteCol = container.querySelector('[data-testid="diff-col-sqlite"]')!;
    const baseCol = container.querySelector('[data-testid="diff-col-base"]')!;
    const agentCol = container.querySelector('[data-testid="diff-col-agent"]')!;
    expect(sqliteCol.textContent).toContain('Approved in Noven App');
    expect(baseCol.textContent).toContain('Draft');
    expect(agentCol.textContent).toContain('Edited by Kimi CLI');

    // Switch between Accept SQLite / Accept Agent / Merge Both
    (container.querySelector('[data-testid="accept-agent-btn"]') as HTMLButtonElement).click();
    await flushPromises();
    const mergedInput = container.querySelector('.conflict-merged-input') as HTMLInputElement;
    expect(container.querySelector('[data-testid="conflict-merge-bar"]')?.textContent).toContain(
      'accept_agent'
    );

    (container.querySelector('[data-testid="merge-both-btn"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(container.querySelector('[data-testid="conflict-merge-bar"]')?.textContent).toContain(
      'merge_both'
    );

    (container.querySelector('[data-testid="accept-sqlite-btn"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(mergedInput.value).toBe('# Architecture');

    // Click Apply & Queue to Outbox -> resolves conflict with hydrated server_updated_at
    (container.querySelector('[data-testid="apply-queue-outbox-btn"]') as HTMLButtonElement).click();
    await flushPromises(6);

    expect(writeSpy).toHaveBeenCalledWith(conflict.resource_path, conflict.sqlite_truth, true);
    expect(mutationSpy).toHaveBeenCalledTimes(2);
    expect(mutationSpy.mock.calls[1][0]).toMatchObject({
      project_id: conflict.project_id,
      op: 'resolve_conflict_accept_sqlite',
      method: 'PUT',
      endpoint: conflict.endpoint,
      base_updated_at: conflict.server_updated_at,
      payload: {
        content: conflict.sqlite_truth,
        base_updated_at: conflict.server_updated_at,
        source: 'noven_ide',
      },
    });
    expect(resolvePersistedSpy).toHaveBeenCalledWith(conflict.project_id, conflict.conflict_id);

    // Conflict cleared from store, tab closed, and sync pill updated
    expect(ideStore.conflicts().length).toBe(0);
    expect(container.querySelector('[data-testid="conflict-diff-view"]')).toBeNull();
    expect(container.querySelector('[data-testid="sync-pill-titlebar"]')?.textContent).toContain(
      'Offline (Outbox: 1)'
    );

    dispose();
    container.remove();
  });

  it('opens IDE-05 automatically when an ide:sync-conflict event arrives over the Tauri bridge', async () => {
    let conflictEventHandler: ((payload: SyncConflictRecord) => void) | null = null;
    vi.spyOn(ideApi, 'onIdeSyncConflict').mockImplementation(async (handler) => {
      conflictEventHandler = handler;
      return () => {};
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    await flushPromises(6);
    expect(conflictEventHandler).not.toBeNull();

    await ideStore.openWorkspace('C:/Projects/LightlessVR', 'proj-godot-1', 'full');
    await flushPromises();

    const incoming = makeSampleConflict({
      conflict_id: 'conflict-ws-99',
      locked_by: 'antigravity',
    });
    conflictEventHandler!(incoming);
    await flushPromises(6);

    expect(ideStore.conflicts().some((c) => c.conflict_id === 'conflict-ws-99')).toBe(true);
    expect(container.querySelector('[data-testid="conflict-diff-view"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="conflict-lock-banner"]')?.textContent).toContain(
      'antigravity'
    );

    dispose();
    container.remove();
  });

  it('resolveConflict refreshes open tab updatedAt from mutationRes.response.updated_at to prevent repeat 409 loops', async () => {
    const T1 = '2026-12-14T00:00:00Z';
    const T2 = '2026-12-14T01:30:00Z';
    const T3 = '2026-12-14T02:00:00Z';
    const conflict = makeSampleConflict({
      conflict_id: 'conflict-t3',
      base_updated_at: T1,
      server_updated_at: T2,
    });
    const sampleCtx = makeSampleProjectContext();

    vi.spyOn(ideApi, 'fetchProjectContext').mockResolvedValue({
      project_id: sampleCtx.project.id,
      context: sampleCtx,
      sync: makeDefaultSyncState({ status: 'online', api_port: 48901 }),
      conflicts: [],
    });
    vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue([]);
    vi.spyOn(ideApi, 'checkResourceLock').mockResolvedValue(null);
    vi.spyOn(ideApi, 'getFileGitHeadContent').mockResolvedValue(conflict.base_snapshot);
    vi.spyOn(ideApi, 'writeWorkspaceFile').mockResolvedValue({
      written: true,
      locked_by: null,
      message: null,
    });
    vi.spyOn(ideApi, 'resolvePersistedConflict').mockResolvedValue(true);

    const mutationSpy = vi
      .spyOn(ideApi, 'queueOrSendMutation')
      .mockResolvedValueOnce({
        status: 'conflict',
        replay: false,
        response: null,
        conflict,
        sync: makeDefaultSyncState({ status: 'online', api_port: 48901, conflict_count: 1 }),
      })
      .mockResolvedValueOnce({
        status: 'applied',
        replay: false,
        response: { id: conflict.entity_id, updated_at: T3 },
        conflict: null,
        sync: makeDefaultSyncState({ status: 'online', api_port: 48901, conflict_count: 0 }),
      })
      .mockResolvedValueOnce({
        status: 'applied',
        replay: false,
        response: { id: conflict.entity_id, updated_at: '2026-12-14T02:05:00Z' },
        conflict: null,
        sync: makeDefaultSyncState({ status: 'online', api_port: 48901, conflict_count: 0 }),
      });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    await ideStore.openWorkspace('C:/Projects/LightlessVR', sampleCtx.project.id, 'full');
    const noteTab = editorStore.openFileTab(conflict.resource_path!, conflict.disk_agent, {
      projectId: conflict.project_id,
      noteId: conflict.entity_id,
      updatedAt: T1,
      activate: true,
    });
    await flushPromises(4);

    // 1. Initial save returns 409 Conflict (server at T2)
    await editorStore.saveActiveTab(false);
    await flushPromises(6);
    expect(container.querySelector('[data-testid="conflict-diff-view"]')).not.toBeNull();

    // 2. Resolve via Apply & Queue to Outbox -> server returns applied with updated_at: T3
    (container.querySelector('[data-testid="apply-queue-outbox-btn"]') as HTMLButtonElement).click();
    await flushPromises(6);

    const updatedTab = editorStore.tabs().find((t) => t.id === noteTab.id);
    expect(updatedTab?.updatedAt).toBe(T3);

    // 3. Edit and save the same tab again -> base_updated_at must be T3 (not T1 or T2)
    editorStore.setActiveTabId(noteTab.id);
    editorStore.updateTabContent(noteTab.id, `${conflict.sqlite_truth}\nFollow-up edit`);
    await editorStore.saveActiveTab(false);

    expect(mutationSpy).toHaveBeenCalledTimes(3);
    expect(mutationSpy.mock.calls[2][0]).toMatchObject({
      base_updated_at: T3,
      payload: {
        base_updated_at: T3,
      },
    });

    dispose();
    container.remove();
  });

  it('ConflictDiffView Merge Both does not resurrect clean-hunk deletions', async () => {
    const conflict = makeSampleConflict({
      conflict_id: 'conflict-del-merge',
      base_snapshot: 'keep top\ndelete me\norig',
      sqlite_truth: 'keep top\nsqlite choice',
      disk_agent: 'keep top\ndelete me\ndisk choice',
    });
    const sampleCtx = makeSampleProjectContext();

    vi.spyOn(ideApi, 'fetchProjectContext').mockResolvedValue({
      project_id: sampleCtx.project.id,
      context: sampleCtx,
      sync: makeDefaultSyncState({ status: 'online', api_port: 48901 }),
      conflicts: [conflict],
    });
    vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue([]);
    vi.spyOn(ideApi, 'computeThreeWayDiff').mockResolvedValue({
      lines: [
        {
          kind: 'unchanged',
          line_number: 1,
          base_line: 'keep top',
          sqlite_line: 'keep top',
          disk_line: 'keep top',
          merged_line: 'keep top',
        },
        {
          kind: 'sqlite_only',
          line_number: 2,
          base_line: 'delete me',
          sqlite_line: null,
          disk_line: 'delete me',
          merged_line: null,
        },
        {
          kind: 'conflict',
          line_number: 3,
          base_line: 'orig',
          sqlite_line: 'sqlite choice',
          disk_line: 'disk choice',
          merged_line: null,
        },
      ],
      auto_merged: 'keep top\n<<<<<<< SQLite Truth\nsqlite choice\n=======\ndisk choice\n>>>>>>> Disk / Agent',
      has_conflicts: true,
      line_ending: '\n',
      conflict_count: 1,
    });
    vi.spyOn(ideApi, 'writeWorkspaceFile').mockResolvedValue({
      written: true,
      locked_by: null,
      message: null,
    });
    vi.spyOn(ideApi, 'resolvePersistedConflict').mockResolvedValue(true);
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
    editorStore.openConflictTab(conflict);
    await flushPromises(6);

    (container.querySelector('[data-testid="merge-both-btn"]') as HTMLButtonElement).click();
    await flushPromises();
    (container.querySelector('[data-testid="apply-queue-outbox-btn"]') as HTMLButtonElement).click();
    await flushPromises(6);

    expect(mutationSpy).toHaveBeenCalledTimes(1);
    const payload = mutationSpy.mock.calls[0][0].payload as { content: string };
    expect(payload.content).toContain('keep top');
    expect(payload.content).toContain('sqlite choice');
    expect(payload.content).toContain('disk choice');
    expect(payload.content).not.toContain('delete me');

    dispose();
    container.remove();
  });

  it('LiteWorkspaceShell Force Unlock releases ideStore.activeLocks() entries across Lite → Full', async () => {
    const lockedResource = 'C:/Projects/LightlessVR/docs/lite-locked.nvt';
    let currentLocks: LockEntry[] = [
      {
        resource: lockedResource,
        locked_by: 'kimi',
        created_at: new Date(Date.now() - 60_000).toISOString(),
        until: new Date(Date.now() + 30 * 60_000).toISOString(),
        ttl_seconds: 1800,
      },
    ];
    const sampleCtx = makeSampleProjectContext({ active_locks: currentLocks });

    vi.spyOn(ideApi, 'fetchProjectContext').mockImplementation(async () => ({
      project_id: sampleCtx.project.id,
      context: { ...sampleCtx, active_locks: currentLocks },
      sync: makeDefaultSyncState(),
      conflicts: [],
    }));
    vi.spyOn(ideApi, 'listActiveLocks').mockImplementation(async () => currentLocks);
    vi.spyOn(ideApi, 'checkResourceLock').mockResolvedValue(null);
    const releaseSpy = vi
      .spyOn(ideApi, 'releaseIdeLock')
      .mockImplementation(async (res: string, force = false) => {
        if (force) {
          currentLocks = currentLocks.filter((l) => l.resource.toLowerCase() !== res.toLowerCase());
        }
        return true;
      });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    await ideStore.openWorkspace('C:/Projects/LightlessVR', sampleCtx.project.id, 'lite');
    // Open tab WITHOUT tab.lockedBy so lock guard comes from ideStore.activeLocks()
    editorStore.openFileTab(lockedResource, '# Lite Locked\nLine 1', {
      projectId: sampleCtx.project.id,
      lockedBy: null,
      activate: true,
    });
    await flushPromises(6);

    const badge = container.querySelector('[data-testid="soft-readonly-badge"]') as HTMLButtonElement;
    expect(badge.textContent).toContain('Soft-Readonly (kimi)');
    expect(getMountedEditorView(container, '[data-testid="lite-editor-pane"]').state.readOnly).toBe(
      true
    );

    // Click Soft-Readonly badge in Lite to Force Unlock -> must invoke releaseIdeLock(resource, true)
    badge.click();
    await flushPromises(6);

    expect(releaseSpy).toHaveBeenCalledWith(lockedResource, true);
    expect(ideStore.activeLocks().length).toBe(0);
    expect(badge.textContent).toContain('Unlocked');

    // Expand to Full IDE -> file remains unlocked (no soft-readonly banner, CM6 editable)
    (container.querySelector('[data-testid="expand-to-full-ide"]') as HTMLButtonElement).click();
    await flushPromises(6);

    expect(container.querySelector('[data-testid="full-ide-view"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="soft-readonly-badge"]')).toBeNull();
    expect(getMountedEditorView(container, '[data-testid="full-editor-pane"]').state.readOnly).toBe(
      false
    );

    dispose();
    container.remove();
  });
});

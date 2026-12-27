import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ideApi } from '../services/ideApi';
import { editorStore } from '../stores/editorStore';
import { ideStore } from '../stores/ideStore';
import type { WorkspaceTreeNode } from '../types/ide';
import {
  IDE_SESSION_STORAGE_KEY,
  getMappedProjectFolder,
  loadIdeSessionState,
  loadProjectFolderMap,
  setMappedProjectFolder,
} from '../utils/idePersistence';
import { makeSampleProjectContext, resetIdeStoresForTest } from './testHelpers';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('Sprint 8 — Crash-proof Project Switcher, Lazy Tree & Persistence', () => {
  beforeEach(async () => {
    await resetIdeStoresForTest();
  });

  describe('projectFolderMap persistence helpers', () => {
    it('persists, reads, updates, and deletes mapped project folders cleanly', () => {
      expect(loadProjectFolderMap()).toEqual({});
      expect(getMappedProjectFolder('proj-1')).toBeNull();

      setMappedProjectFolder('proj-1', 'C:/Projects/Alpha');
      setMappedProjectFolder('proj-2', 'D:/Code/Beta');

      expect(getMappedProjectFolder('proj-1')).toBe('C:/Projects/Alpha');
      expect(getMappedProjectFolder('proj-2')).toBe('D:/Code/Beta');
      expect(loadProjectFolderMap()).toEqual({
        'proj-1': 'C:/Projects/Alpha',
        'proj-2': 'D:/Code/Beta',
      });

      setMappedProjectFolder('proj-1', null);
      expect(getMappedProjectFolder('proj-1')).toBeNull();
      expect(loadProjectFolderMap()).toEqual({ 'proj-2': 'D:/Code/Beta' });

      setMappedProjectFolder('proj-2', '   ');
      expect(getMappedProjectFolder('proj-2')).toBeNull();
      expect(loadProjectFolderMap()).toEqual({});
    });

    it('recovers gracefully from corrupt JSON and invalid map entries', () => {
      localStorage.setItem(IDE_SESSION_STORAGE_KEY, '{corrupt-json');
      expect(loadProjectFolderMap()).toEqual({});
      expect(getMappedProjectFolder('proj-1')).toBeNull();

      localStorage.setItem(
        IDE_SESSION_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          lastMode: 'full',
          projectFolderMap: {
            'proj-ok': ' C:/Valid ',
            '': 'C:/MissingKey',
            'proj-empty': '   ',
            'proj-num': 123,
          },
        })
      );
      expect(loadIdeSessionState().projectFolderMap).toEqual({
        'proj-ok': 'C:/Valid',
      });
      expect(getMappedProjectFolder('proj-ok')).toBe('C:/Valid');
    });
  });

  describe('refreshWorkspaceTree & stale-sequence guard', () => {
    it('uses depth 2, toggles loading state, and ignores stale responses on rapid switch A -> B', async () => {
      const deferredA = createDeferred<WorkspaceTreeNode[]>();
      const deferredB = createDeferred<WorkspaceTreeNode[]>();
      const treeA: WorkspaceTreeNode[] = [
        { name: 'a.ts', path: 'C:/A/a.ts', rel_path: 'a.ts', is_dir: false, children: [] },
      ];
      const treeB: WorkspaceTreeNode[] = [
        { name: 'b.ts', path: 'C:/B/b.ts', rel_path: 'b.ts', is_dir: false, children: [] },
      ];

      const spy = vi.spyOn(ideApi, 'listWorkspaceTree').mockImplementation((root) => {
        if (root === 'C:/A') return deferredA.promise;
        return deferredB.promise;
      });
      vi.spyOn(ideApi, 'getWorkspaceGitStatus').mockResolvedValue({
        is_repo: false,
        branch: null,
        modified_files: [],
        untracked_files: [],
        file_statuses: {},
      });
      vi.spyOn(ideApi, 'scanTodoNoven').mockResolvedValue([]);
      vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue([]);
      vi.spyOn(ideApi, 'fetchProjectContext').mockRejectedValue(new Error('offline'));

      const openA = ideStore.openWorkspace('C:/A', 'proj-a', 'full');
      expect(ideStore.workspaceTreeLoading()).toBe(true);
      expect(spy).toHaveBeenCalledWith('C:/A', 2);

      const openB = ideStore.openWorkspace('C:/B', 'proj-b', 'full');
      expect(ideStore.workspaceTreeLoading()).toBe(true);
      expect(ideStore.workspaceTree()).toEqual([]);
      expect(spy).toHaveBeenCalledWith('C:/B', 2);

      deferredB.resolve(treeB);
      await openB;
      expect(ideStore.workspaceTree()).toEqual(treeB);
      expect(ideStore.workspaceTreeLoading()).toBe(false);
      expect(ideStore.workspaceTreeError()).toBeNull();

      // Late response from A must NOT overwrite B
      deferredA.resolve(treeA);
      await openA;
      expect(ideStore.workspaceTree()).toEqual(treeB);
      expect(ideStore.workspaceTreeLoading()).toBe(false);
    });

    it('surfaces tree load errors and clears loading in finally', async () => {
      ideStore.setWorkspacePath('C:/Broken');
      vi.spyOn(ideApi, 'listWorkspaceTree').mockRejectedValue(new Error('Access denied'));

      await ideStore.refreshWorkspaceTree('C:/Broken');

      expect(ideStore.workspaceTreeLoading()).toBe(false);
      expect(ideStore.workspaceTreeError()).toContain('Access denied');
    });
  });

  describe('loadDirectoryChildren lazy loading', () => {
    it('merges fetched children recursively and deduplicates concurrent requests', async () => {
      const initialTree: WorkspaceTreeNode[] = [
        {
          name: 'src',
          path: 'C:/Proj/src',
          rel_path: 'src',
          is_dir: true,
          children: [
            {
              name: 'nested',
              path: 'C:/Proj/src/nested',
              rel_path: 'src/nested',
              is_dir: true,
              children: [],
            },
          ],
        },
      ];
      const lazyChildren: WorkspaceTreeNode[] = [
        {
          name: 'index.ts',
          path: 'C:/Proj/src/nested/index.ts',
          rel_path: 'src/nested/index.ts',
          is_dir: false,
          children: [],
        },
      ];

      ideStore.setWorkspacePath('C:/Proj');
      vi.spyOn(ideApi, 'listWorkspaceTree').mockResolvedValue(initialTree);
      await ideStore.refreshWorkspaceTree('C:/Proj');

      const deferred = createDeferred<WorkspaceTreeNode[]>();
      const apiWithLazy = ideApi as unknown as Record<string, unknown>;
      const prevFn = apiWithLazy.listDirectoryChildren;
      const listDirMock = vi.fn(() => deferred.promise);
      apiWithLazy.listDirectoryChildren = listDirMock;

      try {
        const p1 = ideStore.loadDirectoryChildren('C:/Proj/src/nested');
        const p2 = ideStore.loadDirectoryChildren('C:/Proj/src/nested');
        expect(ideStore.expandingDirs()['C:/Proj/src/nested']).toBe(true);
        expect(listDirMock).toHaveBeenCalledTimes(1);
        expect(listDirMock).toHaveBeenCalledWith('C:/Proj', 'C:/Proj/src/nested');

        deferred.resolve(lazyChildren);
        await Promise.all([p1, p2]);

        expect(ideStore.expandingDirs()['C:/Proj/src/nested']).toBeUndefined();
        expect(ideStore.workspaceTree()[0].children[0].children).toEqual(lazyChildren);
      } finally {
        if (prevFn === undefined) {
          delete apiWithLazy.listDirectoryChildren;
        } else {
          apiWithLazy.listDirectoryChildren = prevFn;
        }
      }
    });
  });

  describe('bindFolderToProject & workspace switch tab hygiene', () => {
    it('closes non-dirty tabs from the previous workspace while preserving dirty tabs', async () => {
      ideStore.setWorkspacePath('C:/Old');
      const cleanTab = editorStore.openFileTab('C:/Old/clean.ts', 'const a = 1;');
      const dirtyTab = editorStore.openFileTab('C:/Old/dirty.ts', 'const b = 2;');
      editorStore.updateTabContent(dirtyTab.id, 'const b = 3;');

      vi.spyOn(ideApi, 'listWorkspaceTree').mockResolvedValue([]);
      vi.spyOn(ideApi, 'getWorkspaceGitStatus').mockResolvedValue({
        is_repo: false,
        branch: null,
        modified_files: [],
        untracked_files: [],
        file_statuses: {},
      });
      vi.spyOn(ideApi, 'scanTodoNoven').mockResolvedValue([]);
      vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue([]);
      vi.spyOn(ideApi, 'fetchProjectContext').mockRejectedValue(new Error('offline'));

      await ideStore.openWorkspace('C:/New', 'proj-new', 'full');

      const remainingIds = editorStore.tabs().map((t) => t.id);
      expect(remainingIds).not.toContain(cleanTab.id);
      expect(remainingIds).toContain(dirtyTab.id);
    });

    it('falls back to mapped folder when DB project_dir is missing and updates via bindFolderToActiveProject', async () => {
      const ctxWithoutDir = makeSampleProjectContext();
      ctxWithoutDir.project.id = 'proj-no-dir';
      ctxWithoutDir.project.project_dir = null;

      setMappedProjectFolder('proj-no-dir', 'C:/MappedProj');

      vi.spyOn(ideApi, 'fetchProjectContext').mockResolvedValue({
        project_id: 'proj-no-dir',
        context: ctxWithoutDir,
        sync: {
          status: 'online',
          outbox_count: 0,
          conflict_count: 0,
          api_port: 48901,
          last_error: null,
        },
        conflicts: [],
      });
      const treeSpy = vi.spyOn(ideApi, 'listWorkspaceTree').mockResolvedValue([
        { name: 'README.md', path: 'C:/MappedProj/README.md', rel_path: 'README.md', is_dir: false, children: [] },
      ]);
      vi.spyOn(ideApi, 'getWorkspaceGitStatus').mockResolvedValue({
        is_repo: false,
        branch: null,
        modified_files: [],
        untracked_files: [],
        file_statuses: {},
      });
      vi.spyOn(ideApi, 'scanTodoNoven').mockResolvedValue([]);
      vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue([]);

      await ideStore.openWorkspace(null, 'proj-no-dir', 'full');
      expect(ideStore.workspacePath()).toBe('C:/MappedProj');
      expect(treeSpy).toHaveBeenCalledWith('C:/MappedProj', 2);

      await ideStore.bindFolderToActiveProject('C:/ReboundProj');
      expect(getMappedProjectFolder('proj-no-dir')).toBe('C:/ReboundProj');
      expect(ideStore.workspacePath()).toBe('C:/ReboundProj');
      expect(treeSpy).toHaveBeenCalledWith('C:/ReboundProj', 2);
    });
  });
});

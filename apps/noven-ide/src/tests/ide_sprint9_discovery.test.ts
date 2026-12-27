import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ideApi } from '../services/ideApi';
import {
  DEFAULT_RECENT_WORKSPACES,
  type DiscoveredProjectItem,
  ideStore,
} from '../stores/ideStore';
import type { RecentWorkspace } from '../types/ide';
import {
  IDE_SESSION_STORAGE_KEY,
  isLegacyPlaceholderWorkspace,
  loadIdeSessionState,
  loadProjectFolderMap,
  loadProjectScanRoots,
  saveProjectScanRoots,
} from '../utils/idePersistence';
import { resetIdeStoresForTest } from './testHelpers';

function withApiMock<T>(
  name: 'discoverLocalProjects' | 'checkPathsExist',
  fn: unknown,
  run: () => Promise<T>
): Promise<T> {
  const api = ideApi as unknown as Record<string, unknown>;
  const hadOwn = Object.prototype.hasOwnProperty.call(api, name);
  const prev = api[name];
  api[name] = fn;
  return run().finally(() => {
    if (hadOwn) {
      api[name] = prev;
    } else {
      delete api[name];
    }
  });
}

describe('Sprint 9 — Smart Project Discovery, Scrubbing & Folder Matcher', () => {
  beforeEach(async () => {
    await resetIdeStoresForTest();
    ideStore.setRecentWorkspaces([]);
    ideStore.setProjectScanRoots([]);
    await withApiMock('discoverLocalProjects', async () => [], async () => {
      await ideStore.discoverLocalProjects();
    });
  });

  it('ships empty DEFAULT_RECENT_WORKSPACES with no hardcoded local paths', () => {
    expect(DEFAULT_RECENT_WORKSPACES).toEqual([]);
    expect(JSON.stringify(DEFAULT_RECENT_WORKSPACES)).not.toMatch(/C:\/Projects/i);
  });

  it('scrubs legacy placeholder workspaces and dead lightlessvr map entries while preserving real user paths', () => {
    const legacyLightless: RecentWorkspace = {
      id: 'godot-rpg',
      name: 'Lightless VR / Godot',
      path: 'C:/Projects/LightlessVR',
      stack: 'C# / Godot 4',
      lastOpened: 'Yesterday',
      preferredMode: 'full',
      projectId: null,
    };
    const legacyNoven: RecentWorkspace = {
      id: 'noven-core',
      name: 'Noven Monorepo',
      path: 'c:\\users\\naimad\\documents\\noven\\',
      stack: 'Rust + SolidJS',
      lastOpened: 'Today',
      preferredMode: 'lite',
      projectId: null,
    };
    const realWorkspace: RecentWorkspace = {
      id: 'ws-real',
      name: 'My Real Game',
      path: 'D:/Games/lightless-vr',
      stack: 'Godot 4',
      lastOpened: 'Just now',
      preferredMode: 'full',
      projectId: 'proj-real',
    };

    expect(isLegacyPlaceholderWorkspace(legacyLightless)).toBe(true);
    expect(isLegacyPlaceholderWorkspace(legacyNoven)).toBe(true);
    expect(isLegacyPlaceholderWorkspace(realWorkspace)).toBe(false);

    localStorage.setItem(
      IDE_SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        lastMode: 'full',
        recentWorkspaces: [legacyLightless, legacyNoven, realWorkspace],
        projectFolderMap: {
          'proj-dead': 'C:\\Projects\\LightlessVR\\',
          'proj-real': 'D:/Games/lightless-vr',
        },
        projectScanRoots: [' D:/Games ', 'd:\\games\\', '', 'E:/Code'],
      })
    );

    const loaded = loadIdeSessionState();
    expect(loaded.recentWorkspaces).toEqual([realWorkspace]);
    expect(loadProjectFolderMap()).toEqual({ 'proj-real': 'D:/Games/lightless-vr' });
    expect(loaded.projectScanRoots).toEqual(['D:/Games', 'E:/Code']);
  });

  it('persists, deduplicates case-insensitively, adds, and removes projectScanRoots', () => {
    expect(loadProjectScanRoots()).toEqual([]);

    saveProjectScanRoots(['  D:/Games  ', 'd:\\games\\', 'E:/Dev']);
    expect(loadProjectScanRoots()).toEqual(['D:/Games', 'E:/Dev']);

    ideStore.setProjectScanRoots([]);
    ideStore.addProjectScanRoot('D:/Games');
    ideStore.addProjectScanRoot('d:/games/');
    ideStore.addProjectScanRoot('   ');
    ideStore.addProjectScanRoot('F:/Projects');

    expect(ideStore.projectScanRoots()).toEqual(['D:/Games', 'F:/Projects']);
    expect(loadProjectScanRoots()).toEqual(['D:/Games', 'F:/Projects']);

    ideStore.removeProjectScanRoot('d:\\games\\');
    expect(ideStore.projectScanRoots()).toEqual(['F:/Projects']);
    expect(loadProjectScanRoots()).toEqual(['F:/Projects']);
  });

  it('populates discoveredProjects on success and gracefully returns [] on error or missing API', async () => {
    const sample: DiscoveredProjectItem[] = [
      {
        name: 'lightless-vr',
        path: 'D:/Games/lightless-vr',
        stack: 'Godot 4',
        has_git: true,
        markers: ['project.godot'],
      },
    ];
    ideStore.setProjectScanRoots(['D:/Games']);

    const discoverMock = vi.fn(async (roots: string[]) => {
      expect(roots).toEqual(['D:/Games']);
      expect(ideStore.discoveringProjects()).toBe(true);
      return sample;
    });

    const found = await withApiMock('discoverLocalProjects', discoverMock, () =>
      ideStore.discoverLocalProjects()
    );
    expect(found).toEqual(sample);
    expect(ideStore.discoveredProjects()).toEqual(sample);
    expect(ideStore.discoveringProjects()).toBe(false);

    const errResult = await withApiMock(
      'discoverLocalProjects',
      vi.fn(async () => {
        throw new Error('scan failed');
      }),
      () => ideStore.discoverLocalProjects()
    );
    expect(errResult).toEqual([]);
    expect(ideStore.discoveredProjects()).toEqual([]);
    expect(ideStore.discoveringProjects()).toBe(false);

    const missingResult = await withApiMock('discoverLocalProjects', undefined, () =>
      ideStore.discoverLocalProjects()
    );
    expect(missingResult).toEqual([]);
    expect(ideStore.discoveringProjects()).toBe(false);
  });

  it('matches suggested local folder from real discovered/recent entries and ignores virtual paths', async () => {
    const sample: DiscoveredProjectItem[] = [
      {
        name: 'lightless-vr',
        path: 'D:/Games/lightless-vr',
        stack: 'Godot 4',
        has_git: true,
        markers: ['project.godot'],
      },
      {
        name: 'noven-sandbox-tools',
        path: 'E:/Work/noven-sandbox-tools',
        stack: 'Rust',
        has_git: true,
        markers: ['Cargo.toml'],
      },
    ];

    await withApiMock('discoverLocalProjects', async () => sample, () =>
      ideStore.discoverLocalProjects()
    );

    ideStore.setRecentWorkspaces([
      {
        id: 'ws-virtual',
        name: 'Cloud Notes',
        path: 'noven://cloud-notes',
        stack: 'Virtual',
        lastOpened: 'Today',
        preferredMode: 'lite',
        projectId: 'proj-cloud',
      },
      {
        id: 'ws-recent-real',
        name: 'Shader Lab',
        path: 'D:/Experiments/shader-lab',
        stack: 'GLSL',
        lastOpened: 'Today',
        preferredMode: 'full',
        projectId: null,
      },
    ]);

    expect(ideStore.findSuggestedLocalFolder('Lightless VR')).toEqual(sample[0]);
    expect(ideStore.findSuggestedLocalFolder('Noven Sandbox')).toEqual(sample[1]);
    expect(ideStore.findSuggestedLocalFolder('shader_lab')).toEqual({
      name: 'Shader Lab',
      path: 'D:/Experiments/shader-lab',
      stack: 'GLSL',
      has_git: false,
      markers: [],
    });
    expect(ideStore.findSuggestedLocalFolder('Cloud Notes')).toBeNull();
    expect(ideStore.findSuggestedLocalFolder('Nonexistent App')).toBeNull();
  });

  it('clears dead workspace path, tree, git status, todos, and error state while bumping sequences', () => {
    ideStore.setWorkspacePath('C:/Dead/Folder');
    const revBefore = ideStore.workspaceSwitchRevision();

    ideStore.clearWorkspacePath();

    expect(ideStore.workspacePath()).toBeNull();
    expect(ideStore.workspaceTree()).toEqual([]);
    expect(ideStore.workspaceTreeError()).toBeNull();
    expect(ideStore.workspaceTreeLoading()).toBe(false);
    expect(ideStore.expandingDirs()).toEqual({});
    expect(ideStore.gitStatus()).toBeNull();
    expect(ideStore.todoItems()).toEqual([]);
    expect(ideStore.workspaceSwitchRevision()).toBe(revBefore + 1);
  });

  it('prunes missing non-virtual recentWorkspaces via checkPathsExist only in Tauri runtime and keeps virtual entries', async () => {
    const win = window as unknown as Record<string, unknown>;
    win.__TAURI_INTERNALS__ = {};

    localStorage.setItem(
      IDE_SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        lastMode: 'welcome',
        recentWorkspaces: [
          {
            id: 'ws-live',
            name: 'Live Repo',
            path: 'D:/Repos/live',
            stack: 'Rust',
            lastOpened: 'Today',
            preferredMode: 'full',
            projectId: null,
          },
          {
            id: 'ws-dead',
            name: 'Dead Repo',
            path: 'D:/Repos/dead',
            stack: 'Rust',
            lastOpened: 'Yesterday',
            preferredMode: 'full',
            projectId: null,
          },
          {
            id: 'ws-virt',
            name: 'Virtual Vault',
            path: 'noven://vault',
            stack: 'Notes',
            lastOpened: 'Today',
            preferredMode: 'lite',
            projectId: 'proj-v',
          },
        ],
        projectScanRoots: ['D:/Repos'],
      })
    );

    vi.spyOn(ideApi, 'getIdeStatus').mockRejectedValue(new Error('skip'));
    vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue([]);
    vi.spyOn(ideApi, 'listThemesBridge').mockResolvedValue([]);
    vi.spyOn(ideApi, 'getLaunchContext').mockResolvedValue({
      initial_mode: 'welcome',
      project_id: null,
      workspace_path: null,
      lite_path: null,
    });
    vi.spyOn(ideApi, 'connectAppWs').mockResolvedValue(false);

    const checkMock = vi.fn(async () => ['d:/repos/live']);
    const discoverMock = vi.fn(async () => [] as DiscoveredProjectItem[]);

    await withApiMock('checkPathsExist', checkMock, () =>
      withApiMock('discoverLocalProjects', discoverMock, async () => {
        await ideStore.initIdeBridge();
        await Promise.resolve();
        await Promise.resolve();
      })
    );

    expect(checkMock).toHaveBeenCalledWith(['D:/Repos/live', 'D:/Repos/dead']);
    expect(ideStore.projectScanRoots()).toEqual(['D:/Repos']);
    expect(ideStore.recentWorkspaces().map((w) => w.id)).toEqual([
      'ws-live',
      'ws-virt',
    ]);
    expect(loadIdeSessionState().recentWorkspaces.map((w) => w.id)).toEqual([
      'ws-live',
      'ws-virt',
    ]);
    expect(discoverMock).toHaveBeenCalledWith(['D:/Repos']);
  });
});

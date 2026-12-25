import { describe, expect, it } from 'vitest';
import type { RecentWorkspace } from '../types/ide';
import {
  IDE_DEFAULT_FONT_SIZE,
  IDE_FONT_SIZE_MAX,
  IDE_FONT_SIZE_MIN,
  IDE_MAX_RECENT_WORKSPACES,
  IDE_SESSION_STORAGE_KEY,
  IDE_SESSION_VERSION,
  clampIdeFontSize,
  clearIdeSessionState,
  createDefaultIdeSessionState,
  loadIdeSessionState,
  recordRecentWorkspace,
  saveIdeSessionState,
} from '../utils/idePersistence';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.has(key) ? (data.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
  };
}

function makeWorkspace(
  index: number,
  overrides: Partial<RecentWorkspace> = {}
): RecentWorkspace {
  return {
    id: `ws-${index}`,
    name: `Project ${index}`,
    path: `C:\\Projects\\Project${index}`,
    stack: 'Rust + SolidJS',
    lastOpened: 'Just now',
    preferredMode: 'full',
    projectId: `proj-${index}`,
    ...overrides,
  };
}

describe('idePersistence', () => {
  it('returns default session state when storage is empty', () => {
    const storage = createMemoryStorage();
    expect(loadIdeSessionState(storage)).toEqual({
      version: IDE_SESSION_VERSION,
      lastMode: 'welcome',
      activeActivityPanel: 'explorer',
      bottomDockOpen: false,
      bottomDockTab: 'terminal',
      fontSize: IDE_DEFAULT_FONT_SIZE,
      recentWorkspaces: [],
    });
  });

  it('round-trips valid session state through storage', () => {
    const storage = createMemoryStorage();
    const ws = makeWorkspace(1, { preferredMode: 'lite' });
    const saved = saveIdeSessionState(
      {
        version: 1,
        lastMode: 'full',
        activeActivityPanel: 'kanban',
        bottomDockOpen: true,
        bottomDockTab: 'problems',
        fontSize: 16,
        recentWorkspaces: [ws],
      },
      storage
    );

    const loaded = loadIdeSessionState(storage);
    expect(loaded).toEqual(saved);
    expect(storage.getItem(IDE_SESSION_STORAGE_KEY)).not.toBeNull();
  });

  it('recovers safely from corrupt JSON, unknown version, and invalid enums', () => {
    const storage = createMemoryStorage();

    storage.setItem(IDE_SESSION_STORAGE_KEY, '{not-valid-json');
    expect(loadIdeSessionState(storage)).toEqual(createDefaultIdeSessionState());

    storage.setItem(
      IDE_SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 99,
        lastMode: 'full',
        fontSize: 18,
      })
    );
    expect(loadIdeSessionState(storage)).toEqual(createDefaultIdeSessionState());

    storage.setItem(
      IDE_SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        lastMode: 'bogus',
        activeActivityPanel: 'invalid',
        bottomDockOpen: 'yes',
        bottomDockTab: 'shell',
        fontSize: 'large',
        recentWorkspaces: [null, { path: '' }, makeWorkspace(2)],
      })
    );
    expect(loadIdeSessionState(storage)).toEqual({
      version: 1,
      lastMode: 'welcome',
      activeActivityPanel: 'explorer',
      bottomDockOpen: false,
      bottomDockTab: 'terminal',
      fontSize: IDE_DEFAULT_FONT_SIZE,
      recentWorkspaces: [makeWorkspace(2)],
    });
  });

  it('clamps font size to 11..22 and falls back on non-finite values', () => {
    expect(clampIdeFontSize(5)).toBe(IDE_FONT_SIZE_MIN);
    expect(clampIdeFontSize(10.4)).toBe(IDE_FONT_SIZE_MIN);
    expect(clampIdeFontSize(15.6)).toBe(16);
    expect(clampIdeFontSize(30)).toBe(IDE_FONT_SIZE_MAX);
    expect(clampIdeFontSize(Number.NaN)).toBe(IDE_DEFAULT_FONT_SIZE);
    expect(clampIdeFontSize(Number.POSITIVE_INFINITY)).toBe(IDE_DEFAULT_FONT_SIZE);

    const storage = createMemoryStorage();
    expect(saveIdeSessionState({ fontSize: 4 }, storage).fontSize).toBe(11);
    expect(saveIdeSessionState({ fontSize: 99 }, storage).fontSize).toBe(22);
  });

  it('deduplicates recent workspaces case-insensitively on Windows paths and promotes latest first', () => {
    const storage = createMemoryStorage();
    const alpha = makeWorkspace(1, {
      path: 'C:\\Projects\\LightlessVR\\',
      lastOpened: 'Yesterday',
    });
    const beta = makeWorkspace(2, { path: 'D:\\Code\\Noven' });
    const alphaUpdated = makeWorkspace(3, {
      id: 'ws-1-reopened',
      name: 'Lightless VR',
      path: 'c:/projects/lightlessvr',
      lastOpened: 'Just now',
      preferredMode: 'lite',
    });

    recordRecentWorkspace(alpha, storage);
    recordRecentWorkspace(beta, storage);
    const updated = recordRecentWorkspace(alphaUpdated, storage);

    expect(updated.recentWorkspaces).toHaveLength(2);
    expect(updated.recentWorkspaces[0]).toEqual(alphaUpdated);
    expect(updated.recentWorkspaces[1]).toEqual(beta);
  });

  it('trims recent workspaces to max 8 entries keeping the most recent', () => {
    const storage = createMemoryStorage();
    for (let i = 1; i <= 11; i += 1) {
      recordRecentWorkspace(makeWorkspace(i), storage);
    }

    const loaded = loadIdeSessionState(storage);
    expect(loaded.recentWorkspaces).toHaveLength(IDE_MAX_RECENT_WORKSPACES);
    expect(loaded.recentWorkspaces[0].id).toBe('ws-11');
    expect(loaded.recentWorkspaces[7].id).toBe('ws-4');
  });

  it('clears persisted session state', () => {
    const storage = createMemoryStorage();
    saveIdeSessionState({ lastMode: 'lite', fontSize: 18 }, storage);
    clearIdeSessionState(storage);
    expect(storage.getItem(IDE_SESSION_STORAGE_KEY)).toBeNull();
    expect(loadIdeSessionState(storage)).toEqual(createDefaultIdeSessionState());
  });

  it('handles null or throwing storage safely (SSR / restricted environments)', () => {
    expect(loadIdeSessionState(null)).toEqual(createDefaultIdeSessionState());
    expect(saveIdeSessionState({ lastMode: 'full', fontSize: 17 }, null)).toEqual({
      ...createDefaultIdeSessionState(),
      lastMode: 'full',
      fontSize: 17,
    });
    expect(
      recordRecentWorkspace(makeWorkspace(1), null).recentWorkspaces
    ).toHaveLength(1);
    expect(() => clearIdeSessionState(null)).not.toThrow();

    const throwingStorage: Storage = {
      length: 0,
      clear() {
        throw new Error('blocked');
      },
      getItem() {
        throw new Error('blocked');
      },
      key() {
        throw new Error('blocked');
      },
      removeItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('quota exceeded');
      },
    };
    expect(loadIdeSessionState(throwingStorage)).toEqual(
      createDefaultIdeSessionState()
    );
    expect(() =>
      saveIdeSessionState({ lastMode: 'lite' }, throwingStorage)
    ).not.toThrow();
    expect(() => clearIdeSessionState(throwingStorage)).not.toThrow();
  });
});

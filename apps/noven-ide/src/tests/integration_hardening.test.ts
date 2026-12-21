import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent } from 'solid-js';
import type { NvThemeV1 } from '@noven/ui-tokens';
import App from '../App';
import { ideApi } from '../services/ideApi';
import { editorStore } from '../stores/editorStore';
import { ideStore } from '../stores/ideStore';
import type { IdeThemeChangedEvent } from '../types/ide';
import {
  flushPromises,
  installJsdomPolyfills,
  makeDefaultSyncState,
  makeSampleProjectContext,
  resetIdeStoresForTest,
} from './testHelpers';

beforeAll(() => {
  installJsdomPolyfills();
});

beforeEach(async () => {
  await resetIdeStoresForTest();
});

describe('Issue #25: Noven IDE <-> Noven App integration hardening', () => {
  it('maps GET /api/projects/:pid/context fields into Context HUD panel accurately', async () => {
    const sampleCtx = makeSampleProjectContext({
      tasks_summary: {
        total: 5,
        open: 3,
        done: 2,
        overdue: 1,
        by_id: {
          'task-101': {
            short_id: 'NV-101',
            title: 'Verify RO SQLite fallback',
            column_id: 'col-prog',
            column_name: 'In Progress',
            priority: 'high',
            updated_at: '2026-12-20T12:00:00Z',
            completed_at: null,
          },
          'task-102': {
            short_id: 'NV-102',
            title: 'Validate 409 conflict diff',
            column_id: 'col-todo',
            column_name: 'To Do',
            priority: 'critical',
            updated_at: '2026-12-20T11:00:00Z',
            completed_at: null,
          },
        },
      },
      active_locks: [
        {
          resource: 'C:/Projects/LightlessVR/src/AudioEngine.cs',
          locked_by: 'kimi',
          created_at: new Date(Date.now() - 60_000).toISOString(),
          until: new Date(Date.now() + 20 * 60_000).toISOString(),
          ttl_seconds: 1200,
        },
      ],
    });

    vi.spyOn(ideApi, 'fetchProjectContext').mockResolvedValue({
      project_id: sampleCtx.project.id,
      context: sampleCtx,
      sync: makeDefaultSyncState({ status: 'online', api_port: 48901, outbox_count: 0 }),
      conflicts: [],
    });
    vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue(sampleCtx.active_locks);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    await ideStore.openWorkspace('C:/Projects/LightlessVR', sampleCtx.project.id, 'full');
    await flushPromises(6);

    const hud = container.querySelector('[data-testid="context-hud-panel"]');
    expect(hud).not.toBeNull();
    expect(hud!.textContent).toContain('Iskra 4: Audio HUD');
    expect(hud!.textContent).toContain('NV-101');
    expect(hud!.textContent).toContain('Verify RO SQLite fallback');
    expect(hud!.textContent).toContain('AudioEngine.cs');
    expect(hud!.textContent).toContain('kimi');
    expect(hud!.textContent).toContain('00-Architecture');
    expect(hud!.textContent).toContain('Synced');

    dispose();
    container.remove();
  });

  it('reloads live .nvtheme CSS/syntax tokens on theme.changed, suppresses noven_ide echo, and handles partial payloads', async () => {
    let themeHandler: ((payload: IdeThemeChangedEvent) => void) | null = null;
    vi.spyOn(ideApi, 'onIdeThemeChanged').mockImplementation(async (handler) => {
      themeHandler = handler;
      return () => {};
    });

    const nordTheme: NvThemeV1 = {
      schema_version: 1,
      id: 'nord-custom',
      name: 'Nord Custom',
      variant: 'dark',
      ui_tokens: {
        '--bg-primary': '#2e3440',
        '--accent': '#88c0d0',
      },
      syntax_tokens: {
        keyword: '#81a1c1',
        string: '#a3be8c',
      },
    };

    const getThemeSpy = vi.spyOn(ideApi, 'getThemeBridge').mockImplementation(async (slug) => {
      return slug === 'nord-custom' ? nordTheme : null;
    });
    const setActiveSpy = vi.spyOn(ideApi, 'setActiveThemeBridge').mockResolvedValue({
      theme: 'nord-custom',
      accent_color: '#88c0d0',
      custom_theme_path: null,
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    await flushPromises(6);
    expect(themeHandler).not.toBeNull();

    // 1. Self-originated echo from noven_ide must be ignored
    themeHandler!({
      theme: 'nord-custom',
      accent_color: '#88c0d0',
      source: 'noven_ide',
    });
    await flushPromises(4);
    expect(getThemeSpy).not.toHaveBeenCalled();
    expect(setActiveSpy).not.toHaveBeenCalled();

    // 2. External theme.changed from Noven App UI applies tokens live WITHOUT echoing back to App
    themeHandler!({
      theme: 'nord-custom',
      accent_color: '#88c0d0',
      source: 'ui',
    });
    await flushPromises(6);
    expect(getThemeSpy).toHaveBeenCalledWith('nord-custom');
    expect(setActiveSpy).not.toHaveBeenCalled();
    expect(ideStore.activeTheme()).toBe('nord-custom');
    expect(ideStore.accentColor()).toBe('#88c0d0');
    expect(editorStore.syntaxTokens()).toEqual({
      keyword: '#81a1c1',
      string: '#a3be8c',
    });
    expect(document.documentElement.style.getPropertyValue('--bg-primary')).toBe('#2e3440');

    // 3. Partial theme.changed payload with empty theme falls back to activeTheme safely
    themeHandler!({
      theme: '',
      accent_color: '#22d3ee',
      source: 'ui',
    });
    await flushPromises(6);
    expect(ideStore.activeTheme()).toBe('nord-custom');
    expect(setActiveSpy).not.toHaveBeenCalled();

    dispose();
    container.remove();
  });

  it('starts Noven App in background (--minimized), flushes offline outbox, and refreshes context', async () => {
    const sampleCtx = makeSampleProjectContext();
    const startSpy = vi.spyOn(ideApi, 'startNovenAppBackground').mockResolvedValue(
      makeDefaultSyncState({
        status: 'online',
        api_port: 48901,
        outbox_count: 0,
        conflict_count: 0,
      })
    );
    const fetchCtxSpy = vi.spyOn(ideApi, 'fetchProjectContext').mockResolvedValue({
      project_id: sampleCtx.project.id,
      context: sampleCtx,
      sync: makeDefaultSyncState({ status: 'online', api_port: 48901, outbox_count: 0 }),
      conflicts: [],
    });

    ideStore.setActiveProjectId(sampleCtx.project.id);
    ideStore.setSyncState(makeDefaultSyncState({ status: 'offline', outbox_count: 3 }));

    const result = await ideStore.startAppAndFlush();
    expect(startSpy).toHaveBeenCalledWith(sampleCtx.project.id);
    expect(result.status).toBe('online');
    expect(result.outbox_count).toBe(0);
    expect(fetchCtxSpy).toHaveBeenCalled();
    expect(ideStore.outputLogs().some((l) => l.includes('--minimized'))).toBe(true);
  });
});

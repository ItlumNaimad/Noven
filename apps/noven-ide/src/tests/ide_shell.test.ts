import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent } from 'solid-js';
import App from '../App';
import { ideApi } from '../services/ideApi';
import { ideStore } from '../stores/ideStore';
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

describe('@noven/ide shell (IDE-01 & IDE-03)', () => {
  it('switches cleanly between Catalyst Welcome (IDE-01), Noven Lite (IDE-03), and Full IDE', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    await flushPromises(3);

    // IDE-01 renders initially with mode selector, empty workspace CTA (no fake defaults), and Tier-1 packs
    expect(container.querySelector('[data-testid="catalyst-welcome"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="tier1-pack-godot-csharp"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="welcome-empty-workspaces"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="welcome-empty-open-folder-btn"]')).not.toBeNull();

    // Switch to Noven Lite Mode (IDE-03)
    const liteBtn = container.querySelector('[data-testid="select-lite-mode"]') as HTMLButtonElement;
    liteBtn.click();

    expect(container.querySelector('[data-testid="lite-workspace-shell"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="lite-editor-pane"]')).not.toBeNull();

    // Expand to Full IDE via 1-click button
    const expandBtn = container.querySelector('[data-testid="expand-to-full-ide"]') as HTMLButtonElement;
    expandBtn.click();
    expect(container.querySelector('[data-testid="full-ide-view"]')).not.toBeNull();

    // Return to Noven Lite and then back to Catalyst Welcome
    const backToLite = container.querySelector('[data-testid="full-switch-to-lite"]') as HTMLButtonElement;
    backToLite.click();
    expect(container.querySelector('[data-testid="lite-workspace-shell"]')).not.toBeNull();

    const backToCatalyst = container.querySelector('[data-testid="back-to-catalyst"]') as HTMLButtonElement;
    backToCatalyst.click();
    expect(container.querySelector('[data-testid="catalyst-welcome"]')).not.toBeNull();

    dispose();
    container.remove();
  });

  it('manages Lite tabs, Code/Split/Preview views, Soft-Readonly lock badge, and NovenEditor integration', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    const liteBtn = container.querySelector('[data-testid="select-lite-mode"]') as HTMLButtonElement;
    liteBtn.click();

    // Verify NovenEditor mounted inside lite-editor-pane
    const editorHost = container.querySelector('[data-testid="lite-editor-pane"] [data-noven-editor="cm6"], [data-testid="lite-editor-pane"] textarea');
    expect(editorHost).not.toBeNull();

    // Verify AST telemetry bar
    const telemetry = container.querySelector('[data-testid="ast-telemetry-metrics"]');
    expect(telemetry?.textContent).toContain('AST');

    // Add a new tab and verify tab count increases
    const initialTabs = container.querySelectorAll('[role="tab"]').length;
    const addTabBtn = container.querySelector('[data-testid="add-lite-tab"]') as HTMLButtonElement;
    addTabBtn.click();
    expect(container.querySelectorAll('[role="tab"]').length).toBe(initialTabs + 1);

    // Switch view modes: Code -> Preview -> Split
    const codeBtn = container.querySelector('[data-testid="view-mode-code"]') as HTMLButtonElement;
    codeBtn.click();
    expect(container.querySelector('[data-testid="lite-preview-pane"]')).toBeNull();

    const previewBtn = container.querySelector('[data-testid="view-mode-preview"]') as HTMLButtonElement;
    previewBtn.click();
    expect(container.querySelector('[data-testid="lite-editor-pane"]')).toBeNull();
    expect(container.querySelector('[data-testid="lite-preview-pane"]')).not.toBeNull();

    const splitBtn = container.querySelector('[data-testid="view-mode-split"]') as HTMLButtonElement;
    splitBtn.click();
    expect(container.querySelector('[data-testid="lite-editor-pane"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="lite-preview-pane"]')).not.toBeNull();

    // Toggle Soft-Readonly badge
    const lockBtn = container.querySelector('[data-testid="soft-readonly-badge"]') as HTMLButtonElement;
    expect(lockBtn.textContent).toContain('Unlocked');
    lockBtn.click();
    expect(lockBtn.textContent).toContain('Soft-Readonly');
    lockBtn.click();
    expect(lockBtn.textContent).toContain('Force Unlocked');

    // Close newly added tab
    const closeBtn = container.querySelector('[data-testid="close-tab-tab-untitled-1"]') as HTMLButtonElement;
    closeBtn.click();
    expect(container.querySelectorAll('[role="tab"]').length).toBe(initialTabs);

    dispose();
    container.remove();
  });

  it('honors combined --project + --lite launch context and expands directly into bound Full IDE project', async () => {
    const sampleCtx = makeSampleProjectContext();
    vi.spyOn(ideApi, 'getLaunchContext').mockResolvedValue({
      project_id: sampleCtx.project.id,
      lite_path: 'C:/Projects/LightlessVR/docs/00-Architecture.nvt',
      workspace_path: 'C:/Projects/LightlessVR',
      initial_mode: 'lite',
    });
    vi.spyOn(ideApi, 'readWorkspaceFile').mockResolvedValue('# Lightless VR Architecture\n+[ ] Test @task{NV-42}');
    vi.spyOn(ideApi, 'fetchProjectContext').mockResolvedValue({
      project_id: sampleCtx.project.id,
      context: sampleCtx,
      sync: makeDefaultSyncState({ status: 'online', api_port: 48901 }),
      conflicts: [],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    await flushPromises(6);

    expect(container.querySelector('[data-testid="lite-workspace-shell"]')).not.toBeNull();
    expect(ideStore.activeProjectId()).toBe(sampleCtx.project.id);
    expect(container.textContent).toContain('# Lightless VR Architecture');

    // Expand to Full IDE -> opens IDE-02 directly bound to proj-godot-1
    const expandBtn = container.querySelector('[data-testid="expand-to-full-ide"]') as HTMLButtonElement;
    expandBtn.click();
    await flushPromises(4);

    expect(container.querySelector('[data-testid="full-ide-view"]')).not.toBeNull();
    expect(ideStore.activeProjectId()).toBe(sampleCtx.project.id);
    expect(container.querySelector('[data-testid="context-hud-panel"]')?.textContent).toContain('Iskra 4: Audio HUD');

    dispose();
    container.remove();
  });
});

import { describe, it, expect } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent } from 'solid-js';
import App from '../App';

describe('@noven/ide shell (IDE-01 & IDE-03)', () => {
  it('switches cleanly between Catalyst Welcome (IDE-01), Noven Lite (IDE-03), and Full IDE', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    // IDE-01 renders initially with mode selector, recent workspaces, and Tier-1 packs
    expect(container.querySelector('[data-testid="catalyst-welcome"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="tier1-pack-godot-csharp"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="recent-ws-noven-core"]')).not.toBeNull();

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
});

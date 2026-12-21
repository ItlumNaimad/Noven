import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent } from 'solid-js';
import App from '../App';
import { ProblemsPanel } from '../components/ProblemsPanel';
import { ideApi } from '../services/ideApi';
import { editorStore } from '../stores/editorStore';
import { ideStore } from '../stores/ideStore';
import type { LspDiagnostic, LspDiagnosticsEvent } from '../types/ide';
import {
  flushPromises,
  installJsdomPolyfills,
  makeSampleProjectContext,
  resetIdeStoresForTest,
} from './testHelpers';

beforeAll(() => {
  installJsdomPolyfills();
});

beforeEach(async () => {
  await resetIdeStoresForTest();
});

const SAMPLE_DIAGNOSTICS: LspDiagnostic[] = [
  {
    uri: 'file:///C:/Projects/LightlessVR/src/Player.gd',
    file_path: 'C:/Projects/LightlessVR/src/Player.gd',
    severity: 'error',
    line: 14,
    col: 7,
    end_line: 14,
    end_col: 19,
    message: "Undefined identifier 'sonar_pulse'",
    source: 'godot',
    code: 'GD0102',
    session_id: 'godot-lsp',
  },
  {
    uri: 'file:///C:/Projects/LightlessVR/src/Audio.cs',
    file_path: 'C:/Projects/LightlessVR/src/Audio.cs',
    severity: 'warning',
    line: 32,
    col: 5,
    end_line: 32,
    end_col: 12,
    message: "Unused local variable 'gain'",
    source: 'omnisharp',
    code: 'CS0168',
    session_id: 'csharp-lsp',
  },
  {
    uri: 'file:///C:/Projects/LightlessVR/src/Player.gd',
    file_path: 'C:/Projects/LightlessVR/src/Player.gd',
    severity: 'info',
    line: 3,
    col: 1,
    end_line: 3,
    end_col: 10,
    message: 'Add explicit return type annotation',
    source: 'gdscript',
    code: null,
    session_id: 'godot-lsp',
  },
];

describe('Issue #26: ProblemsPanel, severity filters, StatusBar counts & LSP diagnostics wiring', () => {
  it('filters diagnostics by All / Error / Warning / Info and invokes click-to-jump callback with file, line, col', async () => {
    const onJump = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);

    const dispose = render(
      () =>
        createComponent(ProblemsPanel, {
          diagnostics: SAMPLE_DIAGNOSTICS,
          onJump,
        }),
      container
    );

    expect(container.querySelector('[data-testid="problems-filter-all"]')?.textContent).toContain('All (3)');
    expect(container.querySelector('[data-testid="problems-filter-error"]')?.textContent).toContain('Error (1)');
    expect(container.querySelector('[data-testid="problems-filter-warning"]')?.textContent).toContain('Warning (1)');
    expect(container.querySelector('[data-testid="problems-filter-info"]')?.textContent).toContain('Info (1)');
    expect(container.querySelectorAll('[data-testid="problem-diagnostic-row"]').length).toBe(3);

    // Filter: Error
    (container.querySelector('[data-testid="problems-filter-error"]') as HTMLButtonElement).click();
    await flushPromises();
    const errorRows = container.querySelectorAll('[data-testid="problem-diagnostic-row"]');
    expect(errorRows.length).toBe(1);
    expect(errorRows[0].textContent).toContain('sonar_pulse');

    // Click-to-jump passes (filePath, line, col)
    (errorRows[0] as HTMLButtonElement).click();
    expect(onJump).toHaveBeenCalledWith('C:/Projects/LightlessVR/src/Player.gd', 14, 7);

    // Filter: Warning
    (container.querySelector('[data-testid="problems-filter-warning"]') as HTMLButtonElement).click();
    await flushPromises();
    const warnRows = container.querySelectorAll('[data-testid="problem-diagnostic-row"]');
    expect(warnRows.length).toBe(1);
    expect(warnRows[0].textContent).toContain('CS0168');

    // Filter: Info
    (container.querySelector('[data-testid="problems-filter-info"]') as HTMLButtonElement).click();
    await flushPromises();
    const infoRows = container.querySelectorAll('[data-testid="problem-diagnostic-row"]');
    expect(infoRows.length).toBe(1);
    expect(infoRows[0].textContent).toContain('return type');

    dispose();
    container.remove();
  });

  it('updates StatusBar diagnostic counts and opens Problems tab on click when lsp:diagnostics arrives', async () => {
    let lspDiagHandler: ((payload: LspDiagnosticsEvent) => void) | null = null;
    vi.spyOn(ideApi, 'onLspDiagnostics').mockImplementation(async (handler) => {
      lspDiagHandler = handler;
      return () => {};
    });

    const sampleCtx = makeSampleProjectContext();
    vi.spyOn(ideApi, 'fetchProjectContext').mockResolvedValue({
      project_id: sampleCtx.project.id,
      context: sampleCtx,
      sync: {
        status: 'online',
        outbox_count: 0,
        conflict_count: 0,
        api_port: 48901,
        last_error: null,
      },
      conflicts: [],
    });

    const jumpSpy = vi.spyOn(editorStore, 'jumpToLine').mockResolvedValue(undefined);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(App, {}), container);

    await flushPromises(6);
    await ideStore.openWorkspace('C:/Projects/LightlessVR', sampleCtx.project.id, 'full');
    await flushPromises(6);

    expect(lspDiagHandler).not.toBeNull();
    lspDiagHandler!({
      session_id: 'godot-lsp',
      uri: 'file:///C:/Projects/LightlessVR/src/Player.gd',
      file_path: 'C:/Projects/LightlessVR/src/Player.gd',
      diagnostics: SAMPLE_DIAGNOSTICS.slice(0, 2),
    });
    await flushPromises(4);

    expect(ideStore.diagnosticCounts()).toEqual({
      error: 1,
      warning: 1,
      info: 0,
      total: 2,
    });

    const diagBtn = container.querySelector('[data-testid="statusbar-diagnostics"]') as HTMLButtonElement;
    expect(diagBtn).not.toBeNull();
    expect(diagBtn.classList.contains('is-error')).toBe(true);
    expect(diagBtn.textContent).toContain('1');

    // Clicking StatusBar diagnostics indicator opens the Problems tab
    diagBtn.click();
    await flushPromises(4);
    expect(ideStore.bottomTab()).toBe('problems');
    expect(container.querySelector('[data-testid="problems-panel"]')).not.toBeNull();

    // Clicking the error diagnostic row jumps to (filePath, line, col) via editorStore.jumpToLine
    const errorRow = container.querySelector('[data-testid="problem-diagnostic-row"][data-severity="error"]') as HTMLButtonElement;
    expect(errorRow).not.toBeNull();
    errorRow.click();
    expect(jumpSpy).toHaveBeenCalledWith('C:/Projects/LightlessVR/src/Player.gd', 14, 7);

    dispose();
    container.remove();
  });
});

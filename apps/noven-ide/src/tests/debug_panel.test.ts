import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent } from 'solid-js';
import { DebugPanel } from '../components/DebugPanel';
import { ideApi } from '../services/ideApi';
import { editorStore } from '../stores/editorStore';
import { ideStore } from '../stores/ideStore';
import {
  flushPromises,
  installJsdomPolyfills,
  resetIdeStoresForTest,
} from './testHelpers';

beforeAll(() => {
  installJsdomPolyfills();
});

beforeEach(async () => {
  await resetIdeStoresForTest();
  ideStore.resetDapState();
});

describe('Issue #32: DebugPanel, breakpoints, call stack and variables UI', () => {
  it('toggles breakpoints, renders call stack & variables when stopped, and triggers jumpToLine and step actions', async () => {
    const jumpSpy = vi.spyOn(editorStore, 'jumpToLine').mockResolvedValue(undefined);
    const stepSpy = vi.spyOn(ideApi, 'dapStepAction').mockResolvedValue(true);

    await ideStore.setBreakpointsForFile('C:/Projects/LightlessVR/src/Player.cs', [24, 48]);
    await ideStore.applyMockDapState({
      session_id: 'dap-godot-1',
      status: 'stopped',
      active_thread_id: 7,
      stop_reason: 'breakpoint',
      active_frame: {
        id: 1,
        name: 'Player._Ready',
        file_path: 'C:/Projects/LightlessVR/src/Player.cs',
        line: 24,
        column: 5,
      },
      call_stack: [
        {
          id: 1,
          name: 'Player._Ready',
          file_path: 'C:/Projects/LightlessVR/src/Player.cs',
          line: 24,
          column: 5,
        },
      ],
      variables: [
        {
          name: 'health',
          value: '100',
          var_type: 'int',
          variables_reference: 0,
        },
      ],
      breakpoints: ideStore.dapState().breakpoints,
      last_error: null,
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(DebugPanel, {}), container);
    await flushPromises();

    expect(container.querySelector('[data-testid="debug-status-pill"]')?.textContent).toBe('stopped');
    expect(container.querySelector('[data-testid="debug-stop-reason"]')?.textContent).toContain('breakpoint');
    expect(container.querySelectorAll('[data-testid="debug-breakpoint-row"]').length).toBe(2);
    expect(container.querySelectorAll('[data-testid="debug-stack-row"]').length).toBe(1);
    expect(container.querySelectorAll('[data-testid="debug-variable-row"]').length).toBe(1);

    // Click breakpoint row -> jumpToLine
    (container.querySelector('[data-testid="debug-breakpoint-row"] .debug-row-jump') as HTMLButtonElement).click();
    expect(jumpSpy).toHaveBeenCalledWith('C:/Projects/LightlessVR/src/Player.cs', 24, 1);

    // Click stack frame -> jumpToLine with exact column
    (container.querySelector('[data-testid="debug-stack-row"]') as HTMLButtonElement).click();
    expect(jumpSpy).toHaveBeenCalledWith('C:/Projects/LightlessVR/src/Player.cs', 24, 5);

    // Toolbar stepping actions
    (container.querySelector('[data-testid="debug-step-over-btn"]') as HTMLButtonElement).click();
    (container.querySelector('[data-testid="debug-step-in-btn"]') as HTMLButtonElement).click();
    (container.querySelector('[data-testid="debug-step-out-btn"]') as HTMLButtonElement).click();
    (container.querySelector('[data-testid="debug-start-continue-btn"]') as HTMLButtonElement).click();
    await flushPromises();

    expect(stepSpy).toHaveBeenCalledWith('dap-godot-1', 'next');
    expect(stepSpy).toHaveBeenCalledWith('dap-godot-1', 'stepIn');
    expect(stepSpy).toHaveBeenCalledWith('dap-godot-1', 'stepOut');
    expect(stepSpy).toHaveBeenCalledWith('dap-godot-1', 'continue');

    dispose();
    container.remove();
  });
});

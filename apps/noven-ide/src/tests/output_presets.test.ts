import { describe, expect, it, vi } from 'vitest';
import { createComponent } from 'solid-js';
import { render } from 'solid-js/web';
import { OutputPanel } from '../components/OutputPanel';
import {
  DAP_PRESETS,
  LSP_PRESETS,
  buildDapSessionConfig,
  buildLspSessionConfig,
  filterOutputLogs,
  parseOutputLogEntry,
} from '../utils/lspDapPresets';
import { flushPromises } from './testHelpers';

const SAMPLE_LOGS = [
  '[10:00:01] [LSP] Started rust (stdio rust-analyzer)',
  '[10:00:02] [DAP] Started godot (tcp 127.0.0.1:6006)',
  '[10:00:03] [PTY] Spawned shell session pty-1',
  '[10:00:04] [Bridge] Synced project context',
  '[10:00:05] [LockGuard] Acquired noven_ide lock for Player.gd',
  '[LSP] Godot 4 connected on 127.0.0.1:6005',
];

describe('Issue #48: LSP/DAP 1-click presets & OutputPanel filtering', () => {
  it('defines Rust, Godot 4, C/C++20, and Go presets with exact transports and TCP ports', () => {
    const lspIds = LSP_PRESETS.map((p) => p.id);
    expect(lspIds).toEqual(['rust', 'godot4', 'cpp20', 'go']);

    const rustLsp = LSP_PRESETS.find((p) => p.id === 'rust')!.config;
    expect(rustLsp.language).toBe('rust');
    expect(rustLsp.transport).toEqual({
      kind: 'stdio',
      command: 'rust-analyzer',
      args: [],
    });

    const godotLsp = LSP_PRESETS.find((p) => p.id === 'godot4')!.config;
    expect(godotLsp.language).toBe('gdscript');
    expect(godotLsp.transport).toEqual({
      kind: 'tcp',
      host: '127.0.0.1',
      port: 6005,
    });

    const cppLsp = LSP_PRESETS.find((p) => p.id === 'cpp20')!.config;
    expect(cppLsp.language).toBe('cpp');
    expect(cppLsp.transport).toEqual({
      kind: 'stdio',
      command: 'clangd',
      args: ['--background-index'],
    });

    const goLsp = LSP_PRESETS.find((p) => p.id === 'go')!.config;
    expect(goLsp.language).toBe('go');
    expect(goLsp.transport).toEqual({
      kind: 'stdio',
      command: 'gopls',
      args: [],
    });

    const dapIds = DAP_PRESETS.map((p) => p.id);
    expect(dapIds).toEqual(['godot4', 'cpp20', 'go']);

    const godotDap = DAP_PRESETS.find((p) => p.id === 'godot4')!.config;
    expect(godotDap.adapter).toBe('godot');
    expect(godotDap.transport).toEqual({
      kind: 'tcp',
      host: '127.0.0.1',
      port: 6006,
    });

    const cppDap = DAP_PRESETS.find((p) => p.id === 'cpp20')!.config;
    expect(cppDap.adapter).toBe('lldb');
    expect(cppDap.transport).toEqual({
      kind: 'stdio',
      command: 'lldb-dap',
      args: [],
    });

    const goDap = DAP_PRESETS.find((p) => p.id === 'go')!.config;
    expect(goDap.adapter).toBe('go');
    expect(goDap.transport).toEqual({
      kind: 'stdio',
      command: 'dlv',
      args: ['dap'],
    });
  });

  it('builds workspace-scoped LSP/DAP configs without mutating preset definitions', () => {
    const rustPreset = LSP_PRESETS.find((p) => p.id === 'rust')!;
    const cppDapPreset = DAP_PRESETS.find((p) => p.id === 'cpp20')!;

    const lspCfg = buildLspSessionConfig(rustPreset, 'C:/Projects/Noven');
    expect(lspCfg.root_uri).toBe('file:///C:/Projects/Noven');
    expect(lspCfg.transport.kind).toBe('stdio');
    if (lspCfg.transport.kind === 'stdio') {
      expect(lspCfg.transport.cwd).toBe('C:/Projects/Noven');
    }
    expect(rustPreset.config.root_uri).toBeUndefined();

    const dapCfg = buildDapSessionConfig(cppDapPreset, 'C:/Projects/Noven');
    expect(dapCfg.cwd).toBe('C:/Projects/Noven');
    if (dapCfg.transport.kind === 'stdio') {
      expect(dapCfg.transport.cwd).toBe('C:/Projects/Noven');
    }
    expect(cppDapPreset.config.cwd).toBeUndefined();
  });

  it('parses and filters output logs by channel and case-insensitive search query', () => {
    const untimestamped = parseOutputLogEntry('[LSP] Godot 4 connected on 127.0.0.1:6005', 0);
    expect(untimestamped.channel).toBe('lsp');
    expect(untimestamped.timestamp).toBeNull();
    expect(untimestamped.message).toBe('Godot 4 connected on 127.0.0.1:6005');

    const timestamped = parseOutputLogEntry(SAMPLE_LOGS[1], 1);
    expect(timestamped.channel).toBe('dap');
    expect(timestamped.timestamp).toBe('10:00:02');

    expect(filterOutputLogs(SAMPLE_LOGS, 'all')).toHaveLength(6);
    expect(filterOutputLogs(SAMPLE_LOGS, 'lsp')).toHaveLength(2);
    expect(filterOutputLogs(SAMPLE_LOGS, 'dap')).toHaveLength(1);
    expect(filterOutputLogs(SAMPLE_LOGS, 'pty')).toHaveLength(1);
    expect(filterOutputLogs(SAMPLE_LOGS, 'bridge')).toHaveLength(2);

    expect(filterOutputLogs(SAMPLE_LOGS, 'lsp', '6005')).toHaveLength(1);
    expect(filterOutputLogs(SAMPLE_LOGS, 'all', 'RUST-ANALYZER')).toHaveLength(1);
    expect(filterOutputLogs(SAMPLE_LOGS, 'dap', 'rust-analyzer')).toHaveLength(0);
  });

  it('renders OutputPanel with channel chips, search filter, clear button, auto-scroll toggle, and 1-click preset launchers', async () => {
    const onClear = vi.fn();
    const onStartLspPreset = vi.fn();
    const onStartDapPreset = vi.fn();

    const container = document.createElement('div');
    document.body.appendChild(container);

    const dispose = render(
      () =>
        createComponent(OutputPanel, {
          logs: SAMPLE_LOGS,
          workspacePath: 'C:/Projects/LightlessVR',
          onClear,
          onStartLspPreset,
          onStartDapPreset,
        }),
      container
    );

    expect(container.querySelectorAll('[data-testid="output-log-row"]').length).toBe(6);
    expect(container.querySelector('[data-testid="output-filter-lsp"]')?.textContent).toContain('LSP (2)');
    expect(container.querySelector('[data-testid="output-filter-dap"]')?.textContent).toContain('DAP (1)');
    expect(container.querySelector('[data-testid="output-filter-bridge"]')?.textContent).toContain('Bridge (2)');
    expect(container.querySelector('[data-testid="output-filter-pty"]')?.textContent).toContain('PTY (1)');

    // Channel filter: LSP
    (container.querySelector('[data-testid="output-filter-lsp"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(container.querySelectorAll('[data-testid="output-log-row"]').length).toBe(2);

    // Search text filter
    const searchInput = container.querySelector('[data-testid="output-search-input"]') as HTMLInputElement;
    searchInput.value = '6005';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushPromises();
    const matchedRows = container.querySelectorAll('[data-testid="output-log-row"]');
    expect(matchedRows.length).toBe(1);
    expect(matchedRows[0].textContent).toContain('127.0.0.1:6005');

    // Auto-scroll toggle
    const autoScrollBtn = container.querySelector('[data-testid="output-autoscroll-toggle"]') as HTMLButtonElement;
    expect(autoScrollBtn.getAttribute('aria-pressed')).toBe('true');
    autoScrollBtn.click();
    await flushPromises();
    expect(autoScrollBtn.getAttribute('aria-pressed')).toBe('false');

    // Clear button
    (container.querySelector('[data-testid="output-clear-btn"]') as HTMLButtonElement).click();
    expect(onClear).toHaveBeenCalledTimes(1);

    // 1-click LSP preset (Godot 4 :6005)
    (container.querySelector('[data-testid="output-lsp-preset-godot4"]') as HTMLButtonElement).click();
    expect(onStartLspPreset).toHaveBeenCalledTimes(1);
    expect(onStartLspPreset.mock.calls[0][0]).toMatchObject({
      language: 'gdscript',
      root_uri: 'file:///C:/Projects/LightlessVR',
      transport: { kind: 'tcp', host: '127.0.0.1', port: 6005 },
    });

    // 1-click DAP preset (Godot 4 :6006)
    (container.querySelector('[data-testid="output-dap-preset-godot4"]') as HTMLButtonElement).click();
    expect(onStartDapPreset).toHaveBeenCalledTimes(1);
    expect(onStartDapPreset.mock.calls[0][0]).toMatchObject({
      adapter: 'godot',
      cwd: 'C:/Projects/LightlessVR',
      transport: { kind: 'tcp', host: '127.0.0.1', port: 6006 },
    });

    dispose();
    container.remove();
  });

  it('supports internal Clear fallback when onClear callback is not supplied', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const dispose = render(
      () => createComponent(OutputPanel, { logs: SAMPLE_LOGS }),
      container
    );

    expect(container.querySelectorAll('[data-testid="output-log-row"]').length).toBe(6);
    (container.querySelector('[data-testid="output-clear-btn"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(container.querySelectorAll('[data-testid="output-log-row"]').length).toBe(0);

    dispose();
    container.remove();
  });
});

import { type Component, For, Show, createMemo, createSignal } from 'solid-js';
import ArrowDownToLine from 'lucide-solid/icons/arrow-down-to-line';
import ArrowRightFromLine from 'lucide-solid/icons/arrow-right-from-line';
import ArrowUpFromLine from 'lucide-solid/icons/arrow-up-from-line';
import Bug from 'lucide-solid/icons/bug';
import CircleDot from 'lucide-solid/icons/circle-dot';
import Play from 'lucide-solid/icons/play';
import Square from 'lucide-solid/icons/square';
import Trash2 from 'lucide-solid/icons/trash-2';
import { editorStore } from '../stores/editorStore';
import { ideStore } from '../stores/ideStore';
import type { DapSessionConfig } from '../types/ide';

type AdapterPresetId = 'godot' | 'netcoredbg' | 'lldb-dap' | 'dlv';

const ADAPTER_PRESETS: Array<{ id: AdapterPresetId; label: string; config: DapSessionConfig }> = [
  {
    id: 'godot',
    label: 'Godot DAP (:6006)',
    config: {
      name: 'Godot 4 DAP',
      adapter: 'godot',
      transport: { kind: 'tcp', host: '127.0.0.1', port: 6006 },
    },
  },
  {
    id: 'netcoredbg',
    label: 'C# (netcoredbg)',
    config: {
      name: '.NET / Godot C#',
      adapter: 'coreclr',
      transport: { kind: 'stdio', command: 'netcoredbg', args: ['--interpreter=vscode'] },
    },
  },
  {
    id: 'lldb-dap',
    label: 'C/C++ (lldb-dap)',
    config: {
      name: 'Native C++',
      adapter: 'lldb',
      transport: { kind: 'stdio', command: 'lldb-dap', args: [] },
    },
  },
  {
    id: 'dlv',
    label: 'Go (dlv dap)',
    config: {
      name: 'Go Service',
      adapter: 'go',
      transport: { kind: 'stdio', command: 'dlv', args: ['dap'] },
    },
  },
];

function shortFileName(path: string): string {
  const norm = path.replace(/\\/g, '/');
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(idx + 1) : path;
}

export const DebugPanel: Component = () => {
  const [preset, setPreset] = createSignal<AdapterPresetId>('godot');

  const state = createMemo(() => ideStore.dapState());
  const isActive = createMemo(
    () =>
      state().status === 'starting' ||
      state().status === 'running' ||
      state().status === 'stopped'
  );
  const isStopped = createMemo(() => state().status === 'stopped');

  const flatBreakpoints = createMemo(() => {
    const map = state().breakpoints;
    return Object.values(map)
      .flat()
      .sort((a, b) => a.file_path.localeCompare(b.file_path) || a.line - b.line);
  });

  const handleStartOrContinue = () => {
    if (isStopped()) {
      void ideStore.dapStepAction('continue');
      return;
    }
    const selected = ADAPTER_PRESETS.find((p) => p.id === preset()) ?? ADAPTER_PRESETS[0];
    void ideStore.startDapSession({
      ...selected.config,
      cwd: ideStore.workspacePath(),
    });
  };

  return (
    <section class="debug-panel" data-testid="debug-panel" aria-label="Debugger Panel">
      <div class="explorer-head-row">
        <span class="explorer-ws-name" style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px' }}>
          <Bug size={13} />
          <span>Debugger</span>
        </span>
        <span
          class={`debug-status-pill debug-status-pill--${state().status}`}
          data-testid="debug-status-pill"
        >
          {state().status}
        </span>
      </div>

      <div class="debug-preset-row">
        <select
          class="debug-preset-select"
          data-testid="debug-adapter-select"
          aria-label="Debug adapter preset"
          value={preset()}
          onChange={(e) => setPreset(e.currentTarget.value as AdapterPresetId)}
        >
          <For each={ADAPTER_PRESETS}>
            {(item) => <option value={item.id}>{item.label}</option>}
          </For>
        </select>
      </div>

      <div class="debug-toolbar" role="toolbar" aria-label="Debug controls">
        <button
          type="button"
          class="debug-tool-btn"
          data-testid="debug-start-continue-btn"
          title={isStopped() ? 'Continue' : 'Start Debugging'}
          aria-label={isStopped() ? 'Continue' : 'Start Debugging'}
          onClick={handleStartOrContinue}
        >
          <Play size={13} />
        </button>

        <button
          type="button"
          class="debug-tool-btn"
          data-testid="debug-step-over-btn"
          title="Step Over"
          aria-label="Step Over"
          disabled={!isStopped()}
          onClick={() => void ideStore.dapStepAction('next')}
        >
          <ArrowRightFromLine size={13} />
        </button>

        <button
          type="button"
          class="debug-tool-btn"
          data-testid="debug-step-in-btn"
          title="Step In"
          aria-label="Step In"
          disabled={!isStopped()}
          onClick={() => void ideStore.dapStepAction('stepIn')}
        >
          <ArrowDownToLine size={13} />
        </button>

        <button
          type="button"
          class="debug-tool-btn"
          data-testid="debug-step-out-btn"
          title="Step Out"
          aria-label="Step Out"
          disabled={!isStopped()}
          onClick={() => void ideStore.dapStepAction('stepOut')}
        >
          <ArrowUpFromLine size={13} />
        </button>

        <button
          type="button"
          class="debug-tool-btn debug-tool-btn--stop"
          data-testid="debug-stop-btn"
          title="Stop Session"
          aria-label="Stop Session"
          disabled={!isActive()}
          onClick={() => void ideStore.stopDapSession()}
        >
          <Square size={12} />
        </button>
      </div>

      <Show when={state().stop_reason}>
        <div class="debug-stop-banner" data-testid="debug-stop-reason">
          Paused: {state().stop_reason}
          {state().active_thread_id !== null && state().active_thread_id !== undefined
            ? ` (thread ${state().active_thread_id})`
            : ''}
        </div>
      </Show>

      <div class="explorer-tree-scroll">
        {/* Breakpoints */}
        <div class="sidebar-group-title">Breakpoints ({flatBreakpoints().length})</div>
        <Show
          when={flatBreakpoints().length > 0}
          fallback={<div class="explorer-empty">No breakpoints set. Click editor gutter.</div>}
        >
          <For each={flatBreakpoints()}>
            {(bp) => (
              <div class="debug-row" data-testid="debug-breakpoint-row">
                <button
                  type="button"
                  class="debug-row-jump"
                  onClick={() => void editorStore.jumpToLine(bp.file_path, bp.line, 1)}
                >
                  <CircleDot
                    size={12}
                    class={bp.verified ? 'debug-bp-icon--verified' : 'debug-bp-icon--unverified'}
                  />
                  <span class="debug-row-title">{shortFileName(bp.file_path)}</span>
                  <span class="debug-row-meta">:{bp.line}</span>
                </button>
                <button
                  type="button"
                  class="debug-row-remove"
                  aria-label={`Remove breakpoint ${shortFileName(bp.file_path)}:${bp.line}`}
                  onClick={() => void ideStore.toggleBreakpoint(bp.file_path, bp.line)}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            )}
          </For>
        </Show>

        {/* Call Stack */}
        <div class="sidebar-group-title">Call Stack ({state().call_stack.length})</div>
        <Show
          when={state().call_stack.length > 0}
          fallback={<div class="explorer-empty">Not paused on a frame.</div>}
        >
          <For each={state().call_stack}>
            {(frame) => (
              <button
                type="button"
                class="debug-stack-row"
                data-testid="debug-stack-row"
                onClick={() => {
                  if (frame.file_path) {
                    void editorStore.jumpToLine(frame.file_path, frame.line, frame.column);
                  }
                }}
              >
                <span class="debug-row-title">{frame.name}</span>
                <span class="debug-row-meta">
                  {frame.file_path ? `${shortFileName(frame.file_path)}:` : ''}
                  {frame.line}:{frame.column}
                </span>
              </button>
            )}
          </For>
        </Show>

        {/* Variables */}
        <div class="sidebar-group-title">Variables ({state().variables.length})</div>
        <Show
          when={state().variables.length > 0}
          fallback={<div class="explorer-empty">No locals available.</div>}
        >
          <For each={state().variables}>
            {(variable) => (
              <div class="debug-var-row" data-testid="debug-variable-row">
                <span class="debug-var-name">{variable.name}</span>
                <span class="debug-var-sep">=</span>
                <span class="debug-var-value" title={variable.var_type ?? undefined}>
                  {variable.value}
                </span>
              </div>
            )}
          </For>
        </Show>

        {/* Recent Output */}
        <Show when={ideStore.dapOutputs().length > 0}>
          <div class="sidebar-group-title">Debug Output</div>
          <div class="debug-output-box" data-testid="debug-output-box">
            <For each={ideStore.dapOutputs().slice(-8)}>
              {(entry) => (
                <div class={`debug-output-line debug-output-line--${entry.category}`}>
                  {entry.output.trimEnd()}
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>
    </section>
  );
};

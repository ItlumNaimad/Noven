import {
  type Component,
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
} from 'solid-js';
import AlertTriangle from 'lucide-solid/icons/triangle-alert';
import GitBranch from 'lucide-solid/icons/git-branch';
import RotateCcw from 'lucide-solid/icons/rotate-ccw';
import ScrollText from 'lucide-solid/icons/scroll-text';
import TerminalIcon from 'lucide-solid/icons/square-terminal';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { THEMES, themeManager } from '@noven/ui-tokens';
import { ideApi, isTauriRuntime } from '../services/ideApi';
import { editorStore } from '../stores/editorStore';
import { ideStore } from '../stores/ideStore';
import type { BottomPanelTab } from '../types/ide';
import { OutputPanel } from './OutputPanel';
import { ProblemsPanel } from './ProblemsPanel';

export const TerminalPanel: Component = () => {
  let xtermHostRef: HTMLDivElement | undefined;
  let termInstance: Terminal | undefined;
  let fitAddon: FitAddon | undefined;
  let resizeObserver: ResizeObserver | undefined;
  let activePtyId: string | null = null;
  let lastSpawnedWorkspacePath: string | null = null;

  const resolveTerminalFontFamily = (raw: string | undefined): string => {
    const trimmed = raw?.trim();
    if (!trimmed || trimmed === 'monospace') return 'monospace';
    if (trimmed.includes(',') || trimmed.includes('var(')) return trimmed;
    const quoted = trimmed.includes(' ') ? `'${trimmed}'` : trimmed;
    return trimmed === 'JetBrains Mono'
      ? `${quoted}, monospace`
      : `${quoted}, 'JetBrains Mono', monospace`;
  };

  const [useDomFallback, setUseDomFallback] = createSignal(false);
  const [fallbackLines, setFallbackLines] = createSignal<string[]>([
    '~/workspace $ Noven IDE Terminal ready (pwsh)',
  ]);
  const [fallbackInput, setFallbackInput] = createSignal('');
  const [ptyReady, setPtyReady] = createSignal(false);

  const problemsCount = createMemo(
    () =>
      ideStore.diagnosticCounts().total +
      ideStore.todoItems().length +
      ideStore.conflicts().length
  );

  const buildXtermTheme = () => {
    const activeThemeId = ideStore.activeTheme();
    const isLight = THEMES[activeThemeId]?.type === 'light' || activeThemeId === 'light';
    const ansi = themeManager.getActiveTerminalAnsi();
    if (isLight) {
      return {
        background: '#f8fafc',
        foreground: '#0f172a',
        cursor: '#6366f1',
        selectionBackground: 'rgba(99, 102, 241, 0.22)',
        black: ansi?.black ?? '#0f172a',
        red: ansi?.red ?? '#b91c1c',
        green: ansi?.green ?? '#15803d',
        yellow: ansi?.yellow ?? '#b45309',
        blue: ansi?.blue ?? '#4338ca',
        magenta: ansi?.magenta ?? '#7e22ce',
        cyan: ansi?.cyan ?? '#0e7490',
        white: ansi?.white ?? '#334155',
      };
    }
    return {
      background: '#0d0d12',
      foreground: '#e4e1e6',
      cursor: '#6366f1',
      selectionBackground: 'rgba(99, 102, 241, 0.3)',
      black: ansi?.black ?? '#131316',
      red: ansi?.red ?? '#ef4444',
      green: ansi?.green ?? '#34d399',
      yellow: ansi?.yellow ?? '#f59e0b',
      blue: ansi?.blue ?? '#6366f1',
      magenta: ansi?.magenta ?? '#a855f7',
      cyan: ansi?.cyan ?? '#22d3ee',
      white: ansi?.white ?? '#e4e1e6',
    };
  };

  const spawnPtySession = async () => {
    const cwd = ideStore.workspacePath();
    lastSpawnedWorkspacePath = cwd ?? null;
    const cols = termInstance?.cols || 100;
    const rows = termInstance?.rows || 24;

    if (activePtyId) {
      await ideApi.ptyKill(activePtyId).catch(() => undefined);
      activePtyId = null;
    }

    try {
      const sid = await ideApi.ptySpawn(cwd, cols, rows, (ev) => {
        if (termInstance) {
          termInstance.write(ev.data);
        } else {
          setFallbackLines((prev) => [...prev, ev.data].slice(-200));
        }
      });
      activePtyId = sid;
      setPtyReady(true);
      ideStore.appendOutputLog(`[PTY] Spawned shell session ${sid}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      ideStore.appendOutputLog(`[PTY] Spawn fallback: ${msg}`);
      if (termInstance) {
        termInstance.writeln(`\r\n\x1b[33m[PTY offline: ${msg}]\x1b[0m`);
      } else {
        setFallbackLines((prev) => [...prev, `[PTY offline: ${msg}]`]);
      }
    }
  };

  onMount(() => {
    const canMountXterm =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      typeof ResizeObserver !== 'undefined' &&
      Boolean(xtermHostRef);

    if (!canMountXterm) {
      setUseDomFallback(true);
      if (isTauriRuntime()) {
        void spawnPtySession();
      }
      return;
    }

    try {
      termInstance = new Terminal({
        cursorBlink: ideStore.terminalCursorBlink(),
        fontSize: ideStore.terminalFontSize(),
        fontFamily: resolveTerminalFontFamily(ideStore.terminalFontFamily()),
        convertEol: true,
        theme: buildXtermTheme(),
      });
      fitAddon = new FitAddon();
      termInstance.loadAddon(fitAddon);
      termInstance.open(xtermHostRef!);
      fitAddon.fit();

      termInstance.onData((data) => {
        if (activePtyId) {
          void ideApi.ptyWrite(activePtyId, data);
        }
      });

      resizeObserver = new ResizeObserver(() => {
        try {
          fitAddon?.fit();
          if (termInstance && activePtyId) {
            void ideApi.ptyResize(activePtyId, termInstance.cols, termInstance.rows);
          }
        } catch {
          // Ignore resize errors when container is hidden
        }
      });
      resizeObserver.observe(xtermHostRef!);

      void spawnPtySession();
    } catch {
      termInstance?.dispose();
      termInstance = undefined;
      setUseDomFallback(true);
    }
  });

  createEffect(() => {
    // Re-apply xterm ANSI theme when activeTheme changes
    ideStore.activeTheme();
    if (termInstance) {
      try {
        termInstance.options.theme = buildXtermTheme();
      } catch {
        // ignore
      }
    }
  });

  createEffect(() => {
    // Sync terminal typography and cursor options reactively
    const fontFamily = resolveTerminalFontFamily(ideStore.terminalFontFamily());
    const fontSize = ideStore.terminalFontSize();
    const cursorBlink = ideStore.terminalCursorBlink();
    if (termInstance) {
      try {
        termInstance.options.fontFamily = fontFamily;
        termInstance.options.fontSize = fontSize;
        termInstance.options.cursorBlink = cursorBlink;
        fitAddon?.fit();
        if (activePtyId) {
          void ideApi.ptyResize(activePtyId, termInstance.cols, termInstance.rows);
        }
      } catch {
        // Ignore fit/resize errors when container is hidden
      }
    }
  });

  createEffect(() => {
    // Respawn PTY cleanly when active workspace changes after initial spawn
    const nextWorkspace = ideStore.workspacePath();
    if (
      lastSpawnedWorkspacePath !== null &&
      nextWorkspace &&
      nextWorkspace !== lastSpawnedWorkspacePath &&
      activePtyId
    ) {
      const msg = `[PTY] Workspace changed to ${nextWorkspace}`;
      ideStore.appendOutputLog(msg);
      if (termInstance) {
        termInstance.writeln(`\r\n\x1b[36m${msg}\x1b[0m`);
      } else {
        setFallbackLines((prev) => [...prev, msg].slice(-200));
      }
      void spawnPtySession();
    }
  });

  onCleanup(() => {
    resizeObserver?.disconnect();
    resizeObserver = undefined;
    if (activePtyId) {
      void ideApi.ptyKill(activePtyId).catch(() => undefined);
      activePtyId = null;
    }
    termInstance?.dispose();
    termInstance = undefined;
  });

  const handleFallbackCommand = async (e: Event) => {
    e.preventDefault();
    const cmd = fallbackInput().trim();
    if (!cmd) return;
    setFallbackLines((prev) => [...prev, `$ ${cmd}`]);
    setFallbackInput('');
    if (activePtyId) {
      await ideApi.ptyWrite(activePtyId, `${cmd}\r`);
    } else {
      setFallbackLines((prev) => [
        ...prev,
        `[standalone] PTY unavailable outside Tauri runtime (${cmd})`,
      ]);
    }
  };

  const tabs: Array<{ id: BottomPanelTab; label: string }> = [
    { id: 'terminal', label: 'Terminal' },
    { id: 'problems', label: 'Problems' },
    { id: 'output', label: 'Output' },
    { id: 'git', label: 'Git' },
  ];

  return (
    <section class="bottom-panel" data-testid="bottom-panel" aria-label="Bottom Workspace Panel">
      <header class="bottom-panel-header">
        <div class="bottom-panel-tabs" role="tablist">
          <For each={tabs}>
            {(tab) => {
              const isActive = () => ideStore.bottomTab() === tab.id;
              return (
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive()}
                  data-testid={`bottom-tab-${tab.id}`}
                  class="bottom-tab-btn"
                  classList={{ 'is-active': isActive() }}
                  onClick={() => ideStore.setBottomTab(tab.id)}
                >
                  <Show when={tab.id === 'terminal'}>
                    <TerminalIcon size={12} />
                  </Show>
                  <Show when={tab.id === 'problems'}>
                    <AlertTriangle size={12} />
                  </Show>
                  <Show when={tab.id === 'output'}>
                    <ScrollText size={12} />
                  </Show>
                  <Show when={tab.id === 'git'}>
                    <GitBranch size={12} />
                  </Show>
                  <span>
                    {tab.id === 'problems' ? `Problems (${problemsCount()})` : tab.label}
                  </span>
                </button>
              );
            }}
          </For>
        </div>

        <div class="bottom-panel-meta">
          <span class="bottom-panel-shell-label">
            pwsh • {ideStore.workspaceName()}
            {ptyReady() ? ' • PTY' : ''}
          </span>
          <Show when={ideStore.bottomTab() === 'terminal'}>
            <button
              type="button"
              class="bottom-panel-action"
              onClick={() => void spawnPtySession()}
              title="Restart PTY Shell"
            >
              <RotateCcw size={12} />
            </button>
          </Show>
        </div>
      </header>

      <div class="bottom-panel-body">
        <div
          class="bottom-pane bottom-pane--terminal"
          style={{ display: ideStore.bottomTab() === 'terminal' ? 'flex' : 'none' }}
        >
          <Show
            when={!useDomFallback()}
            fallback={
              <div
                class="terminal-dom-fallback"
                data-testid="terminal-dom-fallback"
                style={{
                  'font-family': resolveTerminalFontFamily(ideStore.terminalFontFamily()),
                  'font-size': `${ideStore.terminalFontSize()}px`,
                }}
              >
                <div
                  class="terminal-dom-output"
                  style={{
                    'font-family': resolveTerminalFontFamily(ideStore.terminalFontFamily()),
                    'font-size': `${ideStore.terminalFontSize()}px`,
                  }}
                >
                  <For each={fallbackLines()}>
                    {(line) => <div class="terminal-dom-line">{line}</div>}
                  </For>
                </div>
                <form class="terminal-dom-input-row" onSubmit={(e) => void handleFallbackCommand(e)}>
                  <span class="terminal-prompt">$</span>
                  <input
                    type="text"
                    class="terminal-dom-input"
                    value={fallbackInput()}
                    onInput={(e) => setFallbackInput(e.currentTarget.value)}
                    placeholder="Enter shell command (pwsh)..."
                    aria-label="Terminal command input"
                  />
                </form>
              </div>
            }
          >
            <div ref={xtermHostRef} class="xterm-host" data-testid="xterm-host" />
          </Show>
        </div>

        <Show when={ideStore.bottomTab() === 'problems'}>
          <ProblemsPanel />
        </Show>

        <Show when={ideStore.bottomTab() === 'output'}>
          <OutputPanel
            onStartLspPreset={(cfg) => void ideStore.startLspSession(cfg)}
            onStartDapPreset={(cfg) => void ideStore.startDapSession(cfg)}
          />
        </Show>

        <Show when={ideStore.bottomTab() === 'git'}>
          <div class="bottom-pane bottom-pane--scroll" data-testid="git-panel">
            <div class="git-summary-row">
              <GitBranch size={13} />
              <span>
                Branch: <strong>{ideStore.gitStatus()?.branch ?? 'detached / none'}</strong>
              </span>
              <span class="git-counts">
                {ideStore.gitStatus()?.modified_files.length ?? 0} modified •{' '}
                {ideStore.gitStatus()?.untracked_files.length ?? 0} untracked
              </span>
            </div>

            <For each={ideStore.conflicts()}>
              {(conflict) => (
                <div class="git-file-row">
                  <span class="git-badge git-badge--conflict">C</span>
                  <span class="git-file-path">{conflict.resource_path ?? conflict.endpoint}</span>
                  <button
                    type="button"
                    class="hud-mini-btn"
                    onClick={() => editorStore.openConflictTab(conflict)}
                  >
                    Open 3-Way Diff
                  </button>
                </div>
              )}
            </For>

            <For each={ideStore.gitStatus()?.modified_files ?? []}>
              {(file) => (
                <div class="git-file-row">
                  <span class="git-badge git-badge--mod">M</span>
                  <span class="git-file-path">{file}</span>
                </div>
              )}
            </For>

            <For each={ideStore.gitStatus()?.untracked_files ?? []}>
              {(file) => (
                <div class="git-file-row">
                  <span class="git-badge git-badge--untracked">U</span>
                  <span class="git-file-path">{file}</span>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>
    </section>
  );
};

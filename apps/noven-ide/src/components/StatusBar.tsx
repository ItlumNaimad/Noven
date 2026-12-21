import { type Component, Show, createMemo } from 'solid-js';
import AlertCircle from 'lucide-solid/icons/circle-alert';
import AlertTriangle from 'lucide-solid/icons/triangle-alert';
import Atom from 'lucide-solid/icons/atom';
import CheckCircle2 from 'lucide-solid/icons/circle-check';
import Clock from 'lucide-solid/icons/clock';
import Cpu from 'lucide-solid/icons/cpu';
import Flame from 'lucide-solid/icons/flame';
import GitBranch from 'lucide-solid/icons/git-branch';
import Lock from 'lucide-solid/icons/lock';
import Palette from 'lucide-solid/icons/palette';
import RefreshCw from 'lucide-solid/icons/refresh-cw';
import { ideStore } from '../stores/ideStore';
import { editorStore } from '../stores/editorStore';
import { formatSyncPill } from './TitleBar';

function formatPomodoro(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const StatusBar: Component = () => {
  const syncView = createMemo(() => formatSyncPill(ideStore.syncState()));
  const activeTab = createMemo(() => editorStore.activeTab());
  const git = createMemo(() => ideStore.gitStatus());
  const activePreview = createMemo(() => editorStore.nvtPreview());
  const sprint = createMemo(() => ideStore.projectContext()?.active_sprint ?? null);
  const diagCounts = createMemo(() => ideStore.diagnosticCounts());

  return (
    <footer class="ide-statusbar" data-testid="ide-statusbar">
      <div class="statusbar-group">
        <span class="statusbar-mode-tag">
          <Cpu size={11} />
          <span>{ideStore.mode() === 'lite' ? 'NOVEN LITE (CM6 • 0 LSP)' : 'FULL IDE'}</span>
        </span>

        <button
          type="button"
          class="statusbar-sync-pill"
          classList={{
            'is-online': syncView().variant === 'online',
            'is-warn': syncView().variant === 'warn',
            'is-conflict': syncView().variant === 'conflict',
          }}
          data-testid="sync-pill-statusbar"
          title={syncView().title}
          onClick={() => {
            if (ideStore.syncState().status !== 'online') {
              void ideStore.startAppAndFlush();
            } else {
              void ideStore.refreshContext();
            }
          }}
        >
          <Show when={syncView().variant === 'online'}>
            <CheckCircle2 size={11} />
          </Show>
          <Show when={syncView().variant === 'warn'}>
            <RefreshCw size={11} />
          </Show>
          <Show when={syncView().variant === 'conflict'}>
            <AlertTriangle size={11} />
          </Show>
          <span>{syncView().label}</span>
        </button>

        <Show when={git()?.is_repo && git()?.branch}>
          <span class="statusbar-item" title="Current Git branch">
            <GitBranch size={11} />
            <span>git: {git()!.branch}</span>
          </span>
        </Show>

        <Show when={activeTab()?.lockedBy}>
          {(lock) => (
            <span class="statusbar-lock-pill" title={`Locked by ${lock().locked_by}`}>
              <Lock size={11} />
              <span>Soft-Readonly ({lock().locked_by})</span>
            </span>
          )}
        </Show>

        <button
          type="button"
          class="statusbar-item statusbar-btn statusbar-diagnostics"
          classList={{
            'is-error': diagCounts().error > 0,
            'is-warning': diagCounts().error === 0 && diagCounts().warning > 0,
          }}
          data-testid="statusbar-diagnostics"
          onClick={() => {
            if (ideStore.mode() === 'full') {
              ideStore.setBottomTab('problems');
            }
          }}
          title="Open Problems / Diagnostics panel"
        >
          <AlertCircle size={11} />
          <span>{diagCounts().error}</span>
          <AlertTriangle size={11} />
          <span>{diagCounts().warning}</span>
          <Show when={diagCounts().info > 0}>
            <span class="statusbar-diag-info">{diagCounts().info} info</span>
          </Show>
        </button>

        <Show when={ideStore.todoItems().length > 0}>
          <button
            type="button"
            class="statusbar-item statusbar-btn"
            onClick={() => {
              if (ideStore.mode() === 'full') {
                ideStore.setBottomTab('problems');
              }
            }}
            title="TODO(@noven) annotations detected in workspace"
          >
            <AlertTriangle size={11} />
            <span>{ideStore.todoItems().length} TODO(@noven)</span>
          </button>
        </Show>
      </div>

      <div class="statusbar-group">
        <Show when={ideStore.selectedAtomId()}>
          {(atomId) => (
            <span class="statusbar-item statusbar-atom-pill">
              <Atom size={11} />
              <span>Atom #{atomId()}</span>
            </span>
          )}
        </Show>

        <Show when={sprint() || ideStore.mode() === 'full'}>
          <button
            type="button"
            class="statusbar-item statusbar-btn"
            onClick={() => ideStore.togglePomodoro()}
            title="Click to start/pause Iskra Pomodoro timer"
          >
            <Show when={ideStore.pomodoroRunning()} fallback={<Clock size={11} />}>
              <Flame size={11} />
            </Show>
            <span>Iskra {formatPomodoro(ideStore.pomodoroSeconds())}</span>
          </button>
        </Show>

        <Show when={activePreview() && activeTab()?.format === 'nvt'}>
          <span class="statusbar-item statusbar-jit">
            JIT: {activePreview()!.parse_ms.toFixed(2)} ms
          </span>
        </Show>

        <Show when={activeTab()}>
          {(tab) => (
            <span class="statusbar-item">
              <span>{tab().language ?? tab().format}</span>
              <span>• UTF-8</span>
            </span>
          )}
        </Show>

        <span class="statusbar-item">
          <Palette size={11} />
          <span>{ideStore.activeTheme()}</span>
        </span>
      </div>
    </footer>
  );
};

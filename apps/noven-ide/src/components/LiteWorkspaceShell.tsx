import { type Component, For, Show, createMemo, createSignal } from 'solid-js';
import ArrowLeft from 'lucide-solid/icons/arrow-left';
import Code2 from 'lucide-solid/icons/code-xml';
import Columns2 from 'lucide-solid/icons/columns-2';
import Cpu from 'lucide-solid/icons/cpu';
import Eye from 'lucide-solid/icons/eye';
import FileText from 'lucide-solid/icons/file-text';
import Lock from 'lucide-solid/icons/lock';
import Maximize2 from 'lucide-solid/icons/maximize-2';
import Plus from 'lucide-solid/icons/plus';
import ShieldCheck from 'lucide-solid/icons/shield-check';
import Unlock from 'lucide-solid/icons/lock-open';
import X from 'lucide-solid/icons/x';
import { NovenEditor, detectLiteFormat } from '@noven/editor';
import type { LiteTab, LockEntry, ViewSplitMode } from '../types/ide';

export interface LiteWorkspaceShellProps {
  tabs: LiteTab[];
  activeTabId: string;
  activeWorkspaceName: string;
  activeLocks: LockEntry[];
  onSelectTab: (tabId: string) => void;
  onAddTab: () => void;
  onCloseTab: (tabId: string) => void;
  onUpdateTabContent: (tabId: string, content: string) => void;
  onBackToWelcome: () => void;
  onExpandToFullIde: () => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function computeAstTelemetry(content: string, format: string) {
  const lines = content.split(/\r?\n/);
  let headings = 0;
  let tasks = 0;
  let directives = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^#{1,6}\s+/.test(trimmed)) headings += 1;
    if (/^\+\[[ x~/]\]/.test(trimmed) || /@task\{[^}]+\}/.test(trimmed)) tasks += 1;
    if (/^(kanban|burndown|velocity|calendar|progress_bar|box|note|warn|tip|error)\{/.test(trimmed)) {
      directives += 1;
    }
  }

  return {
    lines: lines.length,
    chars: content.length,
    headings,
    tasks,
    directives,
    estimatedNodes: format === 'nvt' ? Math.max(1, headings + tasks + directives + lines.filter((l) => l.trim()).length) : lines.length,
  };
}

function renderLitePreviewHtml(content: string, format: string): string {
  if (format === 'json') {
    try {
      const formatted = content.trim() ? JSON.stringify(JSON.parse(content), null, 2) : '{}';
      return `<pre><code>${escapeHtml(formatted)}</code></pre>`;
    } catch {
      return `<pre><code>${escapeHtml(content)}</code></pre>`;
    }
  }

  if (format === 'txt') {
    return `<pre>${escapeHtml(content)}</pre>`;
  }

  const lines = content.split(/\r?\n/);
  return lines
    .map((line) => {
      const t = line.trim();
      if (!t) return '';
      const h = t.match(/^(#{1,3})\s+(.+)$/);
      if (h) {
        return `<h${h[1].length}>${escapeHtml(h[2])}</h${h[1].length}>`;
      }
      if (/^\+\[[ x~/]\]\s+/.test(t)) {
        const checked = t.startsWith('+[x]') ? 'checked' : '';
        const text = t.replace(/^\+\[[ x~/]\]\s+/, '');
        return `<p><input type="checkbox" disabled ${checked} /> ${escapeHtml(text)}</p>`;
      }
      return `<p>${escapeHtml(line)}</p>`;
    })
    .filter(Boolean)
    .join('\n');
}

export const LiteWorkspaceShell: Component<LiteWorkspaceShellProps> = (props) => {
  const [viewMode, setViewMode] = createSignal<ViewSplitMode>('split');
  const [forceUnlockedIds, setForceUnlockedIds] = createSignal<Record<string, boolean>>({});
  const [simulatedLockActor, setSimulatedLockActor] = createSignal<string | null>(null);

  const activeTab = createMemo(
    () => props.tabs.find((t) => t.id === props.activeTabId) ?? props.tabs[0]
  );

  const activeFormat = createMemo(() => {
    const tab = activeTab();
    if (!tab) return 'nvt' as const;
    return tab.format ?? detectLiteFormat(tab.path, tab.content);
  });

  const matchingLock = createMemo<LockEntry | null>(() => {
    const tab = activeTab();
    if (!tab) return null;
    if (simulatedLockActor()) {
      return {
        resource: tab.path,
        locked_by: simulatedLockActor()!,
        created_at: new Date().toISOString(),
        until: '2099-01-01T00:00:00Z',
      };
    }
    const normPath = tab.path.replace(/\\/g, '/').toLowerCase();
    return (
      props.activeLocks.find((lock) => {
        const res = lock.resource.replace(/\\/g, '/').toLowerCase();
        return normPath.includes(res) || res.includes(normPath);
      }) ?? null
    );
  });

  const isSoftReadOnly = createMemo(() => {
    const tab = activeTab();
    const lock = matchingLock();
    if (!tab || !lock) return false;
    return !forceUnlockedIds()[tab.id];
  });

  const telemetry = createMemo(() => {
    const tab = activeTab();
    return computeAstTelemetry(tab?.content ?? '', activeFormat());
  });

  const previewHtml = createMemo(() => {
    const tab = activeTab();
    return renderLitePreviewHtml(tab?.content ?? '', activeFormat());
  });

  const toggleSoftReadonlyOverride = () => {
    const tab = activeTab();
    if (!tab) return;
    const lock = matchingLock();
    if (!lock) {
      // Allow toggling a simulated agent lock guard when no disk lock is active
      setSimulatedLockActor('kimi');
      setForceUnlockedIds((prev) => ({ ...prev, [tab.id]: false }));
      return;
    }
    if (forceUnlockedIds()[tab.id]) {
      setSimulatedLockActor(null);
      setForceUnlockedIds((prev) => ({ ...prev, [tab.id]: false }));
    } else {
      setForceUnlockedIds((prev) => ({ ...prev, [tab.id]: true }));
    }
  };

  return (
    <div class="lite-shell" data-testid="lite-workspace-shell">
      <header class="lite-topbar">
        <div class="lite-topbar-left">
          <button
            type="button"
            class="lite-icon-btn"
            data-testid="back-to-catalyst"
            onClick={() => props.onBackToWelcome()}
            title="Back to Catalyst Welcome"
          >
            <ArrowLeft size={14} />
            <span>Catalyst</span>
          </button>

          <div class="lite-tabs" role="tablist" aria-label="Open Lite tabs">
            <For each={props.tabs}>
              {(tab) => {
                const isActive = () => tab.id === activeTab()?.id;
                return (
                  <div
                    role="tab"
                    aria-selected={isActive()}
                    data-testid={`lite-tab-${tab.id}`}
                    class={`lite-tab ${isActive() ? 'is-active' : ''}`}
                    onClick={() => props.onSelectTab(tab.id)}
                  >
                    <FileText size={13} />
                    <span class="lite-tab-title">
                      {tab.title}
                      {tab.dirty ? ' *' : ''}
                    </span>
                    <span class="lite-tab-format">{tab.format}</span>
                    <Show when={props.tabs.length > 1}>
                      <button
                        type="button"
                        class="lite-tab-close"
                        data-testid={`close-tab-${tab.id}`}
                        aria-label={`Close ${tab.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onCloseTab(tab.id);
                        }}
                      >
                        <X size={12} />
                      </button>
                    </Show>
                  </div>
                );
              }}
            </For>

            <button
              type="button"
              class="lite-icon-btn"
              data-testid="add-lite-tab"
              onClick={() => props.onAddTab()}
              title="New Lite Tab"
              aria-label="New Lite Tab"
            >
              <Plus size={14} />
            </button>
          </div>
        </div>

        <div class="lite-topbar-right">
          <div class="view-switcher" role="group" aria-label="Editor layout mode">
            <button
              type="button"
              data-testid="view-mode-code"
              class={`view-switch-btn ${viewMode() === 'code' ? 'is-active' : ''}`}
              onClick={() => setViewMode('code')}
            >
              <Code2 size={13} />
              <span>Code</span>
            </button>
            <button
              type="button"
              data-testid="view-mode-split"
              class={`view-switch-btn ${viewMode() === 'split' ? 'is-active' : ''}`}
              onClick={() => setViewMode('split')}
            >
              <Columns2 size={13} />
              <span>Split</span>
            </button>
            <button
              type="button"
              data-testid="view-mode-preview"
              class={`view-switch-btn ${viewMode() === 'preview' ? 'is-active' : ''}`}
              onClick={() => setViewMode('preview')}
            >
              <Eye size={13} />
              <span>Preview</span>
            </button>
          </div>

          <button
            type="button"
            class="lite-expand-btn"
            data-testid="expand-to-full-ide"
            onClick={() => props.onExpandToFullIde()}
          >
            <Maximize2 size={13} />
            <span>Expand to Full IDE</span>
          </button>
        </div>
      </header>

      <div class="lite-workspace">
        <Show when={viewMode() !== 'preview' && activeTab()}>
          <div class="lite-editor-pane" data-testid="lite-editor-pane">
            <NovenEditor
              value={activeTab()!.content}
              format={activeFormat()}
              readOnly={isSoftReadOnly()}
              wordWrap={true}
              lineNumbers={true}
              placeholder="Write NovumText (.nvt), Markdown, or JSON..."
              onChange={(nextValue) => {
                const current = activeTab();
                if (current) {
                  props.onUpdateTabContent(current.id, nextValue);
                }
              }}
            />
          </div>
        </Show>

        <Show when={viewMode() !== 'code'}>
          <div
            class="lite-preview-pane"
            data-testid="lite-preview-pane"
            innerHTML={previewHtml()}
          />
        </Show>
      </div>

      <footer class="lite-statusbar" data-testid="lite-telemetry-bar">
        <div class="statusbar-group">
          <span class="statusbar-item">
            <Cpu size={12} />
            <span>{props.activeWorkspaceName} • 0 LSP (Zen Lite)</span>
          </span>
          <span class="statusbar-item" data-testid="ast-telemetry-metrics">
            <span>
              AST {telemetry().estimatedNodes} nodes • {telemetry().headings}H • {telemetry().tasks}T •{' '}
              {telemetry().directives}D • {telemetry().lines}L
            </span>
          </span>
        </div>

        <div class="statusbar-group">
          <button
            type="button"
            data-testid="soft-readonly-badge"
            class={`lock-badge-btn ${isSoftReadOnly() ? 'lock-badge-btn--locked' : ''}`}
            onClick={toggleSoftReadonlyOverride}
            title={
              isSoftReadOnly()
                ? 'Locked by AI agent — click to Force Unlock'
                : 'Unlocked — click to toggle Soft-Readonly guard'
            }
          >
            <Show
              when={isSoftReadOnly()}
              fallback={
                <>
                  <Show when={matchingLock()} fallback={<ShieldCheck size={12} />}>
                    <Unlock size={12} />
                  </Show>
                  <span>{matchingLock() ? 'Force Unlocked' : 'Unlocked'}</span>
                </>
              }
            >
              <Lock size={12} />
              <span>Soft-Readonly ({matchingLock()?.locked_by ?? 'agent'})</span>
            </Show>
          </button>
        </div>
      </footer>
    </div>
  );
};

import {
  type Component,
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from 'solid-js';
import Activity from 'lucide-solid/icons/activity';
import ArrowLeft from 'lucide-solid/icons/arrow-left';
import Code2 from 'lucide-solid/icons/code-xml';
import Columns2 from 'lucide-solid/icons/columns-2';
import Cpu from 'lucide-solid/icons/cpu';
import ExternalLink from 'lucide-solid/icons/external-link';
import Eye from 'lucide-solid/icons/eye';
import FileText from 'lucide-solid/icons/file-text';
import Gem from 'lucide-solid/icons/gem';
import Lock from 'lucide-solid/icons/lock';
import Maximize2 from 'lucide-solid/icons/maximize-2';
import Plus from 'lucide-solid/icons/plus';
import Save from 'lucide-solid/icons/save';
import ShieldCheck from 'lucide-solid/icons/shield-check';
import Unlock from 'lucide-solid/icons/lock-open';
import X from 'lucide-solid/icons/x';
import {
  NovenEditor,
  createNovenTodoCodeLensExtension,
  detectLiteFormat,
} from '@noven/editor';
import { editorStore } from '../stores/editorStore';
import { ideStore } from '../stores/ideStore';
import type { LockEntry } from '../types/ide';
import { StatusBar } from './StatusBar';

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
    if (/^\+\[[ xX/~-]\]/.test(trimmed) || /@task\{[^}]+\}/.test(trimmed)) tasks += 1;
    if (
      /^(kanban|burndown|velocity|calendar|progress_bar|box|note|warn|tip|error)\{/.test(
        trimmed
      )
    ) {
      directives += 1;
    }
  }

  return {
    lines: lines.length,
    chars: content.length,
    headings,
    tasks,
    directives,
    estimatedNodes:
      format === 'nvt'
        ? Math.max(
            1,
            headings + tasks + directives + lines.filter((l) => l.trim()).length
          )
        : lines.length,
  };
}

function renderFallbackPreviewHtml(content: string, format: string): string {
  if (format === 'json') {
    try {
      const formatted = content.trim() ? JSON.stringify(JSON.parse(content), null, 2) : '{}';
      return `<pre><code>${escapeHtml(formatted)}</code></pre>`;
    } catch {
      return `<pre><code>${escapeHtml(content)}</code></pre>`;
    }
  }

  if (format === 'txt' || format === 'plaintext') {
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
      if (/^\+\[[ xX/~-]\]\s+/.test(t)) {
        const checked = /^\+\[[xX]\]/.test(t) ? 'checked' : '';
        const text = t.replace(/^\+\[[ xX/~-]\]\s+/, '');
        return `<p><input type="checkbox" disabled ${checked} /> ${escapeHtml(text)}</p>`;
      }
      return `<p>${escapeHtml(line)}</p>`;
    })
    .filter(Boolean)
    .join('\n');
}

export const LiteWorkspaceShell: Component = () => {
  const [forceUnlockedIds, setForceUnlockedIds] = createSignal<Record<string, boolean>>({});
  const [simulatedLockActor, setSimulatedLockActor] = createSignal<string | null>(null);
  const [showTelemetryDrawer, setShowTelemetryDrawer] = createSignal<boolean>(true);
  const [saving, setSaving] = createSignal(false);

  const editorTabs = createMemo(() =>
    editorStore.tabs().filter((t) => (t.kind ?? 'editor') === 'editor')
  );

  const activeTab = createMemo(() => {
    const current = editorStore.activeTab();
    if (current && (current.kind ?? 'editor') === 'editor') return current;
    return editorTabs()[0];
  });

  const activeFormat = createMemo(() => {
    const tab = activeTab();
    if (!tab) return 'nvt' as const;
    return tab.format ?? detectLiteFormat(tab.path, tab.content);
  });

  const matchingLock = createMemo<LockEntry | null>(() => {
    const tab = activeTab();
    if (!tab) return null;
    if (tab.lockedBy) return tab.lockedBy;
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
      ideStore.activeLocks().find((lock) => {
        if (lock.locked_by === 'noven_ide') return false;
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
    const fallback = computeAstTelemetry(tab?.content ?? '', activeFormat());
    const nvt = activeFormat() === 'nvt' ? editorStore.nvtPreview() : null;
    return {
      ...fallback,
      estimatedNodes: nvt ? Math.max(nvt.node_count, fallback.estimatedNodes) : fallback.estimatedNodes,
      tasks: nvt ? Math.max(nvt.task_count, fallback.tasks) : fallback.tasks,
      directives: nvt ? Math.max(nvt.directive_count, fallback.directives) : fallback.directives,
      parseMs: nvt ? nvt.parse_ms : 0.4,
    };
  });

  // Refresh NVT preview whenever an .nvt tab's content changes
  createEffect(() => {
    const tab = activeTab();
    const fmt = activeFormat();
    if (tab && fmt === 'nvt') {
      void editorStore.refreshNvtPreview(tab.content, ideStore.activeProjectId());
    }
  });

  // Ctrl+S / Cmd+S handler
  createEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        const tab = activeTab();
        if (tab) {
          void handleSaveTab(Boolean(forceUnlockedIds()[tab.id]));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
  });

  const previewHtml = createMemo(() => {
    const tab = activeTab();
    if (!tab) return '';
    if (activeFormat() === 'nvt') {
      const live = editorStore.nvtPreview();
      if (live?.html) return live.html;
    }
    return renderFallbackPreviewHtml(tab.content, activeFormat());
  });

  const codeLensExtension = createMemo(() =>
    createNovenTodoCodeLensExtension({
      resolveTask: (id) => {
        const ctx = ideStore.projectContext();
        if (!ctx) return undefined;
        const direct = ctx.tasks_summary.by_id[id];
        if (direct) {
          return { columnName: direct.column_name, title: direct.title };
        }
        const normalized = id.replace(/^#/, '').toLowerCase();
        const matched = Object.values(ctx.tasks_summary.by_id).find(
          (t) => t.short_id?.replace(/^#/, '').toLowerCase() === normalized
        );
        return matched
          ? { columnName: matched.column_name, title: matched.title }
          : undefined;
      },
      onOpenInHud: (match) => {
        ideStore.setSelectedAtomId(match.taskId ?? match.title);
        ideStore.setShowContextHud(true);
        ideStore.switchMode('full');
        void ideStore.refreshContext();
      },
    })
  );

  const toggleSoftReadonlyOverride = () => {
    const tab = activeTab();
    if (!tab) return;
    const lock = matchingLock();
    if (!lock) {
      setSimulatedLockActor('kimi');
      setForceUnlockedIds((prev) => ({ ...prev, [tab.id]: false }));
      return;
    }
    if (forceUnlockedIds()[tab.id]) {
      setSimulatedLockActor(null);
      setForceUnlockedIds((prev) => ({ ...prev, [tab.id]: false }));
    } else {
      setForceUnlockedIds((prev) => ({ ...prev, [tab.id]: true }));
      if (!simulatedLockActor() || tab.lockedBy) {
        void ideStore.forceUnlock(lock.resource);
      }
    }
  };

  const handleSaveTab = async (force = false) => {
    if (saving()) return;
    setSaving(true);
    try {
      await editorStore.saveActiveTab(force);
    } finally {
      setSaving(false);
    }
  };

  const handleExpandToFull = () => {
    ideStore.switchMode('full');
    void ideStore.refreshContext();
  };

  return (
    <div class="lite-shell" data-testid="lite-workspace-shell">
      <header class="lite-topbar">
        <div class="lite-topbar-left">
          <button
            type="button"
            class="lite-icon-btn"
            data-testid="back-to-catalyst"
            onClick={() => ideStore.switchMode('welcome')}
            title="Back to Catalyst Welcome"
          >
            <ArrowLeft size={14} />
            <span>Catalyst</span>
          </button>

          <div class="lite-tabs" role="tablist" aria-label="Open Lite tabs">
            <For each={editorTabs()}>
              {(tab) => {
                const isActive = () => tab.id === activeTab()?.id;
                return (
                  <div
                    role="tab"
                    aria-selected={isActive()}
                    data-testid={`lite-tab-${tab.id}`}
                    class={`lite-tab ${isActive() ? 'is-active' : ''}`}
                    onClick={() => editorStore.setActiveTabId(tab.id)}
                  >
                    <Show when={tab.format === 'nvt'} fallback={<FileText size={13} />}>
                      <Gem size={13} />
                    </Show>
                    <span class="lite-tab-title">
                      {tab.title}
                      {tab.dirty ? ' *' : ''}
                    </span>
                    <span class="lite-tab-format">{tab.format}</span>
                    <Show when={editorTabs().length > 1}>
                      <button
                        type="button"
                        class="lite-tab-close"
                        data-testid={`close-tab-${tab.id}`}
                        aria-label={`Close ${tab.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          editorStore.closeTab(tab.id, 1);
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
              onClick={() => editorStore.addUntitledTab()}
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
              class={`view-switch-btn ${editorStore.splitMode() === 'code' ? 'is-active' : ''}`}
              onClick={() => editorStore.setSplitMode('code')}
            >
              <Code2 size={13} />
              <span>Code</span>
            </button>
            <button
              type="button"
              data-testid="view-mode-split"
              class={`view-switch-btn ${editorStore.splitMode() === 'split' ? 'is-active' : ''}`}
              onClick={() => editorStore.setSplitMode('split')}
            >
              <Columns2 size={13} />
              <span>Split</span>
            </button>
            <button
              type="button"
              data-testid="view-mode-preview"
              class={`view-switch-btn ${editorStore.splitMode() === 'preview' ? 'is-active' : ''}`}
              onClick={() => editorStore.setSplitMode('preview')}
            >
              <Eye size={13} />
              <span>Preview</span>
            </button>
          </div>

          <div class="view-switcher" role="group" aria-label="Editor typography">
            <For each={['sans', 'serif', 'mono'] as const}>
              {(font) => (
                <button
                  type="button"
                  class={`view-switch-btn ${editorStore.fontFamily() === font ? 'is-active' : ''}`}
                  onClick={() => editorStore.setFontFamily(font)}
                  title={`Use ${font} font`}
                >
                  <span>{font === 'sans' ? 'Sans' : font === 'serif' ? 'Serif' : 'Mono'}</span>
                </button>
              )}
            </For>
          </div>

          <button
            type="button"
            class={`lite-icon-btn ${showTelemetryDrawer() ? 'is-active' : ''}`}
            onClick={() => setShowTelemetryDrawer((v) => !v)}
            title="Toggle AST Telemetry Drawer"
          >
            <Activity size={13} />
            <span>AST Telemetry</span>
          </button>

          <button
            type="button"
            class="lite-icon-btn"
            data-testid="lite-save-btn"
            disabled={saving()}
            onClick={() => {
              const tab = activeTab();
              if (tab) void handleSaveTab(Boolean(forceUnlockedIds()[tab.id]));
            }}
            title="Save file (Ctrl+S)"
          >
            <Save size={13} />
            <span>Save</span>
          </button>

          <button
            type="button"
            class="lite-expand-btn"
            data-testid="expand-to-full-ide"
            onClick={handleExpandToFull}
          >
            <Maximize2 size={13} />
            <span>Expand to Full IDE</span>
          </button>

          <button
            type="button"
            class="lite-icon-btn"
            onClick={() => void ideStore.openCurrentInNovenApp()}
            title="Open current project in Noven App"
          >
            <ExternalLink size={13} />
            <span>Open in Noven App</span>
          </button>
        </div>
      </header>

      <div class="lite-workspace">
        <Show when={editorStore.splitMode() !== 'preview' && activeTab()}>
          {(tab) => (
            <div class="lite-editor-pane" data-testid="lite-editor-pane">
              <NovenEditor
                value={tab().content}
                session={editorStore.getSession(tab().id)}
                sessionKey={tab().id}
                onSessionSave={editorStore.saveSession}
                onViewReady={(view) => editorStore.registerEditorView(tab().id, view)}
                syntaxTokens={editorStore.syntaxTokens()}
                format={tab().language ?? activeFormat()}
                readOnly={isSoftReadOnly()}
                wordWrap={true}
                lineNumbers={true}
                fontSize={editorStore.fontSize()}
                fontFamily={editorStore.fontFamily()}
                extraExtensions={codeLensExtension()}
                placeholder="Write NovumText (.nvt), Markdown, or JSON..."
                onChange={(nextValue) => {
                  editorStore.updateTabContent(tab().id, nextValue);
                }}
              />
            </div>
          )}
        </Show>

        <Show when={editorStore.splitMode() !== 'code'}>
          <div
            class="lite-preview-pane"
            data-testid="lite-preview-pane"
            innerHTML={previewHtml()}
          />
        </Show>

        <Show when={showTelemetryDrawer()}>
          <aside class="lite-telemetry-drawer" aria-label="AST & Syntax Telemetry">
            <div class="lite-telemetry-head">
              <span>AST &amp; Syntax Telemetry</span>
              <span class="lite-telemetry-dot" />
            </div>
            <div class="lite-telemetry-badge">
              <span>JIT Validated</span>
              <span>{telemetry().parseMs.toFixed(2)} ms</span>
            </div>
            <div class="lite-telemetry-grid">
              <div class="lite-stat-box">
                <span class="lite-stat-label">NODES</span>
                <span class="lite-stat-value">{telemetry().estimatedNodes}</span>
              </div>
              <div class="lite-stat-box">
                <span class="lite-stat-label">ATOMS</span>
                <span class="lite-stat-value">{telemetry().tasks}</span>
              </div>
              <div class="lite-stat-box">
                <span class="lite-stat-label">DIRECTIVES</span>
                <span class="lite-stat-value">{telemetry().directives}</span>
              </div>
              <div class="lite-stat-box">
                <span class="lite-stat-label">LINES</span>
                <span class="lite-stat-value">{telemetry().lines}</span>
              </div>
            </div>
            <div class="lite-telemetry-meta">
              <div class="lite-meta-row">
                <span>Format</span>
                <span>{activeFormat().toUpperCase()}</span>
              </div>
              <div class="lite-meta-row">
                <span>Headings</span>
                <span>{telemetry().headings}</span>
              </div>
              <div class="lite-meta-row">
                <span>Characters</span>
                <span>{telemetry().chars}</span>
              </div>
            </div>
          </aside>
        </Show>
      </div>

      <div class="lite-statusbar" data-testid="lite-telemetry-bar">
        <div class="statusbar-group">
          <span class="statusbar-item">
            <Cpu size={12} />
            <span>{ideStore.workspaceName()} • 0 LSP (Zen Lite)</span>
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
      </div>

      <StatusBar />
    </div>
  );
};

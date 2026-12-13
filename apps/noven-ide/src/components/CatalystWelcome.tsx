import { type Component, For, Show } from 'solid-js';
import Braces from 'lucide-solid/icons/braces';
import CheckCircle2 from 'lucide-solid/icons/circle-check';
import Code2 from 'lucide-solid/icons/code-xml';
import Cpu from 'lucide-solid/icons/cpu';
import FileText from 'lucide-solid/icons/file-text';
import FolderOpen from 'lucide-solid/icons/folder-open';
import GitBranch from 'lucide-solid/icons/git-branch';
import Layers from 'lucide-solid/icons/layers';
import Package from 'lucide-solid/icons/package';
import Sparkles from 'lucide-solid/icons/sparkles';
import Terminal from 'lucide-solid/icons/square-terminal';
import Zap from 'lucide-solid/icons/zap';
import type { IdeStatusResponse, RecentWorkspace, Tier1Pack } from '../types/ide';

export interface CatalystWelcomeProps {
  recentWorkspaces: RecentWorkspace[];
  tier1Packs: Tier1Pack[];
  ideStatus: IdeStatusResponse | null;
  activeLocksCount: number;
  onSelectMode: (mode: 'lite' | 'full', workspace?: RecentWorkspace) => void;
}

export const CatalystWelcome: Component<CatalystWelcomeProps> = (props) => {
  return (
    <main class="catalyst-shell" data-testid="catalyst-welcome">
      <header class="catalyst-header">
        <div class="catalyst-brand">
          <div class="catalyst-logo" aria-hidden="true">
            <Sparkles size={22} />
          </div>
          <div>
            <h1 class="catalyst-title">Noven IDE — Catalyst</h1>
            <p class="catalyst-subtitle">
              Choose your workspace velocity: zero-LSP Zen Lite or Full Multi-Agent IDE
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px', 'align-items': 'center' }}>
          <span class="ide-pill ide-pill--online">
            <CheckCircle2 size={14} />
            <span>{props.ideStatus ? `v${props.ideStatus.version}` : 'Ready'}</span>
          </span>
          <Show when={props.activeLocksCount > 0}>
            <span class="ide-pill ide-pill--warn">
              <GitBranch size={14} />
              <span>{props.activeLocksCount} active lock(s)</span>
            </span>
          </Show>
        </div>
      </header>

      <section class="catalyst-modes" aria-label="Mode selector">
        <button
          type="button"
          class="mode-card mode-card--primary"
          data-testid="select-lite-mode"
          onClick={() => props.onSelectMode('lite')}
        >
          <div class="mode-card-top">
            <div class="mode-card-icon">
              <Zap size={18} />
            </div>
            <span class="mode-card-badge">IDE-03 • 0 LSP</span>
          </div>
          <div class="mode-card-title">Noven Lite Mode</div>
          <p class="mode-card-desc">
            Ultrafast Zen tabbed editor for .nvt, .json, .md, and .txt powered by CodeMirror 6,
            live AST telemetry, and Soft-Readonly lock protection.
          </p>
        </button>

        <button
          type="button"
          class="mode-card"
          data-testid="select-full-mode"
          onClick={() => props.onSelectMode('full')}
        >
          <div class="mode-card-top">
            <div class="mode-card-icon">
              <Layers size={18} />
            </div>
            <span class="mode-card-badge">IDE-02 • Full IDE</span>
          </div>
          <div class="mode-card-title">Full IDE Workspace</div>
          <p class="mode-card-desc">
            5-zone workspace with Tier-1 LSP/DAP supervisors, Noven Context HUD, PTY terminal, and
            3-Way Diff conflict resolution.
          </p>
        </button>
      </section>

      <section class="catalyst-grid">
        <div class="catalyst-panel">
          <div class="panel-heading">
            <FolderOpen size={15} />
            <span>Recent Workspaces</span>
          </div>
          <div class="workspace-list">
            <For each={props.recentWorkspaces}>
              {(ws) => (
                <button
                  type="button"
                  class="workspace-row"
                  data-testid={`recent-ws-${ws.id}`}
                  onClick={() => props.onSelectMode(ws.preferredMode, ws)}
                >
                  <div class="row-main">
                    <span class="row-title">{ws.name}</span>
                    <span class="row-meta">{ws.path}</span>
                  </div>
                  <span class="row-tag">{ws.stack}</span>
                </button>
              )}
            </For>
          </div>
        </div>

        <div class="catalyst-panel">
          <div class="panel-heading">
            <Package size={15} />
            <span>Tier-1 Language &amp; Toolchain Packs</span>
          </div>
          <div class="pack-list">
            <For each={props.tier1Packs}>
              {(pack) => (
                <div class="pack-row" data-testid={`tier1-pack-${pack.id}`}>
                  <div class="row-main">
                    <span class="row-title" style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                      <Show when={pack.id.includes('godot')} fallback={<Cpu size={13} />}>
                        <Code2 size={13} />
                      </Show>
                      <span>{pack.name}</span>
                    </span>
                    <span class="row-meta">
                      {pack.languages} • {pack.transport}
                    </span>
                  </div>
                  <span class="row-tag">{pack.status}</span>
                </div>
              )}
            </For>
          </div>
          <div
            style={{
              display: 'flex',
              'align-items': 'center',
              gap: '8px',
              'font-size': '12px',
              color: 'var(--text-muted)',
              'padding-top': '4px',
            }}
          >
            <Terminal size={13} />
            <span>All Lite tabs upgrade seamlessly to Full IDE without cursor loss.</span>
            <FileText size={13} />
            <Braces size={13} />
          </div>
        </div>
      </section>
    </main>
  );
};

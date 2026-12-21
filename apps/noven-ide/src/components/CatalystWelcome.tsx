import { type Component, For, Show, createMemo, createSignal, onMount } from 'solid-js';
import Braces from 'lucide-solid/icons/braces';
import CheckCircle2 from 'lucide-solid/icons/circle-check';
import Code2 from 'lucide-solid/icons/code-xml';
import Cpu from 'lucide-solid/icons/cpu';
import FilePlus from 'lucide-solid/icons/file-text';
import FolderOpen from 'lucide-solid/icons/folder-open';
import GitBranch from 'lucide-solid/icons/git-branch';
import Layers from 'lucide-solid/icons/layers';
import Package from 'lucide-solid/icons/package';
import Rocket from 'lucide-solid/icons/rocket';
import Sparkles from 'lucide-solid/icons/sparkles';
import Terminal from 'lucide-solid/icons/square-terminal';
import Zap from 'lucide-solid/icons/zap';
import { ideApi } from '../services/ideApi';
import { ideStore } from '../stores/ideStore';
import type { ProjectSummary, RecentWorkspace } from '../types/ide';

function normalizePathKey(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export const CatalystWelcome: Component = () => {
  const [novenProjects, setNovenProjects] = createSignal<ProjectSummary[]>([]);
  const [pickerBusy, setPickerBusy] = createSignal(false);

  onMount(async () => {
    try {
      const projects = await ideApi.listProjectsBridge();
      if (Array.isArray(projects)) {
        setNovenProjects(projects.filter((p) => !p.is_archived));
      }
    } catch {
      // Non-fatal in standalone/offline mode without data.db
    }
  });

  const mergedWorkspaces = createMemo<RecentWorkspace[]>(() => {
    const recents = ideStore.recentWorkspaces();
    const byPath = new Map<string, RecentWorkspace>();
    const out: RecentWorkspace[] = [];

    for (const ws of recents) {
      byPath.set(normalizePathKey(ws.path), ws);
      out.push(ws);
    }

    for (const proj of novenProjects()) {
      const dir = proj.project_dir || '';
      const norm = dir ? normalizePathKey(dir) : '';
      if (norm && byPath.has(norm)) {
        const existing = byPath.get(norm)!;
        if (!existing.projectId) {
          existing.projectId = proj.id;
        }
        continue;
      }
      out.push({
        id: `noven-project-${proj.id}`,
        name: proj.name,
        path: dir || `noven://project/${proj.id}`,
        stack: proj.short_desc || 'Noven Project',
        lastOpened: proj.last_opened_at ? 'Noven App' : 'Project',
        preferredMode: 'full',
        projectId: proj.id,
      });
    }

    return out;
  });

  const handleOpenFolder = async () => {
    if (pickerBusy()) return;
    setPickerBusy(true);
    try {
      const folder = await ideApi.pickWorkspaceFolder();
      if (folder) {
        await ideStore.openWorkspace(folder, null, 'full');
      }
    } finally {
      setPickerBusy(false);
    }
  };

  const handleOpenQuickFile = async () => {
    if (pickerBusy()) return;
    setPickerBusy(true);
    try {
      const file = await ideApi.pickQuickFile();
      if (file) {
        await ideStore.openLiteFile(file, null);
      }
    } finally {
      setPickerBusy(false);
    }
  };

  const handleSelectMode = (target: 'lite' | 'full', ws?: RecentWorkspace) => {
    if (ws) {
      const path = ws.path.startsWith('noven://') ? null : ws.path;
      void ideStore.openWorkspace(path, ws.projectId ?? null, target);
      return;
    }
    ideStore.switchMode(target);
    if (target === 'full') {
      void ideStore.refreshContext();
    }
  };

  return (
    <main class="catalyst-shell" data-testid="catalyst-welcome">
      <header class="catalyst-header">
        <div class="catalyst-brand">
          <div class="catalyst-logo" aria-hidden="true">
            <Rocket size={22} />
          </div>
          <div>
            <h1 class="catalyst-title">Noven IDE — Catalyst</h1>
            <p class="catalyst-subtitle">
              Choose your workspace velocity: zero-LSP Zen Lite or Full Multi-Agent IDE
            </p>
          </div>
        </div>

        <div class="catalyst-header-actions">
          <button
            type="button"
            class="lite-icon-btn"
            data-testid="open-folder-btn"
            disabled={pickerBusy()}
            onClick={() => void handleOpenFolder()}
          >
            <FolderOpen size={14} />
            <span>Open Folder / Project</span>
          </button>

          <button
            type="button"
            class="lite-icon-btn"
            data-testid="open-quick-file-btn"
            disabled={pickerBusy()}
            onClick={() => void handleOpenQuickFile()}
          >
            <FilePlus size={14} />
            <span>Open Quick File</span>
          </button>

          <span class="ide-pill ide-pill--online">
            <CheckCircle2 size={14} />
            <span>{ideStore.ideStatus() ? `v${ideStore.ideStatus()!.version}` : 'Ready'}</span>
          </span>

          <Show when={ideStore.activeLocks().length > 0}>
            <span class="ide-pill ide-pill--warn">
              <GitBranch size={14} />
              <span>{ideStore.activeLocks().length} active lock(s)</span>
            </span>
          </Show>
        </div>
      </header>

      <section class="catalyst-modes" aria-label="Mode selector">
        <button
          type="button"
          class="mode-card mode-card--primary"
          data-testid="select-lite-mode"
          onClick={() => handleSelectMode('lite')}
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
          onClick={() => handleSelectMode('full')}
        >
          <div class="mode-card-top">
            <div class="mode-card-icon">
              <Layers size={18} />
            </div>
            <span class="mode-card-badge">IDE-02 • Full IDE</span>
          </div>
          <div class="mode-card-title">Full IDE Workspace</div>
          <p class="mode-card-desc">
            5-zone workspace with Dual Explorer, Noven Context HUD, PTY terminal, Kanban tab, and
            IDE-05 3-Way Diff conflict resolution.
          </p>
        </button>
      </section>

      <section class="catalyst-grid">
        <div class="catalyst-panel">
          <div class="panel-heading">
            <FolderOpen size={15} />
            <span>Recent Projects &amp; Workspaces</span>
          </div>
          <div class="workspace-list">
            <For each={mergedWorkspaces()}>
              {(ws) => (
                <button
                  type="button"
                  class="workspace-row"
                  data-testid={`recent-ws-${ws.id}`}
                  onClick={() => handleSelectMode(ws.preferredMode, ws)}
                >
                  <div class="row-main">
                    <span class="row-title">
                      <Sparkles size={12} style={{ 'margin-right': '6px', display: 'inline' }} />
                      {ws.name}
                    </span>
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
            <For each={ideStore.tier1Packs()}>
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
          <div class="catalyst-footnote">
            <Terminal size={13} />
            <span>All Lite tabs upgrade seamlessly to Full IDE without cursor or undo loss.</span>
            <FilePlus size={13} />
            <Braces size={13} />
          </div>
        </div>
      </section>
    </main>
  );
};

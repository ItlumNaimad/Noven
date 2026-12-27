import { type Component, For, Show, createMemo, createSignal, onMount } from 'solid-js';
import Braces from 'lucide-solid/icons/braces';
import CheckCircle2 from 'lucide-solid/icons/circle-check';
import Code2 from 'lucide-solid/icons/code-xml';
import Cpu from 'lucide-solid/icons/cpu';
import FilePlus from 'lucide-solid/icons/file-text';
import FolderOpen from 'lucide-solid/icons/folder-open';
import FolderPlus from 'lucide-solid/icons/folder-plus';
import GitBranch from 'lucide-solid/icons/git-branch';
import Layers from 'lucide-solid/icons/layers';
import Package from 'lucide-solid/icons/package';
import RefreshCw from 'lucide-solid/icons/refresh-cw';
import Rocket from 'lucide-solid/icons/rocket';
import Sparkles from 'lucide-solid/icons/sparkles';
import Terminal from 'lucide-solid/icons/square-terminal';
import Wrench from 'lucide-solid/icons/wrench';
import Zap from 'lucide-solid/icons/zap';
import { ideApi } from '../services/ideApi';
import { ideStore } from '../stores/ideStore';
import type { ProjectSummary, RecentWorkspace } from '../types/ide';

interface DiscoveredProjectLike {
  name: string;
  path: string;
  stack: string;
  has_git: boolean;
  markers: string[];
}

function normalizePathKey(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function safeDiscoveredProjects(): DiscoveredProjectLike[] {
  try {
    const list = ideStore.discoveredProjects?.();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function safeDiscoveringProjects(): boolean {
  try {
    return Boolean(ideStore.discoveringProjects?.());
  } catch {
    return false;
  }
}

function safeDiscoverLocalProjects(): Promise<unknown> {
  try {
    const fn = ideStore.discoverLocalProjects;
    if (typeof fn !== 'function') return Promise.resolve([]);
    return Promise.resolve(fn()).catch(() => []);
  } catch {
    return Promise.resolve([]);
  }
}

export const CatalystWelcome: Component = () => {
  const [novenProjects, setNovenProjects] = createSignal<ProjectSummary[]>([]);
  const [pickerBusy, setPickerBusy] = createSignal(false);
  const [packFeedback, setPackFeedback] = createSignal<string | null>(null);

  onMount(async () => {
    void safeDiscoverLocalProjects();
    try {
      const projects = await ideApi.listProjectsBridge();
      if (Array.isArray(projects)) {
        setNovenProjects(projects.filter((p) => !p.is_archived));
      }
    } catch {
      // Non-fatal in standalone/offline mode without data.db
    }
    void ideStore.detectTier1Toolchains();
  });

  const packStatusMap = createMemo(() => {
    const map = new Map<string, ReturnType<typeof ideStore.tier1PackStatuses>[number]>();
    for (const s of ideStore.tier1PackStatuses()) {
      map.set(s.pack.id, s);
    }
    return map;
  });

  const handleGenerateCompileCommands = async () => {
    const target = ideStore.workspacePath() || (await ideApi.pickWorkspaceFolder());
    if (!target) {
      setPackFeedback('Select a CMake folder to generate compile_commands.json.');
      return;
    }
    const res = await ideStore.runCmakeCompileCommands(target);
    setPackFeedback(
      res.ok
        ? `Generated ${res.compile_commands_path}`
        : `CMake error: ${res.error ?? 'failed'}`
    );
  };

  const handleCreateStarter = async (packId: string) => {
    const templateMap: Record<string, string> = {
      'godot-csharp': 'godot-csharp-starter',
      'cpp-cmake': 'cpp20-cmake-starter',
      'go-devops': 'go-service-devops-starter',
    };
    const templateId = templateMap[packId];
    if (!templateId) return;
    const targetDir = await ideApi.pickWorkspaceFolder();
    if (!targetDir) {
      setPackFeedback(`Pick a destination folder for ${templateId}.`);
      return;
    }
    try {
      const res = await ideStore.scaffoldTier1Starter(templateId, targetDir);
      setPackFeedback(`Created ${res.template_id} (${res.files_created.length} files).`);
      await ideStore.openWorkspace(res.target_dir, null, 'full');
    } catch (err) {
      setPackFeedback(err instanceof Error ? err.message : String(err));
    }
  };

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

  const discoveredWorkspaces = createMemo<DiscoveredProjectLike[]>(() =>
    safeDiscoveredProjects()
  );

  const handleOpenDiscovered = (proj: DiscoveredProjectLike) => {
    void ideStore.openWorkspace(proj.path, null, 'full');
  };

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
            data-testid="welcome-project-manager-btn"
            onClick={() => ideStore.setProjectManagerOpen(true)}
          >
            <FolderPlus size={14} />
            <span>New / Manage Projects</span>
          </button>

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
          <div class="panel-heading panel-heading--split">
            <span class="panel-heading-left">
              <FolderOpen size={15} />
              <span>
                {mergedWorkspaces().length === 0 && discoveredWorkspaces().length > 0
                  ? 'Wykryte projekty na dysku'
                  : 'Recent Projects & Workspaces'}
              </span>
            </span>
            <button
              type="button"
              class="pack-action-btn"
              data-testid="welcome-refresh-discovery-btn"
              disabled={safeDiscoveringProjects()}
              onClick={() => void safeDiscoverLocalProjects()}
            >
              <RefreshCw
                size={11}
                style={
                  safeDiscoveringProjects()
                    ? { animation: 'ide-spin 0.9s linear infinite' }
                    : undefined
                }
              />
              <span>{safeDiscoveringProjects() ? 'Scanning...' : 'Refresh'}</span>
            </button>
          </div>
          <div class="workspace-list">
            <Show
              when={mergedWorkspaces().length > 0}
              fallback={
                <Show
                  when={discoveredWorkspaces().length > 0}
                  fallback={
                    <div
                      data-testid="welcome-empty-workspaces"
                      style={{
                        display: 'flex',
                        'flex-direction': 'column',
                        'align-items': 'center',
                        'justify-content': 'center',
                        gap: '10px',
                        padding: '22px 14px',
                        'border-radius': '8px',
                        border: '1px dashed var(--border, #2a2a3a)',
                        'text-align': 'center',
                        color: 'var(--text-muted, #908fa0)',
                        'font-size': '12px',
                      }}
                    >
                      <Show
                        when={safeDiscoveringProjects()}
                        fallback={
                          <>
                            <span>Brak ostatnich ani wykrytych projektów.</span>
                            <button
                              type="button"
                              class="lite-icon-btn"
                              data-testid="welcome-empty-open-folder-btn"
                              disabled={pickerBusy()}
                              onClick={() => void handleOpenFolder()}
                            >
                              <FolderOpen size={13} />
                              <span>Otwórz folder...</span>
                            </button>
                          </>
                        }
                      >
                        <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px' }}>
                          <RefreshCw
                            size={12}
                            style={{ animation: 'ide-spin 0.9s linear infinite' }}
                          />
                          <span>Skanowanie katalogów lokalnych...</span>
                        </span>
                      </Show>
                    </div>
                  }
                >
                  <For each={discoveredWorkspaces()}>
                    {(proj) => (
                      <button
                        type="button"
                        class="workspace-row"
                        data-testid={`discovered-ws-${normalizePathKey(proj.path)}`}
                        onClick={() => handleOpenDiscovered(proj)}
                      >
                        <div class="row-main">
                          <span
                            class="row-title"
                            style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px' }}
                          >
                            <FolderOpen size={12} />
                            <span>{proj.name}</span>
                            <Show when={proj.has_git}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  'align-items': 'center',
                                  gap: '3px',
                                  padding: '0 5px',
                                  'border-radius': '4px',
                                  'font-size': '10px',
                                  'font-weight': '500',
                                  border: '1px solid var(--border, #2a2a3a)',
                                  color: 'var(--text-secondary, #c7c4d7)',
                                }}
                              >
                                <GitBranch size={9} />
                                <span>Git</span>
                              </span>
                            </Show>
                          </span>
                          <span class="row-meta" title={proj.path}>
                            {proj.path}
                          </span>
                        </div>
                        <span class="row-tag">{proj.stack || 'Workspace'}</span>
                      </button>
                    )}
                  </For>
                </Show>
              }
            >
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
            </Show>
          </div>
        </div>

        <div class="catalyst-panel">
          <div class="panel-heading panel-heading--split">
            <span class="panel-heading-left">
              <Package size={15} />
              <span>Tier-1 Language &amp; Toolchain Packs</span>
            </span>
            <button
              type="button"
              class="pack-action-btn"
              data-testid="detect-toolchains-btn"
              disabled={ideStore.tier1Detecting()}
              onClick={() => void ideStore.detectTier1Toolchains()}
            >
              <RefreshCw size={11} />
              <span>{ideStore.tier1Detecting() ? 'Scanning...' : 'Detect'}</span>
            </button>
          </div>
          <div class="pack-list">
            <For each={ideStore.tier1Packs()}>
              {(pack) => {
                const statusInfo = () => packStatusMap().get(pack.id);
                const readinessLabel = () => {
                  const info = statusInfo();
                  if (!info) return pack.status;
                  return `${info.readiness} (${info.detected_count}/${info.total_tools})`;
                };
                const readinessClass = () => {
                  const info = statusInfo();
                  return info ? `row-tag row-tag--${info.readiness}` : 'row-tag';
                };
                return (
                  <div class="pack-row pack-row--rich" data-testid={`tier1-pack-${pack.id}`}>
                    <div class="pack-row-top">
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
                      <span class={readinessClass()} data-testid={`tier1-status-${pack.id}`}>
                        {readinessLabel()}
                      </span>
                    </div>

                    <Show when={statusInfo()}>
                      {(info) => (
                        <div class="pack-tool-chips">
                          <For each={info().tools}>
                            {(tool) => (
                              <span
                                class={`pack-tool-chip ${tool.installed ? 'is-ok' : 'is-missing'}`}
                                title={tool.version ?? tool.path ?? 'Not detected'}
                              >
                                {tool.tool}
                              </span>
                            )}
                          </For>
                        </div>
                      )}
                    </Show>

                    <div class="pack-row-actions">
                      <button
                        type="button"
                        class="pack-action-btn"
                        data-testid={`create-starter-${pack.id}`}
                        onClick={() => void handleCreateStarter(pack.id)}
                      >
                        <FolderPlus size={11} />
                        <span>Create Starter</span>
                      </button>

                      <Show when={pack.id === 'cpp-cmake'}>
                        <button
                          type="button"
                          class="pack-action-btn"
                          data-testid="generate-compile-commands-btn"
                          onClick={() => void handleGenerateCompileCommands()}
                        >
                          <Wrench size={11} />
                          <span>compile_commands.json</span>
                        </button>
                      </Show>
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
          <Show when={packFeedback()}>
            {(msg) => (
              <div class="pack-feedback" data-testid="tier1-pack-feedback">
                {msg()}
              </div>
            )}
          </Show>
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

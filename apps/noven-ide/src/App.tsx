import { type Component, Show, createSignal, onMount } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import ArrowLeft from 'lucide-solid/icons/arrow-left';
import Layers from 'lucide-solid/icons/layers';
import Zap from 'lucide-solid/icons/zap';
import { CatalystWelcome } from './components/CatalystWelcome';
import { LiteWorkspaceShell } from './components/LiteWorkspaceShell';
import type {
  IdeMode,
  IdeStatusResponse,
  LiteTab,
  LockEntry,
  RecentWorkspace,
  Tier1Pack,
} from './types/ide';

const DEFAULT_RECENT_WORKSPACES: RecentWorkspace[] = [
  {
    id: 'noven-core',
    name: 'Noven Monorepo',
    path: 'c:/Users/naimad/Documents/Noven',
    stack: 'Rust + SolidJS',
    lastOpened: 'Today',
    preferredMode: 'lite',
  },
  {
    id: 'godot-rpg',
    name: 'Lightless VR / Godot',
    path: 'C:/Projects/LightlessVR',
    stack: 'C# / Godot 4',
    lastOpened: 'Yesterday',
    preferredMode: 'full',
  },
];

const DEFAULT_TIER1_PACKS: Tier1Pack[] = [
  {
    id: 'godot-csharp',
    name: 'noven.pack.godot-csharp',
    languages: 'C#, GDScript, .tscn',
    transport: 'TcpClient :6005 / Stdio',
    status: 'Ready',
  },
  {
    id: 'cpp-cmake',
    name: 'noven.pack.cpp-cmake',
    languages: 'C/C++23, CMake, Ninja',
    transport: 'clangd + lldb-dap',
    status: 'Ready',
  },
  {
    id: 'go-devops',
    name: 'noven.pack.go-devops',
    languages: 'Go, YAML, Dockerfile, SQLite',
    transport: 'gopls + dlv dap',
    status: 'Ready',
  },
];

const INITIAL_TABS: LiteTab[] = [
  {
    id: 'tab-spec',
    title: '00-Architecture.nvt',
    path: 'docs/00-Architecture.nvt',
    format: 'nvt',
    dirty: false,
    content: [
      '# Noven IDE — Catalyst Specification',
      '+[ ] Wire CodeMirror 6 compartments @task{ide-03}',
      'kanban{group="ide", limit=4}',
      '',
      'Zen Lite mode runs with 0 background LSP processes.',
    ].join('\n'),
  },
  {
    id: 'tab-theme',
    title: 'obsidian-indigo.nvtheme',
    path: 'themes/obsidian-indigo.nvtheme',
    format: 'json',
    dirty: false,
    content: JSON.stringify(
      {
        schema_version: 1,
        id: 'obsidian-indigo',
        name: 'Obsidian Indigo',
        variant: 'dark',
        ui_tokens: { '--accent': '#6366f1' },
      },
      null,
      2
    ),
  },
];

export const App: Component = () => {
  const [mode, setMode] = createSignal<IdeMode>('welcome');
  const [tabs, setTabs] = createSignal<LiteTab[]>(INITIAL_TABS);
  const [activeTabId, setActiveTabId] = createSignal<string>(INITIAL_TABS[0].id);
  const [activeWorkspaceName, setActiveWorkspaceName] = createSignal<string>('Noven Monorepo');
  const [ideStatus, setIdeStatus] = createSignal<IdeStatusResponse | null>(null);
  const [activeLocks, setActiveLocks] = createSignal<LockEntry[]>([]);
  const [nextTabSeq, setNextTabSeq] = createSignal<number>(1);

  onMount(async () => {
    try {
      const status = await invoke<IdeStatusResponse>('get_ide_status');
      setIdeStatus(status);
      const locks = await invoke<LockEntry[]>('list_active_locks');
      setActiveLocks(locks);
    } catch {
      // Running in standalone browser / Vitest without Tauri IPC runtime
    }
  });

  const handleSelectMode = (target: 'lite' | 'full', workspace?: RecentWorkspace) => {
    if (workspace) {
      setActiveWorkspaceName(workspace.name);
    }
    setMode(target);
  };

  const handleAddTab = () => {
    const seq = nextTabSeq();
    setNextTabSeq(seq + 1);
    const id = `tab-untitled-${seq}`;
    const newTab: LiteTab = {
      id,
      title: `untitled-${seq}.nvt`,
      path: `notes/untitled-${seq}.nvt`,
      format: 'nvt',
      dirty: false,
      content: `# Untitled Note ${seq}\n+[ ] Draft @task{draft-${seq}}\n`,
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(id);
  };

  const handleCloseTab = (tabId: string) => {
    setTabs((prev) => {
      if (prev.length <= 1) return prev;
      const idx = prev.findIndex((t) => t.id === tabId);
      const filtered = prev.filter((t) => t.id !== tabId);
      if (activeTabId() === tabId && filtered.length > 0) {
        const nextIdx = Math.min(idx, filtered.length - 1);
        setActiveTabId(filtered[nextIdx].id);
      }
      return filtered;
    });
  };

  const handleUpdateTabContent = (tabId: string, content: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === tabId ? { ...t, content, dirty: true } : t))
    );
  };

  return (
    <div class="ide-root">
      <Show when={mode() === 'welcome'}>
        <CatalystWelcome
          recentWorkspaces={DEFAULT_RECENT_WORKSPACES}
          tier1Packs={DEFAULT_TIER1_PACKS}
          ideStatus={ideStatus()}
          activeLocksCount={activeLocks().length}
          onSelectMode={handleSelectMode}
        />
      </Show>

      <Show when={mode() === 'lite'}>
        <LiteWorkspaceShell
          tabs={tabs()}
          activeTabId={activeTabId()}
          activeWorkspaceName={activeWorkspaceName()}
          activeLocks={activeLocks()}
          onSelectTab={setActiveTabId}
          onAddTab={handleAddTab}
          onCloseTab={handleCloseTab}
          onUpdateTabContent={handleUpdateTabContent}
          onBackToWelcome={() => setMode('welcome')}
          onExpandToFullIde={() => setMode('full')}
        />
      </Show>

      <Show when={mode() === 'full'}>
        <main class="full-ide-stub" data-testid="full-ide-view">
          <div class="full-ide-card">
            <div class="mode-card-icon">
              <Layers size={20} />
            </div>
            <h2>Full IDE Workspace ({activeWorkspaceName()})</h2>
            <p class="mode-card-desc">
              Full IDE 5-zone workspace (LSP/DAP Supervisor, Context HUD, PTY Terminal) is
              scheduled for Phase 1. All open Lite tabs ({tabs().length}) remain preserved.
            </p>
            <div style={{ display: 'flex', gap: '10px', 'margin-top': '8px' }}>
              <button
                type="button"
                class="lite-icon-btn"
                data-testid="full-back-to-welcome"
                onClick={() => setMode('welcome')}
              >
                <ArrowLeft size={14} />
                <span>Catalyst Welcome</span>
              </button>
              <button
                type="button"
                class="lite-expand-btn"
                data-testid="full-switch-to-lite"
                onClick={() => setMode('lite')}
              >
                <Zap size={14} />
                <span>Return to Noven Lite</span>
              </button>
            </div>
          </div>
        </main>
      </Show>
    </div>
  );
};

export default App;

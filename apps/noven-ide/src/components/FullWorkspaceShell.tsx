import {
  type Component,
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from 'solid-js';
import AlertTriangle from 'lucide-solid/icons/triangle-alert';
import Atom from 'lucide-solid/icons/atom';
import Bug from 'lucide-solid/icons/bug';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import Code2 from 'lucide-solid/icons/code-xml';
import Columns2 from 'lucide-solid/icons/columns-2';
import ExternalLink from 'lucide-solid/icons/external-link';
import Eye from 'lucide-solid/icons/eye';
import FileCode from 'lucide-solid/icons/file-code';
import FileText from 'lucide-solid/icons/file-text';
import Folder from 'lucide-solid/icons/folder';
import FolderKanban from 'lucide-solid/icons/folder-kanban';
import FolderOpen from 'lucide-solid/icons/folder-open';
import FolderTree from 'lucide-solid/icons/folder-tree';
import Gem from 'lucide-solid/icons/gem';
import GitBranch from 'lucide-solid/icons/git-branch';
import GitCompare from 'lucide-solid/icons/git-compare';
import ImageIcon from 'lucide-solid/icons/image';
import KanbanIcon from 'lucide-solid/icons/kanban';
import LoaderCircle from 'lucide-solid/icons/loader-circle';
import Lock from 'lucide-solid/icons/lock';
import Package from 'lucide-solid/icons/package';
import PanelRight from 'lucide-solid/icons/panel-right';
import Plus from 'lucide-solid/icons/plus';
import Puzzle from 'lucide-solid/icons/puzzle';
import RefreshCw from 'lucide-solid/icons/refresh-cw';
import Save from 'lucide-solid/icons/save';
import ScrollText from 'lucide-solid/icons/scroll-text';
import Search from 'lucide-solid/icons/search';
import Settings from 'lucide-solid/icons/settings';
import ShieldAlert from 'lucide-solid/icons/shield-alert';
import TerminalIcon from 'lucide-solid/icons/square-terminal';
import Unlock from 'lucide-solid/icons/lock-open';
import X from 'lucide-solid/icons/x';
import Zap from 'lucide-solid/icons/zap';
import {
  NovenEditor,
  createNovenDebugExtension,
  createNovenDiagnosticsExtension,
  createNovenTodoCodeLensExtension,
} from '@noven/editor';
import { ideApi } from '../services/ideApi';
import { editorStore } from '../stores/editorStore';
import { ideStore } from '../stores/ideStore';
import type { LiteTab, LockEntry, WorkspaceTreeNode } from '../types/ide';
import type { FlatWorkspaceFile } from '../utils/fuzzySearch';
import { detectLanguageAdvisory } from '../utils/languageAdvisor';
import { ConflictDiffView } from './ConflictDiffView';
import { ContextHudPanel } from './ContextHudPanel';
import { DebugPanel } from './DebugPanel';
import { ExtensionsPermissionsPanel } from './ExtensionsPermissionsPanel';
import { GitPanel } from './GitPanel';
import {
  IdeCommandPalette,
  type IdeCommandItem,
  type IdeCommandPaletteMode,
} from './IdeCommandPalette';
import { KanbanTabView } from './KanbanTabView';
import { LanguageSuggestionBanner } from './LanguageSuggestionBanner';
import {
  MarketplacePanel,
  type MarketplaceCategoryFilter,
  type MarketplaceItem,
} from './MarketplacePanel';
import { SearchPanel } from './SearchPanel';
import { StatusBar } from './StatusBar';
import { TerminalPanel } from './TerminalPanel';

const EDITABLE_PHOTO_EXTENSIONS = new Set([
  'png',
  'webp',
  'jpg',
  'jpeg',
  'ico',
  'bmp',
  'nvphoto',
]);

function isEditablePhotoFile(path: string): boolean {
  const trimmed = path.trim();
  if (!trimmed) return false;
  const base = trimmed.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return false;
  return EDITABLE_PHOTO_EXTENSIONS.has(base.slice(dot + 1).toLowerCase());
}

function normalizePathKey(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function escapeHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

interface TreeBranchProps {
  node: WorkspaceTreeNode;
  depth: number;
  expandedMap: () => Record<string, boolean>;
  expandingMap: () => Record<string, boolean>;
  onToggleDir: (node: WorkspaceTreeNode, isCurrentlyExpanded: boolean) => void;
  onOpenFile: (node: WorkspaceTreeNode) => void;
  findLock: (path: string) => LockEntry | null;
}

const TreeBranch: Component<TreeBranchProps> = (props) => {
  const isExpanded = () => props.expandedMap()[props.node.path] ?? props.depth < 1;
  const isExpanding = () => Boolean(props.expandingMap()[props.node.path]);
  const hasChildren = () =>
    Boolean(props.node.has_children || (props.node.children && props.node.children.length > 0));
  const nodeLock = () => props.findLock(props.node.path);
  const isPhoto = () => !props.node.is_dir && isEditablePhotoFile(props.node.path);

  return (
    <div class="tree-node-wrap">
      <button
        type="button"
        class="tree-node-row"
        data-photo-file={isPhoto() ? 'true' : undefined}
        style={{ 'padding-left': `${8 + props.depth * 12}px` }}
        onClick={() => {
          if (props.node.is_dir) {
            props.onToggleDir(props.node, isExpanded());
          } else {
            props.onOpenFile(props.node);
          }
        }}
        title={isPhoto() ? `Edit in Noven Photo — ${props.node.path}` : props.node.path}
      >
        <Show
          when={props.node.is_dir}
          fallback={
            <Show
              when={props.node.extension === 'nvt'}
              fallback={
                <Show when={isPhoto()} fallback={<FileCode size={13} />}>
                  <ImageIcon size={13} />
                </Show>
              }
            >
              <Gem size={13} />
            </Show>
          }
        >
          <Show
            when={isExpanding()}
            fallback={
              <Show
                when={hasChildren()}
                fallback={<span class="tree-chevron-spacer" aria-hidden="true" />}
              >
                <Show when={isExpanded()} fallback={<ChevronRight size={12} />}>
                  <ChevronDown size={12} />
                </Show>
              </Show>
            }
          >
            <LoaderCircle size={12} class="tree-node-spinner" aria-label="Loading directory" />
          </Show>
          <Show when={isExpanded()} fallback={<Folder size={13} />}>
            <FolderOpen size={13} />
          </Show>
        </Show>

        <span class="tree-node-name">{props.node.name}</span>

        <Show when={isPhoto()}>
          <span class="tree-lock-icon" title="Edit in Noven Photo" aria-label="Edit in Noven Photo">
            <ExternalLink size={11} />
          </span>
        </Show>

        <Show when={props.node.locked_by || nodeLock()}>
          <span
            class="tree-lock-icon"
            title={`Locked by ${props.node.locked_by ?? nodeLock()?.locked_by}`}
          >
            <Lock size={11} />
          </span>
        </Show>

        <Show when={props.node.git_status}>
          {(status) => <span class="tree-git-badge">{status()}</span>}
        </Show>
      </button>

      <Show when={props.node.is_dir && isExpanded() && props.node.children.length > 0}>
        <div class="tree-children">
          <For each={props.node.children}>
            {(child) => (
              <TreeBranch
                node={child}
                depth={props.depth + 1}
                expandedMap={props.expandedMap}
                expandingMap={props.expandingMap}
                onToggleDir={props.onToggleDir}
                onOpenFile={props.onOpenFile}
                findLock={props.findLock}
              />
            )}
          </For>
        </div>
      </Show>
    </div>
  );
};

export const FullWorkspaceShell: Component = () => {
  const [expandedDirs, setExpandedDirs] = createSignal<Record<string, boolean>>({});
  const [forceUnlockedIds, setForceUnlockedIds] = createSignal<Record<string, boolean>>({});
  const [saving, setSaving] = createSignal(false);
  const [bindingFolder, setBindingFolder] = createSignal(false);
  const [marketplaceItems, setMarketplaceItems] = createSignal<MarketplaceItem[] | undefined>(
    undefined
  );
  const [installedPackageIds, setInstalledPackageIds] = createSignal<string[]>([]);
  const [paletteOpen, setPaletteOpen] = createSignal(false);
  const [paletteMode, setPaletteMode] = createSignal<IdeCommandPaletteMode>('commands');
  const [dismissedAdvisoryIds, setDismissedAdvisoryIds] = createSignal<Record<string, boolean>>({});

  const activeTab = createMemo(() => editorStore.activeTab());
  const ctx = createMemo(() => ideStore.projectContext());

  const activeAdvisory = createMemo(() => {
    if (!ideStore.showLanguageSuggestions()) return null;
    const tab = activeTab();
    if (!tab || (tab.kind ?? 'editor') !== 'editor') return null;
    const advisory = detectLanguageAdvisory(tab.path, tab.content);
    if (!advisory) return null;
    if (dismissedAdvisoryIds()[advisory.id]) return null;
    return advisory;
  });

  // Reset expanded directory state whenever the active workspace switches
  createEffect(() => {
    ideStore.workspaceSwitchRevision();
    setExpandedDirs({});
  });

  const isPreviewableTab = createMemo(() => {
    const tab = activeTab();
    if (!tab || (tab.kind ?? 'editor') !== 'editor') return false;
    return tab.format === 'nvt' || tab.format === 'md' || tab.format === 'json';
  });

  // Refresh NVT preview when an .nvt tab is active
  createEffect(() => {
    const tab = activeTab();
    if (tab && (tab.kind ?? 'editor') === 'editor' && tab.format === 'nvt') {
      void editorStore.refreshNvtPreview(tab.content, ideStore.activeProjectId());
    }
  });

  // Keyboard shortcuts: Ctrl+S (save), Ctrl+K (Command Palette), Ctrl+P (Quick Open)
  createEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();

      if (key === 's') {
        const tab = activeTab();
        if (tab && (tab.kind ?? 'editor') === 'editor') {
          e.preventDefault();
          void handleSaveTab(Boolean(forceUnlockedIds()[tab.id]));
        }
        return;
      }

      if (key === 'k' && !e.shiftKey) {
        e.preventDefault();
        if (paletteOpen() && paletteMode() === 'commands') {
          setPaletteOpen(false);
        } else {
          setPaletteMode('commands');
          setPaletteOpen(true);
        }
        return;
      }

      if (key === 'p' && !e.shiftKey) {
        e.preventDefault();
        if (paletteOpen() && paletteMode() === 'files') {
          setPaletteOpen(false);
        } else {
          setPaletteMode('files');
          setPaletteOpen(true);
        }
        return;
      }

      if (key === 'f' && e.shiftKey) {
        e.preventDefault();
        ideStore.setActiveActivityPanel('search');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
  });

  const codeLensExtension = createMemo(() =>
    createNovenTodoCodeLensExtension({
      resolveTask: (id) => {
        const currentCtx = ideStore.projectContext();
        if (!currentCtx) return undefined;
        const byId = currentCtx.tasks_summary.by_id;
        const direct = byId[id];
        if (direct) {
          return { columnName: direct.column_name, title: direct.title };
        }
        const norm = id.replace(/^#/, '').toLowerCase();
        const matched = Object.values(byId).find(
          (t) => t.short_id?.replace(/^#/, '').toLowerCase() === norm
        );
        return matched
          ? { columnName: matched.column_name, title: matched.title }
          : undefined;
      },
      onOpenInHud: (match) => {
        ideStore.setSelectedAtomId(match.taskId ?? match.title);
        ideStore.setShowContextHud(true);
      },
    })
  );

  const activeTabDiagnostics = createMemo(() => {
    const tab = activeTab();
    if (!tab || (tab.kind ?? 'editor') !== 'editor') return [];
    return ideStore.diagnosticsForPath(tab.path).map((d) => ({
      line: d.line,
      col: d.col,
      endLine: d.end_line,
      endCol: d.end_col,
      severity: d.severity,
      message: d.message,
      source: d.source ?? undefined,
      code: d.code ?? undefined,
    }));
  });

  const activeTabBreakpoints = createMemo(() => {
    const tab = activeTab();
    if (!tab || (tab.kind ?? 'editor') !== 'editor') return [];
    return ideStore.breakpointsForPath(tab.path).map((bp) => ({
      line: bp.line,
      verified: bp.verified,
      condition: bp.condition ?? undefined,
    }));
  });

  const activeTabDebugLine = createMemo(() => {
    const tab = activeTab();
    if (!tab || (tab.kind ?? 'editor') !== 'editor') return null;
    return ideStore.activeDebugLineForPath(tab.path);
  });

  const editorExtraExtensions = createMemo(() => {
    const tab = activeTab();
    const tabPath = tab && (tab.kind ?? 'editor') === 'editor' ? tab.path : null;
    return [
      codeLensExtension(),
      createNovenDiagnosticsExtension(activeTabDiagnostics()),
      createNovenDebugExtension({
        initialBreakpoints: activeTabBreakpoints(),
        initialDebugLine: activeTabDebugLine(),
        onToggleBreakpoint: tabPath
          ? (line) => {
              void ideStore.toggleBreakpoint(tabPath, line);
            }
          : undefined,
      }),
    ];
  });

  const findLockForPath = (path: string): LockEntry | null => {
    const norm = normalizePathKey(path);
    return (
      ideStore.activeLocks().find((lock) => {
        if (lock.locked_by === 'noven_ide') return false;
        const lockNorm = normalizePathKey(lock.resource);
        return norm === lockNorm || norm.startsWith(`${lockNorm}/`) || lockNorm.startsWith(`${norm}/`);
      }) ?? null
    );
  };

  const activeTabLock = createMemo<LockEntry | null>(() => {
    const tab = activeTab();
    if (!tab || (tab.kind ?? 'editor') !== 'editor') return null;
    if (tab.lockedBy) return tab.lockedBy;
    return findLockForPath(tab.path);
  });

  const isTabReadOnly = (tab: LiteTab): boolean => {
    const lock = tab.lockedBy ?? findLockForPath(tab.path);
    if (!lock) return false;
    return !forceUnlockedIds()[tab.id];
  };

  const openAtoms = createMemo(() => {
    const byId = ctx()?.tasks_summary?.by_id ?? {};
    return Object.entries(byId)
      .filter(([, task]) => !task.completed_at)
      .map(([id, task]) => ({ id, task }));
  });

  const previewHtml = createMemo(() => {
    const tab = activeTab();
    if (!tab) return '';
    if (tab.format === 'nvt') {
      const live = editorStore.nvtPreview();
      if (live?.html) return live.html;
    }
    if (tab.format === 'json') {
      try {
        return `<pre><code>${escapeHtml(JSON.stringify(JSON.parse(tab.content), null, 2))}</code></pre>`;
      } catch {
        return `<pre><code>${escapeHtml(tab.content)}</code></pre>`;
      }
    }
    return `<pre>${escapeHtml(tab.content)}</pre>`;
  });

  const handleToggleDir = (node: WorkspaceTreeNode, isCurrentlyExpanded: boolean) => {
    const nextExpanded = !isCurrentlyExpanded;
    setExpandedDirs((prev) => ({
      ...prev,
      [node.path]: nextExpanded,
    }));
    if (
      nextExpanded &&
      node.is_dir &&
      node.children.length === 0 &&
      node.has_children
    ) {
      void ideStore.loadDirectoryChildren(node.path);
    }
  };

  const handleBindFolderToActiveProject = async () => {
    if (bindingFolder()) return;
    setBindingFolder(true);
    try {
      const picked = await ideApi.pickWorkspaceFolder();
      if (picked) {
        await ideStore.bindFolderToActiveProject(picked);
      }
    } finally {
      setBindingFolder(false);
    }
  };

  const handleOpenInNovenPhoto = async (filePath: string | null) => {
    try {
      await ideApi.launchNovenPhoto(filePath, ideStore.activeProjectId());
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      ideStore.appendOutputLog(`[Noven Photo] Failed to launch: ${msg}`);
    }
  };

  const handleOpenTreeFile = async (node: WorkspaceTreeNode) => {
    if (isEditablePhotoFile(node.path)) {
      await handleOpenInNovenPhoto(node.path);
      return;
    }
    let content = '';
    try {
      content = await ideApi.readWorkspaceFile(node.path);
    } catch {
      content = '';
    }
    const lock = findLockForPath(node.path);
    editorStore.openFileTab(node.path, content, {
      projectId: ideStore.activeProjectId(),
      lockedBy: lock,
      activate: true,
    });
  };

  const handleSelectQuickOpenFile = async (file: FlatWorkspaceFile) => {
    let content = '';
    try {
      content = await ideApi.readWorkspaceFile(file.path);
    } catch {
      content = '';
    }
    const lock = findLockForPath(file.path);
    editorStore.openFileTab(file.path, content, {
      projectId: ideStore.activeProjectId(),
      lockedBy: lock,
      activate: true,
    });
  };

  const handleOpenFolder = () => {
    void ideApi.pickWorkspaceFolder().then((folder) => {
      if (folder) void ideStore.openWorkspace(folder, null, 'full');
    });
  };

  const paletteCommands = createMemo<IdeCommandItem[]>(() => [
    {
      id: 'switch-mode',
      label: 'Switch Lite ↔ Full Mode',
      description: 'Return to Noven Lite editor mode',
      category: 'View',
      icon: Zap,
      keywords: ['mode', 'zen', 'lite', 'full'],
      action: () => ideStore.switchMode('lite'),
    },
    {
      id: 'open-folder',
      label: 'Open Folder',
      description: 'Select a workspace folder to open in Full IDE',
      category: 'Workspace',
      icon: FolderOpen,
      keywords: ['workspace', 'directory', 'project'],
      action: handleOpenFolder,
    },
    {
      id: 'manage-projects',
      label: 'Manage / Create Project',
      description: 'Open Project Manager to switch, open, or scaffold a project',
      category: 'Workspace',
      icon: FolderKanban,
      keywords: ['project', 'create', 'new', 'manager', 'recent', 'switch'],
      action: () => ideStore.setProjectManagerOpen(true),
    },
    {
      id: 'open-ide-settings',
      label: 'Open IDE Settings',
      description: 'Configure view, editor, terminal, theme, and language hints',
      category: 'Preferences',
      icon: Settings,
      keywords: ['settings', 'preferences', 'zoom', 'font', 'theme', 'options'],
      action: () => ideStore.setIdeSettingsOpen(true),
    },
    {
      id: 'open-in-app',
      label: 'Open in Noven App',
      description: 'Focus the active project in Noven Desktop',
      category: 'Bridge',
      icon: ExternalLink,
      keywords: ['desktop', 'focus', 'noven'],
      action: () => void ideStore.openCurrentInNovenApp(),
    },
    {
      id: 'open-noven-photo',
      label: 'Open Noven Photo',
      description: 'Launch Noven Photo editor for the active project',
      category: 'Bridge',
      icon: ImageIcon,
      keywords: ['photo', 'image', 'nvphoto', 'edit', 'raster'],
      action: () => void handleOpenInNovenPhoto(null),
    },
    {
      id: 'toggle-terminal',
      label: 'Toggle Terminal',
      description: 'Show the integrated PTY terminal tab',
      category: 'Panel',
      icon: TerminalIcon,
      keywords: ['shell', 'pwsh', 'bottom'],
      action: () => ideStore.setBottomTab('terminal'),
    },
    {
      id: 'toggle-problems',
      label: 'Toggle Problems',
      description: 'Show LSP diagnostics, TODO(@noven), and conflicts',
      category: 'Panel',
      icon: AlertTriangle,
      keywords: ['diagnostics', 'errors', 'warnings'],
      action: () => ideStore.setBottomTab('problems'),
    },
    {
      id: 'toggle-output',
      label: 'Toggle Output',
      description: 'Show filterable Output logs and LSP/DAP presets',
      category: 'Panel',
      icon: ScrollText,
      keywords: ['logs', 'lsp', 'dap', 'presets'],
      action: () => ideStore.setBottomTab('output'),
    },
    {
      id: 'toggle-debug',
      label: 'Toggle Debug',
      description: 'Open Run & Debug (DAP) activity panel',
      category: 'Activity',
      icon: Bug,
      keywords: ['dap', 'debugger', 'breakpoints'],
      action: () => ideStore.setActiveActivityPanel('debug'),
    },
    {
      id: 'toggle-marketplace',
      label: 'Toggle Marketplace',
      description: 'Open Marketplace & Declarative VSIX panel',
      category: 'Activity',
      icon: Package,
      keywords: ['themes', 'vsix', 'packages'],
      action: () => {
        ideStore.setActiveActivityPanel('marketplace');
        void refreshMarketplace();
      },
    },
    {
      id: 'toggle-extensions',
      label: 'Toggle Extensions',
      description: 'Open WASM Extensions Sandbox permissions panel',
      category: 'Activity',
      icon: Puzzle,
      keywords: ['wasm', 'plugins', 'permissions'],
      action: () => ideStore.setActiveActivityPanel('extensions'),
    },
    {
      id: 'sync-context',
      label: 'Sync Context',
      description: 'Refresh Noven project context, locks, and workspace tree',
      category: 'Bridge',
      icon: RefreshCw,
      keywords: ['refresh', 'sync', 'locks'],
      action: () => void ideStore.refreshContext(),
    },
    {
      id: 'generate-compile-commands',
      label: 'Generate compile_commands.json',
      description: 'Export CMake compilation database for clangd',
      category: 'CMake',
      icon: Code2,
      keywords: ['cmake', 'clangd', 'cpp', 'compile'],
      action: () => {
        const ws = ideStore.workspacePath();
        ideStore.setBottomTab('output');
        if (ws) {
          void ideStore.runCmakeCompileCommands(ws);
        } else {
          ideStore.appendOutputLog(
            '[CMake] Open a workspace folder before generating compile_commands.json'
          );
        }
      },
    },
  ]);

  const handleSaveTab = async (force = false) => {
    if (saving()) return;
    setSaving(true);
    try {
      await editorStore.saveActiveTab(force);
    } finally {
      setSaving(false);
    }
  };

  const handleForceUnlockActive = async () => {
    const tab = activeTab();
    const lock = activeTabLock();
    if (!tab || !lock) return;
    setForceUnlockedIds((prev) => ({ ...prev, [tab.id]: true }));
    await ideStore.forceUnlock(lock.resource);
  };

  const handleOpenKanban = () => {
    const pid = ideStore.activeProjectId() || 'default';
    editorStore.openKanbanTab(pid, ideStore.workspaceName());
  };

  const refreshMarketplace = async (
    query = '',
    category: MarketplaceCategoryFilter = 'all'
  ) => {
    try {
      const [results, installed] = await Promise.all([
        ideApi.marketplaceSearch(query || null, category === 'all' ? null : category),
        ideApi.marketplaceListInstalled(),
      ]);
      if (results.length > 0 || query.trim().length > 0 || category !== 'all') {
        setMarketplaceItems(results);
      }
      setInstalledPackageIds(installed.map((pkg) => pkg.id));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      ideStore.appendOutputLog(`[Marketplace] Search failed: ${msg}`);
    }
  };

  const handleMarketplaceInstall = (item: MarketplaceItem) => {
    setInstalledPackageIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
    ideStore.appendOutputLog(`[Marketplace] Installed ${item.id} v${item.version}`);
  };

  const handleMarketplaceImportVsix = async (manifestJson?: string) => {
    const raw =
      manifestJson ??
      (typeof window !== 'undefined'
        ? window.prompt('Paste declarative .vsix manifest JSON (themes/grammars only):') ?? ''
        : '');
    if (!raw.trim()) return;
    const pkg = await ideApi.marketplaceImportVsix(raw);
    setInstalledPackageIds((prev) => (prev.includes(pkg.id) ? prev : [...prev, pkg.id]));
    ideStore.appendOutputLog(
      `[Marketplace] Imported declarative VSIX ${pkg.id} (${pkg.trust_level})`
    );
  };

  return (
    <div class="full-ide-shell" data-testid="full-ide-view">
      <div class="full-ide-body">
        {/* Zone 1: Activity Bar */}
        <nav class="activity-bar" aria-label="IDE Activity Bar">
          <div class="activity-bar-top">
            <button
              type="button"
              class="activity-btn"
              classList={{ 'is-active': ideStore.activeActivityPanel() === 'explorer' }}
              data-testid="activity-explorer"
              onClick={() => ideStore.setActiveActivityPanel('explorer')}
              title="Explorer (Files & Noven Tree)"
              aria-label="Explorer"
            >
              <FolderTree size={18} />
            </button>

            <button
              type="button"
              class="activity-btn"
              classList={{ 'is-active': ideStore.activeActivityPanel() === 'search' }}
              data-testid="activity-search"
              onClick={() => ideStore.setActiveActivityPanel('search')}
              title="Search & TODO(@noven) Scanner"
              aria-label="Search"
            >
              <Search size={18} />
            </button>

            <button
              type="button"
              class="activity-btn"
              classList={{ 'is-active': ideStore.activeActivityPanel() === 'git' }}
              data-testid="activity-git"
              onClick={() => ideStore.setActiveActivityPanel('git')}
              title="Git & IDE-05 3-Way Diff Conflicts"
              aria-label="Git and Conflicts"
            >
              <GitBranch size={18} />
              <Show when={ideStore.conflicts().length > 0}>
                <span class="activity-badge">{ideStore.conflicts().length}</span>
              </Show>
            </button>

            <button
              type="button"
              class="activity-btn"
              classList={{ 'is-active': ideStore.activeActivityPanel() === 'debug' }}
              data-testid="activity-debug"
              onClick={() => ideStore.setActiveActivityPanel('debug')}
              title="Run & Debug (DAP)"
              aria-label="Debugger"
            >
              <Bug size={18} />
            </button>

            <button
              type="button"
              class="activity-btn"
              classList={{ 'is-active': ideStore.activeActivityPanel() === 'marketplace' }}
              data-testid="activity-marketplace"
              onClick={() => {
                ideStore.setActiveActivityPanel('marketplace');
                void refreshMarketplace();
              }}
              title="Marketplace & Declarative VSIX"
              aria-label="Marketplace"
            >
              <Package size={18} />
            </button>

            <button
              type="button"
              class="activity-btn"
              classList={{ 'is-active': ideStore.activeActivityPanel() === 'extensions' }}
              data-testid="activity-extensions"
              onClick={() => ideStore.setActiveActivityPanel('extensions')}
              title="WASM Extensions Sandbox Permissions"
              aria-label="Extensions Sandbox"
            >
              <Puzzle size={18} />
            </button>

            <button
              type="button"
              class="activity-btn"
              data-testid="activity-kanban"
              onClick={handleOpenKanban}
              title="Open Project Kanban Tab"
              aria-label="Open Kanban Tab"
            >
              <KanbanIcon size={18} />
            </button>
          </div>

          <div class="activity-bar-bottom">
            <button
              type="button"
              class="activity-btn"
              classList={{ 'is-active': ideStore.showContextHud() }}
              onClick={() => ideStore.setShowContextHud(!ideStore.showContextHud())}
              title="Toggle Noven Context HUD"
              aria-label="Toggle Context HUD"
            >
              <PanelRight size={18} />
            </button>

            <button
              type="button"
              class="activity-btn"
              data-testid="activity-settings-btn"
              onClick={() => ideStore.setIdeSettingsOpen(true)}
              title="IDE Settings (Ctrl+,)"
              aria-label="IDE Settings"
            >
              <Settings size={18} />
            </button>
          </div>
        </nav>

        {/* Zone 2: Dual Explorer Sidebar */}
        <aside class="explorer-sidebar" data-testid="dual-explorer" aria-label="Workspace Explorer">
          <Show when={ideStore.activeActivityPanel() === 'explorer'}>
            <div class="explorer-switcher">
              <button
                type="button"
                class="explorer-switch-btn"
                classList={{ 'is-active': ideStore.explorerTab() === 'files' }}
                data-testid="explorer-tab-files"
                onClick={() => ideStore.setExplorerTab('files')}
              >
                Files
              </button>
              <button
                type="button"
                class="explorer-switch-btn"
                classList={{ 'is-active': ideStore.explorerTab() === 'noven' }}
                data-testid="explorer-tab-noven"
                onClick={() => ideStore.setExplorerTab('noven')}
              >
                Noven Tree
              </button>
            </div>

            <div class="explorer-head-row">
              <span class="explorer-ws-name">{ideStore.workspaceName()}</span>
              <button
                type="button"
                class="explorer-refresh-btn"
                onClick={() => {
                  const ws = ideStore.workspacePath();
                  if (ws) void ideStore.refreshWorkspaceFiles(ws);
                  void ideStore.refreshContext();
                }}
                title="Refresh workspace tree"
                aria-label="Refresh workspace tree"
              >
                <RefreshCw size={12} />
              </button>
            </div>

            <div class="explorer-tree-scroll">
              <Show when={ideStore.explorerTab() === 'files'}>
                <Show when={ideStore.workspaceTreeLoading()}>
                  <div class="explorer-status-row" role="status" aria-live="polite">
                    <LoaderCircle size={12} class="tree-node-spinner" />
                    <span>Loading workspace tree...</span>
                  </div>
                </Show>

                <Show when={ideStore.workspaceTreeError()}>
                  {(errMsg) => (
                    <div class="explorer-error-banner" role="alert">
                      <span class="explorer-error-msg">{errMsg()}</span>
                      <div class="explorer-error-actions">
                        <button
                          type="button"
                          class="hud-mini-btn"
                          onClick={() => {
                            const ws = ideStore.workspacePath();
                            if (ws) void ideStore.refreshWorkspaceTree(ws);
                          }}
                        >
                          Retry
                        </button>
                        <button
                          type="button"
                          class="hud-mini-btn"
                          data-testid="explorer-error-pick-folder-btn"
                          disabled={bindingFolder()}
                          onClick={() => void handleBindFolderToActiveProject()}
                        >
                          Wybierz folder projektu
                        </button>
                        <button
                          type="button"
                          class="hud-mini-btn hud-mini-btn--warn"
                          data-testid="explorer-error-clear-path-btn"
                          onClick={() => ideStore.clearWorkspacePath()}
                        >
                          Wyczyść ścieżkę
                        </button>
                      </div>
                    </div>
                  )}
                </Show>

                <Show
                  when={ideStore.workspaceTree().length > 0}
                  fallback={
                    <Show when={!ideStore.workspaceTreeLoading()}>
                      <div class="explorer-empty">
                        <p>
                          {!ideStore.workspacePath() && ideStore.activeProjectId()
                            ? 'Aktywny projekt nie ma jeszcze przypisanego folderu.'
                            : 'Open tabs are active in editor.'}
                        </p>
                        <Show
                          when={!ideStore.workspacePath()}
                          fallback={
                            <button
                              type="button"
                              class="hud-mini-btn"
                              onClick={handleOpenFolder}
                            >
                              Open Workspace Folder
                            </button>
                          }
                        >
                          <button
                            type="button"
                            class="hud-mini-btn"
                            disabled={bindingFolder()}
                            onClick={() => void handleBindFolderToActiveProject()}
                          >
                            {bindingFolder()
                              ? 'Wybieranie folderu...'
                              : 'Przypisz folder dla projektu'}
                          </button>
                        </Show>
                      </div>
                    </Show>
                  }
                >
                  <For each={ideStore.workspaceTree()}>
                    {(node) => (
                      <TreeBranch
                        node={node}
                        depth={0}
                        expandedMap={expandedDirs}
                        expandingMap={ideStore.expandingDirs}
                        onToggleDir={handleToggleDir}
                        onOpenFile={(n) => void handleOpenTreeFile(n)}
                        findLock={findLockForPath}
                      />
                    )}
                  </For>
                </Show>
              </Show>

              <Show when={ideStore.explorerTab() === 'noven'}>
                <Show
                  when={(ctx()?.notes_index.length ?? 0) > 0}
                  fallback={
                    <div class="explorer-empty">
                      No NovumText (.nvt) notes indexed for the active project yet.
                    </div>
                  }
                >
                  <For each={ctx()!.notes_index}>
                    {(note) => (
                      <button
                        type="button"
                        class="tree-node-row"
                        onClick={() => {
                          const target = note.file_path || `notes/${note.title}.nvt`;
                          void ideApi
                            .readWorkspaceFile(target)
                            .catch(() => `# ${note.title}\n`)
                            .then((content) => {
                              editorStore.openFileTab(target, content, {
                                title: `${note.title}.nvt`,
                                noteId: note.id,
                                projectId: ideStore.activeProjectId(),
                                updatedAt: note.updated_at,
                              });
                            });
                        }}
                      >
                        <Gem size={13} />
                        <span class="tree-node-name">{note.title}.nvt</span>
                      </button>
                    )}
                  </For>
                </Show>
              </Show>
            </div>
          </Show>

          <Show when={ideStore.activeActivityPanel() === 'search'}>
            <div class="sidebar-panel-stack">
              <div class="sidebar-panel-primary">
                <SearchPanel
                  rootPath={ideStore.workspacePath()}
                  onOpenHit={(filePath, line, col) => {
                    void editorStore.jumpToLine(filePath, line, col);
                  }}
                />
              </div>
              <Show when={ideStore.todoItems().length > 0}>
                <div class="sidebar-todo-section">
                  <div class="sidebar-group-title">
                    TODO(@noven) ({ideStore.todoItems().length})
                  </div>
                  <div class="sidebar-todo-list">
                    <For each={ideStore.todoItems()}>
                      {(todo) => (
                        <button
                          type="button"
                          class="sidebar-todo-row"
                          onClick={() => {
                            if (todo.task_id) {
                              ideStore.setSelectedAtomId(todo.task_id);
                              ideStore.setShowContextHud(true);
                            }
                            void editorStore.jumpToLine(todo.file_path, todo.line);
                          }}
                        >
                          <span class="sidebar-todo-title">{todo.title}</span>
                          <span class="sidebar-todo-meta">
                            {todo.rel_path ?? todo.file_path}:{todo.line}
                          </span>
                        </button>
                      )}
                    </For>
                  </div>
                </div>
              </Show>
            </div>
          </Show>

          <Show when={ideStore.activeActivityPanel() === 'git'}>
            <div class="sidebar-panel-stack">
              <Show when={ideStore.conflicts().length > 0}>
                <div class="sidebar-conflicts-section">
                  <div class="sidebar-group-title">3-Way Sync Conflicts</div>
                  <For each={ideStore.conflicts()}>
                    {(conflict) => (
                      <button
                        type="button"
                        class="sidebar-todo-row sidebar-todo-row--conflict"
                        onClick={() => editorStore.openConflictTab(conflict)}
                      >
                        <span class="sidebar-todo-title">
                          {conflict.resource_path ?? conflict.endpoint}
                        </span>
                        <span class="sidebar-todo-meta">Open IDE-05 3-Way Diff</span>
                      </button>
                    )}
                  </For>
                </div>
              </Show>
              <GitPanel
                rootPath={ideStore.workspacePath()}
                onChanged={() => {
                  const ws = ideStore.workspacePath();
                  if (ws) void ideStore.refreshWorkspaceFiles(ws);
                }}
              />
            </div>
          </Show>

          <Show when={ideStore.activeActivityPanel() === 'debug'}>
            <DebugPanel />
          </Show>

          <Show when={ideStore.activeActivityPanel() === 'marketplace'}>
            <MarketplacePanel
              items={marketplaceItems()}
              installedIds={installedPackageIds()}
              onSearch={(query, category) => void refreshMarketplace(query, category)}
              onInstall={handleMarketplaceInstall}
              onImportVsix={handleMarketplaceImportVsix}
            />
          </Show>

          <Show when={ideStore.activeActivityPanel() === 'extensions'}>
            <ExtensionsPermissionsPanel />
          </Show>

          {/* Pinned ACTIVE ISKRA ATOMS card */}
          <div class="sidebar-pinned-atoms" data-testid="sidebar-iskra-atoms">
            <div class="sidebar-pinned-header">
              <span>ACTIVE ISKRA ATOMS</span>
              <span class="hud-count-badge">{openAtoms().length}</span>
            </div>
            <Show
              when={openAtoms().length > 0}
              fallback={<div class="explorer-empty">No active sprint atoms.</div>}
            >
              <div class="sidebar-pinned-list">
                <For each={openAtoms().slice(0, 4)}>
                  {({ id, task }) => (
                    <button
                      type="button"
                      class="sidebar-atom-item"
                      onClick={() => {
                        ideStore.setSelectedAtomId(task.short_id || id);
                        ideStore.setShowContextHud(true);
                      }}
                    >
                      <span class="sidebar-atom-id">#{task.short_id || id.slice(0, 6)}</span>
                      <span class="sidebar-atom-title">{task.title}</span>
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </div>
        </aside>

        {/* Zone 3 + Zone 4: Center Column (Editor + Bottom Panel) */}
        <div class="full-center-column">
          <div class="full-editor-header">
            <Show when={ideStore.showTabs()}>
              <div class="lite-tabs" role="tablist" aria-label="Full IDE tabs">
                <For each={editorStore.tabs()}>
                  {(tab) => {
                    const isActive = () => tab.id === activeTab()?.id;
                    return (
                      <div
                        role="tab"
                        aria-selected={isActive()}
                        data-testid={`full-tab-${tab.id}`}
                        class={`lite-tab ${isActive() ? 'is-active' : ''}`}
                        onClick={() => editorStore.setActiveTabId(tab.id)}
                      >
                        <Show when={tab.kind === 'kanban'}>
                          <KanbanIcon size={13} />
                        </Show>
                        <Show when={tab.kind === 'conflict'}>
                          <GitCompare size={13} />
                        </Show>
                        <Show when={(tab.kind ?? 'editor') === 'editor'}>
                          <Show when={tab.format === 'nvt'} fallback={<FileText size={13} />}>
                            <Gem size={13} />
                          </Show>
                        </Show>
                        <span class="lite-tab-title">
                          {tab.title}
                          {tab.dirty ? ' *' : ''}
                        </span>
                        <Show when={tab.lockedBy}>
                          <Lock size={11} />
                        </Show>
                        <Show when={editorStore.tabs().length > 1}>
                          <button
                            type="button"
                            class="lite-tab-close"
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
                  onClick={() => editorStore.addUntitledTab()}
                  title="New Note Tab"
                  aria-label="New Tab"
                >
                  <Plus size={13} />
                </button>
              </div>
            </Show>

            <div class="full-editor-actions">
              <Show when={isPreviewableTab()}>
                <div class="view-switcher" role="group" aria-label="Editor layout mode">
                  <button
                    type="button"
                    class={`view-switch-btn ${editorStore.splitMode() === 'code' ? 'is-active' : ''}`}
                    onClick={() => editorStore.setSplitMode('code')}
                  >
                    <Code2 size={12} />
                    <span>Code</span>
                  </button>
                  <button
                    type="button"
                    class={`view-switch-btn ${editorStore.splitMode() === 'split' ? 'is-active' : ''}`}
                    onClick={() => editorStore.setSplitMode('split')}
                  >
                    <Columns2 size={12} />
                    <span>Split</span>
                  </button>
                  <button
                    type="button"
                    class={`view-switch-btn ${editorStore.splitMode() === 'preview' ? 'is-active' : ''}`}
                    onClick={() => editorStore.setSplitMode('preview')}
                  >
                    <Eye size={12} />
                    <span>Preview</span>
                  </button>
                </div>
              </Show>

              <Show when={(activeTab()?.kind ?? 'editor') === 'editor'}>
                <button
                  type="button"
                  class="lite-icon-btn"
                  data-testid="full-save-btn"
                  disabled={saving()}
                  onClick={() => {
                    const tab = activeTab();
                    if (tab) void handleSaveTab(Boolean(forceUnlockedIds()[tab.id]));
                  }}
                >
                  <Save size={13} />
                  <span>Save</span>
                </button>
              </Show>

              <button
                type="button"
                class="lite-expand-btn"
                onClick={() => void ideStore.openCurrentInNovenApp()}
              >
                <ExternalLink size={13} />
                <span>Open in Noven App</span>
              </button>

              <button
                type="button"
                class="lite-icon-btn"
                data-testid="full-switch-to-lite"
                onClick={() => ideStore.switchMode('lite')}
              >
                <Zap size={13} />
                <span>Return to Noven Lite</span>
              </button>
            </div>
          </div>

          <Show when={activeTab()}>
            {(tab) => (
              <div class="full-breadcrumb-bar">
                <span>
                  {ideStore.workspaceName()} &gt; {tab().path}
                </span>
                <Show when={ideStore.selectedAtomId()}>
                  {(aid) => (
                    <span class="breadcrumb-atom">
                      <Atom size={11} />
                      <span>#{aid()}</span>
                    </span>
                  )}
                </Show>
              </div>
            )}
          </Show>

          {/* Soft-Readonly Lock Guard Banner */}
          <Show
            when={
              activeTab() && !forceUnlockedIds()[activeTab()!.id]
                ? activeTabLock()
                : null
            }
          >
            {(lock) => (
              <div class="soft-readonly-banner" data-testid="soft-readonly-badge">
                <div class="soft-readonly-banner-left">
                  <ShieldAlert size={14} />
                  <span>
                    Soft-Readonly ({lock().locked_by}) — locked until {lock().until}
                  </span>
                </div>
                <button
                  type="button"
                  class="conflict-unlock-btn"
                  data-testid="full-force-unlock-btn"
                  onClick={() => void handleForceUnlockActive()}
                >
                  <Unlock size={12} />
                  <span>Force Unlock</span>
                </button>
              </div>
            )}
          </Show>

          {/* Main Editor / Kanban / Conflict Area */}
          <main class="full-editor-stage">
            <Show when={activeTab()?.kind === 'kanban'}>
              <KanbanTabView projectId={activeTab()!.projectId} />
            </Show>

            <Show when={activeTab()?.kind === 'conflict' && activeTab()?.conflictId}>
              <ConflictDiffView conflictId={activeTab()!.conflictId!} />
            </Show>

            <Show when={activeAdvisory()}>
              {(advisory) => (
                <LanguageSuggestionBanner
                  advisory={advisory()}
                  onSearchMarketplace={(q) => {
                    ideStore.setActiveActivityPanel('marketplace');
                    void refreshMarketplace(q);
                  }}
                  onOpenSettings={() => ideStore.setIdeSettingsOpen(true)}
                  onDismiss={() =>
                    setDismissedAdvisoryIds((prev) => ({
                      ...prev,
                      [advisory().id]: true,
                    }))
                  }
                />
              )}
            </Show>

            <Show when={(activeTab()?.kind ?? 'editor') === 'editor' && activeTab()}>
              {(tab) => (
                <div class="full-editor-split">
                  <Show when={!isPreviewableTab() || editorStore.splitMode() !== 'preview'}>
                    <div class="full-cm6-pane" data-testid="full-editor-pane">
                      <NovenEditor
                        value={tab().content}
                        session={editorStore.getSession(tab().id)}
                        sessionKey={tab().id}
                        onSessionSave={editorStore.saveSession}
                        onViewReady={(view) => editorStore.registerEditorView(tab().id, view)}
                        syntaxTokens={editorStore.syntaxTokens()}
                        format={tab().language ?? tab().format}
                        readOnly={isTabReadOnly(tab())}
                        wordWrap={ideStore.editorWordWrap()}
                        lineNumbers={ideStore.editorLineNumbers()}
                        fontSize={ideStore.editorFontSize()}
                        fontFamily={ideStore.editorFontFamily()}
                        extraExtensions={editorExtraExtensions()}
                        onChange={(nextVal) => editorStore.updateTabContent(tab().id, nextVal)}
                      />
                    </div>
                  </Show>

                  <Show when={isPreviewableTab() && editorStore.splitMode() !== 'code'}>
                    <div class="full-krystalizacja-pane" data-testid="full-preview-pane">
                      <div class="krystalizacja-head">
                        <Gem size={13} />
                        <span>{tab().path} Krystalizacja</span>
                      </div>
                      <div class="krystalizacja-body" innerHTML={previewHtml()} />
                    </div>
                  </Show>
                </div>
              )}
            </Show>
          </main>

          {/* Zone 4: Bottom Panel */}
          <TerminalPanel />
        </div>

        {/* Zone 5: Right Context HUD */}
        <Show when={ideStore.showContextHud()}>
          <ContextHudPanel />
        </Show>
      </div>

      <Show when={ideStore.showStatusBar()}>
        <StatusBar />
      </Show>

      <IdeCommandPalette
        open={paletteOpen()}
        mode={paletteMode()}
        commands={paletteCommands()}
        files={ideStore.workspaceTree()}
        onClose={() => setPaletteOpen(false)}
        onModeChange={setPaletteMode}
        onSelectFile={(file) => void handleSelectQuickOpenFile(file)}
      />
    </div>
  );
};

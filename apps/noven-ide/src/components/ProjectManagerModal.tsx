import {
  type Component,
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from 'solid-js';
import Check from 'lucide-solid/icons/check';
import AlertCircle from 'lucide-solid/icons/circle-alert';
import Folder from 'lucide-solid/icons/folder';
import FolderOpen from 'lucide-solid/icons/folder-open';
import FolderPen from 'lucide-solid/icons/folder-pen';
import FolderPlus from 'lucide-solid/icons/folder-plus';
import GitBranch from 'lucide-solid/icons/git-branch';
import Link from 'lucide-solid/icons/link';
import LoaderCircle from 'lucide-solid/icons/loader-circle';
import RefreshCw from 'lucide-solid/icons/refresh-cw';
import Sparkles from 'lucide-solid/icons/sparkles';
import Trash from 'lucide-solid/icons/trash';
import X from 'lucide-solid/icons/x';
import { ideApi, isTauriRuntime } from '../services/ideApi';
import { ideStore } from '../stores/ideStore';
import { getMappedProjectFolder } from '../utils/idePersistence';
import type { ProjectSummary, RecentWorkspace } from '../types/ide';

export type ProjectManagerTab = 'projects' | 'create';

export type ProjectTemplateId =
  | 'blank'
  | 'rust'
  | 'typescript'
  | 'python'
  | 'godot-csharp'
  | 'cpp-cmake'
  | 'go-service';

export interface ProjectManagerModalProps {
  open: boolean;
  onClose: () => void;
  onProjectOpened?: (path: string) => void;
}

interface MergedProjectRow {
  key: string;
  name: string;
  path: string;
  recentPath?: string;
  openPath: string | null;
  projectId: string | null;
  hasLocalFolder: boolean;
  stack: string;
  sourceLabel: string;
  isActive: boolean;
  isRecent: boolean;
  lastOpened?: string;
}

interface DiscoveredProjectLike {
  name: string;
  path: string;
  stack: string;
  has_git: boolean;
  markers: string[];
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

function safeFindSuggestedFolder(projectName: string): DiscoveredProjectLike | null {
  if (!projectName.trim()) return null;
  try {
    const fn = ideStore.findSuggestedLocalFolder;
    if (typeof fn !== 'function') return null;
    return fn(projectName) ?? null;
  } catch {
    return null;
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

function safeGetMappedFolder(projectId: string | null | undefined): string | null {
  if (!projectId) return null;
  try {
    const mapped =
      typeof getMappedProjectFolder === 'function'
        ? getMappedProjectFolder(projectId)
        : null;
    return mapped && mapped.trim() ? mapped.trim() : null;
  } catch {
    return null;
  }
}

const TEMPLATE_OPTIONS: ReadonlyArray<{
  value: ProjectTemplateId;
  label: string;
}> = [
  { value: 'blank', label: 'Pusty projekt (blank)' },
  { value: 'rust', label: 'Rust / Cargo (rust)' },
  { value: 'typescript', label: 'TypeScript / Node (typescript)' },
  { value: 'python', label: 'Python (python)' },
  { value: 'godot-csharp', label: 'Godot 4 / C# (godot-csharp)' },
  { value: 'cpp-cmake', label: 'C++ / CMake (cpp-cmake)' },
  { value: 'go-service', label: 'Go Service (go-service)' },
];

function normalizePathKey(path: string): string {
  return path.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function basenameFromPath(path: string): string {
  const norm = path.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = norm.split('/');
  return parts[parts.length - 1] || path.trim();
}

function previewJoinedPath(parentDir: string, name: string): string {
  const parent = parentDir.trim().replace(/[\\/]+$/, '');
  const child = name.trim().replace(/^[\\/]+/, '');
  if (!parent || !child) return '';
  const sep = parent.includes('\\') && !parent.includes('/') ? '\\' : '/';
  return `${parent}${sep}${child}`;
}

export const ProjectManagerModal: Component<ProjectManagerModalProps> = (props) => {
  const [activeTab, setActiveTab] = createSignal<ProjectManagerTab>('projects');
  const [novenProjects, setNovenProjects] = createSignal<ProjectSummary[]>([]);
  const [loadingProjects, setLoadingProjects] = createSignal(false);
  const [pickerBusy, setPickerBusy] = createSignal(false);
  const [pickingFolderForId, setPickingFolderForId] = createSignal<string | null>(null);
  const [mappingRevision, setMappingRevision] = createSignal(0);
  const [openingKey, setOpeningKey] = createSignal<string | null>(null);
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);
  const [statusMsg, setStatusMsg] = createSignal<string | null>(null);

  // Create project form state
  const [projectName, setProjectName] = createSignal('');
  const [parentDir, setParentDir] = createSignal('');
  const [template, setTemplate] = createSignal<ProjectTemplateId>('blank');
  const [initGit, setInitGit] = createSignal(true);
  const [creating, setCreating] = createSignal(false);

  const isBusy = createMemo(
    () =>
      pickerBusy() ||
      pickingFolderForId() !== null ||
      openingKey() !== null ||
      creating()
  );

  const loadNovenProjects = async () => {
    setLoadingProjects(true);
    try {
      const list = await ideApi.listProjectsBridge();
      if (Array.isArray(list)) {
        setNovenProjects(list.filter((p) => !p.is_archived));
      } else {
        setNovenProjects([]);
      }
    } catch {
      setNovenProjects([]);
    } finally {
      setLoadingProjects(false);
    }
  };

  createEffect(() => {
    if (props.open) {
      setErrorMsg(null);
      setStatusMsg(null);
      setOpeningKey(null);
      void loadNovenProjects();
      void safeDiscoverLocalProjects();
    }
  });

  createEffect(() => {
    if (!props.open || typeof window === 'undefined') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        props.onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    onCleanup(() => {
      window.removeEventListener('keydown', handleKeyDown);
    });
  });

  const mergedRows = createMemo<MergedProjectRow[]>(() => {
    mappingRevision();
    const activePath = ideStore.workspacePath();
    const activePathKey = activePath ? normalizePathKey(activePath) : '';
    const activeProjId = ideStore.activeProjectId();

    const rowsByPath = new Map<string, MergedProjectRow>();
    const rowsByProjectId = new Map<string, MergedProjectRow>();
    const out: MergedProjectRow[] = [];

    const recents: RecentWorkspace[] = ideStore.recentWorkspaces();
    for (const ws of recents) {
      const isVirtual = ws.path.startsWith('noven://');
      const mappedFolder = isVirtual ? safeGetMappedFolder(ws.projectId) : null;
      const resolvedOpenPath = isVirtual ? mappedFolder : ws.path.trim() || null;
      const displayPath = resolvedOpenPath || ws.path;
      const norm = displayPath ? normalizePathKey(displayPath) : '';
      const isActive = Boolean(
        (activePathKey && norm === activePathKey) ||
          (activeProjId && ws.projectId && ws.projectId === activeProjId)
      );
      const row: MergedProjectRow = {
        key: `recent:${norm || ws.id}`,
        name: ws.name,
        path: displayPath,
        recentPath: ws.path,
        openPath: resolvedOpenPath,
        projectId: ws.projectId ?? null,
        hasLocalFolder: Boolean(resolvedOpenPath),
        stack: ws.stack || 'Workspace',
        sourceLabel: ws.projectId ? 'Noven App' : 'Ostatni',
        isActive,
        isRecent: true,
        lastOpened: ws.lastOpened,
      };
      if (norm) rowsByPath.set(norm, row);
      if (row.projectId) rowsByProjectId.set(row.projectId, row);
      out.push(row);
    }

    for (const proj of novenProjects()) {
      const dir = proj.project_dir?.trim() || '';
      const mappedDir = dir ? null : safeGetMappedFolder(proj.id);
      const resolvedDir = dir || mappedDir || '';
      const norm = resolvedDir ? normalizePathKey(resolvedDir) : '';
      const existing =
        (norm ? rowsByPath.get(norm) : undefined) ?? rowsByProjectId.get(proj.id);

      if (existing) {
        if (!existing.projectId) {
          existing.projectId = proj.id;
        }
        if (!existing.hasLocalFolder && resolvedDir) {
          existing.path = resolvedDir;
          existing.openPath = resolvedDir;
          existing.hasLocalFolder = true;
        }
        existing.sourceLabel = 'Noven App';
        if (activeProjId && proj.id === activeProjId) {
          existing.isActive = true;
        }
        continue;
      }

      const displayPath = resolvedDir || `noven://project/${proj.id}`;
      const isActive = Boolean(
        (activeProjId && proj.id === activeProjId) ||
          (activePathKey && norm && norm === activePathKey)
      );
      const row: MergedProjectRow = {
        key: `noven:${proj.id}`,
        name: proj.name,
        path: displayPath,
        openPath: resolvedDir || null,
        projectId: proj.id,
        hasLocalFolder: Boolean(resolvedDir),
        stack: proj.short_desc?.trim() || 'Projekt Noven',
        sourceLabel: 'Noven App',
        isActive,
        isRecent: false,
        lastOpened: proj.last_opened_at ? 'Noven App' : undefined,
      };
      if (norm) rowsByPath.set(norm, row);
      rowsByProjectId.set(proj.id, row);
      out.push(row);
    }

    if (activePath && activePathKey && !rowsByPath.has(activePathKey)) {
      out.unshift({
        key: `active:${activePathKey}`,
        name: ideStore.workspaceName() || basenameFromPath(activePath),
        path: activePath,
        openPath: activePath,
        projectId: activeProjId ?? null,
        hasLocalFolder: true,
        stack: 'Workspace',
        sourceLabel: 'Bieżący',
        isActive: true,
        isRecent: false,
      });
    }

    out.sort((a, b) => Number(b.isActive) - Number(a.isActive));
    return out;
  });

  const unlistedDiscovered = createMemo<DiscoveredProjectLike[]>(() => {
    const listed = new Set<string>();
    const activePath = ideStore.workspacePath();
    if (activePath) {
      listed.add(normalizePathKey(activePath));
    }
    for (const row of mergedRows()) {
      if (row.openPath) {
        listed.add(normalizePathKey(row.openPath));
      }
      if (row.path && !row.path.startsWith('noven://')) {
        listed.add(normalizePathKey(row.path));
      }
    }
    const seen = new Set<string>();
    const out: DiscoveredProjectLike[] = [];
    for (const proj of safeDiscoveredProjects()) {
      if (!proj?.path?.trim()) continue;
      const key = normalizePathKey(proj.path);
      if (listed.has(key) || seen.has(key)) continue;
      seen.add(key);
      out.push(proj);
    }
    return out;
  });

  const targetPreviewPath = createMemo(() =>
    previewJoinedPath(parentDir(), projectName())
  );

  const handleRefreshDiscovery = () => {
    setErrorMsg(null);
    void loadNovenProjects();
    void safeDiscoverLocalProjects();
  };

  const handleOpenFolderFromDisk = async () => {
    if (isBusy()) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setPickerBusy(true);
    try {
      const folder = await ideApi.pickWorkspaceFolder();
      if (!folder) return;
      await ideStore.openWorkspace(folder, null, 'full');
      props.onProjectOpened?.(folder);
      props.onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPickerBusy(false);
    }
  };

  const handleOpenRow = async (row: MergedProjectRow) => {
    if (isBusy()) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setOpeningKey(row.key);
    try {
      await ideStore.openWorkspace(row.openPath, row.projectId ?? null, 'full');
      if (row.openPath) {
        props.onProjectOpened?.(row.openPath);
      }
      props.onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setOpeningKey(null);
    }
  };

  const handleOpenDiscovered = async (proj: DiscoveredProjectLike) => {
    if (isBusy()) return;
    const key = `discovered:${normalizePathKey(proj.path)}`;
    setErrorMsg(null);
    setStatusMsg(null);
    setOpeningKey(key);
    try {
      await ideStore.openWorkspace(proj.path, null, 'full');
      props.onProjectOpened?.(proj.path);
      props.onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setOpeningKey(null);
    }
  };

  const handleBindFolderForRow = async (event: MouseEvent, row: MergedProjectRow) => {
    event.stopPropagation();
    if (!row.projectId || isBusy()) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setPickingFolderForId(row.projectId);
    setPickerBusy(true);
    try {
      const picked = await ideApi.pickWorkspaceFolder();
      if (!picked) return;
      await ideStore.bindFolderToProject(row.projectId, picked);
      setMappingRevision((n) => n + 1);
      setStatusMsg(`Przypisano folder do projektu „${row.name}”.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPickingFolderForId(null);
      setPickerBusy(false);
    }
  };

  const handleBindSuggestedFolder = async (
    event: MouseEvent,
    row: MergedProjectRow,
    match: DiscoveredProjectLike
  ) => {
    event.stopPropagation();
    if (!row.projectId || isBusy()) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setPickingFolderForId(row.projectId);
    setPickerBusy(true);
    try {
      await ideStore.bindFolderToProject(row.projectId, match.path);
      setMappingRevision((n) => n + 1);
      setStatusMsg(`Połączono projekt „${row.name}” z folderem ${match.name}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPickingFolderForId(null);
      setPickerBusy(false);
    }
  };

  const handleRemoveRecent = (event: MouseEvent, path: string) => {
    event.stopPropagation();
    if (isBusy()) return;
    ideStore.removeRecentWorkspace(path);
  };

  const handleBrowseParentDir = async () => {
    if (isBusy()) return;
    setErrorMsg(null);
    setPickerBusy(true);
    try {
      const folder = await ideApi.pickWorkspaceFolder();
      if (folder) {
        setParentDir(folder);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPickerBusy(false);
    }
  };

  const handleCreateProject = async (event: Event) => {
    event.preventDefault();
    if (creating()) return;

    const trimmedName = projectName().trim();
    const trimmedParent = parentDir().trim();

    if (!trimmedName) {
      setErrorMsg('Podaj nazwę projektu.');
      return;
    }
    if (!trimmedParent) {
      setErrorMsg('Wybierz folder nadrzędny dla nowego projektu.');
      return;
    }
    if (!isTauriRuntime()) {
      setErrorMsg(
        'Tworzenie projektów wymaga środowiska desktopowego Tauri (komenda create_workspace_project jest niedostępna w przeglądarce).'
      );
      return;
    }

    setErrorMsg(null);
    setCreating(true);
    try {
      const res = await ideApi.createWorkspaceProject(
        trimmedParent,
        trimmedName,
        template(),
        initGit()
      );
      await ideStore.openWorkspace(res.project_path, null, 'full');
      props.onProjectOpened?.(res.project_path);
      props.onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const handleBackdropClick = (event: MouseEvent) => {
    if (event.target === event.currentTarget) {
      props.onClose();
    }
  };

  const tabButtonStyle = (isSelected: boolean) => ({
    display: 'inline-flex',
    'align-items': 'center',
    gap: '6px',
    padding: '7px 12px',
    'border-radius': '7px',
    'font-size': '12px',
    'font-weight': isSelected ? '600' : '500',
    border: isSelected
      ? '1px solid var(--accent, #6366f1)'
      : '1px solid transparent',
    background: isSelected
      ? 'var(--accent-subtle, rgba(99, 102, 241, 0.15))'
      : 'transparent',
    color: isSelected
      ? 'var(--text-primary, #e4e1e6)'
      : 'var(--text-secondary, #c7c4d7)',
    cursor: 'pointer',
    transition: 'background 120ms ease, color 120ms ease, border-color 120ms ease',
  });

  const inputStyle = {
    width: '100%',
    padding: '8px 10px',
    'border-radius': '7px',
    border: '1px solid var(--border, #2a2a3a)',
    background: 'var(--bg-primary, #131316)',
    color: 'var(--text-primary, #e4e1e6)',
    'font-size': '13px',
    outline: 'none',
  };

  const labelStyle = {
    'font-size': '12px',
    'font-weight': '600',
    color: 'var(--text-secondary, #c7c4d7)',
  };

  return (
    <Show when={props.open}>
      <div
        class="ide-project-modal-backdrop"
        data-testid="project-manager-backdrop"
        onClick={handleBackdropClick}
        style={{
          position: 'fixed',
          inset: '0',
          'z-index': 'var(--z-modal, 1150)',
          display: 'flex',
          'align-items': 'center',
          'justify-content': 'center',
          padding: '16px',
          background: 'var(--bg-overlay, rgba(0, 0, 0, 0.72))',
          'backdrop-filter': 'blur(4px)',
        }}
      >
        <div
          class="ide-project-modal"
          data-testid="project-manager-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Menedżer projektów"
          style={{
            width: 'min(720px, calc(100vw - 32px))',
            'max-height': 'min(660px, 86vh)',
            display: 'flex',
            'flex-direction': 'column',
            overflow: 'hidden',
            'border-radius': 'var(--radius-lg, 12px)',
            border: '1px solid var(--border, #2a2a3a)',
            background: 'var(--bg-secondary, #1f1f22)',
            color: 'var(--text-primary, #e4e1e6)',
            'box-shadow': 'var(--shadow-modal, 0 24px 64px rgba(0, 0, 0, 0.7))',
            'font-family': 'var(--font-ui, inherit)',
          }}
        >
          {/* Header */}
          <div
            style={{
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'space-between',
              gap: '12px',
              padding: '12px 16px',
              background: 'var(--bg-tertiary, #252532)',
              'border-bottom': '1px solid var(--border, #2a2a3a)',
            }}
          >
            <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'min-width': '0' }}>
              <FolderOpen size={16} style={{ color: 'var(--accent, #6366f1)', 'flex-shrink': '0' }} />
              <span style={{ 'font-size': '14px', 'font-weight': '600' }}>Projekty</span>
            </div>

            <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
              <button
                type="button"
                data-testid="pm-open-disk-btn"
                disabled={isBusy()}
                onClick={() => void handleOpenFolderFromDisk()}
                style={{
                  display: 'inline-flex',
                  'align-items': 'center',
                  gap: '6px',
                  padding: '5px 10px',
                  'border-radius': '6px',
                  'font-size': '12px',
                  'font-weight': '500',
                  border: '1px solid var(--border, #2a2a3a)',
                  background: 'var(--bg-secondary, #1f1f22)',
                  color: 'var(--text-primary, #e4e1e6)',
                  cursor: isBusy() ? 'wait' : 'pointer',
                  opacity: isBusy() ? '0.7' : '1',
                }}
              >
                <FolderOpen size={13} />
                <span>Otwórz folder z dysku</span>
              </button>

              <button
                type="button"
                data-testid="pm-close-btn"
                title="Zamknij (Esc)"
                aria-label="Zamknij menedżer projektów"
                onClick={() => props.onClose()}
                style={{
                  display: 'inline-flex',
                  'align-items': 'center',
                  'justify-content': 'center',
                  width: '28px',
                  height: '28px',
                  'border-radius': '6px',
                  border: '1px solid transparent',
                  background: 'transparent',
                  color: 'var(--text-secondary, #c7c4d7)',
                  cursor: 'pointer',
                }}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Tab bar */}
          <div
            role="tablist"
            aria-label="Widoki menedżera projektów"
            style={{
              display: 'flex',
              'align-items': 'center',
              gap: '6px',
              padding: '10px 16px',
              background: 'var(--bg-primary, #131316)',
              'border-bottom': '1px solid var(--border, #2a2a3a)',
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab() === 'projects'}
              data-testid="pm-tab-projects"
              onClick={() => {
                setErrorMsg(null);
                setStatusMsg(null);
                setActiveTab('projects');
              }}
              style={tabButtonStyle(activeTab() === 'projects')}
            >
              <Folder size={13} />
              <span>Projekty w użyciu i ostatnie</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab() === 'create'}
              data-testid="pm-tab-create"
              onClick={() => {
                setErrorMsg(null);
                setStatusMsg(null);
                setActiveTab('create');
              }}
              style={tabButtonStyle(activeTab() === 'create')}
            >
              <FolderPlus size={13} />
              <span>Utwórz nowy projekt</span>
            </button>
          </div>

          {/* Body */}
          <div
            style={{
              flex: '1',
              'overflow-y': 'auto',
              padding: '14px 16px',
              display: 'flex',
              'flex-direction': 'column',
              gap: '12px',
            }}
          >
            <Show when={errorMsg()}>
              {(msg) => (
                <div
                  role="alert"
                  data-testid="pm-error-banner"
                  style={{
                    padding: '8px 12px',
                    'border-radius': '7px',
                    'font-size': '12px',
                    border: '1px solid rgba(244, 63, 94, 0.45)',
                    background: 'rgba(244, 63, 94, 0.12)',
                    color: 'var(--text-primary, #e4e1e6)',
                  }}
                >
                  {msg()}
                </div>
              )}
            </Show>

            <Show when={statusMsg()}>
              {(msg) => (
                <div
                  role="status"
                  class="pm-status-banner"
                  data-testid="pm-status-banner"
                  style={{
                    display: 'inline-flex',
                    'align-items': 'center',
                    gap: '6px',
                    padding: '8px 12px',
                    'border-radius': '7px',
                    'font-size': '12px',
                    border: '1px solid rgba(34, 197, 94, 0.4)',
                    background: 'rgba(34, 197, 94, 0.12)',
                    color: 'var(--text-primary, #e4e1e6)',
                  }}
                >
                  <Check size={13} style={{ color: '#22c55e', 'flex-shrink': '0' }} />
                  <span>{msg()}</span>
                </div>
              )}
            </Show>

            {/* Tab 1: Projects */}
            <Show when={activeTab() === 'projects'}>
              <div
                style={{
                  display: 'flex',
                  'flex-direction': 'column',
                  gap: '8px',
                }}
                data-testid="pm-projects-list"
              >
                <div
                  style={{
                    display: 'flex',
                    'align-items': 'center',
                    'justify-content': 'space-between',
                    gap: '8px',
                  }}
                >
                  <span
                    style={{
                      'font-size': '11px',
                      'font-weight': '600',
                      'text-transform': 'uppercase',
                      'letter-spacing': '0.05em',
                      color: 'var(--text-muted, #908fa0)',
                    }}
                  >
                    Projekty i ostatnie ({mergedRows().length})
                  </span>
                  <button
                    type="button"
                    class="pm-refresh-discovery-btn"
                    data-testid="pm-refresh-discovery-btn"
                    title="Odśwież projekty i przeskanuj dysk"
                    disabled={safeDiscoveringProjects() || loadingProjects()}
                    onClick={handleRefreshDiscovery}
                    style={{
                      display: 'inline-flex',
                      'align-items': 'center',
                      gap: '5px',
                      padding: '4px 8px',
                      'border-radius': '6px',
                      'font-size': '11px',
                      'font-weight': '500',
                      border: '1px solid var(--border, #2a2a3a)',
                      background: 'var(--bg-primary, #131316)',
                      color: 'var(--text-secondary, #c7c4d7)',
                      cursor: safeDiscoveringProjects() || loadingProjects() ? 'wait' : 'pointer',
                      opacity: safeDiscoveringProjects() || loadingProjects() ? '0.75' : '1',
                    }}
                  >
                    <RefreshCw
                      size={12}
                      style={
                        safeDiscoveringProjects()
                          ? { animation: 'ide-spin 0.9s linear infinite' }
                          : undefined
                      }
                    />
                    <span>{safeDiscoveringProjects() ? 'Skanowanie...' : 'Odśwież'}</span>
                  </button>
                </div>

                <Show when={loadingProjects()}>
                  <div
                    style={{
                      display: 'inline-flex',
                      'align-items': 'center',
                      gap: '6px',
                      'font-size': '12px',
                      color: 'var(--text-muted, #908fa0)',
                    }}
                  >
                    <LoaderCircle size={13} />
                    <span>Ładowanie projektów z Noven App...</span>
                  </div>
                </Show>

                <Show
                  when={mergedRows().length > 0}
                  fallback={
                    <div
                      style={{
                        padding: '28px 16px',
                        'text-align': 'center',
                        'border-radius': '8px',
                        border: '1px dashed var(--border, #2a2a3a)',
                        color: 'var(--text-muted, #908fa0)',
                        'font-size': '13px',
                      }}
                    >
                      Brak ostatnich projektów. Otwórz folder z dysku lub utwórz nowy projekt.
                    </div>
                  }
                >
                  <For each={mergedRows()}>
                    {(row) => (
                      <div
                        data-testid={`pm-project-row-${row.key}`}
                        style={{
                          display: 'flex',
                          'align-items': 'center',
                          'justify-content': 'space-between',
                          gap: '12px',
                          padding: '10px 12px',
                          'border-radius': '8px',
                          border: row.isActive
                            ? '1px solid var(--accent, #6366f1)'
                            : '1px solid var(--border, #2a2a3a)',
                          background: row.isActive
                            ? 'var(--accent-subtle, rgba(99, 102, 241, 0.1))'
                            : 'var(--bg-primary, #131316)',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            'align-items': 'flex-start',
                            gap: '10px',
                            'min-width': '0',
                            flex: '1',
                          }}
                        >
                          <div
                            style={{
                              width: '28px',
                              height: '28px',
                              'border-radius': '7px',
                              display: 'inline-flex',
                              'align-items': 'center',
                              'justify-content': 'center',
                              'flex-shrink': '0',
                              background: 'var(--bg-tertiary, #252532)',
                              border: '1px solid var(--border, #2a2a3a)',
                              color: row.isActive
                                ? 'var(--accent, #6366f1)'
                                : 'var(--text-secondary, #c7c4d7)',
                            }}
                          >
                            <Show
                              when={row.sourceLabel === 'Noven App'}
                              fallback={<Folder size={14} />}
                            >
                              <Sparkles size={14} />
                            </Show>
                          </div>

                          <div style={{ 'min-width': '0', flex: '1' }}>
                            <div
                              style={{
                                display: 'flex',
                                'align-items': 'center',
                                gap: '6px',
                                'flex-wrap': 'wrap',
                              }}
                            >
                              <span
                                style={{
                                  'font-size': '13px',
                                  'font-weight': '600',
                                  color: 'var(--text-primary, #e4e1e6)',
                                }}
                              >
                                {row.name}
                              </span>

                              <Show when={row.isActive}>
                                <span
                                  data-testid="pm-active-badge"
                                  style={{
                                    display: 'inline-flex',
                                    'align-items': 'center',
                                    gap: '3px',
                                    padding: '1px 6px',
                                    'border-radius': '999px',
                                    'font-size': '10px',
                                    'font-weight': '600',
                                    background: 'var(--accent, #6366f1)',
                                    color: '#ffffff',
                                  }}
                                >
                                  <Check size={10} />
                                  <span>Aktywny</span>
                                </span>
                              </Show>

                              <Show when={!row.hasLocalFolder}>
                                <span
                                  data-testid={`pm-missing-folder-badge-${row.key}`}
                                  style={{
                                    display: 'inline-flex',
                                    'align-items': 'center',
                                    gap: '3px',
                                    padding: '1px 6px',
                                    'border-radius': '999px',
                                    'font-size': '10px',
                                    'font-weight': '600',
                                    border: '1px solid rgba(245, 158, 11, 0.45)',
                                    background: 'rgba(245, 158, 11, 0.14)',
                                    color: 'var(--warning, #f59e0b)',
                                  }}
                                >
                                  <AlertCircle size={10} />
                                  <span>Brak folderu</span>
                                </span>
                              </Show>

                              <span
                                style={{
                                  padding: '1px 6px',
                                  'border-radius': '5px',
                                  'font-size': '10px',
                                  'font-weight': '500',
                                  border: '1px solid var(--border, #2a2a3a)',
                                  background: 'var(--bg-tertiary, #252532)',
                                  color: 'var(--text-secondary, #c7c4d7)',
                                }}
                              >
                                {row.stack}
                              </span>

                              <span
                                style={{
                                  padding: '1px 6px',
                                  'border-radius': '5px',
                                  'font-size': '10px',
                                  color: 'var(--text-muted, #908fa0)',
                                  background: 'var(--bg-secondary, #1f1f22)',
                                  border: '1px solid var(--border, #2a2a3a)',
                                }}
                              >
                                {row.sourceLabel}
                              </span>
                            </div>

                            <div
                              title={row.path}
                              style={{
                                'margin-top': '3px',
                                'font-size': '11px',
                                'font-family': 'var(--font-mono, monospace)',
                                color: 'var(--text-muted, #908fa0)',
                                'white-space': 'nowrap',
                                overflow: 'hidden',
                                'text-overflow': 'ellipsis',
                              }}
                            >
                              {row.path}
                            </div>
                          </div>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            'align-items': 'center',
                            gap: '6px',
                            'flex-shrink': '0',
                          }}
                        >
                          <Show when={row.projectId && !row.hasLocalFolder}>
                            <Show
                              when={safeFindSuggestedFolder(row.name)}
                            >
                              {(match) => (
                                <button
                                  type="button"
                                  data-testid={`pm-connect-suggestion-btn-${row.key}`}
                                  title={match().path}
                                  disabled={isBusy()}
                                  onClick={(e) => void handleBindSuggestedFolder(e, row, match())}
                                  style={{
                                    display: 'inline-flex',
                                    'align-items': 'center',
                                    gap: '5px',
                                    padding: '5px 10px',
                                    'border-radius': '6px',
                                    'font-size': '12px',
                                    'font-weight': '500',
                                    border: '1px solid rgba(99, 102, 241, 0.5)',
                                    background: 'var(--accent-subtle, rgba(99, 102, 241, 0.15))',
                                    color: 'var(--text-primary, #e4e1e6)',
                                    cursor: isBusy() ? 'wait' : 'pointer',
                                    opacity:
                                      isBusy() && pickingFolderForId() !== row.projectId
                                        ? '0.6'
                                        : '1',
                                    'max-width': '200px',
                                  }}
                                >
                                  <Show
                                    when={pickingFolderForId() === row.projectId}
                                    fallback={<Link size={12} style={{ 'flex-shrink': '0' }} />}
                                  >
                                    <LoaderCircle
                                      size={12}
                                      style={{
                                        'flex-shrink': '0',
                                        animation: 'ide-spin 0.9s linear infinite',
                                      }}
                                    />
                                  </Show>
                                  <span
                                    style={{
                                      overflow: 'hidden',
                                      'text-overflow': 'ellipsis',
                                      'white-space': 'nowrap',
                                    }}
                                  >
                                    Połącz: {match().name}
                                  </span>
                                </button>
                              )}
                            </Show>
                            <button
                              type="button"
                              data-testid={`pm-bind-folder-btn-${row.key}`}
                              disabled={isBusy()}
                              onClick={(e) => void handleBindFolderForRow(e, row)}
                              style={{
                                display: 'inline-flex',
                                'align-items': 'center',
                                gap: '5px',
                                padding: '5px 10px',
                                'border-radius': '6px',
                                'font-size': '12px',
                                'font-weight': '500',
                                border: '1px solid rgba(245, 158, 11, 0.5)',
                                background: 'rgba(245, 158, 11, 0.14)',
                                color: 'var(--warning, #f59e0b)',
                                cursor: isBusy() ? 'wait' : 'pointer',
                                opacity:
                                  isBusy() && pickingFolderForId() !== row.projectId
                                    ? '0.6'
                                    : '1',
                              }}
                            >
                              <Show
                                when={pickingFolderForId() === row.projectId}
                                fallback={<FolderOpen size={12} />}
                              >
                                <LoaderCircle size={12} />
                              </Show>
                              <span>Przypisz folder</span>
                            </button>
                          </Show>

                          <Show when={row.projectId && row.hasLocalFolder}>
                            <button
                              type="button"
                              data-testid={`pm-change-folder-btn-${row.key}`}
                              title="Zmień przypisany folder"
                              aria-label={`Zmień folder projektu ${row.name}`}
                              disabled={isBusy()}
                              onClick={(e) => void handleBindFolderForRow(e, row)}
                              style={{
                                display: 'inline-flex',
                                'align-items': 'center',
                                'justify-content': 'center',
                                width: '28px',
                                height: '28px',
                                'border-radius': '6px',
                                border: '1px solid var(--border, #2a2a3a)',
                                background: 'var(--bg-secondary, #1f1f22)',
                                color: 'var(--text-secondary, #c7c4d7)',
                                cursor: isBusy() ? 'wait' : 'pointer',
                                opacity:
                                  isBusy() && pickingFolderForId() !== row.projectId
                                    ? '0.6'
                                    : '1',
                              }}
                            >
                              <Show
                                when={pickingFolderForId() === row.projectId}
                                fallback={<FolderPen size={13} />}
                              >
                                <LoaderCircle size={13} />
                              </Show>
                            </button>
                          </Show>

                          <button
                            type="button"
                            data-testid={`pm-open-btn-${row.key}`}
                            disabled={isBusy()}
                            onClick={() => void handleOpenRow(row)}
                            style={{
                              display: 'inline-flex',
                              'align-items': 'center',
                              gap: '5px',
                              padding: '5px 10px',
                              'border-radius': '6px',
                              'font-size': '12px',
                              'font-weight': '500',
                              border: row.isActive
                                ? '1px solid var(--border, #2a2a3a)'
                                : '1px solid var(--accent, #6366f1)',
                              background: row.isActive
                                ? 'var(--bg-tertiary, #252532)'
                                : 'var(--accent, #6366f1)',
                              color: row.isActive
                                ? 'var(--text-primary, #e4e1e6)'
                                : '#ffffff',
                              cursor: isBusy() ? 'wait' : 'pointer',
                              opacity:
                                isBusy() && openingKey() !== row.key
                                  ? '0.6'
                                  : '1',
                            }}
                          >
                            <Show when={openingKey() === row.key}>
                              <LoaderCircle size={12} />
                            </Show>
                            <span>Otwórz</span>
                          </button>

                          <Show when={row.isRecent}>
                            <button
                              type="button"
                              data-testid={`pm-remove-btn-${row.key}`}
                              title="Usuń z listy ostatnich"
                              aria-label={`Usuń ${row.name} z listy ostatnich`}
                              disabled={isBusy()}
                              onClick={(e) => handleRemoveRecent(e, row.recentPath ?? row.path)}
                              style={{
                                display: 'inline-flex',
                                'align-items': 'center',
                                'justify-content': 'center',
                                width: '28px',
                                height: '28px',
                                'border-radius': '6px',
                                border: '1px solid var(--border, #2a2a3a)',
                                background: 'var(--bg-secondary, #1f1f22)',
                                color: 'var(--text-muted, #908fa0)',
                                cursor: isBusy() ? 'wait' : 'pointer',
                                opacity: isBusy() ? '0.6' : '1',
                              }}
                            >
                              <Trash size={13} />
                            </button>
                          </Show>
                        </div>
                      </div>
                    )}
                  </For>
                </Show>

                {/* Discovered local projects section */}
                <div
                  class="pm-discovered-section"
                  data-testid="pm-discovered-section"
                  style={{
                    display: 'flex',
                    'flex-direction': 'column',
                    gap: '8px',
                    'margin-top': '10px',
                    'padding-top': '12px',
                    'border-top': '1px solid var(--border, #2a2a3a)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      'align-items': 'center',
                      gap: '6px',
                    }}
                  >
                    <Folder size={13} style={{ color: 'var(--accent, #6366f1)' }} />
                    <span
                      style={{
                        'font-size': '11px',
                        'font-weight': '600',
                        'text-transform': 'uppercase',
                        'letter-spacing': '0.05em',
                        color: 'var(--text-muted, #908fa0)',
                      }}
                    >
                      Wykryte na dysku
                      <Show when={unlistedDiscovered().length > 0}>
                        {` (${unlistedDiscovered().length})`}
                      </Show>
                    </span>
                  </div>

                  <Show when={safeDiscoveringProjects()}>
                    <div
                      data-testid="pm-discovered-loading"
                      style={{
                        display: 'inline-flex',
                        'align-items': 'center',
                        gap: '6px',
                        'font-size': '12px',
                        color: 'var(--text-muted, #908fa0)',
                      }}
                    >
                      <LoaderCircle
                        size={13}
                        style={{ animation: 'ide-spin 0.9s linear infinite' }}
                      />
                      <span>Skanowanie katalogów lokalnych...</span>
                    </div>
                  </Show>

                  <Show
                    when={unlistedDiscovered().length > 0}
                    fallback={
                      <Show when={!safeDiscoveringProjects()}>
                        <div
                          data-testid="pm-discovered-empty"
                          style={{
                            padding: '12px 14px',
                            'border-radius': '8px',
                            border: '1px dashed var(--border, #2a2a3a)',
                            color: 'var(--text-muted, #908fa0)',
                            'font-size': '12px',
                          }}
                        >
                          {safeDiscoveredProjects().length > 0
                            ? 'Wszystkie wykryte projekty są już na liście powyżej.'
                            : 'Nie wykryto projektów na dysku. Dodaj własne katalogi w: Ustawienia → Katalogi skanowania projektów.'}
                        </div>
                      </Show>
                    }
                  >
                    <For each={unlistedDiscovered()}>
                      {(proj) => {
                        const projKey = () => `discovered:${normalizePathKey(proj.path)}`;
                        return (
                          <div
                            data-testid={`pm-discovered-row-${normalizePathKey(proj.path)}`}
                            style={{
                              display: 'flex',
                              'align-items': 'center',
                              'justify-content': 'space-between',
                              gap: '12px',
                              padding: '9px 12px',
                              'border-radius': '8px',
                              border: '1px solid var(--border, #2a2a3a)',
                              background: 'var(--bg-primary, #131316)',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                'align-items': 'flex-start',
                                gap: '10px',
                                'min-width': '0',
                                flex: '1',
                              }}
                            >
                              <div
                                style={{
                                  width: '28px',
                                  height: '28px',
                                  'border-radius': '7px',
                                  display: 'inline-flex',
                                  'align-items': 'center',
                                  'justify-content': 'center',
                                  'flex-shrink': '0',
                                  background: 'var(--bg-tertiary, #252532)',
                                  border: '1px solid var(--border, #2a2a3a)',
                                  color: 'var(--text-secondary, #c7c4d7)',
                                }}
                              >
                                <Folder size={14} />
                              </div>

                              <div style={{ 'min-width': '0', flex: '1' }}>
                                <div
                                  style={{
                                    display: 'flex',
                                    'align-items': 'center',
                                    gap: '6px',
                                    'flex-wrap': 'wrap',
                                  }}
                                >
                                  <span
                                    style={{
                                      'font-size': '13px',
                                      'font-weight': '600',
                                      color: 'var(--text-primary, #e4e1e6)',
                                    }}
                                  >
                                    {proj.name}
                                  </span>
                                  <span
                                    style={{
                                      padding: '1px 6px',
                                      'border-radius': '5px',
                                      'font-size': '10px',
                                      'font-weight': '500',
                                      border: '1px solid var(--border, #2a2a3a)',
                                      background: 'var(--bg-tertiary, #252532)',
                                      color: 'var(--text-secondary, #c7c4d7)',
                                    }}
                                  >
                                    {proj.stack || 'Workspace'}
                                  </span>
                                  <Show when={proj.has_git}>
                                    <span
                                      style={{
                                        display: 'inline-flex',
                                        'align-items': 'center',
                                        gap: '3px',
                                        padding: '1px 6px',
                                        'border-radius': '5px',
                                        'font-size': '10px',
                                        'font-weight': '500',
                                        border: '1px solid rgba(99, 102, 241, 0.35)',
                                        background: 'rgba(99, 102, 241, 0.1)',
                                        color: 'var(--text-secondary, #c7c4d7)',
                                      }}
                                    >
                                      <GitBranch size={10} />
                                      <span>Git</span>
                                    </span>
                                  </Show>
                                </div>
                                <div
                                  title={proj.path}
                                  style={{
                                    'margin-top': '3px',
                                    'font-size': '11px',
                                    'font-family': 'var(--font-mono, monospace)',
                                    color: 'var(--text-muted, #908fa0)',
                                    'white-space': 'nowrap',
                                    overflow: 'hidden',
                                    'text-overflow': 'ellipsis',
                                  }}
                                >
                                  {proj.path}
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              data-testid={`pm-discovered-open-btn-${normalizePathKey(proj.path)}`}
                              disabled={isBusy()}
                              onClick={() => void handleOpenDiscovered(proj)}
                              style={{
                                display: 'inline-flex',
                                'align-items': 'center',
                                gap: '5px',
                                padding: '5px 10px',
                                'border-radius': '6px',
                                'font-size': '12px',
                                'font-weight': '500',
                                border: '1px solid var(--accent, #6366f1)',
                                background: 'var(--accent, #6366f1)',
                                color: '#ffffff',
                                cursor: isBusy() ? 'wait' : 'pointer',
                                opacity: isBusy() && openingKey() !== projKey() ? '0.6' : '1',
                                'flex-shrink': '0',
                              }}
                            >
                              <Show when={openingKey() === projKey()}>
                                <LoaderCircle
                                  size={12}
                                  style={{ animation: 'ide-spin 0.9s linear infinite' }}
                                />
                              </Show>
                              <span>Otwórz</span>
                            </button>
                          </div>
                        );
                      }}
                    </For>
                  </Show>
                </div>
              </div>
            </Show>

            {/* Tab 2: Create project */}
            <Show when={activeTab() === 'create'}>
              <form
                onSubmit={(e) => void handleCreateProject(e)}
                data-testid="pm-create-form"
                style={{
                  display: 'flex',
                  'flex-direction': 'column',
                  gap: '14px',
                }}
              >
                <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
                  <label for="pm-project-name" style={labelStyle}>
                    Nazwa projektu
                  </label>
                  <input
                    id="pm-project-name"
                    data-testid="pm-input-name"
                    type="text"
                    placeholder="np. my-noven-app"
                    value={projectName()}
                    onInput={(e) => setProjectName(e.currentTarget.value)}
                    disabled={creating()}
                    style={inputStyle}
                  />
                </div>

                <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
                  <label for="pm-parent-dir" style={labelStyle}>
                    Folder nadrzędny
                  </label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      id="pm-parent-dir"
                      data-testid="pm-input-parent-dir"
                      type="text"
                      placeholder="Wybierz katalog docelowy..."
                      value={parentDir()}
                      onInput={(e) => setParentDir(e.currentTarget.value)}
                      disabled={creating()}
                      style={{
                        ...inputStyle,
                        flex: '1',
                        'font-family': 'var(--font-mono, monospace)',
                        'font-size': '12px',
                      }}
                    />
                    <button
                      type="button"
                      data-testid="pm-browse-parent-btn"
                      disabled={isBusy()}
                      onClick={() => void handleBrowseParentDir()}
                      style={{
                        display: 'inline-flex',
                        'align-items': 'center',
                        gap: '6px',
                        padding: '0 12px',
                        'border-radius': '7px',
                        'font-size': '12px',
                        'font-weight': '500',
                        border: '1px solid var(--border, #2a2a3a)',
                        background: 'var(--bg-tertiary, #252532)',
                        color: 'var(--text-primary, #e4e1e6)',
                        cursor: isBusy() ? 'wait' : 'pointer',
                        'flex-shrink': '0',
                      }}
                    >
                      <FolderOpen size={13} />
                      <span>Przeglądaj</span>
                    </button>
                  </div>
                  <Show when={targetPreviewPath()}>
                    {(preview) => (
                      <div
                        style={{
                          'font-size': '11px',
                          'font-family': 'var(--font-mono, monospace)',
                          color: 'var(--text-muted, #908fa0)',
                          'white-space': 'nowrap',
                          overflow: 'hidden',
                          'text-overflow': 'ellipsis',
                        }}
                      >
                        Docelowa ścieżka: {preview()}
                      </div>
                    )}
                  </Show>
                </div>

                <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
                  <label for="pm-template" style={labelStyle}>
                    Szablon
                  </label>
                  <select
                    id="pm-template"
                    data-testid="pm-select-template"
                    value={template()}
                    onChange={(e) =>
                      setTemplate(e.currentTarget.value as ProjectTemplateId)
                    }
                    disabled={creating()}
                    style={{
                      ...inputStyle,
                      cursor: 'pointer',
                    }}
                  >
                    <For each={TEMPLATE_OPTIONS}>
                      {(opt) => <option value={opt.value}>{opt.label}</option>}
                    </For>
                  </select>
                </div>

                <label
                  style={{
                    display: 'inline-flex',
                    'align-items': 'center',
                    gap: '8px',
                    'font-size': '13px',
                    color: 'var(--text-primary, #e4e1e6)',
                    cursor: 'pointer',
                    padding: '8px 10px',
                    'border-radius': '7px',
                    border: '1px solid var(--border, #2a2a3a)',
                    background: 'var(--bg-primary, #131316)',
                  }}
                >
                  <input
                    type="checkbox"
                    data-testid="pm-checkbox-init-git"
                    checked={initGit()}
                    onChange={(e) => setInitGit(e.currentTarget.checked)}
                    disabled={creating()}
                    style={{
                      'accent-color': 'var(--accent, #6366f1)',
                      width: '15px',
                      height: '15px',
                      cursor: 'pointer',
                    }}
                  />
                  <GitBranch size={14} style={{ color: 'var(--text-secondary, #c7c4d7)' }} />
                  <span>Inicjalizuj repozytorium Git (git init)</span>
                </label>

                <div
                  style={{
                    display: 'flex',
                    'justify-content': 'flex-end',
                    gap: '8px',
                    'padding-top': '6px',
                    'border-top': '1px solid var(--border, #2a2a3a)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => props.onClose()}
                    disabled={creating()}
                    style={{
                      padding: '8px 14px',
                      'border-radius': '7px',
                      'font-size': '12px',
                      'font-weight': '500',
                      border: '1px solid var(--border, #2a2a3a)',
                      background: 'var(--bg-tertiary, #252532)',
                      color: 'var(--text-secondary, #c7c4d7)',
                      cursor: 'pointer',
                    }}
                  >
                    Anuluj
                  </button>

                  <button
                    type="submit"
                    data-testid="pm-submit-create-btn"
                    disabled={creating()}
                    style={{
                      display: 'inline-flex',
                      'align-items': 'center',
                      gap: '6px',
                      padding: '8px 16px',
                      'border-radius': '7px',
                      'font-size': '12px',
                      'font-weight': '600',
                      border: '1px solid var(--accent, #6366f1)',
                      background: 'var(--accent, #6366f1)',
                      color: '#ffffff',
                      cursor: creating() ? 'wait' : 'pointer',
                      opacity: creating() ? '0.75' : '1',
                    }}
                  >
                    <Show
                      when={creating()}
                      fallback={<FolderPlus size={14} />}
                    >
                      <LoaderCircle size={14} />
                    </Show>
                    <span>{creating() ? 'Tworzenie...' : 'Utwórz i otwórz'}</span>
                  </button>
                </div>
              </form>
            </Show>
          </div>
        </div>
      </div>
    </Show>
  );
};

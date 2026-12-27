import type {
  ActivityPanel,
  BottomPanelTab,
  IdeMode,
  RecentWorkspace,
} from '../types/ide';

export const IDE_SESSION_STORAGE_KEY = 'noven_ide_session_v1';
export const IDE_SESSION_VERSION = 1 as const;
export const IDE_FONT_SIZE_MIN = 11;
export const IDE_FONT_SIZE_MAX = 22;
export const IDE_DEFAULT_FONT_SIZE = 14;
export const IDE_EDITOR_FONT_SIZE_MIN = 11;
export const IDE_EDITOR_FONT_SIZE_MAX = 24;
export const IDE_DEFAULT_EDITOR_FONT_SIZE = 14;
export const IDE_DEFAULT_EDITOR_FONT_FAMILY = 'mono';
export const IDE_UI_ZOOM_MIN = 0.8;
export const IDE_UI_ZOOM_MAX = 1.5;
export const IDE_DEFAULT_UI_ZOOM = 1.0;
export const IDE_TERMINAL_FONT_SIZE_MIN = 10;
export const IDE_TERMINAL_FONT_SIZE_MAX = 20;
export const IDE_DEFAULT_TERMINAL_FONT_SIZE = 12;
export const IDE_DEFAULT_TERMINAL_FONT_FAMILY = 'JetBrains Mono';
export const IDE_MAX_RECENT_WORKSPACES = 8;

const VALID_IDE_MODES: readonly IdeMode[] = ['welcome', 'lite', 'full'];
const VALID_ACTIVITY_PANELS: readonly ActivityPanel[] = [
  'explorer',
  'search',
  'git',
  'debug',
  'marketplace',
  'extensions',
  'kanban',
];
const VALID_BOTTOM_PANEL_TABS: readonly BottomPanelTab[] = [
  'terminal',
  'problems',
  'output',
  'git',
];

export interface IdeSessionState {
  version: typeof IDE_SESSION_VERSION;
  lastMode: IdeMode;
  activeActivityPanel: ActivityPanel;
  bottomDockOpen: boolean;
  bottomDockTab: BottomPanelTab;
  fontSize: number;
  recentWorkspaces: RecentWorkspace[];
  uiZoom?: number;
  showTabs?: boolean;
  showStatusBar?: boolean;
  editorFontFamily?: string;
  editorFontSize?: number;
  editorWordWrap?: boolean;
  editorLineNumbers?: boolean;
  terminalFontFamily?: string;
  terminalFontSize?: number;
  terminalCursorBlink?: boolean;
  showLanguageSuggestions?: boolean;
  projectFolderMap?: Record<string, string>;
  projectScanRoots?: string[];
}

const LEGACY_LIGHTLESS_PATH = 'c:/projects/lightlessvr';
const LEGACY_NOVEN_CORE_PATH = 'c:/users/naimad/documents/noven';

export function isLegacyPlaceholderWorkspace(ws: RecentWorkspace): boolean {
  if (!ws || typeof ws !== 'object' || typeof ws.path !== 'string') {
    return false;
  }
  const normPath = normalizeWorkspacePath(ws.path);
  return (
    (ws.id === 'godot-rpg' && normPath === LEGACY_LIGHTLESS_PATH) ||
    (ws.id === 'noven-core' && normPath === LEGACY_NOVEN_CORE_PATH)
  );
}

export function sanitizeProjectScanRoots(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = normalizeWorkspacePath(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function createDefaultIdeSessionState(): IdeSessionState {
  return {
    version: IDE_SESSION_VERSION,
    lastMode: 'welcome',
    activeActivityPanel: 'explorer',
    bottomDockOpen: false,
    bottomDockTab: 'terminal',
    fontSize: IDE_DEFAULT_FONT_SIZE,
    recentWorkspaces: [],
  };
}

export function clampIdeFontSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return IDE_DEFAULT_FONT_SIZE;
  }
  const rounded = Math.round(value);
  return Math.min(IDE_FONT_SIZE_MAX, Math.max(IDE_FONT_SIZE_MIN, rounded));
}

export function clampIdeEditorFontSize(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return IDE_DEFAULT_EDITOR_FONT_SIZE;
  }
  const rounded = Math.round(value);
  return Math.min(IDE_EDITOR_FONT_SIZE_MAX, Math.max(IDE_EDITOR_FONT_SIZE_MIN, rounded));
}

export function clampIdeUiZoom(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return IDE_DEFAULT_UI_ZOOM;
  }
  const clamped = Math.min(IDE_UI_ZOOM_MAX, Math.max(IDE_UI_ZOOM_MIN, value));
  return Math.round(clamped * 100) / 100;
}

export function clampTerminalFontSize(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return IDE_DEFAULT_TERMINAL_FONT_SIZE;
  }
  const rounded = Math.round(value);
  return Math.min(IDE_TERMINAL_FONT_SIZE_MAX, Math.max(IDE_TERMINAL_FONT_SIZE_MIN, rounded));
}

export function normalizeWorkspacePath(path: string): string {
  const slashed = path.trim().replace(/\\/g, '/');
  if (slashed === '' || slashed === '/') {
    return slashed;
  }
  const trimmed = slashed.replace(/\/+$/, '');
  return (trimmed || '/').toLowerCase();
}

function basenameFromPath(path: string): string {
  const slashed = path.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = slashed.split('/');
  return parts[parts.length - 1] || path.trim();
}

function isIdeMode(value: unknown): value is IdeMode {
  return typeof value === 'string' && VALID_IDE_MODES.includes(value as IdeMode);
}

function isActivityPanel(value: unknown): value is ActivityPanel {
  return (
    typeof value === 'string' &&
    VALID_ACTIVITY_PANELS.includes(value as ActivityPanel)
  );
}

function isBottomPanelTab(value: unknown): value is BottomPanelTab {
  return (
    typeof value === 'string' &&
    VALID_BOTTOM_PANEL_TABS.includes(value as BottomPanelTab)
  );
}

function sanitizeRecentWorkspace(raw: unknown): RecentWorkspace | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const entry = raw as Record<string, unknown>;
  if (typeof entry.path !== 'string' || entry.path.trim() === '') {
    return null;
  }
  const path = entry.path.trim();
  const preferredMode = entry.preferredMode === 'lite' ? 'lite' : 'full';
  const name =
    typeof entry.name === 'string' && entry.name.trim() !== ''
      ? entry.name.trim()
      : basenameFromPath(path);
  const id =
    typeof entry.id === 'string' && entry.id.trim() !== ''
      ? entry.id.trim()
      : `ws-${normalizeWorkspacePath(path)}`;
  const stack =
    typeof entry.stack === 'string' && entry.stack.trim() !== ''
      ? entry.stack.trim()
      : 'Workspace';
  const lastOpened =
    typeof entry.lastOpened === 'string' && entry.lastOpened.trim() !== ''
      ? entry.lastOpened.trim()
      : 'Just now';
  const projectId =
    typeof entry.projectId === 'string' ? entry.projectId : null;

  return {
    id,
    name,
    path,
    stack,
    lastOpened,
    preferredMode,
    projectId,
  };
}

export function dedupeRecentWorkspaces(
  items: unknown,
  maxItems = IDE_MAX_RECENT_WORKSPACES
): RecentWorkspace[] {
  if (!Array.isArray(items) || maxItems <= 0) {
    return [];
  }
  const seen = new Set<string>();
  const result: RecentWorkspace[] = [];
  for (const raw of items) {
    const entry = sanitizeRecentWorkspace(raw);
    if (!entry) continue;
    const key = normalizeWorkspacePath(entry.path);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(entry);
    if (result.length >= maxItems) break;
  }
  return result;
}

export function sanitizeIdeSessionState(raw: unknown): IdeSessionState {
  const defaults = createDefaultIdeSessionState();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }
  const data = raw as Record<string, unknown>;
  if ('version' in data && data.version !== IDE_SESSION_VERSION) {
    return defaults;
  }
  const result: IdeSessionState = {
    version: IDE_SESSION_VERSION,
    lastMode: isIdeMode(data.lastMode) ? data.lastMode : defaults.lastMode,
    activeActivityPanel: isActivityPanel(data.activeActivityPanel)
      ? data.activeActivityPanel
      : defaults.activeActivityPanel,
    bottomDockOpen:
      typeof data.bottomDockOpen === 'boolean'
        ? data.bottomDockOpen
        : defaults.bottomDockOpen,
    bottomDockTab: isBottomPanelTab(data.bottomDockTab)
      ? data.bottomDockTab
      : defaults.bottomDockTab,
    fontSize: clampIdeFontSize(data.fontSize),
    recentWorkspaces: dedupeRecentWorkspaces(data.recentWorkspaces),
  };

  if ('uiZoom' in data && data.uiZoom !== undefined) {
    result.uiZoom = clampIdeUiZoom(data.uiZoom as number);
  }
  if (typeof data.showTabs === 'boolean') {
    result.showTabs = data.showTabs;
  }
  if (typeof data.showStatusBar === 'boolean') {
    result.showStatusBar = data.showStatusBar;
  }
  if (typeof data.editorFontFamily === 'string' && data.editorFontFamily.trim() !== '') {
    result.editorFontFamily = data.editorFontFamily.trim();
  }
  if ('editorFontSize' in data && data.editorFontSize !== undefined) {
    result.editorFontSize = clampIdeEditorFontSize(data.editorFontSize as number);
  }
  if (typeof data.editorWordWrap === 'boolean') {
    result.editorWordWrap = data.editorWordWrap;
  }
  if (typeof data.editorLineNumbers === 'boolean') {
    result.editorLineNumbers = data.editorLineNumbers;
  }
  if (typeof data.terminalFontFamily === 'string' && data.terminalFontFamily.trim() !== '') {
    result.terminalFontFamily = data.terminalFontFamily.trim();
  }
  if ('terminalFontSize' in data && data.terminalFontSize !== undefined) {
    result.terminalFontSize = clampTerminalFontSize(data.terminalFontSize as number);
  }
  if (typeof data.terminalCursorBlink === 'boolean') {
    result.terminalCursorBlink = data.terminalCursorBlink;
  }
  if (typeof data.showLanguageSuggestions === 'boolean') {
    result.showLanguageSuggestions = data.showLanguageSuggestions;
  }
  if (
    'projectFolderMap' in data &&
    data.projectFolderMap !== undefined &&
    typeof data.projectFolderMap === 'object' &&
    data.projectFolderMap !== null &&
    !Array.isArray(data.projectFolderMap)
  ) {
    result.projectFolderMap = sanitizeProjectFolderMap(data.projectFolderMap);
  }
  if ('projectScanRoots' in data && data.projectScanRoots !== undefined) {
    result.projectScanRoots = sanitizeProjectScanRoots(data.projectScanRoots);
  }

  return result;
}

function sanitizeProjectFolderMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const k = key.trim();
    if (!k || typeof value !== 'string') continue;
    const v = value.trim();
    if (!v) continue;
    result[k] = v;
  }
  return result;
}

function resolveStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) {
    return storage;
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis &&
      globalThis.localStorage
    ) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadIdeSessionState(storage?: Storage | null): IdeSessionState {
  const target = resolveStorage(storage);
  if (!target) {
    return createDefaultIdeSessionState();
  }
  try {
    const raw = target.getItem(IDE_SESSION_STORAGE_KEY);
    if (!raw) {
      return createDefaultIdeSessionState();
    }
    const parsed = sanitizeIdeSessionState(JSON.parse(raw));
    const recentWorkspaces = parsed.recentWorkspaces.filter(
      (ws) => !isLegacyPlaceholderWorkspace(ws)
    );
    let projectFolderMap = parsed.projectFolderMap;
    if (projectFolderMap) {
      const cleanedMap: Record<string, string> = {};
      for (const [k, v] of Object.entries(projectFolderMap)) {
        if (normalizeWorkspacePath(v) === LEGACY_LIGHTLESS_PATH) continue;
        cleanedMap[k] = v;
      }
      projectFolderMap = cleanedMap;
    }
    return {
      ...parsed,
      recentWorkspaces,
      ...(projectFolderMap !== undefined ? { projectFolderMap } : {}),
    };
  } catch {
    return createDefaultIdeSessionState();
  }
}

export function saveIdeSessionState(
  state: Partial<IdeSessionState> | IdeSessionState,
  storage?: Storage | null
): IdeSessionState {
  const base = loadIdeSessionState(storage);
  const next = sanitizeIdeSessionState({
    ...base,
    ...state,
    version: IDE_SESSION_VERSION,
  });
  const target = resolveStorage(storage);
  if (target) {
    try {
      target.setItem(IDE_SESSION_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota or restricted storage errors
    }
  }
  return next;
}

export function recordRecentWorkspace(
  workspace: RecentWorkspace,
  storage?: Storage | null
): IdeSessionState {
  const current = loadIdeSessionState(storage);
  const nextRecent = dedupeRecentWorkspaces([
    workspace,
    ...current.recentWorkspaces,
  ]);
  return saveIdeSessionState(
    {
      ...current,
      recentWorkspaces: nextRecent,
    },
    storage
  );
}

export function clearIdeSessionState(storage?: Storage | null): void {
  const target = resolveStorage(storage);
  if (!target) {
    return;
  }
  try {
    target.removeItem(IDE_SESSION_STORAGE_KEY);
  } catch {
    // Ignore restricted storage errors
  }
}

export function loadProjectFolderMap(
  storage?: Storage | null
): Record<string, string> {
  const state = loadIdeSessionState(storage);
  return { ...(state.projectFolderMap ?? {}) };
}

export function getMappedProjectFolder(
  projectId: string,
  storage?: Storage | null
): string | null {
  const pid = typeof projectId === 'string' ? projectId.trim() : '';
  if (!pid) {
    return null;
  }
  const map = loadProjectFolderMap(storage);
  const mapped = map[pid];
  return typeof mapped === 'string' && mapped.trim() !== ''
    ? mapped.trim()
    : null;
}

export function setMappedProjectFolder(
  projectId: string,
  folderPath: string | null,
  storage?: Storage | null
): void {
  const pid = typeof projectId === 'string' ? projectId.trim() : '';
  if (!pid) {
    return;
  }
  const current = loadIdeSessionState(storage);
  const nextMap = { ...(current.projectFolderMap ?? {}) };
  const trimmedFolder =
    typeof folderPath === 'string' ? folderPath.trim() : '';
  if (trimmedFolder) {
    nextMap[pid] = trimmedFolder;
  } else {
    delete nextMap[pid];
  }
  saveIdeSessionState(
    {
      ...current,
      projectFolderMap: nextMap,
    },
    storage
  );
}

export function loadProjectScanRoots(storage?: Storage | null): string[] {
  const state = loadIdeSessionState(storage);
  return [...(state.projectScanRoots ?? [])];
}

export function saveProjectScanRoots(
  roots: string[],
  storage?: Storage | null
): void {
  const current = loadIdeSessionState(storage);
  saveIdeSessionState(
    {
      ...current,
      projectScanRoots: sanitizeProjectScanRoots(roots),
    },
    storage
  );
}

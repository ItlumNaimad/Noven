import { batch, createEffect, createMemo, createRoot, createSignal } from 'solid-js';
import { THEMES, themeManager, type NvThemeV1 } from '@noven/ui-tokens';
import { ideApi, isTauriRuntime } from '../services/ideApi';
import {
  IDE_DEFAULT_EDITOR_FONT_FAMILY,
  IDE_DEFAULT_EDITOR_FONT_SIZE,
  IDE_DEFAULT_TERMINAL_FONT_FAMILY,
  IDE_DEFAULT_TERMINAL_FONT_SIZE,
  IDE_DEFAULT_UI_ZOOM,
  clampIdeEditorFontSize,
  clampIdeFontSize,
  clampIdeUiZoom,
  clampTerminalFontSize,
  getMappedProjectFolder,
  loadIdeSessionState,
  normalizeWorkspacePath,
  recordRecentWorkspace,
  sanitizeProjectScanRoots,
  saveIdeSessionState,
  saveProjectScanRoots,
  setMappedProjectFolder,
} from '../utils/idePersistence';
import { editorStore } from './editorStore';
import type {
  ActivityPanel,
  AgentActivityItem,
  BottomPanelTab,
  CmakeCompileCommandsResult,
  DapBreakpoint,
  DapOutputEvent,
  DapSessionConfig,
  DapSessionInfo,
  DapStateSnapshot,
  DapStepAction,
  ExplorerTab,
  IdeMode,
  IdeStatusResponse,
  LockEntry,
  LspDiagnostic,
  LspDiagnosticsEvent,
  LspSessionConfig,
  LspSessionInfo,
  ProjectContext,
  RecentWorkspace,
  ScaffoldStarterResult,
  SyncConflictRecord,
  SyncStatusState,
  ThemeDescriptor,
  Tier1Pack,
  Tier1PackStatus,
  TodoNovenItem,
  WorkspaceGitStatus,
  WorkspaceTreeNode,
} from '../types/ide';

export type ConflictResolutionMode = 'accept_sqlite' | 'accept_agent' | 'merge_both' | 'custom';

export interface DiscoveredProjectItem {
  name: string;
  path: string;
  stack: string;
  has_git: boolean;
  markers: string[];
}

export const DEFAULT_RECENT_WORKSPACES: RecentWorkspace[] = [];

export const DEFAULT_TIER1_PACKS: Tier1Pack[] = [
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

const INITIAL_SYNC_STATE: SyncStatusState = {
  status: 'offline',
  outbox_count: 0,
  conflict_count: 0,
  api_port: null,
  last_error: null,
};

const DEFAULT_POMODORO_SECONDS = 25 * 60;
const MAX_ACTIVITY_ITEMS = 60;
const MAX_OUTPUT_LOGS = 200;

function basename(input: string): string {
  const norm = input.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = norm.split('/');
  return parts[parts.length - 1] || input;
}

function normalizeResource(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function isVirtualWorkspacePath(p: string): boolean {
  const trimmed = p.trim().toLowerCase();
  return trimmed === '' || trimmed.startsWith('noven://');
}

function normalizeProjectMatchKey(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\s\-_/\\.,:;!?()[\]{}'"`~@#$%^&*+=|<>]+/g, '');
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ide-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// Single shared syncState() signal consumed by TitleBar, ContextHudPanel, and StatusBar
const [syncState, setSyncState] = createSignal<SyncStatusState>({ ...INITIAL_SYNC_STATE });

// Core workspace & mode signals
const [mode, setMode] = createSignal<IdeMode>('welcome');
const [activeProjectId, setActiveProjectId] = createSignal<string | null>(null);
const [workspacePath, setWorkspacePath] = createSignal<string | null>(null);
const [workspaceName, setWorkspaceName] = createSignal<string>('Noven Monorepo');
const [recentWorkspaces, setRecentWorkspaces] = createSignal<RecentWorkspace[]>(
  DEFAULT_RECENT_WORKSPACES
);
const [discoveredProjects, setDiscoveredProjects] = createSignal<DiscoveredProjectItem[]>([]);
const [discoveringProjects, setDiscoveringProjects] = createSignal<boolean>(false);
const [projectScanRoots, setProjectScanRootsSignal] = createSignal<string[]>([]);
const [tier1Packs] = createSignal<Tier1Pack[]>(DEFAULT_TIER1_PACKS);
const [tier1PackStatuses, setTier1PackStatuses] = createSignal<Tier1PackStatus[]>([]);
const [tier1Detecting, setTier1Detecting] = createSignal<boolean>(false);
const [ideStatus, setIdeStatus] = createSignal<IdeStatusResponse | null>(null);
const [projectContext, setProjectContext] = createSignal<ProjectContext | null>(null);

// Explorer, Git, Locks, Conflicts, Activity & Output
const [workspaceTree, setWorkspaceTree] = createSignal<WorkspaceTreeNode[]>([]);
const [workspaceTreeLoading, setWorkspaceTreeLoading] = createSignal<boolean>(false);
const [workspaceTreeError, setWorkspaceTreeError] = createSignal<string | null>(null);
const [expandingDirs, setExpandingDirs] = createSignal<Record<string, boolean>>({});
const [gitStatus, setGitStatus] = createSignal<WorkspaceGitStatus | null>(null);
const [todoItems, setTodoItems] = createSignal<TodoNovenItem[]>([]);
const [activeLocks, setActiveLocks] = createSignal<LockEntry[]>([]);
const [conflicts, setConflicts] = createSignal<SyncConflictRecord[]>([]);
const [agentActivity, setAgentActivity] = createSignal<AgentActivityItem[]>([]);
const [outputLogs, setOutputLogs] = createSignal<string[]>([]);

// LSP sessions & diagnostics (Phase 2 foundation)
const [lspSessions, setLspSessions] = createSignal<LspSessionInfo[]>([]);
const [diagnosticsByFile, setDiagnosticsByFile] = createSignal<Record<string, LspDiagnostic[]>>({});

// DAP Debugger state (Issue #32)
const INITIAL_DAP_STATE: DapStateSnapshot = {
  session_id: null,
  status: 'terminated',
  active_thread_id: null,
  stop_reason: null,
  active_frame: null,
  call_stack: [],
  variables: [],
  breakpoints: {},
  last_error: null,
};
const [dapSessions, setDapSessions] = createSignal<DapSessionInfo[]>([]);
const [dapState, setDapState] = createSignal<DapStateSnapshot>({ ...INITIAL_DAP_STATE });
const [dapOutputs, setDapOutputs] = createSignal<DapOutputEvent[]>([]);
const MAX_DAP_OUTPUTS = 200;

// Layout panels & HUD state
const [bottomTab, setBottomTabSignal] = createSignal<BottomPanelTab>('terminal');
const [showContextHud, setShowContextHud] = createSignal<boolean>(true);
const [explorerTab, setExplorerTab] = createSignal<ExplorerTab>('files');
const [activeActivityPanel, setActiveActivityPanelSignal] =
  createSignal<ActivityPanel>('explorer');
const [selectedAtomId, setSelectedAtomId] = createSignal<string | null>(null);

// Modal & workspace switching signals (Sprint 7)
const [ideSettingsOpen, setIdeSettingsOpen] = createSignal<boolean>(false);
const [projectManagerOpen, setProjectManagerOpen] = createSignal<boolean>(false);
const [workspaceSwitchRevision, setWorkspaceSwitchRevision] = createSignal<number>(0);

// View, Editor, Terminal & Language Advisor persisted preferences (Sprint 7)
const [uiZoom, setUiZoomSignal] = createSignal<number>(IDE_DEFAULT_UI_ZOOM);
const [showTabs, setShowTabsSignal] = createSignal<boolean>(true);
const [showStatusBar, setShowStatusBarSignal] = createSignal<boolean>(true);
const [editorFontFamily, setEditorFontFamilySignal] = createSignal<string>(
  IDE_DEFAULT_EDITOR_FONT_FAMILY
);
const [editorFontSize, setEditorFontSizeSignal] = createSignal<number>(
  IDE_DEFAULT_EDITOR_FONT_SIZE
);
const [editorWordWrap, setEditorWordWrapSignal] = createSignal<boolean>(true);
const [editorLineNumbers, setEditorLineNumbersSignal] = createSignal<boolean>(true);
const [terminalFontFamily, setTerminalFontFamilySignal] = createSignal<string>(
  IDE_DEFAULT_TERMINAL_FONT_FAMILY
);
const [terminalFontSize, setTerminalFontSizeSignal] = createSignal<number>(
  IDE_DEFAULT_TERMINAL_FONT_SIZE
);
const [terminalCursorBlink, setTerminalCursorBlinkSignal] = createSignal<boolean>(true);
const [showLanguageSuggestions, setShowLanguageSuggestionsSignal] =
  createSignal<boolean>(true);

function setUiZoom(value: number): void {
  const clamped = clampIdeUiZoom(value);
  setUiZoomSignal(clamped);
  saveIdeSessionState({ uiZoom: clamped });
}

function setShowTabs(value: boolean): void {
  setShowTabsSignal(value);
  saveIdeSessionState({ showTabs: value });
}

function setShowStatusBar(value: boolean): void {
  setShowStatusBarSignal(value);
  saveIdeSessionState({ showStatusBar: value });
}

function setEditorFontFamily(family: string): void {
  const next = family.trim() || IDE_DEFAULT_EDITOR_FONT_FAMILY;
  setEditorFontFamilySignal(next);
  editorStore.setFontFamily(next);
  saveIdeSessionState({ editorFontFamily: next });
}

function setEditorFontSize(size: number): void {
  const clamped = clampIdeEditorFontSize(size);
  setEditorFontSizeSignal(clamped);
  editorStore.setFontSize(clamped);
  saveIdeSessionState({ editorFontSize: clamped });
}

function setEditorWordWrap(value: boolean): void {
  setEditorWordWrapSignal(value);
  saveIdeSessionState({ editorWordWrap: value });
}

function setEditorLineNumbers(value: boolean): void {
  setEditorLineNumbersSignal(value);
  saveIdeSessionState({ editorLineNumbers: value });
}

function setTerminalFontFamily(family: string): void {
  const next = family.trim() || IDE_DEFAULT_TERMINAL_FONT_FAMILY;
  setTerminalFontFamilySignal(next);
  saveIdeSessionState({ terminalFontFamily: next });
}

function setTerminalFontSize(size: number): void {
  const clamped = clampTerminalFontSize(size);
  setTerminalFontSizeSignal(clamped);
  saveIdeSessionState({ terminalFontSize: clamped });
}

function setTerminalCursorBlink(value: boolean): void {
  setTerminalCursorBlinkSignal(value);
  saveIdeSessionState({ terminalCursorBlink: value });
}

function setShowLanguageSuggestions(value: boolean): void {
  setShowLanguageSuggestionsSignal(value);
  saveIdeSessionState({ showLanguageSuggestions: value });
}

function removeRecentWorkspace(path: string): void {
  const norm = normalizeResource(path);
  const next = recentWorkspaces().filter((w) => normalizeResource(w.path) !== norm);
  setRecentWorkspaces(next);
  saveIdeSessionState({ recentWorkspaces: next });
}

function setProjectScanRoots(roots: string[]): void {
  const next = sanitizeProjectScanRoots(roots);
  setProjectScanRootsSignal(next);
  saveProjectScanRoots(next);
}

function addProjectScanRoot(path: string): void {
  const trimmed = path.trim();
  if (!trimmed) return;
  const key = normalizeWorkspacePath(trimmed);
  if (!key) return;
  const existing = projectScanRoots();
  if (existing.some((r) => normalizeWorkspacePath(r) === key)) {
    return;
  }
  setProjectScanRoots([...existing, trimmed]);
}

function removeProjectScanRoot(path: string): void {
  const key = normalizeWorkspacePath(path);
  const next = projectScanRoots().filter((r) => normalizeWorkspacePath(r) !== key);
  setProjectScanRoots(next);
}

async function discoverLocalProjects(): Promise<DiscoveredProjectItem[]> {
  const reqId = ++discoverSeq;
  setDiscoveringProjects(true);
  try {
    const discoverFn = (
      ideApi as unknown as {
        discoverLocalProjects?: (
          extraRoots: string[]
        ) => Promise<DiscoveredProjectItem[]>;
      }
    ).discoverLocalProjects;
    if (typeof discoverFn !== 'function') {
      if (reqId === discoverSeq) {
        setDiscoveredProjects([]);
      }
      return [];
    }
    const results = await discoverFn.call(ideApi, projectScanRoots());
    const list = Array.isArray(results) ? results : [];
    if (reqId === discoverSeq) {
      setDiscoveredProjects(list);
    }
    return list;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendOutputLog(`[Discovery] Failed to scan local projects: ${msg}`);
    if (reqId === discoverSeq) {
      setDiscoveredProjects([]);
    }
    return [];
  } finally {
    if (reqId === discoverSeq) {
      setDiscoveringProjects(false);
    }
  }
}

function findSuggestedLocalFolder(projectName: string): DiscoveredProjectItem | null {
  const query = normalizeProjectMatchKey(projectName);
  if (!query) return null;

  const recentCandidates: DiscoveredProjectItem[] = recentWorkspaces()
    .filter((ws) => !isVirtualWorkspacePath(ws.path))
    .map((ws) => ({
      name: ws.name,
      path: ws.path,
      stack: ws.stack,
      has_git: false,
      markers: [],
    }));
  const candidates = [...discoveredProjects(), ...recentCandidates];

  // Pass 1: exact normalized match on project name or folder basename
  for (const item of candidates) {
    if (isVirtualWorkspacePath(item.path)) continue;
    const nameKey = normalizeProjectMatchKey(item.name);
    const baseKey = normalizeProjectMatchKey(basename(item.path));
    if (nameKey === query || baseKey === query) {
      return item;
    }
  }

  // Pass 2: clean substring match when query length >= 4
  if (query.length >= 4) {
    for (const item of candidates) {
      if (isVirtualWorkspacePath(item.path)) continue;
      const nameKey = normalizeProjectMatchKey(item.name);
      const baseKey = normalizeProjectMatchKey(basename(item.path));
      if (
        (nameKey.length >= 4 && (nameKey.includes(query) || query.includes(nameKey))) ||
        (baseKey.length >= 4 && (baseKey.includes(query) || query.includes(baseKey)))
      ) {
        return item;
      }
    }
  }

  return null;
}

function clearWorkspacePath(): void {
  batch(() => {
    workspaceFilesReqSeq += 1;
    treeLoadSeq += 1;
    inFlightDirs.clear();
    setWorkspacePath(null);
    setWorkspaceTree([]);
    setWorkspaceTreeError(null);
    setWorkspaceTreeLoading(false);
    setExpandingDirs({});
    setGitStatus(null);
    setTodoItems([]);
    setWorkspaceSwitchRevision((n) => n + 1);
  });
}

function setBottomTab(tab: BottomPanelTab): void {
  setBottomTabSignal(tab);
  saveIdeSessionState({ bottomDockTab: tab });
}

function setActiveActivityPanel(panel: ActivityPanel): void {
  setActiveActivityPanelSignal(panel);
  saveIdeSessionState({ activeActivityPanel: panel });
}

// Theme state
const [availableThemes, setAvailableThemes] = createSignal<ThemeDescriptor[]>([]);
const [activeTheme, setActiveTheme] = createSignal<string>(themeManager.getCurrentTheme());
const [accentColor, setAccentColor] = createSignal<string>(themeManager.getCurrentAccent());

// Pomodoro timer state (drift-free targetEndTime calculation)
const [pomodoroSeconds, setPomodoroSeconds] = createSignal<number>(DEFAULT_POMODORO_SECONDS);
const [pomodoroRunning, setPomodoroRunning] = createSignal<boolean>(false);
let pomodoroTargetEndTime: number | null = null;
let pomodoroInterval: ReturnType<typeof setInterval> | null = null;

// Bridge init / listener cleanup & async race guards
let bridgeInitialized = false;
let unlistenFns: Array<() => void> = [];
let disposeActiveWorkspaceSync: (() => void) | null = null;
let lastSyncedWorkspaceKey: string | null = null;
let workspaceFilesReqSeq = 0;
let treeLoadSeq = 0;
let discoverSeq = 0;
const inFlightDirs = new Set<string>();
let contextReqSeq = 0;

const hasConflicts = createMemo(() => conflicts().length > 0);

const diagnostics = createMemo<LspDiagnostic[]>(() => {
  const all = Object.values(diagnosticsByFile()).flat();
  return all.sort(
    (a, b) =>
      a.file_path.localeCompare(b.file_path) || a.line - b.line || a.col - b.col
  );
});

const diagnosticCounts = createMemo(() => {
  let error = 0;
  let warning = 0;
  let info = 0;
  for (const d of diagnostics()) {
    if (d.severity === 'error') error += 1;
    else if (d.severity === 'warning') warning += 1;
    else info += 1;
  }
  return {
    error,
    warning,
    info,
    total: error + warning + info,
  };
});

function diagnosticsForPath(filePath: string): LspDiagnostic[] {
  const key = normalizeResource(filePath);
  return diagnosticsByFile()[key] ?? [];
}

function applyDiagnosticsEvent(event: LspDiagnosticsEvent): void {
  const key = normalizeResource(event.file_path || event.uri);
  setDiagnosticsByFile((prev) => {
    const next = { ...prev };
    if (event.diagnostics.length === 0) {
      delete next[key];
    } else {
      next[key] = event.diagnostics;
    }
    return next;
  });
}

function upsertLspSession(session: LspSessionInfo): void {
  setLspSessions((prev) => {
    if (session.status === 'stopped') {
      return prev.filter((s) => s.session_id !== session.session_id);
    }
    const idx = prev.findIndex((s) => s.session_id === session.session_id);
    if (idx >= 0) {
      const next = [...prev];
      next[idx] = session;
      return next;
    }
    return [...prev, session];
  });
}

async function startLspSession(config: LspSessionConfig): Promise<LspSessionInfo | null> {
  try {
    const info = await ideApi.lspStartSession(config);
    upsertLspSession(info);
    appendOutputLog(`[LSP] Started ${info.language} (${info.transport_kind} ${info.endpoint})`);
    return info;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendOutputLog(`[LSP] Start failed: ${msg}`);
    return null;
  }
}

async function stopLspSession(sessionId: string): Promise<boolean> {
  try {
    const ok = await ideApi.lspStopSession(sessionId);
    setLspSessions((prev) => prev.filter((s) => s.session_id !== sessionId));
    setDiagnosticsByFile((prev) => {
      const next: Record<string, LspDiagnostic[]> = {};
      for (const [k, list] of Object.entries(prev)) {
        const filtered = list.filter((d) => d.session_id !== sessionId);
        if (filtered.length > 0) next[k] = filtered;
      }
      return next;
    });
    return ok;
  } catch {
    return false;
  }
}

async function publishMockDiagnostics(
  sessionId: string,
  uri: string,
  items: LspDiagnostic[]
): Promise<LspDiagnosticsEvent> {
  const ev = await ideApi.lspPublishMockDiagnostics(sessionId, uri, items);
  applyDiagnosticsEvent(ev);
  return ev;
}

function clearDiagnostics(): void {
  setDiagnosticsByFile({});
}

function breakpointsForPath(filePath: string): DapBreakpoint[] {
  const key = normalizeResource(filePath);
  const all = dapState().breakpoints;
  if (all[key]) return all[key];
  const matchedKey = Object.keys(all).find((k) => normalizeResource(k) === key);
  return matchedKey ? all[matchedKey] : [];
}

function activeDebugLineForPath(filePath: string): number | null {
  const frame = dapState().active_frame;
  if (!frame || !frame.file_path || dapState().status !== 'stopped') return null;
  if (normalizeResource(frame.file_path) !== normalizeResource(filePath)) return null;
  return frame.line;
}

function applyDapState(snapshot: DapStateSnapshot): void {
  setDapState(snapshot);
  if (snapshot.session_id) {
    setDapSessions((prev) =>
      prev.map((s) =>
        s.session_id === snapshot.session_id
          ? { ...s, status: snapshot.status, last_error: snapshot.last_error ?? null }
          : s
      )
    );
  }
}

function appendDapOutput(entry: DapOutputEvent): void {
  setDapOutputs((prev) => [...prev, entry].slice(-MAX_DAP_OUTPUTS));
}

async function startDapSession(config: DapSessionConfig): Promise<DapSessionInfo | null> {
  try {
    const info = await ideApi.dapStartSession(config);
    setDapSessions((prev) => {
      const idx = prev.findIndex((s) => s.session_id === info.session_id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = info;
        return next;
      }
      return [...prev, info];
    });
    setDapState((prev) => ({
      ...prev,
      session_id: info.session_id,
      status: info.status,
      last_error: null,
    }));
    appendOutputLog(`[DAP] Started ${info.adapter} (${info.transport_kind} ${info.endpoint})`);
    return info;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendOutputLog(`[DAP] Start failed: ${msg}`);
    return null;
  }
}

async function stopDapSession(sessionId?: string | null): Promise<boolean> {
  const target = sessionId ?? dapState().session_id;
  if (!target) return false;
  try {
    const ok = await ideApi.dapStopSession(target);
    setDapSessions((prev) => prev.filter((s) => s.session_id !== target));
    setDapState((prev) => ({
      ...prev,
      status: 'terminated',
      active_thread_id: null,
      stop_reason: null,
      active_frame: null,
      call_stack: [],
      variables: [],
    }));
    appendOutputLog(`[DAP] Stopped session ${target}`);
    return ok;
  } catch {
    return false;
  }
}

async function dapStepAction(action: DapStepAction): Promise<boolean> {
  try {
    return await ideApi.dapStepAction(dapState().session_id ?? null, action);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendOutputLog(`[DAP] Step ${action} failed: ${msg}`);
    return false;
  }
}

async function setBreakpointsForFile(filePath: string, lines: number[]): Promise<DapBreakpoint[]> {
  const key = normalizeResource(filePath);
  const synced = await ideApi.dapSetBreakpoints(filePath, lines);
  setDapState((prev) => {
    const nextBps = { ...prev.breakpoints };
    if (synced.length === 0) {
      delete nextBps[key];
    } else {
      nextBps[key] = synced;
    }
    return { ...prev, breakpoints: nextBps };
  });
  return synced;
}

async function toggleBreakpoint(filePath: string, line: number): Promise<DapBreakpoint[]> {
  const existing = breakpointsForPath(filePath).map((bp) => bp.line);
  const nextLines = existing.includes(line)
    ? existing.filter((l) => l !== line)
    : [...existing, line].sort((a, b) => a - b);
  return setBreakpointsForFile(filePath, nextLines);
}

async function applyMockDapState(snapshot: DapStateSnapshot): Promise<DapStateSnapshot> {
  const result = await ideApi.dapApplyMockState(snapshot);
  applyDapState(result);
  return result;
}

function resetDapState(): void {
  setDapSessions([]);
  setDapState({ ...INITIAL_DAP_STATE, breakpoints: {} });
  setDapOutputs([]);
}

async function detectTier1Toolchains(): Promise<Tier1PackStatus[]> {
  setTier1Detecting(true);
  try {
    const statuses = await ideApi.detectTier1Toolchains();
    if (statuses.length > 0) {
      setTier1PackStatuses(statuses);
    }
    appendOutputLog(`[Toolchains] Detected ${statuses.length} Tier-1 pack(s)`);
    return statuses;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendOutputLog(`[Toolchains] Detection failed: ${msg}`);
    return tier1PackStatuses();
  } finally {
    setTier1Detecting(false);
  }
}

async function runCmakeCompileCommands(
  projectDir: string,
  buildDir?: string | null,
  generator?: string | null
): Promise<CmakeCompileCommandsResult> {
  const res = await ideApi.generateCmakeCompileCommands(projectDir, buildDir, generator);
  appendOutputLog(
    res.ok
      ? `[CMake] Generated ${res.compile_commands_path}`
      : `[CMake] Failed: ${res.error ?? res.command_line}`
  );
  return res;
}

async function scaffoldTier1Starter(
  templateId: string,
  targetDir: string,
  projectName?: string | null
): Promise<ScaffoldStarterResult> {
  const res = await ideApi.scaffoldTier1Starter(templateId, targetDir, projectName);
  appendOutputLog(`[Catalyst] Scaffolded ${res.template_id} at ${res.target_dir}`);
  return res;
}

function logActivity(
  actor: string,
  message: string,
  kind: AgentActivityItem['kind'] = 'sync'
): void {
  const item: AgentActivityItem = {
    id: makeUuid(),
    timestamp: new Date().toISOString(),
    actor,
    message,
    kind,
  };
  setAgentActivity((prev) => [item, ...prev].slice(0, MAX_ACTIVITY_ITEMS));
}

function appendOutputLog(line: string): void {
  const stamped = `[${new Date().toLocaleTimeString()}] ${line}`;
  setOutputLogs((prev) => [...prev, stamped].slice(-MAX_OUTPUT_LOGS));
}

function updateSyncStatePartial(patch: Partial<SyncStatusState>): void {
  setSyncState((prev) => ({
    ...prev,
    ...patch,
  }));
}

function reconcileTabLocks(locks: LockEntry[]): void {
  const currentTabs = editorStore.tabs();
  for (const tab of currentTabs) {
    if ((tab.kind ?? 'editor') !== 'editor') continue;
    const normPath = normalizeResource(tab.path);
    const match =
      locks.find((lock) => {
        if (lock.locked_by === 'noven_ide') return false;
        const normLock = normalizeResource(lock.resource);
        return normPath === normLock || normPath.startsWith(`${normLock}/`) || normLock.startsWith(`${normPath}/`);
      }) ?? null;
    if ((tab.lockedBy?.resource ?? null) !== (match?.resource ?? null) || (tab.lockedBy?.locked_by ?? null) !== (match?.locked_by ?? null)) {
      editorStore.setTabLock(tab.id, match);
    }
  }
}

function upsertConflict(conflict: SyncConflictRecord): void {
  setConflicts((prev) => {
    const idx = prev.findIndex((c) => c.conflict_id === conflict.conflict_id);
    if (idx >= 0) {
      const next = [...prev];
      next[idx] = conflict;
      return next;
    }
    return [conflict, ...prev];
  });
  updateSyncStatePartial({ conflict_count: conflicts().length });
}

// Register hooks into editorStore without creating circular runtime dependency
editorStore.registerEditorSyncHooks({
  getProjectId: () => activeProjectId(),
  getWorkspacePath: () => workspacePath(),
  onSyncStateUpdate: (nextSync) => {
    setSyncState({
      ...nextSync,
      conflict_count: Math.max(nextSync.conflict_count, conflicts().length),
    });
  },
  onConflictDetected: (conflict) => {
    upsertConflict(conflict);
    logActivity(
      'sync',
      `409 Conflict detected on ${conflict.resource_path ?? conflict.endpoint}`,
      'conflict'
    );
    appendOutputLog(
      `[Conflict] ${conflict.conflict_id} on ${conflict.resource_path ?? conflict.endpoint}`
    );
  },
  onLockBlocked: (path, lock) => {
    logActivity(lock.locked_by, `Write blocked on ${basename(path)}`, 'lock');
  },
  onLogActivity: (actor, message, kind) => logActivity(actor, message, kind),
  onOutputLog: (line) => appendOutputLog(line),
});

async function refreshLocks(): Promise<LockEntry[]> {
  try {
    const locks = await ideApi.listActiveLocks();
    setActiveLocks(locks);
    reconcileTabLocks(locks);
    return locks;
  } catch {
    return activeLocks();
  }
}

function replaceNodeChildren(
  nodes: WorkspaceTreeNode[],
  targetDirNorm: string,
  children: WorkspaceTreeNode[]
): WorkspaceTreeNode[] {
  let changed = false;
  const next = nodes.map((node) => {
    if (node.is_dir && normalizeResource(node.path) === targetDirNorm) {
      changed = true;
      return { ...node, children };
    }
    if (node.children && node.children.length > 0) {
      const updatedChildren = replaceNodeChildren(node.children, targetDirNorm, children);
      if (updatedChildren !== node.children) {
        changed = true;
        return { ...node, children: updatedChildren };
      }
    }
    return node;
  });
  return changed ? next : nodes;
}

function closeCleanTabsFromWorkspace(prevRoot: string): void {
  const prevNorm = normalizeResource(prevRoot);
  if (!prevNorm) return;
  const tabIdsToClose = editorStore
    .tabs()
    .filter((tab) => {
      if ((tab.kind ?? 'editor') !== 'editor') return false;
      if (tab.dirty) return false;
      const tabPathNorm = normalizeResource(tab.path);
      return tabPathNorm === prevNorm || tabPathNorm.startsWith(`${prevNorm}/`);
    })
    .map((tab) => tab.id);

  for (const tabId of tabIdsToClose) {
    editorStore.closeTab(tabId);
  }
}

async function refreshWorkspaceTree(rootPath: string): Promise<void> {
  const reqId = ++treeLoadSeq;
  const targetNorm = normalizeResource(rootPath);
  setWorkspaceTreeLoading(true);
  setWorkspaceTreeError(null);

  try {
    const nodes = await ideApi.listWorkspaceTree(rootPath, 2);
    const currentPath = workspacePath();
    if (
      reqId !== treeLoadSeq ||
      (currentPath !== null && normalizeResource(currentPath) !== targetNorm)
    ) {
      return;
    }
    setWorkspaceTree(nodes);
  } catch (err) {
    const currentPath = workspacePath();
    if (
      reqId !== treeLoadSeq ||
      (currentPath !== null && normalizeResource(currentPath) !== targetNorm)
    ) {
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    setWorkspaceTreeError(msg || 'Failed to load workspace tree');
    appendOutputLog(`[Explorer] Tree load failed for ${rootPath}: ${msg}`);
  } finally {
    if (reqId === treeLoadSeq) {
      setWorkspaceTreeLoading(false);
    }
  }
}

async function loadDirectoryChildren(dirPath: string): Promise<void> {
  const root = workspacePath();
  if (!root) return;
  const trimmedDir = dirPath.trim();
  if (!trimmedDir) return;
  const dirKey = normalizeResource(trimmedDir);
  if (inFlightDirs.has(dirKey) || expandingDirs()[dirPath]) {
    return;
  }

  const listFn = (
    ideApi as unknown as {
      listDirectoryChildren?: (
        rootPath: string,
        targetDir: string
      ) => Promise<WorkspaceTreeNode[]>;
    }
  ).listDirectoryChildren;
  if (typeof listFn !== 'function') {
    return;
  }

  const reqSeq = treeLoadSeq;
  const targetRootNorm = normalizeResource(root);
  inFlightDirs.add(dirKey);
  setExpandingDirs((prev) => ({ ...prev, [dirPath]: true }));

  try {
    const children = await listFn.call(ideApi, root, dirPath);
    const currentPath = workspacePath();
    if (
      reqSeq !== treeLoadSeq ||
      (currentPath !== null && normalizeResource(currentPath) !== targetRootNorm)
    ) {
      return;
    }
    setWorkspaceTree((prev) => replaceNodeChildren(prev, dirKey, children));
  } catch (err) {
    const currentPath = workspacePath();
    if (
      reqSeq === treeLoadSeq &&
      (currentPath === null || normalizeResource(currentPath) === targetRootNorm)
    ) {
      const msg = err instanceof Error ? err.message : String(err);
      setWorkspaceTreeError(msg || 'Failed to load directory contents');
      appendOutputLog(`[Explorer] Failed to expand ${dirPath}: ${msg}`);
    }
  } finally {
    inFlightDirs.delete(dirKey);
    setExpandingDirs((prev) => {
      if (!(dirPath in prev)) return prev;
      const next = { ...prev };
      delete next[dirPath];
      return next;
    });
  }
}

async function refreshWorkspaceFiles(rootPath: string): Promise<void> {
  const reqId = ++workspaceFilesReqSeq;
  const targetNorm = normalizeResource(rootPath);
  const [, gitRes, todoRes] = await Promise.allSettled([
    refreshWorkspaceTree(rootPath),
    ideApi.getWorkspaceGitStatus(rootPath),
    ideApi.scanTodoNoven(rootPath),
  ]);

  const currentPath = workspacePath();
  if (
    reqId !== workspaceFilesReqSeq ||
    (currentPath !== null && normalizeResource(currentPath) !== targetNorm)
  ) {
    return;
  }

  if (gitRes.status === 'fulfilled') {
    setGitStatus(gitRes.value);
  }
  if (todoRes.status === 'fulfilled') {
    setTodoItems(todoRes.value);
  }
}

async function refreshContext(options?: {
  skipFiles?: boolean;
}): Promise<ProjectContext | null> {
  const reqId = ++contextReqSeq;
  const pid = activeProjectId();
  const wsPath = workspacePath();

  try {
    const bridge = await ideApi.fetchProjectContext(pid, wsPath);
    if (reqId !== contextReqSeq) {
      return projectContext();
    }

    let discoveredDir: string | null = null;
    batch(() => {
      if (bridge.project_id) {
        setActiveProjectId(bridge.project_id);
      }
      if (bridge.context) {
        setProjectContext(bridge.context);
        if (bridge.context.project?.name && !wsPath) {
          setWorkspaceName(bridge.context.project.name);
        }
        const projectDir = bridge.context.project?.project_dir?.trim();
        const resolvedProjectId = bridge.context.project?.id ?? bridge.project_id ?? pid;
        const mappedDir =
          !projectDir && resolvedProjectId ? getMappedProjectFolder(resolvedProjectId) : null;
        const effectiveDir = projectDir || mappedDir;
        if (effectiveDir && !workspacePath()) {
          discoveredDir = effectiveDir;
          setWorkspacePath(effectiveDir);
          setWorkspaceName(basename(effectiveDir));
          setWorkspaceSwitchRevision((n) => n + 1);
        }
        if (bridge.context.active_locks) {
          setActiveLocks(bridge.context.active_locks);
          reconcileTabLocks(bridge.context.active_locks);
        }
      }
      if (Array.isArray(bridge.conflicts)) {
        setConflicts(bridge.conflicts);
      }
      setSyncState({
        ...bridge.sync,
        conflict_count: bridge.conflicts?.length ?? bridge.sync.conflict_count,
      });
    });

    if (discoveredDir) {
      await refreshWorkspaceFiles(discoveredDir);
    } else if (!options?.skipFiles && wsPath) {
      await refreshWorkspaceFiles(wsPath);
    }
    await refreshLocks();
    return bridge.context;
  } catch (err) {
    if (reqId !== contextReqSeq) {
      return projectContext();
    }
    const msg = err instanceof Error ? err.message : String(err);
    updateSyncStatePartial({ status: 'offline', last_error: msg });
    await refreshLocks();
    return projectContext();
  }
}

async function openWorkspace(
  nextWorkspacePath: string | null,
  projectId?: string | null,
  targetMode: 'lite' | 'full' = 'full'
): Promise<void> {
  const trimmedInputPath = nextWorkspacePath?.trim() || null;
  const resolvedInputPath =
    trimmedInputPath ?? (projectId ? getMappedProjectFolder(projectId) : null);

  const prevPath = workspacePath();
  const prevProjectId = activeProjectId();
  const pathChanged =
    resolvedInputPath !== null
      ? !prevPath || normalizeResource(prevPath) !== normalizeResource(resolvedInputPath)
      : prevPath !== null && projectId !== undefined && projectId !== prevProjectId;
  const projectChanged = projectId !== undefined && projectId !== prevProjectId;
  const switching = pathChanged || projectChanged;

  const resolvedName = resolvedInputPath ? basename(resolvedInputPath) : workspaceName();

  if (pathChanged && prevPath) {
    closeCleanTabsFromWorkspace(prevPath);
  }

  batch(() => {
    if (switching) {
      workspaceFilesReqSeq += 1;
      treeLoadSeq += 1;
      inFlightDirs.clear();
      setWorkspaceTree([]);
      setWorkspaceTreeError(null);
      setWorkspaceTreeLoading(Boolean(resolvedInputPath));
      setExpandingDirs({});
      setGitStatus(null);
      setTodoItems([]);
      setWorkspaceSwitchRevision((n) => n + 1);
    }
    if (resolvedInputPath) {
      setWorkspacePath(resolvedInputPath);
      setWorkspaceName(resolvedName);
    } else if (projectChanged) {
      setWorkspacePath(null);
    }
    if (projectId !== undefined) {
      setActiveProjectId(projectId);
    }
    setMode(targetMode);
  });

  if (resolvedInputPath) {
    const norm = normalizeResource(resolvedInputPath);
    const existing = recentWorkspaces().find((w) => normalizeResource(w.path) === norm);
    const entry: RecentWorkspace = existing
      ? {
          ...existing,
          lastOpened: 'Just now',
          preferredMode: targetMode,
          projectId: projectId ?? existing.projectId ?? null,
        }
      : {
          id: `ws-${Date.now().toString(36)}`,
          name: resolvedName,
          path: resolvedInputPath,
          stack: 'Workspace',
          lastOpened: 'Just now',
          preferredMode: targetMode,
          projectId: projectId ?? null,
        };
    setRecentWorkspaces((prev) =>
      [entry, ...prev.filter((w) => normalizeResource(w.path) !== norm)].slice(0, 8)
    );
    recordRecentWorkspace(entry);
  }
  saveIdeSessionState({ lastMode: targetMode });

  appendOutputLog(`[Workspace] Opened ${resolvedName} (${targetMode})`);
  logActivity('noven_ide', `Opened ${resolvedName} in ${targetMode} mode`, 'sync');

  try {
    if (resolvedInputPath) {
      await Promise.allSettled([
        refreshWorkspaceFiles(resolvedInputPath),
        refreshContext({ skipFiles: true }),
      ]);
    } else {
      await refreshContext();
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setWorkspaceTreeError(msg || 'Failed to open workspace');
    setWorkspaceTreeLoading(false);
    appendOutputLog(`[Workspace] Open failed: ${msg}`);
  }
}

async function bindFolderToProject(projectId: string, folderPath: string): Promise<void> {
  const pid = projectId.trim();
  const trimmedFolder = folderPath.trim();
  if (!pid) return;

  setMappedProjectFolder(pid, trimmedFolder || null);
  if (!trimmedFolder || pid !== activeProjectId()) {
    return;
  }

  const prevPath = workspacePath();
  const pathChanged =
    !prevPath || normalizeResource(prevPath) !== normalizeResource(trimmedFolder);
  if (pathChanged && prevPath) {
    closeCleanTabsFromWorkspace(prevPath);
  }

  const resolvedName = basename(trimmedFolder);
  batch(() => {
    workspaceFilesReqSeq += 1;
    treeLoadSeq += 1;
    inFlightDirs.clear();
    setWorkspaceTree([]);
    setWorkspaceTreeError(null);
    setWorkspaceTreeLoading(true);
    setExpandingDirs({});
    setGitStatus(null);
    setTodoItems([]);
    setWorkspacePath(trimmedFolder);
    setWorkspaceName(resolvedName);
    setWorkspaceSwitchRevision((n) => n + 1);
  });

  const norm = normalizeResource(trimmedFolder);
  const targetMode: 'lite' | 'full' = mode() === 'lite' ? 'lite' : 'full';
  const entry: RecentWorkspace = {
    id: `ws-${Date.now().toString(36)}`,
    name: resolvedName,
    path: trimmedFolder,
    stack: 'Workspace',
    lastOpened: 'Just now',
    preferredMode: targetMode,
    projectId: pid,
  };
  setRecentWorkspaces((prev) =>
    [entry, ...prev.filter((w) => normalizeResource(w.path) !== norm)].slice(0, 8)
  );
  recordRecentWorkspace(entry);

  appendOutputLog(`[Workspace] Bound ${trimmedFolder} to project ${pid}`);
  logActivity('noven_ide', `Linked folder ${resolvedName} to active project`, 'sync');

  await refreshWorkspaceFiles(trimmedFolder);
}

async function bindFolderToActiveProject(folderPath: string): Promise<void> {
  const trimmedFolder = folderPath.trim();
  if (!trimmedFolder) return;
  const pid = activeProjectId();
  if (pid) {
    await bindFolderToProject(pid, trimmedFolder);
    return;
  }
  await openWorkspace(trimmedFolder, null, mode() === 'lite' ? 'lite' : 'full');
}

async function openLiteFile(filePath: string, projectId?: string | null): Promise<void> {
  let content = '';
  try {
    content = await ideApi.readWorkspaceFile(filePath);
  } catch {
    content = '';
  }

  let lock: LockEntry | null = null;
  try {
    lock = await ideApi.checkResourceLock(filePath);
  } catch {
    lock = null;
  }

  batch(() => {
    if (projectId !== undefined) {
      setActiveProjectId(projectId);
    }
    if (!workspacePath()) {
      const parent = filePath.replace(/\\/g, '/').split('/').slice(0, -1).join('/');
      if (parent) {
        setWorkspacePath(parent);
        setWorkspaceName(basename(parent));
      }
    }
    editorStore.openFileTab(filePath, content, {
      projectId: projectId ?? activeProjectId(),
      lockedBy: lock,
      activate: true,
    });
    setMode('lite');
  });

  appendOutputLog(`[Lite] Opened ${filePath}`);
  if (projectId) {
    await refreshContext();
  } else {
    await refreshLocks();
  }
}

function switchMode(nextMode: IdeMode): void {
  setMode(nextMode);
  saveIdeSessionState({ lastMode: nextMode });
  appendOutputLog(`[Mode] Switched to ${nextMode}`);
}

async function forceUnlock(resource: string): Promise<boolean> {
  try {
    const released = await ideApi.releaseIdeLock(resource, true);
    await refreshLocks();
    logActivity('noven_ide', `Force unlocked ${basename(resource)}`, 'lock');
    appendOutputLog(`[LockGuard] Force unlocked ${resource}`);
    return released;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendOutputLog(`[LockGuard] Force unlock failed for ${resource}: ${msg}`);
    return false;
  }
}

async function acquireIdeLockForFile(
  resource: string,
  ttlSeconds = 7200
): Promise<LockEntry | null> {
  try {
    const entry = await ideApi.acquireIdeLock(resource, ttlSeconds);
    await refreshLocks();
    logActivity('noven_ide', `Locked ${basename(resource)} (${ttlSeconds}s)`, 'lock');
    appendOutputLog(`[LockGuard] Acquired noven_ide lock for ${resource}`);
    return entry;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendOutputLog(`[LockGuard] Failed to acquire lock for ${resource}: ${msg}`);
    return null;
  }
}

async function moveTaskToColumn(taskId: string, columnId: string): Promise<void> {
  const pid = activeProjectId();
  const ctx = projectContext();
  if (!pid || !ctx) return;

  const task = ctx.tasks_summary.by_id[taskId];
  const targetCol = ctx.columns.find((c) => c.id === columnId);
  if (!task || !targetCol || task.column_id === columnId) return;

  const prevColId = task.column_id;
  const wasDone = ctx.columns.find((c) => c.id === prevColId)?.is_done ?? false;
  const nowDone = targetCol.is_done;

  // Optimistic Context HUD update
  setProjectContext((current) => {
    if (!current) return current;
    const prevTask = current.tasks_summary.by_id[taskId];
    if (!prevTask) return current;
    const nextDoneCount =
      current.tasks_summary.done + (nowDone && !wasDone ? 1 : !nowDone && wasDone ? -1 : 0);
    const nextOpenCount = Math.max(0, current.tasks_summary.total - nextDoneCount);

    return {
      ...current,
      columns: current.columns.map((c) => {
        if (c.id === prevColId) return { ...c, tasks_count: Math.max(0, c.tasks_count - 1) };
        if (c.id === columnId) return { ...c, tasks_count: c.tasks_count + 1 };
        return c;
      }),
      tasks_summary: {
        ...current.tasks_summary,
        open: nextOpenCount,
        done: nextDoneCount,
        by_id: {
          ...current.tasks_summary.by_id,
          [taskId]: {
            ...prevTask,
            column_id: columnId,
            column_name: targetCol.name,
            updated_at: new Date().toISOString(),
            completed_at: nowDone ? new Date().toISOString() : null,
          },
        },
      },
    };
  });

  try {
    const res = await ideApi.queueOrSendMutation({
      project_id: pid,
      op: 'move_task',
      method: 'POST',
      endpoint: `/api/projects/${pid}/tasks/${taskId}/move`,
      payload: {
        target_column_id: columnId,
        source: 'noven_ide',
      },
      base_updated_at: task.updated_at,
      entity_type: 'task',
      entity_id: taskId,
    });

    setSyncState({
      ...res.sync,
      conflict_count: Math.max(res.sync.conflict_count, conflicts().length),
    });

    if (res.status === 'conflict' && res.conflict) {
      upsertConflict(res.conflict);
      editorStore.openConflictTab(res.conflict);
      logActivity('sync', `Conflict moving task ${task.short_id ?? task.title}`, 'conflict');
    } else {
      logActivity(
        'noven_ide',
        `Moved ${task.short_id ?? task.title} → ${targetCol.name}${res.status === 'queued' ? ' (queued)' : ''}`,
        'sync'
      );
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendOutputLog(`[Kanban] Move task failed: ${msg}`);
  }
}

async function startAppAndFlush(): Promise<SyncStatusState> {
  const pid = activeProjectId();
  updateSyncStatePartial({ status: 'reconnecting', last_error: null });
  appendOutputLog('[Bridge] Starting Noven App (--minimized) & flushing outbox...');
  try {
    const nextSync = await ideApi.startNovenAppBackground(pid);
    setSyncState(nextSync);
    if (nextSync.status === 'online') {
      logActivity('noven_ide', 'Connected to Noven App & flushed outbox', 'sync');
      await refreshContext();
    } else if (nextSync.last_error) {
      appendOutputLog(`[Bridge] ${nextSync.last_error}`);
    }
    return nextSync;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const fallback: SyncStatusState = {
      ...syncState(),
      status: 'offline',
      last_error: msg,
    };
    setSyncState(fallback);
    appendOutputLog(`[Bridge] Start failed: ${msg}`);
    return fallback;
  }
}

async function openCurrentInNovenApp(): Promise<void> {
  try {
    await ideApi.openInNovenApp(activeProjectId());
    logActivity('noven_ide', 'Focused Noven App', 'sync');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendOutputLog(`[Bridge] Open in Noven App failed: ${msg}`);
  }
}

async function resolveConflict(
  conflictId: string,
  resolvedContent: string,
  resolutionMode: ConflictResolutionMode
): Promise<boolean> {
  const conflict = conflicts().find((c) => c.conflict_id === conflictId);
  if (!conflict) return false;

  try {
    let matchingTab = conflict.resource_path
      ? editorStore
          .tabs()
          .find(
            (t) =>
              (t.kind ?? 'editor') === 'editor' &&
              normalizeResource(t.path) === normalizeResource(conflict.resource_path!)
          )
      : undefined;
    if (!matchingTab && conflict.entity_type === 'note' && conflict.entity_id) {
      matchingTab = editorStore
        .tabs()
        .find((t) => (t.kind ?? 'editor') === 'editor' && t.noteId === conflict.entity_id);
    }

    if (conflict.resource_path) {
      const writeRes = await ideApi.writeWorkspaceFile(conflict.resource_path, resolvedContent, true);
      if (!writeRes.written) {
        appendOutputLog(`[IDE-05] Failed to write resolved file: ${writeRes.message ?? 'locked'}`);
        return false;
      }

      if (matchingTab) {
        editorStore.markTabSaved(
          matchingTab.id,
          resolvedContent,
          conflict.server_updated_at ?? matchingTab.updatedAt
        );
      }
    }

    // Hydrated server_updated_at as base_updated_at prevents 409 loops;
    // bridge.rs generates a fresh UUID v4 client_mutation_id per queue_or_send_mutation call.
    let payload: Record<string, unknown>;
    if (conflict.entity_type === 'note') {
      payload = {
        content: resolvedContent,
        base_updated_at: conflict.server_updated_at ?? null,
        source: 'noven_ide',
      };
    } else {
      try {
        const parsed = JSON.parse(resolvedContent) as Record<string, unknown>;
        payload = {
          ...parsed,
          base_updated_at: conflict.server_updated_at ?? null,
          source: 'noven_ide',
        };
      } catch {
        payload = {
          content: resolvedContent,
          base_updated_at: conflict.server_updated_at ?? null,
          source: 'noven_ide',
        };
      }
    }

    const mutationRes = await ideApi.queueOrSendMutation({
      project_id: conflict.project_id,
      op: `resolve_conflict_${resolutionMode}`,
      method: conflict.method || 'PUT',
      endpoint: conflict.endpoint,
      payload,
      base_updated_at: conflict.server_updated_at ?? null,
      base_snapshot: conflict.base_snapshot,
      disk_snapshot: resolvedContent,
      resource_path: conflict.resource_path ?? null,
      entity_type: conflict.entity_type,
      entity_id: conflict.entity_id,
    });

    if (mutationRes.status === 'conflict' && mutationRes.conflict) {
      upsertConflict(mutationRes.conflict);
      appendOutputLog(`[IDE-05] Follow-up conflict detected while resolving ${conflictId}`);
      return false;
    }

    if (
      matchingTab &&
      mutationRes.status === 'applied' &&
      mutationRes.response &&
      typeof mutationRes.response === 'object'
    ) {
      const respObj = mutationRes.response as Record<string, unknown>;
      if (typeof respObj.updated_at === 'string') {
        editorStore.markTabSaved(matchingTab.id, resolvedContent, respObj.updated_at);
      }
    }

    await ideApi.resolvePersistedConflict(conflict.project_id, conflictId);

    batch(() => {
      setConflicts((prev) => prev.filter((c) => c.conflict_id !== conflictId));
      setSyncState({
        ...mutationRes.sync,
        conflict_count: conflicts().length,
      });
    });

    editorStore.closeTab(`conflict-${conflictId}`);
    logActivity(
      'noven_ide',
      `Resolved conflict (${resolutionMode}) for ${basename(conflict.resource_path ?? conflict.endpoint)}`,
      'conflict'
    );
    appendOutputLog(`[IDE-05] Resolved conflict ${conflictId} via ${resolutionMode}`);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendOutputLog(`[IDE-05] Resolution error: ${msg}`);
    return false;
  }
}

async function applyThemeSelection(
  themeIdOrSlug: string,
  nextAccentColor?: string,
  customThemePath?: string | null,
  syncToApp = true,
  nvThemeOverride?: NvThemeV1
): Promise<void> {
  const accent = nextAccentColor ?? accentColor();

  try {
    if (nvThemeOverride) {
      const applied = themeManager.applyNvTheme(nvThemeOverride);
      batch(() => {
        setActiveTheme(applied.id);
        if (applied.ui_tokens['--accent']) {
          setAccentColor(applied.ui_tokens['--accent']);
        } else if (nextAccentColor) {
          setAccentColor(nextAccentColor);
        }
        editorStore.setSyntaxTokens(applied.syntax_tokens);
      });
      if (syncToApp) {
        await ideApi.setActiveThemeBridge(applied.id, accent, customThemePath ?? null);
      }
      return;
    }

    if (!THEMES[themeIdOrSlug]) {
      const nvTheme = await ideApi.getThemeBridge(themeIdOrSlug);
      if (nvTheme) {
        const applied = themeManager.applyNvTheme(nvTheme);
        batch(() => {
          setActiveTheme(applied.id);
          if (applied.ui_tokens['--accent']) {
            setAccentColor(applied.ui_tokens['--accent']);
          }
          editorStore.setSyntaxTokens(applied.syntax_tokens);
        });
        if (syncToApp) {
          await ideApi.setActiveThemeBridge(applied.id, accent, customThemePath ?? null);
        }
        return;
      }
    }

    themeManager.applyTheme(themeIdOrSlug, accent);
    batch(() => {
      setActiveTheme(themeIdOrSlug);
      setAccentColor(accent);
      editorStore.setSyntaxTokens(undefined);
    });

    if (syncToApp) {
      await ideApi.setActiveThemeBridge(themeIdOrSlug, accent, customThemePath ?? null);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendOutputLog(`[Theme] Failed to apply ${themeIdOrSlug}: ${msg}`);
  }
}

// Drift-free Pomodoro timer helpers
function stopPomodoroInterval(): void {
  if (pomodoroInterval !== null) {
    clearInterval(pomodoroInterval);
    pomodoroInterval = null;
  }
}

function togglePomodoro(): void {
  if (pomodoroRunning()) {
    if (pomodoroTargetEndTime !== null) {
      const remaining = Math.max(0, Math.ceil((pomodoroTargetEndTime - Date.now()) / 1000));
      setPomodoroSeconds(remaining);
    }
    pomodoroTargetEndTime = null;
    stopPomodoroInterval();
    setPomodoroRunning(false);
    return;
  }

  const currentSecs = pomodoroSeconds() > 0 ? pomodoroSeconds() : DEFAULT_POMODORO_SECONDS;
  pomodoroTargetEndTime = Date.now() + currentSecs * 1000;
  setPomodoroSeconds(currentSecs);
  setPomodoroRunning(true);

  stopPomodoroInterval();
  pomodoroInterval = setInterval(() => {
    if (pomodoroTargetEndTime === null) return;
    const remaining = Math.max(0, Math.ceil((pomodoroTargetEndTime - Date.now()) / 1000));
    setPomodoroSeconds(remaining);
    if (remaining <= 0) {
      pomodoroTargetEndTime = null;
      stopPomodoroInterval();
      setPomodoroRunning(false);
      logActivity('noven_ide', 'Iskra Pomodoro session completed', 'sync');
    }
  }, 500);
}

function resetPomodoro(seconds = DEFAULT_POMODORO_SECONDS): void {
  pomodoroTargetEndTime = null;
  stopPomodoroInterval();
  setPomodoroRunning(false);
  setPomodoroSeconds(seconds);
}

async function initIdeBridge(): Promise<void> {
  if (bridgeInitialized) return;
  bridgeInitialized = true;

  try {
    themeManager.initTheme();
    setActiveTheme(themeManager.getCurrentTheme());
    setAccentColor(themeManager.getCurrentAccent());
  } catch {
    // Ignore storage/theme init failure in restricted environments
  }

  const registerListeners = async () => {
    const unsubs = await Promise.all([
      ideApi.onIdeCliOpen(async (payload) => {
        if (payload.lite_path) {
          await openLiteFile(payload.lite_path, payload.project_id);
        } else if (payload.project_id || payload.workspace_path) {
          await openWorkspace(
            payload.workspace_path,
            payload.project_id,
            payload.initial_mode === 'lite' ? 'lite' : 'full'
          );
        }
      }),
      ideApi.onIdeMcpOpen(async (payload) => {
        const rawPath = payload.path?.trim();
        if (!rawPath) return;
        const lastSegment = rawPath.replace(/\\/g, '/').split('/').pop() ?? '';
        const looksLikeFile =
          (payload.line !== null && payload.line !== undefined) ||
          (lastSegment.includes('.') && !lastSegment.startsWith('.'));
        if (looksLikeFile) {
          await openLiteFile(rawPath, payload.project_id ?? undefined);
          if (typeof payload.line === 'number' && payload.line > 0) {
            void editorStore.jumpToLine(rawPath, payload.line);
          }
        } else {
          await openWorkspace(rawPath, payload.project_id ?? undefined, 'full');
        }
      }),
      ideApi.onIdeSyncState((nextSync) => {
        setSyncState({
          ...nextSync,
          conflict_count: Math.max(nextSync.conflict_count, conflicts().length),
        });
      }),
      ideApi.onIdeSyncConflict((conflict) => {
        upsertConflict(conflict);
        editorStore.openConflictTab(conflict);
        logActivity('sync', `Conflict on ${conflict.resource_path ?? conflict.endpoint}`, 'conflict');
      }),
      ideApi.onIdeThemeChanged(async (payload) => {
        if (payload.source === 'noven_ide') return;
        const targetTheme = payload.theme?.trim() || activeTheme();
        await applyThemeSelection(
          targetTheme,
          payload.accent_color ?? undefined,
          payload.custom_theme_path ?? null,
          false
        );
      }),
      ideApi.onIdeDomainEvent((event) => {
        logActivity(event.source || 'app', `${event.type}`, 'sync');
        if (
          event.type.startsWith('task.') ||
          event.type.startsWith('note.') ||
          event.type.startsWith('sprint.')
        ) {
          void refreshContext();
        }
        if (event.type.startsWith('lock.')) {
          void refreshLocks();
        }
      }),
      ideApi.onIdeConnectionChanged((conn) => {
        updateSyncStatePartial({
          status: conn.status ?? (conn.connected ? 'online' : 'offline'),
          api_port: conn.api_port ?? syncState().api_port,
          last_error: conn.error ?? null,
        });
      }),
      ideApi.onLspDiagnostics((payload) => {
        applyDiagnosticsEvent(payload);
      }),
      ideApi.onLspStatus((session) => {
        upsertLspSession(session);
        if (session.status === 'error' && session.last_error) {
          appendOutputLog(`[LSP:${session.language}] ${session.last_error}`);
        }
      }),
      ideApi.onDapState((snapshot) => {
        applyDapState(snapshot);
      }),
      ideApi.onDapOutput((entry) => {
        appendDapOutput(entry);
      }),
    ]);
    unlistenFns = unsubs;
  };

  await registerListeners().catch(() => undefined);

  if (disposeActiveWorkspaceSync) {
    disposeActiveWorkspaceSync();
  }
  lastSyncedWorkspaceKey = null;
  disposeActiveWorkspaceSync = createRoot((dispose) => {
    createEffect(() => {
      const ws = workspacePath();
      const pid = activeProjectId();
      const activeTab = editorStore.activeTab();
      const file =
        activeTab && activeTab.kind !== 'kanban' && activeTab.kind !== 'conflict'
          ? activeTab.path
          : null;
      const key = `${ws ?? ''}\0${file ?? ''}\0${pid ?? ''}`;
      if (key === lastSyncedWorkspaceKey) return;
      lastSyncedWorkspaceKey = key;

      const updateFn = (
        ideApi as unknown as {
          updateIdeActiveWorkspace?: (
            workspacePath: string | null,
            activeFilePath: string | null,
            projectId: string | null
          ) => Promise<void>;
        }
      ).updateIdeActiveWorkspace;
      if (typeof updateFn === 'function') {
        void updateFn.call(ideApi, ws, file, pid).catch(() => undefined);
      }
    });
    return dispose;
  });

  const [statusRes, locksRes, themesRes, launchRes] = await Promise.allSettled([
    ideApi.getIdeStatus(),
    ideApi.listActiveLocks(),
    ideApi.listThemesBridge(),
    ideApi.getLaunchContext(),
  ]);

  if (statusRes.status === 'fulfilled') {
    setIdeStatus(statusRes.value);
  }
  if (locksRes.status === 'fulfilled') {
    setActiveLocks(locksRes.value);
    reconcileTabLocks(locksRes.value);
  }
  if (themesRes.status === 'fulfilled') {
    setAvailableThemes(themesRes.value);
  }

  // Attempt WS connection without throwing if Noven App is offline
  void ideApi.connectAppWs().catch(() => false);

  // Hydrate persisted IDE layout & recent workspaces
  const persisted = loadIdeSessionState();
  batch(() => {
    setActiveActivityPanelSignal(persisted.activeActivityPanel);
    setBottomTabSignal(persisted.bottomDockTab);
    const hydratedEditorFontSize = clampIdeEditorFontSize(
      persisted.editorFontSize ?? persisted.fontSize
    );
    setEditorFontSizeSignal(hydratedEditorFontSize);
    editorStore.setFontSize(
      persisted.editorFontSize !== undefined
        ? hydratedEditorFontSize
        : clampIdeFontSize(persisted.fontSize)
    );
    const hydratedEditorFontFamily =
      persisted.editorFontFamily ?? IDE_DEFAULT_EDITOR_FONT_FAMILY;
    setEditorFontFamilySignal(hydratedEditorFontFamily);
    editorStore.setFontFamily(hydratedEditorFontFamily);
    setUiZoomSignal(clampIdeUiZoom(persisted.uiZoom ?? IDE_DEFAULT_UI_ZOOM));
    setShowTabsSignal(persisted.showTabs ?? true);
    setShowStatusBarSignal(persisted.showStatusBar ?? true);
    setEditorWordWrapSignal(persisted.editorWordWrap ?? true);
    setEditorLineNumbersSignal(persisted.editorLineNumbers ?? true);
    setTerminalFontFamilySignal(
      persisted.terminalFontFamily ?? IDE_DEFAULT_TERMINAL_FONT_FAMILY
    );
    setTerminalFontSizeSignal(
      clampTerminalFontSize(persisted.terminalFontSize ?? IDE_DEFAULT_TERMINAL_FONT_SIZE)
    );
    setTerminalCursorBlinkSignal(persisted.terminalCursorBlink ?? true);
    setShowLanguageSuggestionsSignal(persisted.showLanguageSuggestions ?? true);
    setProjectScanRootsSignal(persisted.projectScanRoots ?? []);
    setRecentWorkspaces(persisted.recentWorkspaces);
  });

  const nonVirtualPaths = persisted.recentWorkspaces
    .map((w) => w.path)
    .filter((p) => !isVirtualWorkspacePath(p));
  if (isTauriRuntime() && nonVirtualPaths.length > 0) {
    const checkFn = (
      ideApi as unknown as {
        checkPathsExist?: (paths: string[]) => Promise<string[]>;
      }
    ).checkPathsExist;
    if (typeof checkFn === 'function') {
      void checkFn
        .call(ideApi, nonVirtualPaths)
        .then((existingPaths) => {
          if (!Array.isArray(existingPaths)) return;
          const existingSet = new Set(existingPaths.map(normalizeWorkspacePath));
          setRecentWorkspaces((prev) => {
            const pruned = prev.filter(
              (w) =>
                isVirtualWorkspacePath(w.path) ||
                existingSet.has(normalizeWorkspacePath(w.path))
            );
            if (pruned.length !== prev.length) {
              saveIdeSessionState({ recentWorkspaces: pruned });
            }
            return pruned;
          });
        })
        .catch(() => {
          // Ignore path validation failures; retain recent workspaces
        });
    }
  }

  const launch = launchRes.status === 'fulfilled' ? launchRes.value : null;
  const hasCliOverride = Boolean(
    launch &&
      (launch.lite_path ||
        launch.project_id ||
        launch.workspace_path ||
        (launch.initial_mode && launch.initial_mode !== 'welcome'))
  );

  if (launch && hasCliOverride) {
    if (launch.lite_path) {
      await openLiteFile(launch.lite_path, launch.project_id);
    } else if (launch.project_id || launch.workspace_path) {
      await openWorkspace(
        launch.workspace_path,
        launch.project_id,
        launch.initial_mode === 'lite' ? 'lite' : 'full'
      );
    } else {
      setMode(launch.initial_mode);
    }
  } else {
    setMode(persisted.lastMode);
  }

  void discoverLocalProjects();
}

function disposeIdeBridge(): void {
  for (const unlisten of unlistenFns) {
    try {
      unlisten();
    } catch {
      // ignore
    }
  }
  unlistenFns = [];
  if (disposeActiveWorkspaceSync) {
    disposeActiveWorkspaceSync();
    disposeActiveWorkspaceSync = null;
  }
  lastSyncedWorkspaceKey = null;
  bridgeInitialized = false;
  treeLoadSeq += 1;
  discoverSeq += 1;
  inFlightDirs.clear();
  setDiscoveringProjects(false);
  setExpandingDirs({});
  setWorkspaceTreeLoading(false);
  setWorkspaceTreeError(null);
  stopPomodoroInterval();
  pomodoroTargetEndTime = null;
}

export const ideStore = {
  // Single shared syncState() signal
  syncState,
  setSyncState,

  // Workspace & Mode State
  mode,
  setMode,
  activeProjectId,
  setActiveProjectId,
  workspacePath,
  setWorkspacePath,
  workspaceName,
  setWorkspaceName,
  recentWorkspaces,
  setRecentWorkspaces,
  discoveredProjects,
  discoveringProjects,
  projectScanRoots,
  setProjectScanRoots,
  addProjectScanRoot,
  removeProjectScanRoot,
  discoverLocalProjects,
  findSuggestedLocalFolder,
  clearWorkspacePath,
  tier1Packs,
  tier1PackStatuses,
  tier1Detecting,
  detectTier1Toolchains,
  runCmakeCompileCommands,
  scaffoldTier1Starter,
  ideStatus,
  projectContext,
  setProjectContext,

  // Explorer, Git, Locks, Conflicts, Activity & Output
  workspaceTree,
  workspaceTreeLoading,
  workspaceTreeError,
  expandingDirs,
  gitStatus,
  todoItems,
  activeLocks,
  conflicts,
  hasConflicts,
  agentActivity,
  outputLogs,

  // LSP sessions & diagnostics
  lspSessions,
  diagnostics,
  diagnosticCounts,
  diagnosticsForPath,
  startLspSession,
  stopLspSession,
  publishMockDiagnostics,
  applyDiagnosticsEvent,
  clearDiagnostics,

  // DAP Debugger
  dapSessions,
  dapState,
  dapOutputs,
  breakpointsForPath,
  activeDebugLineForPath,
  applyDapState,
  appendDapOutput,
  startDapSession,
  stopDapSession,
  dapStepAction,
  setBreakpointsForFile,
  toggleBreakpoint,
  applyMockDapState,
  resetDapState,

  // Layout & HUD state
  bottomTab,
  setBottomTab,
  showContextHud,
  setShowContextHud,
  explorerTab,
  setExplorerTab,
  activeActivityPanel,
  setActiveActivityPanel,
  selectedAtomId,
  setSelectedAtomId,

  // Modal & workspace switch signals (Sprint 7)
  ideSettingsOpen,
  setIdeSettingsOpen,
  projectManagerOpen,
  setProjectManagerOpen,
  workspaceSwitchRevision,
  setWorkspaceSwitchRevision,

  // View, Editor, Terminal & Language Advisor settings (Sprint 7)
  uiZoom,
  setUiZoom,
  showTabs,
  setShowTabs,
  showStatusBar,
  setShowStatusBar,
  editorFontFamily,
  setEditorFontFamily,
  editorFontSize,
  setEditorFontSize,
  editorWordWrap,
  setEditorWordWrap,
  editorLineNumbers,
  setEditorLineNumbers,
  terminalFontFamily,
  setTerminalFontFamily,
  terminalFontSize,
  setTerminalFontSize,
  terminalCursorBlink,
  setTerminalCursorBlink,
  showLanguageSuggestions,
  setShowLanguageSuggestions,

  // Theme state
  availableThemes,
  activeTheme,
  accentColor,

  // Pomodoro state
  pomodoroSeconds,
  pomodoroRunning,
  togglePomodoro,
  resetPomodoro,

  // Actions
  initIdeBridge,
  disposeIdeBridge,
  openWorkspace,
  bindFolderToProject,
  bindFolderToActiveProject,
  removeRecentWorkspace,
  openLiteFile,
  switchMode,
  refreshContext,
  refreshWorkspaceTree,
  loadDirectoryChildren,
  refreshWorkspaceFiles,
  refreshLocks,
  forceUnlock,
  acquireIdeLockForFile,
  moveTaskToColumn,
  startAppAndFlush,
  openCurrentInNovenApp,
  resolveConflict,
  applyThemeSelection,
  logActivity,
  appendOutputLog,
};

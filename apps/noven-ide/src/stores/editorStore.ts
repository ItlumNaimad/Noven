import { batch, createMemo, createSignal } from 'solid-js';
import {
  detectEditorLanguage,
  detectLiteFormat,
  type EditorLanguage,
  type LiteFormat,
  type NovenEditorSession,
} from '@noven/editor';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { ideApi } from '../services/ideApi';
import type {
  LiteTab,
  LockEntry,
  NvtPreviewResult,
  SyncConflictRecord,
  SyncStatusState,
  ViewSplitMode,
} from '../types/ide';

export interface OpenFileTabOptions {
  title?: string;
  format?: LiteFormat;
  language?: EditorLanguage;
  projectId?: string | null;
  noteId?: string | null;
  updatedAt?: string | null;
  lockedBy?: LockEntry | null;
  dirty?: boolean;
  activate?: boolean;
}

export interface SaveTabResult {
  saved: boolean;
  lockedBy?: LockEntry | null;
  conflict?: SyncConflictRecord | null;
  error?: string | null;
}

export interface PendingJumpLine {
  tabId: string;
  line: number;
  col?: number;
  seq: number;
}

export interface EditorSyncHooks {
  getProjectId?: () => string | null;
  getWorkspacePath?: () => string | null;
  onSyncStateUpdate?: (sync: SyncStatusState) => void;
  onConflictDetected?: (conflict: SyncConflictRecord) => void;
  onLockBlocked?: (path: string, lock: LockEntry) => void;
  onLogActivity?: (
    actor: string,
    message: string,
    kind: 'edit' | 'lock' | 'sync' | 'conflict'
  ) => void;
  onOutputLog?: (line: string) => void;
}

export const INITIAL_LITE_TABS: LiteTab[] = [
  {
    id: 'tab-spec',
    title: '00-Architecture.nvt',
    path: 'docs/00-Architecture.nvt',
    format: 'nvt',
    language: 'nvt',
    kind: 'editor',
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
    language: 'json',
    kind: 'editor',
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

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

function fileNameFromPath(p: string): string {
  const norm = normalizePath(p);
  const parts = norm.split('/');
  return parts[parts.length - 1] || p;
}

const sessionRegistry = new Map<string, NovenEditorSession>();
const savedBaselineContent = new Map<string, string>();
let activeEditorView: { tabId: string; view: EditorView } | null = null;
let syncHooks: EditorSyncHooks = {};
let previewRequestSeq = 0;
let jumpSeq = 0;

const [tabs, setTabs] = createSignal<LiteTab[]>(
  INITIAL_LITE_TABS.map((t) => ({ ...t }))
);
const [activeTabId, setActiveTabId] = createSignal<string>(INITIAL_LITE_TABS[0].id);
const [splitMode, setSplitMode] = createSignal<ViewSplitMode>('split');
const [fontSize, setFontSize] = createSignal<number>(14);
const [fontFamily, setFontFamily] = createSignal<'sans' | 'mono' | 'serif' | string>('mono');
const [nvtPreview, setNvtPreview] = createSignal<NvtPreviewResult | null>(null);
const [syntaxTokens, setSyntaxTokens] = createSignal<Record<string, string> | undefined>(undefined);
const [nextUntitledSeq, setNextUntitledSeq] = createSignal<number>(1);
const [pendingJumpLine, setPendingJumpLine] = createSignal<PendingJumpLine | null>(null);

for (const tab of INITIAL_LITE_TABS) {
  savedBaselineContent.set(tab.id, tab.content);
}

const activeTab = createMemo<LiteTab | undefined>(() => {
  const currentId = activeTabId();
  const list = tabs();
  return list.find((t) => t.id === currentId) ?? list[0];
});

function registerEditorSyncHooks(hooks: EditorSyncHooks): void {
  syncHooks = { ...syncHooks, ...hooks };
}

function getSession(tabId: string): NovenEditorSession | undefined {
  return sessionRegistry.get(tabId);
}

function saveSession(tabId: string, session: NovenEditorSession): void {
  if (!tabs().some((t) => t.id === tabId)) {
    return;
  }
  sessionRegistry.set(tabId, session);
}

function clearSession(tabId: string): void {
  sessionRegistry.delete(tabId);
}

function hasSession(tabId: string): boolean {
  return sessionRegistry.has(tabId);
}

function registerEditorView(tabId: string, view: EditorView | null): void {
  if (!view) {
    if (activeEditorView?.tabId === tabId) {
      activeEditorView = null;
    }
    return;
  }
  activeEditorView = { tabId, view };
  const jump = pendingJumpLine();
  if (jump && jump.tabId === tabId) {
    applyJumpToView(view, jump.line, jump.col);
    setPendingJumpLine(null);
  }
}

function applyJumpToView(view: EditorView, lineNumber: number, colNumber = 1): void {
  try {
    const totalLines = view.state.doc.lines;
    const clamped = Math.max(1, Math.min(totalLines, Math.floor(lineNumber)));
    const lineInfo = view.state.doc.line(clamped);
    const colOffset = Math.max(0, Math.min(lineInfo.length, Math.floor((colNumber || 1) - 1)));
    const pos = lineInfo.from + colOffset;
    view.dispatch({
      selection: EditorSelection.single(pos),
      effects: EditorView.scrollIntoView(pos, { y: 'center' }),
    });
    view.focus();
  } catch {
    // Ignore jump errors if view is unmounted or doc invalid
  }
}

function clearPendingJumpLine(): void {
  setPendingJumpLine(null);
}

function openFileTab(
  path: string,
  content?: string,
  opts: OpenFileTabOptions = {}
): LiteTab {
  const normTarget = normalizePath(path).toLowerCase();
  const existing = tabs().find(
    (t) => (t.kind ?? 'editor') === 'editor' && normalizePath(t.path).toLowerCase() === normTarget
  );

  if (existing) {
    let updatedTab = existing;
    if (content !== undefined && !existing.dirty && content !== existing.content) {
      const nextFormat = opts.format ?? detectLiteFormat(path, content);
      const nextLang = opts.language ?? detectEditorLanguage(path, content);
      setTabs((prev) =>
        prev.map((t) =>
          t.id === existing.id
            ? {
                ...t,
                content,
                format: nextFormat,
                language: nextLang,
                updatedAt: opts.updatedAt ?? t.updatedAt,
                noteId: opts.noteId ?? t.noteId,
                projectId: opts.projectId ?? t.projectId,
                lockedBy: opts.lockedBy !== undefined ? opts.lockedBy : t.lockedBy,
              }
            : t
        )
      );
      savedBaselineContent.set(existing.id, content);
      updatedTab = tabs().find((t) => t.id === existing.id) ?? existing;
    } else if (opts.lockedBy !== undefined) {
      setTabs((prev) =>
        prev.map((t) => (t.id === existing.id ? { ...t, lockedBy: opts.lockedBy } : t))
      );
      updatedTab = tabs().find((t) => t.id === existing.id) ?? existing;
    }
    if (opts.activate !== false) {
      setActiveTabId(existing.id);
    }
    return updatedTab;
  }

  const initialContent = content ?? '';
  const format = opts.format ?? detectLiteFormat(path, initialContent);
  const language = opts.language ?? detectEditorLanguage(path, initialContent);
  const id = `tab-file-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const newTab: LiteTab = {
    id,
    title: opts.title ?? fileNameFromPath(path),
    path,
    format,
    language,
    kind: 'editor',
    content: initialContent,
    dirty: Boolean(opts.dirty),
    projectId: opts.projectId ?? syncHooks.getProjectId?.() ?? null,
    noteId: opts.noteId ?? null,
    updatedAt: opts.updatedAt ?? null,
    lockedBy: opts.lockedBy ?? null,
  };

  savedBaselineContent.set(id, initialContent);

  batch(() => {
    setTabs((prev) => [...prev, newTab]);
    if (opts.activate !== false) {
      setActiveTabId(id);
    }
  });

  return newTab;
}

function addUntitledTab(): LiteTab {
  const seq = nextUntitledSeq();
  setNextUntitledSeq(seq + 1);
  const id = `tab-untitled-${seq}`;
  const content = `# Untitled Note ${seq}\n+[ ] Draft @task{draft-${seq}}\n`;
  const newTab: LiteTab = {
    id,
    title: `untitled-${seq}.nvt`,
    path: `notes/untitled-${seq}.nvt`,
    format: 'nvt',
    language: 'nvt',
    kind: 'editor',
    dirty: false,
    content,
    projectId: syncHooks.getProjectId?.() ?? null,
  };

  savedBaselineContent.set(id, content);
  batch(() => {
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(id);
  });
  return newTab;
}

function updateTabContent(tabId: string, content: string): void {
  setTabs((prev) =>
    prev.map((t) => (t.id === tabId ? { ...t, content, dirty: true } : t))
  );
}

function setTabLock(tabId: string, lock: LockEntry | null): void {
  setTabs((prev) =>
    prev.map((t) => (t.id === tabId ? { ...t, lockedBy: lock } : t))
  );
}

function markTabSaved(tabId: string, content: string, updatedAt?: string | null): void {
  savedBaselineContent.set(tabId, content);
  setTabs((prev) =>
    prev.map((t) =>
      t.id === tabId
        ? {
            ...t,
            content,
            dirty: false,
            lockedBy: null,
            updatedAt: updatedAt !== undefined ? updatedAt : t.updatedAt,
          }
        : t
    )
  );
}

async function saveActiveTab(forceOverride = false): Promise<SaveTabResult> {
  const tab = activeTab();
  if (!tab || (tab.kind ?? 'editor') !== 'editor') {
    return { saved: false, error: 'No active editor tab to save' };
  }

  try {
    if (!forceOverride) {
      const existingLock = await ideApi.checkResourceLock(tab.path);
      if (existingLock) {
        setTabLock(tab.id, existingLock);
        syncHooks.onLockBlocked?.(tab.path, existingLock);
        syncHooks.onOutputLog?.(
          `[LockGuard] Save blocked for ${tab.path} (locked by ${existingLock.locked_by})`
        );
        return {
          saved: false,
          lockedBy: existingLock,
          error: `Resource locked by ${existingLock.locked_by} until ${existingLock.until}`,
        };
      }
    }

    const writeResult = await ideApi.writeWorkspaceFile(tab.path, tab.content, forceOverride);
    if (!writeResult.written) {
      if (writeResult.locked_by) {
        setTabLock(tab.id, writeResult.locked_by);
        syncHooks.onLockBlocked?.(tab.path, writeResult.locked_by);
      }
      return {
        saved: false,
        lockedBy: writeResult.locked_by ?? null,
        error: writeResult.message ?? 'Failed to write file',
      };
    }

    const prevBaseline = savedBaselineContent.get(tab.id) ?? tab.content;
    markTabSaved(tab.id, tab.content);
    syncHooks.onLogActivity?.('noven_ide', `Saved ${tab.title}`, 'edit');
    syncHooks.onOutputLog?.(`[FS] Saved ${tab.path}`);

    const projectId = tab.projectId ?? syncHooks.getProjectId?.();
    if (tab.noteId && projectId) {
      const workspaceRoot = syncHooks.getWorkspacePath?.();
      let baseSnapshot = prevBaseline;
      if (workspaceRoot) {
        try {
          const head = await ideApi.getFileGitHeadContent(workspaceRoot, tab.path);
          if (head !== null) {
            baseSnapshot = head;
          }
        } catch {
          // keep baseline snapshot fallback
        }
      }

      const mutationRes = await ideApi.queueOrSendMutation({
        project_id: projectId,
        op: 'update_note',
        method: 'PUT',
        endpoint: `/api/projects/${projectId}/notes/${tab.noteId}`,
        payload: {
          content: tab.content,
          base_updated_at: tab.updatedAt ?? null,
          source: 'noven_ide',
        },
        base_updated_at: tab.updatedAt ?? null,
        base_snapshot: baseSnapshot,
        disk_snapshot: tab.content,
        resource_path: tab.path,
        entity_type: 'note',
        entity_id: tab.noteId,
      });

      syncHooks.onSyncStateUpdate?.(mutationRes.sync);

      if (mutationRes.status === 'conflict' && mutationRes.conflict) {
        openConflictTab(mutationRes.conflict);
        syncHooks.onConflictDetected?.(mutationRes.conflict);
        return {
          saved: true,
          conflict: mutationRes.conflict,
        };
      }

      if (
        mutationRes.status === 'applied' &&
        mutationRes.response &&
        typeof mutationRes.response === 'object'
      ) {
        const dataObj = mutationRes.response as Record<string, unknown>;
        if (typeof dataObj.updated_at === 'string') {
          markTabSaved(tab.id, tab.content, dataObj.updated_at);
        }
      }
    }

    return { saved: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    syncHooks.onOutputLog?.(`[Save Error] ${tab.path}: ${message}`);
    return { saved: false, error: message };
  }
}

function openKanbanTab(projectId: string, projectName?: string): LiteTab {
  const id = `kanban-${projectId || 'default'}`;
  const existing = tabs().find((t) => t.id === id);
  if (existing) {
    setActiveTabId(existing.id);
    return existing;
  }

  const newTab: LiteTab = {
    id,
    title: projectName ? `Kanban • ${projectName}` : 'Kanban Board',
    path: `kanban://${projectId || 'default'}`,
    format: 'nvt',
    language: 'nvt',
    kind: 'kanban',
    content: '',
    dirty: false,
    projectId: projectId || null,
  };

  batch(() => {
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(id);
  });
  return newTab;
}

function openConflictTab(conflict: SyncConflictRecord): LiteTab {
  const id = `conflict-${conflict.conflict_id}`;
  const existing = tabs().find((t) => t.id === id);
  if (existing) {
    setActiveTabId(existing.id);
    return existing;
  }

  const targetPath = conflict.resource_path || conflict.endpoint;
  const label = fileNameFromPath(targetPath);
  const synthesizedLock: LockEntry | null = conflict.locked_by
    ? {
        resource: targetPath,
        locked_by: conflict.locked_by,
        created_at: conflict.created_at,
        until: '2099-01-01T00:00:00Z',
      }
    : null;
  const newTab: LiteTab = {
    id,
    title: `Conflict: ${label}`,
    path: targetPath,
    format: detectLiteFormat(targetPath, conflict.disk_agent),
    language: detectEditorLanguage(targetPath, conflict.disk_agent),
    kind: 'conflict',
    conflictId: conflict.conflict_id,
    content: conflict.disk_agent,
    dirty: false,
    projectId: conflict.project_id,
    lockedBy: synthesizedLock,
    updatedAt: conflict.server_updated_at ?? null,
  };

  batch(() => {
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(id);
  });
  return newTab;
}

function closeTab(tabId: string, minTabs = 0): void {
  const current = tabs();
  if (current.length <= minTabs) return;
  const idx = current.findIndex((t) => t.id === tabId);
  if (idx === -1) return;

  const filtered = current.filter((t) => t.id !== tabId);
  clearSession(tabId);
  savedBaselineContent.delete(tabId);

  batch(() => {
    setTabs(filtered);
    if (activeTabId() === tabId && filtered.length > 0) {
      const nextIdx = Math.min(idx, filtered.length - 1);
      setActiveTabId(filtered[nextIdx].id);
    }
  });
  clearSession(tabId);
}

async function jumpToLine(filePath: string, line: number, col = 1): Promise<void> {
  const normTarget = normalizePath(filePath).toLowerCase();
  let targetTab = tabs().find(
    (t) => (t.kind ?? 'editor') === 'editor' && normalizePath(t.path).toLowerCase() === normTarget
  );

  if (!targetTab) {
    let content = '';
    try {
      content = await ideApi.readWorkspaceFile(filePath);
    } catch {
      content = '';
    }
    targetTab = openFileTab(filePath, content, { activate: true });
  } else {
    setActiveTabId(targetTab.id);
  }

  jumpSeq += 1;
  setPendingJumpLine({ tabId: targetTab.id, line, col, seq: jumpSeq });

  if (activeEditorView && activeEditorView.tabId === targetTab.id) {
    applyJumpToView(activeEditorView.view, line, col);
    setPendingJumpLine(null);
  }
}

async function refreshNvtPreview(
  content: string,
  projectId?: string | null
): Promise<NvtPreviewResult | null> {
  const reqId = ++previewRequestSeq;
  try {
    const result = await ideApi.parseNvtPreview(content, projectId);
    if (reqId === previewRequestSeq) {
      setNvtPreview(result);
    }
    return result;
  } catch {
    return null;
  }
}

function resetEditorStoreForTests(): void {
  sessionRegistry.clear();
  savedBaselineContent.clear();
  activeEditorView = null;
  previewRequestSeq = 0;
  jumpSeq = 0;
  batch(() => {
    setTabs(INITIAL_LITE_TABS.map((t) => ({ ...t })));
    setActiveTabId(INITIAL_LITE_TABS[0].id);
    setSplitMode('split');
    setFontSize(14);
    setFontFamily('mono');
    setNvtPreview(null);
    setSyntaxTokens(undefined);
    setNextUntitledSeq(1);
    setPendingJumpLine(null);
  });
  for (const tab of INITIAL_LITE_TABS) {
    savedBaselineContent.set(tab.id, tab.content);
  }
}

export const editorStore = {
  // Signals & Memos
  tabs,
  setTabs,
  activeTabId,
  setActiveTabId,
  activeTab,
  splitMode,
  setSplitMode,
  fontSize,
  setFontSize,
  fontFamily,
  setFontFamily,
  nvtPreview,
  setNvtPreview,
  syntaxTokens,
  setSyntaxTokens,
  pendingJumpLine,
  clearPendingJumpLine,

  // Session registry (NovenEditorSession preservation across tab & Lite<->Full switches)
  getSession,
  saveSession,
  clearSession,
  hasSession,
  registerEditorView,
  registerEditorSyncHooks,

  // Tab & Editor Actions
  openFileTab,
  addUntitledTab,
  updateTabContent,
  setTabLock,
  markTabSaved,
  saveActiveTab,
  openKanbanTab,
  openConflictTab,
  closeTab,
  jumpToLine,
  refreshNvtPreview,
  resetEditorStoreForTests,
};

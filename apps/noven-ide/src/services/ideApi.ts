import { Channel, invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { NvThemeV1 } from '@noven/ui-tokens';
import type {
  ActiveThemeResponse,
  CmakeCompileCommandsResult,
  CreatedProjectResult,
  DapBreakpoint,
  DapOutputEvent,
  DapSessionConfig,
  DapSessionInfo,
  DapStateSnapshot,
  DapStepAction,
  DiscoveredProject,
  ExtensionManifest,
  ExtensionPermission,
  FlushOutboxResult,
  IdeCliOpenEvent,
  IdeConnectionChangedEvent,
  IdeDomainEvent,
  IdeMcpOpenEvent,
  IdeStatusResponse,
  IdeThemeChangedEvent,
  InstallPackageResult,
  InstalledExtension,
  InstalledMarketplacePackage,
  LaunchContext,
  LockEntry,
  LspDiagnostic,
  LspDiagnosticsEvent,
  LspSessionConfig,
  LspSessionInfo,
  MarketplaceCatalogItem,
  MarketplaceCategory,
  MarketplaceSyncResult,
  MutationBridgeResult,
  MutationRequest,
  NvtPreviewResult,
  PermissionCheckResult,
  ProjectContextBridgeResult,
  ProjectSummary,
  PtyOutputEvent,
  ScaffoldStarterResult,
  SyncConflictRecord,
  SyncStatusState,
  ThemeDescriptor,
  ThreeWayDiffLine,
  ThreeWayDiffResult,
  Tier1PackDefinition,
  Tier1PackStatus,
  TodoNovenItem,
  WorkspaceGitStatus,
  WorkspaceTreeNode,
  WorkspaceWriteResult,
} from '../types/ide';

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as Record<string, unknown>;
  return Boolean(win.__TAURI_INTERNALS__ || win.__TAURI__);
}

async function invokeTauri<T>(
  command: string,
  args?: Record<string, unknown>,
  fallback?: () => T | Promise<T>
): Promise<T> {
  if (!isTauriRuntime()) {
    if (fallback) {
      return await fallback();
    }
    throw new Error(`Tauri runtime unavailable for command: ${command}`);
  }
  return await invoke<T>(command, args);
}

async function listenTauri<T>(
  eventName: string,
  handler: (payload: T) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  try {
    return await listen<T>(eventName, (event) => {
      handler(event.payload);
    });
  } catch {
    return () => {};
  }
}

function escapeHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fallbackParseNvtPreview(content: string): NvtPreviewResult {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const lines = content.split(/\r?\n/);
  let nodeCount = 0;
  let directiveCount = 0;
  let taskCount = 0;
  const htmlParts: string[] = [];

  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    nodeCount += 1;
    const h = t.match(/^(#{1,6})\s+(.+)$/);
    if (h) {
      htmlParts.push(`<h${h[1].length}>${escapeHtml(h[2])}</h${h[1].length}>`);
      continue;
    }
    if (/^\+\[[ xX/~-]\]\s+/.test(t)) {
      taskCount += 1;
      const checked = /^\+\[[xX]\]/.test(t) ? 'checked' : '';
      const label = t.replace(/^\+\[[ xX/~-]\]\s+/, '');
      htmlParts.push(
        `<p class="nvt-checkbox"><input type="checkbox" disabled ${checked} /> ${escapeHtml(label)}</p>`
      );
      continue;
    }
    if (/^(kanban|burndown|velocity|calendar|progress_bar|box|note|warn|tip|error)\{/.test(t)) {
      directiveCount += 1;
      htmlParts.push(`<div class="nvt-directive"><code>${escapeHtml(t)}</code></div>`);
      continue;
    }
    if (/@task\{[^}]+\}/.test(t)) {
      taskCount += 1;
    }
    htmlParts.push(`<p>${escapeHtml(line)}</p>`);
  }

  const ended = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    html: htmlParts.join('\n'),
    node_count: Math.max(1, nodeCount),
    directive_count: directiveCount,
    task_count: taskCount,
    parse_ms: Math.max(0.1, ended - started),
  };
}

function fallbackThreeWayDiff(
  base: string,
  sqliteTruth: string,
  diskAgent: string
): ThreeWayDiffResult {
  const usesCrlf = diskAgent.includes('\r\n') || base.includes('\r\n');
  const norm = (s: string) => s.replace(/\r\n/g, '\n').split('\n');
  const baseLines = norm(base);
  const sqliteLines = norm(sqliteTruth);
  const diskLines = norm(diskAgent);
  const maxLen = Math.max(baseLines.length, sqliteLines.length, diskLines.length);

  const lines: ThreeWayDiffLine[] = [];
  const merged: string[] = [];
  let conflictCount = 0;

  for (let i = 0; i < maxLen; i += 1) {
    const b = baseLines[i] ?? '';
    const s = sqliteLines[i] ?? '';
    const d = diskLines[i] ?? '';

    if (s === d) {
      lines.push({
        kind: 'unchanged',
        line_number: i + 1,
        base_line: b,
        sqlite_line: s,
        disk_line: d,
        merged_line: s,
      });
      merged.push(s);
    } else if (s === b) {
      lines.push({
        kind: 'disk_only',
        line_number: i + 1,
        base_line: b,
        sqlite_line: s,
        disk_line: d,
        merged_line: d,
      });
      merged.push(d);
    } else if (d === b) {
      lines.push({
        kind: 'sqlite_only',
        line_number: i + 1,
        base_line: b,
        sqlite_line: s,
        disk_line: d,
        merged_line: s,
      });
      merged.push(s);
    } else {
      conflictCount += 1;
      lines.push({
        kind: 'conflict',
        line_number: i + 1,
        base_line: b,
        sqlite_line: s,
        disk_line: d,
        merged_line: null,
      });
      merged.push('<<<<<<< SQLite Truth');
      merged.push(s);
      merged.push('=======');
      merged.push(d);
      merged.push('>>>>>>> Disk / Agent');
    }
  }

  const lineEnding = usesCrlf ? '\r\n' : '\n';
  return {
    lines,
    auto_merged: merged.join(lineEnding),
    has_conflicts: conflictCount > 0,
    conflict_count: conflictCount,
    line_ending: lineEnding,
  };
}

const DEFAULT_SYNC_STATE: SyncStatusState = {
  status: 'offline',
  outbox_count: 0,
  conflict_count: 0,
  api_port: null,
  last_error: null,
};

export const ideApi = {
  // Core status & launch
  async getIdeStatus(): Promise<IdeStatusResponse> {
    return invokeTauri<IdeStatusResponse>('get_ide_status', undefined, () => ({
      app_name: 'Noven IDE',
      identifier: 'app.noven.ide',
      version: '0.6.0',
      source: 'noven_ide',
      active_locks_count: 0,
      nvt_core_ready: true,
    }));
  },

  async getLaunchContext(): Promise<LaunchContext> {
    return invokeTauri<LaunchContext>('get_launch_context', undefined, () => ({
      project_id: null,
      lite_path: null,
      workspace_path: null,
      initial_mode: 'welcome',
    }));
  },

  async updateIdeActiveWorkspace(
    workspacePath: string | null,
    activeFilePath: string | null,
    projectId: string | null
  ): Promise<void> {
    await invokeTauri<void>(
      'update_ide_active_workspace',
      {
        workspacePath: workspacePath ?? null,
        activeFilePath: activeFilePath ?? null,
        projectId: projectId ?? null,
      },
      () => undefined
    );
  },

  async parseNvtPreview(content: string, projectId?: string | null): Promise<NvtPreviewResult> {
    return invokeTauri<NvtPreviewResult>(
      'parse_nvt_preview',
      { content, projectId: projectId ?? null },
      () => fallbackParseNvtPreview(content)
    );
  },

  // Locks & 3-way diff (M2B)
  async listActiveLocks(): Promise<LockEntry[]> {
    return invokeTauri<LockEntry[]>('list_active_locks', undefined, () => []);
  },

  async checkResourceLock(resource: string): Promise<LockEntry | null> {
    return invokeTauri<LockEntry | null>('check_resource_lock', { resource }, () => null);
  },

  async acquireIdeLock(resource: string, ttlSeconds?: number): Promise<LockEntry> {
    return invokeTauri<LockEntry>(
      'acquire_ide_lock',
      { resource, ttlSeconds: ttlSeconds ?? 7200 },
      () => {
        const now = new Date();
        const until = new Date(now.getTime() + (ttlSeconds ?? 7200) * 1000);
        return {
          resource,
          locked_by: 'noven_ide',
          created_at: now.toISOString(),
          until: until.toISOString(),
          ttl_seconds: ttlSeconds ?? 7200,
        };
      }
    );
  },

  async releaseIdeLock(resource: string, force = false): Promise<boolean> {
    return invokeTauri<boolean>('release_ide_lock', { resource, force }, () => true);
  },

  async computeThreeWayDiff(
    base: string,
    sqliteTruth: string,
    diskAgent: string
  ): Promise<ThreeWayDiffResult> {
    return invokeTauri<ThreeWayDiffResult>(
      'compute_three_way_diff',
      { base, sqliteTruth, diskAgent },
      () => fallbackThreeWayDiff(base, sqliteTruth, diskAgent)
    );
  },

  // Bridge, RO-DB, Outbox & WS (M2A)
  async getSyncState(projectId?: string | null): Promise<SyncStatusState> {
    return invokeTauri<SyncStatusState>(
      'get_sync_state',
      { projectId: projectId ?? null },
      () => ({ ...DEFAULT_SYNC_STATE })
    );
  },

  async fetchProjectContext(
    projectId?: string | null,
    workspacePath?: string | null
  ): Promise<ProjectContextBridgeResult> {
    return invokeTauri<ProjectContextBridgeResult>(
      'fetch_project_context',
      {
        projectId: projectId ?? null,
        workspacePath: workspacePath ?? null,
      },
      () => ({
        project_id: projectId ?? null,
        context: null,
        sync: { ...DEFAULT_SYNC_STATE },
        conflicts: [],
      })
    );
  },

  async listProjectsBridge(): Promise<ProjectSummary[]> {
    return invokeTauri<ProjectSummary[]>('list_projects_bridge', undefined, () => []);
  },

  async queueOrSendMutation(request: MutationRequest): Promise<MutationBridgeResult> {
    return invokeTauri<MutationBridgeResult>('queue_or_send_mutation', { request }, () => ({
      status: 'queued',
      replay: false,
      response: null,
      conflict: null,
      sync: { ...DEFAULT_SYNC_STATE, outbox_count: 1 },
    }));
  },

  async flushOutbox(projectId: string): Promise<FlushOutboxResult> {
    return invokeTauri<FlushOutboxResult>('flush_outbox', { projectId }, () => ({
      applied_count: 0,
      conflict_count: 0,
      remaining_count: 0,
      conflicts: [],
      sync: { ...DEFAULT_SYNC_STATE },
    }));
  },

  async startNovenAppBackground(projectId?: string | null): Promise<SyncStatusState> {
    return invokeTauri<SyncStatusState>(
      'start_noven_app_background',
      { projectId: projectId ?? null },
      () => ({
        ...DEFAULT_SYNC_STATE,
        last_error: 'Noven App binary unavailable in standalone browser mode',
      })
    );
  },

  async openInNovenApp(projectId?: string | null, noteId?: string | null): Promise<void> {
    await invokeTauri<void>(
      'open_in_noven_app',
      { projectId: projectId ?? null, noteId: noteId ?? null },
      () => undefined
    );
  },

  async launchNovenPhoto(
    filePath?: string | null,
    projectId?: string | null
  ): Promise<string> {
    return invokeTauri<string>(
      'launch_noven_photo',
      { filePath: filePath ?? null, projectId: projectId ?? null },
      () => ''
    );
  },

  async connectAppWs(): Promise<boolean> {
    return invokeTauri<boolean>('connect_app_ws', undefined, () => false);
  },

  async listPersistedConflicts(projectId: string): Promise<SyncConflictRecord[]> {
    return invokeTauri<SyncConflictRecord[]>(
      'list_persisted_conflicts',
      { projectId },
      () => []
    );
  },

  async resolvePersistedConflict(projectId: string, conflictId: string): Promise<boolean> {
    return invokeTauri<boolean>(
      'resolve_persisted_conflict',
      { projectId, conflictId },
      () => true
    );
  },

  // Theme Sync (M2A)
  async listThemesBridge(): Promise<ThemeDescriptor[]> {
    return invokeTauri<ThemeDescriptor[]>('list_themes_bridge', undefined, () => []);
  },

  async getThemeBridge(slug: string): Promise<NvThemeV1 | null> {
    return invokeTauri<NvThemeV1 | null>('get_theme_bridge', { slug }, () => null);
  },

  async setActiveThemeBridge(
    theme: string,
    accentColor?: string | null,
    customThemePath?: string | null
  ): Promise<ActiveThemeResponse> {
    return invokeTauri<ActiveThemeResponse>(
      'set_active_theme_bridge',
      {
        theme,
        accentColor: accentColor ?? null,
        customThemePath: customThemePath ?? null,
      },
      () => ({
        theme,
        accent_color: accentColor ?? '#6366f1',
        custom_theme_path: customThemePath ?? null,
      })
    );
  },

  // Workspace FS, TODO(@noven), Git & Native Pickers (M2B)
  async listWorkspaceTree(rootPath: string, maxDepth?: number): Promise<WorkspaceTreeNode[]> {
    return invokeTauri<WorkspaceTreeNode[]>(
      'list_workspace_tree',
      { rootPath, maxDepth: maxDepth ?? 2 },
      () => []
    );
  },

  async listDirectoryChildren(
    rootPath: string,
    dirPath: string
  ): Promise<WorkspaceTreeNode[]> {
    return invokeTauri<WorkspaceTreeNode[]>(
      'list_directory_children',
      { rootPath, dirPath },
      () => []
    );
  },

  async readWorkspaceFile(path: string): Promise<string> {
    return invokeTauri<string>('read_workspace_file', { path }, () => '');
  },

  async writeWorkspaceFile(
    path: string,
    content: string,
    forceOverride = false
  ): Promise<WorkspaceWriteResult> {
    return invokeTauri<WorkspaceWriteResult>(
      'write_workspace_file',
      { path, content, forceOverride },
      () => ({
        written: true,
        locked_by: null,
        message: null,
      })
    );
  },

  async scanTodoNoven(rootPath: string): Promise<TodoNovenItem[]> {
    return invokeTauri<TodoNovenItem[]>('scan_todo_noven', { rootPath }, () => []);
  },

  async getWorkspaceGitStatus(rootPath: string): Promise<WorkspaceGitStatus> {
    return invokeTauri<WorkspaceGitStatus>('get_workspace_git_status', { rootPath }, () => ({
      is_repo: false,
      branch: null,
      modified_files: [],
      untracked_files: [],
      file_statuses: {},
    }));
  },

  async getFileGitHeadContent(rootPath: string, relPath: string): Promise<string | null> {
    return invokeTauri<string | null>(
      'get_file_git_head_content',
      { rootPath, relPath },
      () => null
    );
  },

  async getFileGitDiff(rootPath: string, relPath: string): Promise<string> {
    return invokeTauri<string>('get_file_git_diff', { rootPath, relPath }, () => '');
  },

  async pickWorkspaceFolder(): Promise<string | null> {
    return invokeTauri<string | null>('pick_workspace_folder', undefined, () => null);
  },

  async pickQuickFile(): Promise<string | null> {
    return invokeTauri<string | null>('pick_quick_file', undefined, () => null);
  },

  async checkPathsExist(paths: string[]): Promise<string[]> {
    return invokeTauri<string[]>('check_paths_exist', { paths }, () => []);
  },

  async discoverLocalProjects(extraRoots?: string[]): Promise<DiscoveredProject[]> {
    return invokeTauri<DiscoveredProject[]>(
      'discover_local_projects',
      { extraRoots: extraRoots ?? [] },
      () => []
    );
  },

  async createWorkspaceProject(
    parentDir: string,
    name: string,
    template: string,
    initGit: boolean
  ): Promise<CreatedProjectResult> {
    return invokeTauri<CreatedProjectResult>(
      'create_workspace_project',
      { parentDir, name, template, initGit },
      () => {
        throw new Error(
          'Tauri runtime unavailable for command: create_workspace_project'
        );
      }
    );
  },

  async gitInitRepo(rootPath: string): Promise<boolean> {
    return invokeTauri<boolean>('git_init_repo', { rootPath }, () => {
      throw new Error('Tauri runtime unavailable for command: git_init_repo');
    });
  },

  // PTY Terminal (M2B)
  async ptySpawn(
    cwd: string | null,
    cols: number,
    rows: number,
    onOutput: (event: PtyOutputEvent) => void
  ): Promise<string> {
    if (!isTauriRuntime()) {
      return `mock-pty-${Date.now()}`;
    }
    const channel = new Channel<PtyOutputEvent>();
    channel.onmessage = (message) => {
      onOutput(message);
    };
    return await invoke<string>('pty_spawn', {
      cwd: cwd ?? null,
      cols,
      rows,
      onOutput: channel,
    });
  },

  async ptyWrite(sessionId: string, data: string): Promise<void> {
    await invokeTauri<void>('pty_write', { sessionId, data }, () => undefined);
  },

  async ptyResize(sessionId: string, cols: number, rows: number): Promise<void> {
    await invokeTauri<void>('pty_resize', { sessionId, cols, rows }, () => undefined);
  },

  async ptyKill(sessionId: string): Promise<void> {
    await invokeTauri<void>('pty_kill', { sessionId }, () => undefined);
  },

  // LSP Supervisor (Phase 2 foundation)
  async lspStartSession(config: LspSessionConfig): Promise<LspSessionInfo> {
    const fallbackId = config.session_id ?? `lsp-${config.language}-${Date.now()}`;
    return invokeTauri<LspSessionInfo>('lsp_start_session', { config }, () => ({
      session_id: fallbackId,
      language: config.language,
      transport_kind: config.transport.kind,
      endpoint:
        config.transport.kind === 'tcp'
          ? `${config.transport.host ?? '127.0.0.1'}:${config.transport.port ?? 6005}`
          : config.transport.command,
      status: 'starting',
      retry_attempt: 0,
      last_error: null,
      diagnostics_count: 0,
      started_at: new Date().toISOString(),
    }));
  },

  async lspStopSession(sessionId: string): Promise<boolean> {
    return invokeTauri<boolean>('lsp_stop_session', { sessionId }, () => true);
  },

  async lspListSessions(): Promise<LspSessionInfo[]> {
    return invokeTauri<LspSessionInfo[]>('lsp_list_sessions', undefined, () => []);
  },

  async lspGetDiagnostics(filePath?: string | null): Promise<LspDiagnostic[]> {
    return invokeTauri<LspDiagnostic[]>(
      'lsp_get_diagnostics',
      { filePath: filePath ?? null },
      () => []
    );
  },

  async lspPublishMockDiagnostics(
    sessionId: string,
    uri: string,
    diagnostics: LspDiagnostic[]
  ): Promise<LspDiagnosticsEvent> {
    const normalizedPath = uri.replace(/^file:\/\/\/?/i, '');
    return invokeTauri<LspDiagnosticsEvent>(
      'lsp_publish_mock_diagnostics',
      { sessionId, uri, diagnostics },
      () => ({
        session_id: sessionId,
        uri,
        file_path: normalizedPath,
        diagnostics: diagnostics.map((d) => ({
          ...d,
          uri,
          file_path: d.file_path || normalizedPath,
          session_id: sessionId,
        })),
      })
    );
  },

  // Tauri Event Subscriptions
  onIdeCliOpen(handler: (payload: IdeCliOpenEvent) => void): Promise<UnlistenFn> {
    return listenTauri<IdeCliOpenEvent>('ide:cli-open', handler);
  },

  onIdeMcpOpen(handler: (payload: IdeMcpOpenEvent) => void): Promise<UnlistenFn> {
    return listenTauri<IdeMcpOpenEvent>('ide:mcp-open', handler);
  },

  onIdeSyncState(handler: (payload: SyncStatusState) => void): Promise<UnlistenFn> {
    return listenTauri<SyncStatusState>('ide:sync-state', handler);
  },

  onIdeSyncConflict(handler: (payload: SyncConflictRecord) => void): Promise<UnlistenFn> {
    return listenTauri<SyncConflictRecord>('ide:sync-conflict', handler);
  },

  onIdeThemeChanged(handler: (payload: IdeThemeChangedEvent) => void): Promise<UnlistenFn> {
    return listenTauri<IdeThemeChangedEvent>('ide:theme-changed', handler);
  },

  onIdeDomainEvent(handler: (payload: IdeDomainEvent) => void): Promise<UnlistenFn> {
    return listenTauri<IdeDomainEvent>('ide:domain-event', handler);
  },

  onIdeConnectionChanged(
    handler: (payload: IdeConnectionChangedEvent) => void
  ): Promise<UnlistenFn> {
    return listenTauri<IdeConnectionChangedEvent>('ide:connection-changed', handler);
  },

  onLspDiagnostics(handler: (payload: LspDiagnosticsEvent) => void): Promise<UnlistenFn> {
    return listenTauri<LspDiagnosticsEvent>('lsp:diagnostics', handler);
  },

  onLspStatus(handler: (payload: LspSessionInfo) => void): Promise<UnlistenFn> {
    return listenTauri<LspSessionInfo>('lsp:status', handler);
  },

  // DAP Debugger Bridge (Issue #32)
  async dapStartSession(config: DapSessionConfig): Promise<DapSessionInfo> {
    const fallbackId = config.session_id ?? `dap-${config.adapter}-${Date.now()}`;
    return invokeTauri<DapSessionInfo>('dap_start_session', { config }, () => ({
      session_id: fallbackId,
      name: config.name ?? `${config.adapter} Debug`,
      adapter: config.adapter,
      transport_kind: config.transport.kind,
      endpoint:
        config.transport.kind === 'tcp'
          ? `${config.transport.host ?? '127.0.0.1'}:${config.transport.port ?? 6006}`
          : config.transport.command,
      status: 'starting',
      last_error: null,
      started_at: new Date().toISOString(),
    }));
  },

  async dapStopSession(sessionId: string): Promise<boolean> {
    return invokeTauri<boolean>('dap_stop_session', { sessionId }, () => true);
  },

  async dapListSessions(): Promise<DapSessionInfo[]> {
    return invokeTauri<DapSessionInfo[]>('dap_list_sessions', undefined, () => []);
  },

  async dapSetBreakpoints(filePath: string, lines: number[]): Promise<DapBreakpoint[]> {
    return invokeTauri<DapBreakpoint[]>(
      'dap_set_breakpoints',
      { filePath, lines },
      () =>
        Array.from(new Set(lines.filter((l) => l > 0)))
          .sort((a, b) => a - b)
          .map((line) => ({
            file_path: filePath,
            line,
            verified: true,
            condition: null,
          }))
    );
  },

  async dapStepAction(sessionId: string | null, action: DapStepAction): Promise<boolean> {
    return invokeTauri<boolean>(
      'dap_step_action',
      { sessionId, action },
      () => true
    );
  },

  async dapGetState(): Promise<DapStateSnapshot> {
    return invokeTauri<DapStateSnapshot>('dap_get_state', undefined, () => ({
      session_id: null,
      status: 'terminated',
      active_thread_id: null,
      stop_reason: null,
      active_frame: null,
      call_stack: [],
      variables: [],
      breakpoints: {},
      last_error: null,
    }));
  },

  async dapGetOutputs(): Promise<DapOutputEvent[]> {
    return invokeTauri<DapOutputEvent[]>('dap_get_outputs', undefined, () => []);
  },

  async dapApplyMockState(snapshot: DapStateSnapshot): Promise<DapStateSnapshot> {
    return invokeTauri<DapStateSnapshot>('dap_apply_mock_state', { snapshot }, () => snapshot);
  },

  onDapState(handler: (payload: DapStateSnapshot) => void): Promise<UnlistenFn> {
    return listenTauri<DapStateSnapshot>('dap:state', handler);
  },

  onDapOutput(handler: (payload: DapOutputEvent) => void): Promise<UnlistenFn> {
    return listenTauri<DapOutputEvent>('dap:output', handler);
  },

  // Tier-1 Language Packs & Toolchains (Issue #33)
  async listTier1Packs(): Promise<Tier1PackDefinition[]> {
    return invokeTauri<Tier1PackDefinition[]>('list_tier1_packs', undefined, () => []);
  },

  async detectTier1Toolchains(): Promise<Tier1PackStatus[]> {
    return invokeTauri<Tier1PackStatus[]>('detect_tier1_toolchains', undefined, () => []);
  },

  async generateCmakeCompileCommands(
    projectDir: string,
    buildDir?: string | null,
    generator?: string | null
  ): Promise<CmakeCompileCommandsResult> {
    return invokeTauri<CmakeCompileCommandsResult>(
      'generate_cmake_compile_commands',
      {
        projectDir,
        buildDir: buildDir ?? null,
        generator: generator ?? null,
      },
      () => ({
        ok: false,
        command_line: `cmake -S ${projectDir} -B ${buildDir ?? `${projectDir}/build`} -DCMAKE_EXPORT_COMPILE_COMMANDS=ON`,
        args: ['-S', projectDir, '-B', buildDir ?? `${projectDir}/build`, '-DCMAKE_EXPORT_COMPILE_COMMANDS=ON'],
        compile_commands_path: `${buildDir ?? `${projectDir}/build`}/compile_commands.json`,
        stdout: '',
        stderr: '',
        error: 'Tauri runtime unavailable',
      })
    );
  },

  async scaffoldTier1Starter(
    templateId: string,
    targetDir: string,
    projectName?: string | null
  ): Promise<ScaffoldStarterResult> {
    return invokeTauri<ScaffoldStarterResult>(
      'scaffold_tier1_starter',
      {
        templateId,
        targetDir,
        projectName: projectName ?? null,
      },
      () => ({
        template_id: templateId,
        project_name: projectName ?? templateId,
        target_dir: targetDir,
        nvt_doc_path: `${targetDir}/00-Starter.nvt`,
        files_created: [`${targetDir}/00-Starter.nvt`],
      })
    );
  },

  // Marketplace (Issue #38)
  async marketplaceSearch(
    query?: string | null,
    category?: MarketplaceCategory | null
  ): Promise<MarketplaceCatalogItem[]> {
    return invokeTauri<MarketplaceCatalogItem[]>(
      'marketplace_search',
      {
        query: query ?? null,
        category: category ?? null,
      },
      () => []
    );
  },

  async marketplaceImportVsix(manifestJson: string): Promise<InstalledMarketplacePackage> {
    return invokeTauri<InstalledMarketplacePackage>(
      'marketplace_import_vsix',
      { manifestJson },
      () => {
        throw new Error('Tauri runtime unavailable for declarative VSIX import');
      }
    );
  },

  async marketplaceListInstalled(): Promise<InstalledMarketplacePackage[]> {
    return invokeTauri<InstalledMarketplacePackage[]>(
      'marketplace_list_installed',
      undefined,
      () => []
    );
  },

  async marketplaceSyncRemote(url?: string | null): Promise<MarketplaceSyncResult> {
    return invokeTauri<MarketplaceSyncResult>(
      'marketplace_sync_remote',
      { url: url ?? null },
      () => ({
        source: 'offline_cache',
        not_modified: false,
        items: [],
        etag: null,
        warning: 'Tauri runtime unavailable',
      })
    );
  },

  async marketplaceInstallPackage(
    kind: string,
    packageId: string,
    payloadJson: string
  ): Promise<InstallPackageResult> {
    return invokeTauri<InstallPackageResult>(
      'marketplace_install_package',
      { kind, packageId, payloadJson },
      () => {
        throw new Error('Tauri runtime unavailable for marketplace_install_package');
      }
    );
  },

  // WASM Extensions Sandbox (Issue #39)
  async extRegisterManifest(manifest: ExtensionManifest): Promise<InstalledExtension> {
    return invokeTauri<InstalledExtension>('ext_register_manifest', { manifest }, () => {
      throw new Error('Tauri runtime unavailable for ext_register_manifest');
    });
  },

  async extListExtensions(): Promise<InstalledExtension[]> {
    return invokeTauri<InstalledExtension[]>('ext_list_extensions', undefined, () => []);
  },

  async extSetPermission(
    extensionId: string,
    permission: ExtensionPermission,
    granted: boolean
  ): Promise<InstalledExtension> {
    return invokeTauri<InstalledExtension>(
      'ext_set_permission',
      { extensionId, permission, granted },
      () => {
        throw new Error('Tauri runtime unavailable for ext_set_permission');
      }
    );
  },

  async extCheckPermission(
    extensionId: string,
    permission: ExtensionPermission,
    context?: string | null
  ): Promise<PermissionCheckResult> {
    return invokeTauri<PermissionCheckResult>(
      'ext_check_permission',
      { extensionId, permission, context: context ?? null },
      () => ({
        extension_id: extensionId,
        permission,
        allowed: false,
        reason: 'Tauri runtime unavailable',
        recorded_at: new Date().toISOString(),
      })
    );
  },
};

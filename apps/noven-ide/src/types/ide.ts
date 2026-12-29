import type { EditorLanguage, LiteFormat } from '@noven/editor';

export type IdeMode = 'welcome' | 'lite' | 'full';

export type ViewSplitMode = 'code' | 'split' | 'preview';

export type BottomPanelTab = 'terminal' | 'problems' | 'output' | 'git';

export type ExplorerTab = 'files' | 'noven';

export type ActivityPanel =
  | 'explorer'
  | 'search'
  | 'git'
  | 'debug'
  | 'marketplace'
  | 'extensions'
  | 'kanban';

export type IdeTabKind = 'editor' | 'kanban' | 'conflict';

export type Priority = 'none' | 'low' | 'medium' | 'high' | 'critical';

export type SyncStatusKind = 'online' | 'offline' | 'reconnecting';

export interface RecentWorkspace {
  id: string;
  name: string;
  path: string;
  stack: string;
  lastOpened: string;
  preferredMode: 'lite' | 'full';
  projectId?: string | null;
}

export interface DiscoveredProject {
  name: string;
  path: string;
  stack: string;
  has_git: boolean;
  markers: string[];
}

export interface Tier1Pack {
  id: string;
  name: string;
  languages: string;
  transport: string;
  status: 'Ready' | 'Installed' | 'Available';
}

export interface LockEntry {
  resource: string;
  locked_by: string;
  created_at: string;
  until: string;
  ttl_seconds?: number | null;
  files?: string[];
  purpose?: string | null;
}

export interface LiteTab {
  id: string;
  title: string;
  path: string;
  format: LiteFormat;
  content: string;
  dirty: boolean;
  kind?: IdeTabKind;
  language?: EditorLanguage;
  lockedBy?: LockEntry | null;
  conflictId?: string;
  projectId?: string | null;
  noteId?: string | null;
  updatedAt?: string | null;
}

export type IdeTab = LiteTab;

export interface IdeStatusResponse {
  app_name: string;
  identifier: string;
  version: string;
  source: string;
  active_locks_count: number;
  nvt_core_ready: boolean;
}

export interface NvtPreviewResult {
  html: string;
  node_count: number;
  directive_count: number;
  task_count: number;
  parse_ms: number;
}

export interface LaunchContext {
  project_id: string | null;
  lite_path: string | null;
  workspace_path: string | null;
  initial_mode: IdeMode;
}

export interface SyncStatusState {
  status: SyncStatusKind;
  outbox_count: number;
  conflict_count: number;
  api_port: number | null;
  last_error: string | null;
}

export interface ContextColumnSummary {
  id: string;
  name: string;
  color: string;
  is_done: boolean;
  tasks_count: number;
}

export interface ContextTaskSummary {
  short_id?: string | null;
  title: string;
  column_id: string;
  column_name: string;
  priority: Priority;
  updated_at: string;
  completed_at?: string | null;
}

export interface TasksSummary {
  total: number;
  open: number;
  done: number;
  overdue: number;
  by_id: Record<string, ContextTaskSummary>;
}

export interface NoteIndexEntry {
  id: string;
  title: string;
  folder?: string | null;
  file_path?: string | null;
  content_hash: string;
  updated_at: string;
}

export interface SprintSummary {
  id: string;
  project_id: string;
  name: string;
  goal: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
  is_completed: boolean;
  velocity?: number | null;
  created_at: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  short_desc: string;
  icon_path?: string | null;
  color: string;
  detailed_doc?: string | null;
  has_sprints: boolean;
  created_at: string;
  updated_at: string;
  last_opened_at?: string | null;
  sort_order: number;
  is_archived: boolean;
  cover_image?: string | null;
  project_dir?: string | null;
  target_date?: string | null;
}

export interface ProjectContext {
  project: ProjectSummary;
  columns: ContextColumnSummary[];
  active_sprint: SprintSummary | null;
  tasks_summary: TasksSummary;
  notes_index: NoteIndexEntry[];
  active_locks: LockEntry[];
}

export interface SyncConflictRecord {
  conflict_id: string;
  project_id: string;
  mutation_id: string;
  entity_type: string;
  entity_id: string;
  resource_path?: string | null;
  endpoint: string;
  method: string;
  base_updated_at?: string | null;
  server_updated_at?: string | null;
  base_snapshot: string;
  sqlite_truth: string;
  disk_agent: string;
  pending_payload: unknown;
  locked_by?: string | null;
  created_at: string;
}

export interface ProjectContextBridgeResult {
  project_id: string | null;
  context: ProjectContext | null;
  sync: SyncStatusState;
  conflicts: SyncConflictRecord[];
}

export interface MutationRequest {
  project_id: string;
  op: string;
  method: string;
  endpoint: string;
  payload: unknown;
  base_updated_at?: string | null;
  base_snapshot?: string | null;
  disk_snapshot?: string | null;
  resource_path?: string | null;
  entity_type?: string | null;
  entity_id?: string | null;
}

export interface MutationBridgeResult {
  status: 'applied' | 'queued' | 'conflict';
  replay: boolean;
  response?: unknown | null;
  sync: SyncStatusState;
  conflict?: SyncConflictRecord | null;
}

export type MutationResult = MutationBridgeResult;

export interface FlushOutboxResult {
  applied_count: number;
  conflict_count: number;
  remaining_count: number;
  conflicts: SyncConflictRecord[];
  sync: SyncStatusState;
}

export type ThreeWayDiffLineKind = 'unchanged' | 'sqlite_only' | 'disk_only' | 'conflict';

export interface ThreeWayDiffLine {
  kind: ThreeWayDiffLineKind;
  line_number: number;
  base_line?: string | null;
  sqlite_line?: string | null;
  disk_line?: string | null;
  merged_line?: string | null;
}

export interface ThreeWayDiffResult {
  lines: ThreeWayDiffLine[];
  auto_merged: string;
  has_conflicts: boolean;
  line_ending: string;
  conflict_count?: number;
}

export interface WorkspaceTreeNode {
  name: string;
  path: string;
  rel_path: string;
  is_dir: boolean;
  extension?: string | null;
  git_status?: string | null;
  locked_by?: string | null;
  has_children?: boolean;
  children: WorkspaceTreeNode[];
}

export interface TodoNovenItem {
  file_path: string;
  rel_path?: string;
  line: number;
  task_id: string | null;
  title: string;
  raw_line: string;
}

export interface WorkspaceGitStatus {
  is_repo: boolean;
  branch: string | null;
  modified_files: string[];
  untracked_files: string[];
  file_statuses: Record<string, string>;
}

export interface WorkspaceWriteResult {
  written: boolean;
  locked_by?: LockEntry | null;
  message?: string | null;
}

export interface CreatedProjectResult {
  project_path: string;
  name: string;
  template: string;
  files_created: string[];
  git_initialized: boolean;
}

export interface PtyOutputEvent {
  session_id: string;
  data: string;
}

export interface ThemeDescriptor {
  slug: string;
  path: string;
  id: string;
  name: string;
  author?: string | null;
  version?: string | null;
  variants: string[];
}

export interface ActiveThemeResponse {
  theme: string;
  accent_color?: string | null;
  custom_theme_path?: string | null;
}

export type IdeCliOpenEvent = LaunchContext;

export interface IdeMcpOpenEvent {
  path: string;
  line?: number | null;
  project_id?: string | null;
}

export interface IdeThemeChangedEvent {
  theme: string;
  accent_color?: string | null;
  custom_theme_path?: string | null;
  source?: string;
}

export interface IdeDomainEvent {
  type: string;
  payload: Record<string, unknown>;
  source: string;
  timestamp: string;
}

export interface IdeConnectionChangedEvent {
  connected: boolean;
  status: SyncStatusKind;
  api_port: number | null;
  error: string | null;
}

export interface AgentActivityItem {
  id: string;
  timestamp: string;
  actor: string;
  message: string;
  kind: 'edit' | 'lock' | 'sync' | 'conflict';
}

export type LspTransport =
  | {
      kind: 'stdio';
      command: string;
      args?: string[];
      cwd?: string | null;
    }
  | {
      kind: 'tcp';
      host?: string;
      port?: number;
    };

export interface LspSessionConfig {
  session_id?: string | null;
  language: string;
  root_uri?: string | null;
  transport: LspTransport;
}

export type LspSessionStatus = 'starting' | 'connected' | 'reconnecting' | 'stopped' | 'error';

export interface LspSessionInfo {
  session_id: string;
  language: string;
  transport_kind: 'stdio' | 'tcp' | string;
  endpoint: string;
  status: LspSessionStatus;
  retry_attempt: number;
  last_error?: string | null;
  diagnostics_count: number;
  started_at: string;
}

export type LspDiagnosticSeverity = 'error' | 'warning' | 'info' | 'hint';

export interface LspDiagnostic {
  uri: string;
  file_path: string;
  severity: LspDiagnosticSeverity;
  line: number;
  col: number;
  end_line: number;
  end_col: number;
  message: string;
  source?: string | null;
  code?: string | null;
  session_id?: string | null;
}

export interface LspDiagnosticsEvent {
  session_id: string;
  uri: string;
  file_path: string;
  diagnostics: LspDiagnostic[];
}

export type ProblemsSeverityFilter = 'all' | 'error' | 'warning' | 'info';

// DAP Debugger (Issue #32)
export type DapTransport =
  | {
      kind: 'stdio';
      command: string;
      args?: string[];
      cwd?: string | null;
    }
  | {
      kind: 'tcp';
      host?: string;
      port?: number;
    };

export interface DapSessionConfig {
  session_id?: string | null;
  name?: string;
  adapter: string;
  program?: string | null;
  cwd?: string | null;
  transport: DapTransport;
}

export type DapSessionStatus = 'starting' | 'running' | 'stopped' | 'terminated' | 'error';

export type DapStepAction = 'continue' | 'next' | 'stepIn' | 'stepOut';

export interface DapSessionInfo {
  session_id: string;
  name: string;
  adapter: string;
  transport_kind: 'stdio' | 'tcp' | string;
  endpoint: string;
  status: DapSessionStatus;
  last_error?: string | null;
  started_at: string;
}

export interface DapBreakpoint {
  file_path: string;
  line: number;
  verified: boolean;
  condition?: string | null;
}

export interface DapStackFrame {
  id: number;
  name: string;
  file_path?: string | null;
  line: number;
  column: number;
}

export interface DapVariable {
  name: string;
  value: string;
  var_type?: string | null;
  variables_reference: number;
}

export interface DapOutputEvent {
  session_id: string;
  category: string;
  output: string;
  timestamp: string;
}

export interface DapStateSnapshot {
  session_id?: string | null;
  status: DapSessionStatus;
  active_thread_id?: number | null;
  stop_reason?: string | null;
  active_frame?: DapStackFrame | null;
  call_stack: DapStackFrame[];
  variables: DapVariable[];
  breakpoints: Record<string, DapBreakpoint[]>;
  last_error?: string | null;
}

// Tier-1 Language Packs & Toolchains (Issue #33)
export interface Tier1PackDefinition {
  id: string;
  name: string;
  display_name: string;
  languages: string[];
  file_extensions: string[];
  lsp_transport: string;
  dap_transport: string;
  required_tools: string[];
  optional_tools: string[];
  starter_template_id: string;
  starter_nvt_doc: string;
}

export interface ToolchainProbeResult {
  tool: string;
  installed: boolean;
  path?: string | null;
  version?: string | null;
}

export type Tier1PackReadiness = 'ready' | 'partial' | 'missing';

export interface Tier1PackStatus {
  pack: Tier1PackDefinition;
  readiness: Tier1PackReadiness;
  detected_count: number;
  total_tools: number;
  tools: ToolchainProbeResult[];
}

export interface CmakeCompileCommandsResult {
  ok: boolean;
  command_line: string;
  args: string[];
  compile_commands_path: string;
  stdout: string;
  stderr: string;
  error?: string | null;
}

export interface ScaffoldStarterResult {
  template_id: string;
  project_name: string;
  target_dir: string;
  nvt_doc_path: string;
  files_created: string[];
}

// Marketplace (Issue #38)
export type MarketplaceTrustLevel = 'verified' | 'community' | 'local_unverified';
export type MarketplaceCategory = 'theme' | 'language_pack' | 'extension' | 'snippet_pack';

export interface MarketplaceCatalogItem {
  id: string;
  name: string;
  publisher: string;
  version: string;
  description: string;
  category: MarketplaceCategory;
  trust_level: MarketplaceTrustLevel;
  downloads?: number;
}

export interface MarketplaceDeclarativeAsset {
  kind: string;
  id?: string | null;
  label?: string | null;
  path: string;
}

export interface InstalledMarketplacePackage {
  id: string;
  name: string;
  publisher: string;
  version: string;
  description: string;
  category: MarketplaceCategory;
  trust_level: MarketplaceTrustLevel;
  source: string;
  sha256: string;
  assets: MarketplaceDeclarativeAsset[];
  installed_at: string;
}

export type MarketplaceSyncSource = 'remote' | 'cache_304' | 'offline_cache';

export interface MarketplaceSyncResult {
  source: MarketplaceSyncSource;
  not_modified: boolean;
  items: MarketplaceCatalogItem[];
  etag?: string | null;
  warning?: string | null;
}

export interface InstallPackageResult {
  package_id: string;
  kind: string;
  installed_path: string;
  sha256: string;
  installed_at: string;
}

// WASM Extensions Sandbox (Issue #39)
export type ExtensionPermission = 'fs_read' | 'fs_write' | 'network' | 'commands';

export interface ExtensionManifest {
  id: string;
  name: string;
  version: string;
  entry_wasm: string;
  permissions: ExtensionPermission[];
  description: string;
}

export interface PermissionAuditEvent {
  timestamp: string;
  extension_id: string;
  permission: ExtensionPermission;
  action: string;
  allowed: boolean;
  reason: string;
}

export interface PermissionCheckResult {
  extension_id: string;
  permission: ExtensionPermission;
  allowed: boolean;
  reason: string;
  recorded_at: string;
}

export interface InstalledExtension {
  manifest: ExtensionManifest;
  granted_permissions: Record<ExtensionPermission, boolean>;
  audit_trail: PermissionAuditEvent[];
  enabled: boolean;
}

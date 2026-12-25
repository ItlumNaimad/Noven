import { EditorView } from '@codemirror/view';
import { vi } from 'vitest';
import { ideApi } from '../services/ideApi';
import { editorStore } from '../stores/editorStore';
import { ideStore } from '../stores/ideStore';
import { clearIdeSessionState } from '../utils/idePersistence';
import type {
  LockEntry,
  ProjectContext,
  SyncConflictRecord,
  SyncStatusState,
  TodoNovenItem,
  WorkspaceGitStatus,
  WorkspaceTreeNode,
} from '../types/ide';

export function installJsdomPolyfills(): void {
  if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
    Range.prototype.getClientRects = (() => ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: function* () {},
    })) as unknown as () => DOMRectList;
  }
  if (typeof Range !== 'undefined' && !Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () =>
      ({
        top: 0,
        left: 0,
        bottom: 0,
        right: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
  }
}

export async function flushPromises(ticks = 4): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

export function getMountedEditorView(container: HTMLElement, selector: string): EditorView {
  const editorDom = container.querySelector(`${selector} .cm-editor`);
  if (!editorDom) {
    throw new Error(`CodeMirror .cm-editor not found inside ${selector}`);
  }
  const view = EditorView.findFromDOM(editorDom as HTMLElement);
  if (!view) {
    throw new Error(`EditorView.findFromDOM returned null for ${selector}`);
  }
  return view;
}

export function makeDefaultSyncState(
  overrides: Partial<SyncStatusState> = {}
): SyncStatusState {
  return {
    status: 'offline',
    outbox_count: 0,
    conflict_count: 0,
    api_port: null,
    last_error: null,
    ...overrides,
  };
}

export function makeSampleProjectContext(
  overrides: Partial<ProjectContext> = {}
): ProjectContext {
  return {
    project: {
      id: 'proj-godot-1',
      name: 'Lightless VR',
      short_desc: 'Blind-accessible VR horror',
      color: '#6366f1',
      has_sprints: true,
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-14T01:00:00Z',
      sort_order: 1,
      is_archived: false,
      project_dir: 'C:/Projects/LightlessVR',
    },
    columns: [
      { id: 'col-todo', name: 'To Do', color: '#64748b', is_done: false, tasks_count: 1 },
      {
        id: 'col-prog',
        name: 'In Progress',
        color: '#6366f1',
        is_done: false,
        tasks_count: 1,
      },
      { id: 'col-done', name: 'Done', color: '#34d399', is_done: true, tasks_count: 1 },
    ],
    active_sprint: {
      id: 'sprint-iskra-4',
      project_id: 'proj-godot-1',
      name: 'Iskra 4: Audio HUD',
      goal: 'Ship HRTF + IDE bridge',
      start_date: '2026-12-07T00:00:00Z',
      end_date: '2026-12-21T00:00:00Z',
      is_active: true,
      is_completed: false,
      created_at: '2026-12-07T00:00:00Z',
    },
    tasks_summary: {
      total: 3,
      open: 2,
      done: 1,
      overdue: 0,
      by_id: {
        'task-42': {
          short_id: 'NV-42',
          title: 'Wire PTY resize & Job Object cleanup',
          column_id: 'col-prog',
          column_name: 'In Progress',
          priority: 'high',
          updated_at: '2026-12-14T01:15:00Z',
          completed_at: null,
        },
        'task-43': {
          short_id: 'NV-43',
          title: 'Implement spatial sonar pulse',
          column_id: 'col-todo',
          column_name: 'To Do',
          priority: 'medium',
          updated_at: '2026-12-14T01:10:00Z',
          completed_at: null,
        },
        'task-41': {
          short_id: 'NV-41',
          title: 'Scaffold Catalyst Welcome',
          column_id: 'col-done',
          column_name: 'Done',
          priority: 'low',
          updated_at: '2026-12-13T18:00:00Z',
          completed_at: '2026-12-13T18:00:00Z',
        },
      },
    },
    notes_index: [
      {
        id: 'note-arch-1',
        title: '00-Architecture',
        folder: 'docs',
        file_path: 'C:/Projects/LightlessVR/docs/00-Architecture.nvt',
        content_hash: 'sha256-arch-1',
        updated_at: '2026-12-14T01:00:00Z',
      },
      {
        id: 'note-audio-2',
        title: '01-HRTF-Design',
        folder: 'docs',
        file_path: 'C:/Projects/LightlessVR/docs/01-HRTF-Design.nvt',
        content_hash: 'sha256-audio-2',
        updated_at: '2026-12-14T01:05:00Z',
      },
    ],
    active_locks: [],
    ...overrides,
  };
}

export function makeSampleWorkspaceTree(): WorkspaceTreeNode[] {
  return [
    {
      name: 'src',
      path: 'C:/Projects/LightlessVR/src',
      rel_path: 'src',
      is_dir: true,
      children: [
        {
          name: 'PlayerController.cs',
          path: 'C:/Projects/LightlessVR/src/PlayerController.cs',
          rel_path: 'src/PlayerController.cs',
          is_dir: false,
          extension: 'cs',
          git_status: 'M',
          locked_by: 'kimi',
          children: [],
        },
        {
          name: 'SonarEmitter.cs',
          path: 'C:/Projects/LightlessVR/src/SonarEmitter.cs',
          rel_path: 'src/SonarEmitter.cs',
          is_dir: false,
          extension: 'cs',
          git_status: 'U',
          locked_by: null,
          children: [],
        },
      ],
    },
    {
      name: 'docs',
      path: 'C:/Projects/LightlessVR/docs',
      rel_path: 'docs',
      is_dir: true,
      children: [
        {
          name: '00-Architecture.nvt',
          path: 'C:/Projects/LightlessVR/docs/00-Architecture.nvt',
          rel_path: 'docs/00-Architecture.nvt',
          is_dir: false,
          extension: 'nvt',
          git_status: null,
          locked_by: null,
          children: [],
        },
      ],
    },
  ];
}

export function makeSampleGitStatus(): WorkspaceGitStatus {
  return {
    is_repo: true,
    branch: 'antigravity/feat/noven-ide-phase1',
    modified_files: ['src/PlayerController.cs'],
    untracked_files: ['src/SonarEmitter.cs'],
    file_statuses: {
      'src/PlayerController.cs': 'M',
      'src/SonarEmitter.cs': '??',
    },
  };
}

export function makeSampleTodos(): TodoNovenItem[] {
  return [
    {
      file_path: 'C:/Projects/LightlessVR/src/PlayerController.cs',
      rel_path: 'src/PlayerController.cs',
      line: 2,
      task_id: 'NV-42',
      title: 'Wire PTY resize & Job Object cleanup',
      raw_line: '// TODO(@noven id=NV-42): Wire PTY resize & Job Object cleanup',
    },
  ];
}

export function makeSampleConflict(
  overrides: Partial<SyncConflictRecord> = {}
): SyncConflictRecord {
  return {
    conflict_id: 'conflict-1',
    project_id: 'proj-godot-1',
    mutation_id: 'mut-old-uuid',
    entity_type: 'note',
    entity_id: 'note-arch-1',
    resource_path: 'C:/Projects/LightlessVR/docs/00-Architecture.nvt',
    endpoint: '/api/projects/proj-godot-1/notes/note-arch-1',
    method: 'PUT',
    base_updated_at: '2026-12-14T00:00:00Z',
    server_updated_at: '2026-12-14T01:30:00Z',
    base_snapshot: '# Architecture\nStatus: Draft\nOwner: Team',
    sqlite_truth: '# Architecture\nStatus: Approved in Noven App\nOwner: Team',
    disk_agent: '# Architecture\nStatus: Edited by Kimi CLI\nOwner: Team',
    pending_payload: {
      content: '# Architecture\nStatus: Edited by Kimi CLI\nOwner: Team',
      base_updated_at: '2026-12-14T00:00:00Z',
    },
    locked_by: 'kimi',
    created_at: '2026-12-14T01:31:00Z',
    ...overrides,
  };
}

export async function resetIdeStoresForTest(): Promise<void> {
  vi.restoreAllMocks();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  delete (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__;
  delete (window as unknown as Record<string, unknown>).__TAURI__;

  ideStore.disposeIdeBridge();
  editorStore.resetEditorStoreForTests();

  vi.spyOn(ideApi, 'fetchProjectContext').mockResolvedValue({
    project_id: null,
    context: null,
    sync: makeDefaultSyncState(),
    conflicts: [],
  });
  vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue([] as LockEntry[]);

  ideStore.setActiveProjectId(null);
  ideStore.setWorkspacePath(null);
  ideStore.setWorkspaceName('Noven Monorepo');
  ideStore.setProjectContext(null);
  ideStore.setSyncState(makeDefaultSyncState());
  ideStore.setSelectedAtomId(null);
  ideStore.setShowContextHud(true);
  ideStore.setExplorerTab('files');
  ideStore.setActiveActivityPanel('explorer');
  ideStore.setBottomTab('terminal');
  ideStore.clearDiagnostics();
  ideStore.resetPomodoro();
  ideStore.setMode('welcome');
  clearIdeSessionState();

  await ideStore.refreshContext();
  vi.restoreAllMocks();
}

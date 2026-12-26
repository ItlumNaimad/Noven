import {
  type Component,
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import FileDiff from 'lucide-solid/icons/file-diff';
import GitBranch from 'lucide-solid/icons/git-branch';
import GitCommitHorizontal from 'lucide-solid/icons/git-commit-horizontal';
import Minus from 'lucide-solid/icons/minus';
import Plus from 'lucide-solid/icons/plus';
import RefreshCw from 'lucide-solid/icons/refresh-cw';
import RotateCcw from 'lucide-solid/icons/rotate-ccw';
import { ideApi, isTauriRuntime } from '../services/ideApi';
import { ideStore } from '../stores/ideStore';

export interface GitChangeEntry {
  rel_path: string;
  index_status: string;
  worktree_status: string;
  staged: boolean;
  untracked: boolean;
}

export interface GitChangesSummary {
  is_repo: boolean;
  branch: string | null;
  staged: GitChangeEntry[];
  unstaged: GitChangeEntry[];
  untracked: GitChangeEntry[];
}

export interface GitPanelActions {
  listChanges: (rootPath: string) => Promise<GitChangesSummary>;
  stageFile: (rootPath: string, relPath: string) => Promise<void>;
  unstageFile: (rootPath: string, relPath: string) => Promise<void>;
  discardFile: (rootPath: string, relPath: string) => Promise<void>;
  commitStaged: (rootPath: string, message: string) => Promise<string>;
  initRepo?: (rootPath: string) => Promise<boolean>;
}

export interface GitPanelProps {
  rootPath?: string | null;
  initialSummary?: GitChangesSummary | null;
  onOpenDiff?: (relPath: string, staged: boolean) => void | Promise<void>;
  onChanged?: (summary: GitChangesSummary) => void;
  actions?: GitPanelActions;
}

const EMPTY_SUMMARY: GitChangesSummary = {
  is_repo: false,
  branch: null,
  staged: [],
  unstaged: [],
  untracked: [],
};

const defaultGitActions: GitPanelActions = {
  async listChanges(rootPath) {
    if (!isTauriRuntime()) return EMPTY_SUMMARY;
    return await invoke<GitChangesSummary>('git_list_changes', { rootPath });
  },
  async stageFile(rootPath, relPath) {
    if (!isTauriRuntime()) return;
    await invoke<void>('git_stage_file', { rootPath, relPath });
  },
  async unstageFile(rootPath, relPath) {
    if (!isTauriRuntime()) return;
    await invoke<void>('git_unstage_file', { rootPath, relPath });
  },
  async discardFile(rootPath, relPath) {
    if (!isTauriRuntime()) return;
    await invoke<void>('git_discard_file', { rootPath, relPath });
  },
  async commitStaged(rootPath, message) {
    if (!isTauriRuntime()) {
      throw new Error('Git commit requires Tauri runtime');
    }
    return await invoke<string>('git_commit_staged', { rootPath, message });
  },
  async initRepo(rootPath) {
    if (!isTauriRuntime()) {
      throw new Error('Git init requires Tauri runtime');
    }
    return await invoke<boolean>('git_init_repo', { rootPath });
  },
};

function badgeForEntry(entry: GitChangeEntry): { label: string; color: string } {
  if (entry.untracked) return { label: 'U', color: 'var(--success, #22c55e)' };
  const code = (entry.staged ? entry.index_status : entry.worktree_status).trim() || 'M';
  if (code === 'D') return { label: 'D', color: 'var(--error, #ef4444)' };
  if (code === 'A') return { label: 'A', color: 'var(--success, #22c55e)' };
  if (code === 'R') return { label: 'R', color: 'var(--info, #3b82f6)' };
  return { label: code, color: 'var(--warning, #f59e0b)' };
}

function fileNameOf(relPath: string): string {
  const norm = relPath.replace(/\\/g, '/');
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(idx + 1) : relPath;
}

export const GitPanel: Component<GitPanelProps> = (props) => {
  const [summary, setSummary] = createSignal<GitChangesSummary>(
    props.initialSummary ?? EMPTY_SUMMARY
  );
  const [commitMessage, setCommitMessage] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [statusMessage, setStatusMessage] = createSignal<{
    kind: 'error' | 'success';
    text: string;
  } | null>(null);

  const actions = () => props.actions ?? defaultGitActions;
  const resolvedRoot = createMemo(() => props.rootPath ?? ideStore.workspacePath() ?? '');
  const stagedEntries = createMemo(() => summary().staged);
  const changeEntries = createMemo(() => [...summary().unstaged, ...summary().untracked]);
  const canCommit = createMemo(
    () =>
      summary().is_repo &&
      stagedEntries().length > 0 &&
      commitMessage().trim().length > 0 &&
      !busy()
  );

  const refresh = async () => {
    const root = resolvedRoot();
    if (!root) {
      setSummary(EMPTY_SUMMARY);
      return;
    }
    setBusy(true);
    setStatusMessage(null);
    try {
      const next = await actions().listChanges(root);
      setSummary(next);
      props.onChanged?.(next);
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  let usedInitial = props.initialSummary !== undefined;
  let lastSwitchRevision = ideStore.workspaceSwitchRevision();
  createEffect(() => {
    const root = resolvedRoot();
    const rev = ideStore.workspaceSwitchRevision();
    if (!root) return;
    if (usedInitial && rev === lastSwitchRevision) {
      usedInitial = false;
      return;
    }
    usedInitial = false;
    lastSwitchRevision = rev;
    void refresh();
  });

  const handleInitRepo = () => {
    const root = resolvedRoot();
    if (!root || busy()) return;
    void runAction(
      async (targetRoot) => {
        if (actions().initRepo) {
          await actions().initRepo!(targetRoot);
        } else {
          await defaultGitActions.initRepo!(targetRoot);
        }
      },
      () => 'Git repository initialized'
    );
  };

  const runAction = async (
    task: (root: string) => Promise<void | string>,
    successText?: (result: void | string) => string | null
  ) => {
    const root = resolvedRoot();
    if (!root || busy()) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const result = await task(root);
      const next = await actions().listChanges(root);
      setSummary(next);
      props.onChanged?.(next);
      const msg = successText?.(result);
      if (msg) {
        setStatusMessage({ kind: 'success', text: msg });
      }
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = () => {
    const message = commitMessage().trim();
    if (!message || stagedEntries().length === 0) return;
    void runAction(
      async (root) => {
        const hash = await actions().commitStaged(root, message);
        setCommitMessage('');
        return hash;
      },
      (hash) => (hash ? `Committed ${hash}` : 'Changes committed')
    );
  };

  const handleDiff = (entry: GitChangeEntry) => {
    if (props.onOpenDiff) {
      void props.onOpenDiff(entry.rel_path, entry.staged);
      return;
    }
    const root = resolvedRoot();
    if (root) {
      void ideApi.getFileGitDiff(root, entry.rel_path).catch(() => {});
    }
  };

  const iconBtnStyle = {
    display: 'inline-flex',
    'align-items': 'center',
    'justify-content': 'center',
    width: '20px',
    height: '20px',
    'border-radius': 'var(--radius-sm, 4px)',
    color: 'var(--text-secondary)',
    'flex-shrink': '0',
  };

  const rowStyle = {
    display: 'flex',
    'align-items': 'center',
    gap: '4px',
    padding: '3px 8px',
    'font-size': '12px',
    'border-radius': 'var(--radius-sm, 4px)',
    color: 'var(--text-primary)',
  };

  return (
    <section
      class="git-panel"
      data-testid="git-panel"
      aria-label="Source Control"
      style={{
        display: 'flex',
        'flex-direction': 'column',
        flex: '1',
        'min-height': '0',
        color: 'var(--text-primary)',
      }}
    >
      <div class="explorer-head-row">
        <span
          class="explorer-ws-name"
          data-testid="git-branch-label"
          style={{
            display: 'inline-flex',
            'align-items': 'center',
            gap: '6px',
            'min-width': '0',
          }}
        >
          <GitBranch size={13} />
          <span
            style={{
              overflow: 'hidden',
              'text-overflow': 'ellipsis',
              'white-space': 'nowrap',
            }}
          >
            {summary().is_repo
              ? summary().branch || 'Detached HEAD'
              : 'Source Control'}
          </span>
        </span>
        <button
          type="button"
          class="explorer-refresh-btn"
          data-testid="git-refresh-btn"
          title="Refresh Git status"
          aria-label="Refresh Git status"
          disabled={busy()}
          onClick={() => void refresh()}
        >
          <RefreshCw size={12} />
        </button>
      </div>

      <Show
        when={summary().is_repo}
        fallback={
          <div
            class="explorer-empty"
            data-testid="git-non-repo"
            style={{
              display: 'flex',
              'flex-direction': 'column',
              'align-items': 'flex-start',
              gap: '8px',
            }}
          >
            <span>Open a Git repository to view and commit changes.</span>
            <button
              type="button"
              data-testid="git-init-btn"
              disabled={busy() || !resolvedRoot()}
              onClick={handleInitRepo}
              style={{
                display: 'inline-flex',
                'align-items': 'center',
                'justify-content': 'center',
                gap: '6px',
                padding: '5px 10px',
                'border-radius': 'var(--radius-sm, 4px)',
                border: '1px solid var(--accent-border, var(--accent))',
                background: 'var(--accent)',
                color: '#fff',
                'font-size': '11px',
                'font-weight': '600',
                cursor: busy() || !resolvedRoot() ? 'not-allowed' : 'pointer',
                opacity: busy() || !resolvedRoot() ? '0.65' : '1',
              }}
            >
              <GitBranch size={12} />
              <span>Inicjalizuj Git (git init)</span>
            </button>
            <Show when={statusMessage()}>
              {(msg) => (
                <div
                  data-testid="git-status-message"
                  style={{
                    width: '100%',
                    'font-size': '11px',
                    padding: '4px 6px',
                    'border-radius': 'var(--radius-sm, 4px)',
                    background:
                      msg().kind === 'error'
                        ? 'var(--error-bg, rgba(239,68,68,0.15))'
                        : 'var(--success-bg, rgba(34,197,94,0.15))',
                    color:
                      msg().kind === 'error'
                        ? 'var(--error, #ef4444)'
                        : 'var(--success, #22c55e)',
                  }}
                >
                  {msg().text}
                </div>
              )}
            </Show>
          </div>
        }
      >
        <div
          style={{
            display: 'flex',
            'flex-direction': 'column',
            gap: '6px',
            padding: '8px',
            'border-bottom': '1px solid var(--border-subtle, var(--border))',
          }}
        >
          <textarea
            data-testid="git-commit-input"
            aria-label="Commit message"
            placeholder="Commit message..."
            rows={2}
            value={commitMessage()}
            onInput={(e) => setCommitMessage(e.currentTarget.value)}
            style={{
              width: '100%',
              resize: 'vertical',
              padding: '6px 8px',
              'border-radius': 'var(--radius-sm, 4px)',
              border: '1px solid var(--border)',
              background: 'var(--bg-primary)',
              color: 'var(--text-primary)',
              'font-family': 'var(--font-mono)',
              'font-size': '11px',
              'line-height': '1.4',
            }}
          />
          <button
            type="button"
            data-testid="git-commit-btn"
            disabled={!canCommit()}
            onClick={handleCommit}
            style={{
              display: 'inline-flex',
              'align-items': 'center',
              'justify-content': 'center',
              gap: '6px',
              width: '100%',
              padding: '5px 10px',
              'border-radius': 'var(--radius-sm, 4px)',
              border: '1px solid var(--accent-border)',
              background: canCommit() ? 'var(--accent)' : 'var(--bg-tertiary)',
              color: canCommit() ? '#fff' : 'var(--text-muted)',
              'font-size': '11px',
              'font-weight': '600',
              opacity: canCommit() ? '1' : '0.65',
              cursor: canCommit() ? 'pointer' : 'not-allowed',
            }}
          >
            <GitCommitHorizontal size={13} />
            <span>Commit ({stagedEntries().length})</span>
          </button>

          <Show when={statusMessage()}>
            {(msg) => (
              <div
                data-testid="git-status-message"
                style={{
                  'font-size': '11px',
                  padding: '4px 6px',
                  'border-radius': 'var(--radius-sm, 4px)',
                  background:
                    msg().kind === 'error'
                      ? 'var(--error-bg, rgba(239,68,68,0.15))'
                      : 'var(--success-bg, rgba(34,197,94,0.15))',
                  color:
                    msg().kind === 'error'
                      ? 'var(--error, #ef4444)'
                      : 'var(--success, #22c55e)',
                }}
              >
                {msg().text}
              </div>
            )}
          </Show>
        </div>

        <div class="explorer-tree-scroll">
          <div data-testid="git-staged-section">
            <div class="sidebar-group-title">
              Staged ({stagedEntries().length})
            </div>
            <Show
              when={stagedEntries().length > 0}
              fallback={<div class="explorer-empty">No staged changes.</div>}
            >
              <For each={stagedEntries()}>
                {(entry) => {
                  const badge = badgeForEntry(entry);
                  return (
                    <div
                      data-testid="git-staged-row"
                      title={entry.rel_path}
                      style={rowStyle}
                    >
                      <span
                        style={{
                          'font-family': 'var(--font-mono)',
                          'font-size': '10px',
                          'font-weight': '700',
                          width: '14px',
                          'text-align': 'center',
                          color: badge.color,
                          'flex-shrink': '0',
                        }}
                      >
                        {badge.label}
                      </span>
                      <span
                        style={{
                          flex: '1',
                          'min-width': '0',
                          overflow: 'hidden',
                          'text-overflow': 'ellipsis',
                          'white-space': 'nowrap',
                        }}
                      >
                        {fileNameOf(entry.rel_path)}
                      </span>
                      <button
                        type="button"
                        data-testid="git-diff-btn"
                        title="Open Diff"
                        aria-label={`Diff ${entry.rel_path}`}
                        style={iconBtnStyle}
                        onClick={() => handleDiff(entry)}
                      >
                        <FileDiff size={12} />
                      </button>
                      <button
                        type="button"
                        data-testid="git-unstage-btn"
                        title="Unstage"
                        aria-label={`Unstage ${entry.rel_path}`}
                        disabled={busy()}
                        style={iconBtnStyle}
                        onClick={() =>
                          void runAction((root) =>
                            actions().unstageFile(root, entry.rel_path)
                          )
                        }
                      >
                        <Minus size={12} />
                      </button>
                    </div>
                  );
                }}
              </For>
            </Show>
          </div>

          <div data-testid="git-changes-section">
            <div class="sidebar-group-title">
              Changes ({changeEntries().length})
            </div>
            <Show
              when={changeEntries().length > 0}
              fallback={<div class="explorer-empty">Working tree clean.</div>}
            >
              <For each={changeEntries()}>
                {(entry) => {
                  const badge = badgeForEntry(entry);
                  return (
                    <div
                      data-testid="git-change-row"
                      title={entry.rel_path}
                      style={rowStyle}
                    >
                      <span
                        style={{
                          'font-family': 'var(--font-mono)',
                          'font-size': '10px',
                          'font-weight': '700',
                          width: '14px',
                          'text-align': 'center',
                          color: badge.color,
                          'flex-shrink': '0',
                        }}
                      >
                        {badge.label}
                      </span>
                      <span
                        style={{
                          flex: '1',
                          'min-width': '0',
                          overflow: 'hidden',
                          'text-overflow': 'ellipsis',
                          'white-space': 'nowrap',
                        }}
                      >
                        {fileNameOf(entry.rel_path)}
                      </span>
                      <button
                        type="button"
                        data-testid="git-diff-btn"
                        title="Open Diff"
                        aria-label={`Diff ${entry.rel_path}`}
                        style={iconBtnStyle}
                        onClick={() => handleDiff(entry)}
                      >
                        <FileDiff size={12} />
                      </button>
                      <button
                        type="button"
                        data-testid="git-discard-btn"
                        title="Discard"
                        aria-label={`Discard ${entry.rel_path}`}
                        disabled={busy()}
                        style={iconBtnStyle}
                        onClick={() =>
                          void runAction((root) =>
                            actions().discardFile(root, entry.rel_path)
                          )
                        }
                      >
                        <RotateCcw size={12} />
                      </button>
                      <button
                        type="button"
                        data-testid="git-stage-btn"
                        title="Stage"
                        aria-label={`Stage ${entry.rel_path}`}
                        disabled={busy()}
                        style={iconBtnStyle}
                        onClick={() =>
                          void runAction((root) =>
                            actions().stageFile(root, entry.rel_path)
                          )
                        }
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                  );
                }}
              </For>
            </Show>
          </div>
        </div>
      </Show>
    </section>
  );
};

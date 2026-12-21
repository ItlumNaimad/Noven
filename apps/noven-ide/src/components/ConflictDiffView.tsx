import {
  type Component,
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';
import Check from 'lucide-solid/icons/check';
import GitCompare from 'lucide-solid/icons/git-compare';
import GitMerge from 'lucide-solid/icons/git-merge';
import Lock from 'lucide-solid/icons/lock';
import ShieldAlert from 'lucide-solid/icons/shield-alert';
import Unlock from 'lucide-solid/icons/lock-open';
import { ideApi } from '../services/ideApi';
import { ideStore, type ConflictResolutionMode } from '../stores/ideStore';
import type { ThreeWayDiffResult } from '../types/ide';

export interface ConflictDiffViewProps {
  conflictId: string;
}

export const ConflictDiffView: Component<ConflictDiffViewProps> = (props) => {
  const conflict = createMemo(() =>
    ideStore.conflicts().find((c) => c.conflict_id === props.conflictId) ?? null
  );

  const [diffResult, setDiffResult] = createSignal<ThreeWayDiffResult | null>(null);
  const [resolutionMode, setResolutionMode] = createSignal<ConflictResolutionMode>('accept_sqlite');
  const [resolvedText, setResolvedText] = createSignal<string>('');
  const [applying, setApplying] = createSignal(false);
  const [ideLockEnabled, setIdeLockEnabled] = createSignal(false);

  createEffect(() => {
    const c = conflict();
    if (!c) {
      setDiffResult(null);
      return;
    }
    setResolvedText(c.sqlite_truth);
    setResolutionMode('accept_sqlite');

    void ideApi
      .computeThreeWayDiff(c.base_snapshot, c.sqlite_truth, c.disk_agent)
      .then((res) => {
        setDiffResult(res);
      })
      .catch(() => {
        setDiffResult(null);
      });
  });

  const actorLabel = createMemo(() => {
    const c = conflict();
    return c?.locked_by || 'agent';
  });

  const targetPath = createMemo(() => {
    const c = conflict();
    return c?.resource_path || c?.endpoint || 'unknown';
  });

  const handleSelectSqlite = () => {
    const c = conflict();
    if (!c) return;
    setResolutionMode('accept_sqlite');
    setResolvedText(c.sqlite_truth);
  };

  const handleSelectAgent = () => {
    const c = conflict();
    if (!c) return;
    setResolutionMode('accept_agent');
    setResolvedText(c.disk_agent);
  };

  const handleMergeBoth = () => {
    const c = conflict();
    if (!c) return;
    setResolutionMode('merge_both');
    const diff = diffResult();
    if (diff && !diff.has_conflicts) {
      setResolvedText(diff.auto_merged);
      return;
    }
    if (diff) {
      const lineEnding = diff.line_ending || '\n';
      const combined = diff.lines
        .flatMap((line) => {
          if (line.kind === 'conflict') {
            return [line.sqlite_line, line.disk_line].filter(
              (v): v is string => v !== null && v !== undefined
            );
          }
          if (line.merged_line === null || line.merged_line === undefined) {
            return [];
          }
          return [line.merged_line];
        })
        .join(lineEnding);
      setResolvedText(combined);
      return;
    }
    setResolvedText(`${c.sqlite_truth}\n${c.disk_agent}`);
  };

  const handleEnableIdeLock = async () => {
    const entry = await ideStore.acquireIdeLockForFile(targetPath());
    if (entry) {
      setIdeLockEnabled(true);
    }
  };

  const handleForceUnlock = async () => {
    await ideStore.forceUnlock(targetPath());
  };

  const handleApplyAndQueue = async () => {
    const c = conflict();
    if (!c || applying()) return;
    setApplying(true);
    try {
      await ideStore.resolveConflict(c.conflict_id, resolvedText(), resolutionMode());
    } finally {
      setApplying(false);
    }
  };

  return (
    <section
      class="conflict-diff-view"
      data-testid="conflict-diff-view"
      aria-label="IDE-05 Dual-Sync Conflict Resolution"
    >
      <Show
        when={conflict()}
        fallback={
          <div class="conflict-empty-state">
            <Check size={24} />
            <p>This conflict has been resolved.</p>
          </div>
        }
      >
        {(c) => (
          <>
            <header class="conflict-banner" data-testid="conflict-lock-banner">
              <div class="conflict-banner-left">
                <ShieldAlert size={15} />
                <span class="conflict-banner-title">
                  <Show
                    when={c().locked_by}
                    fallback={`Dual-Sync Conflict: ${targetPath()}`}
                  >
                    {(actor) =>
                      `File locked by AI Agent: ${actor()} (~/.noven/locks/)`
                    }
                  </Show>
                </span>
                <span class="conflict-badge-3way">
                  <GitCompare size={12} />
                  <span>3-Way Diff</span>
                </span>
              </div>

              <div class="conflict-banner-actions">
                <button
                  type="button"
                  class="lite-icon-btn"
                  data-testid="enable-ide-lock-btn"
                  onClick={() => void handleEnableIdeLock()}
                >
                  <Lock size={12} />
                  <span>{ideLockEnabled() ? 'noven_ide Lock Active' : 'Enable noven_ide Lock'}</span>
                </button>

                <button
                  type="button"
                  class="conflict-unlock-btn"
                  data-testid="conflict-force-unlock-btn"
                  onClick={() => void handleForceUnlock()}
                >
                  <Unlock size={12} />
                  <span>Force Unlock</span>
                </button>
              </div>
            </header>

            <div class="diff-three-columns" data-testid="three-way-diff-columns">
              <div class="diff-col">
                <div class="diff-col-header">
                  <span>SQLite Truth (Noven App)</span>
                  <span class="diff-col-meta">
                    {c().server_updated_at ? c().server_updated_at!.slice(0, 19) : 'server'}
                  </span>
                </div>
                <div class="diff-col-body" data-testid="diff-col-sqlite">
                  <Show
                    when={diffResult()?.lines.length}
                    fallback={<pre class="diff-raw">{c().sqlite_truth}</pre>}
                  >
                    <For each={diffResult()!.lines}>
                      {(line) => (
                        <div
                          class="diff-line"
                          classList={{
                            'diff-line--sqlite': line.kind === 'sqlite_only',
                            'diff-line--conflict': line.kind === 'conflict',
                          }}
                        >
                          <span class="diff-ln">{line.line_number}</span>
                          <span class="diff-code">{line.sqlite_line ?? ''}</span>
                        </div>
                      )}
                    </For>
                  </Show>
                </div>
              </div>

              <div class="diff-col">
                <div class="diff-col-header">
                  <span>Base Snapshot</span>
                  <span class="diff-col-meta">ancestor</span>
                </div>
                <div class="diff-col-body" data-testid="diff-col-base">
                  <Show
                    when={diffResult()?.lines.length}
                    fallback={<pre class="diff-raw">{c().base_snapshot}</pre>}
                  >
                    <For each={diffResult()!.lines}>
                      {(line) => (
                        <div class="diff-line">
                          <span class="diff-ln">{line.line_number}</span>
                          <span class="diff-code">{line.base_line ?? ''}</span>
                        </div>
                      )}
                    </For>
                  </Show>
                </div>
              </div>

              <div class="diff-col">
                <div class="diff-col-header">
                  <span>Disk / Agent ({actorLabel()}) working tree</span>
                  <span class="diff-col-meta">local</span>
                </div>
                <div class="diff-col-body" data-testid="diff-col-agent">
                  <Show
                    when={diffResult()?.lines.length}
                    fallback={<pre class="diff-raw">{c().disk_agent}</pre>}
                  >
                    <For each={diffResult()!.lines}>
                      {(line) => (
                        <div
                          class="diff-line"
                          classList={{
                            'diff-line--disk': line.kind === 'disk_only',
                            'diff-line--conflict': line.kind === 'conflict',
                          }}
                        >
                          <span class="diff-ln">{line.line_number}</span>
                          <span class="diff-code">{line.disk_line ?? ''}</span>
                        </div>
                      )}
                    </For>
                  </Show>
                </div>
              </div>
            </div>

            <footer class="conflict-merge-bar" data-testid="conflict-merge-bar">
              <div class="conflict-merged-preview">
                <span class="conflict-merged-label">MERGED ({resolutionMode()}):</span>
                <input
                  type="text"
                  class="conflict-merged-input"
                  value={resolvedText().split(/\r?\n/)[0] ?? ''}
                  onInput={(e) => {
                    const lines = resolvedText().split(/\r?\n/);
                    lines[0] = e.currentTarget.value;
                    setResolutionMode('custom');
                    setResolvedText(lines.join('\n'));
                  }}
                  aria-label="Merged preview"
                />
              </div>

              <div class="conflict-merge-actions">
                <button
                  type="button"
                  class="lite-icon-btn"
                  classList={{ 'is-active': resolutionMode() === 'accept_sqlite' }}
                  data-testid="accept-sqlite-btn"
                  onClick={handleSelectSqlite}
                >
                  <span>Accept SQLite</span>
                </button>

                <button
                  type="button"
                  class="lite-icon-btn"
                  classList={{ 'is-active': resolutionMode() === 'accept_agent' }}
                  data-testid="accept-agent-btn"
                  onClick={handleSelectAgent}
                >
                  <span>Accept Agent ({actorLabel()})</span>
                </button>

                <button
                  type="button"
                  class="lite-icon-btn"
                  classList={{ 'is-active': resolutionMode() === 'merge_both' }}
                  data-testid="merge-both-btn"
                  onClick={handleMergeBoth}
                >
                  <GitMerge size={12} />
                  <span>Merge Both</span>
                </button>

                <button
                  type="button"
                  class="conflict-apply-btn"
                  data-testid="apply-queue-outbox-btn"
                  disabled={applying()}
                  onClick={() => void handleApplyAndQueue()}
                >
                  <Check size={13} />
                  <span>{applying() ? 'Applying...' : 'Apply & Queue to Outbox'}</span>
                </button>
              </div>
            </footer>
          </>
        )}
      </Show>
    </section>
  );
};

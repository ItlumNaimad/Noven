import { type Component, For, Show, createMemo } from 'solid-js';
import Activity from 'lucide-solid/icons/activity';
import AlertTriangle from 'lucide-solid/icons/triangle-alert';
import Atom from 'lucide-solid/icons/atom';
import CheckCircle2 from 'lucide-solid/icons/circle-check';
import ExternalLink from 'lucide-solid/icons/external-link';
import Flame from 'lucide-solid/icons/flame';
import Gem from 'lucide-solid/icons/gem';
import Lock from 'lucide-solid/icons/lock';
import Pause from 'lucide-solid/icons/pause';
import Play from 'lucide-solid/icons/play';
import RefreshCw from 'lucide-solid/icons/refresh-cw';
import RotateCcw from 'lucide-solid/icons/rotate-ccw';
import Unlock from 'lucide-solid/icons/lock-open';
import { ideApi } from '../services/ideApi';
import { editorStore } from '../stores/editorStore';
import { ideStore } from '../stores/ideStore';
import type { ContextColumnSummary, ContextTaskSummary, LockEntry } from '../types/ide';
import { formatSyncPill } from './TitleBar';

const REVIEW_COLUMN_REGEX =
  /\b(review|in review|code review|do sprawdzenia|weryfikacja|qa|testing)\b/i;

export interface PrimaryTaskAction {
  targetColumn: ContextColumnSummary;
  label: string;
  kind: 'review' | 'done' | 'next';
}

export function resolvePrimaryTaskAction(
  task: ContextTaskSummary,
  columns: ContextColumnSummary[]
): PrimaryTaskAction | null {
  if (!columns || columns.length === 0) return null;

  const doneCol =
    columns.find((c) => c.is_done) ??
    columns.find((c) => c.name.toLowerCase().includes('done')) ??
    columns[columns.length - 1] ??
    null;

  let reviewCol =
    columns.find(
      (c) =>
        !c.is_done &&
        c.id !== doneCol?.id &&
        REVIEW_COLUMN_REGEX.test(c.name.toLowerCase())
    ) ?? null;

  if (!reviewCol && columns.length >= 3 && doneCol) {
    const doneIdx = columns.findIndex((c) => c.id === doneCol.id);
    if (doneIdx > 0) {
      const candidate = columns[doneIdx - 1];
      if (candidate && !candidate.is_done && candidate.id !== doneCol.id) {
        reviewCol = candidate;
      }
    }
  }

  if (reviewCol && task.column_id !== reviewCol.id && task.column_id !== doneCol?.id) {
    return {
      targetColumn: reviewCol,
      label: 'Move to Review',
      kind: 'review',
    };
  }

  if (doneCol && task.column_id !== doneCol.id) {
    return {
      targetColumn: doneCol,
      label: 'Move to Done',
      kind: 'done',
    };
  }

  return null;
}

function formatCountdown(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatTtlRemaining(lock: LockEntry): string {
  const targetMs = Date.parse(lock.until);
  if (!Number.isFinite(targetMs)) {
    return lock.ttl_seconds ? `${Math.round(lock.ttl_seconds / 60)}m` : 'active';
  }
  const diffSec = Math.max(0, Math.floor((targetMs - Date.now()) / 1000));
  if (diffSec <= 0) return '0m';
  const hours = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

function shortResourceName(resource: string): string {
  const norm = resource.replace(/\\/g, '/');
  const parts = norm.split('/').filter(Boolean);
  return parts[parts.length - 1] || resource;
}

export const ContextHudPanel: Component = () => {
  const syncView = createMemo(() => formatSyncPill(ideStore.syncState()));
  const ctx = createMemo(() => ideStore.projectContext());
  const sprint = createMemo(() => ctx()?.active_sprint ?? null);

  const taskEntries = createMemo<Array<{ id: string; task: ContextTaskSummary }>>(() => {
    const byId = ctx()?.tasks_summary?.by_id ?? {};
    return Object.entries(byId).map(([id, task]) => ({ id, task }));
  });

  const openTaskEntries = createMemo(() =>
    taskEntries().filter(({ task }) => !task.completed_at)
  );

  const affectedAtom = createMemo<{
    id: string;
    label: string;
    detail: string;
    source: string;
    conflictId?: string;
  } | null>(() => {
    const selected = ideStore.selectedAtomId();
    const byId = ctx()?.tasks_summary?.by_id ?? {};

    if (selected) {
      const direct = byId[selected];
      if (direct) {
        return {
          id: direct.short_id || selected,
          label: direct.title,
          detail: `${direct.column_name} • ${direct.priority} priority`,
          source: 'sqlite',
        };
      }
      const norm = selected.replace(/^#/, '').toLowerCase();
      const matched = Object.entries(byId).find(
        ([k, t]) =>
          k.toLowerCase() === norm || t.short_id?.replace(/^#/, '').toLowerCase() === norm
      );
      if (matched) {
        const [id, t] = matched;
        return {
          id: t.short_id || id,
          label: t.title,
          detail: `${t.column_name} • ${t.priority} priority`,
          source: 'sqlite',
        };
      }
      return {
        id: selected,
        label: `CodeLens Reference #${selected}`,
        detail: 'Referenced via TODO(@noven) in editor',
        source: 'codelens',
      };
    }

    const firstConflict = ideStore.conflicts()[0];
    if (firstConflict) {
      return {
        id: firstConflict.entity_id,
        label: firstConflict.resource_path ?? firstConflict.endpoint,
        detail: `${firstConflict.entity_type} dual-sync conflict requires 3-way resolution`,
        source: firstConflict.locked_by ?? 'sync',
        conflictId: firstConflict.conflict_id,
      };
    }

    return null;
  });

  const isSelectedMatch = (entryId: string, shortId?: string | null): boolean => {
    const selected = ideStore.selectedAtomId();
    if (!selected) return false;
    const norm = selected.replace(/^#/, '').toLowerCase();
    return (
      entryId.toLowerCase() === norm ||
      (shortId?.replace(/^#/, '').toLowerCase() ?? '') === norm
    );
  };

  const handleBridgeAction = async () => {
    const sync = ideStore.syncState();
    const pid = ideStore.activeProjectId();
    if (sync.status === 'online' && pid) {
      const res = await ideApi.flushOutbox(pid);
      ideStore.setSyncState(res.sync);
      await ideStore.refreshContext();
      return;
    }
    await ideStore.startAppAndFlush();
  };

  const pomodoroProgress = createMemo(() => {
    const total = 25 * 60;
    const pct = Math.max(0, Math.min(100, ((total - ideStore.pomodoroSeconds()) / total) * 100));
    return `${pct}%`;
  });

  return (
    <aside class="context-hud" data-testid="context-hud-panel" aria-label="Noven Context HUD">
      <div class="hud-header">
        <span class="hud-title">Noven Context HUD</span>
        <span
          class="ide-pill"
          classList={{
            'ide-pill--online': syncView().variant === 'online',
            'ide-pill--warn': syncView().variant === 'warn',
            'ide-pill--conflict': syncView().variant === 'conflict',
          }}
          data-testid="sync-pill-hud"
          title={syncView().title}
        >
          <Show when={syncView().variant === 'online'}>
            <CheckCircle2 size={11} />
          </Show>
          <Show when={syncView().variant === 'warn'}>
            <RefreshCw size={11} />
          </Show>
          <Show when={syncView().variant === 'conflict'}>
            <AlertTriangle size={11} />
          </Show>
          <span>{syncView().label}</span>
        </span>
      </div>

      <div class="hud-actions-row">
        <button
          type="button"
          class="hud-primary-btn"
          data-testid="hud-start-app-btn"
          onClick={() => void handleBridgeAction()}
        >
          <Show
            when={ideStore.syncState().status === 'online'}
            fallback={<span>Start Noven App</span>}
          >
            <span>
              {ideStore.syncState().outbox_count > 0
                ? `Flush Outbox (${ideStore.syncState().outbox_count})`
                : 'Sync Context'}
            </span>
          </Show>
        </button>

        <button
          type="button"
          class="hud-secondary-btn"
          onClick={() => void ideStore.openCurrentInNovenApp()}
          title="Focus Noven App window"
          aria-label="Focus Noven App window"
        >
          <ExternalLink size={13} />
        </button>
      </div>

      {/* Active Iskra Sprint + Pomodoro */}
      <section class="hud-card" data-testid="hud-iskra-card">
        <div class="hud-card-row">
          <span class="hud-card-title">
            <Flame size={13} />
            <span>{sprint()?.name ?? 'Iskra Sprint'}</span>
          </span>
          <span class="hud-muted-mono">
            {sprint() ? sprint()!.end_date.slice(0, 10) : 'Local Focus'}
          </span>
        </div>

        <div class="hud-pomodoro-row">
          <span class="hud-pomodoro-label">Pomodoro</span>
          <div class="hud-pomodoro-controls">
            <span class="hud-pomodoro-time">{formatCountdown(ideStore.pomodoroSeconds())}</span>
            <button
              type="button"
              class="hud-icon-btn"
              onClick={() => ideStore.togglePomodoro()}
              title={ideStore.pomodoroRunning() ? 'Pause Pomodoro' : 'Start Pomodoro'}
              aria-label="Toggle Pomodoro"
            >
              <Show when={ideStore.pomodoroRunning()} fallback={<Play size={11} />}>
                <Pause size={11} />
              </Show>
            </button>
            <button
              type="button"
              class="hud-icon-btn"
              onClick={() => ideStore.resetPomodoro()}
              title="Reset Pomodoro"
              aria-label="Reset Pomodoro"
            >
              <RotateCcw size={11} />
            </button>
          </div>
        </div>

        <div class="hud-progress-track">
          <div class="hud-progress-fill" style={{ width: pomodoroProgress() }} />
        </div>
      </section>

      {/* Context Atoms */}
      <section class="hud-card" data-testid="hud-context-atoms">
        <div class="hud-section-label">
          <span>CONTEXT ATOMS</span>
          <span class="hud-count-badge">{openTaskEntries().length}</span>
        </div>

        <Show
          when={openTaskEntries().length > 0}
          fallback={
            <div class="hud-empty">
              {ctx()
                ? 'All tasks in this project are complete.'
                : 'Connect Noven App or open a project with data.db to view Context Atoms.'}
            </div>
          }
        >
          <div class="hud-atom-list">
            <For each={openTaskEntries().slice(0, 6)}>
              {({ id, task }) => {
                const primaryAction = createMemo(() =>
                  resolvePrimaryTaskAction(task, ctx()?.columns ?? [])
                );
                return (
                  <div
                    class="hud-atom-card"
                    classList={{ 'is-selected': isSelectedMatch(id, task.short_id) }}
                    data-testid={`hud-atom-${task.short_id || id}`}
                    onClick={() => ideStore.setSelectedAtomId(task.short_id || id)}
                  >
                    <div class="hud-atom-top">
                      <span class="hud-atom-id">
                        #{task.short_id || id.slice(0, 6)}
                      </span>
                      <Show when={primaryAction()}>
                        {(action) => (
                          <button
                            type="button"
                            class={
                              action().kind === 'review'
                                ? 'hud-mini-btn hud-mini-btn--review'
                                : 'hud-mini-btn'
                            }
                            data-testid={
                              action().kind === 'review'
                                ? `move-to-review-${task.short_id || id}`
                                : `move-to-done-${task.short_id || id}`
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              void ideStore.moveTaskToColumn(id, action().targetColumn.id);
                            }}
                          >
                            {action().label}
                          </button>
                        )}
                      </Show>
                    </div>
                    <div class="hud-atom-title">{task.title}</div>
                    <div class="hud-atom-meta">
                      {task.column_name} • {task.priority}
                    </div>
                    <Show when={(ctx()?.columns ?? []).length > 0}>
                      <select
                        class="hud-col-select"
                        aria-label="Move task to column"
                        data-testid={`task-col-select-${task.short_id || id}`}
                        value={task.column_id}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          e.stopPropagation();
                          void ideStore.moveTaskToColumn(id, e.currentTarget.value);
                        }}
                      >
                        <For each={ctx()?.columns ?? []}>
                          {(col) => (
                            <option value={col.id} selected={col.id === task.column_id}>
                              {col.name}
                            </option>
                          )}
                        </For>
                      </select>
                    </Show>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>
      </section>

      {/* Krystalizacja & MCP Agents */}
      <section class="hud-card">
        <div class="hud-section-label">
          <span>KRYSTALIZACJA &amp; MCP AGENTS</span>
        </div>
        <Show when={(ctx()?.notes_index.length ?? 0) > 0}>
          <div class="hud-notes-mini">
            <For each={ctx()!.notes_index.slice(0, 2)}>
              {(note) => (
                <button
                  type="button"
                  class="hud-note-link"
                  onClick={() => {
                    if (note.file_path) {
                      void ideApi.readWorkspaceFile(note.file_path).then((content) => {
                        editorStore.openFileTab(note.file_path!, content, {
                          title: `${note.title}.nvt`,
                          noteId: note.id,
                          projectId: ideStore.activeProjectId(),
                          updatedAt: note.updated_at,
                        });
                      });
                    }
                  }}
                >
                  <Gem size={12} />
                  <span>{note.title}.nvt</span>
                </button>
              )}
            </For>
          </div>
        </Show>
        <div class="hud-agent-status-rows">
          <div class="hud-agent-row">
            <span>noven_ide</span>
            <span class="hud-status-online">active</span>
          </div>
          <div class="hud-agent-row">
            <span>mcp-server</span>
            <span class={ideStore.syncState().status === 'online' ? 'hud-status-online' : 'hud-status-muted'}>
              {ideStore.syncState().status === 'online' ? 'connected' : 'standby'}
            </span>
          </div>
        </div>
      </section>

      {/* Active Locks (~/.noven/locks/) */}
      <section class="hud-card" data-testid="hud-active-locks">
        <div class="hud-section-label">
          <span>ACTIVE LOCKS</span>
          <span class="hud-muted-mono">~/.noven/locks/</span>
        </div>

        <Show
          when={ideStore.activeLocks().length > 0}
          fallback={<div class="hud-empty">No active agent locks.</div>}
        >
          <div class="hud-locks-list">
            <For each={ideStore.activeLocks()}>
              {(lock) => (
                <div class="hud-lock-item">
                  <div class="hud-lock-row" data-testid={`hud-lock-row-${shortResourceName(lock.resource)}`}>
                    <span class="hud-lock-resource" title={lock.resource}>
                      <Lock size={11} />
                      <span>{shortResourceName(lock.resource)}</span>
                    </span>
                    <span class="hud-lock-badge">
                      {lock.locked_by} ({formatTtlRemaining(lock)})
                    </span>
                  </div>
                  <div class="hud-lock-actions">
                    <button
                      type="button"
                      class="hud-mini-btn hud-mini-btn--warn"
                      data-testid={`hud-force-unlock-${shortResourceName(lock.resource)}`}
                      onClick={() => void ideStore.forceUnlock(lock.resource)}
                    >
                      <Unlock size={10} />
                      <span>Force Unlock</span>
                    </button>
                  </div>
                </div>
              )}
            </For>
          </div>
        </Show>
      </section>

      {/* Agent Activity Feed */}
      <section class="hud-card" data-testid="hud-agent-activity">
        <div class="hud-section-label">
          <span>AGENT ACTIVITY FEED</span>
          <Activity size={12} />
        </div>
        <Show
          when={ideStore.agentActivity().length > 0}
          fallback={<div class="hud-empty">No recent workspace activity.</div>}
        >
          <div class="hud-activity-list">
            <For each={ideStore.agentActivity().slice(0, 6)}>
              {(item) => (
                <div class="hud-activity-row">
                  <span class="hud-activity-time">{item.timestamp.slice(11, 19)}</span>
                  <span class="hud-activity-msg">
                    <strong>{item.actor}</strong> {item.message}
                  </span>
                </div>
              )}
            </For>
          </div>
        </Show>
      </section>

      {/* Affected Atom Card */}
      <Show when={affectedAtom()}>
        {(atom) => (
          <section class="hud-card hud-card--affected" data-testid="hud-affected-atom">
            <div class="hud-atom-top">
              <span class="hud-affected-title">
                <Atom size={12} />
                <span>AFFECTED ATOM #{atom().id}</span>
              </span>
              <span class="hud-affected-source">source: {atom().source}</span>
            </div>
            <div class="hud-affected-label">{atom().label}</div>
            <div class="hud-affected-detail">{atom().detail}</div>
            <Show when={atom().conflictId}>
              {(cid) => {
                const conflict = ideStore.conflicts().find((c) => c.conflict_id === cid());
                return (
                  <Show when={conflict}>
                    {(c) => (
                      <button
                        type="button"
                        class="hud-mini-btn hud-mini-btn--warn"
                        style={{ 'margin-top': '6px' }}
                        onClick={() => editorStore.openConflictTab(c())}
                      >
                        Open IDE-05 3-Way Diff
                      </button>
                    )}
                  </Show>
                );
              }}
            </Show>
          </section>
        )}
      </Show>
    </aside>
  );
};

import { type Component, For, Show } from 'solid-js';
import { Atom, Flame, Plus, Search, RefreshCw, AlertTriangle } from 'lucide-solid';
import { githubStore } from '../../stores/githubStore';
import type { Task } from '../../types/kanban';
import { activeSprint } from '../../stores/sprintStore';
import { TASK_SOURCE_FILTER_OPTIONS, type TaskSourceFilter } from '../../utils/taskFilters';

interface KanbanHeaderProps {
  projectId: string;
  tasks: Task[];
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  selectedPriority?: string;
  onSelectPriority?: (priority: string) => void;
  selectedSource?: TaskSourceFilter;
  onSelectSource?: (source: TaskSourceFilter) => void;
  onQuickTask?: () => void;
  onOpenGitHubModal?: () => void;
  onOpenConflicts?: () => void;
  onSyncCompleted?: () => void;
}

export const KanbanHeader: Component<KanbanHeaderProps> = (props) => {
  const total = () => props.tasks.length;
  const done = () => props.tasks.filter((t) => t.completed_at != null).length;
  const progress = () => (total() > 0 ? (done() / total()) * 100 : 0);

  const priorities = ['all', 'critical', 'high', 'medium', 'low'];

  return (
    <div class="kanban-header">
      {/* Top Bar: Title, Edition Badge & Sprint Saturation */}
      <div class="kanban-header-top">
        <div class="kanban-header-brand">
          <div class="kanban-header-title-group">
            <Atom size={20} color="var(--accent)" />
            <h1 class="kanban-header-title">Atomy Zadań</h1>
            <span class="kanban-header-subtitle">(Kanban 2.0)</span>
          </div>

          <span class="kanban-header-badge">
            <span class="kanban-header-badge-dot" />
            Antigravity Edition
          </span>

          <Show when={activeSprint()}>
            {(sprint) => (
              <div class="kanban-header-sprint-pill">
                <Flame size={13} />
                <span>{sprint().name}</span>
              </div>
            )}
          </Show>
        </div>

        {/* Progress Bar & Saturation */}
        <div class="kanban-header-actions">
          <div class="kanban-header-progress">
            <span>
              Ukończone: <strong>{done()} / {total()}</strong>
            </span>
            <div class="kanban-header-progress-track">
              <div
                class="kanban-header-progress-fill"
                style={{ width: `${progress()}%` }}
              />
            </div>
            <span class="kanban-header-progress-pct">
              {progress().toFixed(0)}%
            </span>
          </div>

          {/* GitHub Integration Controls */}
          <button
            type="button"
            classList={{
              'kanban-header-gh-btn': true,
              connected: Boolean(githubStore.integration()),
            }}
            onClick={() => props.onOpenGitHubModal && props.onOpenGitHubModal()}
            title={githubStore.integration() ? `GitHub: ${githubStore.integration()?.integration.repo_owner}/${githubStore.integration()?.integration.repo_name}` : 'Połącz z GitHub'}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/>
            </svg>
            <Show when={githubStore.integration()} fallback={<span>GitHub</span>}>
              <span>{githubStore.integration()!.integration.repo_name}</span>
            </Show>
          </button>

          <Show when={githubStore.conflictCount() > 0 && props.onOpenConflicts}>
            <button
              type="button"
              class="kanban-header-conflict-btn"
              onClick={() => props.onOpenConflicts?.()}
              title="Wykryto konflikty synchronizacji z GitHubem — kliknij, aby rozstrzygnąć"
            >
              <AlertTriangle size={13} />
              <span>{githubStore.conflictCount()}</span>
            </button>
          </Show>

          <Show when={githubStore.integration()}>
            <button
              type="button"
              class="kanban-header-gh-btn"
              onClick={async () => {
                await githubStore.sync(props.projectId);
                props.onSyncCompleted?.();
              }}
              disabled={githubStore.isSyncing()}
              title="Synchronizuj z GitHub Issues"
            >
              <RefreshCw size={13} class={githubStore.isSyncing() ? 'spin' : ''} />
            </button>
          </Show>

          <Show when={props.onQuickTask}>
            <button
              type="button"
              class="btn btn-primary"
              onClick={props.onQuickTask}
            >
              <Plus size={14} /> Szybki Atom
            </button>
          </Show>
        </div>
      </div>

      {/* Filter Row: Priority Chips + Real-Time Search */}
      <div class="kanban-header-filters">
        <div class="kanban-header-priority-group">
          <span class="kanban-header-priority-label">
            Priorytet:
          </span>
          <For each={priorities}>
            {(p) => {
              const isSelected = () => (props.selectedPriority || 'all') === p;
              const label = p === 'all' ? 'Wszystkie' : p.toUpperCase();
              return (
                <button
                  type="button"
                  classList={{
                    'kanban-header-priority-chip': true,
                    active: isSelected(),
                    [`is-${p}`]: p !== 'all',
                  }}
                  onClick={() => props.onSelectPriority && props.onSelectPriority(p)}
                >
                  {label}
                </button>
              );
            }}
          </For>
        </div>

        <Show when={props.onSelectSource}>
          <div class="kanban-header-priority-group kanban-header-source-group">
            <span class="kanban-header-priority-label">Źródło:</span>
            <For each={TASK_SOURCE_FILTER_OPTIONS}>
              {(opt) => {
                const isSelected = () => (props.selectedSource || 'all') === opt.id;
                return (
                  <button
                    type="button"
                    classList={{
                      'kanban-header-priority-chip': true,
                      'kanban-header-source-chip': true,
                      active: isSelected(),
                    }}
                    onClick={() => props.onSelectSource?.(opt.id)}
                  >
                    {opt.label}
                  </button>
                );
              }}
            </For>
          </div>
        </Show>

        {/* Quick Search */}
        <div class="kanban-header-search">
          <Search size={14} color="var(--accent)" />
          <input
            type="text"
            class="kanban-header-search-input"
            placeholder="Filtruj atomy (tytuł, #id)..."
            value={props.searchQuery || ''}
            onInput={(e) => props.onSearchChange && props.onSearchChange(e.currentTarget.value)}
          />
        </div>
      </div>
    </div>
  );
};

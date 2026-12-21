import { type Component, For, Show, createMemo } from 'solid-js';
import ArrowRight from 'lucide-solid/icons/arrow-right';
import Atom from 'lucide-solid/icons/atom';
import KanbanIcon from 'lucide-solid/icons/kanban';
import RefreshCw from 'lucide-solid/icons/refresh-cw';
import { ideStore } from '../stores/ideStore';
import type { ContextTaskSummary } from '../types/ide';

export interface KanbanTabViewProps {
  projectId?: string | null;
}

export const KanbanTabView: Component<KanbanTabViewProps> = () => {
  const ctx = createMemo(() => ideStore.projectContext());
  const columns = createMemo(() => ctx()?.columns ?? []);

  const tasksByColumn = createMemo(() => {
    const map = new Map<string, Array<{ id: string; task: ContextTaskSummary }>>();
    for (const col of columns()) {
      map.set(col.id, []);
    }
    const byId = ctx()?.tasks_summary?.by_id ?? {};
    for (const [id, task] of Object.entries(byId)) {
      const list = map.get(task.column_id);
      if (list) {
        list.push({ id, task });
      }
    }
    return map;
  });

  return (
    <section class="kanban-tab-view" data-testid="kanban-tab-view" aria-label="Noven Kanban Tab">
      <header class="kanban-tab-header">
        <div class="kanban-tab-title-group">
          <KanbanIcon size={16} />
          <h2>{ctx()?.project?.name ? `${ctx()!.project.name} — Kanban` : 'Project Kanban'}</h2>
          <Show when={ctx()?.active_sprint}>
            {(sprint) => <span class="mode-card-badge">{sprint().name}</span>}
          </Show>
        </div>

        <div class="kanban-tab-actions">
          <button
            type="button"
            class="lite-icon-btn"
            onClick={() => void ideStore.refreshContext()}
          >
            <RefreshCw size={13} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      <Show
        when={ctx() && columns().length > 0}
        fallback={
          <div class="kanban-empty-state">
            <Atom size={28} />
            <h3>No Project Context Loaded</h3>
            <p>
              Open a Noven project or start Noven App in the background to view columns and move
              atoms (offline moves queue automatically to Outbox).
            </p>
            <button
              type="button"
              class="lite-expand-btn"
              onClick={() => void ideStore.startAppAndFlush()}
            >
              <span>Start Noven App (--minimized)</span>
            </button>
          </div>
        }
      >
        <div class="kanban-columns-grid">
          <For each={columns()}>
            {(col) => {
              const colTasks = () => tasksByColumn().get(col.id) ?? [];
              return (
                <div class="kanban-col" data-testid={`kanban-col-${col.id}`}>
                  <div class="kanban-col-header">
                    <span class="kanban-col-dot" style={{ background: col.color || 'var(--accent)' }} />
                    <span class="kanban-col-name">{col.name}</span>
                    <span class="kanban-col-count">{colTasks().length}</span>
                  </div>

                  <div class="kanban-col-cards">
                    <For each={colTasks()}>
                      {({ id, task }) => (
                        <div class="kanban-card" data-testid={`kanban-task-${task.short_id || id}`}>
                          <div class="kanban-card-top">
                            <span class="kanban-card-id">#{task.short_id || id.slice(0, 6)}</span>
                            <span class={`kanban-prio kanban-prio--${task.priority}`}>
                              {task.priority}
                            </span>
                          </div>
                          <div class="kanban-card-title">{task.title}</div>
                          <div class="kanban-card-moves">
                            <For each={columns().filter((target) => target.id !== col.id)}>
                              {(targetCol) => (
                                <button
                                  type="button"
                                  class="kanban-move-btn"
                                  data-testid={`move-${task.short_id || id}-to-${targetCol.id}`}
                                  onClick={() => void ideStore.moveTaskToColumn(id, targetCol.id)}
                                  title={`Move to ${targetCol.name}`}
                                >
                                  <ArrowRight size={10} />
                                  <span>{targetCol.name}</span>
                                </button>
                              )}
                            </For>
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                </div>
              );
            }}
          </For>
        </div>
      </Show>
    </section>
  );
};

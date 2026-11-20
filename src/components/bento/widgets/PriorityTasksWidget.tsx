import { type Component, createResource, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Atom, FolderKanban, Plus, Columns3, ChevronUp, ChevronDown, X } from 'lucide-solid';
import type { Task, Priority } from '../../../types/kanban';
import type { Project } from '../../../types/kanban';
import { toastStore } from '../../../services/toastStore';

interface PriorityTasksWidgetProps {
  projects: Project[];
  colSpan?: number;
  rowSpan?: number;
  collapsed?: boolean;
  onOpenKanban?: (projectId: string) => void;
  onNewTask?: () => void;
  onResize?: () => void;
  onToggleCollapse?: () => void;
  onClose?: () => void;
}

export const PriorityTasksWidget: Component<PriorityTasksWidgetProps> = (props) => {
  const [tasks, { refetch }] = createResource(async () => {
    try {
      const all = await invoke<Task[]>('list_all_tasks');
      return all
        .filter((t) => !t.completed_at)
        .sort((a, b) => {
          const pOrder = { critical: 4, high: 3, medium: 2, low: 1, none: 0 };
          const pa = pOrder[a.priority as keyof typeof pOrder] ?? 0;
          const pb = pOrder[b.priority as keyof typeof pOrder] ?? 0;
          return pb - pa;
        })
        .slice(0, 5);
    } catch (e) {
      console.error('Failed to load priority tasks:', e);
      return [];
    }
  });

  const handleToggleTask = async (task: Task) => {
    try {
      const updated = await invoke<Task>('quick_complete_task', { taskId: task.id });
      toastStore.success(
        updated.completed_at
          ? `Ukończono atom: ${task.title}`
          : `Przywrócono atom do otwartych: ${task.title}`
      );
      refetch();
    } catch (e) {
      console.error('Failed to toggle task:', e);
      toastStore.error(`Nie udało się zmienić statusu zadania: ${e}`);
    }
  };

  const getPriorityBadge = (priority: Priority | string) => {
    switch (priority) {
      case 'critical':
        return <span class="bento-badge critical">CRITICAL</span>;
      case 'high':
        return <span class="bento-badge high">HIGH</span>;
      default:
        return <span class="bento-badge normal">NORMAL</span>;
    }
  };

  return (
    <section
      class={`bento-card theme-indigo col-span-${props.colSpan || 4} row-span-${props.rowSpan || 2} ${
        props.collapsed ? 'collapsed' : ''
      }`}
    >
      {/* 1. Nagłówek Okna z Pełnymi Kontrolkami */}
      <header class="bento-card-header">
        <div class="bento-header-info">
          <div
            class="bento-header-icon"
            style={{
              background: 'rgba(99, 102, 241, 0.15)',
              border: '1px solid rgba(99, 102, 241, 0.35)',
              color: '#818cf8',
            }}
          >
            <Atom style={{ width: '16px', height: '16px' }} />
          </div>
          <div class="bento-header-text">
            <div class="bento-header-title">
              <span>Atomy Zadań</span>
              <span class="bento-badge indigo">
                {tasks()?.length || 0} W TOKU
              </span>
            </div>
            <div class="bento-header-subtitle">Priorytety i Zadania Dnia</div>
          </div>
        </div>

        {/* Kontrolki Zarządzania Oknem */}
        <div class="bento-card-controls">
          <button
            class="bento-control-btn"
            onClick={(e) => {
              e.stopPropagation();
              props.onNewTask?.();
            }}
            title="Dodaj nowe zadanie"
          >
            <Plus style={{ width: '14px', height: '14px' }} />
          </button>
          <button
            class="bento-control-btn resize"
            onClick={(e) => {
              e.stopPropagation();
              props.onResize?.();
            }}
            title="Zmień szerokość (1/3 → 1/2 → Pełna)"
          >
            <Columns3 style={{ width: '13px', height: '13px' }} />
          </button>
          <button
            class="bento-control-btn collapse"
            onClick={(e) => {
              e.stopPropagation();
              props.onToggleCollapse?.();
            }}
            title={props.collapsed ? 'Rozwiń panel' : 'Zwiń panel'}
          >
            {props.collapsed ? (
              <ChevronDown style={{ width: '13px', height: '13px' }} />
            ) : (
              <ChevronUp style={{ width: '13px', height: '13px' }} />
            )}
          </button>
          <button
            class="bento-control-btn close"
            onClick={(e) => {
              e.stopPropagation();
              props.onClose?.();
            }}
            title="Ukryj panel"
          >
            <X style={{ width: '13px', height: '13px' }} />
          </button>
        </div>
      </header>

      {/* 2. Ciało Karty */}
      <div class="bento-card-body">
        <div class="bento-task-list">
          <Show
            when={(tasks() || []).length > 0}
            fallback={
              <div
                style={{
                  height: '100%',
                  display: 'flex',
                  'flex-direction': 'column',
                  'align-items': 'center',
                  'justify-content': 'center',
                  padding: '16px',
                  color: '#64748b',
                  'font-family': 'monospace',
                  'font-size': '12px',
                }}
              >
                <p>Brak oczekujących zadań priorytetowych.</p>
                <button
                  onClick={() => props.onNewTask?.()}
                  style={{
                    'margin-top': '8px',
                    color: '#818cf8',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    'font-family': 'monospace',
                  }}
                >
                  + Dodaj zadanie
                </button>
              </div>
            }
          >
            <For each={tasks()}>
              {(task) => (
                <div class="bento-task-row" onClick={() => handleToggleTask(task)}>
                  <input
                    type="checkbox"
                    checked={Boolean(task.completed_at)}
                    class="bento-task-checkbox"
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => handleToggleTask(task)}
                  />
                  <div style={{ flex: '1', 'min-width': '0' }}>
                    <div class="bento-flex-between" style={{ gap: '8px' }}>
                      <span
                        class="bento-task-title"
                        style={{
                          'text-decoration': task.completed_at ? 'line-through' : 'none',
                          opacity: task.completed_at ? 0.5 : 1,
                        }}
                      >
                        {task.title}
                      </span>
                      {getPriorityBadge(task.priority)}
                    </div>
                    <div class="bento-task-meta">
                      <span style={{ color: '#818cf8' }}>
                        #{task.short_id || task.id.slice(0, 6)}
                      </span>
                      <Show when={task.estimated_hours}>
                        <span>• est: {task.estimated_hours}h</span>
                      </Show>
                      <span
                        style={{
                          'margin-left': 'auto',
                          color: '#64748b',
                          'max-width': '110px',
                          overflow: 'hidden',
                          'text-overflow': 'ellipsis',
                          'white-space': 'nowrap',
                        }}
                      >
                        {props.projects.find((p) => p.id === task.project_id)?.name || 'Projekt'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </For>
          </Show>
        </div>
      </div>

      {/* 3. Stopka z Przyciskami */}
      <footer class="bento-card-footer">
        <span class="bento-text-muted">Top {tasks()?.length || 0} krytycznych atomów</span>
        <button
          onClick={() => {
            const firstProjId = props.projects[0]?.id;
            if (firstProjId && props.onOpenKanban) {
              props.onOpenKanban(firstProjId);
            }
          }}
          class="bento-action-btn indigo"
        >
          <span>Tablica Kanban</span>
          <FolderKanban style={{ width: '12px', height: '12px' }} />
        </button>
      </footer>
    </section>
  );
};

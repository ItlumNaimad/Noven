import { type Component, For, Show } from 'solid-js';
import { Sparkles, Plus, Columns3, ChevronUp, ChevronDown, X, Edit2, Trash2 } from 'lucide-solid';
import type { Project } from '../../../types/kanban';

interface ProjectsLauncherWidgetProps {
  projects: Project[];
  colSpan?: number;
  rowSpan?: number;
  collapsed?: boolean;
  onSelectProject: (projectId: string) => void;
  onNewProject: () => void;
  onEditProject?: (project: Project) => void;
  onDeleteProject?: (e: MouseEvent, project: Project) => void;
  onResize?: () => void;
  onToggleCollapse?: () => void;
  onClose?: () => void;
}

export const ProjectsLauncherWidget: Component<ProjectsLauncherWidgetProps> = (props) => {
  return (
    <section
      class={`bento-card theme-cyan col-span-${props.colSpan || 12} row-span-${props.rowSpan || 1} ${
        props.collapsed ? 'collapsed' : ''
      }`}
    >
      {/* 1. Nagłówek Okna z Pełnymi Kontrolkami */}
      <header class="bento-card-header">
        <div class="bento-header-info">
          <div
            class="bento-header-icon"
            style={{
              background: 'rgba(56, 189, 248, 0.15)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              color: '#38bdf8',
            }}
          >
            <Sparkles style={{ width: '16px', height: '16px' }} />
          </div>
          <div class="bento-header-text">
            <div class="bento-header-title">
              <span>Katalizator: Węzły Projektowe</span>
              <span class="bento-badge cyan">{props.projects.length} PROJEKTY</span>
            </div>
            <div class="bento-header-subtitle">Przestrzenie Robocze Noven</div>
          </div>
        </div>

        {/* Kontrolki Zarządzania Oknem */}
        <div class="bento-card-controls">
          <button
            class="bento-control-btn"
            onClick={(e) => {
              e.stopPropagation();
              props.onNewProject();
            }}
            title="Utwórz nowy projekt"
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

      {/* 2. Ciało Karty: Siatka Projektów */}
      <div class="bento-card-body">
        <div class="bento-projects-grid">
          <Show
            when={props.projects.length > 0}
            fallback={
              <div
                style={{
                  'grid-column': '1 / -1',
                  padding: '24px',
                  'text-align': 'center',
                  color: '#64748b',
                  'font-family': 'monospace',
                  'font-size': '12px',
                }}
              >
                Brak utworzonych projektów. Kliknij "+ Nowy Projekt", aby rozpocząć!
              </div>
            }
          >
            <For each={props.projects}>
              {(proj, idx) => (
                <div
                  onClick={() => props.onSelectProject(proj.id)}
                  class="bento-project-tile"
                >
                  <div class="bento-flex-between">
                    <span style={{ 'font-size': '10px', 'font-family': 'monospace', color: '#38bdf8' }}>
                      PRJ-{String(idx() + 1).padStart(2, '0')}
                    </span>
                    <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                      <Show when={props.onEditProject}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onEditProject?.(proj);
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#64748b',
                            cursor: 'pointer',
                            padding: '2px',
                          }}
                          title="Edytuj projekt"
                        >
                          <Edit2 style={{ width: '12px', height: '12px' }} />
                        </button>
                      </Show>
                      <Show when={props.onDeleteProject}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onDeleteProject?.(e, proj);
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#64748b',
                            cursor: 'pointer',
                            padding: '2px',
                          }}
                          title="Usuń projekt"
                        >
                          <Trash2 style={{ width: '12px', height: '12px' }} />
                        </button>
                      </Show>
                      <span
                        style={{
                          width: '8px',
                          height: '8px',
                          'border-radius': '50%',
                          'background-color': proj.color || '#10b981',
                          'box-shadow': `0 0 8px ${proj.color || '#10b981'}`,
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <h4
                      style={{
                        'font-size': '13px',
                        'font-weight': '600',
                        color: '#f8fafc',
                        margin: '4px 0 2px 0',
                        overflow: 'hidden',
                        'text-overflow': 'ellipsis',
                        'white-space': 'nowrap',
                      }}
                    >
                      {proj.name}
                    </h4>
                    <p
                      style={{
                        'font-size': '11px',
                        color: '#94a3b8',
                        'font-family': 'monospace',
                        margin: 0,
                        overflow: 'hidden',
                        'text-overflow': 'ellipsis',
                        'white-space': 'nowrap',
                      }}
                    >
                      {proj.short_desc || 'Brak opisu projektu'}
                    </p>
                  </div>

                  <div
                    style={{
                      'margin-top': '4px',
                      height: '3px',
                      width: '100%',
                      'border-radius': '999px',
                      background: `linear-gradient(90deg, ${proj.color || '#6366f1'} 0%, rgba(255,255,255,0.06) 100%)`,
                    }}
                  />
                </div>
              )}
            </For>
          </Show>
        </div>
      </div>

      {/* 3. Stopka z Przyciskami */}
      <footer class="bento-card-footer">
        <span class="bento-text-muted">Bazy danych SQLite • Zero-Cloud</span>
        <button
          onClick={() => props.onNewProject()}
          class="bento-action-btn cyan"
        >
          <span>Nowy Projekt</span>
          <Plus style={{ width: '12px', height: '12px' }} />
        </button>
      </footer>
    </section>
  );
};

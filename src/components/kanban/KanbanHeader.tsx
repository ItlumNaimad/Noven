import { type Component, Show } from 'solid-js';
import { Atom, Flame, Plus, Search, RefreshCw, AlertTriangle } from 'lucide-solid';
import { githubStore } from '../../stores/githubStore';
import type { Task } from '../../types/kanban';
import { activeSprint } from '../../stores/sprintStore';

interface KanbanHeaderProps {
  projectId: string;
  tasks: Task[];
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  selectedPriority?: string;
  onSelectPriority?: (priority: string) => void;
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

  const getPriorityStyle = (p: string, isSelected: boolean) => {
    if (!isSelected) {
      return {
        padding: '3px 10px',
        'border-radius': '6px',
        'font-size': '11px',
        'font-family': 'var(--font-mono, monospace)',
        'font-weight': '600',
        background: 'rgba(255, 255, 255, 0.04)',
        color: '#94a3b8',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        transition: 'all 0.15s ease',
        cursor: 'pointer',
      };
    }

    switch (p) {
      case 'critical':
        return {
          padding: '3px 10px',
          'border-radius': '6px',
          'font-size': '11px',
          'font-family': 'var(--font-mono, monospace)',
          'font-weight': '700',
          background: 'rgba(239, 68, 68, 0.22)',
          color: '#fca5a5',
          border: '1px solid #ef4444',
          'box-shadow': '0 0 12px rgba(239, 68, 68, 0.35)',
          transition: 'all 0.15s ease',
          cursor: 'pointer',
        };
      case 'high':
        return {
          padding: '3px 10px',
          'border-radius': '6px',
          'font-size': '11px',
          'font-family': 'var(--font-mono, monospace)',
          'font-weight': '700',
          background: 'rgba(249, 115, 22, 0.22)',
          color: '#fdba74',
          border: '1px solid #f97316',
          'box-shadow': '0 0 12px rgba(249, 115, 22, 0.35)',
          transition: 'all 0.15s ease',
          cursor: 'pointer',
        };
      case 'medium':
        return {
          padding: '3px 10px',
          'border-radius': '6px',
          'font-size': '11px',
          'font-family': 'var(--font-mono, monospace)',
          'font-weight': '700',
          background: 'rgba(245, 158, 11, 0.22)',
          color: '#fcd34d',
          border: '1px solid #f59e0b',
          'box-shadow': '0 0 12px rgba(245, 158, 11, 0.35)',
          transition: 'all 0.15s ease',
          cursor: 'pointer',
        };
      case 'low':
        return {
          padding: '3px 10px',
          'border-radius': '6px',
          'font-size': '11px',
          'font-family': 'var(--font-mono, monospace)',
          'font-weight': '700',
          background: 'rgba(56, 189, 248, 0.22)',
          color: '#7dd3fc',
          border: '1px solid #38bdf8',
          'box-shadow': '0 0 12px rgba(56, 189, 248, 0.35)',
          transition: 'all 0.15s ease',
          cursor: 'pointer',
        };
      case 'all':
      default:
        return {
          padding: '3px 10px',
          'border-radius': '6px',
          'font-size': '11px',
          'font-family': 'var(--font-mono, monospace)',
          'font-weight': '700',
          background: 'rgba(99, 102, 241, 0.25)',
          color: '#c7d2fe',
          border: '1px solid #818cf8',
          'box-shadow': '0 0 12px rgba(99, 102, 241, 0.35)',
          transition: 'all 0.15s ease',
          cursor: 'pointer',
        };
    }
  };

  return (
    <div
      class="kanban-header"
      style={{
        display: 'flex',
        'flex-direction': 'column',
        gap: '14px',
        padding: '16px 22px',
        background: 'rgba(16, 16, 23, 0.88)',
        'backdrop-filter': 'blur(16px)',
        '-webkit-backdrop-filter': 'blur(16px)',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        'border-radius': '14px',
        'margin-bottom': '16px',
        'box-shadow': '0 12px 32px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06)',
      }}
    >
      {/* Top Bar: Title, Edition Badge & Sprint Saturation */}
      <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', 'flex-wrap': 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', 'align-items': 'center', gap: '12px', 'flex-wrap': 'wrap' }}>
          <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
            <Atom size={20} color="#818cf8" style={{ filter: 'drop-shadow(0 0 8px rgba(99, 102, 241, 0.5))' }} />
            <h1 style={{ 'font-size': '18px', 'font-weight': '800', background: 'linear-gradient(135deg, #ffffff 0%, #cbd5e1 100%)', '-webkit-background-clip': 'text', '-webkit-text-fill-color': 'transparent', margin: 0, 'letter-spacing': '-0.01em' }}>
              Atomy Zadań
            </h1>
            <span style={{ 'font-family': 'var(--font-mono, monospace)', 'font-size': '11px', color: '#64748b' }}>
              (Kanban 2.0)
            </span>
          </div>

          <span
            style={{
              padding: '2px 9px',
              'border-radius': '12px',
              border: '1px solid rgba(129, 140, 248, 0.35)',
              background: 'rgba(99, 102, 241, 0.12)',
              color: '#c7d2fe',
              'font-size': '11px',
              'font-weight': '600',
              display: 'inline-flex',
              'align-items': 'center',
              gap: '6px',
              'box-shadow': '0 0 12px rgba(99, 102, 241, 0.15)',
            }}
          >
            <span style={{ width: '6px', height: '6px', 'border-radius': '50%', background: '#38bdf8', 'box-shadow': '0 0 8px #38bdf8' }} />
            Antigravity Edition
          </span>

          <Show when={activeSprint()}>
            {(sprint) => (
              <div
                style={{
                  display: 'inline-flex',
                  'align-items': 'center',
                  gap: '6px',
                  padding: '3px 10px',
                  'border-radius': '6px',
                  background: 'rgba(251, 146, 60, 0.12)',
                  border: '1px solid rgba(251, 146, 60, 0.35)',
                  color: '#fdba74',
                  'font-size': '12px',
                  'font-weight': '600',
                  'box-shadow': '0 0 10px rgba(249, 115, 22, 0.15)',
                }}
              >
                <Flame size={13} color="#fb923c" />
                <span>{sprint().name}</span>
              </div>
            )}
          </Show>
        </div>

        {/* Progress Bar & Saturation */}
        <div style={{ display: 'flex', 'align-items': 'center', gap: '16px', 'flex-wrap': 'wrap' }}>
          <div style={{ display: 'flex', 'align-items': 'center', gap: '10px', 'font-family': 'var(--font-mono, monospace)', 'font-size': '12px' }}>
            <span style={{ color: '#94a3b8' }}>
              Ukończone: <strong style={{ color: '#ffffff' }}>{done()} / {total()}</strong>
            </span>
            <div
              style={{
                width: '120px',
                height: '8px',
                'border-radius': '6px',
                background: 'rgba(255, 255, 255, 0.06)',
                overflow: 'hidden',
                border: '1px solid rgba(255, 255, 255, 0.1)',
              }}
            >
              <div
                style={{
                  width: `${progress()}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, #6366f1 0%, #38bdf8 100%)',
                  'box-shadow': '0 0 12px rgba(56, 189, 248, 0.5)',
                  transition: 'width 0.3s ease',
                }}
              />
            </div>
            <span style={{ color: '#c7d2fe', 'font-weight': '700' }}>
              {progress().toFixed(0)}%
            </span>
          </div>

          {/* GitHub Integration Controls */}
          <button
            type="button"
            onClick={() => props.onOpenGitHubModal && props.onOpenGitHubModal()}
            title={githubStore.integration() ? `GitHub: ${githubStore.integration()?.integration.repo_owner}/${githubStore.integration()?.integration.repo_name}` : 'Połącz z GitHub'}
            style={{
              padding: '7px 12px',
              'border-radius': '8px',
              'font-size': '12px',
              'font-weight': '600',
              cursor: 'pointer',
              display: 'flex',
              'align-items': 'center',
              gap: '6px',
              background: githubStore.integration() ? 'rgba(99, 102, 241, 0.15)' : 'rgba(255, 255, 255, 0.05)',
              border: githubStore.integration() ? '1px solid rgba(99, 102, 241, 0.4)' : '1px solid rgba(255, 255, 255, 0.12)',
              color: githubStore.integration() ? '#a5b4fc' : '#94a3b8',
              transition: 'all 0.2s ease',
            }}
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
              onClick={() => props.onOpenConflicts?.()}
              title="Wykryto konflikty synchronizacji z GitHubem — kliknij, aby rozstrzygnąć"
              style={{
                padding: '7px 10px',
                'border-radius': '8px',
                'font-size': '12px',
                'font-weight': '600',
                cursor: 'pointer',
                display: 'inline-flex',
                'align-items': 'center',
                gap: '5px',
                background: 'rgba(245, 158, 11, 0.16)',
                border: '1px solid rgba(245, 158, 11, 0.45)',
                color: '#fbbf24',
              }}
            >
              <AlertTriangle size={13} />
              <span>{githubStore.conflictCount()}</span>
            </button>
          </Show>

          <Show when={githubStore.integration()}>
            <button
              type="button"
              onClick={async () => {
                await githubStore.sync(props.projectId);
                props.onSyncCompleted?.();
              }}
              disabled={githubStore.isSyncing()}
              title="Synchronizuj z GitHub Issues"
              style={{
                padding: '7px 10px',
                'border-radius': '8px',
                'font-size': '12px',
                cursor: 'pointer',
                display: 'flex',
                'align-items': 'center',
                gap: '5px',
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                color: '#e2e8f0',
              }}
            >
              <RefreshCw size={13} class={githubStore.isSyncing() ? 'spin' : ''} />
            </button>
          </Show>

          <Show when={props.onQuickTask}>
            <button
              onClick={props.onQuickTask}
              style={{
                display: 'inline-flex',
                'align-items': 'center',
                gap: '6px',
                padding: '7px 14px',
                'border-radius': '8px',
                background: 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
                color: '#ffffff',
                'font-size': '12px',
                'font-weight': '700',
                'letter-spacing': '0.02em',
                'box-shadow': '0 0 16px rgba(99, 102, 241, 0.4)',
                border: '1px solid rgba(199, 210, 254, 0.35)',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-1px)';
                e.currentTarget.style.boxShadow = '0 0 20px rgba(99, 102, 241, 0.55)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
                e.currentTarget.style.boxShadow = '0 0 16px rgba(99, 102, 241, 0.4)';
              }}
            >
              <Plus size={14} /> Szybki Atom
            </button>
          </Show>
        </div>
      </div>

      {/* Filter Row: Priority Chips + Real-Time Search */}
      <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', 'flex-wrap': 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'flex-wrap': 'wrap' }}>
          <span style={{ 'font-size': '11px', color: '#64748b', 'margin-right': '4px', 'font-family': 'var(--font-mono, monospace)', 'text-transform': 'uppercase', 'letter-spacing': '0.05em' }}>
            Priorytet:
          </span>
          {priorities.map((p) => {
            const isSelected = (props.selectedPriority || 'all') === p;
            const label = p === 'all' ? 'Wszystkie' : p.toUpperCase();
            return (
              <button
                type="button"
                onClick={() => props.onSelectPriority && props.onSelectPriority(p)}
                style={getPriorityStyle(p, isSelected)}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Quick Search */}
        <div
          style={{
            display: 'flex',
            'align-items': 'center',
            gap: '8px',
            background: 'rgba(11, 11, 16, 0.85)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            'border-radius': '8px',
            padding: '5px 12px',
            width: '250px',
            transition: 'border-color 0.2s ease, box-shadow 0.2s ease',
          }}
        >
          <Search size={14} color="#818cf8" />
          <input
            type="text"
            placeholder="Filtruj atomy (tytuł, #id)..."
            value={props.searchQuery || ''}
            onInput={(e) => props.onSearchChange && props.onSearchChange(e.currentTarget.value)}
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              color: '#f1f5f9',
              'font-size': '12px',
              outline: 'none',
            }}
          />
        </div>
      </div>
    </div>
  );
};

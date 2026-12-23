import { type Component, createSignal, For, Show, onMount, onCleanup } from 'solid-js';
import { AlertCircle, Clock, Trash2, Copy, Calendar, Check, Bot, Sparkles, FileText, Lock, GitBranch } from 'lucide-solid';
import type { Task, Priority, TaskRelationsSummary } from '../../types/kanban';
import { toastStore } from '../../services/toastStore';
import { getTeamMember, getInitials } from '../../stores/teamStore';
import { startDraggingTask, endDraggingTask } from '../../stores/kanbanDragStore';
import { GitHubBadge } from '../github/GitHubBadge';
import { getChecklistProgress, getRelationBadgeState } from '../../utils/taskFilters';

export interface SourceBadgeMeta {
  label: string;
  tooltip: string;
  kind: 'ai' | 'novus' | 'nvt';
}

export function getSourceBadgeMeta(source?: string | null): SourceBadgeMeta | null {
  if (!source) return null;
  const normalized = source.trim().toLowerCase();
  if (!normalized || normalized === 'ui') return null;

  switch (normalized) {
    case 'mcp':
      return {
        label: 'AI · MCP',
        tooltip: 'Utworzone lub zmodyfikowane przez agenta AI (MCP)',
        kind: 'ai',
      };
    case 'novus':
      return {
        label: 'Novus',
        tooltip: 'Wygenerowane przez asystenta Novus AI',
        kind: 'novus',
      };
    case 'antigravity':
      return {
        label: 'AI · Antigravity',
        tooltip: 'Utworzone przez agenta Antigravity CLI',
        kind: 'ai',
      };
    case 'freebuff':
      return {
        label: 'AI · Freebuff',
        tooltip: 'Utworzone przez agenta Freebuff CLI',
        kind: 'ai',
      };
    case 'kimi':
      return {
        label: 'AI · Kimi',
        tooltip: 'Utworzone przez agenta Kimi CLI',
        kind: 'ai',
      };
    case 'qodex':
      return {
        label: 'AI · Qodex',
        tooltip: 'Utworzone przez agenta Qodex CLI',
        kind: 'ai',
      };
    case 'nvt_editor':
      return {
        label: 'NVT',
        tooltip: 'Utworzone z dokumentu NovumText (.nvt)',
        kind: 'nvt',
      };
    default:
      return {
        label: `AI · ${source}`,
        tooltip: `Źródło utworzenia: ${source}`,
        kind: 'ai',
      };
  }
}

interface TaskCardProps {
  task: Task;
  cardSize?: 'compact' | 'normal' | 'detailed';
  showDescription?: boolean;
  relationSummary?: TaskRelationsSummary | null;
  onDragStart: () => void;
  onClick: () => void;
  onDropOnCard?: (e: DragEvent) => void;
  onUpdatePriority?: (priority: Priority) => void;
  onDelete?: () => void;
  onOpenNote?: (noteId: string) => void;
}

export const TaskCard: Component<TaskCardProps> = (props) => {
  const [isDragging, setIsDragging] = createSignal(false);
  const [contextMenuPos, setContextMenuPos] = createSignal<{ x: number; y: number } | null>(null);
  let dragOccurred = false;

  const shortId = () => {
    if (props.task.short_id) return props.task.short_id;
    return props.task.id.length >= 4 ? props.task.id.slice(0, 4) : props.task.id;
  };

  const member = () => getTeamMember(props.task.assignee_id);
  const sourceMeta = () => getSourceBadgeMeta(props.task.source);
  const checklist = () => getChecklistProgress(props.task.description);
  const relationBadge = () => getRelationBadgeState(props.relationSummary);

  const isOverdue = () => {
    if (!props.task.due_date || props.task.completed_at) return false;
    const today = new Date().toISOString().split('T')[0];
    return props.task.due_date < today;
  };

  const descriptionPreview = () => (props.task.description || '').replace(/\s+/g, ' ').trim();
  const shouldShowDescription = () =>
    (Boolean(props.showDescription) || props.cardSize === 'detailed') && descriptionPreview().length > 0;

  const handleDragStart = (e: DragEvent) => {
    dragOccurred = true;
    setIsDragging(true);
    setContextMenuPos(null);
    startDraggingTask(props.task.id);

    if (e.dataTransfer) {
      e.dataTransfer.setData('text/plain', props.task.id);
      e.dataTransfer.setData('application/noven-task-id', props.task.id);
      e.dataTransfer.effectAllowed = 'move';
    }
    props.onDragStart();
  };

  const handleDragEnd = () => {
    setIsDragging(false);
    endDraggingTask();
    setTimeout(() => {
      dragOccurred = false;
    }, 150);
  };

  const handleClick = () => {
    if (dragOccurred) return;
    if (contextMenuPos()) {
      setContextMenuPos(null);
      return;
    }
    props.onClick();
  };

  const priorityLabelMap: Record<Priority, string> = {
    critical: 'Krytyczny',
    high: 'Wysoki',
    medium: 'Średni',
    low: 'Niski',
    none: 'Brak',
  };

  const handleContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const clampedX = Math.max(8, Math.min(e.clientX, window.innerWidth - 210));
    const clampedY = Math.max(8, Math.min(e.clientY, window.innerHeight - 290));
    setContextMenuPos({ x: clampedX, y: clampedY });
  };

  const handleCopyId = (e?: MouseEvent) => {
    if (e) e.stopPropagation();
    const idToCopy = shortId();
    navigator.clipboard.writeText(`@task{${idToCopy}}`);
    toastStore.success(`Skopiowano ID zadania: @task{${idToCopy}}`);
    setContextMenuPos(null);
  };

  const handleSelectPriority = (p: Priority, e: MouseEvent) => {
    e.stopPropagation();
    props.onUpdatePriority?.(p);
    setContextMenuPos(null);
  };

  const handleDelete = (e: MouseEvent) => {
    e.stopPropagation();
    setContextMenuPos(null);
    props.onDelete?.();
  };

  const handleOutsideClick = () => {
    if (contextMenuPos()) setContextMenuPos(null);
  };

  onMount(() => {
    window.addEventListener('click', handleOutsideClick);
  });
  onCleanup(() => window.removeEventListener('click', handleOutsideClick));

  return (
    <>
      <div
        classList={{
          'task-card': true,
          'task-card--compact': props.cardSize === 'compact',
          'task-card--detailed': props.cardSize === 'detailed',
          dragging: isDragging(),
          'task-card-overdue': isOverdue(),
        }}
        draggable={true}
        data-task-id={props.task.id}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onContextMenu={handleContextMenu}
        onDragOver={(e) => {
          e.preventDefault();
          if (e.dataTransfer) {
            e.dataTransfer.dropEffect = 'move';
          }
        }}
        onDrop={(e) => {
          if (props.onDropOnCard) {
            props.onDropOnCard(e);
          }
        }}
        onClick={handleClick}
      >
        <div class="task-card-header">
          <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'flex-wrap': 'wrap', 'min-width': 0 }}>
            <span
              class="task-short-id"
              title="Kliknij, aby skopiować ID zadania do schowka (@task{...})"
              onClick={handleCopyId}
            >
              #{shortId()}
            </span>
            <GitHubBadge taskId={props.task.id} />
            <Show when={sourceMeta()}>
              {(meta) => (
                <span
                  class={`task-source-badge task-source-badge--${meta().kind}`}
                  title={meta().tooltip}
                >
                  <Show
                    when={meta().kind === 'novus'}
                    fallback={
                      <Show when={meta().kind === 'nvt'} fallback={<Bot size={11} />}>
                        <FileText size={11} />
                      </Show>
                    }
                  >
                    <Sparkles size={11} />
                  </Show>
                  <span>{meta().label}</span>
                </span>
              )}
            </Show>
            <Show when={props.task.nvt_source_id}>
              {(noteId) => (
                <Show
                  when={props.onOpenNote}
                  fallback={
                    <span
                      class="task-note-link-btn"
                      title="Powiązane z notatką źródłową NVT"
                    >
                      <FileText size={11} />
                    </span>
                  }
                >
                  <button
                    type="button"
                    class="task-note-link-btn"
                    title="Otwórz źródłową notatkę NVT"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onOpenNote?.(noteId());
                    }}
                  >
                    <FileText size={11} />
                  </button>
                </Show>
              )}
            </Show>
          </div>
          <Show when={member()}>
            {(m) => (
              <div
                class="team-avatar-mini"
                style={{ background: m().avatar_color }}
                title={`Przypisany: ${m().name} (${m().role})`}
              >
                <Show
                  when={m().avatar_url}
                  fallback={<span>{getInitials(m().name)}</span>}
                >
                  <img src={m().avatar_url!} alt={m().name} onError={(e) => (e.currentTarget.style.display = 'none')} />
                </Show>
              </div>
            )}
          </Show>
        </div>

        <div class="task-card-title">{props.task.title}</div>

        <Show when={shouldShowDescription()}>
          <div class="task-card-description">{descriptionPreview()}</div>
        </Show>

        <Show when={checklist().total > 0}>
          <div
            class="task-card-checklist"
            classList={{ 'is-complete': checklist().done === checklist().total }}
            title={`Postęp checklisty: ${checklist().done} z ${checklist().total} (${checklist().percent}%)`}
          >
            <div class="task-card-checklist-track">
              <div
                class="task-card-checklist-fill"
                style={{ width: `${checklist().percent}%` }}
              />
            </div>
            <span class="task-card-checklist-label">
              {checklist().done}/{checklist().total}
            </span>
          </div>
        </Show>

        <div class="task-card-footer">
          <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'flex-wrap': 'wrap' }}>
            <span class={`priority-badge priority-${props.task.priority}`}>
              {props.task.priority}
            </span>
            <Show when={relationBadge().subtaskLabel}>
              {(label) => (
                <span
                  class="task-relation-badge"
                  classList={{ 'is-complete': relationBadge().subtasksComplete }}
                  title={`Podzadania ukończone: ${label()}`}
                >
                  <GitBranch size={10} />
                  <span>{label()}</span>
                </span>
              )}
            </Show>
            <Show when={relationBadge().openBlockers > 0}>
              <span
                class="task-relation-badge is-blocked"
                title={`Zadanie zablokowane (${relationBadge().openBlockers} otwarte blokery)`}
              >
                <Lock size={10} />
                <span>{relationBadge().openBlockers}</span>
              </span>
            </Show>
            <Show when={props.task.estimated_hours}>
              <span style={{ 'font-size': '10px', color: 'var(--text-muted)', display: 'inline-flex', 'align-items': 'center', gap: '2px' }}>
                <Clock size={10} />
                {props.task.estimated_hours}h
              </span>
            </Show>
          </div>

          <Show when={props.task.due_date}>
            <span
              style={{
                'font-size': '11px',
                color: isOverdue() ? 'var(--error)' : 'var(--text-muted)',
                'font-weight': isOverdue() ? 700 : 400,
                display: 'inline-flex',
                'align-items': 'center',
                gap: '3px',
              }}
            >
              <Show when={isOverdue()} fallback={<Calendar size={11} color="var(--text-muted)" />}>
                <AlertCircle size={11} color="var(--error)" />
              </Show>
              <span>{props.task.due_date}</span>
            </span>
          </Show>
        </div>
      </div>

      {/* Pływające menu kontekstowe pod prawym przyciskiem myszy */}
      <Show when={contextMenuPos()}>
        <div
          class="task-context-menu"
          style={{
            left: `${contextMenuPos()!.x}px`,
            top: `${contextMenuPos()!.y}px`,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            class="context-menu-item"
            style={{ width: '100%', 'text-align': 'left' }}
            onClick={handleCopyId}
          >
            <Copy size={13} color="var(--accent)" />
            <span>Kopiuj @task{`{${shortId()}}`}</span>
          </button>

          <div class="context-menu-divider" />

          <div class="context-menu-label">
            Zmień priorytet
          </div>

          <For each={['critical', 'high', 'medium', 'low', 'none'] as Priority[]}>
            {(p) => (
              <button
                type="button"
                classList={{
                  'context-menu-item': true,
                  'is-active': props.task.priority === p,
                }}
                style={{ width: '100%', 'text-align': 'left' }}
                onClick={(e) => handleSelectPriority(p, e)}
              >
                <span class={`priority-badge priority-${p}`} style={{ 'font-size': '9px', padding: '1px 5px' }}>
                  {p}
                </span>
                <span>{priorityLabelMap[p]}</span>
                <Show when={props.task.priority === p}>
                  <span style={{ 'margin-left': 'auto', display: 'flex', 'align-items': 'center' }}>
                    <Check size={12} color="var(--success)" />
                  </span>
                </Show>
              </button>
            )}
          </For>

          <div class="context-menu-divider" />

          <button
            type="button"
            class="context-menu-item is-danger"
            style={{ width: '100%', 'text-align': 'left' }}
            onClick={handleDelete}
          >
            <Trash2 size={13} />
            <span>Usuń atom zadania</span>
          </button>
        </div>
      </Show>
    </>
  );
};

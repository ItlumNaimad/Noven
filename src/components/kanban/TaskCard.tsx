import { type Component, createSignal, Show, onMount, onCleanup } from 'solid-js';
import { AlertCircle, Clock, Trash2, Copy, Calendar, Check } from 'lucide-solid';
import type { Task, Priority } from '../../types/kanban';
import { toastStore } from '../../services/toastStore';
import { getTeamMember, getInitials } from '../../stores/teamStore';
import { startDraggingTask, endDraggingTask } from '../../stores/kanbanDragStore';
import { GitHubBadge } from '../github/GitHubBadge';

interface TaskCardProps {
  task: Task;
  onDragStart: () => void;
  onClick: () => void;
  onDropOnCard?: (e: DragEvent) => void;
  onUpdatePriority?: (priority: Priority) => void;
  onDelete?: () => void;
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

  const isOverdue = () => {
    if (!props.task.due_date || props.task.completed_at) return false;
    const today = new Date().toISOString().split('T')[0];
    return props.task.due_date < today;
  };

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
        class={`task-card ${isDragging() ? 'dragging' : ''} ${isOverdue() ? 'task-card-overdue' : ''}`}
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
        style={{
          border: isOverdue() ? '1px solid rgba(239, 68, 68, 0.5)' : undefined,
          background: isOverdue() ? 'linear-gradient(135deg, rgba(239, 68, 68, 0.05), rgba(20, 20, 28, 0.8))' : undefined,
        }}
      >
        <div class="task-card-header">
          <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
            <span 
              class="task-short-id" 
              title="Kliknij, aby skopiować ID zadania do schowka (@task{...})"
              onClick={handleCopyId}
            >
              #{shortId()}
            </span>
            <GitHubBadge taskId={props.task.id} />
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

        <div class="task-card-footer">
          <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
            <span class={`priority-badge priority-${props.task.priority}`}>
              {props.task.priority}
            </span>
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
                color: isOverdue() ? '#ef4444' : 'var(--text-muted)',
                'font-weight': isOverdue() ? 700 : 400,
                display: 'inline-flex',
                'align-items': 'center',
                gap: '3px',
              }}
            >
              <Show when={isOverdue()} fallback={<Calendar size={11} color="var(--text-muted)" />}>
                <AlertCircle size={11} color="#ef4444" />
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
            position: 'fixed',
            left: `${contextMenuPos()!.x}px`,
            top: `${contextMenuPos()!.y}px`,
            'z-index': 9999,
            background: 'var(--surface-dropdown, #181824)',
            border: '1px solid var(--border, rgba(255, 255, 255, 0.12))',
            'border-radius': '8px',
            'box-shadow': '0 8px 24px rgba(0, 0, 0, 0.5), 0 0 1px rgba(255, 255, 255, 0.2)',
            padding: '4px',
            'min-width': '170px',
            'font-size': '12px',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div 
            class="context-menu-item"
            style={{
              padding: '6px 10px',
              cursor: 'pointer',
              display: 'flex',
              'align-items': 'center',
              gap: '8px',
              'border-radius': '4px',
              color: 'var(--text, #e2e8f0)',
              transition: 'background 0.12s ease',
            }}
            onClick={handleCopyId}
          >
            <Copy size={13} color="#8083ff" />
            <span>Kopiuj @task{`{${shortId()}}`}</span>
          </div>

          <div style={{ height: '1px', background: 'rgba(255, 255, 255, 0.08)', margin: '4px 0' }} />

          <div style={{ padding: '2px 10px', 'font-size': '10px', color: 'var(--text-muted, #94a3b8)', 'text-transform': 'uppercase' }}>
            Zmień priorytet
          </div>

          {(['critical', 'high', 'medium', 'low', 'none'] as Priority[]).map((p) => (
            <div 
              class="context-menu-item"
              style={{
                padding: '4px 10px',
                cursor: 'pointer',
                display: 'flex',
                'align-items': 'center',
                gap: '8px',
                'border-radius': '4px',
                color: props.task.priority === p ? 'var(--accent, #6366f1)' : 'var(--text, #e2e8f0)',
                'font-weight': props.task.priority === p ? 700 : 400,
                transition: 'background 0.12s ease',
              }}
              onClick={(e) => handleSelectPriority(p, e)}
            >
              <span class={`priority-badge priority-${p}`} style={{ 'font-size': '9px', padding: '1px 5px' }}>
                {p}
              </span>
              <span>{priorityLabelMap[p]}</span>
              <Show when={props.task.priority === p}>
                <span style={{ 'margin-left': 'auto', display: 'flex', 'align-items': 'center' }}>
                  <Check size={12} color="#10b981" />
                </span>
              </Show>
            </div>
          ))}

          <div style={{ height: '1px', background: 'rgba(255, 255, 255, 0.08)', margin: '4px 0' }} />

          <div 
            class="context-menu-item"
            style={{
              padding: '6px 10px',
              cursor: 'pointer',
              display: 'flex',
              'align-items': 'center',
              gap: '8px',
              'border-radius': '4px',
              color: '#ef4444',
              transition: 'background 0.12s ease',
            }}
            onClick={handleDelete}
          >
            <Trash2 size={13} color="#ef4444" />
            <span>Usuń atom zadania</span>
          </div>
        </div>
      </Show>
    </>
  );
};

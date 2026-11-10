import { type Component, createSignal, For, Show } from 'solid-js';
import { Clock, Plus, Flag } from 'lucide-solid';
import type { DaySchedule, CockpitProjectSummary } from '../../types/cockpit';

interface WeeklyPlannerViewProps {
  weekSchedule: DaySchedule[];
  projects: CockpitProjectSummary[];
  onToggleCompleteTask: (taskId: string) => void;
  onPostponeTask: (taskId: string, targetDate: string) => void;
  onAddTaskForDay: (date: string) => void;
  onAddEventForDay: (date: string) => void;
}

export const WeeklyPlannerView: Component<WeeklyPlannerViewProps> = (props) => {
  const [draggedTaskId, setDraggedTaskId] = createSignal<string | null>(null);
  const [dragOverDate, setDragOverDate] = createSignal<string | null>(null);

  const getProject = (projectId?: string | null) => {
    if (!projectId) return undefined;
    return props.projects.find((p) => p.id === projectId);
  };

  const formatDateDisplay = (dateStr: string) => {
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      return `${parts[2]}.${parts[1]}`;
    }
    return dateStr;
  };

  return (
    <div class="weekly-planner-container">
      {/* Week Grid */}
      <div class="weekly-days-grid">
        <For each={props.weekSchedule}>
          {(day) => (
            <div
              class="weekly-day-col"
              classList={{
                'is-today': day.is_today,
                'drag-over': dragOverDate() === day.date,
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverDate() !== day.date) setDragOverDate(day.date);
              }}
              onDragLeave={() => {
                if (dragOverDate() === day.date) setDragOverDate(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragOverDate(null);
                const dtId = e.dataTransfer?.getData('text/plain');
                const tid = draggedTaskId() || dtId;
                setDraggedTaskId(null);
                if (tid) {
                  props.onPostponeTask(tid, day.date);
                }
              }}
            >
              {/* Day Header */}
              <div class="weekly-day-header">
                <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center' }}>
                  <span class="weekly-day-name">{day.day_name}</span>
                  <Show when={day.is_today}>
                    <span
                      style={{
                        'font-size': '10px',
                        'font-weight': '800',
                        color: '#38bdf8',
                        background: 'rgba(56, 189, 248, 0.15)',
                        padding: '1px 6px',
                        'border-radius': '4px',
                      }}
                    >
                      DZIŚ
                    </span>
                  </Show>
                </div>
                <span class="weekly-day-date">{formatDateDisplay(day.date)}</span>
              </div>

              {/* Day Content */}
              <div class="weekly-day-body">
                {/* Events & Deadlines in this day */}
                <For each={day.events}>
                  {(event) => (
                    <div
                      class="weekly-event-pill"
                      classList={{ deadline: event.event_type === 'deadline' }}
                      style={{
                        'border-left': `3px solid ${event.color || '#6366f1'}`,
                      }}
                      title={event.description || event.title}
                    >
                      <Show when={event.event_type === 'deadline'} fallback={<Clock size={11} />}>
                        <Flag size={11} color="#ef4444" />
                      </Show>
                      <span style={{ 'white-space': 'nowrap', overflow: 'hidden', 'text-overflow': 'ellipsis' }}>
                        {event.title}
                      </span>
                    </div>
                  )}
                </For>

                {/* Tasks scheduled for this day (Draggable between days) */}
                <For each={day.tasks}>
                  {(task) => {
                    const proj = getProject(task.project_id);
                    const isCompleted = () => !!task.completed_at;

                    return (
                      <div
                        class="weekly-task-card"
                        draggable={true}
                        onDragStart={(e) => {
                          setDraggedTaskId(task.id);
                          e.dataTransfer?.setData('text/plain', task.id);
                        }}
                        onDragEnd={() => {
                          setDraggedTaskId(null);
                          setDragOverDate(null);
                        }}
                        style={{
                          opacity: isCompleted() ? 0.5 : draggedTaskId() === task.id ? 0.4 : 1,
                          'border-left': `3px solid ${proj?.color || '#94a3b8'}`,
                        }}
                        title="Przeciągnij na inny dzień tygodnia lub kliknij tytuł, aby ukończyć"
                      >
                        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', 'pointer-events': 'none' }}>
                          <span style={{ 'font-size': '10px', color: proj?.color, 'font-weight': '600' }}>
                            {proj?.name}
                          </span>
                          <span class={`priority-pill priority-${task.priority}`} style={{ 'font-size': '9px', padding: '1px 4px' }}>
                            {task.priority}
                          </span>
                        </div>

                        <div
                          style={{
                            'font-size': '12px',
                            'font-weight': '500',
                            color: '#f1f5f9',
                            'text-decoration': isCompleted() ? 'line-through' : 'none',
                            cursor: 'pointer',
                          }}
                          onClick={() => props.onToggleCompleteTask(task.id)}
                          title="Kliknij, aby oznaczyć jako ukończone"
                        >
                          {task.title}
                        </div>
                      </div>
                    );
                  }}
                </For>

                {/* Quick Add Button */}
                <button
                  type="button"
                  class="project-card-action-btn"
                  style={{ width: '100%', 'justify-content': 'center', 'margin-top': 'auto' }}
                  onClick={() => props.onAddEventForDay(day.date)}
                  title="Dodaj wydarzenie lub spotkanie w tym dniu"
                >
                  <Plus size={11} />
                  Dodaj
                </button>
              </div>
            </div>
          )}
        </For>
      </div>
    </div>
  );
};

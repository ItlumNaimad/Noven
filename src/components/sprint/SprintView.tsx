import { type Component, createResource, Show, For } from 'solid-js';
import { confirmAction } from '../../stores/confirmStore';
import { Flame, CheckCircle2, Circle, Calendar, Flag, Sparkles, Target, Clock } from 'lucide-solid';
import { activeSprint, endSprint, fetchSprintTasks } from '../../stores/sprintStore';
import { SprintTimer } from './SprintTimer';
import { SprintBurndown } from '../charts/SprintBurndown';
import type { Task } from '../../types/kanban';
import '../../styles/charts.css';

export const SprintView: Component<{ projectId: string }> = (props) => {
  const [tasks, { refetch }] = createResource(
    () => activeSprint()?.id,
    async (sprintId) => {
      if (!sprintId) return [];
      return await fetchSprintTasks(sprintId);
    }
  );

  const completedTasks = () => (tasks() || []).filter((t: Task) => t.completed_at != null);
  const totalTasks = () => (tasks() || []).length;
  const progressPercent = () => {
    const total = totalTasks();
    if (total === 0) return 0;
    return Math.round((completedTasks().length / total) * 100);
  };

  const handleEndSprint = async () => {
    const sprint = activeSprint();
    if (!sprint) return;

    const completed = completedTasks().length;
    const total = totalTasks();
    const confirmed = await confirmAction({
      title: 'Zakończ sprint',
      message:
        `Czy na pewno chcesz zakończyć ${sprint.name}?\n` +
        `Ukończono ${completed} z ${total} zadań.\n` +
        `Prędkość (Velocity) zostanie obliczona automatycznie.`,
      confirmLabel: 'Zakończ sprint',
      variant: 'primary',
    });

    if (confirmed) {
      await endSprint(sprint.id, props.projectId, completed);
      refetch();
    }
  };

  return (
    <div class="sprint-view-container">
      <Show
        when={activeSprint()}
        fallback={
          <div class="sprint-header empty">
            <div class="sprint-info">
              <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'margin-bottom': '6px' }}>
                <Flame size={20} color="#64748b" />
                <h2 style={{ margin: 0, 'font-size': '18px', color: '#cbd5e1' }}>Brak Aktywnej Iskry</h2>
              </div>
              <p class="sprint-goal">
                W tym projekcie nie ma obecnie aktywnego sprintu. Przejdź do zakładki <strong>Planer & Zadania</strong>, aby skonfigurować i uruchomić nową iterację.
              </p>
            </div>
          </div>
        }
      >
        {(sprint) => (
          <>
            <div class="sprint-header">
              <div class="sprint-info">
                <div class="sprint-title-row">
                  <div class="sprint-flame-icon-box">
                    <Flame size={20} color="#f59e0b" />
                  </div>
                  <h2>{sprint().name}</h2>
                  <span class="sprint-badge active">
                    <span class="live-dot" />
                    W trakcie
                  </span>
                </div>

                <div class="sprint-goal-box">
                  <Flag size={13} color="#f59e0b" style={{ 'flex-shrink': '0', 'margin-top': '2px' }} />
                  <p class="sprint-goal">{sprint().goal || 'Brak zdefiniowanego celu sprintu.'}</p>
                </div>
                
                <div class="sprint-stats">
                  <span class="sprint-stat-item">
                    <Calendar size={12} color="#94a3b8" />
                    <span>Start: <strong>{new Date(sprint().start_date).toLocaleDateString()}</strong></span>
                  </span>
                  <span class="sprint-stat-separator">•</span>
                  <span class="sprint-stat-item">
                    <Clock size={12} color="#94a3b8" />
                    <span>Koniec: <strong>{new Date(sprint().end_date).toLocaleDateString()}</strong></span>
                  </span>
                </div>

                <div class="sprint-timer-wrapper">
                  <SprintTimer startDate={sprint().start_date} endDate={sprint().end_date} sprintId={sprint().id} />
                </div>
              </div>

              <div class="sprint-actions">
                <button class="sprint-btn primary end-sprint-btn" onClick={handleEndSprint}>
                  <CheckCircle2 size={14} />
                  <span>Zakończ Sprint</span>
                </button>
              </div>
            </div>

            {/* Karta z podsumowaniem postępu zadań */}
            <div class="chart-card sprint-progress-card">
              <div class="chart-header">
                <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                  <Target size={16} color="#f59e0b" />
                  <h3 class="chart-title" style={{ margin: 0 }}>Postęp Zadań Sprintu</h3>
                </div>
                <span class="progress-ratio">
                  <strong>{completedTasks().length}</strong> / {totalTasks()} zadań ({progressPercent()}%)
                </span>
              </div>
              <div class="progress-bar-bg">
                <div class="progress-bar-fill" style={{ width: `${progressPercent()}%` }}></div>
              </div>

              <div class="sprint-tasks-preview">
                <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', 'margin-bottom': '10px' }}>
                  <h4 class="sub-heading" style={{ margin: 0 }}>Zadania w sprincie ({totalTasks()}):</h4>
                  <span style={{ 'font-size': '11px', color: '#94a3b8', 'font-family': 'monospace' }}>
                    {completedTasks().length} ukończono
                  </span>
                </div>

                <Show when={!tasks.loading} fallback={<div class="chart-loading">Ładowanie zadań...</div>}>
                  <Show
                    when={totalTasks() > 0}
                    fallback={<div class="empty-hint">Brak przypisanych zadań. Użyj planera, aby dodać zadania do sprintu.</div>}
                  >
                    <ul class="sprint-task-list">
                      <For each={tasks() || []}>
                        {(task) => (
                          <li class={`sprint-task-item ${task.completed_at ? 'done' : ''}`}>
                            <span class="task-check" style={{ display: 'inline-flex', 'align-items': 'center' }}>
                              <Show
                                when={task.completed_at}
                                fallback={<Circle size={13} color="#64748b" />}
                              >
                                <CheckCircle2 size={13} color="#10b981" />
                              </Show>
                            </span>
                            <span class="task-name">{task.title}</span>
                            <span class={`task-badge priority-${task.priority}`}>{task.priority}</span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                </Show>
              </div>
            </div>

            {/* Osadzony Burndown Chart dla bieżącego sprintu */}
            <div class="chart-card">
              <div class="chart-header">
                <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                  <Sparkles size={16} color="#60a5fa" />
                  <h3 class="chart-title" style={{ margin: 0 }}>Wykres Burndown ({sprint().name})</h3>
                </div>
              </div>
              <div class="chart-container">
                <SprintBurndown projectId={props.projectId} sprintId={sprint().id} />
              </div>
            </div>
          </>
        )}
      </Show>
    </div>
  );
};

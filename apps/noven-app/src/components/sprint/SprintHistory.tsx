import { type Component, For } from 'solid-js';
import { History, Calendar, Zap, Target } from 'lucide-solid';
import { sprints } from '../../stores/sprintStore';

export const SprintHistory: Component<{ projectId: string }> = (_props) => {
  const completedSprints = () => sprints().filter((s) => s.is_completed);

  return (
    <div class="sprint-history-wrapper">
      <div class="chart-card">
        <div class="chart-header">
          <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
            <History size={16} color="#c084fc" />
            <h3 class="chart-title" style={{ margin: 0 }}>Historia Zakończonych Sprintów</h3>
          </div>
          <span class="history-count">{completedSprints().length} zakończonych iteracji</span>
        </div>

        <div class="sprint-history-list">
          <For
            each={completedSprints()}
            fallback={
              <div class="empty-hint" style="padding: 32px; text-align: center;">
                Brak zakończonych sprintów w tym projekcie.<br />Po zamknięciu aktywnej Iskry jej raport i wskaźnik Velocity pojawią się w tym miejscu.
              </div>
            }
          >
            {(sprint) => (
              <div class="history-item-card">
                <div class="history-main">
                  <div class="history-title-row">
                    <h4>{sprint.name}</h4>
                    <span class="history-velocity-badge" style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px' }}>
                      <Zap size={12} color="#10b981" />
                      <span>Prędkość: <strong>{sprint.velocity !== null ? sprint.velocity : 0} zadań</strong></span>
                    </span>
                  </div>
                  <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'margin-bottom': '6px' }}>
                    <Target size={12} color="#94a3b8" style={{ 'flex-shrink': '0' }} />
                    <p class="history-goal" style={{ margin: 0 }}>{sprint.goal || 'Brak zdefiniowanego celu'}</p>
                  </div>
                  <div class="history-meta" style={{ display: 'flex', 'align-items': 'center', gap: '5px' }}>
                    <Calendar size={12} color="#64748b" />
                    <span>
                      Okres: {new Date(sprint.start_date).toLocaleDateString()} —{' '}
                      {new Date(sprint.end_date).toLocaleDateString()}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </For>
        </div>
      </div>
    </div>
  );
};

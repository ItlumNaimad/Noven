import { type Component, createSignal, Show } from 'solid-js';
import { activeSprint, endSprint } from '../../stores/sprintStore';
import '../../styles/charts.css';

export const SprintView: Component<{ projectId: string }> = (props) => {
  const [velocity] = createSignal<number>(0);

  const handleEndSprint = () => {
    if (activeSprint()) {
      endSprint(activeSprint()!.id, props.projectId, velocity());
    }
  };

  return (
    <div class="sprint-view-container">
      <Show
        when={activeSprint()}
        fallback={
          <div class="sprint-header">
            <div class="sprint-info">
              <h2>Brak Aktywnego Sprintu</h2>
              <p class="sprint-goal">Przejdź do planowania, aby rozpocząć nową iterację.</p>
            </div>
          </div>
        }
      >
        {(sprint) => (
          <div class="sprint-header">
            <div class="sprint-info">
              <h2>{sprint().name}</h2>
              <p class="sprint-goal">{sprint().goal}</p>
              <div class="sprint-stats">
                <span>Start: {new Date(sprint().start_date).toLocaleDateString()}</span>
                <span>Koniec: {new Date(sprint().end_date).toLocaleDateString()}</span>
              </div>
            </div>
            <div class="sprint-actions">
              {/* Tutaj może być pole do wpisania velocity przy kończeniu */}
              <button class="sprint-btn primary" onClick={handleEndSprint}>Zakończ Sprint</button>
            </div>
          </div>
        )}
      </Show>
    </div>
  );
};

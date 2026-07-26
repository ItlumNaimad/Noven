import { type Component, createSignal, For } from 'solid-js';
import { sprints, createSprint } from '../../stores/sprintStore';

export const SprintPlanner: Component<{ projectId: string }> = (props) => {
  const [name, setName] = createSignal('');
  const [goal, setGoal] = createSignal('');
  const [startDate, setStartDate] = createSignal(new Date().toISOString().split('T')[0]);
  
  const d = new Date();
  d.setDate(d.getDate() + 14); // domyślnie 2 tyg
  const [endDate, setEndDate] = createSignal(d.toISOString().split('T')[0]);

  const handleCreate = async (e: Event) => {
    e.preventDefault();
    if (name()) {
      await createSprint(props.projectId, name(), goal(), startDate(), endDate());
      setName('');
      setGoal('');
    }
  };

  return (
    <div class="sprint-view-container">
      <div class="chart-card">
        <h3 class="chart-title">Planowanie Nowego Sprintu</h3>
        <form onSubmit={handleCreate} style="display: flex; flex-direction: column; gap: 12px; margin-top: 16px;">
          <input placeholder="Nazwa sprintu (np. Sprint 4)" value={name()} onInput={e => setName(e.target.value)} required />
          <input placeholder="Cel sprintu" value={goal()} onInput={e => setGoal(e.target.value)} />
          <div style="display: flex; gap: 12px;">
            <input type="date" value={startDate()} onInput={e => setStartDate(e.target.value)} required />
            <input type="date" value={endDate()} onInput={e => setEndDate(e.target.value)} required />
          </div>
          <button type="submit" class="sprint-btn primary" style="align-self: flex-start;">Utwórz Sprint</button>
        </form>
      </div>

      <div class="chart-card" style="margin-top: 24px;">
        <h3 class="chart-title">Kolejka (Nieaktywne)</h3>
        <ul style="margin-top: 16px;">
          <For each={sprints().filter(s => !s.is_active && !s.is_completed)}>
            {(sprint) => (
              <li style="margin-bottom: 8px;">{sprint.name} ({sprint.start_date} - {sprint.end_date})</li>
            )}
          </For>
        </ul>
      </div>
    </div>
  );
};

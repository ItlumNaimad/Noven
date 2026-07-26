import { type Component, createSignal } from 'solid-js';

export const ChartControls: Component = () => {
  // Prosty komponent filtrów (placeholder dla dalszego rozwoju)
  const [range, setRange] = createSignal(14);
  const [group, setGroup] = createSignal('all');

  return (
    <div class="chart-controls">
      <select value={range()} onChange={(e) => setRange(Number(e.target.value))}>
        <option value={7}>Ostatnie 7 dni</option>
        <option value={14}>Ostatnie 14 dni</option>
        <option value={30}>Ostatnie 30 dni</option>
      </select>
      
      <select value={group()} onChange={(e) => setGroup(e.target.value)}>
        <option value="all">Wszystkie zadania</option>
        {/* Tu można w przyszłości pobierać faktyczne grupy z API */}
      </select>
    </div>
  );
};

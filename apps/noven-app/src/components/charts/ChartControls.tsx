import { type Component, createResource, For } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import type { TaskGroupInfo } from '../../types/chart';

interface ChartControlsProps {
  projectId: string;
  range: number;
  onRangeChange: (range: number) => void;
  groupSlug: string;
  onGroupChange: (slug: string) => void;
}

export const ChartControls: Component<ChartControlsProps> = (props) => {
  const [groups] = createResource(
    () => props.projectId,
    async (id) => {
      try {
        const list = await invoke<TaskGroupInfo[]>('list_task_groups', { projectId: id });
        return list;
      } catch (e) {
        console.error('Failed to list task groups:', e);
        return [];
      }
    }
  );

  return (
    <div class="chart-controls">
      <div class="control-group">
        <label for="range-select">Zakres czasu:</label>
        <select
          id="range-select"
          class="chart-select"
          value={props.range}
          onChange={(e) => props.onRangeChange(Number(e.target.value))}
        >
          <option value={7}>Ostatnie 7 dni</option>
          <option value={14}>Ostatnie 14 dni</option>
          <option value={30}>Ostatnie 30 dni</option>
        </select>
      </div>

      <div class="control-group">
        <label for="group-select">Grupa zadań:</label>
        <select
          id="group-select"
          class="chart-select"
          value={props.groupSlug}
          onChange={(e) => props.onGroupChange(e.target.value)}
        >
          <option value="all">Wszystkie zadania</option>
          <For each={groups() || []}>
            {(g) => <option value={g.slug}>{g.name}</option>}
          </For>
        </select>
      </div>
    </div>
  );
};

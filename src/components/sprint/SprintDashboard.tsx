import { type Component, onMount } from 'solid-js';
import { SprintView } from './SprintView';
import { SprintPlanner } from './SprintPlanner';
import { loadSprints } from '../../stores/sprintStore';

export const SprintDashboard: Component<{ projectId: string }> = (props) => {
  onMount(() => {
    loadSprints(props.projectId);
  });

  return (
    <div style="display: flex; flex-direction: column; gap: 24px; padding: 24px; height: 100%; overflow-y: auto;">
      <SprintView projectId={props.projectId} />
      <SprintPlanner projectId={props.projectId} />
    </div>
  );
};

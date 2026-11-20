import { type Component, createSignal, createEffect, Switch, Match } from 'solid-js';
import { Flame, Layers, History } from 'lucide-solid';
import { SprintView } from './SprintView';
import { SprintPlanner } from './SprintPlanner';
import { SprintHistory } from './SprintHistory';
import { loadSprints, activeSprint } from '../../stores/sprintStore';
import '../../styles/charts.css';

export const SprintDashboard: Component<{ projectId: string }> = (props) => {
  const [subTab, setSubTab] = createSignal<'view' | 'planner' | 'history'>('view');

  createEffect(() => {
    if (props.projectId) {
      loadSprints(props.projectId);
    }
  });

  return (
    <div class="sprint-dashboard-container">
      <div class="sprint-subnav">
        <button
          class={`subnav-btn ${subTab() === 'view' ? 'active' : ''}`}
          onClick={() => setSubTab('view')}
        >
          <Flame size={15} color={subTab() === 'view' ? '#f59e0b' : '#94a3b8'} />
          <span>Aktywna Iskra</span>
          {activeSprint() && (
            <span class="subnav-badge live">
              <span class="live-dot" />
              LIVE
            </span>
          )}
        </button>
        <button
          class={`subnav-btn ${subTab() === 'planner' ? 'active' : ''}`}
          onClick={() => setSubTab('planner')}
        >
          <Layers size={15} color={subTab() === 'planner' ? '#60a5fa' : '#94a3b8'} />
          <span>Planer & Zadania</span>
        </button>
        <button
          class={`subnav-btn ${subTab() === 'history' ? 'active' : ''}`}
          onClick={() => setSubTab('history')}
        >
          <History size={15} color={subTab() === 'history' ? '#c084fc' : '#94a3b8'} />
          <span>Historia Iskier</span>
        </button>
      </div>

      <div class="sprint-content-panel">
        <Switch>
          <Match when={subTab() === 'view'}>
            <SprintView projectId={props.projectId} />
          </Match>
          <Match when={subTab() === 'planner'}>
            <SprintPlanner projectId={props.projectId} />
          </Match>
          <Match when={subTab() === 'history'}>
            <SprintHistory projectId={props.projectId} />
          </Match>
        </Switch>
      </div>
    </div>
  );
};

import { type Component, createResource, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Portal } from 'solid-js/web';

interface ProjectContextPanelProps {
  project: any;
  yPos: number;
}

export const ProjectContextPanel: Component<ProjectContextPanelProps> = (props) => {
  const [data] = createResource(() => props.project.id, async (id) => {
    try {
      const [tasks, velocityData] = await Promise.all([
        invoke<any[]>('list_tasks', { projectId: id }),
        invoke<any[]>('get_velocity_data', { projectId: id, limit: 1 })
      ]);
      
      const completedTasks = tasks.filter(t => t.completed_at != null);
      const progress = tasks.length > 0 ? (completedTasks.length / tasks.length) * 100 : 0;
      
      const recentTask = [...completedTasks].sort((a, b) => 
        new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime()
      )[0];
      
      const currentTask = tasks.filter(t => t.completed_at == null)
        .sort((a, b) => b.sort_order - a.sort_order)[0];
      
      return {
        total: tasks.length,
        completed: completedTasks.length,
        progress: progress.toFixed(1),
        recentTask: recentTask?.title || 'Brak',
        currentTask: currentTask?.title || 'Brak',
        velocity: velocityData.length > 0 ? velocityData[0].velocity : 0
      };
    } catch (e) {
      console.error(e);
      return null;
    }
  });

  return (
    <Portal>
      <div 
        class="project-context-panel" 
        style={{ top: `${Math.max(16, props.yPos - 60)}px`, left: '72px' }}
      >
        <h4>{props.project.name}</h4>
        <p class="context-desc">{props.project.short_desc || 'Brak opisu.'}</p>
        
        <Show when={!data.loading && data()} fallback={<div class="context-loading">Ładowanie statystyk...</div>}>
          <div class="context-progress">
            <div class="progress-bar-bg">
              <div class="progress-bar-fill" style={{ width: `${data()!.progress}%` }}></div>
            </div>
            <span class="progress-text">{data()!.progress}% ({data()!.completed}/{data()!.total} zadań)</span>
          </div>
          
          <div class="context-tasks">
            <div><span class="indicator current">▸</span> Aktualnie: {data()!.currentTask}</div>
            <div><span class="indicator done">✓</span> Ostatnie: {data()!.recentTask}</div>
          </div>
          
          <div class="context-velocity">
            Prędkość zespołu: {data()!.velocity} pkt/sprint
          </div>
        </Show>
      </div>
    </Portal>
  );
};

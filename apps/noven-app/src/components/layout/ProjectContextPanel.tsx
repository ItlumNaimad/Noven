import { type Component, createResource, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Portal } from 'solid-js/web';
import { Play, CheckCircle2, Zap } from 'lucide-solid';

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
        style={{ top: `${Math.max(16, props.yPos - 60)}px`, left: '76px', overflow: 'hidden' }}
      >
        <Show when={props.project.cover_image}>
          <div
            style={{
              height: '52px',
              margin: '-18px -18px 12px -18px',
              background: props.project.cover_image.startsWith('linear-gradient')
                ? props.project.cover_image
                : `url("${props.project.cover_image}") center/cover no-repeat`,
              'border-bottom': '1px solid rgba(255, 255, 255, 0.08)',
            }}
          />
        </Show>
        <h4>{props.project.name}</h4>
        <p class="context-desc">{props.project.short_desc || 'Brak opisu.'}</p>
        
        <Show when={!data.loading && data()} fallback={<div class="context-loading">Ładowanie statystyk...</div>}>
          <div class="context-progress">
            <div class="progress-bar-bg">
              <div class="progress-bar-fill" style={{ width: `${data()!.progress}%` }}></div>
            </div>
            <span class="progress-text">{data()!.progress}% ({data()!.completed}/{data()!.total} atomów)</span>
          </div>
          
          <div class="context-tasks">
            <div>
              <span class="indicator current"><Play size={10} color="#818cf8" fill="#818cf8" /></span>
              <span style={{ color: '#94a3b8', 'font-size': '11px' }}>W toku:</span>
              <span style={{ 'font-weight': 600 }}>{data()!.currentTask}</span>
            </div>
            <div>
              <span class="indicator done"><CheckCircle2 size={12} color="#34d399" /></span>
              <span style={{ color: '#94a3b8', 'font-size': '11px' }}>Ostatni:</span>
              <span>{data()!.recentTask}</span>
            </div>
          </div>
          
          <div class="context-velocity">
            <Zap size={13} color="#f59e0b" />
            <span>Prędkość: <strong style={{ color: '#ffffff' }}>{data()!.velocity} SP/sprint</strong></span>
          </div>
        </Show>
      </div>
    </Portal>
  );
};

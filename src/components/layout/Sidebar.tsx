import { type Component, For, createSignal, Show } from 'solid-js';
import { ProjectContextPanel } from './ProjectContextPanel';
import '../../styles/sidebar.css';

interface SidebarProps {
  projects: any[];
  activeProjectId: string | null;
  onProjectSelect: (id: string) => void;
  onAddProject: () => void;
}

export const Sidebar: Component<SidebarProps> = (props) => {
  const [hoveredProject, setHoveredProject] = createSignal<any | null>(null);
  const [hoverY, setHoverY] = createSignal(0);

  const handleMouseEnter = (e: MouseEvent, project: any) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setHoverY(rect.top);
    setHoveredProject(project);
  };

  return (
    <nav class="sidebar">
      <div class="sidebar-logo" onClick={() => props.onProjectSelect('')}>Nv</div>
      
      <div class="project-list">
        <For each={props.projects}>
          {(project) => (
            <div 
              class={`sidebar-icon ${props.activeProjectId === project.id ? 'active' : ''}`}
              onClick={() => props.onProjectSelect(project.id)}
              onMouseEnter={(e) => handleMouseEnter(e, project)}
              onMouseLeave={() => setHoveredProject(null)}
            >
              {project.name.substring(0, 2).toUpperCase()}
            </div>
          )}
        </For>
      </div>
      
      <div class="sidebar-bottom">
        <div class="sidebar-divider"></div>
        <div class="sidebar-icon" onClick={props.onAddProject} title="Nowy Projekt">+</div>
        <div class="sidebar-icon" title="Ustawienia">⚙</div>
      </div>

      <Show when={hoveredProject()}>
        <ProjectContextPanel project={hoveredProject()} yPos={hoverY()} />
      </Show>
    </nav>
  );
};

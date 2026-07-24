import { Component, For } from 'solid-js';
import '../../styles/sidebar.css';

interface SidebarProps {
  projects: any[];
  activeProjectId: string | null;
  onProjectSelect: (id: string) => void;
  onAddProject: () => void;
}

export const Sidebar: Component<SidebarProps> = (props) => {
  return (
    <nav class="sidebar">
      <div class="sidebar-logo" onClick={() => props.onProjectSelect('')}>Nv</div>
      
      <div class="project-list">
        <For each={props.projects}>
          {(project) => (
            <div 
              class={`sidebar-icon ${props.activeProjectId === project.id ? 'active' : ''}`}
              onClick={() => props.onProjectSelect(project.id)}
              title={project.name}
            >
              {project.name.substring(0, 2).toUpperCase()}
            </div>
          )}
        </For>
      </div>
      
      <div class="sidebar-bottom">
        <div class="sidebar-divider"></div>
        <div class="sidebar-icon" onClick={props.onAddProject} title="Add Project">+</div>
        <div class="sidebar-icon" title="Settings">⚙</div>
      </div>
    </nav>
  );
};

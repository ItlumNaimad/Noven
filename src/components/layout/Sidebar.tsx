import { type Component, For, createSignal, Show } from 'solid-js';
import { Bot, Users, Plus, Settings, BookOpen, Sun } from 'lucide-solid';
import { ProjectContextPanel } from './ProjectContextPanel';
import '../../styles/sidebar.css';

interface SidebarProps {
  projects: any[];
  activeProjectId: string | null;
  activeMainView?: 'home' | 'cockpit';
  onOpenCockpit?: () => void;
  onOpenHome?: () => void;
  onProjectSelect: (id: string) => void;
  onAddProject: () => void;
  onOpenSettings?: () => void;
  onOpenTeam?: () => void;
  onOpenNovus?: () => void;
  onOpenNovenLite?: () => void;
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
      <div class="sidebar-logo" onClick={() => { if (props.onOpenHome) props.onOpenHome(); else props.onProjectSelect(''); }} title="Noven Home (Ekran Startowy)">Nv</div>
      
      <div 
        class={`sidebar-icon ${!props.activeProjectId && props.activeMainView === 'cockpit' ? 'active' : ''}`}
        onClick={() => { if (props.onOpenCockpit) props.onOpenCockpit(); }}
        title="Mój Dzień & Plan Tygodnia (Kokpit)"
        style={{ "margin-bottom": "8px" }}
      >
        <Sun size={19} color={!props.activeProjectId && props.activeMainView === 'cockpit' ? '#ffffff' : '#f59e0b'} />
      </div>

      <div class="sidebar-divider" style={{ "margin-bottom": "12px" }}></div>
      
      <div class="project-list">
        <For each={props.projects}>
          {(project) => (
            <div 
              class={`sidebar-icon ${props.activeProjectId === project.id ? 'active' : ''}`}
              onClick={() => props.onProjectSelect(project.id)}
              onMouseEnter={(e) => handleMouseEnter(e, project)}
              onMouseLeave={() => setHoveredProject(null)}
              title={project.name}
            >
              {project.name.substring(0, 2).toUpperCase()}
            </div>
          )}
        </For>
        <div class="sidebar-icon add-project-icon" onClick={props.onAddProject} title="Nowy Projekt (Ctrl+N)" style={{ 'border-style': 'dashed' }}>
          <Plus size={18} />
        </div>
      </div>
      
      <div class="sidebar-bottom">
        <div class="sidebar-divider"></div>
        <div class="sidebar-icon" onClick={props.onOpenNovus} title="Agent Novus AI (Ctrl+Shift+A)">
          <Bot size={18} />
        </div>
        <div class="sidebar-icon" onClick={props.onOpenNovenLite} title="Noven Lite Reader/Editor (Ctrl+Shift+L)">
          <BookOpen size={18} />
        </div>
        <div class="sidebar-icon" onClick={props.onOpenTeam} title="Zarządzanie Zespołem">
          <Users size={18} />
        </div>
        <div class="sidebar-icon" onClick={props.onOpenSettings} title="Ustawienia (Ctrl+,)">
          <Settings size={18} />
        </div>
      </div>

      <Show when={hoveredProject()}>
        <ProjectContextPanel project={hoveredProject()} yPos={hoverY()} />
      </Show>
    </nav>
  );
};

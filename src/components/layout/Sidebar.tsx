import { type Component, For, createSignal, Show } from 'solid-js';
import { Bot, Users, Plus, Settings, BookOpen, Sun, Zap } from 'lucide-solid';
import { ProjectContextPanel } from './ProjectContextPanel';
import '../../styles/sidebar.css';

interface SidebarProps {
  projects: any[];
  activeProjectId: string | null;
  activeMainView?: 'home' | 'cockpit';
  onOpenCockpit?: () => void;
  onOpenHome?: () => void;
  onOpenQuickTask?: () => void;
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
      <button
        type="button"
        class="sidebar-logo"
        onClick={() => {
          if (props.onOpenHome) props.onOpenHome();
          else props.onProjectSelect('');
        }}
        title="Ekran Główny (Bento Workspace)"
        aria-label="Ekran Główny (Bento Workspace)"
      >
        Nv
      </button>

      <button
        type="button"
        class={`sidebar-icon ${!props.activeProjectId && props.activeMainView === 'cockpit' ? 'active' : ''}`}
        onClick={() => {
          if (props.onOpenCockpit) props.onOpenCockpit();
        }}
        title="Mój Dzień & Plan Tygodnia (Kokpit)"
        aria-label="Mój Dzień & Plan Tygodnia (Kokpit)"
        style={{ 'margin-bottom': '8px' }}
      >
        <Sun size={19} color={!props.activeProjectId && props.activeMainView === 'cockpit' ? '#ffffff' : '#f59e0b'} />
      </button>

      <button
        type="button"
        class="sidebar-icon"
        onClick={() => props.onOpenQuickTask?.()}
        title="+ Atom — Szybkie Nowe Zadanie (Ctrl+Shift+N)"
        aria-label="+ Atom — Szybkie Nowe Zadanie"
        style={{ 'margin-bottom': '4px' }}
      >
        <Zap size={18} color="var(--accent)" />
      </button>

      <div class="sidebar-divider" style={{ 'margin-bottom': '12px' }}></div>

      <div class="project-list">
        <For each={props.projects}>
          {(project) => (
            <button
              type="button"
              class={`sidebar-icon ${props.activeProjectId === project.id ? 'active' : ''}`}
              onClick={() => props.onProjectSelect(project.id)}
              onMouseEnter={(e) => handleMouseEnter(e, project)}
              onMouseLeave={() => setHoveredProject(null)}
              title={project.name}
              aria-label={`Projekt: ${project.name}`}
            >
              {project.name.substring(0, 2).toUpperCase()}
            </button>
          )}
        </For>
        <button
          type="button"
          class="sidebar-icon add-project-icon"
          onClick={props.onAddProject}
          title="Nowy Projekt (Ctrl+N)"
          aria-label="Nowy Projekt"
          style={{ 'border-style': 'dashed' }}
        >
          <Plus size={18} />
        </button>
      </div>

      <div class="sidebar-bottom">
        <div class="sidebar-divider"></div>
        <button
          type="button"
          class="sidebar-icon"
          onClick={props.onOpenNovus}
          title="Agent Novus AI (Ctrl+Shift+A)"
          aria-label="Agent Novus AI"
        >
          <Bot size={18} />
        </button>
        <button
          type="button"
          class="sidebar-icon"
          onClick={props.onOpenNovenLite}
          title="Noven Lite Reader/Editor (Ctrl+Shift+L)"
          aria-label="Noven Lite Reader/Editor"
        >
          <BookOpen size={18} />
        </button>
        <button
          type="button"
          class="sidebar-icon"
          onClick={props.onOpenTeam}
          title="Zarządzanie Zespołem"
          aria-label="Zarządzanie Zespołem"
        >
          <Users size={18} />
        </button>
        <button
          type="button"
          class="sidebar-icon"
          onClick={props.onOpenSettings}
          title="Ustawienia (Ctrl+,)"
          aria-label="Ustawienia"
        >
          <Settings size={18} />
        </button>
      </div>

      <Show when={hoveredProject()}>
        <ProjectContextPanel project={hoveredProject()} yPos={hoverY()} />
      </Show>
    </nav>
  );
};

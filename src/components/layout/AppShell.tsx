import { type Component, createSignal, onMount, Switch, Match } from 'solid-js';
import { Sidebar } from './Sidebar';
import { HomeScreen } from './HomeScreen';
import { KanbanBoard } from '../kanban/KanbanBoard';
import { ChartDashboard } from '../charts/ChartDashboard';
import { SprintDashboard } from '../sprint/SprintDashboard';
import { CreateProjectModal } from '../project/CreateProjectModal';
import { TabBar } from './TabBar';
import { NotesDashboard } from '../notes/NotesDashboard';
import { invoke } from '@tauri-apps/api/core';
import '../../styles/layout.css';

export const AppShell: Component = () => {
  const [projects, setProjects] = createSignal<any[]>([]);
  const [activeProjectId, setActiveProjectId] = createSignal<string | null>(null);
  const [activeTab, setActiveTab] = createSignal('kanban');
  const [isCreateModalOpen, setIsCreateModalOpen] = createSignal(false);

  const fetchProjects = async () => {
    try {
      const fetchedProjects = await invoke<any[]>('list_projects');
      setProjects(fetchedProjects);
    } catch (e) {
      console.error('Failed to fetch projects:', e);
      setProjects([
        { id: 'mock-1', name: 'Mock Project', short_desc: 'Browser fallback' }
      ]);
    }
  };

  onMount(() => {
    fetchProjects();
  });

  const handleAddProject = () => {
    setIsCreateModalOpen(true);
  };

  return (
    <div class="app-shell">
      <Sidebar 
        projects={projects()} 
        activeProjectId={activeProjectId()} 
        onProjectSelect={(id) => setActiveProjectId(id ? id : null)}
        onAddProject={handleAddProject}
      />
      
      <main class="main-area">
        {activeProjectId() ? (
          <>
            <TabBar activeTab={activeTab()} onTabChange={setActiveTab} />
            <div class="content-area">
              <Switch>
                <Match when={activeTab() === 'kanban'}>
                  <KanbanBoard projectId={activeProjectId()!} />
                </Match>
                <Match when={activeTab() === 'sprints'}>
                  <SprintDashboard projectId={activeProjectId()!} />
                </Match>
                <Match when={activeTab() === 'charts'}>
                  <ChartDashboard projectId={activeProjectId()!} />
                </Match>
                <Match when={activeTab() === 'notes'}>
                  <NotesDashboard projectId={activeProjectId()!} />
                </Match>
              </Switch>
            </div>
          </>
        ) : (
          <div class="content-area">
            <HomeScreen onNewProject={handleAddProject} />
          </div>
        )}
      </main>

      <CreateProjectModal 
        isOpen={isCreateModalOpen()} 
        onClose={() => setIsCreateModalOpen(false)} 
        onSuccess={() => fetchProjects()} 
      />
    </div>
  );
};


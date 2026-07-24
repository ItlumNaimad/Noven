import { Component, createSignal, onMount } from 'solid-js';
import { Sidebar } from './Sidebar';
import { HomeScreen } from './HomeScreen';
import { KanbanBoard } from '../kanban/KanbanBoard';
import { invoke } from '@tauri-apps/api/core';
import '../../styles/layout.css';

export const AppShell: Component = () => {
  const [projects, setProjects] = createSignal<any[]>([]);
  const [activeProjectId, setActiveProjectId] = createSignal<string | null>(null);

  const fetchProjects = async () => {
    try {
      const fetchedProjects = await invoke<any[]>('list_projects');
      setProjects(fetchedProjects);
    } catch (e) {
      console.error('Failed to fetch projects:', e);
    }
  };

  onMount(() => {
    fetchProjects();
  });

  const handleAddProject = async () => {
    try {
      const name = prompt('Project Name:');
      if (!name) return;
      
      await invoke('create_project', { name, shortDesc: '' });
      await fetchProjects();
    } catch (e) {
      console.error('Failed to create project:', e);
    }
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
        <div class="content-area">
          {activeProjectId() ? (
            <KanbanBoard projectId={activeProjectId()!} />
          ) : (
            <HomeScreen onNewProject={handleAddProject} />
          )}
        </div>
      </main>
    </div>
  );
};


import { type Component, createSignal, onMount, onCleanup, Switch, Match } from 'solid-js';
import { Sidebar } from './Sidebar';
import { HomeScreen } from './HomeScreen';
import { DailyCockpit } from '../cockpit/DailyCockpit';
import { ProjectCalendarView } from '../cockpit/ProjectCalendarView';
import { KanbanBoard } from '../kanban/KanbanBoard';
import { TaskTableView } from '../dashboard/TaskTableView';
import { TimelineView } from '../timeline/TimelineView';
import { ChartDashboard } from '../charts/ChartDashboard';
import { SprintDashboard } from '../sprint/SprintDashboard';
import { CreateProjectModal } from '../project/CreateProjectModal';
import { EditProjectModal } from '../project/EditProjectModal';
import { TeamModal } from '../team/TeamModal';
import { NovusDashboard } from '../novus/NovusDashboard';
import { TabBar } from './TabBar';
import { NotesDashboard } from '../notes/NotesDashboard';
import { GraphView } from '../graph/GraphView';
import { StatusBar } from './StatusBar';
import { CommandPalette } from '../common/CommandPalette';
import { SettingsModal } from '../settings/SettingsModal';
import { NvtGuideModal } from '../notes/NvtGuideModal';
import { QuickTaskModal } from '../kanban/QuickTaskModal';
import { NovenLiteModal } from '../novenlite/NovenLiteModal';
import { ShortcutSettingsModal } from '../common/ShortcutSettingsModal';
import { CustomSlashCommandsModal } from '../notes/CustomSlashCommandsModal';
import { ToastContainer } from '../common/ToastContainer';
import { ConfirmModal } from '../common/ConfirmModal';
import { themeManager } from '../../services/themeManager';
import { toastStore } from '../../services/toastStore';
import { matchesShortcut } from '../../stores/shortcutStore';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { type Project } from '../../types/kanban';
import '../../styles/layout.css';

export const AppShell: Component = () => {
  const [projects, setProjects] = createSignal<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = createSignal<string | null>(null);
  const [activeMainView, setActiveMainView] = createSignal<'home' | 'cockpit'>('cockpit');
  const [activeTab, setActiveTab] = createSignal('kanban');
  const [taskSubView, setTaskSubView] = createSignal<'kanban' | 'table' | 'timeline'>('kanban');
  const [isGlobalNovus, setIsGlobalNovus] = createSignal(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = createSignal(false);
  const [isSettingsOpen, setIsSettingsOpen] = createSignal(false);
  const [isNvtGuideOpen, setIsNvtGuideOpen] = createSignal(false);
  const [isTeamModalOpen, setIsTeamModalOpen] = createSignal(false);
  const [isNovenLiteOpen, setIsNovenLiteOpen] = createSignal(false);
  const [isCheckingStartupFile, setIsCheckingStartupFile] = createSignal(true);
  const [isStandaloneLiteMode, setIsStandaloneLiteMode] = createSignal(false);
  const [startupExternalFile, setStartupExternalFile] = createSignal<{
    path: string;
    fileName: string;
    title: string;
    extension: string;
    content: string;
  } | null>(null);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = createSignal(false);
  const [isQuickTaskOpen, setIsQuickTaskOpen] = createSignal(false);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = createSignal(false);
  const [isSlashCommandsModalOpen, setIsSlashCommandsModalOpen] = createSignal(false);
  const [editingProject, setEditingProject] = createSignal<Project | null>(null);
  const [selectedNoteId, setSelectedNoteId] = createSignal<string | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = createSignal(false);
  let workspaceInitialized = false;

  const selectProject = (id: string | null) => {
    setIsGlobalNovus(false);
    setSelectedNoteId(null);
    setActiveProjectId(id);
  };

  const navigateProjectTab = (tab: string) => {
    if (['kanban', 'table', 'timeline'].includes(tab)) {
      setTaskSubView(tab as 'kanban' | 'table' | 'timeline');
    }
    setActiveTab(tab);
  };

  const fetchProjects = async () => {
    try {
      const fetchedProjects = await invoke<Project[]>('list_projects');
      setProjects(fetchedProjects || []);
    } catch (e) {
      console.error('Failed to fetch projects:', e);
      setProjects([]);
      toastStore.error('Nie udało się pobrać listy projektów');
    }
  };

  const initFullWorkspace = () => {
    if (workspaceInitialized) return;
    workspaceInitialized = true;
    invoke<any>('get_app_settings')
      .then((s) => {
        if (s?.general && s.general.start_with_cockpit === false) {
          setActiveMainView('home');
        }
      })
      .catch(() => {});
    void fetchProjects();
  };

  const exitStandaloneToFullNoven = () => {
    setIsStandaloneLiteMode(false);
    setIsNovenLiteOpen(false);
    initFullWorkspace();
  };

  const handleGlobalKeyDown = (e: KeyboardEvent) => {
    if (isStandaloneLiteMode()) {
      return;
    }
    if (matchesShortcut(e, 'open_command_palette')) {
      e.preventDefault();
      setIsCommandPaletteOpen((prev) => !prev);
      return;
    }

    if (matchesShortcut(e, 'open_settings')) {
      e.preventDefault();
      setIsSettingsOpen((prev) => !prev);
      return;
    }

    if (matchesShortcut(e, 'open_novus')) {
      e.preventDefault();
      if (activeProjectId()) {
        setActiveTab('novus');
      } else {
        setIsGlobalNovus(true);
      }
      return;
    }

    if (matchesShortcut(e, 'open_noven_lite')) {
      e.preventDefault();
      setIsNovenLiteOpen((prev) => !prev);
      return;
    }

    if (matchesShortcut(e, 'open_quick_task')) {
      e.preventDefault();
      setIsQuickTaskOpen(true);
      return;
    }

    if (matchesShortcut(e, 'new_project')) {
      e.preventDefault();
      setIsCreateModalOpen(true);
      return;
    }

    if (matchesShortcut(e, 'toggle_sidebar')) {
      e.preventDefault();
      setIsSidebarCollapsed((prev) => !prev);
      return;
    }

    if (matchesShortcut(e, 'nav_home')) {
      e.preventDefault();
      selectProject(null);
      setActiveMainView('home');
      return;
    }

    // Nawigacja widoków wewnątrz aktywnego projektu
    if (activeProjectId()) {
      if (matchesShortcut(e, 'nav_kanban')) {
        e.preventDefault();
        setActiveTab(taskSubView());
        return;
      }
      if (matchesShortcut(e, 'nav_sprints')) {
        e.preventDefault();
        setActiveTab('sprints');
        return;
      }
      if (matchesShortcut(e, 'nav_notes')) {
        e.preventDefault();
        setActiveTab('notes');
        return;
      }
      if (matchesShortcut(e, 'nav_charts')) {
        e.preventDefault();
        setActiveTab('charts');
        return;
      }
      if (matchesShortcut(e, 'nav_graph')) {
        e.preventDefault();
        setActiveTab('graph');
        return;
      }
      if (matchesShortcut(e, 'nav_table')) {
        e.preventDefault();
        navigateProjectTab('table');
        return;
      }
    }
  };

  onMount(() => {
    themeManager.initTheme();
    invoke<{
      path: string;
      fileName: string;
      title: string;
      extension: string;
      content: string;
    } | null>('get_startup_external_file')
      .then((extFile) => {
        if (extFile) {
          setStartupExternalFile(extFile);
          setIsStandaloneLiteMode(true);
          setIsNovenLiteOpen(true);
          setIsCheckingStartupFile(false);
        } else {
          setIsCheckingStartupFile(false);
          initFullWorkspace();
        }
      })
      .catch(() => {
        setIsCheckingStartupFile(false);
        initFullWorkspace();
      });
    window.addEventListener('keydown', handleGlobalKeyDown);

    const vaultPromise = listen('vault-changed', (event: { payload?: { projectId?: string; tasksSynced?: number; notesSynced?: number } }) => {
      const payload = event.payload;
      if (payload?.projectId === activeProjectId()) {
        toastStore.info(`Zaktualizowano projekt w tle z plików dysku (${payload.tasksSynced || 0} zadań, ${payload.notesSynced || 0} notatek)`);
        fetchProjects();
      }
    });

    onCleanup(() => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      vaultPromise.then((u) => u()).catch(() => {});
    });
  });

  const handleAddProject = () => {
    setIsCreateModalOpen(true);
  };

  const activeProject = () => projects().find((p) => p.id === activeProjectId());

  return (
    <Switch
      fallback={
        <div class="app-shell">
          {!isSidebarCollapsed() && (
            <Sidebar 
              projects={projects()} 
              activeProjectId={activeProjectId()} 
              activeMainView={activeMainView()}
              onOpenHome={() => {
                selectProject(null);
                setActiveMainView('home');
              }}
              onOpenCockpit={() => {
                selectProject(null);
                setActiveMainView('cockpit');
              }}
              onProjectSelect={(id) => {
                selectProject(id ? id : null);
              }}
              onAddProject={handleAddProject}
              onOpenSettings={() => setIsSettingsOpen(true)}
              onOpenTeam={() => setIsTeamModalOpen(true)}
              onOpenNovenLite={() => setIsNovenLiteOpen(true)}
              onOpenNovus={() => {
                if (activeProjectId()) {
                  setActiveTab('novus');
                } else {
                  setIsGlobalNovus(true);
                }
              }}
            />
          )}
      
      <main class="main-area">
        {activeProjectId() ? (
          <>
            <TabBar
              activeTab={activeTab()}
              taskSubView={taskSubView()}
              activeProject={activeProject()}
              onTabChange={(tab) => {
                if (tab === 'tasks') {
                  setActiveTab(taskSubView());
                } else {
                  setActiveTab(tab);
                  if (['kanban', 'table', 'timeline'].includes(tab)) {
                    setTaskSubView(tab as any);
                  }
                }
              }}
              onTaskSubViewChange={(sub) => {
                setTaskSubView(sub);
                setActiveTab(sub);
              }}
              onOpenSettings={() => setIsSettingsOpen(true)}
              onOpenNvtGuide={() => setIsNvtGuideOpen(true)}
              onNewProject={handleAddProject}
            />
            <div class="content-area">
              <Switch>
                <Match when={activeTab() === 'kanban'}>
                  <KanbanBoard projectId={activeProjectId()!} projectName={activeProject()?.name} />
                </Match>
                <Match when={activeTab() === 'table'}>
                  <TaskTableView projectId={activeProjectId()!} />
                </Match>
                <Match when={activeTab() === 'timeline'}>
                  <TimelineView projectId={activeProjectId()!} />
                </Match>
                <Match when={activeTab() === 'sprints'}>
                  <SprintDashboard projectId={activeProjectId()!} />
                </Match>
                <Match when={activeTab() === 'calendar'}>
                  <ProjectCalendarView
                    projectId={activeProjectId()!}
                    project={activeProject()}
                    projects={projects()}
                    onProjectsChange={() => fetchProjects()}
                  />
                </Match>
                <Match when={activeTab() === 'charts'}>
                  <ChartDashboard projectId={activeProjectId()!} />
                </Match>
                <Match when={activeTab() === 'notes'}>
                  <NotesDashboard 
                    projectId={activeProjectId()!} 
                    selectedNoteId={selectedNoteId()}
                    onSelectNote={setSelectedNoteId}
                  />
                </Match>
                <Match when={activeTab() === 'graph'}>
                  <GraphView
                    projectId={activeProjectId()!}
                    onOpenNote={(noteId) => {
                      setSelectedNoteId(noteId);
                      setActiveTab('notes');
                    }}
                  />
                </Match>
                <Match when={activeTab() === 'novus'}>
                  <NovusDashboard
                    projectId={activeProjectId()!}
                    projects={projects()}
                    onOpenNote={(noteId, noteProjId) => {
                      if (noteProjId && noteProjId !== activeProjectId()) {
                        selectProject(noteProjId);
                      }
                      setSelectedNoteId(noteId);
                      setActiveTab('notes');
                    }}
                    onCreateProject={handleAddProject}
                    onSelectProject={(id) => {
                      selectProject(id);
                    }}
                  />
                </Match>
              </Switch>
            </div>
            <StatusBar
              activeProjectName={activeProject()?.name}
              onNavigateToSprints={() => setActiveTab('sprints')}
            />
          </>
        ) : isGlobalNovus() ? (
          <div class="content-area">
            <NovusDashboard
              projects={projects()}
              onOpenNote={(noteId, noteProjId) => {
                const targetProj = noteProjId || projects()[0]?.id;
                if (!targetProj) {
                  toastStore.info('Brak projektu docelowego do otwarcia notatki');
                  return;
                }
                selectProject(targetProj);
                setSelectedNoteId(noteId);
                setActiveTab('notes');
              }}
              onCreateProject={handleAddProject}
              onSelectProject={(id) => {
                selectProject(id);
              }}
            />
          </div>
        ) : activeMainView() === 'cockpit' ? (
          <div class="content-area">
            <DailyCockpit
              onSelectProject={(id) => {
                selectProject(id);
              }}
              onOpenQuickTask={() => setIsQuickTaskOpen(true)}
            />
          </div>
        ) : (
          <div class="content-area">
            <HomeScreen
              projects={projects()}
              onNewProject={handleAddProject}
              onSelectProject={(id) => {
                selectProject(id);
              }}
              onOpenTab={(projectId, tab) => {
                selectProject(projectId);
                navigateProjectTab(tab);
              }}
              onOpenNote={(projectId, noteId) => {
                selectProject(projectId);
                setSelectedNoteId(noteId);
                setActiveTab('notes');
              }}
              onQuickTask={() => setIsQuickTaskOpen(true)}
              onEditProject={(p) => setEditingProject(p)}
              onProjectsChange={() => fetchProjects()}
              onOpenSettings={() => setIsSettingsOpen(true)}
              onOpenNvtGuide={() => setIsNvtGuideOpen(true)}
            />
          </div>
        )}
      </main>

      {/* Modale i Nakładki */}
      <CreateProjectModal 
        isOpen={isCreateModalOpen()} 
        onClose={() => setIsCreateModalOpen(false)} 
        onSuccess={() => fetchProjects()} 
      />

      <EditProjectModal
        isOpen={editingProject() != null}
        project={editingProject()}
        onClose={() => setEditingProject(null)}
        onSuccess={() => fetchProjects()}
      />

      <QuickTaskModal
        isOpen={isQuickTaskOpen()}
        projects={projects()}
        activeProjectId={activeProjectId()}
        onClose={() => setIsQuickTaskOpen(false)}
      />

      <SettingsModal
        isOpen={isSettingsOpen()}
        onClose={() => setIsSettingsOpen(false)}
      />

      <NvtGuideModal
        isOpen={isNvtGuideOpen()}
        onClose={() => setIsNvtGuideOpen(false)}
      />

      <TeamModal
        isOpen={isTeamModalOpen()}
        onClose={() => setIsTeamModalOpen(false)}
      />

      <NovenLiteModal
        isOpen={isNovenLiteOpen()}
        onClose={() => setIsNovenLiteOpen(false)}
        initialTitle={startupExternalFile()?.title}
        initialContent={startupExternalFile()?.content}
        initialFilePath={startupExternalFile()?.path}
        initialExtension={startupExternalFile()?.extension}
        projectId={activeProjectId() || undefined}
      />

      <CommandPalette
        isOpen={isCommandPaletteOpen()}
        projects={projects()}
        activeProjectId={activeProjectId()}
        onClose={() => setIsCommandPaletteOpen(false)}
        onSelectProject={(id) => selectProject(id)}
        onNavigateTab={(tab) => {
          if (tab === 'novus' && !activeProjectId()) {
            setIsGlobalNovus(true);
            return;
          }
          if (!activeProjectId()) {
            toastStore.info('Wybierz najpierw projekt, aby otworzyć ten widok');
            return;
          }
          navigateProjectTab(tab);
        }}
        onSelectNote={(noteId) => {
          if (activeProjectId()) {
            setSelectedNoteId(noteId);
            setActiveTab('notes');
          }
        }}
        onOpenCockpit={() => {
          selectProject(null);
          setActiveMainView('cockpit');
        }}
        onOpenHome={() => {
          selectProject(null);
          setActiveMainView('home');
        }}
        onOpenNewProject={() => setIsCreateModalOpen(true)}
        onOpenQuickTask={() => setIsQuickTaskOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenNvtGuide={() => setIsNvtGuideOpen(true)}
        onOpenNovenLite={() => setIsNovenLiteOpen(true)}
        onOpenShortcuts={() => setIsShortcutsModalOpen(true)}
        onOpenSlashCommands={() => setIsSlashCommandsModalOpen(true)}
      />

          {/* Modal konfiguracji skrótów klawiszowych */}
          <ShortcutSettingsModal
            isOpen={isShortcutsModalOpen()}
            onClose={() => setIsShortcutsModalOpen(false)}
          />

          {/* Modal konfiguracji komend slash (/) */}
          <CustomSlashCommandsModal
            isOpen={isSlashCommandsModalOpen()}
            onClose={() => setIsSlashCommandsModalOpen(false)}
          />

          {/* Kontener powiadomień Toast */}
          <ToastContainer />
          <ConfirmModal />
        </div>
      }
    >
      <Match when={isCheckingStartupFile()}>
        <div
          class="app-shell noven-lite-standalone-shell"
          style={{ width: '100vw', height: '100vh', background: '#0d0d12' }}
        />
      </Match>
      <Match when={isStandaloneLiteMode()}>
        <div
          class="app-shell noven-lite-standalone-shell"
          style={{ width: '100vw', height: '100vh', background: '#0d0d12', overflow: 'hidden' }}
        >
          <NovenLiteModal
            isOpen={true}
            standalone={true}
            onClose={exitStandaloneToFullNoven}
            onOpenFullNoven={exitStandaloneToFullNoven}
            initialTitle={startupExternalFile()?.title}
            initialContent={startupExternalFile()?.content}
            initialFilePath={startupExternalFile()?.path}
            initialExtension={startupExternalFile()?.extension}
            projectId={activeProjectId() || undefined}
          />
          <ToastContainer />
          <ConfirmModal />
        </div>
      </Match>
    </Switch>
  );
};

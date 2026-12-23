import { type Component, createSignal, createEffect, onMount, onCleanup, Switch, Match, Show, For } from 'solid-js';
import { Sidebar } from './Sidebar';
import { HomeScreen } from './HomeScreen';
import { DailyCockpit } from '../cockpit/DailyCockpit';
import { ProjectCalendarView } from '../cockpit/ProjectCalendarView';
import { KanbanBoard } from '../kanban/KanbanBoard';
import { TaskModal } from '../kanban/TaskModal';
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
import {
  reportActiveUiContext,
  toAiActivityBanner,
  type AiActivityBanner,
  type NovenEventEnvelope,
} from '../../services/activeContextService';
import { matchesShortcut } from '../../stores/shortcutStore';
import { isPomodoroRunning, startPomodoro, pausePomodoro } from '../../stores/timerStore';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { type Project, type Task, type Note, type KanbanColumn } from '../../types/kanban';
import { type AppSettings } from '../../types/settings';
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
  const [inspectedTask, setInspectedTask] = createSignal<Task | null>(null);
  const [, setInspectedTaskColumns] = createSignal<KanbanColumn[]>([]);
  const [taskRefreshTick, setTaskRefreshTick] = createSignal(0);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = createSignal(false);
  const [aiActivity, setAiActivity] = createSignal<AiActivityBanner | null>(null);
  let aiActivityTimer: number | undefined;
  const [kanbanSettings, setKanbanSettings] = createSignal<{
    card_size: 'compact' | 'normal' | 'detailed';
    show_description: boolean;
  }>({
    card_size: 'normal',
    show_description: true,
  });
  let workspaceInitialized = false;

  const selectProject = (id: string | null) => {
    setIsGlobalNovus(false);
    setSelectedNoteId(null);
    setActiveProjectId(id);
    if (id) {
      localStorage.setItem('noven_last_project_id', id);
    }
  };

  const applyLoadedSettings = (s: AppSettings | null | undefined) => {
    if (!s) return;
    if (s.appearance) {
      themeManager.applyAppearance(s.appearance);
    }
    if (s.kanban) {
      const size = s.kanban.card_size;
      const validSize: 'compact' | 'normal' | 'detailed' =
        size === 'compact' || size === 'normal' || size === 'detailed' ? size : 'normal';
      setKanbanSettings({
        card_size: validSize,
        show_description: s.kanban.show_description !== false,
      });
    }
  };

  const refreshAppSettings = async (): Promise<AppSettings | null> => {
    try {
      const s = await invoke<AppSettings>('get_app_settings');
      applyLoadedSettings(s);
      return s;
    } catch {
      return null;
    }
  };

  const navigateProjectTab = (tab: string) => {
    if (['kanban', 'table', 'timeline'].includes(tab)) {
      setTaskSubView(tab as 'kanban' | 'table' | 'timeline');
    }
    setActiveTab(tab);
  };

  const fetchProjects = async (): Promise<Project[]> => {
    try {
      const fetchedProjects = await invoke<Project[]>('list_projects');
      const list = fetchedProjects || [];
      setProjects(list);
      return list;
    } catch (e) {
      console.error('Failed to fetch projects:', e);
      setProjects([]);
      toastStore.error('Nie udało się pobrać listy projektów');
      return [];
    }
  };

  const initFullWorkspace = () => {
    if (workspaceInitialized) return;
    workspaceInitialized = true;
    void (async () => {
      const [settingsRes, projectsRes] = await Promise.allSettled([
        refreshAppSettings(),
        fetchProjects(),
      ]);
      const s = settingsRes.status === 'fulfilled' ? settingsRes.value : null;
      const loadedProjects = projectsRes.status === 'fulfilled' ? projectsRes.value : projects();

      if (s?.general && s.general.start_with_cockpit === false) {
        setActiveMainView('home');
        if (s.general.start_with_last_project && !activeProjectId()) {
          const lastProjectId = localStorage.getItem('noven_last_project_id');
          if (lastProjectId && loadedProjects.some((p) => p.id === lastProjectId)) {
            selectProject(lastProjectId);
          }
        }
      }
    })();
  };

  const exitStandaloneToFullNoven = () => {
    setIsStandaloneLiteMode(false);
    setIsNovenLiteOpen(false);
    initFullWorkspace();
  };

  const openInspectTask = async (task: Task) => {
    setInspectedTask(task);
    if (task.project_id) {
      try {
        const cols = await invoke<KanbanColumn[]>('list_columns', { projectId: task.project_id });
        setInspectedTaskColumns(cols || []);
      } catch {
        setInspectedTaskColumns([]);
      }
    } else {
      setInspectedTaskColumns([]);
    }
  };

  const handleSaveInspectedTask = async (updatedTask: Task) => {
    try {
      await invoke('update_task', { task: updatedTask });
      setInspectedTask(null);
      setTaskRefreshTick((n) => n + 1);
      void fetchProjects();
      toastStore.success('Zaktualizowano atom zadania');
    } catch (e) {
      console.error('Failed to update task', e);
      toastStore.error('Błąd aktualizacji zadania');
    }
  };

  const handleCreateNoteFromPalette = async () => {
    const targetProjectId = activeProjectId() || projects()[0]?.id;
    if (!targetProjectId) {
      toastStore.info('Utwórz najpierw projekt, aby dodać notatkę');
      setIsCreateModalOpen(true);
      return;
    }
    try {
      const newNote = await invoke<Note>('create_note', {
        projectId: targetProjectId,
        title: 'Nowa Notatka',
        content: '# Nowa Notatka\n\n',
        folder: null,
      });
      selectProject(targetProjectId);
      setSelectedNoteId(newNote.id);
      setActiveTab('notes');
      toastStore.success('Utworzono nową notatkę');
    } catch (e) {
      console.error('Failed to create note:', e);
      toastStore.error('Nie udało się utworzyć notatki');
    }
  };

  const handleGlobalKeyDown = (e: KeyboardEvent) => {
    if (isStandaloneLiteMode()) {
      return;
    }
    if (e.getModifierState?.('AltGraph')) {
      return;
    }
    const target = e.target as HTMLElement | null;
    const isTypingTarget =
      !!target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);
    if (isTypingTarget && !e.ctrlKey && !e.metaKey && !e.altKey) {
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

    if (matchesShortcut(e, 'toggle_pomodoro')) {
      e.preventDefault();
      if (isPomodoroRunning()) {
        pausePomodoro();
        toastStore.info('Pomodoro wstrzymane');
      } else {
        startPomodoro();
        toastStore.success('Pomodoro uruchomione');
      }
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
      if (matchesShortcut(e, 'nav_calendar')) {
        e.preventDefault();
        navigateProjectTab('calendar');
        return;
      }
      if (matchesShortcut(e, 'nav_timeline')) {
        e.preventDefault();
        navigateProjectTab('timeline');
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

    const handleSettingsUpdated = (event: Event) => {
      const custom = event as CustomEvent<AppSettings | undefined>;
      if (custom.detail) {
        applyLoadedSettings(custom.detail);
      } else {
        void refreshAppSettings();
      }
    };
    window.addEventListener('settings-updated', handleSettingsUpdated);

    const vaultPromise = listen('vault-changed', (event: { payload?: { projectId?: string; tasksSynced?: number; notesSynced?: number } }) => {
      const payload = event.payload;
      if (payload?.projectId === activeProjectId()) {
        toastStore.info(`Zaktualizowano projekt w tle z plików dysku (${payload.tasksSynced || 0} zadań, ${payload.notesSynced || 0} notatek)`);
        fetchProjects();
      }
    });

    const themePromise = listen('theme-changed', (event: { payload?: { source?: string; payload?: { theme?: string; accent_color?: string; custom_theme_path?: string } } }) => {
      const ev = event.payload;
      if (!ev || ev.source === 'ui') return;
      const themePayload = ev.payload;
      if (themePayload?.theme) {
        themeManager.applyAppearance({
          theme: themePayload.theme,
          accent_color: themePayload.accent_color,
        });
        toastStore.info(`Zsynchronizowano motyw: ${themePayload.theme}`);
      }
    });

    const novenEventPromise = listen<NovenEventEnvelope>('noven-event', (event) => {
      const banner = toAiActivityBanner(event.payload);
      if (!banner) return;
      setAiActivity(banner);
      if (aiActivityTimer !== undefined) {
        window.clearTimeout(aiActivityTimer);
      }
      aiActivityTimer = window.setTimeout(() => {
        aiActivityTimer = undefined;
        setAiActivity(null);
      }, 4500);
    });

    onCleanup(() => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      window.removeEventListener('settings-updated', handleSettingsUpdated);
      if (aiActivityTimer !== undefined) {
        window.clearTimeout(aiActivityTimer);
      }
      vaultPromise.then((u) => u()).catch(() => {});
      themePromise.then((u) => u()).catch(() => {});
      novenEventPromise.then((u) => u()).catch(() => {});
    });
  });

  const handleAddProject = () => {
    setIsCreateModalOpen(true);
  };

  const activeProject = () => projects().find((p) => p.id === activeProjectId());

  createEffect(() => {
    const pid = activeProjectId();
    const view = pid ? activeTab() : isGlobalNovus() ? 'novus' : activeMainView();
    const noteId = pid && activeTab() === 'notes' ? selectedNoteId() : null;
    const taskId = inspectedTask()?.id ?? null;
    reportActiveUiContext({
      project_id: pid,
      active_view: view,
      active_note_id: noteId,
      active_task_id: taskId,
    });
  });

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
              onOpenQuickTask={() => setIsQuickTaskOpen(true)}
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
              activeProjectName={activeProject()?.name}
              activeProjectColor={activeProject()?.color}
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
                  <For each={[taskRefreshTick()]}>
                    {() => (
                      <KanbanBoard
                        projectId={activeProjectId()!}
                        projectName={activeProject()?.name}
                        cardSize={kanbanSettings().card_size}
                        showDescription={kanbanSettings().show_description}
                        onOpenNote={(noteId) => {
                          setSelectedNoteId(noteId);
                          setActiveTab('notes');
                        }}
                      />
                    )}
                  </For>
                </Match>
                <Match when={activeTab() === 'table'}>
                  <For each={[taskRefreshTick()]}>
                    {() => <TaskTableView projectId={activeProjectId()!} />}
                  </For>
                </Match>
                <Match when={activeTab() === 'timeline'}>
                  <For each={[taskRefreshTick()]}>
                    {() => <TimelineView projectId={activeProjectId()!} />}
                  </For>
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
              aiActivity={aiActivity()}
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
            <For each={[taskRefreshTick()]}>
              {() => (
                <DailyCockpit
                  onSelectProject={(id) => {
                    selectProject(id);
                  }}
                  onOpenQuickTask={() => setIsQuickTaskOpen(true)}
                />
              )}
            </For>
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
        onTaskCreated={() => {
          window.dispatchEvent(new CustomEvent('noven-task-created'));
          setTaskRefreshTick((n) => n + 1);
          void fetchProjects();
        }}
      />

      <Show when={inspectedTask()}>
        {(task) => (
          <TaskModal
            task={task()}
            onClose={() => setInspectedTask(null)}
            onSave={handleSaveInspectedTask}
            onOpenNote={(noteId) => {
              const targetProjectId = task().project_id;
              if (targetProjectId && targetProjectId !== activeProjectId()) {
                selectProject(targetProjectId);
              }
              setSelectedNoteId(noteId);
              setActiveTab('notes');
              setInspectedTask(null);
            }}
          />
        )}
      </Show>

      <SettingsModal
        isOpen={isSettingsOpen()}
        onClose={() => {
          setIsSettingsOpen(false);
          void refreshAppSettings();
        }}
        onSettingsSaved={(saved) => applyLoadedSettings(saved)}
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
        onOpenNote={(projectId, noteId) => {
          selectProject(projectId);
          setSelectedNoteId(noteId);
          setActiveTab('notes');
        }}
        onOpenTask={(projectId, task) => {
          selectProject(projectId);
          navigateProjectTab('kanban');
          void openInspectTask(task);
        }}
        onOpenTeam={() => setIsTeamModalOpen(true)}
        onCreateNote={() => {
          void handleCreateNoteFromPalette();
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

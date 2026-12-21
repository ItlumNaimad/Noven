import { type Component, createSignal, For, Show, onMount, onCleanup } from 'solid-js';
import {
  Atom,
  Kanban,
  Table2,
  CalendarDays,
  Flame,
  Triangle,
  Gem,
  Network,
  Bot,
  BookOpen,
  Settings,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  GitBranch,
  Code2,
} from 'lucide-solid';
import { invoke } from '@tauri-apps/api/core';
import { toastStore } from '../../services/toastStore';
import { getShortcutKey } from '../../stores/shortcutStore';

export interface TabBarProps {
  activeTab: string;
  taskSubView?: 'kanban' | 'table' | 'timeline';
  activeProject?: any;
  activeProjectName?: string;
  activeProjectColor?: string;
  onTabChange: (tab: string) => void;
  onTaskSubViewChange?: (subView: 'kanban' | 'table' | 'timeline') => void;
  onOpenSettings?: () => void;
  onOpenNvtGuide?: () => void;
  onNewProject?: () => void;
}

export const TabBar: Component<TabBarProps> = (props) => {
  const [showLore, setShowLore] = createSignal<boolean>(
    localStorage.getItem('noven_show_lore_subtitles') !== 'false'
  );
  const [isSyncing, setIsSyncing] = createSignal(false);

  onMount(() => {
    const handleLoreChanged = (event: Event) => {
      const custom = event as CustomEvent<boolean | undefined>;
      if (typeof custom.detail === 'boolean') {
        setShowLore(custom.detail);
      } else {
        setShowLore(localStorage.getItem('noven_show_lore_subtitles') !== 'false');
      }
    };
    window.addEventListener('noven-lore-subtitles-changed', handleLoreChanged);
    onCleanup(() => window.removeEventListener('noven-lore-subtitles-changed', handleLoreChanged));
  });

  const toggleLore = () => {
    const next = !showLore();
    setShowLore(next);
    localStorage.setItem('noven_show_lore_subtitles', String(next));
  };

  const handleSyncVault = async () => {
    if (!props.activeProject?.id || !props.activeProject?.project_dir) return;
    setIsSyncing(true);
    try {
      const res = await invoke<any>('sync_project_vault', {
        projectId: props.activeProject.id,
      });
      toastStore.success(`Zsynchronizowano Vault (${res.tasks_synced} zadań, ${res.notes_synced} notatek)`);
    } catch (e: any) {
      console.error(e);
      toastStore.error(`Błąd synchronizacji: ${e}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleOpenExplorer = async () => {
    if (!props.activeProject?.project_dir) return;
    try {
      await invoke('open_folder_in_explorer', { path: props.activeProject.project_dir });
    } catch (e: any) {
      toastStore.error(`Nie udało się otworzyć folderu: ${e}`);
    }
  };

  const handleOpenGitHub = async () => {
    if (!props.activeProject?.project_dir) return;
    try {
      await invoke('open_github_desktop', { path: props.activeProject.project_dir });
      toastStore.info('Otwarto repozytorium w GitHub Desktop');
    } catch (e: any) {
      toastStore.error(`Błąd otwierania GitHub Desktop: ${e}`);
    }
  };

  const handleOpenInIde = async () => {
    if (!props.activeProject?.id) return;
    try {
      await invoke('launch_noven_ide', {
        projectId: props.activeProject.id,
        litePath: null,
      });
      toastStore.info('Uruchamianie Noven IDE dla bieżącego projektu...');
    } catch (e: any) {
      toastStore.error(`${e}`);
    }
  };

  const tabs = [
    { id: 'tasks', label: 'Zadania', lore: 'Atomizacja', icon: Atom, shortcutId: 'nav_kanban', fallbackKey: 'Alt+1' },
    { id: 'sprints', label: 'Sprinty', lore: 'Iskry', icon: Flame, shortcutId: 'nav_sprints', fallbackKey: 'Alt+5' },
    { id: 'calendar', label: 'Kalendarz', lore: 'Chronologia', icon: CalendarDays },
    { id: 'notes', label: 'Notatki', lore: 'Krystalizacja', icon: Gem, shortcutId: 'nav_notes', fallbackKey: 'Alt+2' },
    { id: 'charts', label: 'Analityka', lore: 'Pryzmat', icon: Triangle, shortcutId: 'nav_charts', fallbackKey: 'Alt+3' },
    { id: 'graph', label: 'Graf Wiedzy', lore: 'Powiązania', icon: Network, shortcutId: 'nav_graph', fallbackKey: 'Alt+4' },
    { id: 'novus', label: 'Novus AI', lore: 'Asystent', icon: Bot, shortcutId: 'open_novus', fallbackKey: 'Ctrl+Shift+A' },
  ];

  const currentTaskSubView = () => props.taskSubView || 'kanban';
  const projectName = () => props.activeProjectName ?? props.activeProject?.name;
  const projectColor = () => props.activeProjectColor ?? props.activeProject?.color ?? 'var(--accent)';
  const activeSub = () => (props.activeTab === 'tasks' ? currentTaskSubView() : props.activeTab);

  return (
    <div class="tab-bar">
      <Show when={projectName()}>
        <div class="tab-project-pill" title={`Aktywny projekt: ${projectName()}`}>
          <span
            style={{
              width: '8px',
              height: '8px',
              'border-radius': '50%',
              background: projectColor(),
              'box-shadow': `0 0 8px ${projectColor()}`,
              'flex-shrink': '0',
            }}
          />
          <span>{projectName()}</span>
        </div>
      </Show>

      {/* Grupa Głównych Zakładek */}
      <div class="tab-bar-scroll">
        <For each={tabs}>
          {(tab) => {
            const IconComp = tab.icon;
            const isActive = () =>
              props.activeTab === tab.id ||
              (tab.id === 'tasks' && ['kanban', 'table', 'timeline', 'tasks'].includes(props.activeTab));
            const shortcut = () => (tab.shortcutId ? getShortcutKey(tab.shortcutId) || tab.fallbackKey : undefined);
            const tooltip = () => (shortcut() ? `${tab.label} (${shortcut()})` : tab.label);

            return (
              <button
                type="button"
                classList={{ 'tab-btn': true, active: isActive() }}
                onClick={() => props.onTabChange(tab.id === 'tasks' ? currentTaskSubView() : tab.id)}
                title={tooltip()}
              >
                <IconComp size={15} />
                <div style={{ display: 'flex', 'flex-direction': 'column', 'align-items': 'flex-start', 'line-height': 1.1 }}>
                  <span style={{ 'font-size': '13px', 'font-weight': isActive() ? 700 : 500 }}>{tab.label}</span>
                  <Show when={showLore()}>
                    <span class="tab-lore-sub">{tab.lore}</span>
                  </Show>
                </div>
              </button>
            );
          }}
        </For>

        {/* Sub-przełącznik widoków zadań (Kanban / Tabela / Terminarz) gdy aktywny jest moduł zadań */}
        <Show when={['kanban', 'table', 'timeline', 'tasks'].includes(props.activeTab)}>
          <div class="tab-view-switcher">
            <button
              type="button"
              classList={{ 'tab-sub-btn': true, active: activeSub() === 'kanban' }}
              onClick={() => {
                props.onTaskSubViewChange?.('kanban');
                props.onTabChange('kanban');
              }}
              title={`Widok tablicy Kanban (${getShortcutKey('nav_kanban') || 'Alt+1'})`}
            >
              <Kanban size={12} />
              <span>Tablica</span>
            </button>

            <button
              type="button"
              classList={{ 'tab-sub-btn': true, active: activeSub() === 'table' }}
              onClick={() => {
                props.onTaskSubViewChange?.('table');
                props.onTabChange('table');
              }}
              title={`Widok tabeli zadań (${getShortcutKey('nav_table') || 'Alt+6'})`}
            >
              <Table2 size={12} />
              <span>Tabela</span>
            </button>

            <button
              type="button"
              classList={{ 'tab-sub-btn': true, active: activeSub() === 'timeline' }}
              onClick={() => {
                props.onTaskSubViewChange?.('timeline');
                props.onTabChange('timeline');
              }}
              title="Widok terminarza / osi czasu"
            >
              <CalendarDays size={12} />
              <span>Terminarz</span>
            </button>
          </div>
        </Show>
      </div>

      {/* Prawa strona TabBar: Vault & Git, Przełącznik Lore, Przewodnik NVT, Ustawienia */}
      <div class="tab-bar-actions">
        <Show when={props.activeProject?.project_dir}>
          <div class="tab-utility-group">
            <button
              type="button"
              classList={{ 'tab-sub-btn': true, active: isSyncing() }}
              onClick={handleSyncVault}
              disabled={isSyncing()}
              title="Synchronizuj pliki projektu z folderem na dysku (dwukierunkowo)"
            >
              <RefreshCw size={12} class={isSyncing() ? 'spin' : ''} />
              <span class="tab-utility-label">{isSyncing() ? 'Synchronizuję...' : 'Sync Vault'}</span>
            </button>

            <button
              type="button"
              class="tab-sub-btn"
              onClick={handleOpenExplorer}
              title="Otwórz folder projektu w Eksploratorze Windows"
            >
              <FolderOpen size={13} />
            </button>

            <button
              type="button"
              class="tab-sub-btn"
              onClick={handleOpenInIde}
              title="Otwórz projekt w Noven IDE"
            >
              <Code2 size={13} />
            </button>

            <button
              type="button"
              class="tab-sub-btn"
              onClick={handleOpenGitHub}
              title="Otwórz repozytorium w GitHub Desktop"
            >
              <GitBranch size={13} />
            </button>
          </div>
        </Show>

        <button
          type="button"
          classList={{ 'tab-sub-btn': true, active: showLore() }}
          onClick={toggleLore}
          title={showLore() ? 'Ukryj podtytuły Lore w zakładkach' : 'Pokaż podtytuły Lore w zakładkach'}
        >
          <span>Lore</span>
        </button>

        <Show when={props.onNewProject}>
          <button
            type="button"
            class="tab-btn"
            onClick={() => props.onNewProject && props.onNewProject()}
            title={`Utwórz nowy projekt (${getShortcutKey('new_project') || 'Ctrl+N'})`}
          >
            <FolderPlus size={14} color="var(--accent)" />
            <span class="tab-utility-label">Nowy Projekt</span>
          </button>
        </Show>

        <button
          type="button"
          class="tab-btn"
          onClick={() => props.onOpenNvtGuide && props.onOpenNvtGuide()}
          title="Przewodnik & Poligon NovumText (.nvt)"
        >
          <BookOpen size={14} />
          <span class="tab-utility-label">Przewodnik NVT</span>
        </button>

        <button
          type="button"
          class="tab-btn"
          onClick={() => props.onOpenSettings && props.onOpenSettings()}
          title={`Ustawienia aplikacji (${getShortcutKey('open_settings') || 'Ctrl+,'})`}
        >
          <Settings size={14} />
          <span class="tab-utility-label">Ustawienia</span>
        </button>
      </div>
    </div>
  );
};

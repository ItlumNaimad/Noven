import { type Component, createSignal, Show } from 'solid-js';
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
} from 'lucide-solid';
import { invoke } from '@tauri-apps/api/core';
import { toastStore } from '../../services/toastStore';

export interface TabBarProps {
  activeTab: string;
  taskSubView?: 'kanban' | 'table' | 'timeline';
  activeProject?: any;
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

  const tabs = [
    { id: 'tasks', label: 'Zadania', lore: 'Atomizacja', icon: Atom },
    { id: 'sprints', label: 'Sprinty', lore: 'Iskry', icon: Flame },
    { id: 'calendar', label: 'Kalendarz', lore: 'Chronologia', icon: CalendarDays },
    { id: 'notes', label: 'Notatki', lore: 'Krystalizacja', icon: Gem },
    { id: 'charts', label: 'Analityka', lore: 'Pryzmat', icon: Triangle },
    { id: 'graph', label: 'Graf Wiedzy', lore: 'Powiązania', icon: Network },
    { id: 'novus', label: 'Novus AI', lore: 'Asystent', icon: Bot },
  ];

  const currentTaskSubView = () => props.taskSubView || 'kanban';

  return (
    <div class="tab-bar" style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', padding: '0 8px', gap: '8px' }}>
      {/* Grupa Głównych Zakładek */}
      <div class="tab-bar-scroll">
        {tabs.map((tab) => {
          const IconComp = tab.icon;
          const isActive = () => props.activeTab === tab.id || (tab.id === 'tasks' && ['kanban', 'table', 'timeline', 'tasks'].includes(props.activeTab));

          return (
            <button
              class={`tab-btn ${isActive() ? 'active' : ''}`}
              onClick={() => props.onTabChange(tab.id === 'tasks' ? currentTaskSubView() : tab.id)}
              style={{
                display: 'inline-flex',
                'align-items': 'center',
                gap: '8px',
                padding: '6px 12px',
                'border-radius': '8px',
                transition: 'all 0.15s ease',
              }}
            >
              <IconComp size={15} />
              <div style={{ display: 'flex', 'flex-direction': 'column', 'align-items': 'flex-start', 'line-height': 1.1 }}>
                <span style={{ 'font-size': '13px', 'font-weight': isActive() ? 700 : 500 }}>{tab.label}</span>
                <Show when={showLore()}>
                  <span class="tab-lore-sub" style={{ 'font-size': '9px', opacity: 0.65, 'text-transform': 'uppercase', 'letter-spacing': '0.5px' }}>
                    {tab.lore}
                  </span>
                </Show>
              </div>
            </button>
          );
        })}

        {/* Sub-przełącznik widoków zadań (Kanban / Tabela / Terminarz) gdy aktywny jest moduł zadań */}
        <Show when={['kanban', 'table', 'timeline', 'tasks'].includes(props.activeTab)}>
          {(() => {
            const activeSub = () => (props.activeTab === 'tasks' ? props.taskSubView : props.activeTab);
            return (
              <div
                style={{
                  display: 'inline-flex',
                  'align-items': 'center',
                  background: 'rgba(0, 0, 0, 0.35)',
                  padding: '2px 4px',
                  'border-radius': '8px',
                  border: '1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))',
                  'margin-left': '6px',
                  gap: '2px',
                }}
              >
                <button
                  class={`tab-sub-btn ${activeSub() === 'kanban' ? 'active' : ''}`}
                  onClick={() => {
                    props.onTaskSubViewChange?.('kanban');
                    props.onTabChange('kanban');
                  }}
                  style={{
                    display: 'inline-flex',
                    'align-items': 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    'font-size': '11px',
                    'border-radius': '6px',
                    background: activeSub() === 'kanban' ? 'var(--accent, #6366f1)' : 'transparent',
                    color: activeSub() === 'kanban' ? '#ffffff' : 'var(--text-muted)',
                  }}
                  title="Widok tablicy Kanban"
                >
                  <Kanban size={12} />
                  <span>Tablica</span>
                </button>

                <button
                  class={`tab-sub-btn ${activeSub() === 'table' ? 'active' : ''}`}
                  onClick={() => {
                    props.onTaskSubViewChange?.('table');
                    props.onTabChange('table');
                  }}
                  style={{
                    display: 'inline-flex',
                    'align-items': 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    'font-size': '11px',
                    'border-radius': '6px',
                    background: activeSub() === 'table' ? 'var(--accent, #6366f1)' : 'transparent',
                    color: activeSub() === 'table' ? '#ffffff' : 'var(--text-muted)',
                  }}
                  title="Widok tabeli zadań"
                >
                  <Table2 size={12} />
                  <span>Tabela</span>
                </button>

                <button
                  class={`tab-sub-btn ${activeSub() === 'timeline' ? 'active' : ''}`}
                  onClick={() => {
                    props.onTaskSubViewChange?.('timeline');
                    props.onTabChange('timeline');
                  }}
                  style={{
                    display: 'inline-flex',
                    'align-items': 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    'font-size': '11px',
                    'border-radius': '6px',
                    background: activeSub() === 'timeline' ? 'var(--accent, #6366f1)' : 'transparent',
                    color: activeSub() === 'timeline' ? '#ffffff' : 'var(--text-muted)',
                  }}
                  title="Widok terminarza / osi czasu"
                >
                  <CalendarDays size={12} />
                  <span>Terminarz</span>
                </button>
              </div>
            );
          })()}
        </Show>
      </div>

      {/* Prawa strona TabBar: Vault & Git, Przełącznik Lore, Przewodnik NVT, Ustawienia */}
      <div class="tab-bar-actions">
        <Show when={props.activeProject?.project_dir}>
          <div style={{
            display: 'flex',
            'align-items': 'center',
            gap: '3px',
            'margin-right': '6px',
            background: 'rgba(255, 255, 255, 0.04)',
            padding: '2px 4px',
            'border-radius': '6px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
          }}>
            <button
              class="tab-btn"
              style={{
                padding: '4px 8px',
                'font-size': '11px',
                display: 'inline-flex',
                'align-items': 'center',
                gap: '5px',
                color: isSyncing() ? 'var(--accent, #6366f1)' : 'var(--text-main, #ffffff)',
              }}
              onClick={handleSyncVault}
              disabled={isSyncing()}
              title="Synchronizuj pliki projektu z folderem na dysku (dwukierunkowo)"
            >
              <RefreshCw size={12} class={isSyncing() ? 'spin' : ''} />
              <span class="tab-utility-label">{isSyncing() ? 'Synchronizuję...' : 'Sync Vault'}</span>
            </button>

            <button
              class="tab-btn"
              style={{ padding: '4px 6px', 'font-size': '11px', display: 'inline-flex', 'align-items': 'center' }}
              onClick={handleOpenExplorer}
              title="Otwórz folder projektu w Eksploratorze Windows"
            >
              <FolderOpen size={13} />
            </button>

            <button
              class="tab-btn"
              style={{ padding: '4px 6px', 'font-size': '11px', display: 'inline-flex', 'align-items': 'center' }}
              onClick={handleOpenGitHub}
              title="Otwórz repozytorium w GitHub Desktop"
            >
              <GitBranch size={13} />
            </button>
          </div>
        </Show>

        <button
          class="tab-btn"
          style={{
            padding: '4px 8px',
            'font-size': '11px',
            opacity: showLore() ? 1 : 0.6,
            display: 'inline-flex',
            'align-items': 'center',
            gap: '4px',
            border: '1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))',
            'border-radius': '6px',
          }}
          onClick={toggleLore}
          title={showLore() ? 'Ukryj podtytuły Lore w zakładkach' : 'Pokaż podtytuły Lore w zakładkach'}
        >
          <span>Lore</span>
        </button>

        <Show when={props.onNewProject}>
          <button
            class="tab-btn"
            style={{ padding: '4px 10px', 'font-size': '12px', opacity: 0.9, display: 'inline-flex', 'align-items': 'center', gap: '5px' }}
            onClick={() => props.onNewProject && props.onNewProject()}
            title="Utwórz nowy projekt (Ctrl+N)"
          >
            <FolderPlus size={14} color="var(--accent, #6366f1)" />
            <span class="tab-utility-label">Nowy Projekt</span>
          </button>
        </Show>

        <button
          class="tab-btn"
          style={{ padding: '4px 10px', 'font-size': '12px', opacity: 0.85, display: 'inline-flex', 'align-items': 'center', gap: '6px' }}
          onClick={() => props.onOpenNvtGuide && props.onOpenNvtGuide()}
          title="Przewodnik & Poligon NovumText (.nvt)"
        >
          <BookOpen size={14} />
          <span class="tab-utility-label">Przewodnik NVT</span>
        </button>

        <button
          class="tab-btn"
          style={{ padding: '4px 10px', 'font-size': '12px', opacity: 0.85, display: 'inline-flex', 'align-items': 'center', gap: '6px' }}
          onClick={() => props.onOpenSettings && props.onOpenSettings()}
          title="Ustawienia aplikacji (Ctrl+,)"
        >
          <Settings size={14} />
          <span class="tab-utility-label">Ustawienia</span>
        </button>
      </div>
    </div>
  );
};

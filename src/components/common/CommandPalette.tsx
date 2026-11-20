import { type Component, createSignal, createEffect, For, Show, onCleanup } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Search } from 'lucide-solid';
import { getShortcutKey } from '../../stores/shortcutStore';
import '../../styles/command-palette.css';

export interface CommandItem {
  id: string;
  category: 'KOMENDY' | 'PROJEKTY' | 'TASKI' | 'NOTATKI';
  title: string;
  subtitle?: string;
  icon: string;
  shortcut?: string;
  action: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  projects: any[];
  activeProjectId: string | null;
  onClose: () => void;
  onSelectProject: (id: string) => void;
  onNavigateTab: (tab: string) => void;
  onOpenNewProject: () => void;
  onOpenQuickTask: () => void;
  onOpenSettings: () => void;
  onOpenNvtGuide?: () => void;
  onOpenNovenLite?: () => void;
  onOpenShortcuts?: () => void;
  onOpenSlashCommands?: () => void;
  onSelectNote?: (noteId: string) => void;
  onOpenCockpit?: () => void;
  onOpenHome?: () => void;
}

export const CommandPalette: Component<CommandPaletteProps> = (props) => {
  const [query, setQuery] = createSignal('');
  const [selectedIndex, setSelectedIndex] = createSignal(0);
  const [tasks, setTasks] = createSignal<any[]>([]);
  const [notes, setNotes] = createSignal<any[]>([]);
  let inputRef: HTMLInputElement | undefined;
  let listBodyRef: HTMLDivElement | undefined;

  createEffect(() => {
    const idx = selectedIndex();
    if (props.isOpen && listBodyRef) {
      const items = listBodyRef.querySelectorAll('.cp-item');
      const target = items[idx] as HTMLElement | undefined;
      target?.scrollIntoView({ block: 'nearest' });
    }
  });

  createEffect(async () => {
    if (props.isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef?.focus(), 50);

      const pid = props.activeProjectId;
      if (pid) {
        try {
          const fetchedTasks = await invoke<any[]>('list_tasks', { projectId: pid });
          setTasks(fetchedTasks || []);
        } catch {
          setTasks([]);
        }
        try {
          const fetchedNotes = await invoke<any[]>('list_notes', { projectId: pid });
          setNotes(fetchedNotes || []);
        } catch {
          setNotes([]);
        }
      } else {
        setTasks([]);
        setNotes([]);
      }
    }
  });

  const allItems = (): CommandItem[] => {
    const items: CommandItem[] = [
      // KOMENDY
      {
        id: 'cmd-quick-task',
        category: 'KOMENDY',
        title: 'Nowe zadanie',
        subtitle: 'Szybkie dodanie taska',
        icon: '⚡',
        shortcut: getShortcutKey('open_quick_task') || 'Ctrl+Shift+N',
        action: () => {
          props.onClose();
          props.onOpenQuickTask();
        },
      },
      {
        id: 'cmd-shortcuts',
        category: 'KOMENDY',
        title: 'Konfiguracja skrótów klawiszowych',
        subtitle: 'Dostosuj przypisania klawiszy i paletę komend',
        icon: '⌨',
        shortcut: getShortcutKey('open_command_palette') || 'Ctrl+K',
        action: () => {
          props.onClose();
          props.onOpenShortcuts?.();
        },
      },
      {
        id: 'cmd-slash-commands',
        category: 'KOMENDY',
        title: 'Dostosuj komendy Slash (/) w edytorze',
        subtitle: 'Zarządzaj szablonami wyróżnień, wykresów i bloków NVT',
        icon: '⚡',
        action: () => {
          props.onClose();
          props.onOpenSlashCommands?.();
        },
      },
      {
        id: 'cmd-nvt-guide',
        category: 'KOMENDY',
        title: 'Przewodnik & Poligon NovumText (.nvt)',
        subtitle: 'Interaktywna składnia, callouty, live AST',
        icon: '📖',
        action: () => {
          props.onClose();
          props.onOpenNvtGuide?.();
        },
      },
      {
        id: 'cmd-noven-lite',
        category: 'KOMENDY',
        title: 'Noven Lite — Czytnik & Edytor Zen',
        subtitle: 'Błyskawiczny czytnik i edytor notatek Markdown & NVT',
        icon: '⚡',
        shortcut: getShortcutKey('open_noven_lite') || 'Ctrl+Shift+L',
        action: () => {
          props.onClose();
          props.onOpenNovenLite?.();
        },
      },
      {
        id: 'cmd-new-project',
        category: 'KOMENDY',
        title: 'Nowy projekt',
        subtitle: 'Utwórz nowy projekt',
        icon: '⊕',
        shortcut: getShortcutKey('new_project') || 'Ctrl+N',
        action: () => {
          props.onClose();
          props.onOpenNewProject();
        },
      },
      {
        id: 'cmd-settings',
        category: 'KOMENDY',
        title: 'Ustawienia aplikacji & AI Matrix',
        subtitle: 'Motywy, modele LLM, parametry',
        icon: '⚙',
        shortcut: getShortcutKey('open_settings') || 'Ctrl+,',
        action: () => {
          props.onClose();
          props.onOpenSettings();
        },
      },
      {
        id: 'cmd-cockpit',
        category: 'KOMENDY',
        title: 'Przejdź do: Mój Dzień & Kalendarz (Kokpit)',
        subtitle: 'Plan tygodnia, wydarzenia i zadania na dziś',
        icon: '☀',
        action: () => {
          props.onClose();
          props.onOpenCockpit?.();
        },
      },
      {
        id: 'cmd-home',
        category: 'KOMENDY',
        title: 'Przejdź do: Ekran Startowy (Home)',
        subtitle: 'Widżety Bento i lista projektów',
        icon: '⌂',
        shortcut: getShortcutKey('nav_home') || 'Alt+H',
        action: () => {
          props.onClose();
          props.onOpenHome?.();
        },
      },
      {
        id: 'cmd-tab-kanban',
        category: 'KOMENDY',
        title: 'Przejdź do: Tablica Kanban',
        icon: '📋',
        shortcut: getShortcutKey('nav_kanban') || 'Alt+1',
        action: () => {
          props.onClose();
          props.onNavigateTab('kanban');
        },
      },
      {
        id: 'cmd-tab-table',
        category: 'KOMENDY',
        title: 'Przejdź do: Tabela Wszystkich Zadań',
        icon: '📋',
        shortcut: getShortcutKey('nav_table') || 'Alt+6',
        action: () => {
          props.onClose();
          props.onNavigateTab('table');
        },
      },
      {
        id: 'cmd-tab-timeline',
        category: 'KOMENDY',
        title: 'Przejdź do: Terminarz i Oś Czasu',
        icon: '📅',
        action: () => {
          props.onClose();
          props.onNavigateTab('timeline');
        },
      },
      {
        id: 'cmd-tab-calendar',
        category: 'KOMENDY',
        title: 'Przejdź do: Kalendarz Projektu',
        icon: '🗓',
        action: () => {
          props.onClose();
          props.onNavigateTab('calendar');
        },
      },
      {
        id: 'cmd-tab-notes',
        category: 'KOMENDY',
        title: 'Przejdź do: Notatki NovumText',
        icon: '📝',
        shortcut: getShortcutKey('nav_notes') || 'Alt+2',
        action: () => {
          props.onClose();
          props.onNavigateTab('notes');
        },
      },
      {
        id: 'cmd-tab-charts',
        category: 'KOMENDY',
        title: 'Przejdź do: Wykresy i Statystyki',
        icon: '📊',
        shortcut: getShortcutKey('nav_charts') || 'Alt+3',
        action: () => {
          props.onClose();
          props.onNavigateTab('charts');
        },
      },
      {
        id: 'cmd-tab-graph',
        category: 'KOMENDY',
        title: 'Przejdź do: Graf Powiązań Wiedzy',
        icon: '🕸',
        shortcut: getShortcutKey('nav_graph') || 'Alt+4',
        action: () => {
          props.onClose();
          props.onNavigateTab('graph');
        },
      },
      {
        id: 'cmd-tab-sprints',
        category: 'KOMENDY',
        title: 'Przejdź do: Sprinty i Planowanie',
        icon: '⏱',
        shortcut: getShortcutKey('nav_sprints') || 'Alt+5',
        action: () => {
          props.onClose();
          props.onNavigateTab('sprints');
        },
      },
      {
        id: 'cmd-tab-novus',
        category: 'KOMENDY',
        title: 'Przejdź do: Agent Novus AI',
        subtitle: 'Multi-projektowy agent i orkiestrator wiedzy',
        icon: '🤖',
        shortcut: getShortcutKey('open_novus') || 'Ctrl+Shift+A',
        action: () => {
          props.onClose();
          props.onNavigateTab('novus');
        },
      },
    ];

    // PROJEKTY
    props.projects.forEach((proj) => {
      items.push({
        id: `proj-${proj.id}`,
        category: 'PROJEKTY',
        title: proj.name,
        subtitle: proj.short_desc || 'Otwórz projekt',
        icon: '📁',
        action: () => {
          props.onClose();
          props.onSelectProject(proj.id);
        },
      });
    });

    // TASKI
    tasks().forEach((t) => {
      items.push({
        id: `task-${t.id}`,
        category: 'TASKI',
        title: t.title,
        subtitle: `Priorytet: ${t.priority || 'none'}`,
        icon: t.completed_at ? '☑' : '☐',
        action: () => {
          props.onClose();
          props.onNavigateTab('kanban');
        },
      });
    });

    // NOTATKI
    notes().forEach((n) => {
      items.push({
        id: `note-${n.id}`,
        category: 'NOTATKI',
        title: n.title,
        subtitle: 'Otwórz notatkę w edytorze',
        icon: '📄',
        action: () => {
          props.onClose();
          props.onNavigateTab('notes');
          if (props.onSelectNote) {
            props.onSelectNote(n.id);
          }
        },
      });
    });

    return items;
  };

  const filteredItems = (): CommandItem[] => {
    const q = query().trim().toLowerCase();
    if (!q) return allItems();

    return allItems().filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
        item.category.toLowerCase().includes(q)
    );
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (!props.isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const count = filteredItems().length;
      if (count > 0) {
        setSelectedIndex((prev) => (prev + 1) % count);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const count = filteredItems().length;
      if (count > 0) {
        setSelectedIndex((prev) => (prev - 1 + count) % count);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const list = filteredItems();
      const item = list[selectedIndex()];
      if (item) {
        item.action();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      props.onClose();
    }
  };

  window.addEventListener('keydown', handleKeyDown);
  onCleanup(() => {
    window.removeEventListener('keydown', handleKeyDown);
  });

  return (
    <Show when={props.isOpen}>
      <div class="command-palette-overlay" onClick={props.onClose}>
        <div class="command-palette-card" onClick={(e) => e.stopPropagation()}>
          <div class="command-palette-header">
            <Search size={18} color="#818cf8" style={{ 'margin-right': '12px', 'flex-shrink': 0 }} />
            <input
              ref={inputRef}
              type="text"
              class="command-palette-input"
              placeholder="Wpisz komendę, nazwę projektu, taska lub notatki..."
              value={query()}
              onInput={(e) => {
                setQuery(e.currentTarget.value);
                setSelectedIndex(0);
              }}
            />
            <kbd class="command-palette-badge">ESC</kbd>
          </div>

          <div class="command-palette-body" ref={listBodyRef}>
            <Show
              when={filteredItems().length > 0}
              fallback={<div class="cp-empty">Brak wyników dla "{query()}"</div>}
            >
              <For each={filteredItems()}>
                {(item, idx) => (
                  <div
                    class={`cp-item ${idx() === selectedIndex() ? 'selected' : ''}`}
                    onClick={() => item.action()}
                    onMouseEnter={() => setSelectedIndex(idx())}
                  >
                    <div class="cp-item-left">
                      <span class="cp-item-icon">{item.icon}</span>
                      <span class="cp-item-title">{item.title}</span>
                      <Show when={item.subtitle}>
                        <span class="cp-item-subtitle">{item.subtitle}</span>
                      </Show>
                    </div>

                    <div class="cp-item-right">
                      <Show when={item.shortcut}>
                        <kbd>{item.shortcut}</kbd>
                      </Show>
                    </div>
                  </div>
                )}
              </For>
            </Show>
          </div>

          <div class="command-palette-footer">
            <div class="cp-hints">
              <span class="cp-hint-item">
                <kbd>↑</kbd> <kbd>↓</kbd> Nawigacja
              </span>
              <span class="cp-hint-item">
                <kbd>Enter</kbd> Wybierz
              </span>
              <span class="cp-hint-item">
                <kbd>Esc</kbd> Zamknij
              </span>
            </div>
            <span>Noven Palette</span>
          </div>
        </div>
      </div>
    </Show>
  );
};

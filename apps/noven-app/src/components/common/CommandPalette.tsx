import { type Component, createSignal, createEffect, createMemo, For, Show, onCleanup } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import {
  Search,
  Zap,
  Keyboard,
  BookOpen,
  PlusCircle,
  Settings,
  Sun,
  Home,
  KanbanSquare,
  Table2,
  Calendar,
  GanttChart,
  FileText,
  BarChart3,
  Network,
  Timer,
  Bot,
  Folder,
  CheckSquare,
  Square,
  Palette,
  RefreshCw,
  Users,
  LayoutGrid,
  Sparkles,
  FilePlus,
  Image as ImageIcon,
} from 'lucide-solid';
import { getShortcutKey } from '../../stores/shortcutStore';
import { themeManager } from '../../services/themeManager';
import { toastStore } from '../../services/toastStore';
import { activePreset, setLayoutType } from '../../stores/bentoStore';
import { isPomodoroRunning, startPomodoro, pausePomodoro } from '../../stores/timerStore';
import type { Task, Note, Project } from '../../types/kanban';
import {
  mergeRankedSearchResults,
  type FtsSearchHit,
  type SearchRankBadge,
  type SearchableNote,
  type SearchableTask,
} from '../../utils/commandSearch';
import '../../styles/command-palette.css';

export type CommandCategory = 'KOMENDY' | 'PROJEKTY' | 'ZADANIA' | 'NOTATKI';

export type CommandIconKind =
  | 'zap'
  | 'keyboard'
  | 'book'
  | 'plus'
  | 'settings'
  | 'sun'
  | 'home'
  | 'kanban'
  | 'table'
  | 'calendar'
  | 'timeline'
  | 'notes'
  | 'charts'
  | 'graph'
  | 'timer'
  | 'bot'
  | 'folder'
  | 'task-done'
  | 'task-todo'
  | 'palette'
  | 'sync'
  | 'users'
  | 'grid'
  | 'sparkles'
  | 'note-plus'
  | 'image';

export interface CommandItem {
  id: string;
  category: CommandCategory;
  title: string;
  subtitle?: string;
  icon: CommandIconKind;
  shortcut?: string;
  rankBadge?: SearchRankBadge;
  action: () => void;
}

interface GlobalTaskEntry {
  task: Task;
  projectId: string;
  projectName: string;
}

interface GlobalNoteEntry {
  note: Note;
  projectId: string;
  projectName: string;
}

interface CommandPaletteProps {
  isOpen: boolean;
  projects: Project[];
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
  onOpenNote?: (projectId: string, noteId: string) => void;
  onOpenTask?: (projectId: string, task: Task) => void;
  onOpenTeam?: () => void;
  onCreateNote?: () => void;
  onOpenCockpit?: () => void;
  onOpenHome?: () => void;
}

const CATEGORY_ORDER: CommandCategory[] = ['KOMENDY', 'PROJEKTY', 'ZADANIA', 'NOTATKI'];

const renderCommandIcon = (kind: CommandIconKind) => {
  switch (kind) {
    case 'zap':
      return <Zap size={15} />;
    case 'keyboard':
      return <Keyboard size={15} />;
    case 'book':
      return <BookOpen size={15} />;
    case 'plus':
      return <PlusCircle size={15} />;
    case 'settings':
      return <Settings size={15} />;
    case 'sun':
      return <Sun size={15} />;
    case 'home':
      return <Home size={15} />;
    case 'kanban':
      return <KanbanSquare size={15} />;
    case 'table':
      return <Table2 size={15} />;
    case 'calendar':
      return <Calendar size={15} />;
    case 'timeline':
      return <GanttChart size={15} />;
    case 'notes':
      return <FileText size={15} />;
    case 'charts':
      return <BarChart3 size={15} />;
    case 'graph':
      return <Network size={15} />;
    case 'timer':
      return <Timer size={15} />;
    case 'bot':
      return <Bot size={15} />;
    case 'folder':
      return <Folder size={15} />;
    case 'task-done':
      return <CheckSquare size={15} />;
    case 'task-todo':
      return <Square size={15} />;
    case 'palette':
      return <Palette size={15} />;
    case 'sync':
      return <RefreshCw size={15} />;
    case 'users':
      return <Users size={15} />;
    case 'grid':
      return <LayoutGrid size={15} />;
    case 'sparkles':
      return <Sparkles size={15} />;
    case 'note-plus':
      return <FilePlus size={15} />;
    case 'image':
      return <ImageIcon size={15} />;
  }
};

export const CommandPalette: Component<CommandPaletteProps> = (props) => {
  const [query, setQuery] = createSignal('');
  const [selectedIndex, setSelectedIndex] = createSignal(0);
  const [tasks, setTasks] = createSignal<GlobalTaskEntry[]>([]);
  const [notes, setNotes] = createSignal<GlobalNoteEntry[]>([]);
  const [ftsHits, setFtsHits] = createSignal<FtsSearchHit[] | null>(null);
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

  createEffect(() => {
    if (!props.isOpen) return;

    let cancelled = false;
    setQuery('');
    setSelectedIndex(0);
    setFtsHits(null);
    const focusTimer = window.setTimeout(() => inputRef?.focus(), 50);

    onCleanup(() => {
      cancelled = true;
      window.clearTimeout(focusTimer);
    });

    const activePid = props.activeProjectId;
    const rawProjects = props.projects || [];
    const targetProjects =
      rawProjects.length > 0
        ? [...rawProjects].sort((a, b) => {
            if (a.id === activePid) return -1;
            if (b.id === activePid) return 1;
            return 0;
          })
        : activePid
          ? [{ id: activePid, name: '' } as Project]
          : [];

    if (targetProjects.length === 0) {
      setTasks([]);
      setNotes([]);
      return;
    }

    void (async () => {
      const [taskResults, noteResults] = await Promise.all([
        Promise.allSettled(
          targetProjects.map(async (proj) => {
            const fetchedTasks = await invoke<Task[]>('list_tasks', { projectId: proj.id });
            return (fetchedTasks || []).map((task) => ({
              task,
              projectId: proj.id,
              projectName: proj.name,
            }));
          })
        ),
        Promise.allSettled(
          targetProjects.map(async (proj) => {
            const fetchedNotes = await invoke<Note[]>('list_notes', { projectId: proj.id });
            return (fetchedNotes || []).map((note) => ({
              note,
              projectId: proj.id,
              projectName: proj.name,
            }));
          })
        ),
      ]);

      if (cancelled) return;

      const allTasks: GlobalTaskEntry[] = [];
      for (const res of taskResults) {
        if (res.status === 'fulfilled') {
          allTasks.push(...res.value);
        }
      }
      setTasks(allTasks);

      const allNotes: GlobalNoteEntry[] = [];
      for (const res of noteResults) {
        if (res.status === 'fulfilled') {
          allNotes.push(...res.value);
        }
      }
      setNotes(allNotes);
    })();
  });

  createEffect(() => {
    const isOpen = props.isOpen;
    const rawQuery = query().trim();
    if (!isOpen || !rawQuery) {
      setFtsHits(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void invoke<FtsSearchHit[]>('search_fts_bm25', {
        query: rawQuery,
        projectId: null,
        limit: 25,
      })
        .then((hits) => {
          if (!cancelled) {
            setFtsHits(Array.isArray(hits) ? hits : null);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setFtsHits(null);
          }
        });
    }, 120);

    onCleanup(() => {
      cancelled = true;
      window.clearTimeout(timer);
    });
  });

  const handleToggleLore = () => {
    const current = localStorage.getItem('noven_show_lore_subtitles') !== 'false';
    const next = !current;
    localStorage.setItem('noven_show_lore_subtitles', String(next));
    window.dispatchEvent(new CustomEvent('noven-lore-subtitles-changed', { detail: next }));
    toastStore.info(`Podtytuły Lore: ${next ? 'włączone' : 'wyłączone'}`);
  };

  const handleSyncVault = async () => {
    const pid = props.activeProjectId;
    if (!pid) {
      toastStore.info('Wybierz najpierw projekt, aby zsynchronizować Vault');
      return;
    }
    try {
      const res = await invoke<{ tasks_synced?: number; notes_synced?: number }>('sync_project_vault', {
        projectId: pid,
      });
      toastStore.success(
        `Zsynchronizowano Vault (${res?.tasks_synced ?? 0} zadań, ${res?.notes_synced ?? 0} notatek)`
      );
    } catch (e) {
      toastStore.error(`Błąd synchronizacji Vault: ${e}`);
    }
  };

  const handleTogglePomodoro = () => {
    if (isPomodoroRunning()) {
      pausePomodoro();
      toastStore.info('Pomodoro wstrzymane');
    } else {
      startPomodoro();
      toastStore.success('Pomodoro uruchomione');
    }
  };

  const handleToggleBentoMode = () => {
    const next = activePreset().layoutType === 'grid' ? 'canvas' : 'grid';
    setLayoutType(next);
    toastStore.info(
      `Tryb Bento: ${next === 'grid' ? 'Ustrukturyzowana Siatka' : 'Swobodna Canva'}`
    );
  };

  const handleOpenNovenPhoto = async () => {
    try {
      await invoke<string>('launch_noven_photo', {
        filePath: null,
        projectId: props.activeProjectId,
        newSize: null,
      });
      toastStore.info('Uruchamianie Noven Photo...');
    } catch (e) {
      toastStore.error(`Nie udało się uruchomić Noven Photo: ${e}`);
    }
  };

  const allItems = createMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      // KOMENDY
      {
        id: 'cmd-quick-task',
        category: 'KOMENDY',
        title: 'Nowe zadanie',
        subtitle: 'Szybkie dodanie atomu zadania',
        icon: 'zap',
        shortcut: getShortcutKey('open_quick_task') || 'Ctrl+Shift+N',
        action: () => {
          props.onClose();
          props.onOpenQuickTask();
        },
      },
      {
        id: 'cmd-new-note',
        category: 'KOMENDY',
        title: 'Nowa Notatka',
        subtitle: 'Utwórz i otwórz nową notatkę .nvt',
        icon: 'note-plus',
        action: () => {
          props.onClose();
          if (props.onCreateNote) {
            props.onCreateNote();
          } else {
            props.onNavigateTab('notes');
          }
        },
      },
      {
        id: 'cmd-pomodoro',
        category: 'KOMENDY',
        title: 'Start / Pauza Pomodoro',
        subtitle: isPomodoroRunning() ? 'Aktualnie trwa odliczanie' : 'Uruchom sesję skupienia',
        icon: 'timer',
        shortcut: getShortcutKey('toggle_pomodoro') || 'Alt+P',
        action: () => {
          props.onClose();
          handleTogglePomodoro();
        },
      },
      {
        id: 'cmd-cockpit',
        category: 'KOMENDY',
        title: 'Przejdź do: Mój Dzień & Kalendarz (Kokpit)',
        subtitle: 'Plan tygodnia, wydarzenia i zadania na dziś',
        icon: 'sun',
        action: () => {
          props.onClose();
          props.onOpenCockpit?.();
        },
      },
      {
        id: 'cmd-home',
        category: 'KOMENDY',
        title: 'Przejdź do: Ekran Główny (Bento Workspace)',
        subtitle: 'Widżety Bento i lista projektów',
        icon: 'home',
        shortcut: getShortcutKey('nav_home') || 'Alt+0',
        action: () => {
          props.onClose();
          props.onOpenHome?.();
        },
      },
      {
        id: 'cmd-bento-mode',
        category: 'KOMENDY',
        title: 'Przełącz tryb Bento (Siatka / Płótno)',
        subtitle: `Obecnie: ${activePreset().layoutType === 'grid' ? 'Siatka Bento' : 'Swobodna Canva'}`,
        icon: 'grid',
        action: () => {
          props.onClose();
          handleToggleBentoMode();
        },
      },
      {
        id: 'cmd-tab-kanban',
        category: 'KOMENDY',
        title: 'Przejdź do: Tablica Kanban',
        icon: 'kanban',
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
        icon: 'table',
        shortcut: getShortcutKey('nav_table') || 'Alt+6',
        action: () => {
          props.onClose();
          props.onNavigateTab('table');
        },
      },
      {
        id: 'cmd-tab-calendar',
        category: 'KOMENDY',
        title: 'Przejdź do: Kalendarz Projektu',
        icon: 'calendar',
        shortcut: getShortcutKey('nav_calendar') || 'Alt+7',
        action: () => {
          props.onClose();
          props.onNavigateTab('calendar');
        },
      },
      {
        id: 'cmd-tab-timeline',
        category: 'KOMENDY',
        title: 'Przejdź do: Terminarz i Oś Czasu',
        icon: 'timeline',
        shortcut: getShortcutKey('nav_timeline') || 'Alt+8',
        action: () => {
          props.onClose();
          props.onNavigateTab('timeline');
        },
      },
      {
        id: 'cmd-tab-notes',
        category: 'KOMENDY',
        title: 'Przejdź do: Notatki NovumText',
        icon: 'notes',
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
        icon: 'charts',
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
        icon: 'graph',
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
        icon: 'timer',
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
        icon: 'bot',
        shortcut: getShortcutKey('open_novus') || 'Ctrl+Shift+A',
        action: () => {
          props.onClose();
          props.onNavigateTab('novus');
        },
      },
      {
        id: 'cmd-team',
        category: 'KOMENDY',
        title: 'Otwórz Zespół projektu',
        subtitle: 'Członkowie zespołu i role',
        icon: 'users',
        action: () => {
          props.onClose();
          props.onOpenTeam?.();
        },
      },
      {
        id: 'cmd-sync-vault',
        category: 'KOMENDY',
        title: 'Synchronizuj Vault projektu',
        subtitle: 'Odśwież zadania i notatki z plików projektu na dysku',
        icon: 'sync',
        action: () => {
          props.onClose();
          void handleSyncVault();
        },
      },
      {
        id: 'cmd-toggle-lore',
        category: 'KOMENDY',
        title: 'Przełącz podtytuły Lore',
        subtitle: 'Pokaż lub ukryj poetyckie podtytuły w pasku zakładek',
        icon: 'sparkles',
        action: () => {
          props.onClose();
          handleToggleLore();
        },
      },
      {
        id: 'cmd-theme-dark',
        category: 'KOMENDY',
        title: 'Motyw: Noven Dark',
        subtitle: 'Domyślny ciemny motyw roboczego kokpitu',
        icon: 'palette',
        action: () => {
          props.onClose();
          themeManager.applyTheme('dark');
          toastStore.success('Aktywowano motyw: Noven Dark');
        },
      },
      {
        id: 'cmd-theme-light',
        category: 'KOMENDY',
        title: 'Motyw: Noven Light',
        subtitle: 'Jasny motyw wysokiego kontrastu',
        icon: 'palette',
        action: () => {
          props.onClose();
          themeManager.applyTheme('light');
          toastStore.success('Aktywowano motyw: Noven Light');
        },
      },
      {
        id: 'cmd-theme-midnight',
        category: 'KOMENDY',
        title: 'Motyw: Noven Midnight',
        subtitle: 'Głęboka czerń OLED',
        icon: 'palette',
        action: () => {
          props.onClose();
          themeManager.applyTheme('midnight');
          toastStore.success('Aktywowano motyw: Noven Midnight (OLED)');
        },
      },
      {
        id: 'cmd-new-project',
        category: 'KOMENDY',
        title: 'Nowy projekt',
        subtitle: 'Utwórz nowy projekt',
        icon: 'plus',
        shortcut: getShortcutKey('new_project') || 'Ctrl+N',
        action: () => {
          props.onClose();
          props.onOpenNewProject();
        },
      },
      {
        id: 'cmd-open-noven-photo',
        category: 'KOMENDY',
        title: 'Otwórz Noven Photo',
        subtitle: 'Uruchom edytor graficzny Noven Photo dla bieżącego projektu',
        icon: 'image',
        action: () => {
          props.onClose();
          void handleOpenNovenPhoto();
        },
      },
      {
        id: 'cmd-noven-lite',
        category: 'KOMENDY',
        title: 'Noven Lite — Czytnik & Edytor Zen',
        subtitle: 'Błyskawiczny czytnik i edytor notatek Markdown & NVT',
        icon: 'book',
        shortcut: getShortcutKey('open_noven_lite') || 'Ctrl+Shift+L',
        action: () => {
          props.onClose();
          props.onOpenNovenLite?.();
        },
      },
      {
        id: 'cmd-nvt-guide',
        category: 'KOMENDY',
        title: 'Przewodnik & Poligon NovumText (.nvt)',
        subtitle: 'Interaktywna składnia, callouty, live AST',
        icon: 'book',
        action: () => {
          props.onClose();
          props.onOpenNvtGuide?.();
        },
      },
      {
        id: 'cmd-slash-commands',
        category: 'KOMENDY',
        title: 'Dostosuj komendy Slash (/) w edytorze',
        subtitle: 'Zarządzaj szablonami wyróżnień, wykresów i bloków NVT',
        icon: 'zap',
        action: () => {
          props.onClose();
          props.onOpenSlashCommands?.();
        },
      },
      {
        id: 'cmd-shortcuts',
        category: 'KOMENDY',
        title: 'Konfiguracja skrótów klawiszowych',
        subtitle: 'Dostosuj przypisania klawiszy i paletę komend',
        icon: 'keyboard',
        shortcut: getShortcutKey('open_command_palette') || 'Ctrl+K',
        action: () => {
          props.onClose();
          props.onOpenShortcuts?.();
        },
      },
      {
        id: 'cmd-settings',
        category: 'KOMENDY',
        title: 'Ustawienia aplikacji & AI Matrix',
        subtitle: 'Motywy, modele LLM, parametry',
        icon: 'settings',
        shortcut: getShortcutKey('open_settings') || 'Ctrl+,',
        action: () => {
          props.onClose();
          props.onOpenSettings();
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
        icon: 'folder',
        action: () => {
          props.onClose();
          props.onSelectProject(proj.id);
        },
      });
    });

    // ZADANIA
    tasks().forEach((entry) => {
      const t = entry.task;
      const projPrefix = entry.projectName ? `${entry.projectName} • ` : '';
      items.push({
        id: `task-${t.id}`,
        category: 'ZADANIA',
        title: t.title,
        subtitle: `${projPrefix}Priorytet: ${t.priority || 'none'}`,
        icon: t.completed_at ? 'task-done' : 'task-todo',
        action: () => {
          props.onClose();
          if (props.onOpenTask) {
            props.onOpenTask(entry.projectId, t);
          } else {
            if (entry.projectId && entry.projectId !== props.activeProjectId) {
              props.onSelectProject(entry.projectId);
            }
            props.onNavigateTab('kanban');
          }
        },
      });
    });

    // NOTATKI
    notes().forEach((entry) => {
      const n = entry.note;
      const projPrefix = entry.projectName ? `${entry.projectName} • ` : '';
      items.push({
        id: `note-${n.id}`,
        category: 'NOTATKI',
        title: n.title,
        subtitle: `${projPrefix}Otwórz notatkę w edytorze`,
        icon: 'notes',
        action: () => {
          props.onClose();
          if (props.onOpenNote) {
            props.onOpenNote(entry.projectId, n.id);
          } else {
            if (entry.projectId && entry.projectId !== props.activeProjectId) {
              props.onSelectProject(entry.projectId);
            }
            props.onNavigateTab('notes');
            props.onSelectNote?.(n.id);
          }
        },
      });
    });

    return items;
  });

  const filteredItems = createMemo<CommandItem[]>(() => {
    const rawQuery = query().trim();
    const items = allItems();
    if (!rawQuery) return items;

    const q = rawQuery.toLowerCase();
    const matchedActions = items.filter(
      (item) =>
        (item.category === 'KOMENDY' || item.category === 'PROJEKTY') &&
        (item.title.toLowerCase().includes(q) ||
          (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
          item.category.toLowerCase().includes(q))
    );

    const taskItemById = new Map<string, CommandItem>();
    const noteItemById = new Map<string, CommandItem>();
    for (const item of items) {
      if (item.category === 'ZADANIA' && item.id.startsWith('task-')) {
        taskItemById.set(item.id.slice(5), item);
      } else if (item.category === 'NOTATKI' && item.id.startsWith('note-')) {
        noteItemById.set(item.id.slice(5), item);
      }
    }

    const searchableTasks: SearchableTask[] = tasks().map((entry) => ({
      id: entry.task.id,
      project_id: entry.projectId,
      projectName: entry.projectName,
      title: entry.task.title,
      description: entry.task.description,
      short_id: entry.task.short_id,
      priority: entry.task.priority,
      completed_at: entry.task.completed_at,
    }));

    const searchableNotes: SearchableNote[] = notes().map((entry) => ({
      id: entry.note.id,
      project_id: entry.projectId,
      projectName: entry.projectName,
      title: entry.note.title,
      content: entry.note.content,
    }));

    const ranked = mergeRankedSearchResults(
      rawQuery,
      ftsHits(),
      searchableTasks,
      searchableNotes
    );
    const matchedEntities: CommandItem[] = [];
    for (const hit of ranked) {
      const base =
        hit.entity_type === 'task' ? taskItemById.get(hit.id) : noteItemById.get(hit.id);
      if (!base) continue;
      matchedEntities.push({
        ...base,
        subtitle: hit.snippet || base.subtitle,
        rankBadge: hit.rankBadge,
      });
    }

    return [...matchedActions, ...matchedEntities];
  });

  const groupedSections = createMemo(() => {
    const items = filteredItems();
    const buckets = new Map<CommandCategory, { item: CommandItem; flatIndex: number }[]>();
    for (const cat of CATEGORY_ORDER) {
      buckets.set(cat, []);
    }
    items.forEach((item, flatIndex) => {
      buckets.get(item.category)?.push({ item, flatIndex });
    });

    return CATEGORY_ORDER.map((category) => ({
      category,
      items: buckets.get(category) || [],
    })).filter((section) => section.items.length > 0);
  });

  createEffect(() => {
    if (!props.isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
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
  });

  return (
    <Show when={props.isOpen}>
      <div class="command-palette-overlay" onClick={props.onClose}>
        <div class="command-palette-card" onClick={(e) => e.stopPropagation()}>
          <div class="command-palette-header">
            <Search size={18} class="command-palette-icon" style={{ 'flex-shrink': 0 }} />
            <input
              ref={inputRef}
              type="text"
              class="command-palette-input"
              placeholder="Wpisz komendę, nazwę projektu, zadania lub notatki..."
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
              <For each={groupedSections()}>
                {(section) => (
                  <div class="cp-group">
                    <div class="cp-group-header">{section.category}</div>
                    <For each={section.items}>
                      {(entry) => (
                        <div
                          class={`cp-item ${entry.flatIndex === selectedIndex() ? 'selected' : ''}`}
                          onClick={() => entry.item.action()}
                          onMouseEnter={() => setSelectedIndex(entry.flatIndex)}
                        >
                          <div class="cp-item-left">
                            <span class="cp-item-icon">{renderCommandIcon(entry.item.icon)}</span>
                            <span class="cp-item-title">{entry.item.title}</span>
                            <Show when={entry.item.subtitle}>
                              <span class="cp-item-subtitle">{entry.item.subtitle}</span>
                            </Show>
                          </div>

                          <div class="cp-item-right">
                            <Show when={entry.item.rankBadge}>
                              {(badge) => (
                                <span
                                  class={`cp-rank-badge cp-rank-badge-${badge().toLowerCase()}`}
                                >
                                  {badge()}
                                </span>
                              )}
                            </Show>
                            <Show when={entry.item.shortcut}>
                              <kbd>{entry.item.shortcut}</kbd>
                            </Show>
                          </div>
                        </div>
                      )}
                    </For>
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

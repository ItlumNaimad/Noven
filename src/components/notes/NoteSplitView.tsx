import { type Component, createSignal, createEffect, onMount, onCleanup, Show, For } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { renderMermaidDiagrams } from '../../lib/mermaidRenderer';
import {
  Code2,
  Columns2,
  Eye,
  Sparkles,
  BookOpen,
  Heading1,
  Heading2,
  Heading3,
  Bold,
  Italic,
  Strikethrough,
  Code,
  List,
  CheckSquare,
  Atom,
  Table2,
  Info,
  AlertTriangle,
  Lightbulb,
  Package,
  SeparatorVertical,
  BarChart3,
  PieChart,
  Percent,
  TrendingDown,
  Network,
  Link as LinkIcon,
  ListTree,
  Check,
  SlidersHorizontal,
  Image as ImageIcon,
  Save,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Workflow,
  Loader2,
  Calendar,
  CalendarDays,
} from 'lucide-solid';
import { NvtGuideModal } from './NvtGuideModal';
import { CustomBoxModal } from './CustomBoxModal';
import { ChartBuilderModal } from './ChartBuilderModal';
import { InsertImageModal } from './InsertImageModal';
import { CustomSlashCommandsModal } from './CustomSlashCommandsModal';
import { NvtAutocomplete, type AutocompleteItem } from './NvtAutocomplete';
import { CreateEventModal } from '../cockpit/CreateEventModal';
import { cockpitService } from '../../services/cockpitService';
import type { CalendarEvent, CockpitProjectSummary } from '../../types/cockpit';
import { formatEventTimeRange } from '../../utils/calendarLayout';
import { getAllSlashCommands } from '../../stores/customCommandsStore';
import { sprints, loadSprints } from '../../stores/sprintStore';
import { getCaretCoordinates } from '../../lib/caretPosition';
import { handleEditorKeyDown, extractHeadingsFromText } from '../../lib/editorUtils';
import { toastStore } from '../../services/toastStore';
import '../../styles/editor.css';

export interface NoteSplitViewProps {
  noteId: string;
  projectId?: string;
  onSave?: () => void;
  onNavigateNote?: (noteTarget: string, headingSlug?: string) => void;
}

export const NoteSplitView: Component<NoteSplitViewProps> = (props) => {
  const [content, setContent] = createSignal('');
  const [title, setTitle] = createSignal('');
  const [lastSavedContent, setLastSavedContent] = createSignal('');
  const [lastSavedTitle, setLastSavedTitle] = createSignal('');
  const [html, setHtml] = createSignal('');
  const [loading, setLoading] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const [successMsg, setSuccessMsg] = createSignal(false);
  const [isCheatSheetOpen, setIsCheatSheetOpen] = createSignal(false);
  const [isBoxModalOpen, setIsBoxModalOpen] = createSignal(false);
  const [isChartModalOpen, setIsChartModalOpen] = createSignal(false);
  const [isImageModalOpen, setIsImageModalOpen] = createSignal(false);
  const [isCustomSlashModalOpen, setIsCustomSlashModalOpen] = createSignal(false);
  const [isDecomposing, setIsDecomposing] = createSignal(false);
  const [isOutlineOpen, setIsOutlineOpen] = createSignal(false);

  // Widoki i regulacja szerokości (Draggable Splitter)
  const [viewMode, setViewMode] = createSignal<'code' | 'split' | 'preview'>('split');
  const [splitRatio, setSplitRatio] = createSignal<number>(50); // % dla edytora kodu
  const [isResizing, setIsResizing] = createSignal(false);

  // IntelliSense & Autocomplete dla linków p{}, wikilinków [[]], atrybutów @task{}, @event{} i komend /
  const [projectNotes, setProjectNotes] = createSignal<any[]>([]);
  const [projectColumns, setProjectColumns] = createSignal<any[]>([]);
  const [calendarEvents, setCalendarEvents] = createSignal<CalendarEvent[]>([]);
  const [cockpitProjects, setCockpitProjects] = createSignal<CockpitProjectSummary[]>([]);
  const [editingNoteEvent, setEditingNoteEvent] = createSignal<CalendarEvent | null>(null);
  const [isNoteEventModalOpen, setIsNoteEventModalOpen] = createSignal(false);
  const [pendingEventRange, setPendingEventRange] = createSignal<{ start: number; end: number } | null>(null);
  const [nvtRefreshNonce, setNvtRefreshNonce] = createSignal(0);
  const [isAutocompleteOpen, setIsAutocompleteOpen] = createSignal(false);
  const [autocompleteItems, setAutocompleteItems] = createSignal<AutocompleteItem[]>([]);
  const [autocompleteIndex, setAutocompleteIndex] = createSignal(0);
  const [autocompletePos, setAutocompletePos] = createSignal<{ top: number; left: number }>({ top: 0, left: 0 });
  const [autocompleteMode, setAutocompleteMode] = createSignal<'notes' | 'headings' | 'tasks' | 'slash' | 'events'>('notes');
  const [autocompleteTrigger, setAutocompleteTrigger] = createSignal<'p' | 'wiki' | 'task' | 'slash' | 'event'>('p');
  const [autocompleteQuery, setAutocompleteQuery] = createSignal('');
  const [autocompleteTargetNoteTitle, setAutocompleteTargetNoteTitle] = createSignal<string>('');
  const [autocompleteTriggerStart, setAutocompleteTriggerStart] = createSignal<number>(0);

  // Lista zadań w projekcie do weryfikacji i wykrywania zadań-widm
  const [projectTasks, setProjectTasks] = createSignal<any[]>([]);

  const fetchProjectNotes = async () => {
    if (!props.projectId) return;
    try {
      const list = await invoke<any[]>('list_notes', { projectId: props.projectId });
      setProjectNotes(list || []);
    } catch (e) {
      console.error('Failed to fetch notes for autocomplete:', e);
    }
  };

  const fetchProjectColumns = async () => {
    if (!props.projectId) return;
    try {
      const cols = await invoke<any[]>('list_columns', { projectId: props.projectId });
      setProjectColumns(cols || []);
    } catch (e) {
      console.error('Failed to fetch columns for task autocomplete:', e);
    }
  };

  const fetchProjectTasks = async () => {
    if (!props.projectId) return;
    try {
      const t = await invoke<any[]>('list_tasks', { projectId: props.projectId });
      setProjectTasks(t || []);
    } catch (e) {
      console.error('Failed to fetch tasks for ghost detection:', e);
    }
  };

  const fetchCalendarEventsForEditor = async () => {
    try {
      const [evList, cockpit] = await Promise.all([
        cockpitService.listCalendarEvents(),
        cockpitService.getCockpitData().catch(() => null),
      ]);
      setCalendarEvents(evList || []);
      if (cockpit?.projects) setCockpitProjects(cockpit.projects);
    } catch (e) {
      console.error('Failed to fetch calendar events for autocomplete:', e);
    }
  };

  createEffect(() => {
    fetchCalendarEventsForEditor();
    if (props.projectId) {
      fetchProjectNotes();
      fetchProjectColumns();
      fetchProjectTasks();
      loadSprints(props.projectId);
    }
  });

  // Pomocnik do synchronizacji stanu checkboxa w edytorze po przesunięciu zadania w Kanbanie
  const syncTaskCheckboxInMemory = (taskId: string, shortId: string | null | undefined, isDone: boolean) => {
    const currentText = content();
    const lines = currentText.split('\n');
    let changed = false;

    const targetId = taskId.toLowerCase();
    const targetShort = shortId?.toLowerCase() || taskId.substring(0, 4).toLowerCase();

    const newLines = lines.map((line) => {
      if (!line.includes('@task{')) return line;
      const lower = line.toLowerCase();
      const matchesId =
        lower.includes(`id=${targetId}`) ||
        lower.includes(`id="${targetId}"`) ||
        lower.includes(`id='${targetId}'`);
      const matchesShort =
        lower.includes(`id=${targetShort}`) ||
        lower.includes(`id="${targetShort}"`) ||
        lower.includes(`id='${targetShort}'`);

      if (matchesId || matchesShort) {
        changed = true;
        const indentLen = line.length - line.trimStart().length;
        const indent = line.substring(0, indentLen);
        const trimmed = line.substring(indentLen);

        let updatedTrimmed = trimmed;
        if (isDone) {
          if (trimmed.startsWith('+[]')) {
            updatedTrimmed = '+[x]' + trimmed.substring(3);
          } else if (trimmed.startsWith('+[\u0020]')) {
            updatedTrimmed = '+[x]' + trimmed.substring(4);
          } else if (trimmed.startsWith('+[/]') || trimmed.startsWith('+[\u007e]')) {
            updatedTrimmed = '+[x]' + trimmed.substring(4);
          }
        } else {
          if (trimmed.startsWith('+[\u0078]') || trimmed.startsWith('+[\u0058]')) {
            updatedTrimmed = '+[]' + trimmed.substring(4);
          }
        }
        return indent + updatedTrimmed;
      }
      return line;
    });

    if (changed) {
      const updated = newLines.join('\n');
      const wasClean = !hasUnsavedChanges();
      setContent(updated);
      if (wasClean) {
        setLastSavedContent(updated);
      }
    }
  };

  // Rejestracja listenera zdarzeń Live-Sync z tablicy Kanban
  onMount(async () => {
    let unlistenMoved: (() => void) | undefined;
    try {
      unlistenMoved = await listen('task-moved', (event: any) => {
        const movedTask: any = event.payload;
        if (movedTask && movedTask.project_id === props.projectId) {
          const isDone = !!movedTask.completed_at;
          syncTaskCheckboxInMemory(movedTask.id, movedTask.short_id, isDone);
          fetchProjectTasks();
        }
      });
    } catch (err) {
      console.error('Failed to attach task-moved listener in NoteSplitView:', err);
    }

    onCleanup(() => {
      unlistenMoved?.();
    });
  });

  // Wykrywanie Zadań-Widm (Ghost Tasks) — referencje @task{id=...} bez rekordu w bazie
  const ghostTasks = () => {
    const tList = projectTasks();
    if (tList.length === 0) return [];
    const text = content();
    const lines = text.split('\n');
    const ghosts: { lineIndex: number; rawTag: string; id: string; title: string }[] = [];

    lines.forEach((line, idx) => {
      if (line.includes('@task{')) {
        const match = line.match(/@task\{([^}\n]*)\}/);
        if (match) {
          const params = match[1];
          let foundId: string | null = null;
          for (const part of params.split(',')) {
            const [k, v] = part.split('=').map((s) => s.trim());
            if (k && k.toLowerCase() === 'id' && v) {
              foundId = v.replace(/["']/g, '');
              break;
            }
          }

          if (foundId) {
            const exists = tList.some(
              (t) => t.id === foundId || (t.short_id && t.short_id.toLowerCase() === foundId!.toLowerCase())
            );
            if (!exists) {
              const taskTitle =
                line
                  .replace(/@task\{[^}]*\}/, '')
                  .replace(/^\s*\+\[[ x~/\\]?\]\s*/, '')
                  .replace(/^\s*[-*]\s*/, '')
                  .trim() || `Zadanie (${foundId})`;
              ghosts.push({ lineIndex: idx, rawTag: match[0], id: foundId, title: taskTitle });
            }
          }
        }
      }
    });

    return ghosts;
  };

  const handleRepairGhostTask = async (ghost: { lineIndex: number; rawTag: string; id: string; title: string }) => {
    if (!props.projectId) return;
    try {
      const startCol = projectColumns().find((c) => c.is_start) || projectColumns()[0];
      if (!startCol) {
        toastStore.error('Brak kolumn w projekcie Kanban');
        return;
      }

      const created: any = await invoke('create_task', {
        projectId: props.projectId,
        columnId: startCol.id,
        title: ghost.title,
        description: `Zadanie utworzone automatycznie z notatki NVT (naprawa zadania-widma: ${ghost.id})`,
        priority: 'medium',
        source: 'nvt_repair',
        assigneeId: null,
        dueDate: null,
        estimatedHours: null,
        sprintId: null,
      });

      const shortId = created.short_id || created.id.substring(0, 4);
      const newTag = `@task{id=${shortId}}`;
      const lines = content().split('\n');
      if (lines[ghost.lineIndex]) {
        lines[ghost.lineIndex] = lines[ghost.lineIndex].replace(ghost.rawTag, newTag);
        const updated = lines.join('\n');
        setContent(updated);
        handleSave(true);
      }

      await fetchProjectTasks();
      toastStore.success(`Utworzono zadanie "${ghost.title}" w Kanbanie!`);
    } catch (err) {
      console.error('Failed to repair ghost task:', err);
      toastStore.error('Nie udało się utworzyć zadania w Kanbanie');
    }
  };

  const handleRemoveGhostTask = (ghost: { lineIndex: number; rawTag: string; id: string; title: string }) => {
    const lines = content().split('\n');
    if (lines[ghost.lineIndex]) {
      lines[ghost.lineIndex] = lines[ghost.lineIndex].replace(ghost.rawTag, '').trimEnd();
      setContent(lines.join('\n'));
      toastStore.info('Usunięto odnośnik do zadania-widma');
    }
  };

  let textareaRef: HTMLTextAreaElement | undefined;
  let containerRef: HTMLDivElement | undefined;
  let previewPaneRef: HTMLDivElement | undefined;

  let loadedNoteId: string | null = null;

  const loadNote = async (id: string) => {
    if (loadedNoteId && loadedNoteId !== id && hasUnsavedChanges() && !saving()) {
      const prevId = loadedNoteId;
      const prevTitle = title();
      const prevContent = content();
      try {
        await invoke('update_note', {
          noteId: prevId,
          title: prevTitle,
          content: prevContent,
        });
      } catch (err) {
        console.warn('Autosave before note switch failed:', err);
      }
    }
    loadedNoteId = id;
    setLoading(true);
    setSuccessMsg(false);
    try {
      const note: any = await invoke('get_note', { noteId: id });
      setTitle(note.title);
      setContent(note.content);
      setLastSavedTitle(note.title);
      setLastSavedContent(note.content);
    } catch (e) {
      console.error('Failed to load note:', e);
      toastStore.error('Nie udało się załadować notatki');
    } finally {
      setLoading(false);
    }
  };

  const hasUnsavedChanges = () =>
    (content() !== lastSavedContent() || title() !== lastSavedTitle()) && !loading();

  // Załadowanie notatki przy zmianie ID
  createEffect(() => {
    const id = props.noteId;
    if (id) {
      loadNote(id);
    }
  });

  // Renderowanie NVT (Debounced)
  createEffect(() => {
    const text = content();
    void nvtRefreshNonce();
    if (loading()) return;
    const timer = setTimeout(() => {
      invoke<string>('parse_nvt_content', { content: text, projectId: props.projectId })
        .then((res) => setHtml(res))
        .catch((err) => console.error('Parse NVT error:', err));
    }, 200);
    return () => clearTimeout(timer);
  });

  // Zastosowanie dyrektywy font_base{} i renderowanie interaktywnych diagramów Mermaid w podglądzie
  createEffect(() => {
    const _html = html();
    if (!_html) return;
    setTimeout(async () => {
      try {
        const previewEl = previewPaneRef;
        if (previewEl) {
          const fontEl = previewEl.querySelector('[data-font-base]') as HTMLElement | null;
          previewEl.style.fontSize = fontEl?.dataset.fontBase ? `${fontEl.dataset.fontBase}px` : '';
          await renderMermaidDiagrams(previewEl);
        }
      } catch (err) {
        console.warn('NoteSplitView Mermaid render error:', err);
      }
    }, 60);
  });

  // Inteligentny Autozapis z debouncem (2.5s)
  createEffect(() => {
    // Odczytujemy stan reaktywny, by zarejestrować subskrypcję
    content();
    title();
    if (loading() || !props.noteId || !hasUnsavedChanges()) return;

    const timer = setTimeout(() => {
      if (hasUnsavedChanges() && !saving()) {
        handleSave(true); // cichy autozapis w tle
      }
    }, 2500);

    return () => clearTimeout(timer);
  });

  const handleSave = async (silent: boolean = false) => {
    setSaving(true);
    setSuccessMsg(false);
    try {
      const updatedNote: any = await invoke('update_note', {
        noteId: props.noteId,
        title: title(),
        content: content(),
      });
      setLastSavedTitle(title());
      setLastSavedContent(content());

      // Jeśli backend uzupełnił nowe zadania o @task{id=...}, zaktualizuj edytor
      if (updatedNote && updatedNote.content && updatedNote.content !== content()) {
        setContent(updatedNote.content);
        setLastSavedContent(updatedNote.content);
      }
      props.onSave?.();
      setSuccessMsg(true);
      if (!silent) {
        toastStore.success('Zapisano dokument NVT');
      }
      setTimeout(() => setSuccessMsg(false), 2000);
    } catch (e) {
      console.error('Failed to save note', e);
      if (!silent) {
        toastStore.error('Błąd zapisu notatki');
      }
    } finally {
      setSaving(false);
    }
  };

  // Dynamiczny Spis Treści (Outline Headings)
  const headings = () => {
    const text = content();
    const lines = text.split('\n');
    const result: { level: number; text: string; slug: string }[] = [];
    lines.forEach((line) => {
      const match = line.match(/^(#{1,3})\s+(.+)$/);
      if (match) {
        const level = match[1].length;
        const hText = match[2].trim();
        const slug = hText.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
        result.push({ level, text: hText, slug });
      }
    });
    return result;
  };

  const jumpToHeading = (slug: string) => {
    const headingEl = previewPaneRef?.querySelector(`#heading-${slug}`);
    if (headingEl) {
      headingEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      headingEl.classList.add('nvt-heading-highlight');
      setTimeout(() => headingEl.classList.remove('nvt-heading-highlight'), 1800);
    }
  };

  // Logika wykrywania i obsługi autouzupełniania IntelliSense dla p{}, [[...]], @task{} oraz /
  const checkAutocomplete = () => {
    if (!textareaRef) return;
    const cursorPos = textareaRef.selectionStart;
    const text = content();
    const textBefore = text.substring(0, cursorPos);

    const lastNewline = textBefore.lastIndexOf('\n');
    const currentLineBefore = lastNewline === -1 ? textBefore : textBefore.substring(lastNewline + 1);

    // 1. Sprawdzamy atrybuty zadania @task{...} na bieżącej linii
    const taskMatch = currentLineBefore.match(/(?:^|[^\w_])@task\{([^}\n]*)$/);
    if (taskMatch) {
      const innerRaw = taskMatch[1];
      const triggerLen = 6; // "@task{"
      const tagStart = cursorPos - innerRaw.length - triggerLen;

      setAutocompleteTrigger('task');
      setAutocompleteMode('tasks');
      setAutocompleteTriggerStart(tagStart);
      setAutocompleteTargetNoteTitle('');

      const parts = innerRaw.split(',');
      const activeAttrRaw = parts[parts.length - 1].trim();
      const activeAttr = activeAttrRaw.toLowerCase();
      setAutocompleteQuery(activeAttr);

      // Kolumny Kanban
      const colItems: AutocompleteItem[] = projectColumns().map((col) => ({
        id: `col-${col.id}`,
        type: 'task',
        title: `column="${col.name}"`,
        subtitle: `Kolumna Kanban: ${col.name} ${col.is_done ? '(Zakończone)' : '(W toku)'}`,
        badge: col.name,
        badgeColor: col.color ? undefined : '56, 189, 248',
        iconType: 'column',
        insertTarget: `column="${col.name}"`,
      }));

      // Priorytety
      const prioItems: AutocompleteItem[] = [
        {
          id: 'prio-critical',
          type: 'task',
          title: 'priority=critical',
          subtitle: 'P0 — Krytyczny / Blokujący',
          badge: 'Critical',
          badgeColor: '244, 63, 94',
          iconType: 'priority',
          insertTarget: 'priority=critical',
        },
        {
          id: 'prio-high',
          type: 'task',
          title: 'priority=high',
          subtitle: 'P1 — Wysoki priorytet',
          badge: 'High',
          badgeColor: '249, 115, 22',
          iconType: 'priority',
          insertTarget: 'priority=high',
        },
        {
          id: 'prio-medium',
          type: 'task',
          title: 'priority=medium',
          subtitle: 'P2 — Standardowy / Średni',
          badge: 'Medium',
          badgeColor: '234, 179, 8',
          iconType: 'priority',
          insertTarget: 'priority=medium',
        },
        {
          id: 'prio-low',
          type: 'task',
          title: 'priority=low',
          subtitle: 'P3 — Niski priorytet',
          badge: 'Low',
          badgeColor: '59, 130, 246',
          iconType: 'priority',
          insertTarget: 'priority=low',
        },
      ];

      // Sprinty
      const sprintItems: AutocompleteItem[] = [
        {
          id: 'sprint-active',
          type: 'task',
          title: 'sprint="active"',
          subtitle: 'Przypisz do bieżącego aktywnego sprintu',
          badge: 'Active Sprint',
          badgeColor: '245, 158, 11',
          iconType: 'sprint',
          insertTarget: 'sprint="active"',
        },
        ...sprints().map((s) => ({
          id: `sprint-${s.id}`,
          type: 'task' as const,
          title: `sprint="${s.name}"`,
          subtitle: s.goal || 'Sprint projektu',
          badge: s.is_active ? 'Aktywny' : 'Sprint',
          badgeColor: '245, 158, 11',
          iconType: 'sprint' as const,
          insertTarget: `sprint="${s.name}"`,
        })),
      ];

      // Estymacja godzinowa
      const hourItems: AutocompleteItem[] = [
        {
          id: 'hours-1',
          type: 'task',
          title: 'estimated_hours=1',
          subtitle: 'Szacowany nakład pracy: 1 godzina',
          badge: '1h',
          badgeColor: '129, 140, 248',
          iconType: 'atom',
          insertTarget: 'estimated_hours=1',
        },
        {
          id: 'hours-2',
          type: 'task',
          title: 'estimated_hours=2',
          subtitle: 'Szacowany nakład pracy: 2 godziny',
          badge: '2h',
          badgeColor: '129, 140, 248',
          iconType: 'atom',
          insertTarget: 'estimated_hours=2',
        },
        {
          id: 'hours-4',
          type: 'task',
          title: 'estimated_hours=4',
          subtitle: 'Szacowany nakład pracy: 4 godziny',
          badge: '4h',
          badgeColor: '129, 140, 248',
          iconType: 'atom',
          insertTarget: 'estimated_hours=4',
        },
        {
          id: 'hours-8',
          type: 'task',
          title: 'estimated_hours=8',
          subtitle: 'Szacowany nakład pracy: 1 dzień (8h)',
          badge: '8h',
          badgeColor: '129, 140, 248',
          iconType: 'atom',
          insertTarget: 'estimated_hours=8',
        },
      ];

      const allTaskItems = [...colItems, ...prioItems, ...sprintItems, ...hourItems];
      const filtered = activeAttr
        ? allTaskItems.filter(
            (it) =>
              it.insertTarget.toLowerCase().includes(activeAttr) ||
              it.title.toLowerCase().includes(activeAttr) ||
              (it.badge && it.badge.toLowerCase().includes(activeAttr))
          )
        : allTaskItems;

      setAutocompleteItems(filtered);
      setAutocompleteIndex(0);
      positionAutocompletePopup(cursorPos);
      setIsAutocompleteOpen(true);
      return;
    }

    // 1b. Sprawdzamy referencje wydarzeń kalendarza @event{...} na bieżącej linii
    const eventMatch = currentLineBefore.match(/(?:^|[^\w_])@event\{([^}\n]*)$/);
    if (eventMatch) {
      const q = eventMatch[1].trim().toLowerCase();
      const triggerLen = 7; // "@event{"
      const tagStart = cursorPos - eventMatch[1].length - triggerLen;

      setAutocompleteTrigger('event');
      setAutocompleteMode('events');
      setAutocompleteTriggerStart(tagStart);
      setAutocompleteTargetNoteTitle('');
      setAutocompleteQuery(q);

      const evItems: AutocompleteItem[] = calendarEvents()
        .filter((ev) => {
          if (!q) return true;
          return (
            ev.title.toLowerCase().includes(q) ||
            (ev.short_id || '').toLowerCase().includes(q) ||
            (ev.location || '').toLowerCase().includes(q) ||
            ev.event_date.toLowerCase().includes(q)
          );
        })
        .sort((a, b) => {
          // Preferuj wydarzenia z bieżącego projektu na górze listy
          const aMatch = a.project_id === props.projectId ? 0 : 1;
          const bMatch = b.project_id === props.projectId ? 0 : 1;
          if (aMatch !== bMatch) return aMatch - bMatch;
          return a.event_date.localeCompare(b.event_date);
        })
        .map((ev) => ({
          id: `ev-${ev.id}`,
          type: 'event',
          title: ev.title,
          subtitle: `${formatEventTimeRange(ev)}${ev.location ? ` • ${ev.location}` : ''}`,
          badge: ev.short_id ? `@${ev.short_id}` : ev.event_date.slice(0, 10),
          badgeColor: '56, 189, 248',
          iconType: 'calendar',
          insertTarget: ev.short_id || ev.id,
        }));

      const newEvAction: AutocompleteItem = {
        id: 'act-new-event',
        type: 'event',
        title: '+ Utwórz nowe wydarzenie w kalendarzu...',
        subtitle: 'Otwórz modal dodawania wydarzenia z zakresem godzin lub wielodniowym',
        badge: 'Nowe',
        badgeColor: '16, 185, 129',
        iconType: 'calendar',
        insertTarget: '',
        action: () => {
          setPendingEventRange({
            start: tagStart,
            end: cursorPos + (text.substring(cursorPos).startsWith('}') ? 1 : 0),
          });
          setEditingNoteEvent(null);
          setIsNoteEventModalOpen(true);
        },
      };

      setAutocompleteItems([...evItems, newEvAction]);
      setAutocompleteIndex(0);
      positionAutocompletePopup(cursorPos);
      setIsAutocompleteOpen(true);
      return;
    }

    // 2. Sprawdzamy szybkie komendy Slash / na początku linii lub po białym znaku
    const slashMatch = currentLineBefore.match(/(?:^|\s)\/([a-zA-Z0-9_-]*)$/);
    if (slashMatch) {
      const q = slashMatch[1].toLowerCase();
      const triggerLen = q.length + 1; // "/" + query
      const tagStart = cursorPos - triggerLen;

      setAutocompleteTrigger('slash');
      setAutocompleteMode('slash');
      setAutocompleteTriggerStart(tagStart);
      setAutocompleteQuery(q);
      setAutocompleteTargetNoteTitle('');

      const cmds = getAllSlashCommands();
      const filteredCmds: AutocompleteItem[] = cmds
        .filter((c) => !q || c.trigger.toLowerCase().includes(q) || c.title.toLowerCase().includes(q))
        .map((c) => ({
          id: c.id,
          type: 'slash',
          title: `/${c.trigger} — ${c.title}`,
          subtitle: c.subtitle,
          badge: c.badge,
          badgeColor: c.badgeColor,
          iconType: c.iconType,
          insertTarget: c.template,
        }));

      const actionItems: AutocompleteItem[] = [
        {
          id: 'act-custom-slash',
          type: 'slash',
          title: '/custom — Dostosuj komendy Slash (/)',
          subtitle: 'Zarządzaj szablonami i twórz własne snippet-y NVT',
          badge: 'Settings',
          badgeColor: '245, 158, 11',
          iconType: 'tip',
          insertTarget: '',
          action: () => setIsCustomSlashModalOpen(true),
        },
        {
          id: 'act-box-modal',
          type: 'slash',
          title: '/box-creator — Kreator zaawansowanego Boxa',
          subtitle: 'Otwórz wizualny kreator wyróżnionego panelu z ikoną Lucide',
          badge: 'Modal',
          badgeColor: '192, 132, 252',
          iconType: 'box',
          insertTarget: '',
          action: () => setIsBoxModalOpen(true),
        },
        {
          id: 'act-chart-modal',
          type: 'slash',
          title: '/chart-creator — Kreator Wykresów',
          subtitle: 'Wizualne konfigurowanie metryk i sprintu ze SQLite',
          badge: 'Modal',
          badgeColor: '168, 85, 247',
          iconType: 'chart',
          insertTarget: '',
          action: () => setIsChartModalOpen(true),
        },
      ];

      const matchingActions = actionItems.filter(
        (a) => !q || a.title.toLowerCase().includes(q) || a.subtitle?.toLowerCase().includes(q)
      );

      setAutocompleteItems([...filteredCmds, ...matchingActions]);
      setAutocompleteIndex(0);
      positionAutocompletePopup(cursorPos);
      setIsAutocompleteOpen(true);
      return;
    }

    // 3. Sprawdzamy otwarte p{ lub [[ na bieżącej linii
    const pMatch = currentLineBefore.match(/(?:^|[^\w_])p\{([^}\n]*)$/);
    const wikiMatch = currentLineBefore.match(/(?:^|[^\w_])\[\[([^\]\n]*)$/);

    if (pMatch || wikiMatch) {
      const isP = !!pMatch;
      const match = isP ? pMatch! : wikiMatch!;
      const innerRaw = match[1];
      const triggerLen = 2; // "p{" lub "[["
      const tagStart = cursorPos - innerRaw.length - triggerLen;

      setAutocompleteTrigger(isP ? 'p' : 'wiki');
      setAutocompleteTriggerStart(tagStart);

      if (innerRaw.includes('#')) {
        const parts = innerRaw.split('#');
        const notePart = parts[0].trim();
        const headingPart = parts.slice(1).join('#').trim().toLowerCase();

        setAutocompleteMode('headings');
        setAutocompleteQuery(headingPart);

        if (!notePart) {
          // p{#...} - nagłówki bieżącego dokumentu
          setAutocompleteTargetNoteTitle(title() || 'Bieżący dokument');
          const hList = headings();
          const filtered: AutocompleteItem[] = hList
            .filter((h) => !headingPart || h.text.toLowerCase().includes(headingPart) || h.slug.includes(headingPart))
            .map((h) => ({
              id: `h-${h.slug}`,
              type: 'heading' as const,
              title: h.text,
              subtitle: `#heading-${h.slug}`,
              badge: `H${h.level}`,
              level: h.level,
              insertTarget: `#${h.text}`,
            }));
          setAutocompleteItems(filtered);
        } else {
          // p{InnaNotatka#...} - nagłówki innej notatki
          const targetNote = projectNotes().find(
            (n) =>
              n.title.toLowerCase() === notePart.toLowerCase() ||
              n.title.toLowerCase().replace(/\s+/g, '-') === notePart.toLowerCase().replace(/\s+/g, '-')
          );
          if (targetNote) {
            setAutocompleteTargetNoteTitle(targetNote.title);
            const hList = extractHeadingsFromText(targetNote.content || '');
            const filtered: AutocompleteItem[] = hList
              .filter((h) => !headingPart || h.text.toLowerCase().includes(headingPart) || h.slug.includes(headingPart))
              .map((h) => ({
                id: `h-${h.slug}`,
                type: 'heading' as const,
                title: h.text,
                subtitle: `#heading-${h.slug}`,
                badge: `H${h.level}`,
                level: h.level,
                insertTarget: `${targetNote.title}#${h.text}`,
              }));
            setAutocompleteItems(filtered);
          } else {
            setAutocompleteItems([]);
          }
        }
      } else {
        // Wybór notatki
        const q = innerRaw.trim().toLowerCase();
        setAutocompleteMode('notes');
        setAutocompleteQuery(q);
        setAutocompleteTargetNoteTitle('');

        const filteredNotes: AutocompleteItem[] = projectNotes()
          .filter((n) => {
            if (!q) return true;
            const t = n.title.toLowerCase();
            const f = (n.folder || '').toLowerCase();
            return t.includes(q) || f.includes(q);
          })
          .map((n) => ({
            id: n.id,
            type: 'note' as const,
            title: n.title,
            subtitle: n.folder ? `Folder: ${n.folder}` : (n.file_path || 'Notatka projektu'),
            badge: n.file_path?.endsWith('.md') ? '.md' : n.file_path?.endsWith('.txt') ? '.txt' : '.nvt',
            insertTarget: n.title,
          }));

        setAutocompleteItems(filteredNotes);
      }

      setAutocompleteIndex(0);
      positionAutocompletePopup(cursorPos);
      setIsAutocompleteOpen(true);
      return;
    }

    setIsAutocompleteOpen(false);
  };

  const positionAutocompletePopup = (cursorPos: number) => {
    if (!textareaRef) return;
    const coords = getCaretCoordinates(textareaRef, cursorPos);
    const rect = textareaRef.getBoundingClientRect();

    let top = rect.top + coords.top - textareaRef.scrollTop + coords.height + 4;
    let left = rect.left + coords.left - textareaRef.scrollLeft;

    if (left + 385 > window.innerWidth) {
      left = window.innerWidth - 395;
    }
    if (left < 10) left = 10;
    if (top + 300 > window.innerHeight) {
      top = Math.max(10, rect.top + coords.top - textareaRef.scrollTop - 310);
    }

    setAutocompletePos({ top, left });
  };

  const handleAutocompleteSelect = (item: AutocompleteItem) => {
    if (!textareaRef) return;
    const cursorPos = textareaRef.selectionStart;
    const start = autocompleteTriggerStart();
    const trigger = autocompleteTrigger();

    const text = content();
    const afterCursor = text.substring(cursorPos);

    if (trigger === 'slash') {
      setIsAutocompleteOpen(false);
      if (item.action) {
        // Usunięcie wpisanego /query przed wywołaniem akcji modala
        const updated = text.substring(0, start) + text.substring(cursorPos);
        setContent(updated);
        item.action();
        return;
      }

      const replacement = item.insertTarget;
      const updated = text.substring(0, start) + replacement + text.substring(cursorPos);
      setContent(updated);

      setTimeout(() => {
        if (textareaRef) {
          textareaRef.focus();
          const newPos = start + replacement.length;
          textareaRef.selectionStart = newPos;
          textareaRef.selectionEnd = newPos;
        }
      }, 0);
      return;
    }

    if (trigger === 'task') {
      // Wyciągamy to, co było wpisane wewnątrz @task{ do pozycji kursora
      const insideTask = text.substring(start + 6, cursorPos);
      const lastComma = insideTask.lastIndexOf(',');
      const prefixInside = lastComma !== -1 ? insideTask.substring(0, lastComma + 1).trimEnd() + ', ' : '';
      const hasClosingBrace = afterCursor.trimStart().startsWith('}');

      const insertedAttribute = item.insertTarget;
      const suffix = hasClosingBrace ? '' : '}';
      const replacement = `@task{${prefixInside}${insertedAttribute}${suffix}`;

      let end = cursorPos;
      if (hasClosingBrace) {
        const braceOffset = afterCursor.indexOf('}');
        end = cursorPos + braceOffset + 1;
      }

      const updated = text.substring(0, start) + replacement + text.substring(end);
      setContent(updated);
      setIsAutocompleteOpen(false);

      setTimeout(() => {
        if (textareaRef) {
          textareaRef.focus();
          const newPos = start + replacement.length;
          textareaRef.selectionStart = newPos;
          textareaRef.selectionEnd = newPos;
        }
      }, 0);
      return;
    }

    if (trigger === 'event') {
      setIsAutocompleteOpen(false);
      if (item.action) {
        item.action();
        return;
      }
      const hasClosing = afterCursor.startsWith('}');
      const replacement = `@event{${item.insertTarget}}`;
      const end = cursorPos + (hasClosing ? 1 : 0);
      const updated = text.substring(0, start) + replacement + text.substring(end);
      setContent(updated);

      setTimeout(() => {
        if (textareaRef) {
          textareaRef.focus();
          const newPos = start + replacement.length;
          textareaRef.selectionStart = newPos;
          textareaRef.selectionEnd = newPos;
        }
      }, 0);
      return;
    }

    // Dla p{} oraz [[...]]
    const hasClosingP = trigger === 'p' && afterCursor.startsWith('}');
    const hasClosingWiki = trigger === 'wiki' && afterCursor.startsWith(']]');

    let replacement = '';
    if (trigger === 'p') {
      replacement = `p{${item.insertTarget}}`;
    } else {
      replacement = `[[${item.insertTarget}]]`;
    }

    const end = cursorPos + (hasClosingP ? 1 : hasClosingWiki ? 2 : 0);
    const updated = text.substring(0, start) + replacement + text.substring(end);
    setContent(updated);

    setIsAutocompleteOpen(false);

    setTimeout(() => {
      if (textareaRef) {
        textareaRef.focus();
        const newPos = start + replacement.length;
        textareaRef.selectionStart = newPos;
        textareaRef.selectionEnd = newPos;
      }
    }, 0);
  };

  const handleAutocompleteKeyDown = (e: KeyboardEvent): boolean => {
    if (!isAutocompleteOpen()) return false;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const len = autocompleteItems().length;
      if (len > 0) {
        setAutocompleteIndex((prev) => (prev + 1) % len);
      }
      return true;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const len = autocompleteItems().length;
      if (len > 0) {
        setAutocompleteIndex((prev) => (prev - 1 + len) % len);
      }
      return true;
    }

    if (e.key === 'Enter' || e.key === 'Tab') {
      const items = autocompleteItems();
      if (items.length > 0) {
        e.preventDefault();
        const selected = items[autocompleteIndex()] || items[0];
        handleAutocompleteSelect(selected);
        return true;
      }
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setIsAutocompleteOpen(false);
      return true;
    }

    return false;
  };


  // Wstawianie tekstu z paska narzędzi
  const insertSnippet = (prefix: string, suffix: string = '') => {
    if (!textareaRef) return;
    const start = textareaRef.selectionStart;
    const end = textareaRef.selectionEnd;
    const current = content();
    const selected = current.substring(start, end);
    const placeholder = suffix ? 'tekst' : '';
    const replacement = prefix + (selected || placeholder) + suffix;
    const updated = current.substring(0, start) + replacement + current.substring(end);
    setContent(updated);

    // Ustaw kursor za wstawionym elementem
    setTimeout(() => {
      if (textareaRef) {
        textareaRef.focus();
        textareaRef.selectionStart = prefix.length ? start + prefix.length : start;
        textareaRef.selectionEnd = start + replacement.length;
      }
    }, 0);
  };

  // Obsługa interaktywnych elementów w podglądzie (checkboxy oraz linki grafu)
  const handlePreviewClick = async (e: MouseEvent) => {
    const target = e.target as HTMLElement;

    // 1. Sprawdź kliknięcie w link do notatki lub nagłówka (.nvt-point-link)
    const pointLink = target.closest('.nvt-point-link') as HTMLElement | null;
    if (pointLink) {
      e.preventDefault();
      const targetSlug = pointLink.getAttribute('data-target') || '';
      const noteSlug = pointLink.getAttribute('data-note') || '';
      const headingSlug = pointLink.getAttribute('data-heading') || '';

      // Link do nagłówka w tej samej notatce
      if (headingSlug && (!noteSlug || noteSlug === props.noteId)) {
        const headingEl = previewPaneRef?.querySelector(`#heading-${headingSlug}`);
        if (headingEl) {
          headingEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          headingEl.classList.add('nvt-heading-highlight');
          setTimeout(() => headingEl.classList.remove('nvt-heading-highlight'), 1800);
          return;
        }
      }

      // Link do innej notatki lub nagłówka w innej notatce
      if (props.onNavigateNote) {
        props.onNavigateNote(noteSlug || targetSlug, headingSlug);
      }
      return;
    }

    // 1b. Sprawdź kliknięcie w referencję wydarzenia kalendarza (.nvt-event-chip lub .nvt-cal-row)
    const eventChip = target.closest('.nvt-event-chip, .nvt-cal-row') as HTMLElement | null;
    if (eventChip) {
      const evId = eventChip.getAttribute('data-event-id') || eventChip.getAttribute('data-event-query') || '';
      if (evId) {
        try {
          const ev = await cockpitService.getCalendarEvent(evId);
          if (ev) {
            setPendingEventRange(null);
            setEditingNoteEvent(ev);
            setIsNoteEventModalOpen(true);
          } else {
            toastStore.warning(`Nie znaleziono wydarzenia „${evId}” w kalendarzu`);
          }
        } catch (err) {
          console.error('Failed to fetch event from NVT chip:', err);
        }
      }
      return;
    }

    // 2. Sprawdź kliknięcie w checkbox zadania
    const checkboxContainer = target.closest('.nvt-checkbox') as HTMLElement | null;
    if (!checkboxContainer) return;

    const taskId = checkboxContainer.getAttribute('data-task-id');
    if (taskId) {
      try {
        await invoke('toggle_nvt_task', {
          taskId,
          noteId: props.noteId,
        });
        // Odśwież treść notatki, by zsynchronizować stan +[x] / +[] w edytorze
        await loadNote(props.noteId);
        props.onSave?.();
      } catch (err) {
        console.error('Failed to toggle task from NVT checkbox:', err);
      }
    }
  };

  // AI Dekompozycja / ekstrakcja zadań do NVT
  const handleDecomposeAi = async () => {
    const text = content().trim();
    if (!text) {
      toastStore.warning('Notatka jest pusta — brak treści do dekompozycji');
      return;
    }
    setIsDecomposing(true);
    try {
      const extracted: string[] = await invoke('ai_extract_tasks_from_note', { noteContent: text });
      if (extracted && extracted.length > 0) {
        const taskSnippets = extracted
          .map(t => t.trim().replace(/^(?:\+\[[ xX]?\]|- \[[ xX]?\]|\*\s+|-\s+|•\s+)/, '').trim())
          .filter(Boolean)
          .map(t => `+[] ${t} @task{priority=medium}`)
          .join('\n');
        const updated = content().trimEnd() + '\n\n## ⚡ Wygenerowane Atomy Zadań (AI):\n' + taskSnippets + '\n';
        setContent(updated);
        toastStore.success(`AI zidentyfikowało ${extracted.length} atomów zadań i wstawiło je do dokumentu!`);
      } else {
        toastStore.info('AI nie wykryło jednoznacznych zadań w treści');
      }
    } catch (err: any) {
      console.warn('AI Decompose fallback:', err);
      toastStore.info('AI podpowiedź: sformatuj sekcje jako akcje lub sprawdź konfigurację AI');
    } finally {
      setIsDecomposing(false);
    }
  };

  // Obsługa przesuwania splitterem (Draggable Resizer)
  const startResizing = (e: PointerEvent) => {
    e.preventDefault();
    setIsResizing(true);

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (!containerRef) return;
      const rect = containerRef.getBoundingClientRect();
      const clientX = moveEvent.clientX;
      const rawPercent = ((clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(80, Math.max(20, Math.round(rawPercent)));
      setSplitRatio(clamped);
    };

    const onPointerUp = () => {
      setIsResizing(false);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  // Obsługa przeciągania i upuszczania notatek z listy na edytor (Drag & Drop -> p{...})
  const [isDragOverEditor, setIsDragOverEditor] = createSignal(false);

  const handleEditorDragOver = (e: DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    setIsDragOverEditor(true);
  };

  const handleEditorDragLeave = (e: DragEvent) => {
    const currentTarget = e.currentTarget as HTMLElement;
    const relatedTarget = e.relatedTarget as HTMLElement | null;
    if (!currentTarget.contains(relatedTarget)) {
      setIsDragOverEditor(false);
    }
  };

  // Obsługa wklejania obrazków ze schowka (Ctrl+V np. zrzut ekranu)
  const handleEditorPaste = async (e: ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (!file) continue;

        const reader = new FileReader();
        reader.onload = async (evt) => {
          const base64Url = evt.target?.result as string;
          if (!base64Url) return;

          let imgSrc = base64Url;
          if (props.projectId) {
            try {
              const res: any = await invoke('save_project_image', {
                projectId: props.projectId,
                folder: 'images',
                fileName: `pasted_${Date.now()}.png`,
                base64Data: base64Url,
                createNote: false,
              });
              imgSrc = res.asset_url || res.relative_path;
              toastStore.success('Zapisano wklejoną grafikę w projekcie');
            } catch (err) {
              console.warn('Could not save pasted image to assets:', err);
              toastStore.info('Wklejono grafikę w trybie osadzonym');
            }
          }

          insertSnippet(`\nimage{src="${imgSrc}", width=520, align=center, scale=1.0, shadow=true, radius=10}\n`);
        };
        reader.readAsDataURL(file);
        return;
      }
    }
  };

  const handleEditorDrop = (e: DragEvent) => {
    setIsDragOverEditor(false);

    const noteRaw = e.dataTransfer?.getData('application/noven-note');
    const noteId = e.dataTransfer?.getData('application/noven-note-id');
    const textPlain = e.dataTransfer?.getData('text/plain');
    const files = e.dataTransfer?.files;

    let linkToInsert = '';

    if (noteRaw) {
      try {
        const noteData = JSON.parse(noteRaw);
        linkToInsert = `p{${noteData.title}}`;
      } catch {
        // fallback
      }
    } else if (files && files.length > 0) {
      let hasImage = false;
      const otherItems: string[] = [];

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const lower = f.name.toLowerCase();
        if (
          f.type.startsWith('image/') ||
          lower.endsWith('.png') ||
          lower.endsWith('.jpg') ||
          lower.endsWith('.jpeg') ||
          lower.endsWith('.webp') ||
          lower.endsWith('.svg') ||
          lower.endsWith('.gif')
        ) {
          hasImage = true;
          const reader = new FileReader();
          reader.onload = async (evt) => {
            const base64Url = evt.target?.result as string;
            if (!base64Url) return;
            let imgSrc = base64Url;
            if (props.projectId) {
              try {
                const res: any = await invoke('save_project_image', {
                  projectId: props.projectId,
                  folder: 'images',
                  fileName: f.name,
                  base64Data: base64Url,
                  createNote: false,
                });
                imgSrc = res.asset_url || res.relative_path;
                toastStore.success(`Zapisano grafikę "${f.name}" w projekcie`);
              } catch (err) {
                console.warn('Could not save dropped image to assets:', err);
              }
            }
            insertSnippet(`\nimage{src="${imgSrc}", width=520, align=center, scale=1.0, shadow=true, radius=10}\n`);
          };
          reader.readAsDataURL(f);
        } else if (lower.endsWith('.nvt') || lower.endsWith('.md') || lower.endsWith('.txt')) {
          otherItems.push(`p{${f.name}}`);
        } else {
          otherItems.push(`p{${f.name}}`);
        }
      }

      if (hasImage && otherItems.length === 0) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      linkToInsert = otherItems.join(' ');
    } else if (textPlain && textPlain.startsWith('p{')) {
      linkToInsert = textPlain;
    } else if (noteId) {
      linkToInsert = `p{${noteId}}`;
    }

    if (linkToInsert) {
      e.preventDefault();
      e.stopPropagation();

      const textarea = textareaRef;
      if (textarea) {
        let insertPos = textarea.selectionStart ?? content().length;

        // Próba ustalenia punktu wstawienia z kursora myszy
        if (typeof (document as any).caretRangeFromPoint === 'function') {
          const range = (document as any).caretRangeFromPoint(e.clientX, e.clientY);
          if (range) {
            insertPos = range.startOffset;
          }
        } else if (typeof (document as any).caretPositionFromPoint === 'function') {
          const pos = (document as any).caretPositionFromPoint(e.clientX, e.clientY);
          if (pos && typeof pos.offset === 'number') {
            insertPos = pos.offset;
          }
        }

        const curVal = content();
        const safePos = Math.max(0, Math.min(insertPos, curVal.length));

        const before = curVal.substring(0, safePos);
        const after = curVal.substring(safePos);

        const prefix = before.length > 0 && !before.endsWith(' ') && !before.endsWith('\n') ? ' ' : '';
        const suffix = after.length > 0 && !after.startsWith(' ') && !after.startsWith('\n') ? ' ' : '';

        const insertedSnippet = prefix + linkToInsert + suffix;
        const updated = before + insertedSnippet + after;

        setContent(updated);

        setTimeout(() => {
          textarea.focus();
          const nextCaret = safePos + insertedSnippet.length;
          textarea.selectionStart = nextCaret;
          textarea.selectionEnd = nextCaret;
        }, 0);

        toastStore.success(`Wstawiono odnośnik do notatki: ${linkToInsert}`);
      }
    }
  };

  // Statystyki dokumentu (Live Telemetry & Meta)
  const wordsCount = () => {
    const text = content().trim();
    return text ? text.split(/\s+/).length : 0;
  };

  const atomsCount = () => {
    const matches = content().match(/(@task\{|\+\[\s*\]|\+\[x\])/g);
    return matches ? matches.length : 0;
  };

  const linksCount = () => {
    const matches = content().match(/\[\[.+?\]\]/g);
    return matches ? matches.length : 0;
  };

  return (
    <div class="note-split-view">
      {/* 1. Header Bar: Tytuł, Telemetria AST, Statystyki, Przełącznik Widoków & Akcje */}
      <div class="note-header-bar">
        <div class="note-title-wrapper" title={title() || 'Tytuł notatki'}>
          <input 
            type="text" 
            value={title()} 
            onInput={(e) => setTitle(e.currentTarget.value)} 
            class="note-title-input"
            placeholder="Tytuł notatki (Krystalizacja)"
            disabled={loading()}
          />
        </div>

        <div class="note-header-actions">
          {/* Telemetria AST (Zgodna ze Stitch) */}
          <div class="ast-pill" title="JIT parser NovumText — walidacja AST">
            <span class="ast-dot-ping"></span>
            <span>AST Validated</span>
            <span style="opacity: 0.4;">•</span>
            <span style="color: var(--text-muted);">0.12ms JIT</span>
          </div>

          {/* Statystyki dokumentu */}
          <div class="doc-meta-stats" title="Liczba słów, atomów zadań i powiązań grafu">
            <span><strong>{wordsCount()}</strong> słów</span>
            <span style="opacity: 0.3;">/</span>
            <span><strong>{atomsCount()}</strong> Atomów</span>
            <span style="opacity: 0.3;">/</span>
            <span><strong style="color: #c0c1ff;">{linksCount()}</strong> Linki</span>
          </div>

          {/* Przełącznik trybu podglądu (Kod / Podzielony / Podgląd) */}
          <div class="view-mode-pill-group" title="Przełącz układ widoku">
            <button 
              type="button"
              class={`view-mode-btn ${viewMode() === 'code' ? 'active' : ''}`}
              onClick={() => setViewMode('code')}
              style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}
            >
              <Code2 size={13} />
              <span>Kod</span>
            </button>
            <button 
              type="button"
              class={`view-mode-btn ${viewMode() === 'split' ? 'active' : ''}`}
              onClick={() => setViewMode('split')}
              style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}
            >
              <Columns2 size={13} />
              <span>Podzielony</span>
            </button>
            <button 
              type="button"
              class={`view-mode-btn ${viewMode() === 'preview' ? 'active' : ''}`}
              onClick={() => setViewMode('preview')}
              style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}
            >
              <Eye size={13} />
              <span>Podgląd</span>
            </button>
          </div>

          {/* Dekompozycja AI */}
          <button 
            type="button"
            class="btn-ai-decompose"
            onClick={handleDecomposeAi}
            disabled={isDecomposing() || loading()}
            title="Wykryj i zatomizuj zadania kanbanowe z treści notatki przy użyciu AI"
            style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px' }}
          >
            <Sparkles size={13} />
            <span>{isDecomposing() ? 'Analiza AI...' : 'Dekomponuj (AI)'}</span>
          </button>

          {/* Spis Treści (Outline) */}
          <button 
            type="button"
            class={`btn-outline-toggle ${isOutlineOpen() ? 'active' : ''}`}
            onClick={() => setIsOutlineOpen(!isOutlineOpen())}
            title="Pokaż / Ukryj spis treści dokumentu (Outline)"
            style={{
              display: 'inline-flex',
              'align-items': 'center',
              gap: '5px',
              padding: '4px 8px',
              'font-size': '11px',
              'border-radius': '6px',
              border: '1px solid var(--border-subtle, rgba(255, 255, 255, 0.1))',
              background: isOutlineOpen() ? 'var(--accent, #6366f1)' : 'transparent',
              color: isOutlineOpen() ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            <ListTree size={13} />
            <span>Spis treści ({headings().length})</span>
          </button>

          {/* Przewodnik NVT */}
          <button 
            type="button"
            class="btn-cheatsheet-header" 
            onClick={() => setIsCheatSheetOpen(true)}
            title="Otwórz interaktywny przewodnik & poligon składni NovumText (.nvt)"
            style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px' }}
          >
            <BookOpen size={13} />
            <span>Przewodnik NVT</span>
          </button>

          {/* Wskaźnik Stanu Zapisu */}
          <div style={{ display: 'flex', 'align-items': 'center', 'font-size': '12px', 'font-weight': 600 }}>
            <Show
              when={saving()}
              fallback={
                <Show
                  when={successMsg()}
                  fallback={
                    <Show
                      when={hasUnsavedChanges()}
                      fallback={
                        <span style={{ color: "var(--text-muted)", opacity: 0.7, display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                          <Check size={13} color="#34d399" /> Zapisano
                        </span>
                      }
                    >
                      <span style={{ color: "#fbbf24", display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                        • Niezapisane
                      </span>
                    </Show>
                  }
                >
                  <span style={{ color: "#34d399", display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                    <Check size={13} color="#34d399" /> Zapisano!
                  </span>
                </Show>
              }
            >
              <span style={{ color: "#60a5fa", display: "inline-flex", "align-items": "center", gap: "4px" }}><Loader2 size={13} class="spin" /> Zapisywanie...</span>
            </Show>
          </div>

          <button 
            class="btn btn-primary btn-save-note" 
            style="border-radius: 6px; padding: 6px 14px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; white-space: nowrap;" 
            onClick={() => handleSave(false)} 
            disabled={saving() || loading()}
          >
            <Save size={13} />
            <span>Zapisz (Ctrl+S)</span>
          </button>
        </div>
      </div>

      {/* 2. Pasek Szybkiego Formatowania (Scrollable Toolbar z kółkiem myszy) */}
      <div 
        class="note-toolbar"
        onWheel={(e) => {
          if (e.deltaY !== 0) {
            e.currentTarget.scrollLeft += e.deltaY;
            e.preventDefault();
          }
        }}
      >
        {/* Grupa 1: Nagłówki */}
        <button class="toolbar-btn" onClick={() => insertSnippet('# ')} title="Nagłówek H1">
          <Heading1 size={13} /> H1
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('## ')} title="Nagłówek H2">
          <Heading2 size={13} /> H2
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('### ')} title="Nagłówek H3">
          <Heading3 size={13} /> H3
        </button>

        <div class="toolbar-group-divider"></div>

        {/* Grupa 2: Styl tekstu */}
        <button class="toolbar-btn" onClick={() => insertSnippet('*{', '}')} title="Pogrubienie">
          <Bold size={13} />
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('_{', '}')} title="Kursywa">
          <Italic size={13} />
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('~{', '}')} title="Przekreślenie">
          <Strikethrough size={13} />
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('`', '`')} title="Kod inline">
          <Code size={13} />
        </button>

        <div class="toolbar-group-divider"></div>

        {/* Grupa: Pozycjonowanie i Wyrównanie Tekstu */}
        <button class="toolbar-btn" onClick={() => insertSnippet('align{left, ', '}')} title="Wyrównaj do lewej (align{left, ...})">
          <AlignLeft size={13} />
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('center{', '}')} title="Wyśrodkuj tekst (center{...})">
          <AlignCenter size={13} />
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('right{', '}')} title="Wyrównaj do prawej (right{...})">
          <AlignRight size={13} />
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('justify{', '}')} title="Wypełnij / Wyjustuj tekst (justify{...})">
          <AlignJustify size={13} />
        </button>

        <div class="toolbar-group-divider"></div>

        {/* Grupa 3: Listy i Atomy Zadań */}
        <button class="toolbar-btn" onClick={() => insertSnippet('- ')} title="Lista punktowana">
          <List size={13} /> Lista
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('+[] ')} title="Lokalny checkbox">
          <CheckSquare size={13} /> Checkbox
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('+[] ', ' @task{column="To Do", priority=medium}')} title="Dodaj atom zadania powiązany z Kanbanem">
          <Atom size={13} /> Zadanie Kanban
        </button>

        <div class="toolbar-group-divider"></div>

        {/* Grupa 4: Struktury danych & Komponenty NVT */}
        <button class="toolbar-btn" onClick={() => insertSnippet('\ntable{border=1}\n[!Przedmiot! | !Godzina! | !Sala!]\n[Matematyka  | 08:00     | 101   ]\n[Fizyka v    | 10:00 |>  |>      ]\n[|^          | Lab       | 102   ]\n')}>
          <Table2 size={13} /> Tabela
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\nnote{\n', '\n}\n')}>
          <Info size={13} /> Notatka
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\nwarn{\n', '\n}\n')}>
          <AlertTriangle size={13} /> Ostrzeżenie
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\ntip{\n', '\n}\n')}>
          <Lightbulb size={13} /> Tip
        </button>
        <button class="toolbar-btn" onClick={() => setIsBoxModalOpen(true)} title="Kreator zaawansowanego boxa z ikoną Lucide, kolorem i motywem">
          <Package size={13} /> Własny Box
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\n|||{height=80, margin="0 20px", color="#6366f1"}\n')} title="Pionowa linia rozdzielająca">
          <SeparatorVertical size={13} /> Separator
        </button>
        <button class="toolbar-btn" onClick={() => setIsImageModalOpen(true)} title="Wstaw obrazek z możliwością skalowania rozmiaru i marginesów">
          <ImageIcon size={13} color="#38bdf8" /> Obrazek
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\n```mermaid\ngraph TD\n    A[Początek] --> B{Decyzja}\n    B -->|Tak| C[Sukces]\n    B -->|Nie| D[Koniec]\n```\n')} title="Wstaw diagram blokowy lub sekwencyjny Mermaid">
          <Workflow size={13} color="#38bdf8" /> Mermaid
        </button>

        <div class="toolbar-group-divider"></div>

        {/* Grupa 5: Wykresy i Połączenia Grafu */}
        <button class="toolbar-btn" onClick={() => setIsChartModalOpen(true)} title="Kreator wykresów — skonfiguruj powiązany sprint ze SQLite, motyw i parametry">
          <SlidersHorizontal size={13} color="#818cf8" /> Kreator Wykresów
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\nburndown{sprint="active"}\n')} title="Szybki Burndown aktywnego sprintu ze SQLite">
          <TrendingDown size={13} /> Burndown
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\nbar_graph{days=7, title="Dzienny dowóz atomów"}\n')} title="Wstaw wykres słupkowy do dokumentu">
          <BarChart3 size={13} /> Słupki
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\ncircle_graph{title="Status zadań"}\n')} title="Wstaw wykres kołowy / donut z kolumn Kanban projektu">
          <PieChart size={13} /> Kołowy
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\nprogress_bar{sprint="active"}\n')} title="Wstaw pasek postępu aktywnego sprintu">
          <Percent size={13} /> Postęp
        </button>
        <button
          class="toolbar-btn"
          onClick={() => {
            insertSnippet('@event{', '}');
            setTimeout(() => checkAutocomplete(), 20);
          }}
          title="Osadź odnośnik do wydarzenia z kalendarza (@event{short_id})"
        >
          <Calendar size={13} color="#38bdf8" /> Wydarzenie
        </button>
        <button
          class="toolbar-btn"
          onClick={() => insertSnippet('\ncalendar{days=14, project="current"}\n')}
          title="Osadź listę nadchodzących wydarzeń z kalendarza (calendar{})"
        >
          <CalendarDays size={13} color="#38bdf8" /> Harmonogram
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('[[', ']]')} title="Wstaw wikilink / połączenie grafu ([[Tytuł Notatki]])">
          <Network size={13} /> Wikilink
        </button>
        <button
          class="toolbar-btn"
          onClick={() => insertSnippet('p{', '}')}
          title="Wstaw odnośnik punktowy p{Tytuł Notatki#Nagłówek | Etykieta} lub upuść notatkę z listy po lewej"
        >
          <LinkIcon size={13} color="#38bdf8" /> p&#123;&#125; Odnośnik
        </button>
        <button
          class="toolbar-btn"
          onClick={() => setIsCustomSlashModalOpen(true)}
          title="Dostosuj szablony i komendy ukośnika (/)"
          style={{ color: '#fbbf24' }}
        >
          <Sparkles size={13} color="#fbbf24" /> Komendy /
        </button>
      </div>

      <NvtGuideModal
        isOpen={isCheatSheetOpen()}
        onClose={() => setIsCheatSheetOpen(false)}
        onInsertSnippet={(snippet) => insertSnippet(snippet)}
      />

      <CustomBoxModal
        isOpen={isBoxModalOpen()}
        onClose={() => setIsBoxModalOpen(false)}
        onInsert={(snippet) => insertSnippet(snippet)}
      />

      <ChartBuilderModal
        isOpen={isChartModalOpen()}
        onClose={() => setIsChartModalOpen(false)}
        onInsert={(snippet) => insertSnippet(snippet)}
        projectId={props.projectId}
      />

      <InsertImageModal
        isOpen={isImageModalOpen()}
        onClose={() => setIsImageModalOpen(false)}
        onInsert={(snippet) => insertSnippet(snippet)}
        projectId={props.projectId}
      />

      <CustomSlashCommandsModal
        isOpen={isCustomSlashModalOpen()}
        onClose={() => setIsCustomSlashModalOpen(false)}
      />

      <CreateEventModal
        isOpen={isNoteEventModalOpen()}
        projects={cockpitProjects()}
        defaultProjectId={props.projectId || null}
        editingEvent={editingNoteEvent()}
        onClose={() => {
          setIsNoteEventModalOpen(false);
          setEditingNoteEvent(null);
          setPendingEventRange(null);
        }}
        onSave={async (payload) => {
          try {
            if (payload.id) {
              await cockpitService.updateCalendarEvent(payload as CalendarEvent);
              toastStore.success('Zaktualizowano wydarzenie');
            } else {
              const created = await cockpitService.createCalendarEvent(payload);
              toastStore.success('Utworzono wydarzenie w kalendarzu');
              const range = pendingEventRange();
              if (range) {
                const refId = created.short_id || created.id;
                const cur = content();
                setContent(cur.substring(0, range.start) + `@event{${refId}}` + cur.substring(range.end));
                setPendingEventRange(null);
              }
            }
            await fetchCalendarEventsForEditor();
            setNvtRefreshNonce((n) => n + 1);
          } catch (err: any) {
            toastStore.error(`Błąd zapisu wydarzenia: ${err}`);
          }
        }}
        onDelete={async (eventId) => {
          try {
            await cockpitService.deleteCalendarEvent(eventId);
            toastStore.info('Usunięto wydarzenie');
            await fetchCalendarEventsForEditor();
            setNvtRefreshNonce((n) => n + 1);
          } catch (err: any) {
            toastStore.error(`Błąd usuwania wydarzenia: ${err}`);
          }
        }}
      />

      {/* Pływające menu IntelliSense & Autouzupełnianie (p{} oraz [[...]]) */}
      <NvtAutocomplete
        isOpen={isAutocompleteOpen()}
        items={autocompleteItems()}
        selectedIndex={autocompleteIndex()}
        position={autocompletePos()}
        query={autocompleteQuery()}
        mode={autocompleteMode()}
        triggerType={autocompleteTrigger()}
        targetNoteTitle={autocompleteTargetNoteTitle()}
        onSelect={handleAutocompleteSelect}
        onClose={() => setIsAutocompleteOpen(false)}
      />

      {/* 3. Edytor i Podgląd z regulowanym suwakiem podziału (Splitter) */}
      <div class="split-container" ref={containerRef}>
        {/* Wysuwany Spis Treści (Outline) */}
        <Show when={isOutlineOpen()}>
          <aside
            style={{
              width: '230px',
              background: 'rgba(20, 20, 28, 0.95)',
              'border-right': '1px solid var(--border, #2a2a3a)',
              display: 'flex',
              'flex-direction': 'column',
              padding: '12px',
              gap: '4px',
              'overflow-y': 'auto',
              'flex-shrink': 0,
              'box-sizing': 'border-box',
            }}
          >
            <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', 'margin-bottom': '6px', 'border-bottom': '1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))', 'padding-bottom': '4px' }}>
              <span style={{ 'font-size': '11px', 'font-weight': 700, color: 'var(--text-secondary)', 'text-transform': 'uppercase', 'letter-spacing': '0.5px' }}>
                📑 Spis Treści
              </span>
              <button
                class="btn btn-secondary"
                style={{ padding: '1px 5px', 'font-size': '10px' }}
                onClick={() => setIsOutlineOpen(false)}
                title="Zamknij spis treści"
              >
                ✕
              </button>
            </div>
            <Show
              when={headings().length > 0}
              fallback={
                <div style={{ 'font-size': '12px', color: 'var(--text-muted)', padding: '12px 0', 'text-align': 'center' }}>
                  Brak nagłówków (# H1, ## H2) w dokumencie
                </div>
              }
            >
              <For each={headings()}>
                {(h: { level: number; text: string; slug: string }) => (
                  <button
                    onClick={() => jumpToHeading(h.slug)}
                    style={{
                      'text-align': 'left',
                      padding: '4px 6px',
                      'font-size': '12px',
                      'border-radius': '4px',
                      color: h.level === 1 ? '#ffffff' : h.level === 2 ? '#c7c4d7' : '#908fa0',
                      'font-weight': h.level === 1 ? 600 : 400,
                      'margin-left': `${(h.level - 1) * 8}px`,
                      background: 'transparent',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      border: 'none',
                      display: 'block',
                      'white-space': 'nowrap',
                      overflow: 'hidden',
                      'text-overflow': 'ellipsis',
                    }}
                    title={h.text}
                    onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(99, 102, 241, 0.15)')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                  >
                    {h.text}
                  </button>
                )}
              </For>
            </Show>
          </aside>
        </Show>

        {/* Lewa strona - Edytor (Surowy NVT) */}
        <Show when={viewMode() === 'code' || viewMode() === 'split'}>
          <div 
            class="editor-pane"
            style={{ 
              width: viewMode() === 'code' ? '100%' : `${splitRatio()}%`,
              "flex-shrink": 0,
              "min-width": 0,
              "box-sizing": "border-box"
            }}
            onDragOver={handleEditorDragOver}
            onDragLeave={handleEditorDragLeave}
            onDrop={handleEditorDrop}
          >
            {/* Ostrzeżenie i naprawa zadań-widm (Ghost Tasks) */}
            <Show when={ghostTasks().length > 0}>
              <div
                style={{
                  margin: '8px 12px 4px 12px',
                  padding: '8px 12px',
                  background: 'rgba(234, 179, 8, 0.12)',
                  border: '1px solid rgba(234, 179, 8, 0.35)',
                  'border-radius': '8px',
                  display: 'flex',
                  'align-items': 'center',
                  'justify-content': 'space-between',
                  gap: '8px',
                  'font-size': '11.5px',
                  color: '#fef08a',
                  'flex-shrink': 0,
                }}
              >
                <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'min-width': 0 }}>
                  <AlertTriangle size={15} color="#eab308" style={{ 'flex-shrink': 0 }} />
                  <span style={{ overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                    Wykryto <strong>{ghostTasks().length}</strong> zadanie-widmo (znacznik <code>@task&#123;id=...&#125;</code> bez wpisu w Kanbanie)
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '6px', 'flex-shrink': 0 }}>
                  <button
                    onClick={() => handleRepairGhostTask(ghostTasks()[0])}
                    style={{
                      background: 'linear-gradient(135deg, #d97706, #b45309)',
                      border: 'none',
                      color: '#ffffff',
                      padding: '4px 9px',
                      'border-radius': '4px',
                      cursor: 'pointer',
                      'font-size': '11px',
                      'font-weight': 600,
                    }}
                  >
                    Utwórz w Kanbanie
                  </button>
                  <button
                    onClick={() => handleRemoveGhostTask(ghostTasks()[0])}
                    style={{
                      background: 'rgba(255, 255, 255, 0.08)',
                      border: 'none',
                      color: '#cbd5e1',
                      padding: '4px 9px',
                      'border-radius': '4px',
                      cursor: 'pointer',
                      'font-size': '11px',
                    }}
                  >
                    Usuń znacznik
                  </button>
                </div>
              </div>
            </Show>

            <Show when={!loading()} fallback={<div style="color: var(--text-muted); padding: 16px;">Ładowanie notatki...</div>}>
              <textarea
                ref={textareaRef}
                class={`nvt-textarea ${isDragOverEditor() ? 'drag-over-active' : ''}`}
                value={content()}
                onInput={(e) => {
                  setContent(e.currentTarget.value);
                  checkAutocomplete();
                }}
                onKeyUp={(e) => {
                  if (
                    e.key === 'ArrowLeft' ||
                    e.key === 'ArrowRight' ||
                    e.key === 'Home' ||
                    e.key === 'End' ||
                    e.key === 'Backspace'
                  ) {
                    checkAutocomplete();
                  }
                }}
                onClick={() => checkAutocomplete()}
                onKeyDown={(e) => {
                  if (handleAutocompleteKeyDown(e)) return;
                  handleEditorKeyDown(e, content, setContent, { onSave: handleSave });
                }}
                onDragOver={handleEditorDragOver}
                onDragLeave={handleEditorDragLeave}
                onDrop={handleEditorDrop}
                onPaste={handleEditorPaste}
                placeholder="Wpisz treść w formacie NovumText... Używaj # nagłówków, *{pogrubień}, +[ ] zadań @task{...} lub upuść notatkę z listy, by wstawić p{odnośnik}."
              />
            </Show>
          </div>
        </Show>

        {/* Ruchomy suwak rozdzielający (Widoczny tylko w trybie 'split') */}
        <Show when={viewMode() === 'split'}>
          <div 
            class={`split-resizer ${isResizing() ? 'is-resizing' : ''}`}
            onPointerDown={startResizing}
            onDblClick={() => setSplitRatio(50)}
            title="Przeciągnij, aby zmienić proporcje edytora i podglądu (Podwójne kliknięcie: 50/50)"
          />
        </Show>

        {/* Prawa strona - Podgląd NVT HTML */}
        <Show when={viewMode() === 'preview' || viewMode() === 'split'}>
          <div 
            class="preview-pane" 
            ref={previewPaneRef}
            onClick={handlePreviewClick}
            onDragOver={handleEditorDragOver}
            onDragLeave={handleEditorDragLeave}
            onDrop={handleEditorDrop}
            style={{ 
              width: viewMode() === 'preview' ? '100%' : `${100 - splitRatio()}%`,
              "flex-shrink": 0,
              "min-width": 0,
              "box-sizing": "border-box"
            }}
          >
            <div class="preview-content" innerHTML={html()} />
          </div>
        </Show>
      </div>
    </div>
  );
};

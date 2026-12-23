import { type Component, createSignal, createEffect, createMemo, onMount, onCleanup, Show, For } from 'solid-js';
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
  Underline,
  Strikethrough,
  Code,
  List,
  CheckSquare,
  Atom,
  Table2,
  Info,
  AlertTriangle,
  AlertCircle,
  Lightbulb,
  Package,
  SeparatorVertical,
  BarChart3,
  PieChart,
  Percent,
  TrendingDown,
  TrendingUp,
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
  PanelLeftOpen,
  Maximize2,
  Minimize2,
  Undo2,
  Redo2,
  Search,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  X,
  Layers,
  GitBranch,
  FileText,
} from 'lucide-solid';
import { NvtGuideModal } from './NvtGuideModal';
import { CustomBoxModal } from './CustomBoxModal';
import { ChartBuilderModal } from './ChartBuilderModal';
import { InsertImageModal } from './InsertImageModal';
import { CustomSlashCommandsModal } from './CustomSlashCommandsModal';
import { NvtAutocomplete, type AutocompleteItem } from './NvtAutocomplete';
import { CreateEventModal } from '../cockpit/CreateEventModal';
import { TaskModal } from '../kanban/TaskModal';
import type { Task } from '../../types/kanban';
import { cockpitService } from '../../services/cockpitService';
import type { CalendarEvent, CockpitProjectSummary } from '../../types/cockpit';
import { formatEventTimeRange } from '../../utils/calendarLayout';
import { computeLineDiff } from '../../utils/lineDiff';
import { getAllSlashCommands } from '../../stores/customCommandsStore';
import { sprints, loadSprints } from '../../stores/sprintStore';
import { getCaretCoordinates } from '../../lib/caretPosition';
import {
  handleEditorKeyDown,
  extractHeadingsFromText,
  UndoHistoryStack,
  getLineCharOffset,
} from '../../lib/editorUtils';
import { toastStore } from '../../services/toastStore';
import '../../styles/editor.css';

export interface NoteSplitViewProps {
  noteId: string;
  projectId?: string;
  onSave?: () => void;
  onNavigateNote?: (noteTarget: string, headingSlug?: string) => void;
  isSidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  onZenChange?: (isZen: boolean) => void;
}

interface BacklinkEntry {
  noteId: string;
  noteTitle: string;
  folder?: string | null;
  count: number;
}

const STORAGE_VIEW_MODE_KEY = 'noven_notes_view_mode';
const STORAGE_SPLIT_RATIO_KEY = 'noven_notes_split_ratio';
const STORAGE_SCROLL_SYNC_KEY = 'noven_notes_scroll_sync';

function readStoredViewMode(): 'code' | 'split' | 'preview' {
  try {
    const val = localStorage.getItem(STORAGE_VIEW_MODE_KEY);
    if (val === 'code' || val === 'split' || val === 'preview') return val;
  } catch {
    // ignore
  }
  return 'split';
}

function readStoredSplitRatio(): number {
  try {
    const raw = Number(localStorage.getItem(STORAGE_SPLIT_RATIO_KEY));
    if (Number.isFinite(raw) && raw >= 20 && raw <= 80) return Math.round(raw);
  } catch {
    // ignore
  }
  return 50;
}

function readStoredScrollSync(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_SCROLL_SYNC_KEY);
    if (raw === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

export const NoteSplitView: Component<NoteSplitViewProps> = (props) => {
  const [content, setContent] = createSignal('');
  const [title, setTitle] = createSignal('');
  const [lastSavedContent, setLastSavedContent] = createSignal('');
  const [lastSavedTitle, setLastSavedTitle] = createSignal('');
  const [noteFilePath, setNoteFilePath] = createSignal<string | null>(null);
  const [html, setHtml] = createSignal('');
  const [parseMs, setParseMs] = createSignal<number | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const [successMsg, setSuccessMsg] = createSignal(false);
  const [saveError, setSaveError] = createSignal<string | null>(null);
  const [externalUpdatePending, setExternalUpdatePending] = createSignal(false);
  const [pendingRemoteNote, setPendingRemoteNote] = createSignal<{ title: string; content: string } | null>(null);
  const [isDiffPreviewOpen, setIsDiffPreviewOpen] = createSignal(false);
  const [editingPreviewTask, setEditingPreviewTask] = createSignal<Task | null>(null);
  const [isUploadingImage, setIsUploadingImage] = createSignal(false);

  // Modale i panele
  const [isCheatSheetOpen, setIsCheatSheetOpen] = createSignal(false);
  const [isBoxModalOpen, setIsBoxModalOpen] = createSignal(false);
  const [isChartModalOpen, setIsChartModalOpen] = createSignal(false);
  const [isImageModalOpen, setIsImageModalOpen] = createSignal(false);
  const [isCustomSlashModalOpen, setIsCustomSlashModalOpen] = createSignal(false);
  const [isDecomposing, setIsDecomposing] = createSignal(false);
  const [isOutlineOpen, setIsOutlineOpen] = createSignal(false);
  const [isZenMode, setIsZenMode] = createSignal(false);
  const [openDropdown, setOpenDropdown] = createSignal<null | 'align' | 'blocks' | 'charts' | 'graph'>(null);

  // Widoki i regulacja szerokości (Draggable Splitter + Scroll Sync)
  const [viewMode, setViewMode] = createSignal<'code' | 'split' | 'preview'>(readStoredViewMode());
  const [splitRatio, setSplitRatio] = createSignal<number>(readStoredSplitRatio());
  const [scrollSyncEnabled, setScrollSyncEnabled] = createSignal<boolean>(readStoredScrollSync());
  const [isResizing, setIsResizing] = createSignal(false);

  // Undo / Redo Stack
  const undoStack = new UndoHistoryStack(100, 400);
  const [canUndo, setCanUndo] = createSignal(false);
  const [canRedo, setCanRedo] = createSignal(false);

  // Inline Find & Replace (Ctrl+F / Ctrl+H)
  const [isFindOpen, setIsFindOpen] = createSignal(false);
  const [isReplaceOpen, setIsReplaceOpen] = createSignal(false);
  const [findQuery, setFindQuery] = createSignal('');
  const [replaceQuery, setReplaceQuery] = createSignal('');
  const [findCaseSensitive, setFindCaseSensitive] = createSignal(false);
  const [activeMatchIdx, setActiveMatchIdx] = createSignal(0);

  // Backlinks Panel
  const [isBacklinksOpen, setIsBacklinksOpen] = createSignal(false);
  const [graphBacklinks, setGraphBacklinks] = createSignal<BacklinkEntry[]>([]);

  // IntelliSense & Autocomplete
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

  let textareaRef: HTMLTextAreaElement | undefined;
  let containerRef: HTMLDivElement | undefined;
  let previewPaneRef: HTMLDivElement | undefined;
  let previewContentRef: HTMLDivElement | undefined;
  let findInputRef: HTMLInputElement | undefined;
  let toolbarRef: HTMLDivElement | undefined;

  let loadedNoteId: string | null = null;
  let loadSeq = 0;
  let hasRenderedCurrentNote = false;
  const mermaidSvgCache = new Map<string, { svgHtml: string; width: string | null }>();
  let activeScrollSource: 'editor' | 'preview' | null = null;
  let scrollUnlockTimer: number | undefined;
  let resizeCleanup: (() => void) | null = null;

  const syncUndoSignals = () => {
    setCanUndo(undoStack.canUndo());
    setCanRedo(undoStack.canRedo());
  };

  const applyEditorValue = (
    nextContent: string,
    selStart?: number,
    selEnd?: number,
    coalesce = false
  ) => {
    setContent(nextContent);
    const startPos = selStart ?? textareaRef?.selectionStart ?? nextContent.length;
    const endPos = selEnd ?? selStart ?? textareaRef?.selectionEnd ?? startPos;
    undoStack.push(nextContent, startPos, endPos, coalesce);
    syncUndoSignals();

    if (selStart !== undefined && textareaRef) {
      queueMicrotask(() => {
        if (!textareaRef) return;
        textareaRef.focus();
        textareaRef.selectionStart = startPos;
        textareaRef.selectionEnd = endPos;
      });
    }
  };

  const handleUndo = () => {
    const entry = undoStack.undo();
    if (!entry) return;
    setContent(entry.content);
    syncUndoSignals();
    setIsAutocompleteOpen(false);
    if (textareaRef) {
      queueMicrotask(() => {
        if (!textareaRef) return;
        textareaRef.focus();
        textareaRef.selectionStart = entry.selectionStart;
        textareaRef.selectionEnd = entry.selectionEnd;
      });
    }
  };

  const handleRedo = () => {
    const entry = undoStack.redo();
    if (!entry) return;
    setContent(entry.content);
    syncUndoSignals();
    setIsAutocompleteOpen(false);
    if (textareaRef) {
      queueMicrotask(() => {
        if (!textareaRef) return;
        textareaRef.focus();
        textareaRef.selectionStart = entry.selectionStart;
        textareaRef.selectionEnd = entry.selectionEnd;
      });
    }
  };

  const updateViewMode = (mode: 'code' | 'split' | 'preview') => {
    setViewMode(mode);
    try {
      localStorage.setItem(STORAGE_VIEW_MODE_KEY, mode);
    } catch {
      // ignore
    }
  };

  const toggleScrollSync = () => {
    const next = !scrollSyncEnabled();
    setScrollSyncEnabled(next);
    try {
      localStorage.setItem(STORAGE_SCROLL_SYNC_KEY, String(next));
    } catch {
      // ignore
    }
  };

  const toggleZenMode = () => {
    const next = !isZenMode();
    setIsZenMode(next);
    if (next) {
      setOpenDropdown(null);
      setIsOutlineOpen(false);
    }
    props.onZenChange?.(next);
  };

  onCleanup(() => {
    props.onZenChange?.(false);
    if (scrollUnlockTimer !== undefined) window.clearTimeout(scrollUnlockTimer);
    resizeCleanup?.();
  });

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

  const fetchGraphBacklinks = async () => {
    if (!props.projectId || !props.noteId) {
      setGraphBacklinks([]);
      return;
    }
    try {
      const graph = await invoke<{ nodes: any[]; edges: any[] }>('get_project_graph', {
        projectId: props.projectId,
      });
      if (!graph?.nodes || !graph?.edges) {
        setGraphBacklinks([]);
        return;
      }

      const nodeMap = new Map<string, any>();
      for (const n of graph.nodes) {
        nodeMap.set(n.id, n);
      }

      const countsBySourceNote = new Map<string, { noteId: string; noteTitle: string; count: number }>();
      for (const edge of graph.edges) {
        if (edge.edge_type === 'heading_child') continue;
        const srcNode = nodeMap.get(edge.source);
        const tgtNode = nodeMap.get(edge.target);
        if (!srcNode || !tgtNode) continue;
        if (tgtNode.note_id === props.noteId && srcNode.note_id !== props.noteId) {
          const existing = countsBySourceNote.get(srcNode.note_id);
          if (existing) {
            existing.count += 1;
          } else {
            countsBySourceNote.set(srcNode.note_id, {
              noteId: srcNode.note_id,
              noteTitle: srcNode.note_title,
              count: 1,
            });
          }
        }
      }

      const notesById = new Map(projectNotes().map((n) => [n.id, n]));
      const entries: BacklinkEntry[] = Array.from(countsBySourceNote.values()).map((item) => ({
        ...item,
        folder: notesById.get(item.noteId)?.folder ?? null,
      }));
      setGraphBacklinks(entries);
    } catch (e) {
      console.warn('Failed to fetch project graph backlinks:', e);
      setGraphBacklinks([]);
    }
  };

  // Połączone backlinki: graf backendu + szybki skan lokalnych notatek projektu (dla natychmiastowości)
  const backlinks = createMemo<BacklinkEntry[]>(() => {
    const currentId = props.noteId;
    const currentTitle = title().trim().toLowerCase();
    const currentTitleSlug = currentTitle.replace(/\s+/g, '-');
    const byNoteId = new Map<string, BacklinkEntry>();

    for (const entry of graphBacklinks()) {
      byNoteId.set(entry.noteId, entry);
    }

    if (currentTitle) {
      const linkRegex = /(?:\[\[([^\]\n]+)\]\]|(?:^|[^\w_])p\{([^}\n]+)\})/g;
      for (const note of projectNotes()) {
        if (!note || note.id === currentId || !note.content) continue;
        let matches = 0;
        let m: RegExpExecArray | null;
        linkRegex.lastIndex = 0;
        while ((m = linkRegex.exec(note.content)) !== null) {
          const rawRef = (m[1] || m[2] || '').split('|')[0].split('#')[0].trim().toLowerCase();
          const rawWithoutExt = rawRef.replace(/\.(nvt|md|txt)$/i, '');
          if (
            rawRef === currentId.toLowerCase() ||
            rawRef === currentTitle ||
            rawRef === currentTitleSlug ||
            rawWithoutExt === currentTitle ||
            rawWithoutExt === currentTitleSlug
          ) {
            matches++;
          }
        }
        if (matches > 0 && !byNoteId.has(note.id)) {
          byNoteId.set(note.id, {
            noteId: note.id,
            noteTitle: note.title,
            folder: note.folder ?? null,
            count: matches,
          });
        }
      }
    }

    return Array.from(byNoteId.values()).sort((a, b) => a.noteTitle.localeCompare(b.noteTitle));
  });

  createEffect(() => {
    fetchCalendarEventsForEditor();
    if (props.projectId) {
      fetchProjectNotes();
      fetchProjectColumns();
      fetchProjectTasks();
      loadSprints(props.projectId);
    }
  });

  // Odświeżaj backlinki przy zmianie notatki lub po zapisie
  createEffect(() => {
    const _pid = props.projectId;
    const _nid = props.noteId;
    void nvtRefreshNonce();
    if (_pid && _nid) {
      fetchGraphBacklinks();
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
        lower.includes(`id='${targetId}'`) ||
        lower.includes(`@task{${targetId}`) ||
        lower.includes(`@task{"${targetId}"`);
      const matchesShort =
        lower.includes(`id=${targetShort}`) ||
        lower.includes(`id="${targetShort}"`) ||
        lower.includes(`id='${targetShort}'`) ||
        lower.includes(`@task{${targetShort}`);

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
      applyEditorValue(updated, textareaRef?.selectionStart, textareaRef?.selectionEnd, false);
      if (wasClean) {
        setLastSavedContent(updated);
      }
    }
  };

  const reloadNoteFromBackend = async () => {
    const id = props.noteId;
    if (!id) return;
    try {
      const remoteNote: any = await invoke('get_note', { noteId: id });
      if (props.noteId !== id || !remoteNote) return;
      const remoteTitle = remoteNote.title || '';
      const remoteContent = remoteNote.content || '';
      setTitle(remoteTitle);
      setContent(remoteContent);
      setLastSavedTitle(remoteTitle);
      setLastSavedContent(remoteContent);
      setExternalUpdatePending(false);
      setPendingRemoteNote(null);
      setIsDiffPreviewOpen(false);
      undoStack.reset(remoteContent, 0, 0);
      syncUndoSignals();
      setNvtRefreshNonce((n) => n + 1);
    } catch (err) {
      console.error('Failed to reload externally updated note:', err);
      toastStore.error('Nie udało się przeładować najnowszej wersji notatki');
    }
  };

  // Rejestracja listenerów globalnych (task-moved, note-updated, kliknięcie poza menu, Ctrl+F/H, Esc Zen)
  onMount(() => {
    let disposed = false;
    let unlistenMoved: (() => void) | undefined;
    let unlistenNoteUpdated: (() => void) | undefined;

    listen('task-moved', (event: any) => {
      const movedTask: any = event.payload;
      if (movedTask && movedTask.project_id === props.projectId) {
        const isDone = !!movedTask.completed_at;
        syncTaskCheckboxInMemory(movedTask.id, movedTask.short_id, isDone);
        fetchProjectTasks();
      }
    })
      .then((u) => {
        if (disposed) u();
        else unlistenMoved = u;
      })
      .catch((err) => {
        console.error('Failed to attach task-moved listener in NoteSplitView:', err);
      });

    listen<any>('note-updated', async (event) => {
      if (disposed || saving() || loading()) return;
      const payload = event.payload;
      const updatedId = typeof payload === 'string' ? payload : payload?.id;
      if (!updatedId || updatedId !== props.noteId) return;

      try {
        const remoteNote: any = await invoke('get_note', { noteId: updatedId });
        if (disposed || props.noteId !== updatedId || !remoteNote) return;
        const remoteTitle = remoteNote.title || '';
        const remoteContent = remoteNote.content || '';

        if (remoteContent === content() && remoteTitle === title()) {
          return;
        }

        if (!hasUnsavedChanges()) {
          setTitle(remoteTitle);
          setContent(remoteContent);
          setLastSavedTitle(remoteTitle);
          setLastSavedContent(remoteContent);
          setExternalUpdatePending(false);
          setPendingRemoteNote(null);
          setIsDiffPreviewOpen(false);
          undoStack.reset(remoteContent, 0, 0);
          syncUndoSignals();
          setNvtRefreshNonce((n) => n + 1);
        } else {
          setPendingRemoteNote({ title: remoteTitle, content: remoteContent });
          setExternalUpdatePending(true);
        }
      } catch (err) {
        console.warn('Failed to sync externally updated note:', err);
      }
    })
      .then((u) => {
        if (disposed) u();
        else unlistenNoteUpdated = u;
      })
      .catch((err) => {
        console.error('Failed to attach note-updated listener in NoteSplitView:', err);
      });

    const handleDocMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (openDropdown() && toolbarRef && !toolbarRef.contains(target)) {
        setOpenDropdown(null);
      }
      if (
        isAutocompleteOpen() &&
        !target.closest('.nvt-autocomplete-popup') &&
        target !== textareaRef
      ) {
        setIsAutocompleteOpen(false);
      }
    };

    const handleWindowKeyDown = (e: KeyboardEvent) => {
      const isMod = e.ctrlKey || e.metaKey;
      if (isMod && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        openFindBar(false);
        return;
      }
      if (isMod && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        openFindBar(true);
        return;
      }
      if (isMod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!saving() && !loading()) {
          handleSave(false);
        }
        return;
      }
      if (e.key === 'Escape') {
        if (openDropdown()) {
          setOpenDropdown(null);
          return;
        }
        if (isFindOpen()) {
          closeFindBar();
          return;
        }
        if (isZenMode() && !isAutocompleteOpen() && !isCheatSheetOpen() && !isBoxModalOpen() && !isChartModalOpen() && !isImageModalOpen() && !isCustomSlashModalOpen() && !isNoteEventModalOpen()) {
          toggleZenMode();
        }
      }
    };

    document.addEventListener('mousedown', handleDocMouseDown);
    window.addEventListener('keydown', handleWindowKeyDown);

    onCleanup(() => {
      disposed = true;
      unlistenMoved?.();
      unlistenNoteUpdated?.();
      document.removeEventListener('mousedown', handleDocMouseDown);
      window.removeEventListener('keydown', handleWindowKeyDown);
    });
  });

  // Wykrywanie Zadań-Widm (Ghost Tasks)
  const ghostTasks = createMemo(() => {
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
  });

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
        applyEditorValue(updated, textareaRef?.selectionStart, textareaRef?.selectionEnd, false);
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
      applyEditorValue(lines.join('\n'), textareaRef?.selectionStart, textareaRef?.selectionEnd, false);
      toastStore.info('Usunięto odnośnik do zadania-widma');
    }
  };

  const hasUnsavedChanges = () =>
    (content() !== lastSavedContent() || title() !== lastSavedTitle()) && !loading();

  const loadNote = async (id: string) => {
    const seq = ++loadSeq;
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
      if (seq !== loadSeq) return;
    }

    loadedNoteId = id;
    hasRenderedCurrentNote = false;
    setLoading(true);
    setSuccessMsg(false);
    setSaveError(null);
    setExternalUpdatePending(false);
    setPendingRemoteNote(null);
    setIsDiffPreviewOpen(false);
    setIsAutocompleteOpen(false);

    try {
      const note: any = await invoke('get_note', { noteId: id });
      if (seq !== loadSeq) return;
      const loadedTitle = note.title || '';
      const loadedContent = note.content || '';
      setTitle(loadedTitle);
      setContent(loadedContent);
      setNoteFilePath(note.file_path || null);
      setLastSavedTitle(loadedTitle);
      setLastSavedContent(loadedContent);
      undoStack.reset(loadedContent, 0, 0);
      syncUndoSignals();
    } catch (e) {
      if (seq !== loadSeq) return;
      console.error('Failed to load note:', e);
      toastStore.error('Nie udało się załadować notatki');
    } finally {
      if (seq === loadSeq) {
        setLoading(false);
      }
    }
  };

  // Załadowanie notatki przy zmianie ID
  createEffect(() => {
    const id = props.noteId;
    if (id) {
      loadNote(id);
    }
  });

  // Renderowanie NVT (Debounced) z realnym pomiarem czasu parsowania
  createEffect(() => {
    const text = content();
    void nvtRefreshNonce();
    if (loading()) return;
    const timer = setTimeout(() => {
      const targetId = props.noteId;
      const t0 = performance.now();
      invoke<string>('parse_nvt_content', { content: text, projectId: props.projectId })
        .then((res) => {
          if (props.noteId !== targetId) return;
          setParseMs(performance.now() - t0);
          setHtml(res);
        })
        .catch((err) => console.error('Parse NVT error:', err));
    }, 180);
    onCleanup(() => clearTimeout(timer));
  });

  // Stabilne aktualizowanie DOM podglądu: zachowanie stanu <details> oraz brak powtarzania animacji SVG przy pisaniu
  createEffect(() => {
    const nextHtml = html();
    const _mode = viewMode();
    if (_mode === 'code' || !previewContentRef || !previewPaneRef) return;

    const container = previewContentRef;
    const isLiveUpdate = hasRenderedCurrentNote;

    // 1. Zapisz stan otwarcia/zamknięcia bloków <details class="nvt-collapsible-box">
    const openStateMap = new Map<string, boolean>();
    const prevSummaryCounts = new Map<string, number>();
    container.querySelectorAll('details.nvt-collapsible-box').forEach((det) => {
      const detailsEl = det as HTMLDetailsElement;
      const summaryText = detailsEl.querySelector('summary')?.textContent?.trim() || 'box';
      const idx = prevSummaryCounts.get(summaryText) ?? 0;
      prevSummaryCounts.set(summaryText, idx + 1);
      openStateMap.set(`${summaryText}::${idx}`, detailsEl.open);
    });

    // 2. Ustaw klasę statyczną przy aktualizacjach na żywo, aby nie powtarzać animacji wykresów SVG
    if (isLiveUpdate) {
      container.classList.add('nvt-preview-settled');
    } else {
      container.classList.remove('nvt-preview-settled');
    }

    container.innerHTML = nextHtml || '';

    // 3. Przywróć stan otwarcia/zamknięcia <details>
    if (openStateMap.size > 0) {
      const nextSummaryCounts = new Map<string, number>();
      container.querySelectorAll('details.nvt-collapsible-box').forEach((det) => {
        const detailsEl = det as HTMLDetailsElement;
        const summaryText = detailsEl.querySelector('summary')?.textContent?.trim() || 'box';
        const idx = nextSummaryCounts.get(summaryText) ?? 0;
        nextSummaryCounts.set(summaryText, idx + 1);
        const savedOpen = openStateMap.get(`${summaryText}::${idx}`);
        if (savedOpen !== undefined) {
          detailsEl.open = savedOpen;
        }
      });
    }

    // 4. Przywróć zcache'owane diagramy Mermaid bez migotania
    container.querySelectorAll<HTMLElement>('.mermaid').forEach((node) => {
      const codeKey = (node.textContent || '').trim();
      const cached = mermaidSvgCache.get(codeKey);
      if (cached) {
        node.innerHTML = cached.svgHtml;
        node.setAttribute('data-processed', 'true');
        node.style.whiteSpace = 'normal';
        const svgEl = node.querySelector('svg');
        if (svgEl && cached.width) {
          svgEl.setAttribute('width', cached.width);
          svgEl.style.width = `${cached.width}px`;
          svgEl.style.maxWidth = '100%';
          svgEl.style.height = 'auto';
        }
      }
    });

    // 5. Zastosuj dyrektywę font_base{} i do-renderuj nowe diagramy Mermaid
    const fontEl = previewPaneRef.querySelector('[data-font-base]') as HTMLElement | null;
    previewPaneRef.style.fontSize = fontEl?.dataset.fontBase ? `${fontEl.dataset.fontBase}px` : '';

    hasRenderedCurrentNote = true;

    const timer = setTimeout(async () => {
      try {
        if (!previewPaneRef) return;
        await renderMermaidDiagrams(previewPaneRef);
        // Zapisz nowo wyrenderowane diagramy Mermaid do cache
        previewPaneRef.querySelectorAll<HTMLElement>('.mermaid[data-processed="true"]').forEach((node) => {
          const svg = node.querySelector('svg');
          if (!svg) return;
          // Odczytujemy oryginalny klucz jeśli był przechowywany lub pomijamy jeśli brak
          const rawKey = node.getAttribute('data-mermaid-src');
          if (rawKey) {
            mermaidSvgCache.set(rawKey, {
              svgHtml: node.innerHTML,
              width: svg.getAttribute('width'),
            });
          }
        });
      } catch (err) {
        console.warn('NoteSplitView Mermaid render error:', err);
      }
    }, 30);

    // Zapisz oryginalny kod przed mermaid.run() dla świeżych bloków
    container.querySelectorAll<HTMLElement>('.mermaid:not([data-processed="true"])').forEach((node) => {
      const src = (node.textContent || '').trim();
      if (src) node.setAttribute('data-mermaid-src', src);
    });

    onCleanup(() => clearTimeout(timer));
  });

  // Inteligentny Autozapis z debouncem (2.5s)
  createEffect(() => {
    content();
    title();
    if (loading() || !props.noteId || !hasUnsavedChanges()) return;

    const timer = setTimeout(() => {
      if (hasUnsavedChanges() && !saving()) {
        handleSave(true);
      }
    }, 2500);

    onCleanup(() => clearTimeout(timer));
  });

  const handleSave = async (silent: boolean = false): Promise<boolean> => {
    const targetNoteId = props.noteId;
    const savedTitleAttempt = title();
    const savedContentAttempt = content();

    setSaving(true);
    setSuccessMsg(false);
    setSaveError(null);

    try {
      const updatedNote: any = await invoke('update_note', {
        noteId: targetNoteId,
        title: savedTitleAttempt,
        content: savedContentAttempt,
      });

      if (props.noteId !== targetNoteId) {
        return false;
      }

      setLastSavedTitle(savedTitleAttempt);
      setLastSavedContent(savedContentAttempt);

      // Jeśli backend uzupełnił nowe zadania o @task{id=...}, zaktualizuj edytor bez nadpisywania nowszych zmian użytkownika
      if (
        updatedNote &&
        updatedNote.content &&
        updatedNote.content !== savedContentAttempt &&
        content() === savedContentAttempt
      ) {
        applyEditorValue(updatedNote.content, textareaRef?.selectionStart, textareaRef?.selectionEnd, false);
        setLastSavedContent(updatedNote.content);
      }

      await fetchProjectNotes();
      await fetchGraphBacklinks();
      props.onSave?.();
      setSuccessMsg(true);
      if (!silent) {
        toastStore.success('Zapisano dokument NVT');
      }
      setTimeout(() => setSuccessMsg(false), 2000);
      return true;
    } catch (e) {
      console.error('Failed to save note', e);
      const errText = e instanceof Error ? e.message : String(e || 'Nieznany błąd zapisu');
      setSaveError(errText);
      if (!silent) {
        toastStore.error('Błąd zapisu notatki');
      }
      return false;
    } finally {
      setSaving(false);
    }
  };

  // Dynamiczny Spis Treści (Outline Headings) z obsługą @id{...} i numerów linii
  const headings = createMemo(() => extractHeadingsFromText(content()));

  const jumpToHeading = (slug: string, lineIndex: number) => {
    const mode = viewMode();

    if (mode === 'preview' || mode === 'split') {
      const headingEl = previewPaneRef?.querySelector(`#heading-${CSS.escape(slug)}`);
      if (headingEl) {
        headingEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        headingEl.classList.add('nvt-heading-highlight');
        setTimeout(() => headingEl.classList.remove('nvt-heading-highlight'), 1800);
      }
    }

    if ((mode === 'code' || mode === 'split') && textareaRef) {
      const charOffset = getLineCharOffset(content(), lineIndex);
      const coords = getCaretCoordinates(textareaRef, charOffset);
      textareaRef.focus();
      textareaRef.setSelectionRange(charOffset, charOffset);
      textareaRef.scrollTop = Math.max(0, coords.top - textareaRef.clientHeight * 0.25);
    }
  };

  // ================= INLINE FIND & REPLACE =================
  const findMatches = createMemo<{ start: number; end: number }[]>(() => {
    const q = findQuery();
    if (!q) return [];
    const text = content();
    const haystack = findCaseSensitive() ? text : text.toLowerCase();
    const needle = findCaseSensitive() ? q : q.toLowerCase();
    if (!needle) return [];

    const results: { start: number; end: number }[] = [];
    let pos = 0;
    while (pos <= haystack.length - needle.length) {
      const idx = haystack.indexOf(needle, pos);
      if (idx === -1) break;
      results.push({ start: idx, end: idx + needle.length });
      pos = idx + Math.max(1, needle.length);
    }
    return results;
  });

  const selectMatchInEditor = (idx: number) => {
    const matches = findMatches();
    if (matches.length === 0 || !textareaRef) return;
    const normalized = ((idx % matches.length) + matches.length) % matches.length;
    setActiveMatchIdx(normalized);
    const m = matches[normalized];
    const coords = getCaretCoordinates(textareaRef, m.start);
    textareaRef.setSelectionRange(m.start, m.end);
    textareaRef.scrollTop = Math.max(0, coords.top - textareaRef.clientHeight * 0.35);
  };

  const openFindBar = (withReplace: boolean) => {
    if (viewMode() === 'preview') {
      updateViewMode('split');
    }
    if (textareaRef) {
      const sel = content().substring(textareaRef.selectionStart, textareaRef.selectionEnd);
      if (sel && !sel.includes('\n')) {
        setFindQuery(sel);
      }
    }
    setIsFindOpen(true);
    if (withReplace) {
      setIsReplaceOpen(true);
    }
    setTimeout(() => {
      findInputRef?.focus();
      findInputRef?.select();
    }, 10);
  };

  const closeFindBar = () => {
    setIsFindOpen(false);
    textareaRef?.focus();
  };

  const findNext = () => {
    const matches = findMatches();
    if (matches.length === 0) return;
    selectMatchInEditor(activeMatchIdx() + 1);
  };

  const findPrev = () => {
    const matches = findMatches();
    if (matches.length === 0) return;
    selectMatchInEditor(activeMatchIdx() - 1);
  };

  const replaceCurrent = () => {
    const matches = findMatches();
    if (matches.length === 0) return;
    const idx = Math.min(activeMatchIdx(), matches.length - 1);
    const m = matches[idx];
    const rep = replaceQuery();
    const cur = content();
    const updated = cur.substring(0, m.start) + rep + cur.substring(m.end);
    applyEditorValue(updated, m.start, m.start + rep.length, false);
    setTimeout(() => selectMatchInEditor(idx), 0);
  };

  const replaceAll = () => {
    const matches = findMatches();
    if (matches.length === 0) return;
    const rep = replaceQuery();
    const cur = content();
    let out = '';
    let lastEnd = 0;
    for (const m of matches) {
      out += cur.substring(lastEnd, m.start) + rep;
      lastEnd = m.end;
    }
    out += cur.substring(lastEnd);
    applyEditorValue(out, 0, 0, false);
    setActiveMatchIdx(0);
    toastStore.success(`Zastąpiono ${matches.length} wystąpień`);
  };

  // ================= SCROLL SYNC =================
  const handleEditorScroll = () => {
    if (!scrollSyncEnabled() || viewMode() !== 'split' || !textareaRef || !previewPaneRef) return;
    if (activeScrollSource === 'preview') return;

    activeScrollSource = 'editor';
    const maxEditorScroll = Math.max(1, textareaRef.scrollHeight - textareaRef.clientHeight);
    const ratio = textareaRef.scrollTop / maxEditorScroll;
    const maxPreviewScroll = Math.max(0, previewPaneRef.scrollHeight - previewPaneRef.clientHeight);
    previewPaneRef.scrollTop = ratio * maxPreviewScroll;

    if (scrollUnlockTimer !== undefined) window.clearTimeout(scrollUnlockTimer);
    scrollUnlockTimer = window.setTimeout(() => {
      activeScrollSource = null;
    }, 60);
  };

  const handlePreviewScroll = () => {
    if (!scrollSyncEnabled() || viewMode() !== 'split' || !textareaRef || !previewPaneRef) return;
    if (activeScrollSource === 'editor') return;

    activeScrollSource = 'preview';
    const maxPreviewScroll = Math.max(1, previewPaneRef.scrollHeight - previewPaneRef.clientHeight);
    const ratio = previewPaneRef.scrollTop / maxPreviewScroll;
    const maxEditorScroll = Math.max(0, textareaRef.scrollHeight - textareaRef.clientHeight);
    textareaRef.scrollTop = ratio * maxEditorScroll;

    if (scrollUnlockTimer !== undefined) window.clearTimeout(scrollUnlockTimer);
    scrollUnlockTimer = window.setTimeout(() => {
      activeScrollSource = null;
    }, 60);
  };

  // ================= AUTOCOMPLETE =================
  const positionAutocompletePopup = (cursorPos: number) => {
    if (!textareaRef) return;
    const coords = getCaretCoordinates(textareaRef, cursorPos);
    const rect = textareaRef.getBoundingClientRect();

    const POPUP_W = 380;
    const POPUP_H = 340;
    const MARGIN = 10;

    let top = rect.top + coords.top - textareaRef.scrollTop + coords.height + 4;
    let left = rect.left + coords.left - textareaRef.scrollLeft;

    if (left + POPUP_W > window.innerWidth - MARGIN) {
      left = Math.max(MARGIN, window.innerWidth - POPUP_W - MARGIN);
    }
    if (left < MARGIN) left = MARGIN;

    if (top + POPUP_H > window.innerHeight - MARGIN) {
      const aboveTop = rect.top + coords.top - textareaRef.scrollTop - POPUP_H - 4;
      top = aboveTop >= MARGIN ? aboveTop : Math.max(MARGIN, window.innerHeight - POPUP_H - MARGIN);
    }
    if (top < MARGIN) top = MARGIN;

    setAutocompletePos({ top, left });
  };

  const checkAutocomplete = () => {
    if (!textareaRef) return;
    const cursorPos = textareaRef.selectionStart;
    const text = content();
    const textBefore = text.substring(0, cursorPos);

    const lastNewline = textBefore.lastIndexOf('\n');
    const currentLineBefore = lastNewline === -1 ? textBefore : textBefore.substring(lastNewline + 1);

    // 1. Atrybuty zadania @task{...}
    const taskMatch = currentLineBefore.match(/(?:^|[^\w_])@task\{([^}\n]*)$/);
    if (taskMatch) {
      const innerRaw = taskMatch[1];
      const triggerLen = 6;
      const tagStart = cursorPos - innerRaw.length - triggerLen;

      setAutocompleteTrigger('task');
      setAutocompleteMode('tasks');
      setAutocompleteTriggerStart(tagStart);
      setAutocompleteTargetNoteTitle('');

      const parts = innerRaw.split(',');
      const activeAttrRaw = parts[parts.length - 1].trim();
      const activeAttr = activeAttrRaw.toLowerCase();
      setAutocompleteQuery(activeAttr);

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

      const hourItems: AutocompleteItem[] = [1, 2, 4, 8].map((h) => ({
        id: `hours-${h}`,
        type: 'task',
        title: `estimated_hours=${h}`,
        subtitle: `Szacowany nakład pracy: ${h}h`,
        badge: `${h}h`,
        badgeColor: '129, 140, 248',
        iconType: 'atom',
        insertTarget: `estimated_hours=${h}`,
      }));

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

    // 1b. Referencje wydarzeń kalendarza @event{...}
    const eventMatch = currentLineBefore.match(/(?:^|[^\w_])@event\{([^}\n]*)$/);
    if (eventMatch) {
      const q = eventMatch[1].trim().toLowerCase();
      const triggerLen = 7;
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

    // 2. Szybkie komendy Slash /
    const slashMatch = currentLineBefore.match(/(?:^|\s)\/([a-zA-Z0-9_-]*)$/);
    if (slashMatch) {
      const q = slashMatch[1].toLowerCase();
      const triggerLen = q.length + 1;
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

    // 3. Otwarte p{ lub [[
    const pMatch = currentLineBefore.match(/(?:^|[^\w_])p\{([^}\n]*)$/);
    const wikiMatch = currentLineBefore.match(/(?:^|[^\w_])\[\[([^\]\n]*)$/);

    if (pMatch || wikiMatch) {
      const isP = !!pMatch;
      const match = isP ? pMatch! : wikiMatch!;
      const innerRaw = match[1];
      const triggerLen = 2;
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
              insertTarget: `#${h.slug}`,
            }));
          setAutocompleteItems(filtered);
        } else {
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
                insertTarget: `${targetNote.title}#${h.slug}`,
              }));
            setAutocompleteItems(filtered);
          } else {
            setAutocompleteItems([]);
          }
        }
      } else {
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
        const updated = text.substring(0, start) + text.substring(cursorPos);
        applyEditorValue(updated, start, start, false);
        item.action();
        return;
      }

      const replacement = item.insertTarget;
      const updated = text.substring(0, start) + replacement + text.substring(cursorPos);
      const nextPos = start + replacement.length;
      applyEditorValue(updated, nextPos, nextPos, false);
      return;
    }

    if (trigger === 'task') {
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
      setIsAutocompleteOpen(false);
      const nextPos = start + replacement.length;
      applyEditorValue(updated, nextPos, nextPos, false);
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
      const nextPos = start + replacement.length;
      applyEditorValue(updated, nextPos, nextPos, false);
      return;
    }

    // Dla p{} oraz [[...]]
    const hasClosingP = trigger === 'p' && afterCursor.startsWith('}');
    const hasClosingWiki = trigger === 'wiki' && afterCursor.startsWith(']]');

    const replacement = trigger === 'p' ? `p{${item.insertTarget}}` : `[[${item.insertTarget}]]`;
    const end = cursorPos + (hasClosingP ? 1 : hasClosingWiki ? 2 : 0);
    const updated = text.substring(0, start) + replacement + text.substring(end);
    setIsAutocompleteOpen(false);
    const nextPos = start + replacement.length;
    applyEditorValue(updated, nextPos, nextPos, false);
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

  // Wstawianie tekstu z paska narzędzi / modali / upuszczenia (działa także w trybie 'preview')
  const insertSnippet = (prefix: string, suffix: string = '') => {
    setOpenDropdown(null);
    const current = content();
    if (!textareaRef) {
      const placeholder = suffix ? 'tekst' : '';
      const replacement = prefix + placeholder + suffix;
      const needsGap = current.length > 0 && !current.endsWith('\n') && !prefix.startsWith('\n');
      const updated = current + (needsGap ? '\n' : '') + replacement;
      applyEditorValue(updated, updated.length, updated.length, false);
      return;
    }

    const start = textareaRef.selectionStart;
    const end = textareaRef.selectionEnd;
    const selected = current.substring(start, end);
    const placeholder = suffix ? 'tekst' : '';
    const replacement = prefix + (selected || placeholder) + suffix;
    const updated = current.substring(0, start) + replacement + current.substring(end);

    const selStart = prefix.length ? start + prefix.length : start;
    const selEnd = start + replacement.length;
    applyEditorValue(updated, selStart, selEnd, false);
  };

  // Obsługa interaktywnych elementów w podglądzie (checkboxy oraz linki grafu)
  const handlePreviewClick = async (e: MouseEvent) => {
    const target = e.target as HTMLElement;

    // 1. Link do notatki lub nagłówka (.nvt-point-link)
    const pointLink = target.closest('.nvt-point-link') as HTMLElement | null;
    if (pointLink) {
      e.preventDefault();
      const targetSlug = pointLink.getAttribute('data-target') || '';
      const noteSlug = pointLink.getAttribute('data-note') || '';
      const headingSlug = pointLink.getAttribute('data-heading') || '';

      if (headingSlug && (!noteSlug || noteSlug === props.noteId)) {
        const headingEl = previewPaneRef?.querySelector(`#heading-${CSS.escape(headingSlug)}`);
        if (headingEl) {
          headingEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          headingEl.classList.add('nvt-heading-highlight');
          setTimeout(() => headingEl.classList.remove('nvt-heading-highlight'), 1800);
          return;
        }
      }

      if (props.onNavigateNote) {
        props.onNavigateNote(noteSlug || targetSlug, headingSlug);
      }
      return;
    }

    // 1b. Referencja wydarzenia kalendarza (.nvt-event-chip lub .nvt-cal-row)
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

    // 2a-bis. Interaktywne bloki proposal{} (data-nvt-action="apply-proposal")
    const applyProposalBtn = target.closest('[data-nvt-action="apply-proposal"]') as HTMLButtonElement | null;
    if (applyProposalBtn) {
      e.preventDefault();
      e.stopPropagation();
      if (applyProposalBtn.disabled) return;
      if (!props.projectId) {
        toastStore.warning('Otwórz notatkę w ramach projektu, aby utworzyć zadania z propozycji');
        return;
      }
      const action = applyProposalBtn.getAttribute('data-proposal-action') || 'create_tasks';
      if (action !== 'create_tasks') {
        toastStore.info(`Akcja propozycji „${action}” nie jest jeszcze obsługiwana`);
        return;
      }
      let titles: string[] = [];
      const rawJson = applyProposalBtn.getAttribute('data-proposal-tasks');
      if (rawJson) {
        try {
          const parsed = JSON.parse(rawJson);
          if (Array.isArray(parsed)) {
            titles = parsed.map((t) => String(t).trim()).filter(Boolean);
          }
        } catch {
          titles = [];
        }
      }
      if (titles.length === 0) {
        const card = applyProposalBtn.closest('.nvt-proposal-card');
        if (card) {
          titles = Array.from(card.querySelectorAll('li, .nvt-checkbox-label'))
            .map((el) => (el.textContent || '').trim())
            .filter(Boolean);
        }
      }
      if (titles.length === 0) {
        toastStore.warning('Brak pozycji listy do utworzenia jako zadania w tej propozycji');
        return;
      }
      const startCol = projectColumns().find((c) => c.is_start) || projectColumns()[0];
      if (!startCol) {
        toastStore.error('Brak kolumn Kanban w projekcie');
        return;
      }
      applyProposalBtn.disabled = true;
      try {
        await invoke('create_tasks_batch', {
          projectId: props.projectId,
          columnId: startCol.id,
          tasks: titles.map((title) => ({
            title,
            description: `Utworzono z bloku proposal{} w notatce ${props.noteId || ''}`.trim(),
            priority: 'medium',
          })),
          source: 'nvt_editor',
        });
        applyProposalBtn.textContent = `Dodano (${titles.length})`;
        applyProposalBtn.classList.add('is-applied');
        await fetchProjectTasks();
        setNvtRefreshNonce((n) => n + 1);
        toastStore.success(`Utworzono ${titles.length} zadań z propozycji NVT`);
      } catch (err: any) {
        applyProposalBtn.disabled = false;
        console.error('Failed to apply NVT proposal:', err);
        toastStore.error(`Nie udało się utworzyć zadań z propozycji: ${err?.message || err}`);
      }
      return;
    }

    // 2a. Akcje interaktywne w live widgetach task_list{} / kanban{} (data-nvt-action)
    const toggleBtn = target.closest('[data-nvt-action="toggle-task"]') as HTMLElement | null;
    if (toggleBtn) {
      e.preventDefault();
      e.stopPropagation();
      const taskId = toggleBtn.getAttribute('data-task-id');
      if (taskId) {
        try {
          await invoke('quick_complete_task', { taskId });
          await fetchProjectTasks();
          setNvtRefreshNonce((n) => n + 1);
          props.onSave?.();
        } catch (err) {
          console.error('Failed to toggle live widget task:', err);
          toastStore.error('Nie udało się zmienić statusu zadania');
        }
      }
      return;
    }

    const openTaskEl = target.closest('[data-nvt-action="open-task"]') as HTMLElement | null;
    if (openTaskEl) {
      e.preventDefault();
      const taskId = openTaskEl.getAttribute('data-task-id');
      if (taskId) {
        let found = projectTasks().find((t) => t.id === taskId) as Task | undefined;
        if (!found && props.projectId) {
          try {
            const list = await invoke<Task[]>('list_tasks', { projectId: props.projectId });
            setProjectTasks(list || []);
            found = (list || []).find((t) => t.id === taskId);
          } catch (err) {
            console.error('Failed to load tasks for preview TaskModal:', err);
          }
        }
        if (found) {
          setEditingPreviewTask(found);
        } else {
          toastStore.warning('Nie znaleziono zadania w projekcie');
        }
      }
      return;
    }

    // 2b. Checkbox zadania inline (@task{})
    const checkboxContainer = target.closest('.nvt-checkbox') as HTMLElement | null;
    if (!checkboxContainer) return;

    const taskId = checkboxContainer.getAttribute('data-task-id');
    if (taskId) {
      try {
        if (hasUnsavedChanges()) {
          const flushed = await handleSave(true);
          if (!flushed) {
            toastStore.error('Nie udało się zapisać zmian przed przełączeniem zadania');
            return;
          }
        }
        const toggledTask: any = await invoke('toggle_nvt_task', {
          taskId,
          noteId: props.noteId,
        });
        syncTaskCheckboxInMemory(
          toggledTask?.id || taskId,
          toggledTask?.short_id,
          Boolean(toggledTask?.completed_at)
        );
        await fetchProjectTasks();
        setNvtRefreshNonce((n) => n + 1);
        props.onSave?.();
      } catch (err) {
        console.error('Failed to toggle task from NVT checkbox:', err);
        toastStore.error('Nie udało się zmienić statusu zadania');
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
          .map((t) => t.trim().replace(/^(?:\+\[[ xX]?\]|- \[[ xX]?\]|\*\s+|-\s+|•\s+)/, '').trim())
          .filter(Boolean)
          .map((t) => `+[] ${t} @task{priority=medium}`)
          .join('\n');
        const updated = content().trimEnd() + '\n\n## Wygenerowane Atomy Zadań (AI):\n' + taskSnippets + '\n';
        applyEditorValue(updated, updated.length, updated.length, false);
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

  // Obsługa przesuwania splitterem (Draggable Resizer) z blokadą kursora i selekcji
  const startResizing = (e: PointerEvent) => {
    e.preventDefault();
    setIsResizing(true);

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (!containerRef) return;
      const rect = containerRef.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPercent = ((moveEvent.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(80, Math.max(20, Math.round(rawPercent)));
      setSplitRatio(clamped);
    };

    const cleanup = () => {
      setIsResizing(false);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      try {
        localStorage.setItem(STORAGE_SPLIT_RATIO_KEY, String(splitRatio()));
      } catch {
        // ignore
      }
      resizeCleanup = null;
    };

    const onPointerUp = () => {
      cleanup();
    };

    resizeCleanup = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  };

  // Drag & Drop + Paste obrazów i linków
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

  const uploadAndInsertImage = (file: File, fileName: string) => {
    if (!props.projectId) {
      toastStore.warning('Brak aktywnego projektu — nie można zapisać grafiki w zasobach.');
      return;
    }

    setIsUploadingImage(true);
    const reader = new FileReader();
    reader.onload = async (evt) => {
      const base64Url = evt.target?.result as string;
      try {
        if (!base64Url) return;
        const res: any = await invoke('save_project_image', {
          projectId: props.projectId,
          folder: 'images',
          fileName,
          base64Data: base64Url,
          createNote: false,
        });
        const imgSrc = res?.asset_url || res?.relative_path;
        if (!imgSrc) {
          throw new Error('Brak ścieżki zwróconej przez backend');
        }
        insertSnippet(`\nimage{src="${imgSrc}", width=520, align=center, scale=1.0, shadow=true, radius=10}\n`);
        toastStore.success(`Zapisano grafikę "${fileName}" w projekcie`);
      } catch (err) {
        console.warn('Could not save pasted/dropped image to assets:', err);
        toastStore.warning(
          `Nie udało się zapisać grafiki "${fileName}" w zasobach projektu — pominięto osadzanie surowego base64.`
        );
      } finally {
        setIsUploadingImage(false);
      }
    };
    reader.onerror = () => {
      setIsUploadingImage(false);
      toastStore.error(`Nie udało się odczytać pliku "${fileName}"`);
    };
    reader.readAsDataURL(file);
  };

  const handleEditorPaste = async (e: ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (!file) continue;
        uploadAndInsertImage(file, `pasted_${Date.now()}.png`);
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
          uploadAndInsertImage(f, f.name);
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

        if (typeof (document as any).caretRangeFromPoint === 'function') {
          const range = (document as any).caretRangeFromPoint(e.clientX, e.clientY);
          if (range && range.startContainer && textarea.contains(range.startContainer)) {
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
        const nextCaret = safePos + insertedSnippet.length;
        applyEditorValue(updated, nextCaret, nextCaret, false);
      } else {
        // W trybie 'preview' dopisz odnośnik na końcu dokumentu
        const curVal = content();
        const sep = curVal.length > 0 && !curVal.endsWith('\n') ? '\n' : '';
        const updated = curVal + sep + linkToInsert;
        applyEditorValue(updated, updated.length, updated.length, false);
      }

      toastStore.success(`Wstawiono odnośnik do notatki: ${linkToInsert}`);
    }
  };

  // Diff zewnętrznej aktualizacji (lokalny bufor vs wersja z dysku)
  const externalDiff = createMemo(() => {
    const remote = pendingRemoteNote();
    if (!remote) return null;
    return computeLineDiff(content(), remote.content);
  });

  // Statystyki dokumentu (Live Telemetry & Meta)
  const wordsCount = createMemo(() => {
    const text = content().trim();
    return text ? text.split(/\s+/).length : 0;
  });

  const atomsCount = createMemo(() => {
    const matches = content().match(/(@task\{|\+\[\s*\]|\+\[[xX~\/]\])/g);
    return matches ? matches.length : 0;
  });

  const linksCount = createMemo(() => {
    const text = content();
    const wikiMatches = text.match(/\[\[[^\]]+\]\]/g);
    const pointMatches = text.match(/(?:^|[^\w_])p\{[^}]+\}/g);
    return (wikiMatches ? wikiMatches.length : 0) + (pointMatches ? pointMatches.length : 0);
  });

  return (
    <div class="note-split-view" classList={{ 'is-zen': isZenMode() }}>
      {/* 1. Header Bar */}
      <div class="note-header-bar">
        <div class="note-title-wrapper" title={title() || 'Tytuł notatki'}>
          <Show when={props.isSidebarCollapsed && !isZenMode() && props.onToggleSidebar}>
            <button
              type="button"
              class="btn-header-pill"
              onClick={props.onToggleSidebar}
              title="Pokaż drzewo notatek (Ctrl+\)"
              aria-label="Pokaż drzewo notatek"
              style={{ padding: '5px 7px' }}
            >
              <PanelLeftOpen size={14} />
            </button>
          </Show>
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
          {/* Wskaźnik wgrywania grafiki */}
          <Show when={isUploadingImage()}>
            <span class="ast-pill" style={{ color: 'var(--info)' }}>
              <Loader2 size={12} class="spin" />
              <span>Zapisywanie grafiki...</span>
            </span>
          </Show>

          {/* Telemetria AST (realny czas parsowania) */}
          <Show when={!isZenMode()}>
            <div class="ast-pill" title="JIT parser NovumText — rzeczywisty czas kompilacji AST">
              <span class="ast-dot-ping"></span>
              <span>AST Validated</span>
              <span style="opacity: 0.4;">•</span>
              <span style="color: var(--text-muted);">
                {parseMs() !== null ? `${parseMs()!.toFixed(1)}ms JIT` : '— JIT'}
              </span>
            </div>

            {/* Statystyki dokumentu */}
            <div class="doc-meta-stats" title="Liczba słów, atomów zadań i powiązań grafu">
              <span><strong>{wordsCount()}</strong> słów</span>
              <span style="opacity: 0.3;">/</span>
              <span><strong>{atomsCount()}</strong> Atomów</span>
              <span style="opacity: 0.3;">/</span>
              <span><strong style="color: var(--accent);">{linksCount()}</strong> Linki</span>
            </div>
          </Show>

          {/* Przełącznik trybu podglądu (Kod / Podzielony / Podgląd) */}
          <div class="view-mode-pill-group" title="Przełącz układ widoku">
            <button
              type="button"
              class={`view-mode-btn ${viewMode() === 'code' ? 'active' : ''}`}
              onClick={() => updateViewMode('code')}
            >
              <Code2 size={13} />
              <span>Kod</span>
            </button>
            <button
              type="button"
              class={`view-mode-btn ${viewMode() === 'split' ? 'active' : ''}`}
              onClick={() => updateViewMode('split')}
            >
              <Columns2 size={13} />
              <span>Podzielony</span>
            </button>
            <button
              type="button"
              class={`view-mode-btn ${viewMode() === 'preview' ? 'active' : ''}`}
              onClick={() => updateViewMode('preview')}
            >
              <Eye size={13} />
              <span>Podgląd</span>
            </button>
          </div>

          <Show when={!isZenMode()}>
            {/* Dekompozycja AI */}
            <button
              type="button"
              class="btn-ai-decompose"
              onClick={handleDecomposeAi}
              disabled={isDecomposing() || loading()}
              title="Wykryj i zatomizuj zadania kanbanowe z treści notatki przy użyciu AI"
            >
              <Sparkles size={13} />
              <span>{isDecomposing() ? 'Analiza AI...' : 'Dekomponuj (AI)'}</span>
            </button>

            {/* Spis Treści (Outline) */}
            <button
              type="button"
              class={`btn-header-pill btn-outline-toggle ${isOutlineOpen() ? 'active' : ''}`}
              onClick={() => setIsOutlineOpen(!isOutlineOpen())}
              title="Pokaż / Ukryj spis treści dokumentu (Outline)"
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
            >
              <BookOpen size={13} />
              <span>Przewodnik NVT</span>
            </button>

            {/* Otwórz w Noven IDE */}
            <Show when={noteFilePath()}>
              <button
                type="button"
                class="btn-header-pill"
                onClick={async () => {
                  try {
                    await invoke('launch_noven_ide', {
                      projectId: props.projectId,
                      litePath: noteFilePath(),
                    });
                    toastStore.info('Otwieranie notatki w Noven IDE...');
                  } catch (e: any) {
                    toastStore.error(`${e}`);
                  }
                }}
                title="Otwórz ten plik w Noven IDE (tryb Lite)"
              >
                <Code2 size={13} />
                <span>IDE</span>
              </button>
            </Show>
          </Show>

          {/* Tryb Skupienia (Zen) */}
          <button
            type="button"
            class={`btn-header-pill btn-zen-toggle ${isZenMode() ? 'active' : ''}`}
            onClick={toggleZenMode}
            title={isZenMode() ? 'Wyjdź z trybu skupienia (Esc)' : 'Tryb skupienia (Zen)'}
          >
            {isZenMode() ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span>{isZenMode() ? 'Wyjdź z Zen' : 'Zen'}</span>
          </button>

          {/* Wskaźnik Stanu Zapisu */}
          <div class="save-status-badge">
            <Show
              when={!saving()}
              fallback={
                <span style={{ color: 'var(--info)', display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                  <Loader2 size={13} class="spin" /> Zapisywanie...
                </span>
              }
            >
              <Show
                when={!saveError()}
                fallback={
                  <button
                    type="button"
                    class="save-status-error-btn"
                    onClick={() => handleSave(false)}
                    title={`Błąd zapisu: ${saveError()}. Kliknij, aby ponowić.`}
                  >
                    <AlertCircle size={13} />
                    <span>Błąd zapisu</span>
                  </button>
                }
              >
                <Show
                  when={!successMsg()}
                  fallback={
                    <span style={{ color: 'var(--success)', display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                      <Check size={13} /> Zapisano!
                    </span>
                  }
                >
                  <Show
                    when={hasUnsavedChanges()}
                    fallback={
                      <span style={{ color: 'var(--text-muted)', opacity: 0.75, display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                        <Check size={13} style={{ color: 'var(--success)' }} /> Zapisano
                      </span>
                    }
                  >
                    <span style={{ color: 'var(--warning)', display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                      • Niezapisane
                    </span>
                  </Show>
                </Show>
              </Show>
            </Show>
          </div>

          <button
            type="button"
            class="btn btn-primary btn-sm btn-save-note"
            onClick={() => handleSave(false)}
            disabled={saving() || loading()}
          >
            <Save size={13} />
            <span>Zapisz</span>
          </button>
        </div>
      </div>

      {/* 2. Kompaktowy, pogrupowany pasek narzędzi (bez poziomego obcinania) */}
      <Show when={!isZenMode()}>
        <div class="note-toolbar" ref={toolbarRef}>
          {/* Formatowanie podstawowe (ikony) */}
          <button type="button" class="toolbar-btn is-icon-only" onClick={() => insertSnippet('# ')} title="Nagłówek H1">
            <Heading1 size={14} />
          </button>
          <button type="button" class="toolbar-btn is-icon-only" onClick={() => insertSnippet('## ')} title="Nagłówek H2">
            <Heading2 size={14} />
          </button>
          <button type="button" class="toolbar-btn is-icon-only" onClick={() => insertSnippet('### ')} title="Nagłówek H3">
            <Heading3 size={14} />
          </button>

          <div class="toolbar-group-divider"></div>

          <button type="button" class="toolbar-btn is-icon-only" onClick={() => insertSnippet('*{', '}')} title="Pogrubienie (*{...})">
            <Bold size={14} />
          </button>
          <button type="button" class="toolbar-btn is-icon-only" onClick={() => insertSnippet('_{', '}')} title="Kursywa (_{...})">
            <Italic size={14} />
          </button>
          <button type="button" class="toolbar-btn is-icon-only" onClick={() => insertSnippet('__{', '}')} title="Podkreślenie (__{...})">
            <Underline size={14} />
          </button>
          <button type="button" class="toolbar-btn is-icon-only" onClick={() => insertSnippet('~{', '}')} title="Przekreślenie (~{...})">
            <Strikethrough size={14} />
          </button>
          <button type="button" class="toolbar-btn is-icon-only" onClick={() => insertSnippet('`', '`')} title="Kod inline (`...`)">
            <Code size={14} />
          </button>

          <div class="toolbar-group-divider"></div>

          <button type="button" class="toolbar-btn is-icon-only" onClick={() => insertSnippet('- ')} title="Lista punktowana">
            <List size={14} />
          </button>
          <button type="button" class="toolbar-btn is-icon-only" onClick={() => insertSnippet('+[] ')} title="Checklista (+[])">
            <CheckSquare size={14} />
          </button>

          {/* Align dropdown */}
          <div class="toolbar-dropdown-wrapper">
            <button
              type="button"
              class={`toolbar-btn ${openDropdown() === 'align' ? 'is-active' : ''}`}
              onClick={() => setOpenDropdown(openDropdown() === 'align' ? null : 'align')}
              title="Wyrównanie tekstu"
            >
              <AlignLeft size={14} />
              <ChevronDown size={11} />
            </button>
            <Show when={openDropdown() === 'align'}>
              <div class="toolbar-dropdown-menu">
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('align{left, ', '}')}>
                  <span class="toolbar-dropdown-item-left"><AlignLeft size={13} /> Do lewej</span>
                  <span class="toolbar-dropdown-hint">align&#123;left&#125;</span>
                </button>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('center{', '}')}>
                  <span class="toolbar-dropdown-item-left"><AlignCenter size={13} /> Wyśrodkuj</span>
                  <span class="toolbar-dropdown-hint">center&#123;&#125;</span>
                </button>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('right{', '}')}>
                  <span class="toolbar-dropdown-item-left"><AlignRight size={13} /> Do prawej</span>
                  <span class="toolbar-dropdown-hint">right&#123;&#125;</span>
                </button>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('justify{', '}')}>
                  <span class="toolbar-dropdown-item-left"><AlignJustify size={13} /> Wyjustuj</span>
                  <span class="toolbar-dropdown-hint">justify&#123;&#125;</span>
                </button>
              </div>
            </Show>
          </div>

          <button type="button" class="toolbar-btn is-icon-only" onClick={() => insertSnippet('[[', ']]')} title="Wikilink ([[Notatka]])">
            <LinkIcon size={14} />
          </button>
          <button type="button" class="toolbar-btn is-icon-only" onClick={() => setIsImageModalOpen(true)} title="Wstaw obrazek NVT">
            <ImageIcon size={14} style={{ color: 'var(--info)' }} />
          </button>

          <div class="toolbar-group-divider"></div>

          {/* Dropdown 1: Wstaw blok */}
          <div class="toolbar-dropdown-wrapper">
            <button
              type="button"
              class={`toolbar-btn ${openDropdown() === 'blocks' ? 'is-active' : ''}`}
              onClick={() => setOpenDropdown(openDropdown() === 'blocks' ? null : 'blocks')}
            >
              <Layers size={13} />
              <span>Wstaw blok</span>
              <ChevronDown size={11} />
            </button>
            <Show when={openDropdown() === 'blocks'}>
              <div class="toolbar-dropdown-menu" style={{ 'min-width': '250px' }}>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('\nnote{\n', '\n}\n')}>
                  <span class="toolbar-dropdown-item-left"><Info size={13} style={{ color: 'var(--accent)' }} /> Callout: Notatka</span>
                  <span class="toolbar-dropdown-hint">note&#123;&#125;</span>
                </button>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('\ntip{\n', '\n}\n')}>
                  <span class="toolbar-dropdown-item-left"><Lightbulb size={13} style={{ color: 'var(--success)' }} /> Callout: Wskazówka</span>
                  <span class="toolbar-dropdown-hint">tip&#123;&#125;</span>
                </button>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('\nwarn{\n', '\n}\n')}>
                  <span class="toolbar-dropdown-item-left"><AlertTriangle size={13} style={{ color: 'var(--warning)' }} /> Callout: Ostrzeżenie</span>
                  <span class="toolbar-dropdown-hint">warn&#123;&#125;</span>
                </button>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('\nerror{\n', '\n}\n')}>
                  <span class="toolbar-dropdown-item-left"><AlertCircle size={13} style={{ color: 'var(--error)' }} /> Callout: Błąd</span>
                  <span class="toolbar-dropdown-hint">error&#123;&#125;</span>
                </button>
                <button
                  type="button"
                  class="toolbar-dropdown-item"
                  onClick={() => {
                    setOpenDropdown(null);
                    setIsBoxModalOpen(true);
                  }}
                >
                  <span class="toolbar-dropdown-item-left"><Package size={13} style={{ color: 'var(--accent)' }} /> Własny Box (Kreator)</span>
                  <span class="toolbar-dropdown-hint">box&#123;&#125;</span>
                </button>
                <button
                  type="button"
                  class="toolbar-dropdown-item"
                  onClick={() =>
                    insertSnippet(
                      '\n@trace{title="Ślad rozumowania AST", badge="3 fazy", collapsible=true}\nc{#10b981}[[1. Analiza]] ',
                      '\n@end\n'
                    )
                  }
                >
                  <span class="toolbar-dropdown-item-left"><GitBranch size={13} style={{ color: 'var(--info)' }} /> Ślad @trace</span>
                  <span class="toolbar-dropdown-hint">@trace&#123;&#125;</span>
                </button>
                <button
                  type="button"
                  class="toolbar-dropdown-item"
                  onClick={() =>
                    insertSnippet(
                      '\n```mermaid\ngraph TD\n    A[Początek] --> B{Decyzja}\n    B -->|Tak| C[Sukces]\n    B -->|Nie| D[Koniec]\n```\n'
                    )
                  }
                >
                  <span class="toolbar-dropdown-item-left"><Workflow size={13} style={{ color: 'var(--info)' }} /> Diagram Mermaid</span>
                  <span class="toolbar-dropdown-hint">```mermaid</span>
                </button>
                <button
                  type="button"
                  class="toolbar-dropdown-item"
                  onClick={() =>
                    insertSnippet(
                      '\ntable{border=1}\n[!Kolumna A! | !Kolumna B! | !Status!]\n[Element 1  | Opis        | Gotowe ]\n[Element 2  | Zakres |>   | W toku ]\n'
                    )
                  }
                >
                  <span class="toolbar-dropdown-item-left"><Table2 size={13} style={{ color: 'var(--success)' }} /> Tabela NVT</span>
                  <span class="toolbar-dropdown-hint">table&#123;&#125;</span>
                </button>
                <button
                  type="button"
                  class="toolbar-dropdown-item"
                  onClick={() => insertSnippet('\n|||{height=80, margin="0 20px", color="#6366f1"}\n')}
                >
                  <span class="toolbar-dropdown-item-left"><SeparatorVertical size={13} /> Separator pionowy</span>
                  <span class="toolbar-dropdown-hint">|||</span>
                </button>
              </div>
            </Show>
          </div>

          {/* Dropdown 2: Wykresy live */}
          <div class="toolbar-dropdown-wrapper">
            <button
              type="button"
              class={`toolbar-btn ${openDropdown() === 'charts' ? 'is-active' : ''}`}
              onClick={() => setOpenDropdown(openDropdown() === 'charts' ? null : 'charts')}
            >
              <BarChart3 size={13} style={{ color: 'var(--accent)' }} />
              <span>Wykresy live</span>
              <ChevronDown size={11} />
            </button>
            <Show when={openDropdown() === 'charts'}>
              <div class="toolbar-dropdown-menu" style={{ 'min-width': '240px' }}>
                <button
                  type="button"
                  class="toolbar-dropdown-item"
                  onClick={() => {
                    setOpenDropdown(null);
                    setIsChartModalOpen(true);
                  }}
                >
                  <span class="toolbar-dropdown-item-left"><SlidersHorizontal size={13} style={{ color: 'var(--accent)' }} /> Kreator Wykresów</span>
                  <span class="toolbar-dropdown-hint">Modal</span>
                </button>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('\nburndown{sprint="active"}\n')}>
                  <span class="toolbar-dropdown-item-left"><TrendingDown size={13} /> Burndown Sprintu</span>
                  <span class="toolbar-dropdown-hint">burndown</span>
                </button>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('\nprogress_bar{sprint="active"}\n')}>
                  <span class="toolbar-dropdown-item-left"><Percent size={13} /> Pasek Postępu</span>
                  <span class="toolbar-dropdown-hint">progress_bar</span>
                </button>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('\nbar_graph{days=7, title="Dzienny dowóz atomów"}\n')}>
                  <span class="toolbar-dropdown-item-left"><BarChart3 size={13} /> Wykres Słupkowy</span>
                  <span class="toolbar-dropdown-hint">bar_graph</span>
                </button>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('\ncircle_graph{title="Status zadań"}\n')}>
                  <span class="toolbar-dropdown-item-left"><PieChart size={13} /> Wykres Kołowy</span>
                  <span class="toolbar-dropdown-hint">circle_graph</span>
                </button>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('\nvelocity{target=30}\n')}>
                  <span class="toolbar-dropdown-item-left"><TrendingUp size={13} /> Velocity Sprintów</span>
                  <span class="toolbar-dropdown-hint">velocity</span>
                </button>
              </div>
            </Show>
          </div>

          {/* Dropdown 3: Kalendarz & Graf */}
          <div class="toolbar-dropdown-wrapper">
            <button
              type="button"
              class={`toolbar-btn ${openDropdown() === 'graph' ? 'is-active' : ''}`}
              onClick={() => setOpenDropdown(openDropdown() === 'graph' ? null : 'graph')}
            >
              <Network size={13} style={{ color: 'var(--info)' }} />
              <span>Kalendarz & Graf</span>
              <ChevronDown size={11} />
            </button>
            <Show when={openDropdown() === 'graph'}>
              <div class="toolbar-dropdown-menu" style={{ 'min-width': '250px' }}>
                <button
                  type="button"
                  class="toolbar-dropdown-item"
                  onClick={() => insertSnippet('+[] ', ' @task{column="To Do", priority=medium}')}
                >
                  <span class="toolbar-dropdown-item-left"><Atom size={13} style={{ color: 'var(--accent)' }} /> Zadanie Kanban</span>
                  <span class="toolbar-dropdown-hint">@task&#123;&#125;</span>
                </button>
                <button
                  type="button"
                  class="toolbar-dropdown-item"
                  onClick={() => {
                    insertSnippet('@event{', '}');
                    setTimeout(() => checkAutocomplete(), 20);
                  }}
                >
                  <span class="toolbar-dropdown-item-left"><Calendar size={13} style={{ color: 'var(--info)' }} /> Wydarzenie kalendarza</span>
                  <span class="toolbar-dropdown-hint">@event&#123;&#125;</span>
                </button>
                <button
                  type="button"
                  class="toolbar-dropdown-item"
                  onClick={() => insertSnippet('\ncalendar{days=14, project="current"}\n')}
                >
                  <span class="toolbar-dropdown-item-left"><CalendarDays size={13} style={{ color: 'var(--info)' }} /> Harmonogram</span>
                  <span class="toolbar-dropdown-hint">calendar&#123;&#125;</span>
                </button>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('p{', '}')}>
                  <span class="toolbar-dropdown-item-left"><LinkIcon size={13} style={{ color: 'var(--accent)' }} /> Odnośnik punktowy</span>
                  <span class="toolbar-dropdown-hint">p&#123;&#125;</span>
                </button>
                <button type="button" class="toolbar-dropdown-item" onClick={() => insertSnippet('[[', ']]')}>
                  <span class="toolbar-dropdown-item-left"><Network size={13} /> Wikilink</span>
                  <span class="toolbar-dropdown-hint">[[...]]</span>
                </button>
              </div>
            </Show>
          </div>

          {/* Komendy / */}
          <button
            type="button"
            class="toolbar-btn"
            onClick={() => setIsCustomSlashModalOpen(true)}
            title="Dostosuj szablony i komendy ukośnika (/)"
            style={{ color: 'var(--warning)' }}
          >
            <Sparkles size={13} />
            <span>/ Komendy</span>
          </button>

          {/* Prawa sekcja paska: Undo/Redo, Szukaj, Sync Przewijania */}
          <div class="toolbar-right-cluster">
            <button
              type="button"
              class="toolbar-btn is-icon-only"
              onClick={handleUndo}
              disabled={!canUndo()}
              title="Cofnij (Ctrl+Z)"
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              class="toolbar-btn is-icon-only"
              onClick={handleRedo}
              disabled={!canRedo()}
              title="Ponów (Ctrl+Y / Ctrl+Shift+Z)"
            >
              <Redo2 size={14} />
            </button>
            <button
              type="button"
              class={`toolbar-btn is-icon-only ${isFindOpen() ? 'is-active' : ''}`}
              onClick={() => (isFindOpen() ? closeFindBar() : openFindBar(false))}
              title="Szukaj i zamień (Ctrl+F / Ctrl+H)"
            >
              <Search size={14} />
            </button>
            <Show when={viewMode() === 'split'}>
              <button
                type="button"
                class={`toolbar-btn ${scrollSyncEnabled() ? 'is-active' : ''}`}
                onClick={toggleScrollSync}
                title="Synchronizuj przewijanie edytora i podglądu"
              >
                <ArrowUpDown size={13} />
                <span>Sync</span>
              </button>
            </Show>
          </div>
        </div>
      </Show>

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
                const replacement = `@event{${refId}}`;
                const updated = cur.substring(0, range.start) + replacement + cur.substring(range.end);
                const nextPos = range.start + replacement.length;
                applyEditorValue(updated, nextPos, nextPos, false);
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

      {/* Pływające menu IntelliSense & Autouzupełnianie */}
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
        onHoverIndex={(idx) => setAutocompleteIndex(idx)}
        onClose={() => setIsAutocompleteOpen(false)}
      />

      {/* Baner zewnętrznej aktualizacji (np. AI/MCP) przy niezapisanych zmianach */}
      <Show when={externalUpdatePending()}>
        <div
          role="status"
          style={{
            display: 'flex',
            'align-items': 'center',
            'justify-content': 'space-between',
            gap: '12px',
            padding: '8px 14px',
            'background-color': 'rgba(245, 158, 11, 0.12)',
            'border-bottom': '1px solid rgba(245, 158, 11, 0.35)',
            'font-size': '12px',
            color: 'var(--text-primary)',
          }}
        >
          <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
            <AlertTriangle size={14} style={{ color: 'var(--warning)', 'flex-shrink': 0 }} />
            <span>
              Notatka została zaktualizowana zewnętrznie (np. przez AI/MCP).
              <Show when={externalDiff()}>
                {(diff) => (
                  <span style={{ 'margin-left': '8px', 'font-family': 'var(--font-mono)', 'font-size': '11px', opacity: 0.85 }}>
                    <span style={{ color: 'var(--error)' }}>-{diff().removed}</span>
                    {' / '}
                    <span style={{ color: 'var(--success)' }}>+{diff().added}</span>
                  </span>
                )}
              </Show>
            </span>
          </div>
          <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'flex-shrink': 0 }}>
            <Show when={pendingRemoteNote()}>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                style={{ 'font-size': '11px', padding: '3px 9px' }}
                onClick={() => setIsDiffPreviewOpen((v) => !v)}
              >
                {isDiffPreviewOpen() ? 'Ukryj różnice' : 'Pokaż różnice'}
              </button>
            </Show>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              style={{ 'font-size': '11px', padding: '3px 10px' }}
              onClick={reloadNoteFromBackend}
            >
              Przeładuj z dysku
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              style={{ 'font-size': '11px', padding: '3px 8px' }}
              onClick={() => {
                setExternalUpdatePending(false);
                setPendingRemoteNote(null);
                setIsDiffPreviewOpen(false);
              }}
            >
              Zachowaj lokalną
            </button>
          </div>
        </div>

        <Show when={isDiffPreviewOpen() && pendingRemoteNote() && externalDiff()}>
          <div class="nvt-external-diff-panel" data-testid="nvt-external-diff-panel">
            <div class="nvt-external-diff-header">
              <span>
                Porównanie: <strong>- lokalna (edytor)</strong> vs <strong>+ dysk (zewnętrzna)</strong>
                <Show when={pendingRemoteNote()!.title !== title()}>
                  <span style={{ 'margin-left': '10px', color: 'var(--warning)' }}>
                    Tytuł: „{title()}” → „{pendingRemoteNote()!.title}”
                  </span>
                </Show>
              </span>
              <span class="nvt-external-diff-stats">
                <span class="nvt-external-diff-stat-removed">-{externalDiff()!.removed}</span>
                <span class="nvt-external-diff-stat-added">+{externalDiff()!.added}</span>
              </span>
            </div>
            <div class="nvt-external-diff-body">
              <For each={externalDiff()!.entries}>
                {(entry) => (
                  <div
                    class="nvt-external-diff-line"
                    classList={{
                      'is-removed': entry.kind === 'removed',
                      'is-added': entry.kind === 'added',
                      'is-same': entry.kind === 'same',
                    }}
                  >
                    <span class="nvt-external-diff-ln">{entry.localLine ?? ''}</span>
                    <span class="nvt-external-diff-ln">{entry.remoteLine ?? ''}</span>
                    <span class="nvt-external-diff-sign">
                      {entry.kind === 'removed' ? '-' : entry.kind === 'added' ? '+' : ' '}
                    </span>
                    <span>{entry.text || ' '}</span>
                  </div>
                )}
              </For>
            </div>
          </div>
        </Show>
      </Show>

      {/* 3. Edytor i Podgląd */}
      <div class="split-container" ref={containerRef}>
        {/* Wysuwany Spis Treści (Outline) */}
        <Show when={isOutlineOpen() && !isZenMode()}>
          <aside class="outline-sidebar">
            <div class="outline-sidebar-header">
              <span class="outline-sidebar-title">
                <ListTree size={13} />
                <span>Spis Treści</span>
              </span>
              <button
                type="button"
                class="btn btn-ghost btn-icon"
                style={{ 'min-width': '22px', 'min-height': '22px' }}
                onClick={() => setIsOutlineOpen(false)}
                title="Zamknij spis treści"
                aria-label="Zamknij spis treści"
              >
                <X size={13} />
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
                {(h) => (
                  <button
                    type="button"
                    class="outline-item-btn"
                    onClick={() => jumpToHeading(h.slug, h.lineIndex)}
                    style={{
                      color: h.level === 1 ? 'var(--text-primary)' : h.level === 2 ? 'var(--text-secondary)' : 'var(--text-muted)',
                      'font-weight': h.level === 1 ? 600 : 400,
                      'padding-left': `${8 + (h.level - 1) * 10}px`,
                    }}
                    title={h.text}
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
              'flex-shrink': 0,
              'min-width': 0,
              'box-sizing': 'border-box',
            }}
            onDragOver={handleEditorDragOver}
            onDragLeave={handleEditorDragLeave}
            onDrop={handleEditorDrop}
          >
            {/* Inline Find & Replace Bar */}
            <Show when={isFindOpen()}>
              <div class="nvt-find-bar">
                <div class="nvt-find-row">
                  <input
                    ref={findInputRef}
                    type="text"
                    class="nvt-find-input"
                    placeholder="Szukaj w dokumencie..."
                    value={findQuery()}
                    onInput={(e) => {
                      setFindQuery(e.currentTarget.value);
                      setActiveMatchIdx(0);
                      setTimeout(() => selectMatchInEditor(0), 0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (e.shiftKey) findPrev();
                        else findNext();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        closeFindBar();
                      }
                    }}
                  />
                  <span class="nvt-find-count">
                    {findMatches().length > 0
                      ? `${Math.min(activeMatchIdx() + 1, findMatches().length)} / ${findMatches().length}`
                      : '0 / 0'}
                  </span>
                  <button
                    type="button"
                    class={`toolbar-btn ${findCaseSensitive() ? 'is-active' : ''}`}
                    onClick={() => {
                      setFindCaseSensitive(!findCaseSensitive());
                      setActiveMatchIdx(0);
                    }}
                    title="Rozróżniaj wielkość liter"
                  >
                    Aa
                  </button>
                  <button type="button" class="toolbar-btn is-icon-only" onClick={findPrev} title="Poprzedni (Shift+Enter)" disabled={findMatches().length === 0}>
                    <ChevronUp size={14} />
                  </button>
                  <button type="button" class="toolbar-btn is-icon-only" onClick={findNext} title="Następny (Enter)" disabled={findMatches().length === 0}>
                    <ChevronDown size={14} />
                  </button>
                  <button
                    type="button"
                    class={`toolbar-btn ${isReplaceOpen() ? 'is-active' : ''}`}
                    onClick={() => setIsReplaceOpen(!isReplaceOpen())}
                    title="Pokaż / ukryj zamianę"
                  >
                    Zamień
                  </button>
                  <button type="button" class="toolbar-btn is-icon-only" onClick={closeFindBar} title="Zamknij (Esc)">
                    <X size={14} />
                  </button>
                </div>

                <Show when={isReplaceOpen()}>
                  <div class="nvt-find-row">
                    <input
                      type="text"
                      class="nvt-find-input"
                      placeholder="Zamień na..."
                      value={replaceQuery()}
                      onInput={(e) => setReplaceQuery(e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          replaceCurrent();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          closeFindBar();
                        }
                      }}
                    />
                    <button type="button" class="btn btn-secondary btn-sm" onClick={replaceCurrent} disabled={findMatches().length === 0}>
                      Zamień
                    </button>
                    <button type="button" class="btn btn-secondary btn-sm" onClick={replaceAll} disabled={findMatches().length === 0}>
                      Zamień wszystkie
                    </button>
                  </div>
                </Show>
              </div>
            </Show>

            {/* Ostrzeżenie i naprawa zadań-widm (Ghost Tasks) */}
            <Show when={ghostTasks().length > 0 && !isZenMode()}>
              <div class="nvt-ghost-banner">
                <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'min-width': 0 }}>
                  <AlertTriangle size={15} style={{ color: 'var(--warning)', 'flex-shrink': 0 }} />
                  <span style={{ overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                    Wykryto <strong>{ghostTasks().length}</strong> zadanie-widmo (znacznik <code>@task&#123;id=...&#125;</code> bez wpisu w Kanbanie)
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '6px', 'flex-shrink': 0 }}>
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    onClick={() => handleRepairGhostTask(ghostTasks()[0])}
                  >
                    Utwórz w Kanbanie
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    onClick={() => handleRemoveGhostTask(ghostTasks()[0])}
                  >
                    Usuń znacznik
                  </button>
                </div>
              </div>
            </Show>

            <Show when={!loading()} fallback={<div style="color: var(--text-muted); padding: 16px;">Ładowanie notatki...</div>}>
              <div class="nvt-textarea-wrap">
                <textarea
                  ref={textareaRef}
                  class={`nvt-textarea ${isDragOverEditor() ? 'drag-over-active' : ''}`}
                  value={content()}
                  onInput={(e) => {
                    const target = e.currentTarget;
                    applyEditorValue(target.value, target.selectionStart, target.selectionEnd, true);
                    checkAutocomplete();
                  }}
                  onScroll={handleEditorScroll}
                  onBlur={() => {
                    setTimeout(() => {
                      const active = document.activeElement;
                      if (!active || !active.closest('.nvt-autocomplete-popup')) {
                        setIsAutocompleteOpen(false);
                      }
                    }, 120);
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
                    handleEditorKeyDown(
                      e,
                      content,
                      (val, selStart, selEnd) => applyEditorValue(val, selStart, selEnd, false),
                      {
                        onSave: () => handleSave(false),
                        onUndo: handleUndo,
                        onRedo: handleRedo,
                        onFind: () => openFindBar(false),
                        onReplace: () => openFindBar(true),
                      }
                    );
                  }}
                  onDragOver={handleEditorDragOver}
                  onDragLeave={handleEditorDragLeave}
                  onDrop={handleEditorDrop}
                  onPaste={handleEditorPaste}
                  placeholder="Wpisz treść w formacie NovumText... Używaj # nagłówków, *{pogrubień}, +[ ] zadań @task{...} lub upuść notatkę z listy, by wstawić p{odnośnik}."
                />
              </div>
            </Show>
          </div>
        </Show>

        {/* Ruchomy suwak rozdzielający (Widoczny tylko w trybie 'split') */}
        <Show when={viewMode() === 'split'}>
          <div
            class={`split-resizer ${isResizing() ? 'is-resizing' : ''}`}
            onPointerDown={startResizing}
            onDblClick={() => {
              setSplitRatio(50);
              try {
                localStorage.setItem(STORAGE_SPLIT_RATIO_KEY, '50');
              } catch {
                // ignore
              }
            }}
            title="Przeciągnij, aby zmienić proporcje edytora i podglądu (Podwójne kliknięcie: 50/50)"
          >
            <div class="split-resizer-grip">
              <span></span>
              <span></span>
              <span></span>
            </div>
          </div>
        </Show>

        {/* Prawa strona - Podgląd NVT HTML */}
        <Show when={viewMode() === 'preview' || viewMode() === 'split'}>
          <div
            class={`preview-pane ${isDragOverEditor() ? 'drag-over-active' : ''}`}
            ref={previewPaneRef}
            onClick={handlePreviewClick}
            onScroll={handlePreviewScroll}
            onDragOver={handleEditorDragOver}
            onDragLeave={handleEditorDragLeave}
            onDrop={handleEditorDrop}
            style={{
              width: viewMode() === 'preview' ? '100%' : `${100 - splitRatio()}%`,
              'flex-shrink': 0,
              'min-width': 0,
              'box-sizing': 'border-box',
            }}
          >
            <div class="preview-content" ref={previewContentRef} />
          </div>
        </Show>
      </div>

      {/* 4. Collapsible Backlinks Panel */}
      <Show when={!isZenMode()}>
        <div class="nvt-backlinks-panel">
          <button
            type="button"
            class="nvt-backlinks-toggle"
            onClick={() => setIsBacklinksOpen(!isBacklinksOpen())}
          >
            <span class="nvt-backlinks-toggle-left">
              <Network size={13} style={{ color: 'var(--accent)' }} />
              <span>Backlinki (Odwołania przychodzące)</span>
              <span class="nvt-backlinks-count">{backlinks().length}</span>
            </span>
            {isBacklinksOpen() ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>

          <Show when={isBacklinksOpen()}>
            <div class="nvt-backlinks-list">
              <Show
                when={backlinks().length > 0}
                fallback={
                  <span style={{ 'font-size': '12px', color: 'var(--text-muted)', padding: '2px 0' }}>
                    Żadna inna notatka w projekcie nie odwołuje się jeszcze do tego dokumentu przez [[...]] ani p&#123;...&#125;.
                  </span>
                }
              >
                <For each={backlinks()}>
                  {(bl) => (
                    <button
                      type="button"
                      class="nvt-backlink-chip"
                      onClick={() => props.onNavigateNote?.(bl.noteId)}
                      title={bl.folder ? `Folder: ${bl.folder}` : 'Przejdź do notatki'}
                    >
                      <FileText size={13} style={{ color: 'var(--info)', 'flex-shrink': 0 }} />
                      <span class="nvt-backlink-chip-title">{bl.noteTitle}</span>
                      <span class="nvt-backlink-chip-meta">×{bl.count}</span>
                    </button>
                  )}
                </For>
              </Show>
            </div>
          </Show>
        </div>
      </Show>
      <Show when={editingPreviewTask()}>
        {(task) => (
          <TaskModal
            task={task()}
            onClose={() => setEditingPreviewTask(null)}
            onSave={async (updatedTask) => {
              try {
                await invoke('update_task', { task: updatedTask });
                setEditingPreviewTask(null);
                await fetchProjectTasks();
                setNvtRefreshNonce((n) => n + 1);
                props.onSave?.();
                toastStore.success('Zaktualizowano atom zadania');
              } catch (err) {
                console.error('Failed to update task from NVT preview:', err);
                toastStore.error('Błąd aktualizacji zadania');
              }
            }}
            onOpenNote={(noteId) => {
              setEditingPreviewTask(null);
              props.onNavigateNote?.(noteId);
            }}
          />
        )}
      </Show>
    </div>
  );
};

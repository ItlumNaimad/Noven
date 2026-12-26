import { type Component, createSignal, createEffect, onMount, onCleanup, For, Show, createMemo } from 'solid-js';
import { confirmAction } from '../../stores/confirmStore';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  FilePlus,
  FolderPlus,
  Folder,
  FolderOpen,
  FileText,
  ChevronRight,
  ChevronDown,
  Search,
  Trash2,
  FolderInput,
  BookOpen,
  ImagePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Workflow,
  X,
} from 'lucide-solid';
import { NoteSplitView } from './NoteSplitView';
import { NvtCanvasView } from './NvtCanvasView';
import { NovenLiteModal } from '../novenlite/NovenLiteModal';
import { toastStore } from '../../services/toastStore';
import type { Note, Task } from '../../types/kanban';
export type { Note } from '../../types/kanban';
import '../../styles/foldertree.css';

interface NotesDashboardProps {
  projectId: string;
  selectedNoteId?: string | null;
  onSelectNote?: (id: string | null) => void;
}

const STORAGE_SIDEBAR_COLLAPSED_KEY = 'noven_notes_sidebar_collapsed';

export const NotesDashboard: Component<NotesDashboardProps> = (props) => {
  const [activeNoteId, setActiveNoteId] = createSignal<string | null>(props.selectedNoteId || null);
  const [viewMode, setViewMode] = createSignal<'editor' | 'canvas'>('editor');
  const [noteList, setNoteList] = createSignal<Note[]>([]);
  const [taskList, setTaskList] = createSignal<Task[]>([]);
  const [customFolders, setCustomFolders] = createSignal<string[]>([]);
  const [isLoading, setIsLoading] = createSignal(true);
  const [searchQuery, setSearchQuery] = createSignal('');
  const [expandedFolders, setExpandedFolders] = createSignal<Record<string, boolean>>({
    '__root__': true,
    'Dokumentacja': true,
    'PDF Dokumenty': true,
    'Architektura': true,
  });

  const [isSidebarCollapsed, setIsSidebarCollapsed] = createSignal<boolean>(
    typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_SIDEBAR_COLLAPSED_KEY) === 'true'
  );
  const [isZenActive, setIsZenActive] = createSignal(false);

  // Tworzenie nowego folderu inline
  const [isCreatingFolder, setIsCreatingFolder] = createSignal(false);
  const [newFolderName, setNewFolderName] = createSignal('');

  // Przenoszenie notatki do folderu
  const [movingNoteId, setMovingNoteId] = createSignal<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = createSignal<string | null>(null);

  // Noven Lite Reader Modal
  const [isNovenLiteOpen, setIsNovenLiteOpen] = createSignal(false);

  const toggleSidebar = () => {
    const next = !isSidebarCollapsed();
    setIsSidebarCollapsed(next);
    try {
      localStorage.setItem(STORAGE_SIDEBAR_COLLAPSED_KEY, String(next));
    } catch {
      // ignore storage errors
    }
  };

  // Synchronizacja przy przekazaniu wybranego ID z grafu
  createEffect(() => {
    const sel = props.selectedNoteId;
    if (sel) {
      setActiveNoteId(sel);
    }
  });

  const loadNotes = async (silent = false) => {
    if (!props.projectId) return;
    if (!silent) {
      setIsLoading(true);
    }
    try {
      const data = await invoke<Note[]>('list_notes', { projectId: props.projectId });
      const list = data || [];
      setNoteList(list);

      // Pobierz foldery z backendu
      try {
        const folders = await invoke<string[]>('list_note_folders', { projectId: props.projectId });
        if (folders && folders.length > 0) {
          setCustomFolders((prev) => Array.from(new Set([...prev, ...folders])));
        }
      } catch (err) {
        console.warn('Brak dedykowanej listy folderów:', err);
      }

      if (!activeNoteId() && list.length > 0) {
        setActiveNoteId(list[0].id);
      }
    } catch (e) {
      console.error('Błąd pobierania notatek:', e);
      if (!silent) {
        setNoteList([]);
      }
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  };

  const loadTasks = async () => {
    if (!props.projectId) {
      setTaskList([]);
      return;
    }
    try {
      const data = await invoke<Task[]>('list_tasks', { projectId: props.projectId });
      setTaskList(Array.isArray(data) ? data : []);
    } catch {
      setTaskList([]);
    }
  };

  createEffect(() => {
    if (props.projectId) {
      loadNotes(false);
      void loadTasks();
    }
  });

  onMount(() => {
    let disposed = false;
    let refreshTimer: number | undefined;
    let unlistenCreated: (() => void) | undefined;
    let unlistenUpdated: (() => void) | undefined;

    const scheduleRefresh = () => {
      if (disposed) return;
      if (refreshTimer !== undefined) {
        window.clearTimeout(refreshTimer);
      }
      refreshTimer = window.setTimeout(() => {
        refreshTimer = undefined;
        if (!disposed) {
          loadNotes(true);
        }
      }, 250);
    };

    listen<any>('note-created', (e) => {
      if (e.payload?.project_id === props.projectId) {
        scheduleRefresh();
      }
    })
      .then((u) => {
        if (disposed) u();
        else unlistenCreated = u;
      })
      .catch(() => {});

    listen<any>('note-updated', (e) => {
      const payload = e.payload;
      if (
        typeof payload === 'string' ||
        !payload?.project_id ||
        payload?.project_id === props.projectId
      ) {
        scheduleRefresh();
      }
    })
      .then((u) => {
        if (disposed) u();
        else unlistenUpdated = u;
      })
      .catch(() => {});

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);

    onCleanup(() => {
      disposed = true;
      if (refreshTimer !== undefined) {
        window.clearTimeout(refreshTimer);
      }
      unlistenCreated?.();
      unlistenUpdated?.();
      window.removeEventListener('keydown', handleGlobalKeyDown);
    });
  });

  // Wszystkie foldery (z notatek + utworzone przez użytkownika)
  const allFolders = createMemo(() => {
    const fromNotes = noteList()
      .map((n) => (n.folder || '').trim())
      .filter((f) => f.length > 0);
    const combined = Array.from(new Set([...fromNotes, ...customFolders()])).sort();
    return combined;
  });

  // Filtrowane notatki
  const filteredNotes = createMemo(() => {
    const q = searchQuery().trim().toLowerCase();
    if (!q) return noteList();
    return noteList().filter(
      (n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
    );
  });

  const toggleFolder = (folderKey: string) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [folderKey]: !prev[folderKey],
    }));
  };

  const handleCreateFolder = () => {
    const name = newFolderName().trim();
    if (!name) return;
    setCustomFolders((prev) => Array.from(new Set([...prev, name])));
    setExpandedFolders((prev) => ({ ...prev, [name]: true }));
    setNewFolderName('');
    setIsCreatingFolder(false);
    toastStore.success(`Utworzono folder "${name}"`);
  };

  const handleCreateNoteInFolder = async (folderName?: string) => {
    try {
      const f = folderName !== undefined ? folderName : '';
      const newNote = await invoke<Note>('create_note', {
        projectId: props.projectId,
        title: f ? `Nowa Notatka (${f})` : 'Nowa Notatka',
        content: '# Nowa Notatka\n\n',
        folder: f || null,
      });
      setNoteList((prev) => [newNote, ...prev]);
      setActiveNoteId(newNote.id);
      props.onSelectNote?.(newNote.id);
      if (f) {
        setExpandedFolders((prev) => ({ ...prev, [f]: true }));
      }
      toastStore.success('Utworzono nową notatkę');
    } catch (e) {
      console.error('Błąd tworzenia notatki:', e);
      toastStore.error('Nie udało się utworzyć notatki');
    }
  };

  const handleMoveNote = async (noteId: string, targetFolder: string) => {
    try {
      await invoke('move_note_to_folder', {
        noteId,
        folder: targetFolder || null,
      });
      setNoteList((prev) =>
        prev.map((n) => (n.id === noteId ? { ...n, folder: targetFolder || null } : n))
      );
      setMovingNoteId(null);
      toastStore.success(
        targetFolder
          ? `Przeniesiono notatkę do folderu "${targetFolder}"`
          : 'Przeniesiono notatkę do folderu głównego'
      );
    } catch (err) {
      toastStore.error(`Błąd przenoszenia notatki: ${err}`);
    }
  };

  const handleDragStartNote = (e: DragEvent, note: Note) => {
    const payload = JSON.stringify({
      id: note.id,
      title: note.title,
      filePath: note.file_path || '',
    });
    e.dataTransfer?.setData('application/noven-note', payload);
    e.dataTransfer?.setData('application/noven-note-id', note.id);
    e.dataTransfer?.setData('text/plain', `p{${note.title}}`);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'copyMove';
    }
  };

  const handleDragOverFolder = (e: DragEvent, folderName: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'move';
    }
    setDragOverFolder(folderName);
  };

  const handleDragLeaveFolder = (e: DragEvent, folderName: string) => {
    e.stopPropagation();
    if (dragOverFolder() === folderName) {
      setDragOverFolder(null);
    }
  };

  const handleUploadImageToFolder = async (file: File, folderName: string) => {
    if (!props.projectId) {
      toastStore.error('Wybierz projekt przed przesłaniem grafiki');
      return;
    }
    const reader = new FileReader();
    reader.onload = async (evt) => {
      const base64Url = evt.target?.result as string;
      if (!base64Url) return;
      try {
        const res: any = await invoke('save_project_image', {
          projectId: props.projectId,
          folder: folderName || null,
          fileName: file.name,
          base64Data: base64Url,
          createNote: true,
        });
        toastStore.success(`Dodano grafikę "${file.name}" do folderu "${folderName || 'Główne'}"`);
        await loadNotes(true);
        if (res.note_id) {
          setActiveNoteId(res.note_id);
          props.onSelectNote?.(res.note_id);
          if (folderName) {
            setExpandedFolders((prev) => ({ ...prev, [folderName]: true }));
          }
        }
      } catch (err) {
        console.error('Failed to save project image:', err);
        toastStore.error(`Błąd zapisu grafiki: ${err}`);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDropOnFolder = async (e: DragEvent, targetFolder: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverFolder(null);

    // 1. Sprawdź, czy upuszczono pliki graficzne z dysku / eksploratora
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      let imageCount = 0;
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(file.name)) {
          imageCount++;
          await handleUploadImageToFolder(file, targetFolder);
        }
      }
      if (imageCount > 0) {
        return;
      }
    }

    // 2. Standardowe przenoszenie notatki w drzewie
    let noteId = e.dataTransfer?.getData('application/noven-note-id');
    if (!noteId) {
      const raw = e.dataTransfer?.getData('application/noven-note');
      if (raw) {
        try {
          noteId = JSON.parse(raw).id;
        } catch {
          // ignore
        }
      }
    }
    if (!noteId) {
      noteId = e.dataTransfer?.getData('text/plain');
    }
    if (noteId) {
      await handleMoveNote(noteId, targetFolder);
    }
  };

  const handleDeleteNote = async (noteId: string, title: string) => {
    if (!(await confirmAction({ title: 'Usuń notatkę', message: `Czy na pewno chcesz usunąć notatkę "${title}"?`, confirmLabel: 'Usuń', variant: 'danger' }))) return;
    try {
      await invoke('delete_note', { noteId });
      const updated = noteList().filter((n) => n.id !== noteId);
      setNoteList(updated);
      if (activeNoteId() === noteId) {
        const nextId = updated.length > 0 ? updated[0].id : null;
        setActiveNoteId(nextId);
        props.onSelectNote?.(nextId);
      }
      toastStore.info(`Usunięto notatkę "${title}"`);
    } catch (err) {
      toastStore.error(`Błąd usuwania notatki: ${err}`);
    }
  };

  const handleNavigateNote = (target: string, headingSlug?: string) => {
    const cleanTarget = target.trim().toLowerCase();
    const slugified = cleanTarget.replace(/\s+/g, '-');
    const withoutExt = cleanTarget.replace(/\.(nvt|md|txt)$/i, '');
    const withoutExtSlug = withoutExt.replace(/\s+/g, '-');

    const found = noteList().find(
      (n) =>
        n.id === target ||
        n.title.toLowerCase() === cleanTarget ||
        n.title.toLowerCase().replace(/\s+/g, '-') === slugified ||
        n.title.toLowerCase() === withoutExt ||
        n.title.toLowerCase().replace(/\s+/g, '-') === withoutExtSlug ||
        (n.file_path && (
          n.file_path.toLowerCase() === cleanTarget ||
          n.file_path.toLowerCase().endsWith('/' + cleanTarget) ||
          n.file_path.toLowerCase().endsWith('\\' + cleanTarget) ||
          n.file_path.toLowerCase().endsWith('/' + withoutExt) ||
          n.file_path.toLowerCase().endsWith('\\' + withoutExt)
        ))
    );
    if (found) {
      setActiveNoteId(found.id);
      props.onSelectNote?.(found.id);
      if (headingSlug) {
        setTimeout(() => {
          const headingEl = document.querySelector(`#heading-${CSS.escape(headingSlug)}`);
          if (headingEl) {
            headingEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
            headingEl.classList.add('nvt-heading-highlight');
            setTimeout(() => headingEl.classList.remove('nvt-heading-highlight'), 1800);
          }
        }, 300);
      }
    } else {
      toastStore.warning(`Nie znaleziono notatki dla odnośnika "${target}"`);
    }
  };

  const activeNote = createMemo(() => noteList().find((n) => n.id === activeNoteId()));

  const canvasNotes = createMemo(() =>
    noteList().map((n) => ({
      id: n.id,
      title: n.title,
      content: n.content,
      folder: n.folder ?? undefined,
    }))
  );

  const handleOpenPhoto = async (path?: string) => {
    try {
      await invoke<string>('launch_noven_photo', {
        filePath: path?.trim() || null,
        projectId: props.projectId || null,
        newSize: null,
      });
      toastStore.info('Uruchamianie Noven Photo...');
    } catch (err) {
      toastStore.error(`Nie udało się uruchomić Noven Photo: ${err}`);
    }
  };

  return (
    <div class="notes-dashboard-root">
      {/* ================= LEWA KOLUMNA: DRZEWO FOLDERÓW ================= */}
      <aside class="notes-tree-sidebar" classList={{ 'is-collapsed': isSidebarCollapsed() || isZenActive() }}>
        {/* Pasek Narzędzi Drzewa */}
        <div class="notes-tree-header">
          <div class="notes-tree-btn-row">
            <button
              type="button"
              class="notes-tree-add-btn"
              onClick={() => handleCreateNoteInFolder('')}
              title="Utwórz nową notatkę"
            >
              <FilePlus size={14} />
              <span>Nowa Notatka</span>
            </button>

            <button
              type="button"
              class="notes-tree-folder-btn"
              onClick={() => setIsCreatingFolder(!isCreatingFolder())}
              title="Utwórz nowy folder"
            >
              <FolderPlus size={14} style={{ color: 'var(--warning)' }} />
              <span>Folder</span>
            </button>

            <button
              type="button"
              class="notes-tree-folder-btn"
              onClick={() => setIsNovenLiteOpen(true)}
              title="Otwórz czytnik Noven Lite"
            >
              <BookOpen size={14} style={{ color: 'var(--accent)' }} />
            </button>

            <button
              type="button"
              class="notes-tree-folder-btn"
              onClick={toggleSidebar}
              title="Zwiń panel notatek (Ctrl+\)"
              aria-label="Zwiń panel notatek"
            >
              <PanelLeftClose size={14} />
            </button>
          </div>

          {/* Formularz Nowego Folderu (Inline) */}
          <Show when={isCreatingFolder()}>
            <div class="tree-new-folder-form">
              <input
                type="text"
                class="tree-new-folder-input"
                placeholder="Nazwa nowego folderu..."
                value={newFolderName()}
                onInput={(e) => setNewFolderName(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateFolder();
                  if (e.key === 'Escape') setIsCreatingFolder(false);
                }}
                autofocus
              />
              <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '6px' }}>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  style={{ 'font-size': '11px', padding: '2px 8px' }}
                  onClick={() => setIsCreatingFolder(false)}
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  style={{ 'font-size': '11px', padding: '2px 10px' }}
                  onClick={handleCreateFolder}
                >
                  Dodaj
                </button>
              </div>
            </div>
          </Show>

          {/* Wyszukiwarka */}
          <div class="notes-tree-search-wrapper">
            <Search size={13} class="notes-tree-search-icon" />
            <input
              type="text"
              class="notes-tree-search-input"
              placeholder="Szukaj w notatkach..."
              value={searchQuery()}
              onInput={(e) => setSearchQuery(e.currentTarget.value)}
            />
            <Show when={searchQuery()}>
              <button
                type="button"
                class="notes-tree-search-clear"
                onClick={() => setSearchQuery('')}
                title="Wyczyść wyszukiwanie"
                aria-label="Wyczyść wyszukiwanie"
              >
                <X size={12} />
              </button>
            </Show>
          </div>
        </div>

        {/* Lista Drzewa Folderów */}
        <div class="notes-tree-scroll">
          <Show when={isLoading()}>
            <div class="notes-tree-state-msg">
              Ładowanie drzewa notatek...
            </div>
          </Show>

          <Show when={!isLoading() && noteList().length === 0}>
            <div class="notes-tree-state-msg">
              Brak notatek w tym projekcie.<br />Kliknij "Nowa Notatka", aby rozpocząć.
            </div>
          </Show>

          {/* 1. Foldery Użytkownika */}
          <For each={allFolders()}>
            {(folderName) => {
              const notesInFolder = () =>
                filteredNotes().filter((n) => (n.folder || '').trim() === folderName);
              const isExpanded = () => !!expandedFolders()[folderName];

              return (
                <div class="tree-folder-group">
                  <div
                    class="tree-folder-header"
                    classList={{ 'folder-drag-over': dragOverFolder() === folderName }}
                    onClick={() => toggleFolder(folderName)}
                    onDragOver={(e) => handleDragOverFolder(e, folderName)}
                    onDragLeave={(e) => handleDragLeaveFolder(e, folderName)}
                    onDrop={(e) => handleDropOnFolder(e, folderName)}
                  >
                    <div class="tree-folder-left">
                      <Show
                        when={isExpanded()}
                        fallback={<ChevronRight size={13} style={{ color: 'var(--text-muted)', 'flex-shrink': 0 }} />}
                      >
                        <ChevronDown size={13} style={{ color: 'var(--text-muted)', 'flex-shrink': 0 }} />
                      </Show>
                      <Show
                        when={isExpanded()}
                        fallback={<Folder size={14} style={{ color: 'var(--warning)', 'flex-shrink': 0 }} />}
                      >
                        <FolderOpen size={14} style={{ color: 'var(--warning)', 'flex-shrink': 0 }} />
                      </Show>
                      <span class="tree-folder-name">{folderName}</span>
                      <span class="tree-folder-badge">{notesInFolder().length}</span>
                    </div>

                    <div
                      class="tree-folder-actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <label
                        class="tree-folder-action-btn"
                        title={`Prześlij grafikę do folderu ${folderName}`}
                        style={{ cursor: 'pointer' }}
                      >
                        <ImagePlus size={12} style={{ color: 'var(--info)' }} />
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const input = e.target as HTMLInputElement;
                            if (input.files && input.files[0]) {
                              handleUploadImageToFolder(input.files[0], folderName);
                              input.value = '';
                            }
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        class="tree-folder-action-btn"
                        title={`Dodaj notatkę do folderu ${folderName}`}
                        onClick={() => handleCreateNoteInFolder(folderName)}
                      >
                        <FilePlus size={12} />
                      </button>
                    </div>
                  </div>

                  {/* Notatki w folderze */}
                  <Show when={isExpanded()}>
                    <For each={notesInFolder()}>
                      {(note) => (
                        <div
                          class={`tree-note-item ${activeNoteId() === note.id ? 'active' : ''}`}
                          draggable={true}
                          onDragStart={(e) => handleDragStartNote(e, note)}
                          onClick={() => {
                            setActiveNoteId(note.id);
                            props.onSelectNote?.(note.id);
                          }}
                        >
                          <div class="tree-note-left">
                            <FileText size={13} style={{ color: 'var(--info)', 'flex-shrink': 0 }} />
                            <span class="tree-note-title">{note.title}</span>
                          </div>

                          <div
                            class="tree-note-actions"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {/* Przenieś */}
                            <button
                              type="button"
                              class="tree-note-action-btn"
                              title="Przenieś do innego folderu"
                              onClick={() =>
                                setMovingNoteId(movingNoteId() === note.id ? null : note.id)
                              }
                            >
                              <FolderInput size={12} />
                            </button>
                            {/* Usuń */}
                            <button
                              type="button"
                              class="tree-note-action-btn is-danger"
                              title="Usuń notatkę"
                              onClick={() => handleDeleteNote(note.id, note.title)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      )}
                    </For>
                  </Show>
                </div>
              );
            }}
          </For>

          {/* 2. Folder Główny (Notatki Bez Folderu) */}
          <div class="tree-folder-group" style={{ 'margin-top': '4px' }}>
            {(() => {
              const rootNotes = () =>
                filteredNotes().filter((n) => !(n.folder || '').trim());
              const isRootExpanded = () => !!expandedFolders()['__root__'];

              return (
                <div>
                  <div
                    class="tree-folder-header"
                    classList={{ 'folder-drag-over': dragOverFolder() === '__root__' }}
                    onClick={() => toggleFolder('__root__')}
                    onDragOver={(e) => handleDragOverFolder(e, '__root__')}
                    onDragLeave={(e) => handleDragLeaveFolder(e, '__root__')}
                    onDrop={(e) => handleDropOnFolder(e, '')}
                  >
                    <div class="tree-folder-left">
                      <Show
                        when={isRootExpanded()}
                        fallback={<ChevronRight size={13} style={{ color: 'var(--text-muted)', 'flex-shrink': 0 }} />}
                      >
                        <ChevronDown size={13} style={{ color: 'var(--text-muted)', 'flex-shrink': 0 }} />
                      </Show>
                      <Folder size={14} style={{ color: 'var(--text-muted)', 'flex-shrink': 0 }} />
                      <span class="tree-folder-name is-root">
                        Główne (Bez folderu)
                      </span>
                      <span class="tree-folder-badge">{rootNotes().length}</span>
                    </div>

                    <div
                      class="tree-folder-actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <label
                        class="tree-folder-action-btn"
                        title="Prześlij grafikę do folderu głównego"
                        style={{ cursor: 'pointer' }}
                      >
                        <ImagePlus size={12} style={{ color: 'var(--info)' }} />
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const input = e.target as HTMLInputElement;
                            if (input.files && input.files[0]) {
                              handleUploadImageToFolder(input.files[0], '');
                              input.value = '';
                            }
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        class="tree-folder-action-btn"
                        title="Dodaj notatkę główną"
                        onClick={() => handleCreateNoteInFolder('')}
                      >
                        <FilePlus size={12} />
                      </button>
                    </div>
                  </div>

                  <Show when={isRootExpanded()}>
                    <For each={rootNotes()}>
                      {(note) => (
                        <div
                          class={`tree-note-item ${activeNoteId() === note.id ? 'active' : ''}`}
                          draggable={true}
                          onDragStart={(e) => handleDragStartNote(e, note)}
                          onClick={() => {
                            setActiveNoteId(note.id);
                            props.onSelectNote?.(note.id);
                          }}
                        >
                          <div class="tree-note-left">
                            <FileText size={13} style={{ color: 'var(--accent)', 'flex-shrink': 0 }} />
                            <span class="tree-note-title">{note.title}</span>
                          </div>

                          <div
                            class="tree-note-actions"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              class="tree-note-action-btn"
                              title="Przenieś do folderu"
                              onClick={() =>
                                setMovingNoteId(movingNoteId() === note.id ? null : note.id)
                              }
                            >
                              <FolderInput size={12} />
                            </button>
                            <button
                              type="button"
                              class="tree-note-action-btn is-danger"
                              title="Usuń notatkę"
                              onClick={() => handleDeleteNote(note.id, note.title)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      )}
                    </For>
                  </Show>
                </div>
              );
            })()}
          </div>
        </div>

        {/* Popover Przenoszenia Folderu */}
        <Show when={movingNoteId()}>
          <div class="notes-move-popover">
            <div class="notes-move-popover-title">
              Wybierz folder docelowy:
            </div>
            <select
              class="form-select form-select-sm"
              value={noteList().find((n) => n.id === movingNoteId())?.folder || ''}
              onChange={(e) => handleMoveNote(movingNoteId()!, e.currentTarget.value)}
            >
              <option value="">(Brak folderu - Główny)</option>
              <For each={allFolders()}>{(f) => <option value={f}>{f}</option>}</For>
            </select>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              style={{ 'align-self': 'flex-end', 'font-size': '11px' }}
              onClick={() => setMovingNoteId(null)}
            >
              Anuluj
            </button>
          </div>
        </Show>
      </aside>

      {/* ================= PRAWA KOLUMNA: EDYTOR NOTATKI / CANVAS ================= */}
      <main class="notes-main-pane">
        <Show when={!isZenActive()}>
          <div class="notes-mode-bar">
            <div class="notes-mode-bar-left">
              <Show when={isSidebarCollapsed()}>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  style={{ height: '26px', padding: '0 8px', 'font-size': '11.5px' }}
                  onClick={toggleSidebar}
                  title="Pokaż drzewo notatek (Ctrl+\)"
                >
                  <PanelLeftOpen size={13} />
                </button>
              </Show>
              <div class="notes-mode-segmented" role="tablist" aria-label="Tryb widoku notatek">
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode() === 'editor'}
                  class="notes-mode-btn"
                  classList={{ active: viewMode() === 'editor' }}
                  onClick={() => setViewMode('editor')}
                >
                  <FileText size={13} />
                  <span>Edytor</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode() === 'canvas'}
                  class="notes-mode-btn"
                  classList={{ active: viewMode() === 'canvas' }}
                  onClick={() => setViewMode('canvas')}
                >
                  <Workflow size={13} />
                  <span>Canvas</span>
                </button>
              </div>
            </div>
          </div>
        </Show>

        <div class="notes-mode-content">
          <Show
            when={viewMode() === 'editor'}
            fallback={
              <NvtCanvasView
                projectId={props.projectId}
                notes={canvasNotes()}
                tasks={taskList()}
                onOpenNote={(noteId) => {
                  setViewMode('editor');
                  setActiveNoteId(noteId);
                  props.onSelectNote?.(noteId);
                }}
                onOpenPhoto={handleOpenPhoto}
              />
            }
          >
            <Show
              when={activeNoteId()}
              fallback={
                <div class="notes-empty-state">
                  <FileText size={40} style={{ color: 'var(--text-muted)', opacity: 0.5 }} />
                  <div>Wybierz notatkę z drzewa po lewej stronie lub utwórz nową</div>
                  <Show when={isSidebarCollapsed()}>
                    <button type="button" class="btn btn-secondary btn-sm" onClick={toggleSidebar}>
                      <PanelLeftOpen size={14} />
                      <span>Pokaż drzewo notatek (Ctrl+\)</span>
                    </button>
                  </Show>
                </div>
              }
            >
              <NoteSplitView
                noteId={activeNoteId()!}
                projectId={props.projectId}
                onSave={() => loadNotes(true)}
                onNavigateNote={handleNavigateNote}
                isSidebarCollapsed={isSidebarCollapsed()}
                onToggleSidebar={toggleSidebar}
                onZenChange={setIsZenActive}
              />
            </Show>
          </Show>
        </div>
      </main>

      {/* Noven Lite Modal */}
      <NovenLiteModal
        isOpen={isNovenLiteOpen()}
        onClose={() => setIsNovenLiteOpen(false)}
        initialTitle={activeNote()?.title}
        initialContent={activeNote()?.content}
        projectId={props.projectId}
      />
    </div>
  );
};

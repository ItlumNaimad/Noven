import { type Component, createSignal, createEffect, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import {
  X,
  Atom,
  Gem,
  Plus,
  Trash2,
  FolderKanban,
  Columns,
  FolderOpen,
  CheckSquare,
  Square,
  Sparkles,
  Clock,
} from 'lucide-solid';
import type { Project } from '../../types/kanban';
import type { NovusSuggestedTask } from '../../stores/novusChatStore';
import { toastStore } from '../../services/toastStore';
import '../../styles/modal.css';

interface EditableTaskItem {
  id: string;
  selected: boolean;
  title: string;
  description: string;
  priority: string;
  estimated_hours: number;
}

interface NovusApplyModalProps {
  isOpen: boolean;
  initialMode: 'tasks' | 'note';
  initialTasks?: NovusSuggestedTask[];
  initialNoteContent?: string;
  initialNoteTitle?: string;
  projects: Project[];
  activeProjectId?: string;
  onClose: () => void;
  onTasksCreated?: () => void;
  onOpenNote?: (noteId: string) => void;
}

export const NovusApplyModal: Component<NovusApplyModalProps> = (props) => {
  const [activeTab, setActiveTab] = createSignal<'tasks' | 'note'>(props.initialMode || 'tasks');
  const [selectedProjectId, setSelectedProjectId] = createSignal<string>('');
  const [columns, setColumns] = createSignal<Array<{ id: string; name: string; color: string }>>([]);
  const [selectedColumnId, setSelectedColumnId] = createSignal<string>('');
  const [isSubmitting, setIsSubmitting] = createSignal(false);

  // Zadania Kanban
  const [taskList, setTaskList] = createSignal<EditableTaskItem[]>([]);

  // Notatka .nvt
  const [noteTitle, setNoteTitle] = createSignal('');
  const [noteFolder, setNoteFolder] = createSignal('/Architektura');
  const [noteContent, setNoteContent] = createSignal('');
  const [availableFolders, setAvailableFolders] = createSignal<string[]>([
    '/Architektura',
    '/Dokumentacja',
    '/PDF Dokumenty',
    '/Specyfikacje',
    '/Szybkie Notatki',
  ]);

  createEffect(() => {
    if (props.isOpen) {
      setActiveTab(props.initialMode || 'tasks');

      // Inicjalizacja projektu
      const defaultPid =
        props.activeProjectId && props.activeProjectId !== 'all'
          ? props.activeProjectId
          : props.projects.length > 0
          ? props.projects[0].id
          : '';
      setSelectedProjectId(defaultPid);

      // Inicjalizacja zadań
      const initTasks = (props.initialTasks || []).map((t, i) => ({
        id: `task-${Date.now()}-${i}`,
        selected: true,
        title: t.title,
        description: t.description || 'Wygenerowane przez Novus AI',
        priority: t.priority || 'medium',
        estimated_hours: t.estimated_hours || 2,
      }));

      // Jeśli puste, dodaj jedno przykładowe zadanie
      if (initTasks.length === 0) {
        initTasks.push({
          id: `task-${Date.now()}-0`,
          selected: true,
          title: 'Implementacja atomu rozwiązania z analizy Novus',
          description: 'Zadanie wygenerowane przez asystenta Novus',
          priority: 'medium',
          estimated_hours: 2,
        });
      }
      setTaskList(initTasks);

      // Inicjalizacja notatki
      setNoteTitle(
        props.initialNoteTitle ||
          `Krystalizacja Novus — ${new Date().toISOString().substring(0, 10)}`
      );
      setNoteContent(
        props.initialNoteContent ||
          '# Podsumowanie i Krystalizacja Architektury\n\n'
      );
    }
  });

  // Pobieranie kolumn i folderów przy zmianie projektu
  createEffect(async () => {
    const pid = selectedProjectId();
    if (pid && props.isOpen) {
      try {
        const fetchedCols = await invoke<Array<{ id: string; name: string; color: string }>>(
          'list_columns',
          { projectId: pid }
        );
        setColumns(fetchedCols || []);
        if (fetchedCols && fetchedCols.length > 0) {
          // Szukamy kolumny "To Do", "Do zrobienia" lub bierzemy pierwszą
          const todoCol =
            fetchedCols.find(
              (c) =>
                c.name.toLowerCase().includes('to do') ||
                c.name.toLowerCase().includes('do zrobienia')
            ) || fetchedCols[0];
          setSelectedColumnId(todoCol.id);
        } else {
          setSelectedColumnId('');
        }
      } catch (err) {
        console.error('Błąd pobierania kolumn:', err);
        setColumns([]);
        setSelectedColumnId('');
      }

      try {
        const fetchedFolders = await invoke<string[]>('list_note_folders', { projectId: pid });
        if (fetchedFolders && fetchedFolders.length > 0) {
          const combined = Array.from(
            new Set([...availableFolders(), ...fetchedFolders.map((f) => (f.startsWith('/') ? f : `/${f}`))])
          );
          setAvailableFolders(combined);
        }
      } catch (err) {
        console.warn('Błąd pobierania folderów:', err);
      }
    }
  });

  // Operacje na liście zadań
  const toggleSelectAll = () => {
    const allSelected = taskList().every((t) => t.selected);
    setTaskList((prev) => prev.map((t) => ({ ...t, selected: !allSelected })));
  };

  const toggleSelectTask = (id: string) => {
    setTaskList((prev) =>
      prev.map((t) => (t.id === id ? { ...t, selected: !t.selected } : t))
    );
  };

  const updateTaskField = (id: string, field: keyof EditableTaskItem, value: any) => {
    setTaskList((prev) =>
      prev.map((t) => (t.id === id ? { ...t, [field]: value } : t))
    );
  };

  const removeTask = (id: string) => {
    setTaskList((prev) => prev.filter((t) => t.id !== id));
  };

  const addNewTask = () => {
    setTaskList((prev) => [
      ...prev,
      {
        id: `task-${Date.now()}-${prev.length}`,
        selected: true,
        title: '',
        description: 'Zadanie dodane ręcznie w oknie wdrożenia Novus',
        priority: 'medium',
        estimated_hours: 2,
      },
    ]);
  };

  // Wdrożenie zadań do Kanbanu
  const handleDeployTasks = async () => {
    const pid = selectedProjectId();
    const cid = selectedColumnId();
    if (!pid) {
      toastStore.warning('Wybierz projekt docelowy');
      return;
    }
    if (!cid) {
      toastStore.warning('Wybierz kolumnę docelową w Kanbanie');
      return;
    }

    const selectedTasks = taskList().filter((t) => t.selected && t.title.trim().length > 0);
    if (selectedTasks.length === 0) {
      toastStore.warning('Zaznacz co najmniej jedno zadanie z tytułem');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = selectedTasks.map((t) => ({
        title: t.title.trim(),
        description: t.description.trim() ? t.description.trim() : null,
        priority: t.priority,
        estimated_hours: t.estimated_hours > 0 ? t.estimated_hours : null,
        due_date: null,
      }));

      await invoke('create_tasks_batch', {
        projectId: pid,
        columnId: cid,
        tasks: payload,
        source: 'novus',
      });

      toastStore.success(`Wdrożono pomyślnie ${selectedTasks.length} atomów do Kanbanu!`);
      props.onTasksCreated?.();
      props.onClose();
    } catch (err: any) {
      console.error('Błąd wdrażania zadań:', err);
      toastStore.error(`Błąd wdrażania zadań: ${err}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Zapis notatki .nvt
  const handleSaveNote = async () => {
    const pid = selectedProjectId();
    if (!pid) {
      toastStore.warning('Wybierz projekt docelowy');
      return;
    }
    const title = noteTitle().trim();
    if (!title) {
      toastStore.warning('Podaj tytuł notatki');
      return;
    }

    setIsSubmitting(true);
    try {
      const folderVal = noteFolder().trim() ? noteFolder().trim().replace(/^\//, '') : null;
      const createdNote: any = await invoke('create_note', {
        projectId: pid,
        title,
        content: noteContent(),
        folder: folderVal,
      });

      toastStore.success(`Zapisano notatkę "${title}" w folderze ${noteFolder()}!`);
      props.onClose();
      if (props.onOpenNote && createdNote?.id) {
        props.onOpenNote(createdNote.id);
      }
    } catch (err: any) {
      console.error('Błąd zapisu notatki:', err);
      toastStore.error(`Błąd zapisu notatki: ${err}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Show when={props.isOpen}>
      <div class="modal-backdrop animate-fade-in" onClick={props.onClose}>
        <div
          class="modal-container novus-apply-modal animate-scale-in"
          style={{
            'max-width': '780px',
            width: '92vw',
            'max-height': '90vh',
            display: 'flex',
            'flex-direction': 'column',
            padding: '0',
            overflow: 'hidden',
            background: 'linear-gradient(145deg, rgba(17, 24, 39, 0.95), rgba(15, 23, 42, 0.98))',
            'backdrop-filter': 'blur(20px)',
            border: '1px solid rgba(6, 182, 212, 0.35)',
            'box-shadow': '0 25px 60px -15px rgba(0, 0, 0, 0.8), 0 0 35px rgba(6, 182, 212, 0.2)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* NAGŁÓWEK Z ZAKŁADKAMI */}
          <div
            style={{
              padding: '16px 20px',
              'border-bottom': '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'space-between',
              background: 'rgba(0, 0, 0, 0.3)',
            }}
          >
            <div style={{ display: 'flex', 'align-items': 'center', gap: '12px' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  'border-radius': '8px',
                  background: 'linear-gradient(135deg, rgba(6, 182, 212, 0.25), rgba(99, 102, 241, 0.25))',
                  border: '1px solid rgba(6, 182, 212, 0.4)',
                  display: 'flex',
                  'align-items': 'center',
                  'justify-content': 'center',
                }}
              >
                <Sparkles size={16} color="#38bdf8" />
              </div>
              <div>
                <h3
                  style={{
                    margin: '0',
                    'font-size': '15px',
                    'font-weight': 700,
                    color: '#f8fafc',
                    'letter-spacing': '0.3px',
                  }}
                >
                  Centrum Integracji Novus AI
                </h3>
                <span style={{ 'font-size': '11px', color: '#94a3b8' }}>
                  Wdróż rezultaty analizy bezpośrednio do ekosystemu Noven
                </span>
              </div>
            </div>

            {/* Przełącznik Zakładek */}
            <div
              style={{
                display: 'flex',
                background: 'rgba(15, 23, 42, 0.8)',
                padding: '3px',
                'border-radius': '8px',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                gap: '4px',
              }}
            >
              <button
                type="button"
                style={{
                  display: 'inline-flex',
                  'align-items': 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  'border-radius': '6px',
                  border: 'none',
                  'font-size': '12px',
                  'font-weight': 600,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  background: activeTab() === 'tasks' ? 'rgba(59, 130, 246, 0.25)' : 'transparent',
                  color: activeTab() === 'tasks' ? '#60a5fa' : '#94a3b8',
                  'border-bottom': activeTab() === 'tasks' ? '2px solid #3b82f6' : 'none',
                }}
                onClick={() => setActiveTab('tasks')}
              >
                <Atom size={13} />
                <span>Atomy Kanban</span>
              </button>

              <button
                type="button"
                style={{
                  display: 'inline-flex',
                  'align-items': 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  'border-radius': '6px',
                  border: 'none',
                  'font-size': '12px',
                  'font-weight': 600,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  background: activeTab() === 'note' ? 'rgba(6, 182, 212, 0.25)' : 'transparent',
                  color: activeTab() === 'note' ? '#38bdf8' : '#94a3b8',
                  'border-bottom': activeTab() === 'note' ? '2px solid #06b6d4' : 'none',
                }}
                onClick={() => setActiveTab('note')}
              >
                <Gem size={13} />
                <span>Krystalizacja .NVT</span>
              </button>
            </div>

            <button
              class="modal-close-btn"
              onClick={props.onClose}
              style={{
                background: 'rgba(255, 255, 255, 0.05)',
                border: 'none',
                'border-radius': '6px',
                padding: '6px',
                cursor: 'pointer',
                color: '#94a3b8',
              }}
            >
              <X size={16} />
            </button>
          </div>

          {/* BELKA WYBORU PROJEKTU I KOLUMNY */}
          <div
            style={{
              padding: '12px 20px',
              background: 'rgba(15, 23, 42, 0.6)',
              'border-bottom': '1px solid rgba(255, 255, 255, 0.06)',
              display: 'flex',
              'align-items': 'center',
              gap: '16px',
              'flex-wrap': 'wrap',
            }}
          >
            {/* Wybór Projektu */}
            <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex': '1', 'min-width': '220px' }}>
              <FolderKanban size={14} color="#94a3b8" />
              <label style={{ 'font-size': '12px', color: '#cbd5e1', 'font-weight': 600 }}>Projekt:</label>
              <select
                class="form-select"
                style={{
                  flex: '1',
                  background: 'rgba(15, 23, 42, 0.9)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#ffffff',
                  'font-size': '12px',
                  padding: '6px 10px',
                  'border-radius': '6px',
                }}
                value={selectedProjectId()}
                onChange={(e) => setSelectedProjectId(e.currentTarget.value)}
              >
                <For each={props.projects}>
                  {(proj) => <option value={proj.id}>{proj.name}</option>}
                </For>
              </select>
            </div>

            {/* Wybór Kolumny (tylko w trybie Tasks) */}
            <Show when={activeTab() === 'tasks'}>
              <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex': '1', 'min-width': '220px' }}>
                <Columns size={14} color="#94a3b8" />
                <label style={{ 'font-size': '12px', color: '#cbd5e1', 'font-weight': 600 }}>Kolumna:</label>
                <select
                  class="form-select"
                  style={{
                    flex: '1',
                    background: 'rgba(15, 23, 42, 0.9)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    color: '#ffffff',
                    'font-size': '12px',
                    padding: '6px 10px',
                    'border-radius': '6px',
                  }}
                  value={selectedColumnId()}
                  onChange={(e) => setSelectedColumnId(e.currentTarget.value)}
                >
                  <For each={columns()}>
                    {(col) => <option value={col.id}>{col.name}</option>}
                  </For>
                </select>
              </div>
            </Show>

            {/* Wybór Folderu (tylko w trybie Note) */}
            <Show when={activeTab() === 'note'}>
              <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex': '1', 'min-width': '220px' }}>
                <FolderOpen size={14} color="#f59e0b" />
                <label style={{ 'font-size': '12px', color: '#cbd5e1', 'font-weight': 600 }}>Folder .nvt:</label>
                <input
                  type="text"
                  list="novus-folders-datalist"
                  class="form-input"
                  style={{
                    flex: '1',
                    background: 'rgba(15, 23, 42, 0.9)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    color: '#ffffff',
                    'font-size': '12px',
                    padding: '6px 10px',
                    'border-radius': '6px',
                  }}
                  value={noteFolder()}
                  onInput={(e) => setNoteFolder(e.currentTarget.value)}
                  placeholder="/Architektura lub nowy folder..."
                />
                <datalist id="novus-folders-datalist">
                  <For each={availableFolders()}>
                    {(folder) => <option value={folder} />}
                  </For>
                </datalist>
              </div>
            </Show>
          </div>

          {/* TREŚĆ MODALA: TRYB ZADAŃ */}
          <Show when={activeTab() === 'tasks'}>
            <div
              style={{
                flex: '1',
                'overflow-y': 'auto',
                padding: '16px 20px',
                display: 'flex',
                'flex-direction': 'column',
                gap: '10px',
              }}
            >
              {/* Pasek kontrolny listy zadań */}
              <div
                style={{
                  display: 'flex',
                  'align-items': 'center',
                  'justify-content': 'space-between',
                  'padding-bottom': '8px',
                  'border-bottom': '1px solid rgba(255, 255, 255, 0.05)',
                }}
              >
                <button
                  type="button"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#94a3b8',
                    'font-size': '12px',
                    cursor: 'pointer',
                    display: 'flex',
                    'align-items': 'center',
                    gap: '6px',
                  }}
                  onClick={toggleSelectAll}
                >
                  <Show
                    when={taskList().every((t) => t.selected)}
                    fallback={<Square size={13} color="#94a3b8" />}
                  >
                    <CheckSquare size={13} color="#38bdf8" />
                  </Show>
                  <span>
                    Zaznacz wszystkie ({taskList().filter((t) => t.selected).length}/{taskList().length})
                  </span>
                </button>

                <button
                  type="button"
                  style={{
                    background: 'rgba(59, 130, 246, 0.15)',
                    border: '1px solid rgba(59, 130, 246, 0.3)',
                    color: '#60a5fa',
                    'font-size': '11px',
                    'font-weight': 600,
                    padding: '4px 10px',
                    'border-radius': '6px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    'align-items': 'center',
                    gap: '5px',
                  }}
                  onClick={addNewTask}
                >
                  <Plus size={12} />
                  <span>Dodaj Atom Zadania</span>
                </button>
              </div>

              {/* Lista Zadań */}
              <For each={taskList()}>
                {(task) => (
                  <div
                    style={{
                      background: task.selected
                        ? 'rgba(30, 41, 59, 0.7)'
                        : 'rgba(15, 23, 42, 0.4)',
                      border: task.selected
                        ? '1px solid rgba(59, 130, 246, 0.4)'
                        : '1px solid rgba(255, 255, 255, 0.06)',
                      'border-radius': '8px',
                      padding: '10px 14px',
                      display: 'flex',
                      'flex-direction': 'column',
                      gap: '8px',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', 'align-items': 'center', gap: '10px' }}>
                      <button
                        type="button"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                          padding: '0',
                          display: 'flex',
                          'align-items': 'center',
                        }}
                        onClick={() => toggleSelectTask(task.id)}
                      >
                        <Show
                          when={task.selected}
                          fallback={<Square size={14} color="#64748b" />}
                        >
                          <CheckSquare size={14} color="#3b82f6" />
                        </Show>
                      </button>

                      <input
                        type="text"
                        style={{
                          flex: '1',
                          background: 'rgba(15, 23, 42, 0.8)',
                          border: '1px solid rgba(255, 255, 255, 0.1)',
                          'border-radius': '6px',
                          padding: '6px 10px',
                          color: '#ffffff',
                          'font-size': '13px',
                          'font-weight': 600,
                        }}
                        placeholder="Tytuł atomu zadania..."
                        value={task.title}
                        onInput={(e) => updateTaskField(task.id, 'title', e.currentTarget.value)}
                      />

                      {/* Priorytet */}
                      <select
                        style={{
                          background: 'rgba(15, 23, 42, 0.8)',
                          border: '1px solid rgba(255, 255, 255, 0.1)',
                          'border-radius': '6px',
                          padding: '6px 8px',
                          color:
                            task.priority === 'critical'
                              ? '#ef4444'
                              : task.priority === 'high'
                              ? '#f59e0b'
                              : '#94a3b8',
                          'font-size': '11px',
                          'font-weight': 700,
                          'text-transform': 'uppercase',
                        }}
                        value={task.priority}
                        onChange={(e) => updateTaskField(task.id, 'priority', e.currentTarget.value)}
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="critical">Critical</option>
                      </select>

                      {/* Szacowane godziny */}
                      <div
                        style={{
                          display: 'flex',
                          'align-items': 'center',
                          gap: '4px',
                          background: 'rgba(15, 23, 42, 0.8)',
                          border: '1px solid rgba(255, 255, 255, 0.1)',
                          'border-radius': '6px',
                          padding: '4px 6px',
                        }}
                      >
                        <Clock size={11} color="#94a3b8" />
                        <input
                          type="number"
                          style={{
                            width: '36px',
                            background: 'transparent',
                            border: 'none',
                            color: '#ffffff',
                            'font-size': '11px',
                            'font-weight': 600,
                            'text-align': 'center',
                          }}
                          value={task.estimated_hours}
                          min="0.5"
                          step="0.5"
                          onInput={(e) =>
                            updateTaskField(task.id, 'estimated_hours', parseFloat(e.currentTarget.value) || 0)
                          }
                        />
                        <span style={{ 'font-size': '10px', color: '#64748b' }}>h</span>
                      </div>

                      {/* Usuń zadanie z listy */}
                      <button
                        type="button"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#64748b',
                          cursor: 'pointer',
                          padding: '4px',
                          display: 'flex',
                          'align-items': 'center',
                        }}
                        onClick={() => removeTask(task.id)}
                        title="Usuń z listy"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </Show>

          {/* TREŚĆ MODALA: TRYB KRYSTALIZACJI .NVT */}
          <Show when={activeTab() === 'note'}>
            <div
              style={{
                flex: '1',
                'overflow-y': 'auto',
                padding: '16px 20px',
                display: 'flex',
                'flex-direction': 'column',
                gap: '12px',
              }}
            >
              <div>
                <label
                  style={{
                    display: 'block',
                    'font-size': '12px',
                    'font-weight': 600,
                    color: '#cbd5e1',
                    'margin-bottom': '6px',
                  }}
                >
                  Tytuł Nowej Notatki NovumText:
                </label>
                <input
                  type="text"
                  style={{
                    width: '100%',
                    background: 'rgba(15, 23, 42, 0.8)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    'border-radius': '6px',
                    padding: '8px 12px',
                    color: '#ffffff',
                    'font-size': '13px',
                    'font-weight': 600,
                  }}
                  value={noteTitle()}
                  onInput={(e) => setNoteTitle(e.currentTarget.value)}
                  placeholder="np. Architektura Mikroserwisów Noven"
                />
              </div>

              <div style={{ flex: '1', display: 'flex', 'flex-direction': 'column' }}>
                <label
                  style={{
                    display: 'block',
                    'font-size': '12px',
                    'font-weight': 600,
                    color: '#cbd5e1',
                    'margin-bottom': '6px',
                  }}
                >
                  Zawartość Dokumentu (.nvt):
                </label>
                <textarea
                  style={{
                    flex: '1',
                    'min-height': '220px',
                    width: '100%',
                    background: 'rgba(15, 23, 42, 0.8)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    'border-radius': '6px',
                    padding: '10px 12px',
                    color: '#e2e8f0',
                    'font-size': '12px',
                    'font-family': 'monospace',
                    'line-height': '1.5',
                    resize: 'vertical',
                  }}
                  value={noteContent()}
                  onInput={(e) => setNoteContent(e.currentTarget.value)}
                />
              </div>
            </div>
          </Show>

          {/* STOPKA Z PRZYCISKAMI AKCJI */}
          <div
            style={{
              padding: '14px 20px',
              background: 'rgba(0, 0, 0, 0.35)',
              'border-top': '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'space-between',
            }}
          >
            <div style={{ 'font-size': '11px', color: '#94a3b8' }}>
              <Show
                when={activeTab() === 'tasks'}
                fallback={
                  <span>Notatka zostanie zapisana w bazie SQLite oraz drzewie folderów.</span>
                }
              >
                <span>
                  Utworzone zadania otrzymają znacznik <code>source = 'novus'</code>.
                </span>
              </Show>
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                class="btn-secondary"
                style={{
                  padding: '7px 14px',
                  'border-radius': '6px',
                  'font-size': '12px',
                  cursor: 'pointer',
                }}
                onClick={props.onClose}
                disabled={isSubmitting()}
              >
                Anuluj
              </button>

              <Show when={activeTab() === 'tasks'}>
                <button
                  type="button"
                  style={{
                    display: 'inline-flex',
                    'align-items': 'center',
                    gap: '6px',
                    padding: '7px 16px',
                    'border-radius': '6px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #3b82f6, #6366f1)',
                    color: '#ffffff',
                    'font-size': '12px',
                    'font-weight': 600,
                    cursor: isSubmitting() ? 'not-allowed' : 'pointer',
                    opacity: isSubmitting() ? 0.7 : 1,
                    'box-shadow': '0 0 15px rgba(59, 130, 246, 0.4)',
                  }}
                  onClick={handleDeployTasks}
                  disabled={isSubmitting()}
                >
                  <Atom size={14} />
                  <span>
                    {isSubmitting()
                      ? 'Wdrażanie atomów...'
                      : `Wdróż ${
                          taskList().filter((t) => t.selected && t.title.trim()).length
                        } Atomów do Kanbanu`}
                  </span>
                </button>
              </Show>

              <Show when={activeTab() === 'note'}>
                <button
                  type="button"
                  style={{
                    display: 'inline-flex',
                    'align-items': 'center',
                    gap: '6px',
                    padding: '7px 16px',
                    'border-radius': '6px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #06b6d4, #3b82f6)',
                    color: '#ffffff',
                    'font-size': '12px',
                    'font-weight': 600,
                    cursor: isSubmitting() ? 'not-allowed' : 'pointer',
                    opacity: isSubmitting() ? 0.7 : 1,
                    'box-shadow': '0 0 15px rgba(6, 182, 212, 0.4)',
                  }}
                  onClick={handleSaveNote}
                  disabled={isSubmitting()}
                >
                  <Gem size={14} />
                  <span>{isSubmitting() ? 'Zapisywanie...' : 'Zapisz Notatkę .NVT'}</span>
                </button>
              </Show>
            </div>
          </div>
        </div>
      </div>
    </Show>
  );
};

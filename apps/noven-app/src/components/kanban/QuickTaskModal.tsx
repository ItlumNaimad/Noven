import { type Component, createSignal, createEffect, onCleanup, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Zap, X } from 'lucide-solid';
import { toastStore } from '../../services/toastStore';
import '../../styles/modal.css';

interface QuickTaskModalProps {
  isOpen: boolean;
  projects: any[];
  activeProjectId: string | null;
  defaultScheduledDate?: string;
  onClose: () => void;
  onTaskCreated?: () => void;
}

export const QuickTaskModal: Component<QuickTaskModalProps> = (props) => {
  const [selectedProjectId, setSelectedProjectId] = createSignal<string>('');
  const [columns, setColumns] = createSignal<any[]>([]);
  const [selectedColumnId, setSelectedColumnId] = createSignal<string>('');
  const [title, setTitle] = createSignal('');
  const [description, setDescription] = createSignal('');
  const [priority, setPriority] = createSignal('none');
  const [isSubmitting, setIsSubmitting] = createSignal(false);

  createEffect(() => {
    if (!props.isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        props.onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
  });

  createEffect(() => {
    if (props.isOpen) {
      const defaultPid = props.activeProjectId || (props.projects.length > 0 ? props.projects[0].id : '');
      setSelectedProjectId(defaultPid);
      setTitle('');
      setDescription('');
      setPriority('none');
    }
  });

  createEffect(async () => {
    const pid = selectedProjectId();
    if (pid && props.isOpen) {
      try {
        const fetchedCols = await invoke<any[]>('list_columns', { projectId: pid });
        setColumns(fetchedCols);
        if (fetchedCols.length > 0) {
          setSelectedColumnId(fetchedCols[0].id);
        } else {
          setSelectedColumnId('');
        }
      } catch (e) {
        console.error('Błąd pobierania kolumn:', e);
        setColumns([]);
        setSelectedColumnId('');
      }
    }
  });

  const handleSubmit = async (e?: Event) => {
    if (e) e.preventDefault();
    if (!title().trim()) {
      toastStore.warning('Wpisz tytuł zadania');
      return;
    }
    if (!selectedProjectId()) {
      toastStore.warning('Wybierz projekt');
      return;
    }
    if (!selectedColumnId()) {
      toastStore.warning('Brak dostępnej kolumny w wybranym projekcie');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await invoke<{ id: string }>('create_task', {
        projectId: selectedProjectId(),
        columnId: selectedColumnId(),
        title: title().trim(),
        description: description().trim(),
        priority: priority(),
        source: 'ui',
        assigneeId: null,
        dueDate: props.defaultScheduledDate || null,
      });
      if (props.defaultScheduledDate && created?.id) {
        await invoke('schedule_task', {
          taskId: created.id,
          scheduledDate: props.defaultScheduledDate,
        });
      }
      toastStore.success(`Dodano zadanie: "${title().trim()}"`);
      if (props.onTaskCreated) {
        props.onTaskCreated();
      }
      props.onClose();
    } catch (err) {
      console.error('Błąd podczas tworzenia zadania:', err);
      toastStore.error(`Nie udało się utworzyć zadania: ${err}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Show when={props.isOpen}>
      <div class="modal-overlay" onClick={props.onClose}>
        <div class="modal-content" onClick={(e) => e.stopPropagation()} style="max-width: 500px;">
          <div class="modal-header">
            <h2 class="modal-title" style="display: inline-flex; align-items: center; gap: 8px;">
              <Zap size={18} color="var(--accent)" />
              Szybkie Nowe Zadanie
            </h2>
            <button class="modal-close" onClick={props.onClose} aria-label="Zamknij">
              <X size={18} />
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            <div class="modal-body">
              <div class="form-group">
                <label>Projekt</label>
                <select
                  class="form-control"
                  value={selectedProjectId()}
                  onChange={(e) => setSelectedProjectId(e.currentTarget.value)}
                >
                  <For each={props.projects}>
                    {(proj) => <option value={proj.id}>{proj.name}</option>}
                  </For>
                </select>
              </div>

              <div class="form-group">
                <label>Kolumna Docelowa</label>
                <select
                  class="form-control"
                  value={selectedColumnId()}
                  onChange={(e) => setSelectedColumnId(e.currentTarget.value)}
                >
                  <For each={columns()}>
                    {(col) => <option value={col.id}>{col.name}</option>}
                  </For>
                </select>
              </div>

              <div class="form-group">
                <label>Tytuł Zadania *</label>
                <input
                  type="text"
                  class="form-control"
                  placeholder="Co należy zrobić?"
                  value={title()}
                  onInput={(e) => setTitle(e.currentTarget.value)}
                  autofocus
                  required
                />
              </div>

              <div class="form-group">
                <label>Priorytet</label>
                <select
                  class="form-control"
                  value={priority()}
                  onChange={(e) => setPriority(e.currentTarget.value)}
                >
                  <option value="none">Brak (none)</option>
                  <option value="low">Niski (low)</option>
                  <option value="medium">Średni (medium)</option>
                  <option value="high">Wysoki (high)</option>
                  <option value="critical">Krytyczny (critical)</option>
                </select>
              </div>

              <div class="form-group">
                <label>Opis (opcjonalny)</label>
                <textarea
                  class="form-control"
                  placeholder="Dodatkowe informacje, notatki..."
                  rows={3}
                  value={description()}
                  onInput={(e) => setDescription(e.currentTarget.value)}
                />
              </div>
            </div>

            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" onClick={props.onClose}>
                Anuluj
              </button>
              <button
                type="submit"
                class="btn btn-primary"
                disabled={isSubmitting() || !title().trim()}
              >
                {isSubmitting() ? 'Dodawanie...' : 'Dodaj zadanie (Enter)'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </Show>
  );
};

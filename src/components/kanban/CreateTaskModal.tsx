import { type Component, createSignal, createEffect, onMount, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Atom, Plus, Sparkles, Flame } from 'lucide-solid';
import type { KanbanColumn, Priority } from '../../types/kanban';
import { toastStore } from '../../services/toastStore';
import { teamMembers, loadTeamMembers } from '../../stores/teamStore';
import { sprints, loadSprints } from '../../stores/sprintStore';
import '../../styles/modal.css';

interface CreateTaskModalProps {
  isOpen: boolean;
  projectId: string;
  columns: KanbanColumn[];
  initialColumnId?: string;
  onClose: () => void;
  onTaskCreated: () => void;
}

export const CreateTaskModal: Component<CreateTaskModalProps> = (props) => {
  const [columnId, setColumnId] = createSignal<string>('');
  const [title, setTitle] = createSignal('');
  const [description, setDescription] = createSignal('');
  const [priority, setPriority] = createSignal<Priority>('none');
  const [assigneeId, setAssigneeId] = createSignal<string>('');
  const [sprintId, setSprintId] = createSignal<string>('');
  const [dueDate, setDueDate] = createSignal<string>('');
  const [estimatedHours, setEstimatedHours] = createSignal<number | null>(null);
  const [isSubmitting, setIsSubmitting] = createSignal(false);
  const [isGeneratingAi, setIsGeneratingAi] = createSignal(false);

  let titleInputRef: HTMLInputElement | undefined;

  onMount(() => {
    loadTeamMembers();
  });

  createEffect(() => {
    if (props.isOpen) {
      setTitle('');
      setDescription('');
      setPriority('none');
      setAssigneeId('');
      setSprintId('');
      setDueDate('');
      setEstimatedHours(null);
      
      if (props.projectId) {
        loadSprints(props.projectId);
      }

      const colId = props.initialColumnId || (props.columns.length > 0 ? props.columns[0].id : '');
      setColumnId(colId);

      setTimeout(() => {
        titleInputRef?.focus();
      }, 50);
    }
  });

  const handleGenerateAiSubtasks = async () => {
    if (!title().trim()) {
      toastStore.warning('Wpisz najpierw tytuł zadania, aby AI mogło wygenerować kontekst');
      return;
    }
    setIsGeneratingAi(true);
    try {
      const subtasks: string[] = await invoke('ai_generate_subtasks', {
        title: title().trim(),
        description: description().trim(),
        taskTitle: title().trim(),
        taskDescription: description().trim(),
      });
      if (subtasks && subtasks.length > 0) {
        const checklist = subtasks.map(s => `- [ ] ${s}`).join('\n');
        const updated = description().trim() 
          ? `${description().trim()}\n\n### Kryteria akceptacji (AI):\n${checklist}`
          : `### Kryteria akceptacji (AI):\n${checklist}`;
        setDescription(updated);
        toastStore.success(`AI wygenerowało ${subtasks.length} podzadań!`);
      } else {
        toastStore.info('Brak sugestii od asystenta AI');
      }
    } catch (err: any) {
      console.warn('AI suggestions error:', err);
      toastStore.info('Wskazówka: Wpisz precyzyjniejszy tytuł lub skonfiguruj AI w ustawieniach');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleSubmit = async (e?: Event) => {
    if (e) e.preventDefault();
    const cleanTitle = title().trim();
    if (!cleanTitle) {
      toastStore.warning('Wpisz tytuł zadania');
      return;
    }
    const targetCol = columnId() || (props.columns[0]?.id ?? '');
    if (!targetCol) {
      toastStore.warning('Brak wybranej kolumny docelowej');
      return;
    }

    setIsSubmitting(true);
    try {
      await invoke('create_task', {
        projectId: props.projectId,
        columnId: targetCol,
        title: cleanTitle,
        description: description().trim(),
        priority: priority(),
        source: 'ui',
        assigneeId: assigneeId() || null,
        dueDate: dueDate() || null,
        estimatedHours: estimatedHours(),
        sprintId: sprintId() || null,
      });

      toastStore.success(`Utworzono atom: "${cleanTitle}"`);
      props.onTaskCreated();
      props.onClose();
    } catch (err) {
      console.error('Błąd tworzenia zadania:', err);
      toastStore.error(`Nie udało się utworzyć zadania: ${err}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      props.onClose();
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      handleSubmit();
    }
  };

  const priorityOptions: { value: Priority; label: string; color: string }[] = [
    { value: 'none', label: 'Brak', color: '#908fa0' },
    { value: 'low', label: 'Niski', color: '#38bdf8' },
    { value: 'medium', label: 'Średni', color: '#facc15' },
    { value: 'high', label: 'Wysoki', color: '#fb923c' },
    { value: 'critical', label: 'Krytyczny', color: '#f87171' },
  ];

  return (
    <Show when={props.isOpen}>
      <div class="modal-overlay" onClick={props.onClose} onKeyDown={handleKeyDown}>
        <div 
          class="modal-content" 
          onClick={(e) => e.stopPropagation()} 
          style={{ "max-width": "540px", "border-color": "rgba(128, 131, 255, 0.35)" }}
        >
          {/* Header */}
          <div class="modal-header">
            <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
              <Atom size={18} color="#8083ff" />
              <h2 class="modal-title" style={{ margin: 0 }}>Nowy Atom Zadania</h2>
              <span style={{ 
                "font-family": "monospace", 
                "font-size": "10px", 
                padding: "2px 6px", 
                "border-radius": "4px", 
                background: "rgba(99, 102, 241, 0.15)", 
                color: "#c0c1ff" 
              }}>
                Kanban
              </span>
            </div>
            <button class="modal-close" onClick={props.onClose} aria-label="Zamknij">
              &times;
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            <div class="modal-body" style={{ display: 'flex', 'flex-direction': 'column', gap: '14px' }}>
              {/* Tytuł zadania */}
              <div class="form-group" style={{ margin: 0 }}>
                <label style={{ "font-size": "12px", "font-weight": 600, color: "var(--text-secondary)" }}>
                  Tytuł Atomu Zadania *
                </label>
                <input
                  ref={titleInputRef}
                  type="text"
                  class="form-control"
                  placeholder="np. Zaimplementować replikator zero-copy WAL..."
                  value={title()}
                  onInput={(e) => setTitle(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSubmit();
                    }
                  }}
                  required
                />
              </div>

              {/* Rząd 1: Kolumna docelowa i Przypisana osoba */}
              <div style={{ display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '12px' }}>
                <div class="form-group" style={{ margin: 0 }}>
                  <label style={{ "font-size": "12px", "font-weight": 600, color: "var(--text-secondary)" }}>
                    Kolumna Docelowa
                  </label>
                  <select
                    class="form-control"
                    value={columnId()}
                    onChange={(e) => setColumnId(e.currentTarget.value)}
                  >
                    <For each={props.columns}>
                      {(col) => (
                        <option value={col.id}>
                          {col.name}
                        </option>
                      )}
                    </For>
                  </select>
                </div>

                <div class="form-group" style={{ margin: 0 }}>
                  <label style={{ "font-size": "12px", "font-weight": 600, color: "var(--text-secondary)" }}>
                    Przypisana Osoba
                  </label>
                  <select
                    class="form-control"
                    value={assigneeId()}
                    onChange={(e) => setAssigneeId(e.currentTarget.value)}
                  >
                    <option value="">Nieprzypisany</option>
                    <For each={teamMembers()}>
                      {(member) => (
                        <option value={member.id}>
                          {member.name} {member.role ? `(${member.role})` : ''}
                        </option>
                      )}
                    </For>
                  </select>
                </div>
              </div>

              {/* Rząd 1.5: Sprint, Termin i Estymacja */}
              <div style={{ display: 'grid', 'grid-template-columns': '1fr 1fr 1fr', gap: '10px' }}>
                <div class="form-group" style={{ margin: 0 }}>
                  <label style={{ "font-size": "12px", "font-weight": 600, color: "var(--text-secondary)" }}>
                    Sprint (Iskra)
                  </label>
                  <select
                    class="form-control"
                    value={sprintId()}
                    onChange={(e) => setSprintId(e.currentTarget.value)}
                  >
                    <option value="">-- Brak (Backlog) --</option>
                    <For each={sprints()}>
                      {(s) => (
                        <option value={s.id}>
                          {s.name} {s.is_active ? '🔥' : ''}
                        </option>
                      )}
                    </For>
                  </select>
                </div>

                <div class="form-group" style={{ margin: 0 }}>
                  <label style={{ "font-size": "12px", "font-weight": 600, color: "var(--text-secondary)" }}>
                    Termin (Due Date)
                  </label>
                  <input
                    type="date"
                    class="form-control"
                    value={dueDate()}
                    onInput={(e) => setDueDate(e.currentTarget.value)}
                  />
                </div>

                <div class="form-group" style={{ margin: 0 }}>
                  <label style={{ "font-size": "12px", "font-weight": 600, color: "var(--text-secondary)" }}>
                    Estymacja (godziny)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    placeholder="np. 4.0"
                    class="form-control"
                    value={estimatedHours() ?? ''}
                    onInput={(e) => {
                      const val = parseFloat(e.currentTarget.value);
                      setEstimatedHours(isNaN(val) ? null : val);
                    }}
                  />
                </div>
              </div>

              {/* Rząd 2: Priorytet - Wybór kafelkowy */}
              <div class="form-group" style={{ margin: 0 }}>
                <label style={{ "font-size": "12px", "font-weight": 600, color: "var(--text-secondary)", "margin-bottom": "6px", display: "block" }}>
                  Priorytet
                </label>
                <div style={{ display: 'flex', gap: '6px', 'flex-wrap': 'wrap' }}>
                  <For each={priorityOptions}>
                    {(opt) => {
                      const isSelected = () => priority() === opt.value;
                      return (
                        <button
                          type="button"
                          onClick={() => setPriority(opt.value)}
                          style={{
                            padding: '4px 10px',
                            'border-radius': '6px',
                            'font-size': '11px',
                            'font-weight': isSelected() ? 700 : 500,
                            background: isSelected() ? 'rgba(99, 102, 241, 0.25)' : 'rgba(255, 255, 255, 0.04)',
                            color: isSelected() ? opt.color : 'var(--text-secondary)',
                            border: isSelected() ? `1px solid ${opt.color}` : '1px solid var(--border)',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            'align-items': 'center',
                            gap: '4px',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          <Show when={opt.value === 'critical'}>
                            <Flame size={12} color={opt.color} />
                          </Show>
                          <span>{opt.label}</span>
                        </button>
                      );
                    }}
                  </For>
                </div>
              </div>

              {/* Opis zadania + Przycisk AI */}
              <div class="form-group" style={{ margin: 0 }}>
                <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', 'margin-bottom': '4px' }}>
                  <label style={{ "font-size": "12px", "font-weight": 600, color: "var(--text-secondary)" }}>
                    Opis / Notatki (NovumText)
                  </label>
                  <button
                    type="button"
                    onClick={handleGenerateAiSubtasks}
                    disabled={isGeneratingAi() || !title().trim()}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#c0c1ff',
                      'font-size': '11px',
                      'font-weight': 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      'align-items': 'center',
                      gap: '4px',
                      opacity: title().trim() ? 1 : 0.5,
                    }}
                    title="Wygeneruj podzadania i kryteria akceptacji na podstawie tytułu"
                  >
                    <Sparkles size={12} />
                    <span>{isGeneratingAi() ? 'Generowanie...' : 'Generuj podzadania (AI)'}</span>
                  </button>
                </div>
                <textarea
                  class="form-control"
                  placeholder="Dodatkowy opis, kryteria akceptacji, linki [[notatka]]..."
                  rows={4}
                  value={description()}
                  onInput={(e) => setDescription(e.currentTarget.value)}
                  style={{ "font-family": "var(--font-mono)", "font-size": "13px" }}
                />
              </div>
            </div>

            {/* Footer */}
            <div class="modal-footer" style={{ "margin-top": "16px" }}>
              <button type="button" class="btn btn-secondary" onClick={props.onClose}>
                Anuluj (Esc)
              </button>
              <button
                type="submit"
                class="btn btn-primary"
                disabled={isSubmitting() || !title().trim()}
                style={{ "font-weight": 600, display: 'inline-flex', 'align-items': 'center', gap: '5px' }}
              >
                <Plus size={14} />
                <span>{isSubmitting() ? 'Tworzenie...' : 'Utwórz Atom (Enter)'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </Show>
  );
};

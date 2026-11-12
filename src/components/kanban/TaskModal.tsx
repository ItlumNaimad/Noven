import { type Component, createSignal, onMount, onCleanup, For } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import type { Task, Priority } from '../../types/kanban';
import { toastStore } from '../../services/toastStore';
import { teamMembers, loadTeamMembers } from '../../stores/teamStore';
import { sprints, loadSprints } from '../../stores/sprintStore';
import '../../styles/modal.css';

interface TaskModalProps {
  task: Task;
  onClose: () => void;
  onSave: (task: Task) => void;
}

export const TaskModal: Component<TaskModalProps> = (props) => {
  const [title, setTitle] = createSignal(props.task.title);
  const [description, setDescription] = createSignal(props.task.description);
  const [priority, setPriority] = createSignal<Priority>(props.task.priority);
  const [dueDate, setDueDate] = createSignal(props.task.due_date || '');
  const [assigneeId, setAssigneeId] = createSignal(props.task.assignee_id || '');
  const [sprintId, setSprintId] = createSignal(props.task.sprint_id || '');
  const [estimatedHours, setEstimatedHours] = createSignal<number | null>(props.task.estimated_hours ?? null);
  const [actualHours, setActualHours] = createSignal<number | null>(props.task.actual_hours ?? null);
  const [isGeneratingAi, setIsGeneratingAi] = createSignal(false);
  const [isSaving, setIsSaving] = createSignal(false);

  onMount(() => {
    loadTeamMembers();
    if (props.task.project_id) {
      loadSprints(props.task.project_id);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        props.onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
  });

  const handleGenerateSubtasks = async () => {
    if (!title().trim()) {
      toastStore.warning('Najpierw wpisz tytuł zadania');
      return;
    }
    setIsGeneratingAi(true);
    try {
      const subtasks = await invoke<string[]>('ai_generate_subtasks', {
        title: title(),
        description: description(),
        taskTitle: title(),
        taskDescription: description(),
      });
      if (subtasks && subtasks.length > 0) {
        const checklist = subtasks.map((s) => `- [ ] ${s}`).join('\n');
        const updated = description().trim()
          ? `${description().trim()}\n\n### Podzadania (AI):\n${checklist}`
          : `### Podzadania (AI):\n${checklist}`;
        setDescription(updated);
        toastStore.success(`Wygenerowano ${subtasks.length} podzadań!`);
      } else {
        toastStore.info('Model nie zwrócił podzadań');
      }
    } catch (err: any) {
      console.error('Błąd generowania podzadań:', err);
      toastStore.error(`Błąd AI: ${err?.message || err}`);
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleSave = () => {
    if (isSaving()) return;
    if (!title().trim()) {
      toastStore.warning('Wpisz tytuł zadania');
      return;
    }
    setIsSaving(true);
    try {
      props.onSave({
        ...props.task,
        title: title().trim(),
        description: description(),
        priority: priority(),
        due_date: dueDate() || null,
        assignee_id: assigneeId() || null,
        sprint_id: sprintId() || null,
        estimated_hours: estimatedHours(),
        actual_hours: actualHours(),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const shortId = () => {
    if (props.task.short_id) return props.task.short_id;
    return props.task.id.length >= 4 ? props.task.id.slice(0, 4) : props.task.id;
  };

  const handleCopyTag = () => {
    const tag = `@task{${shortId()}}`;
    navigator.clipboard.writeText(tag);
    toastStore.success(`Skopiowano znacznik zadania: ${tag}`);
  };

  return (
    <div class="modal-overlay" onClick={props.onClose}>
      <div class="modal-content" onClick={(e) => e.stopPropagation()}>
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 10px;">
            <h2 class="modal-title" style="margin: 0;">Szczegóły Zadania</h2>
            <button 
              type="button" 
              class="task-short-id" 
              style="font-size: 12px; padding: 3px 8px;"
              title="Kliknij, aby skopiować znacznik @task do wklejenia w notatce NVT"
              onClick={handleCopyTag}
            >
              #{shortId()} 📋 Kopiuj znacznik NVT
            </button>
          </div>
          <button class="modal-close" onClick={props.onClose}>&times;</button>
        </div>
        
        <div class="modal-body">
          <div class="form-group">
            <label>Tytuł</label>
            <input 
              type="text" 
              class="form-control" 
              value={title()} 
              onInput={(e) => setTitle(e.currentTarget.value)} 
            />
          </div>
          
          <div class="form-group">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <label style="margin-bottom: 0;">Opis</label>
              <button
                type="button"
                class="btn btn-secondary"
                style="padding: 3px 8px; font-size: 12px; display: inline-flex; align-items: center; gap: 4px;"
                disabled={isGeneratingAi()}
                onClick={handleGenerateSubtasks}
              >
                <span>🤖</span>
                <span>{isGeneratingAi() ? 'Generowanie...' : 'Rozbij na podzadania (AI)'}</span>
              </button>
            </div>
            <textarea 
              class="form-control" 
              rows={5}
              value={description()} 
              onInput={(e) => setDescription(e.currentTarget.value)}
              placeholder="Dodaj szczegółowy opis..."
            />
          </div>
          
          <div style="display: flex; gap: 16px;">
            <div class="form-group" style="flex: 1;">
              <label>Priorytet</label>
              <select 
                class="form-control" 
                value={priority()} 
                onChange={(e) => setPriority(e.currentTarget.value as Priority)}
              >
                <option value="none">Brak</option>
                <option value="low">Niski</option>
                <option value="medium">Średni</option>
                <option value="high">Wysoki</option>
                <option value="critical">Krytyczny</option>
              </select>
            </div>
            
            <div class="form-group" style="flex: 1;">
              <label>Termin (Due Date)</label>
              <input 
                type="date" 
                class="form-control" 
                value={dueDate()} 
                onInput={(e) => setDueDate(e.currentTarget.value)} 
              />
            </div>
          </div>

          <div style="display: flex; gap: 16px;">
            <div class="form-group" style="flex: 1;">
              <label>Osoba odpowiedzialna (Przypisany)</label>
              <select
                class="form-control"
                value={assigneeId()}
                onChange={(e) => setAssigneeId(e.currentTarget.value || '')}
              >
                <option value="">-- Brak przypisania --</option>
                <For each={teamMembers()}>
                  {(m) => (
                    <option value={m.id}>
                      {m.name} ({m.role})
                    </option>
                  )}
                </For>
              </select>
            </div>

            <div class="form-group" style="flex: 1;">
              <label>Sprint (Iskra)</label>
              <select
                class="form-control"
                value={sprintId()}
                onChange={(e) => setSprintId(e.currentTarget.value || '')}
              >
                <option value="">-- Brak sprintu (Backlog) --</option>
                <For each={sprints()}>
                  {(s) => (
                    <option value={s.id}>
                      {s.name} {s.is_active ? '🔥 (Aktywny)' : ''}
                    </option>
                  )}
                </For>
              </select>
            </div>
          </div>

          <div style="display: flex; gap: 16px;">
            <div class="form-group" style="flex: 1;">
              <label>Estymowany czas (godziny)</label>
              <input
                type="number"
                step="0.5"
                min="0"
                class="form-control"
                placeholder="np. 4.0"
                value={estimatedHours() ?? ''}
                onInput={(e) => {
                  const val = parseFloat(e.currentTarget.value);
                  setEstimatedHours(isNaN(val) ? null : val);
                }}
              />
            </div>

            <div class="form-group" style="flex: 1;">
              <label>Rzeczywisty czas (godziny)</label>
              <input
                type="number"
                step="0.5"
                min="0"
                class="form-control"
                placeholder="np. 3.5"
                value={actualHours() ?? ''}
                onInput={(e) => {
                  const val = parseFloat(e.currentTarget.value);
                  setActualHours(isNaN(val) ? null : val);
                }}
              />
            </div>
          </div>
        </div>
        
        <div class="modal-footer">
          <button class="btn btn-secondary" onClick={props.onClose}>Anuluj</button>
          <button class="btn btn-primary" onClick={handleSave} disabled={isSaving() || !title().trim()}>
            {isSaving() ? 'Zapisywanie...' : 'Zapisz Zmiany'}
          </button>
        </div>
      </div>
    </div>
  );
};

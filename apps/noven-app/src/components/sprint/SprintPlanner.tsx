import { type Component, createSignal, createResource, For, Show } from 'solid-js';
import { confirmAction } from '../../stores/confirmStore';
import { Plus, Play, Trash2, ArrowRight, ArrowLeft, Calendar, Flame, Layers, Sparkles } from 'lucide-solid';
import { sprints, activeSprint, createSprint, startSprint, deleteSprint, assignTaskToSprint } from '../../stores/sprintStore';
import { invoke } from '@tauri-apps/api/core';
import type { Task } from '../../types/kanban';

export const SprintPlanner: Component<{ projectId: string }> = (props) => {
  const [name, setName] = createSignal('');
  const [goal, setGoal] = createSignal('');
  const [startDate, setStartDate] = createSignal(new Date().toISOString().split('T')[0]);
  
  const d = new Date();
  d.setDate(d.getDate() + 14);
  const [endDate, setEndDate] = createSignal(d.toISOString().split('T')[0]);

  // Wybór sprintu do edycji zadań (domyślnie aktywny lub pierwszy zaplanowany)
  const [targetSprintId, setTargetSprintId] = createSignal<string>('');

  const [allTasks, { refetch: refetchTasks }] = createResource(
    () => props.projectId,
    async (id) => {
      try {
        return await invoke<Task[]>('list_tasks', { projectId: id });
      } catch (e) {
        console.error('Failed to load project tasks:', e);
        return [];
      }
    }
  );

  const handleCreate = async (e: Event) => {
    e.preventDefault();
    if (name()) {
      await createSprint(props.projectId, name(), goal(), startDate(), endDate());
      setName('');
      setGoal('');
      refetchTasks();
    }
  };

  const handleStart = async (sprintId: string) => {
    await startSprint(sprintId, props.projectId);
    refetchTasks();
  };

  const handleDelete = async (sprintId: string) => {
    if (await confirmAction({ title: 'Usuń sprint', message: 'Czy na pewno chcesz usunąć ten sprint? Zadania powrócą do backlogu.', confirmLabel: 'Usuń sprint', variant: 'danger' })) {
      await deleteSprint(sprintId, props.projectId);
      refetchTasks();
    }
  };

  const handleAssign = async (taskId: string, sprintId: string | null) => {
    await assignTaskToSprint(taskId, sprintId, props.projectId);
    refetchTasks();
  };

  const currentTargetSprint = () => {
    const selected = targetSprintId();
    if (selected) {
      return sprints().find((s) => s.id === selected) || activeSprint();
    }
    return activeSprint() || sprints().find((s) => !s.is_completed);
  };

  const backlogTasks = () => (allTasks() || []).filter((t: Task) => t.sprint_id == null);
  const targetTasks = () => {
    const sprint = currentTargetSprint();
    if (!sprint) return [];
    return (allTasks() || []).filter((t: Task) => t.sprint_id === sprint.id);
  };

  return (
    <div class="sprint-planner-wrapper">
      {/* 1. Formularz tworzenia nowego sprintu */}
      <div class="chart-card">
        <div class="chart-header">
          <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
            <Sparkles size={16} color="#f59e0b" />
            <h3 class="chart-title" style={{ margin: 0 }}>Utwórz Nowy Sprint (Iskrę)</h3>
          </div>
        </div>
        <form onSubmit={handleCreate} class="sprint-form">
          <div class="form-row">
            <input
              class="sprint-input"
              placeholder="Nazwa sprintu (np. Sprint 2 — Refaktoring)"
              value={name()}
              onInput={(e) => setName(e.currentTarget.value)}
              required
            />
          </div>
          <div class="form-row">
            <input
              class="sprint-input"
              placeholder="Główny cel iteracji (np. Wdrożenie parsera NVT i testy)"
              value={goal()}
              onInput={(e) => setGoal(e.currentTarget.value)}
            />
          </div>
          <div class="form-row dates-row">
            <div class="date-field">
              <label style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                <Calendar size={12} color="#94a3b8" />
                Data rozpoczęcia:
              </label>
              <input
                type="date"
                class="sprint-input"
                value={startDate()}
                onInput={(e) => setStartDate(e.currentTarget.value)}
                required
              />
            </div>
            <div class="date-field">
              <label style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                <Calendar size={12} color="#94a3b8" />
                Data zakończenia:
              </label>
              <input
                type="date"
                class="sprint-input"
                value={endDate()}
                onInput={(e) => setEndDate(e.currentTarget.value)}
                required
              />
            </div>
          </div>
          <button type="submit" class="sprint-btn primary form-submit-btn" style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px' }}>
            <Plus size={14} />
            <span>Zaplanuj Sprint</span>
          </button>
        </form>
      </div>

      {/* 2. Kolejka zaplanowanych sprintów */}
      <div class="chart-card">
        <div class="chart-header">
          <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
            <Layers size={16} color="#60a5fa" />
            <h3 class="chart-title" style={{ margin: 0 }}>Zaplanowane Sprinty (W kolejce)</h3>
          </div>
        </div>
        <div class="sprint-queue-list">
          <For
            each={sprints().filter((s) => !s.is_active && !s.is_completed)}
            fallback={<div class="empty-hint">Brak zaplanowanych sprintów w kolejce.</div>}
          >
            {(sprint) => (
              <div class="sprint-queue-item">
                <div class="queue-info">
                  <span class="queue-name">{sprint.name}</span>
                  <span class="queue-goal">{sprint.goal || 'Brak celu'}</span>
                  <span class="queue-dates" style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                    <Calendar size={11} color="#94a3b8" />
                    {sprint.start_date} → {sprint.end_date}
                  </span>
                </div>
                <div class="queue-actions">
                  <button
                    class="sprint-btn primary small"
                    onClick={() => handleStart(sprint.id)}
                    title="Uruchom ten sprint jako aktywny"
                    style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}
                  >
                    <Play size={11} />
                    <span>Uruchom</span>
                  </button>
                  <button
                    class="sprint-btn danger small"
                    onClick={() => handleDelete(sprint.id)}
                    title="Usuń ten sprint"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>
            )}
          </For>
        </div>
      </div>

      {/* 3. Zarządzanie zadaniami: Backlog ↔ Sprint */}
      <div class="chart-card">
        <div class="chart-header">
          <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
            <Flame size={16} color="#f59e0b" />
            <h3 class="chart-title" style={{ margin: 0 }}>Zarządzanie Zadaniami Sprintu</h3>
          </div>
          <div class="sprint-selector">
            <label>Sprint docelowy:</label>
            <select
              class="chart-select"
              value={currentTargetSprint()?.id || ''}
              onChange={(e) => setTargetSprintId(e.currentTarget.value)}
            >
              <For each={sprints().filter((s) => !s.is_completed)}>
                {(s) => (
                  <option value={s.id}>
                    {s.name} {s.is_active ? '(AKTYWNY)' : '(W kolejce)'}
                  </option>
                )}
              </For>
            </select>
          </div>
        </div>

        <Show
          when={currentTargetSprint()}
          fallback={<div class="empty-hint">Najpierw utwórz sprint, aby przypisywać do niego zadania.</div>}
        >
          <div class="sprint-task-allocation-grid">
            {/* Kolumna Backlog */}
            <div class="allocation-column">
              <div class="column-header">
                <h4>Backlog Projektu ({backlogTasks().length})</h4>
              </div>
              <div class="allocation-task-list">
                <For
                  each={backlogTasks()}
                  fallback={<div class="empty-hint">Brak wolnych zadań w backlogu.</div>}
                >
                  {(task) => (
                    <div class="allocation-task-card">
                      <div class="task-info">
                        <span class="task-title">{task.title}</span>
                        <span class={`task-badge priority-${task.priority}`}>{task.priority}</span>
                      </div>
                      <button
                        class="sprint-btn small primary"
                        onClick={() => handleAssign(task.id, currentTargetSprint()!.id)}
                        title="Dodaj zadanie do sprintu"
                        style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}
                      >
                        <ArrowRight size={11} />
                        <span>Do sprintu</span>
                      </button>
                    </div>
                  )}
                </For>
              </div>
            </div>

            {/* Kolumna Wybrany Sprint */}
            <div class="allocation-column sprint-target-column">
              <div class="column-header">
                <h4>
                  {currentTargetSprint()!.name} ({targetTasks().length} zadań)
                </h4>
              </div>
              <div class="allocation-task-list">
                <For
                  each={targetTasks()}
                  fallback={<div class="empty-hint">Ten sprint nie ma jeszcze przypisanych zadań.</div>}
                >
                  {(task) => (
                    <div class="allocation-task-card in-sprint">
                      <div class="task-info">
                        <span class="task-title">{task.title}</span>
                        <span class={`task-badge priority-${task.priority}`}>{task.priority}</span>
                      </div>
                      <button
                        class="sprint-btn small"
                        onClick={() => handleAssign(task.id, null)}
                        title="Usuń zadanie ze sprintu do backlogu"
                        style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}
                      >
                        <ArrowLeft size={11} />
                        <span>Odepnij</span>
                      </button>
                    </div>
                  )}
                </For>
              </div>
            </div>
          </div>
        </Show>
      </div>
    </div>
  );
};

import { type Component, createSignal, createEffect, For, Show, createMemo } from 'solid-js';
import { confirmAction } from '../../stores/confirmStore';
import { invoke } from '@tauri-apps/api/core';
import { Download, Check } from 'lucide-solid';
import type { Task, Priority, Project } from '../../types/kanban';
import { teamMembers, loadTeamMembers, getTeamMember, getInitials } from '../../stores/teamStore';
import { TaskModal } from '../kanban/TaskModal';
import { toastStore } from '../../services/toastStore';
import { isDateOverdue, formatLocalDateISO } from '../../utils/dateLocal';
import '../../styles/table-view.css';

interface TaskTableViewProps {
  projectId?: string;
}

export const TaskTableView: Component<TaskTableViewProps> = (props) => {
  const [tasks, setTasks] = createSignal<Task[]>([]);
  const [projects, setProjects] = createSignal<Project[]>([]);
  const [loading, setLoading] = createSignal(true);
  const [editingTask, setEditingTask] = createSignal<Task | null>(null);

  // Filtry
  const [searchTerm, setSearchTerm] = createSignal('');
  const [selectedProjectId, setSelectedProjectId] = createSignal<string>(props.projectId || 'all');
  const [selectedPriority, setSelectedPriority] = createSignal<string>('all');
  const [selectedStatus, setSelectedStatus] = createSignal<string>('all');
  const [selectedAssignee, setSelectedAssignee] = createSignal<string>('all');

  // Sortowanie
  const [sortField, setSortField] = createSignal<'id' | 'title' | 'priority' | 'due_date' | 'created_at'>('created_at');
  const [sortOrder, setSortOrder] = createSignal<'asc' | 'desc'>('desc');

  const loadData = async () => {
    setLoading(true);
    try {
      await loadTeamMembers().catch((err) => console.error('Failed to load team members:', err));

      const [projs, allTasks] = await Promise.all([
        invoke<Project[]>('list_projects').catch((err) => {
          console.error('list_projects failed:', err);
          return [] as Project[];
        }),
        invoke<Task[]>('list_all_tasks').catch((err) => {
          console.error('list_all_tasks failed:', err);
          return [] as Task[];
        }),
      ]);

      setProjects(projs || []);
      setTasks(allTasks || []);
    } catch (err) {
      console.error('Failed to load table data:', err);
    } finally {
      setLoading(false);
    }
  };

  createEffect(() => {
    setSelectedProjectId(props.projectId || 'all');
    loadData();
  });

  const getProjectName = (projId: string) => {
    const p = projects().find((proj) => proj.id === projId);
    return p?.name || 'Projekt';
  };

  const getProjectColor = (projId: string) => {
    const p = projects().find((proj) => proj.id === projId);
    return p?.color || '#6366f1';
  };

  const getPriorityWeight = (p: Priority): number => {
    switch (p) {
      case 'critical': return 4;
      case 'high': return 3;
      case 'medium': return 2;
      case 'low': return 1;
      default: return 0;
    }
  };

  const filteredTasks = createMemo(() => {
    let result = tasks();

    // Filtr projektu
    const projFilter = selectedProjectId();
    if (projFilter !== 'all') {
      result = result.filter((t) => t.project_id === projFilter);
    }

    // Filtr priorytetu
    const prioFilter = selectedPriority();
    if (prioFilter !== 'all') {
      result = result.filter((t) => t.priority === prioFilter);
    }

    // Filtr statusu (Done vs Not Done)
    const statusFilter = selectedStatus();
    if (statusFilter === 'done') {
      result = result.filter((t) => t.completed_at != null);
    } else if (statusFilter === 'todo') {
      result = result.filter((t) => t.completed_at == null);
    }

    // Filtr osoby przypisanej
    const assigneeFilter = selectedAssignee();
    if (assigneeFilter === 'unassigned') {
      result = result.filter((t) => !t.assignee_id);
    } else if (assigneeFilter !== 'all') {
      result = result.filter((t) => t.assignee_id === assigneeFilter);
    }

    // Wyszukiwanie tekstowe
    const term = searchTerm().trim().toLowerCase();
    if (term) {
      result = result.filter((t) => {
        const short = t.short_id || (t.id.length >= 4 ? t.id.slice(0, 4) : '');
        return (
          t.title.toLowerCase().includes(term) ||
          (t.description || '').toLowerCase().includes(term) ||
          short.toLowerCase().includes(term)
        );
      });
    }

    // Sortowanie
    const field = sortField();
    const order = sortOrder() === 'asc' ? 1 : -1;

    return [...result].sort((a, b) => {
      if (field === 'priority') {
        return (getPriorityWeight(a.priority) - getPriorityWeight(b.priority)) * order;
      }
      if (field === 'title') {
        return a.title.localeCompare(b.title) * order;
      }
      if (field === 'due_date') {
        const dateA = a.due_date || '9999';
        const dateB = b.due_date || '9999';
        return dateA.localeCompare(dateB) * order;
      }
      if (field === 'id') {
        const idA = a.short_id || a.id;
        const idB = b.short_id || b.id;
        return idA.localeCompare(idB) * order;
      }
      // default: created_at / sort_order
      return (a.created_at || '').localeCompare(b.created_at || '') * order;
    });
  });

  const toggleSort = (field: 'id' | 'title' | 'priority' | 'due_date' | 'created_at') => {
    if (sortField() === field) {
      setSortOrder(sortOrder() === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  const handleCopyShortId = (task: Task, e: MouseEvent) => {
    e.stopPropagation();
    const sid = task.short_id || (task.id.length >= 4 ? task.id.slice(0, 4) : task.id);
    navigator.clipboard.writeText(`@task{${sid}}`);
    toastStore.success(`Skopiowano ID: @task{${sid}}`);
  };

  const handleToggleComplete = async (task: Task) => {
    try {
      const updated = await invoke<Task>('quick_complete_task', { taskId: task.id });
      setTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
      toastStore.success(updated.completed_at ? 'Zadanie ukończone! 🎉' : 'Oznaczono jako do zrobienia');
    } catch (err) {
      console.error('Failed to toggle task:', err);
      toastStore.error(`Nie udało się zmienić statusu zadania: ${err}`);
    }
  };

  const handleDeleteTask = async (taskId: string, e: MouseEvent) => {
    e.stopPropagation();
    if (await confirmAction({ title: 'Usuń zadanie', message: 'Czy na pewno chcesz usunąć to zadanie?', confirmLabel: 'Usuń', variant: 'danger' })) {
      try {
        await invoke('delete_task', { taskId });
        setTasks((prev) => prev.filter((t) => t.id !== taskId));
        toastStore.success('Zadanie zostało usunięte');
      } catch (err) {
        console.error('Failed to delete task:', err);
        toastStore.error(`Nie udało się usunąć zadania: ${err}`);
      }
    }
  };

  const handleExportCsv = () => {
    const rows = filteredTasks();
    if (rows.length === 0) {
      toastStore.info('Brak zadań do wyeksportowania');
      return;
    }

    const header = ['ID', 'Tytuł', 'Projekt', 'Priorytet', 'Status', 'Termin', 'Przypisany'];
    const csvContent = [
      header.join(','),
      ...rows.map((t) => {
        const short = t.short_id || (t.id.length >= 4 ? t.id.slice(0, 4) : t.id);
        const projName = getProjectName(t.project_id);
        const isDone = t.completed_at != null ? 'Ukończone' : 'Do zrobienia';
        const assignee = getTeamMember(t.assignee_id)?.name || 'Brak';
        const cleanTitle = `"${t.title.replace(/"/g, '""')}"`;
        return [short, cleanTitle, `"${projName}"`, t.priority, isDone, t.due_date || '', `"${assignee}"`].join(',');
      }),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `noven-tasks-${formatLocalDateISO()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toastStore.success('Pomyślnie wyeksportowano plik CSV');
  };

  const isOverdue = (dateStr: string | null | undefined, isDone = false): boolean => {
    return isDateOverdue(dateStr, isDone);
  };

  return (
    <div class="task-table-container">
      {/* Pasek Filtrów */}
      <div class="table-filter-bar">
        <div class="filter-group">
          <input
            type="text"
            class="table-filter-input"
            placeholder="🔍 Szukaj zadania / #ID..."
            value={searchTerm()}
            onInput={(e) => setSearchTerm(e.currentTarget.value)}
          />
        </div>

        {/* Filtr Projektu */}
        <div class="filter-group">
          <span class="filter-label">Projekt:</span>
          <select
            class="table-filter-select"
            value={selectedProjectId()}
            onChange={(e) => setSelectedProjectId(e.currentTarget.value)}
          >
            <option value="all">Wszystkie projekty</option>
            <For each={projects()}>
              {(p) => <option value={p.id}>{p.name}</option>}
            </For>
          </select>
        </div>

        {/* Filtr Statusu */}
        <div class="filter-group">
          <span class="filter-label">Status:</span>
          <select
            class="table-filter-select"
            value={selectedStatus()}
            onChange={(e) => setSelectedStatus(e.currentTarget.value)}
          >
            <option value="all">Wszystkie statusy</option>
            <option value="todo">Do zrobienia</option>
            <option value="done">Ukończone</option>
          </select>
        </div>

        {/* Filtr Priorytetu */}
        <div class="filter-group">
          <span class="filter-label">Priorytet:</span>
          <select
            class="table-filter-select"
            value={selectedPriority()}
            onChange={(e) => setSelectedPriority(e.currentTarget.value)}
          >
            <option value="all">Wszystkie priorytety</option>
            <option value="critical">Krytyczny</option>
            <option value="high">Wysoki</option>
            <option value="medium">Średni</option>
            <option value="low">Niski</option>
            <option value="none">Brak</option>
          </select>
        </div>

        {/* Filtr Osoby Przypisanej */}
        <div class="filter-group">
          <span class="filter-label">Przypisany:</span>
          <select
            class="table-filter-select"
            value={selectedAssignee()}
            onChange={(e) => setSelectedAssignee(e.currentTarget.value)}
          >
            <option value="all">Wszyscy członkowie</option>
            <option value="unassigned">Nieprzypisane</option>
            <For each={teamMembers()}>
              {(m) => <option value={m.id}>{m.name}</option>}
            </For>
          </select>
        </div>

        <Show
          when={
            searchTerm() ||
            selectedPriority() !== 'all' ||
            selectedStatus() !== 'all' ||
            selectedAssignee() !== 'all'
          }
        >
          <button
            class="btn btn-secondary"
            style="font-size: 11px; padding: 6px 10px;"
            onClick={() => {
              setSearchTerm('');
              setSelectedPriority('all');
              setSelectedStatus('all');
              setSelectedAssignee('all');
            }}
            title="Wyczyść wszystkie aktywne filtry"
          >
            Wyczyść filtry
          </button>
        </Show>

        <div style="flex: 1;" />

        <button
          class="btn btn-secondary"
          style="font-size: 11px; padding: 6px 12px; display: inline-flex; align-items: center; gap: 4px;"
          onClick={handleExportCsv}
          title="Pobierz tabelę w formacie CSV"
        >
          <Download size={14} />
          <span>Eksportuj CSV</span>
        </button>
      </div>

      {/* Tabela Danych */}
      <div class="table-wrapper">
        <Show
          when={!loading()}
          fallback={<div style="padding: 32px; text-align: center; color: var(--text-muted);">Ładowanie zadań...</div>}
        >
          <table class="task-data-table">
            <thead>
              <tr>
                <th style="width: 40px; text-align: center; cursor: default;"><Check size={13} style={{ display: "inline" }} /></th>
                <th style="width: 80px;" onClick={() => toggleSort('id')}>
                  ID {sortField() === 'id' ? (sortOrder() === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th onClick={() => toggleSort('title')}>
                  Tytuł {sortField() === 'title' ? (sortOrder() === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th style="cursor: default;">Projekt</th>
                <th style="width: 100px;" onClick={() => toggleSort('priority')}>
                  Priorytet {sortField() === 'priority' ? (sortOrder() === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th style="width: 160px; cursor: default;">Przypisany</th>
                <th style="width: 120px;" onClick={() => toggleSort('due_date')}>
                  Termin {sortField() === 'due_date' ? (sortOrder() === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th style="width: 80px; text-align: center; cursor: default;">Akcje</th>
              </tr>
            </thead>
            <tbody>
              <Show
                when={filteredTasks().length > 0}
                fallback={
                  <tr>
                    <td colspan="8" style="text-align: center; padding: 48px; color: var(--text-muted);">
                      Brak zadań spełniających wybrane kryteria filtrowania.
                    </td>
                  </tr>
                }
              >
                <For each={filteredTasks()}>
                  {(task) => {
                    const isDone = task.completed_at != null;
                    const shortId = task.short_id || (task.id.length >= 4 ? task.id.slice(0, 4) : task.id);
                    const assignee = getTeamMember(task.assignee_id);
                    const overdue = !isDone && isOverdue(task.due_date);

                    return (
                      <tr class={isDone ? 'completed' : ''}>
                        {/* Checkbox Ukończenia */}
                        <td style="text-align: center;">
                          <input
                            type="checkbox"
                            checked={isDone}
                            onChange={() => handleToggleComplete(task)}
                            style="cursor: pointer; accent-color: var(--accent);"
                          />
                        </td>

                        {/* ID Taska */}
                        <td>
                          <span
                            class="task-short-id"
                            style="font-size: 11px; padding: 2px 6px;"
                            title="Kopiuj @task{...}"
                            onClick={(e) => handleCopyShortId(task, e)}
                          >
                            #{shortId}
                          </span>
                        </td>

                        {/* Tytuł Taska */}
                        <td>
                          <span
                            style={{
                              cursor: 'pointer',
                              'font-weight': isDone ? 'normal' : '600',
                              'text-decoration': isDone ? 'line-through' : 'none',
                              color: isDone ? 'var(--text-muted)' : 'var(--text-primary)',
                            }}
                            onClick={() => setEditingTask(task)}
                            title="Kliknij, aby edytować zadanie"
                          >
                            {task.title}
                          </span>
                        </td>

                        {/* Projekt */}
                        <td>
                          <span
                            class="table-project-badge"
                            style={{
                              color: getProjectColor(task.project_id),
                              'border-color': `${getProjectColor(task.project_id)}40`,
                              background: `${getProjectColor(task.project_id)}15`,
                            }}
                          >
                            {getProjectName(task.project_id)}
                          </span>
                        </td>

                        {/* Priorytet */}
                        <td>
                          <span class={`priority-badge priority-${task.priority}`} style="font-size: 10px;">
                            {task.priority}
                          </span>
                        </td>

                        {/* Osoba Przypisana */}
                        <td>
                          <Show
                            when={assignee}
                            fallback={<span style="color: var(--text-muted); font-size: 11px;">Brak</span>}
                          >
                            {(m) => (
                              <div style="display: flex; align-items: center; gap: 6px;">
                                <div
                                  class="team-avatar-mini"
                                  style={{ background: m().avatar_color }}
                                >
                                  <Show
                                    when={m().avatar_url}
                                    fallback={<span>{getInitials(m().name)}</span>}
                                  >
                                    <img src={m().avatar_url!} alt={m().name} onError={(e) => (e.currentTarget.style.display = 'none')} />
                                  </Show>
                                </div>
                                <span style="font-size: 12px; font-weight: 500;">{m().name}</span>
                              </div>
                            )}
                          </Show>
                        </td>

                        {/* Termin */}
                        <td>
                          <Show
                            when={task.due_date}
                            fallback={<span style="color: var(--text-muted); font-size: 11px;">—</span>}
                          >
                            <span class={`table-due-date ${overdue ? 'overdue' : ''}`}>
                              {overdue ? '⚠️ ' : '📅 '}
                              {task.due_date}
                            </span>
                          </Show>
                        </td>

                        {/* Akcje */}
                        <td style="text-align: center;">
                          <div style="display: flex; justify-content: center; gap: 4px;">
                            <button
                              class="team-action-btn"
                              title="Edytuj"
                              onClick={() => setEditingTask(task)}
                            >
                              ✏️
                            </button>
                            <button
                              class="team-action-btn delete"
                              title="Usuń"
                              onClick={(e) => handleDeleteTask(task.id, e)}
                            >
                              🗑️
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }}
                </For>
              </Show>
            </tbody>
          </table>
        </Show>
      </div>

      {/* Pasek Podsumowania */}
      <div class="table-footer-bar">
        <span>
          Pokazano <strong>{filteredTasks().length}</strong> z <strong>{tasks().length}</strong> zadań
        </span>
        <div style="display: flex; gap: 16px;">
          <span>
            Ukończone: <strong>{tasks().filter((t) => t.completed_at != null).length}</strong>
          </span>
          <span>
            Przypisane: <strong>{tasks().filter((t) => t.assignee_id != null).length}</strong>
          </span>
        </div>
      </div>

      {/* Modal Edycji Zadania */}
      <Show when={editingTask()}>
        <TaskModal
          task={editingTask()!}
          onClose={() => setEditingTask(null)}
          onSave={async (updatedTask) => {
            try {
              await invoke('update_task', { task: updatedTask });
              setTasks((prev) => prev.map((t) => (t.id === updatedTask.id ? updatedTask : t)));
              setEditingTask(null);
              toastStore.success('Zadanie zaktualizowane!');
            } catch (err) {
              console.error('Failed to update task:', err);
            }
          }}
        />
      </Show>
    </div>
  );
};

import { type Component, createSignal, createMemo, onMount, onCleanup, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Bot, Sparkles, FileText, ExternalLink, Copy, Eye, Pencil, Check, X, GitBranch, Lock, Plus, Trash2, Loader2, AlertCircle } from 'lucide-solid';
import type { Task, Priority, TaskRelationItem, TaskRelationsResponse, TaskRelationType } from '../../types/kanban';
import { toastStore } from '../../services/toastStore';
import { teamMembers, loadTeamMembers } from '../../stores/teamStore';
import { sprints, loadSprints } from '../../stores/sprintStore';
import { createChecklistAutosaveController, type ChecklistAutosaveStatus } from '../../utils/checklistAutosave';
import { getSourceBadgeMeta } from './TaskCard';
import '../../styles/modal.css';
import '../../styles/kanban.css';

interface TaskModalProps {
  task: Task;
  onClose: () => void;
  onSave: (task: Task) => void;
  onOpenNote?: (noteId: string) => void;
}

type ParsedDescLine =
  | { kind: 'checklist'; lineIndex: number; checked: boolean; text: string }
  | { kind: 'heading'; lineIndex: number; level: 1 | 2 | 3; text: string }
  | { kind: 'bullet'; lineIndex: number; text: string }
  | { kind: 'empty'; lineIndex: number }
  | { kind: 'text'; lineIndex: number; text: string };

const CHECKLIST_LINE_RE = /^(\s*)(?:([-*])\s+\[([ xX])\]|\+\[([ xX]?)\])\s+(.*)$/;
const HEADING_LINE_RE = /^(#{1,3})\s+(.*)$/;
const BULLET_LINE_RE = /^\s*[-*]\s+(.*)$/;
const INLINE_TOKEN_RE = /(`[^`]+`|\*\*[^*]+\*\*|@(?:task|note|event)\{[^}]+\})/g;

function parseDescriptionLines(raw: string): ParsedDescLine[] {
  if (!raw) return [];
  return raw.split(/\r?\n/).map((line, lineIndex) => {
    const checklistMatch = line.match(CHECKLIST_LINE_RE);
    if (checklistMatch) {
      const isChecked = (checklistMatch[3] ?? checklistMatch[4] ?? '').toLowerCase() === 'x';
      return {
        kind: 'checklist',
        lineIndex,
        checked: isChecked,
        text: checklistMatch[5],
      };
    }
    const headingMatch = line.match(HEADING_LINE_RE);
    if (headingMatch) {
      return {
        kind: 'heading',
        lineIndex,
        level: headingMatch[1].length as 1 | 2 | 3,
        text: headingMatch[2],
      };
    }
    if (line.trim() === '') {
      return { kind: 'empty', lineIndex };
    }
    const bulletMatch = line.match(BULLET_LINE_RE);
    if (bulletMatch) {
      return { kind: 'bullet', lineIndex, text: bulletMatch[1] };
    }
    return { kind: 'text', lineIndex, text: line };
  });
}

function toggleChecklistInText(raw: string, targetLineIndex: number): string {
  const lines = raw.split(/\r?\n/);
  const line = lines[targetLineIndex];
  if (line === undefined) return raw;
  const match = line.match(CHECKLIST_LINE_RE);
  if (!match) return raw;

  const indent = match[1];
  const bullet = match[2];
  const text = match[5];
  if (bullet !== undefined) {
    const wasChecked = match[3].toLowerCase() === 'x';
    lines[targetLineIndex] = `${indent}${bullet} [${wasChecked ? ' ' : 'x'}] ${text}`;
  } else {
    const wasChecked = (match[4] ?? '').toLowerCase() === 'x';
    lines[targetLineIndex] = `${indent}+[${wasChecked ? '' : 'x'}] ${text}`;
  }
  return lines.join('\n');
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
  const [descMode, setDescMode] = createSignal<'preview' | 'edit'>(
    (props.task.description || '').trim().length > 0 ? 'preview' : 'edit'
  );
  const [relations, setRelations] = createSignal<TaskRelationsResponse | null>(null);
  const [projectTasks, setProjectTasks] = createSignal<Task[]>([]);
  const [newRelType, setNewRelType] = createSignal<TaskRelationType>('subtask');
  const [newRelTargetId, setNewRelTargetId] = createSignal<string>('');
  const [isUpdatingRelation, setIsUpdatingRelation] = createSignal(false);
  const [checklistSaveStatus, setChecklistSaveStatus] = createSignal<ChecklistAutosaveStatus>('idle');
  const [checklistSaveError, setChecklistSaveError] = createSignal<string | null>(null);

  const isExistingTask = () =>
    Boolean(props.task.id?.trim() && props.task.project_id?.trim());

  let isDisposed = false;
  // Debounced autosave for Preview checkbox toggles on existing saved tasks.
  // - Dismiss (X / overlay / Escape) flushes pending checklist toggles so quick clicks aren't lost.
  // - Explicit Cancel ("Anuluj") and manual Save ("Zapisz Zmiany") cancel pending timers to avoid races.
  // - onCleanup marks disposed and cancels timers to prevent leaks and post-unmount status updates.
  const checklistAutosave = createChecklistAutosaveController<string>({
    delayMs: 500,
    savedResetMs: 2000,
    onSave: async (nextDescription) => {
      await invoke('update_task', {
        task: {
          ...props.task,
          description: nextDescription,
        },
      });
    },
    onStatusChange: (status, err) => {
      if (isDisposed) return;
      setChecklistSaveStatus(status);
      if (status === 'error') {
        const msg = err instanceof Error ? err.message : String(err ?? 'Nieznany błąd');
        setChecklistSaveError(msg);
      } else {
        setChecklistSaveError(null);
      }
    },
  });

  onCleanup(() => {
    isDisposed = true;
    checklistAutosave.cancel();
  });

  const handleDismiss = () => {
    if (checklistAutosave.hasPending()) {
      void checklistAutosave.flush();
    }
    props.onClose();
  };

  const handleCancel = () => {
    checklistAutosave.cancel();
    props.onClose();
  };

  const loadRelationsData = async () => {
    try {
      const [relResp, tasksList] = await Promise.all([
        invoke<TaskRelationsResponse>('list_task_relations', {
          taskId: props.task.id,
          projectId: props.task.project_id,
        }),
        props.task.project_id
          ? invoke<Task[]>('list_tasks', { projectId: props.task.project_id }).catch(() => [] as Task[])
          : Promise.resolve([] as Task[]),
      ]);
      setRelations(relResp);
      setProjectTasks((tasksList || []).filter((t) => t.id !== props.task.id));
    } catch {
      // ignore on standalone mock contexts
    }
  };

  const handleAddRelation = async () => {
    const targetId = newRelTargetId().trim();
    if (!targetId || isUpdatingRelation()) return;
    setIsUpdatingRelation(true);
    try {
      await invoke('add_task_relation', {
        taskId: props.task.id,
        relatedTaskId: targetId,
        relationType: newRelType(),
        projectId: props.task.project_id,
        source: 'ui',
      });
      setNewRelTargetId('');
      await loadRelationsData();
      toastStore.success(newRelType() === 'subtask' ? 'Dodano podzadanie' : 'Dodano bloker');
    } catch (err: any) {
      toastStore.error(`Nie udało się dodać relacji: ${err?.message || err}`);
    } finally {
      setIsUpdatingRelation(false);
    }
  };

  const handleRemoveRelation = async (item: TaskRelationItem) => {
    if (isUpdatingRelation()) return;
    setIsUpdatingRelation(true);
    try {
      await invoke('remove_task_relation', {
        taskId: props.task.id,
        relatedTaskId: item.related_task_id,
        relationType: item.relation_type,
        relationId: item.id,
        projectId: props.task.project_id,
        source: 'ui',
      });
      await loadRelationsData();
      toastStore.success('Usunięto powiązanie');
    } catch (err: any) {
      toastStore.error(`Błąd usuwania relacji: ${err?.message || err}`);
    } finally {
      setIsUpdatingRelation(false);
    }
  };

  const sourceMeta = () => getSourceBadgeMeta(props.task.source);
  const parsedLines = createMemo(() => parseDescriptionLines(description()));
  const checklistStats = createMemo(() => {
    let total = 0;
    let done = 0;
    for (const item of parsedLines()) {
      if (item.kind === 'checklist') {
        total++;
        if (item.checked) done++;
      }
    }
    return { total, done };
  });

  const handleToggleChecklist = (lineIndex: number) => {
    const nextDescription = toggleChecklistInText(description(), lineIndex);
    if (nextDescription === description()) return;
    setDescription(nextDescription);
    if (isExistingTask()) {
      checklistAutosave.schedule(nextDescription);
    }
  };

  const handleOpenSourceNote = () => {
    const noteId = props.task.nvt_source_id;
    if (!noteId) return;
    props.onOpenNote?.(noteId);
    handleDismiss();
  };

  const renderInlineContent = (text: string) => {
    const parts = text.split(INLINE_TOKEN_RE).filter((p) => p.length > 0);
    return (
      <For each={parts}>
        {(part) => {
          if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
            return <code class="task-preview-code">{part.slice(1, -1)}</code>;
          }
          if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
            return <strong>{part.slice(2, -2)}</strong>;
          }
          if (/^@(?:task|note|event)\{[^}]+\}$/.test(part)) {
            return <span class="task-preview-nvt-ref">{part}</span>;
          }
          return <>{part}</>;
        }}
      </For>
    );
  };

  onMount(() => {
    loadTeamMembers();
    if (props.task.project_id) {
      loadSprints(props.task.project_id);
    }
    void loadRelationsData();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        handleDismiss();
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
    checklistAutosave.cancel();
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
    <div class="modal-overlay" onClick={handleDismiss}>
      <div class="modal-content" onClick={(e) => e.stopPropagation()}>
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <h2 class="modal-title" style="margin: 0;">Szczegóły Zadania</h2>
            <button
              type="button"
              class="task-short-id"
              style="font-size: 12px; padding: 3px 8px;"
              title="Kliknij, aby skopiować znacznik @task do wklejenia w notatce NVT"
              onClick={handleCopyTag}
            >
              <Copy size={12} />
              <span>#{shortId()} Kopiuj znacznik NVT</span>
            </button>
            <Show when={sourceMeta()}>
              {(meta) => (
                <span
                  class={`task-source-badge task-source-badge--${meta().kind}`}
                  title={meta().tooltip}
                >
                  <Show
                    when={meta().kind === 'novus'}
                    fallback={
                      <Show when={meta().kind === 'nvt'} fallback={<Bot size={11} />}>
                        <FileText size={11} />
                      </Show>
                    }
                  >
                    <Sparkles size={11} />
                  </Show>
                  <span>{meta().label}</span>
                </span>
              )}
            </Show>
          </div>
          <button type="button" class="modal-close" onClick={handleDismiss} title="Zamknij">
            <X size={18} />
          </button>
        </div>

        <div class="modal-body">
          <Show when={props.task.nvt_source_id}>
            <div class="task-modal-source-bar">
              <span class="task-modal-source-info">
                <FileText size={13} />
                <span>Zadanie powiązane z dokumentem NovumText (.nvt)</span>
              </span>
              <button
                type="button"
                class="btn btn-secondary task-modal-open-note-btn"
                onClick={handleOpenSourceNote}
                disabled={!props.onOpenNote}
                title="Przejdź do źródłowej notatki w widoku Notatek"
              >
                <ExternalLink size={12} />
                <span>Otwórz źródłową notatkę</span>
              </button>
            </div>
          </Show>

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
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 6px;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <label style="margin-bottom: 0;">Opis</label>
                <div class="task-desc-mode-toggle" role="tablist" aria-label="Tryb opisu">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={descMode() === 'preview'}
                    classList={{
                      'task-desc-mode-btn': true,
                      'is-active': descMode() === 'preview',
                    }}
                    onClick={() => setDescMode('preview')}
                  >
                    <Eye size={12} />
                    <span>Podgląd</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={descMode() === 'edit'}
                    classList={{
                      'task-desc-mode-btn': true,
                      'is-active': descMode() === 'edit',
                    }}
                    onClick={() => setDescMode('edit')}
                  >
                    <Pencil size={12} />
                    <span>Edycja</span>
                  </button>
                </div>
                <Show when={checklistStats().total > 0}>
                  <span
                    class="task-checklist-progress"
                    title="Postęp listy zadań w opisie"
                  >
                    {checklistStats().done}/{checklistStats().total}
                  </span>
                </Show>
                <Show when={checklistSaveStatus() !== 'idle'}>
                  <span
                    role="status"
                    aria-live="polite"
                    style={{
                      display: 'inline-flex',
                      'align-items': 'center',
                      gap: '4px',
                      'font-size': '11px',
                      'font-weight': '500',
                      color:
                        checklistSaveStatus() === 'error'
                          ? 'var(--error)'
                          : checklistSaveStatus() === 'saved'
                            ? 'var(--success)'
                            : 'var(--text-muted)',
                    }}
                    title={
                      checklistSaveStatus() === 'error'
                        ? (checklistSaveError() ?? 'Nie udało się zapisać zmian listy zadań')
                        : undefined
                    }
                  >
                    <Show when={checklistSaveStatus() === 'pending' || checklistSaveStatus() === 'saving'}>
                      <Loader2 size={11} style={{ animation: 'spin-slow 0.9s linear infinite' }} />
                      <span>Zapisywanie…</span>
                    </Show>
                    <Show when={checklistSaveStatus() === 'saved'}>
                      <Check size={11} />
                      <span>Zapisano</span>
                    </Show>
                    <Show when={checklistSaveStatus() === 'error'}>
                      <AlertCircle size={11} />
                      <span>Błąd zapisu</span>
                    </Show>
                  </span>
                </Show>
              </div>
              <button
                type="button"
                class="btn btn-secondary"
                style="padding: 3px 8px; font-size: 12px; display: inline-flex; align-items: center; gap: 5px;"
                disabled={isGeneratingAi()}
                onClick={handleGenerateSubtasks}
              >
                <Bot size={13} />
                <span>{isGeneratingAi() ? 'Generowanie...' : 'Rozbij na podzadania (AI)'}</span>
              </button>
            </div>
            <Show
              when={descMode() === 'preview'}
              fallback={
                <textarea
                  class="form-control"
                  rows={5}
                  value={description()}
                  onInput={(e) => {
                    if (checklistAutosave.hasPending()) {
                      checklistAutosave.cancel();
                    }
                    setDescription(e.currentTarget.value);
                  }}
                  placeholder="Dodaj szczegółowy opis..."
                />
              }
            >
              <div class="task-desc-preview">
                <Show
                  when={description().trim().length > 0}
                  fallback={
                    <div
                      class="task-desc-preview-empty"
                      onClick={() => setDescMode('edit')}
                    >
                      Brak opisu. Kliknij, aby dodać treść w trybie edycji.
                    </div>
                  }
                >
                  <For each={parsedLines()}>
                    {(line) => {
                      if (line.kind === 'checklist') {
                        return (
                          <label
                            classList={{
                              'task-preview-checklist-item': true,
                              'is-checked': line.checked,
                            }}
                          >
                            <input
                              type="checkbox"
                              class="task-preview-checkbox-input"
                              checked={line.checked}
                              onChange={() => handleToggleChecklist(line.lineIndex)}
                            />
                            <span class="task-preview-checkbox-box">
                              <Show when={line.checked}>
                                <Check size={11} strokeWidth={3} />
                              </Show>
                            </span>
                            <span class="task-preview-checklist-text">
                              {renderInlineContent(line.text)}
                            </span>
                          </label>
                        );
                      }
                      if (line.kind === 'heading') {
                        return (
                          <div class={`task-preview-heading task-preview-heading--h${line.level}`}>
                            {renderInlineContent(line.text)}
                          </div>
                        );
                      }
                      if (line.kind === 'bullet') {
                        return (
                          <div class="task-preview-bullet">
                            <span class="task-preview-bullet-dot">•</span>
                            <span>{renderInlineContent(line.text)}</span>
                          </div>
                        );
                      }
                      if (line.kind === 'empty') {
                        return <div class="task-preview-spacer" />;
                      }
                      return (
                        <div class="task-preview-line">
                          {renderInlineContent(line.text)}
                        </div>
                      );
                    }}
                  </For>
                </Show>
              </div>
            </Show>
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
                      {s.name} {s.is_active ? '(Aktywny)' : ''}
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

          <div class="task-relations-section">
            <div class="task-relations-header">
              <span class="task-relations-title">
                <GitBranch size={13} />
                Podzadania i blokery
              </span>
              <Show when={relations()?.summary}>
                {(sum) => (
                  <div class="task-relations-summary">
                    <span class="task-relation-badge">
                      <GitBranch size={10} />
                      <span>{sum().subtasks_done}/{sum().subtasks_total}</span>
                    </span>
                    <Show when={sum().open_blockers > 0}>
                      <span class="task-relation-badge is-blocked">
                        <Lock size={10} />
                        <span>{sum().open_blockers} blokerów</span>
                      </span>
                    </Show>
                  </div>
                )}
              </Show>
            </div>

            <div class="task-relations-add-row">
              <select
                class="form-control"
                style="max-width: 145px; font-size: 12px; padding: 5px 8px;"
                value={newRelType()}
                onChange={(e) => setNewRelType(e.currentTarget.value as TaskRelationType)}
              >
                <option value="subtask">Podzadanie</option>
                <option value="blocked_by">Zablokowane przez</option>
              </select>
              <select
                class="form-control"
                style="flex: 1; font-size: 12px; padding: 5px 8px;"
                value={newRelTargetId()}
                onChange={(e) => setNewRelTargetId(e.currentTarget.value)}
              >
                <option value="">-- Wybierz zadanie z projektu --</option>
                <For each={projectTasks()}>
                  {(t) => (
                    <option value={t.id}>
                      #{t.short_id || t.id.slice(0, 4)} {t.title}
                    </option>
                  )}
                </For>
              </select>
              <button
                type="button"
                class="btn btn-secondary"
                style="padding: 5px 10px; font-size: 12px; display: inline-flex; align-items: center; gap: 4px;"
                onClick={handleAddRelation}
                disabled={!newRelTargetId() || isUpdatingRelation()}
              >
                <Plus size={12} />
                <span>Dodaj</span>
              </button>
            </div>

            <Show when={(relations()?.subtasks?.length ?? 0) > 0}>
              <div class="task-relations-group">
                <div class="task-relations-group-label">Podzadania</div>
                <For each={relations()!.subtasks}>
                  {(rel) => (
                    <div class="task-relation-row" classList={{ 'is-done': rel.related_is_done }}>
                      <span class="task-relation-row-id">#{rel.related_short_id || rel.related_task_id.slice(0, 4)}</span>
                      <span class="task-relation-row-title">{rel.related_title}</span>
                      <Show when={rel.related_is_done}>
                        <Check size={12} color="var(--success)" />
                      </Show>
                      <button
                        type="button"
                        class="task-relation-remove-btn"
                        title="Usuń podzadanie"
                        onClick={() => handleRemoveRelation(rel)}
                        disabled={isUpdatingRelation()}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  )}
                </For>
              </div>
            </Show>

            <Show when={(relations()?.blockers?.length ?? 0) > 0}>
              <div class="task-relations-group">
                <div class="task-relations-group-label">Blokery (zablokowane przez)</div>
                <For each={relations()!.blockers}>
                  {(rel) => (
                    <div class="task-relation-row" classList={{ 'is-done': rel.related_is_done, 'is-blocker': !rel.related_is_done }}>
                      <Lock size={11} color={rel.related_is_done ? 'var(--success)' : 'var(--error)'} />
                      <span class="task-relation-row-id">#{rel.related_short_id || rel.related_task_id.slice(0, 4)}</span>
                      <span class="task-relation-row-title">{rel.related_title}</span>
                      <Show when={rel.related_is_done}>
                        <Check size={12} color="var(--success)" />
                      </Show>
                      <button
                        type="button"
                        class="task-relation-remove-btn"
                        title="Usuń bloker"
                        onClick={() => handleRemoveRelation(rel)}
                        disabled={isUpdatingRelation()}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </div>
        </div>
        
        <div class="modal-footer">
          <button class="btn btn-secondary" onClick={handleCancel}>Anuluj</button>
          <button class="btn btn-primary" onClick={handleSave} disabled={isSaving() || !title().trim()}>
            {isSaving() ? 'Zapisywanie...' : 'Zapisz Zmiany'}
          </button>
        </div>
      </div>
    </div>
  );
};

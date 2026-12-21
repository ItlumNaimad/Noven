import { type Component, For, Show, createMemo, createSignal } from 'solid-js';
import AlertCircle from 'lucide-solid/icons/circle-alert';
import AlertTriangle from 'lucide-solid/icons/triangle-alert';
import FileCode from 'lucide-solid/icons/file-code';
import GitCompare from 'lucide-solid/icons/git-compare';
import Info from 'lucide-solid/icons/info';
import { editorStore } from '../stores/editorStore';
import { ideStore } from '../stores/ideStore';
import type { LspDiagnostic, ProblemsSeverityFilter } from '../types/ide';

export interface ProblemsPanelProps {
  onJump?: (filePath: string, line: number, col: number) => void;
  diagnostics?: LspDiagnostic[];
}

function normalizeSeverityBucket(severity: LspDiagnostic['severity']): 'error' | 'warning' | 'info' {
  if (severity === 'error') return 'error';
  if (severity === 'warning') return 'warning';
  return 'info';
}

export const ProblemsPanel: Component<ProblemsPanelProps> = (props) => {
  const [filter, setFilter] = createSignal<ProblemsSeverityFilter>('all');

  const allDiagnostics = createMemo(() => props.diagnostics ?? ideStore.diagnostics());
  const conflicts = createMemo(() => ideStore.conflicts());
  const todos = createMemo(() => ideStore.todoItems());

  const counts = createMemo(() => {
    let error = conflicts().length;
    let warning = 0;
    let info = todos().length;
    for (const d of allDiagnostics()) {
      const bucket = normalizeSeverityBucket(d.severity);
      if (bucket === 'error') error += 1;
      else if (bucket === 'warning') warning += 1;
      else info += 1;
    }
    return {
      all: error + warning + info,
      error,
      warning,
      info,
    };
  });

  const filteredDiagnostics = createMemo(() => {
    const active = filter();
    if (active === 'all') return allDiagnostics();
    return allDiagnostics().filter((d) => normalizeSeverityBucket(d.severity) === active);
  });

  const showConflicts = createMemo(() => {
    const active = filter();
    return (active === 'all' || active === 'error') && conflicts().length > 0;
  });

  const showTodos = createMemo(() => {
    const active = filter();
    return (active === 'all' || active === 'info') && todos().length > 0;
  });

  const hasVisibleRows = createMemo(
    () => filteredDiagnostics().length > 0 || showConflicts() || showTodos()
  );

  const handleJump = (filePath: string, line: number, col: number) => {
    if (props.onJump) {
      props.onJump(filePath, line, col);
      return;
    }
    void editorStore.jumpToLine(filePath, line, col);
  };

  return (
    <div class="bottom-pane problems-panel-root" data-testid="problems-panel">
      <div class="problems-filter-bar" role="group" aria-label="Filter problems by severity">
        <button
          type="button"
          class="problems-filter-btn"
          classList={{ 'is-active': filter() === 'all' }}
          data-testid="problems-filter-all"
          onClick={() => setFilter('all')}
        >
          All ({counts().all})
        </button>
        <button
          type="button"
          class="problems-filter-btn problems-filter-btn--error"
          classList={{ 'is-active': filter() === 'error' }}
          data-testid="problems-filter-error"
          onClick={() => setFilter('error')}
        >
          <AlertCircle size={11} />
          <span>Error ({counts().error})</span>
        </button>
        <button
          type="button"
          class="problems-filter-btn problems-filter-btn--warning"
          classList={{ 'is-active': filter() === 'warning' }}
          data-testid="problems-filter-warning"
          onClick={() => setFilter('warning')}
        >
          <AlertTriangle size={11} />
          <span>Warning ({counts().warning})</span>
        </button>
        <button
          type="button"
          class="problems-filter-btn problems-filter-btn--info"
          classList={{ 'is-active': filter() === 'info' }}
          data-testid="problems-filter-info"
          onClick={() => setFilter('info')}
        >
          <Info size={11} />
          <span>Info ({counts().info})</span>
        </button>
      </div>

      <div class="problems-list-scroll">
        <Show
          when={hasVisibleRows()}
          fallback={
            <div class="bottom-empty">
              {counts().all === 0
                ? 'No diagnostics, TODO(@noven) items, or sync conflicts in this workspace.'
                : `No ${filter()} problems matching current filter.`}
            </div>
          }
        >
          <Show when={showConflicts()}>
            <For each={conflicts()}>
              {(conflict) => (
                <button
                  type="button"
                  class="problem-row problem-row--conflict"
                  data-testid={`problem-conflict-${conflict.conflict_id}`}
                  onClick={() => editorStore.openConflictTab(conflict)}
                >
                  <GitCompare size={13} />
                  <span class="problem-severity-badge problem-severity-badge--error">conflict</span>
                  <span class="problem-title">
                    Sync Conflict: {conflict.resource_path ?? conflict.endpoint}
                  </span>
                  <span class="problem-meta">Open IDE-05 3-Way Diff</span>
                </button>
              )}
            </For>
          </Show>

          <For each={filteredDiagnostics()}>
            {(diag) => {
              const bucket = normalizeSeverityBucket(diag.severity);
              return (
                <button
                  type="button"
                  class={`problem-row problem-row--${bucket}`}
                  data-testid="problem-diagnostic-row"
                  data-severity={diag.severity}
                  onClick={() => handleJump(diag.file_path, diag.line, diag.col)}
                >
                  <Show when={bucket === 'error'}>
                    <AlertCircle size={13} />
                  </Show>
                  <Show when={bucket === 'warning'}>
                    <AlertTriangle size={13} />
                  </Show>
                  <Show when={bucket === 'info'}>
                    <Info size={13} />
                  </Show>
                  <span class={`problem-severity-badge problem-severity-badge--${bucket}`}>
                    {diag.severity}
                  </span>
                  <span class="problem-title" title={diag.message}>
                    {diag.message}
                  </span>
                  <span class="problem-meta">
                    {diag.source ? `${diag.source}${diag.code ? `(${diag.code})` : ''} • ` : ''}
                    {diag.file_path}:{diag.line}:{diag.col}
                  </span>
                </button>
              );
            }}
          </For>

          <Show when={showTodos()}>
            <For each={todos()}>
              {(todo) => (
                <button
                  type="button"
                  class="problem-row"
                  data-testid="problem-todo-row"
                  onClick={() => {
                    if (todo.task_id) {
                      ideStore.setSelectedAtomId(todo.task_id);
                      ideStore.setShowContextHud(true);
                    }
                    handleJump(todo.file_path, todo.line, 1);
                  }}
                >
                  <FileCode size={13} />
                  <span class="problem-severity-badge problem-severity-badge--info">todo</span>
                  <span class="problem-title">{todo.title}</span>
                  <span class="problem-meta">
                    {todo.rel_path ?? todo.file_path}:{todo.line}
                    {todo.task_id ? ` • #${todo.task_id}` : ''}
                  </span>
                </button>
              )}
            </For>
          </Show>
        </Show>
      </div>
    </div>
  );
};

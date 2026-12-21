import { StateEffect, StateField, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';

export interface TodoCodeLensMatch {
  line: number;
  from: number;
  to: number;
  taskId: string | null;
  title: string;
  rawLine: string;
}

export interface TodoCodeLensTaskInfo {
  columnName?: string;
  title?: string;
  status?: string;
}

export interface TodoCodeLensOptions {
  resolveTask?: (id: string) => TodoCodeLensTaskInfo | undefined;
  onOpenInHud?: (match: TodoCodeLensMatch) => void;
}

export const refreshNovenCodeLensEffect = StateEffect.define<void>();

const TODO_NOVEN_REGEX = /(?:\/\/|#)\s*TODO\(@noven([^)]*)\)\s*:?\s*(.*)$/i;

export function parseTodoNovenLine(
  lineText: string,
  lineNumber: number,
  from: number,
  to: number
): TodoCodeLensMatch | null {
  const m = lineText.match(TODO_NOVEN_REGEX);
  if (!m) return null;

  const args = (m[1] ?? '').trim();
  let rest = (m[2] ?? '').trim();
  let taskId: string | null = null;

  if (args) {
    const idAttr = args.match(/(?:^|[\s,])id\s*=\s*["']?([A-Za-z0-9._-]+)["']?/i);
    if (idAttr) {
      taskId = idAttr[1];
    } else if (/^#?[A-Za-z0-9._-]+$/.test(args)) {
      taskId = args.replace(/^#/, '');
    }
  }

  if (!taskId && rest) {
    const trailingId = rest.match(/^id\s*=\s*["']?([A-Za-z0-9._-]+)["']?\s*:?\s*(.*)$/i);
    if (trailingId) {
      taskId = trailingId[1];
      rest = trailingId[2].trim();
    }
  }

  const title = rest || (taskId ? `Atom #${taskId}` : 'TODO(@noven)');

  return {
    line: lineNumber,
    from,
    to,
    taskId,
    title,
    rawLine: lineText,
  };
}

export function scanNovenTodoMatches(state: EditorState): TodoCodeLensMatch[] {
  const matches: TodoCodeLensMatch[] = [];
  for (let lineNo = 1; lineNo <= state.doc.lines; lineNo++) {
    const line = state.doc.line(lineNo);
    const parsed = parseTodoNovenLine(line.text, lineNo, line.from, line.to);
    if (parsed) {
      matches.push(parsed);
    }
  }
  return matches;
}

class TodoCodeLensWidget extends WidgetType {
  readonly match: TodoCodeLensMatch;
  readonly statusLabel: string;
  readonly resolvedTitle: string | undefined;
  readonly onOpenInHud?: (match: TodoCodeLensMatch) => void;

  constructor(
    match: TodoCodeLensMatch,
    statusLabel: string,
    resolvedTitle: string | undefined,
    onOpenInHud?: (match: TodoCodeLensMatch) => void
  ) {
    super();
    this.match = match;
    this.statusLabel = statusLabel;
    this.resolvedTitle = resolvedTitle;
    this.onOpenInHud = onOpenInHud;
  }

  override eq(other: TodoCodeLensWidget): boolean {
    return (
      this.match.line === other.match.line &&
      this.match.taskId === other.match.taskId &&
      this.match.title === other.match.title &&
      this.statusLabel === other.statusLabel &&
      this.resolvedTitle === other.resolvedTitle
    );
  }

  override toDOM(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-noven-codelens';
    wrap.setAttribute('data-noven-codelens', 'true');
    if (this.match.taskId) {
      wrap.setAttribute('data-task-id', this.match.taskId);
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cm-noven-codelens-btn';
    const idLabel = this.match.taskId ? `Atom #${this.match.taskId}` : 'Atom (unlinked)';
    btn.textContent = `${idLabel} • ${this.statusLabel} • Open in HUD`;
    btn.title = this.resolvedTitle
      ? `${this.resolvedTitle} — Open in Noven Context HUD`
      : `${this.match.title} — Open in Noven Context HUD`;

    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onOpenInHud?.(this.match);
    });

    wrap.appendChild(btn);
    return wrap;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function buildTodoCodeLensDecorations(
  state: EditorState,
  options: TodoCodeLensOptions
): DecorationSet {
  const matches = scanNovenTodoMatches(state);
  const ranges: Range<Decoration>[] = [];

  for (const match of matches) {
    const resolved = match.taskId ? options.resolveTask?.(match.taskId) : undefined;
    const statusLabel =
      resolved?.columnName || resolved?.status || (match.taskId ? 'Linked' : 'Unlinked');

    ranges.push(
      Decoration.widget({
        widget: new TodoCodeLensWidget(match, statusLabel, resolved?.title, options.onOpenInHud),
        block: true,
        side: -1,
      }).range(match.from)
    );
  }

  return Decoration.set(ranges, true);
}

export function createNovenTodoCodeLensExtension(options: TodoCodeLensOptions = {}): Extension {
  const field = StateField.define<DecorationSet>({
    create(state) {
      return buildTodoCodeLensDecorations(state, options);
    },
    update(decorations, tr) {
      if (
        tr.docChanged ||
        tr.effects.some((effect) => effect.is(refreshNovenCodeLensEffect))
      ) {
        return buildTodoCodeLensDecorations(tr.state, options);
      }
      return decorations;
    },
    provide: (f) => EditorView.decorations.from(f),
  });

  return field;
}

import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  GutterMarker,
  gutter,
} from '@codemirror/view';

export type EditorDiagnosticSeverity = 'error' | 'warning' | 'info' | 'hint';

export interface EditorDiagnostic {
  /** 1-based start line number. */
  line: number;
  /** 1-based start column number. */
  col: number;
  /** 1-based end line number (optional). */
  endLine?: number;
  /** 1-based end column number (optional). */
  endCol?: number;
  severity: EditorDiagnosticSeverity;
  message: string;
  source?: string;
  code?: string | number | null;
}

export interface DiagnosticSeverityCounts {
  error: number;
  warning: number;
  info: number;
  hint: number;
}

export const setEditorDiagnosticsEffect = StateEffect.define<EditorDiagnostic[]>();

const SEVERITY_RANK: Record<EditorDiagnosticSeverity, number> = {
  error: 4,
  warning: 3,
  info: 2,
  hint: 1,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function diagnosticToOffsets(
  state: EditorState,
  diag: EditorDiagnostic
): { from: number; to: number; lineFrom: number } | null {
  if (state.doc.lines === 0) return null;

  const startLineNo = clamp(diag.line || 1, 1, state.doc.lines);
  const startLine = state.doc.line(startLineNo);
  const startColOffset = clamp((diag.col || 1) - 1, 0, startLine.length);
  const from = startLine.from + startColOffset;

  const endLineNo = clamp(diag.endLine ?? startLineNo, startLineNo, state.doc.lines);
  const endLine = state.doc.line(endLineNo);
  const rawEndCol = diag.endCol !== undefined ? diag.endCol - 1 : startColOffset + 1;
  const endColOffset = clamp(rawEndCol, 0, endLine.length);
  let to = endLine.from + endColOffset;

  if (to <= from) {
    if (startLine.to > from) {
      to = startLine.to;
    } else if (from < state.doc.length) {
      to = from + 1;
    } else {
      to = from;
    }
  }

  return { from, to, lineFrom: startLine.from };
}

class DiagnosticGutterMarker extends GutterMarker {
  readonly severity: EditorDiagnosticSeverity;
  readonly tooltip: string;

  constructor(severity: EditorDiagnosticSeverity, tooltip: string) {
    super();
    this.severity = severity;
    this.tooltip = tooltip;
  }

  override eq(other: DiagnosticGutterMarker): boolean {
    return this.severity === other.severity && this.tooltip === other.tooltip;
  }

  override toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = `cm-noven-diag-gutter cm-noven-diag-gutter--${this.severity}`;
    el.setAttribute('data-diagnostic-severity', this.severity);
    el.title = this.tooltip;
    el.textContent =
      this.severity === 'error' ? '●' : this.severity === 'warning' ? '▲' : '•';
    return el;
  }
}

interface DiagnosticsFieldState {
  diagnostics: EditorDiagnostic[];
  decorations: DecorationSet;
  gutterByLineFrom: Map<number, DiagnosticGutterMarker>;
}

function buildDiagnosticsState(
  state: EditorState,
  diagnostics: EditorDiagnostic[]
): DiagnosticsFieldState {
  const ranges: Range<Decoration>[] = [];
  const lineSummary = new Map<
    number,
    { severity: EditorDiagnosticSeverity; messages: string[] }
  >();

  for (const diag of diagnostics) {
    const mapped = diagnosticToOffsets(state, diag);
    if (!mapped) continue;

    const title = [diag.source ? `[${diag.source}]` : '', diag.message]
      .filter(Boolean)
      .join(' ');

    if (mapped.to > mapped.from) {
      ranges.push(
        Decoration.mark({
          class: `cm-noven-diag cm-noven-diag--${diag.severity}`,
          attributes: {
            'data-diagnostic-severity': diag.severity,
            title,
          },
        }).range(mapped.from, mapped.to)
      );
    } else {
      ranges.push(
        Decoration.line({
          class: `cm-noven-diag-line cm-noven-diag-line--${diag.severity}`,
          attributes: {
            'data-diagnostic-severity': diag.severity,
            title,
          },
        }).range(mapped.lineFrom)
      );
    }

    const existing = lineSummary.get(mapped.lineFrom);
    if (!existing) {
      lineSummary.set(mapped.lineFrom, {
        severity: diag.severity,
        messages: [title],
      });
    } else {
      if (SEVERITY_RANK[diag.severity] > SEVERITY_RANK[existing.severity]) {
        existing.severity = diag.severity;
      }
      existing.messages.push(title);
    }
  }

  const gutterByLineFrom = new Map<number, DiagnosticGutterMarker>();
  for (const [lineFrom, summary] of lineSummary.entries()) {
    gutterByLineFrom.set(
      lineFrom,
      new DiagnosticGutterMarker(summary.severity, summary.messages.join('\n'))
    );
  }

  return {
    diagnostics,
    decorations: Decoration.set(ranges, true),
    gutterByLineFrom,
  };
}

export function countDiagnosticsBySeverity(
  diagnostics: EditorDiagnostic[]
): DiagnosticSeverityCounts {
  const counts: DiagnosticSeverityCounts = {
    error: 0,
    warning: 0,
    info: 0,
    hint: 0,
  };
  for (const diag of diagnostics) {
    counts[diag.severity] += 1;
  }
  return counts;
}

export function updateEditorDiagnostics(
  view: EditorView,
  diagnostics: EditorDiagnostic[]
): void {
  view.dispatch({
    effects: setEditorDiagnosticsEffect.of(diagnostics),
  });
}

export function createNovenDiagnosticsExtension(
  initialDiagnostics: EditorDiagnostic[] = []
): Extension {
  const field = StateField.define<DiagnosticsFieldState>({
    create(state) {
      return buildDiagnosticsState(state, initialDiagnostics);
    },
    update(current, tr) {
      for (const effect of tr.effects) {
        if (effect.is(setEditorDiagnosticsEffect)) {
          return buildDiagnosticsState(tr.state, effect.value);
        }
      }
      if (tr.docChanged) {
        return buildDiagnosticsState(tr.state, current.diagnostics);
      }
      return current;
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.decorations),
  });

  const diagGutter = gutter({
    class: 'cm-noven-diag-gutters',
    lineMarker(view, line) {
      return view.state.field(field).gutterByLineFrom.get(line.from) ?? null;
    },
    initialSpacer: () => new DiagnosticGutterMarker('hint', ''),
  });

  return [field, diagGutter];
}

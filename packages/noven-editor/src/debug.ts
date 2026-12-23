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

export interface EditorBreakpoint {
  /** 1-based line number. */
  line: number;
  verified?: boolean;
  condition?: string;
}

export interface NovenDebugExtensionOptions {
  initialBreakpoints?: EditorBreakpoint[];
  initialDebugLine?: number | null;
  onToggleBreakpoint?: (line: number) => void;
}

export const setEditorBreakpointsEffect = StateEffect.define<EditorBreakpoint[]>();
export const setEditorDebugLineEffect = StateEffect.define<number | null>();

function clampLine(state: EditorState, line: number): number | null {
  if (state.doc.lines === 0) return null;
  const parsed = Number.isFinite(line) ? Math.floor(line) : 1;
  return Math.max(1, Math.min(state.doc.lines, parsed));
}

class BreakpointGutterMarker extends GutterMarker {
  readonly verified: boolean;
  readonly condition?: string;
  readonly isSpacer: boolean;

  constructor(verified = true, condition?: string, isSpacer = false) {
    super();
    this.verified = verified;
    this.condition = condition;
    this.isSpacer = isSpacer;
  }

  override eq(other: BreakpointGutterMarker): boolean {
    return (
      this.verified === other.verified &&
      this.condition === other.condition &&
      this.isSpacer === other.isSpacer
    );
  }

  override toDOM(): HTMLElement {
    const el = document.createElement('span');
    if (this.isSpacer) {
      el.className = 'cm-noven-bp-spacer';
      el.setAttribute('aria-hidden', 'true');
      el.textContent = '●';
      return el;
    }
    el.className = this.verified
      ? 'cm-noven-bp-marker cm-noven-bp-marker--verified'
      : 'cm-noven-bp-marker cm-noven-bp-marker--unverified';
    el.setAttribute('data-breakpoint-verified', String(this.verified));
    el.title = this.condition ? `Breakpoint (${this.condition})` : 'Breakpoint';
    el.textContent = this.verified ? '●' : '○';
    return el;
  }
}

interface DebugFieldState {
  breakpoints: EditorBreakpoint[];
  debugLine: number | null;
  decorations: DecorationSet;
  breakpointsByLineFrom: Map<number, BreakpointGutterMarker>;
}

function buildDebugState(
  state: EditorState,
  breakpoints: EditorBreakpoint[],
  debugLine: number | null
): DebugFieldState {
  const breakpointsByLineFrom = new Map<number, BreakpointGutterMarker>();

  for (const bp of breakpoints) {
    const clamped = clampLine(state, bp.line);
    if (clamped === null) continue;
    const lineInfo = state.doc.line(clamped);
    breakpointsByLineFrom.set(
      lineInfo.from,
      new BreakpointGutterMarker(bp.verified !== false, bp.condition)
    );
  }

  const ranges: Range<Decoration>[] = [];
  if (debugLine !== null && debugLine > 0) {
    const clamped = clampLine(state, debugLine);
    if (clamped !== null) {
      const lineInfo = state.doc.line(clamped);
      ranges.push(
        Decoration.line({
          class: 'cm-noven-debug-active-line',
          attributes: {
            'data-debug-active-line': String(clamped),
          },
        }).range(lineInfo.from)
      );
    }
  }

  return {
    breakpoints,
    debugLine,
    decorations: Decoration.set(ranges, true),
    breakpointsByLineFrom,
  };
}

export function toggleBreakpointLine(lines: number[], line: number): number[] {
  const target = Math.floor(line);
  if (!Number.isFinite(target) || target <= 0) return [...lines];
  const exists = lines.includes(target);
  const next = exists ? lines.filter((l) => l !== target) : [...lines, target];
  return next.sort((a, b) => a - b);
}

export function updateEditorBreakpoints(
  view: EditorView,
  breakpoints: EditorBreakpoint[]
): void {
  view.dispatch({
    effects: setEditorBreakpointsEffect.of(breakpoints),
  });
}

export function updateEditorDebugLine(view: EditorView, line: number | null): void {
  view.dispatch({
    effects: setEditorDebugLineEffect.of(line),
  });
}

export function createNovenDebugExtension(
  options: NovenDebugExtensionOptions = {}
): Extension {
  const initialBps = options.initialBreakpoints ?? [];
  const initialLine = options.initialDebugLine ?? null;
  const onToggle = options.onToggleBreakpoint;

  const field = StateField.define<DebugFieldState>({
    create(state) {
      return buildDebugState(state, initialBps, initialLine);
    },
    update(current, tr) {
      let nextBps = current.breakpoints;
      let nextLine = current.debugLine;
      let changed = tr.docChanged;

      for (const effect of tr.effects) {
        if (effect.is(setEditorBreakpointsEffect)) {
          nextBps = effect.value;
          changed = true;
        } else if (effect.is(setEditorDebugLineEffect)) {
          nextLine = effect.value;
          changed = true;
        }
      }

      if (changed) {
        return buildDebugState(tr.state, nextBps, nextLine);
      }
      return current;
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.decorations),
  });

  const bpGutter = gutter({
    class: 'cm-noven-bp-gutters',
    lineMarker(view, line) {
      return view.state.field(field).breakpointsByLineFrom.get(line.from) ?? null;
    },
    lineMarkerChange(update) {
      return update.transactions.some((tr) =>
        tr.effects.some((effect) => effect.is(setEditorBreakpointsEffect))
      );
    },
    initialSpacer: () => new BreakpointGutterMarker(true, undefined, true),
    domEventHandlers: {
      mousedown(view, line) {
        if (!onToggle) return false;
        const lineNo = view.state.doc.lineAt(line.from).number;
        onToggle(lineNo);
        return true;
      },
    },
  });

  return [field, bpGutter];
}

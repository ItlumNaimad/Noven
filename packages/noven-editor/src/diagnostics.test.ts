import { describe, it, expect, beforeAll } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent } from 'solid-js';
import type { EditorView } from '@codemirror/view';
import {
  NovenEditor,
  countDiagnosticsBySeverity,
  createNovenDiagnosticsExtension,
  updateEditorDiagnostics,
  type EditorDiagnostic,
} from './index.ts';

beforeAll(() => {
  if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
    Range.prototype.getClientRects = (() => ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: function* () {},
    })) as unknown as () => DOMRectList;
  }
  if (typeof Range !== 'undefined' && !Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () =>
      ({
        top: 0,
        left: 0,
        bottom: 0,
        right: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
  }
});

describe('@noven/editor diagnostics extension', () => {
  it('renders error/warning/info underlines and gutter markers, updates dynamically, and clamps out-of-range coordinates', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    let view: EditorView | undefined;

    const initial: EditorDiagnostic[] = [
      {
        line: 2,
        col: 3,
        endLine: 2,
        endCol: 14,
        severity: 'error',
        message: 'Undefined symbol sonar_pulse',
        source: 'godot',
      },
      {
        line: 2,
        col: 1,
        endLine: 2,
        endCol: 5,
        severity: 'warning',
        message: 'Deprecated call',
        source: 'godot',
      },
      {
        line: 3,
        col: 1,
        endLine: 3,
        endCol: 8,
        severity: 'info',
        message: 'Consider static typing',
        source: 'gdscript',
      },
    ];

    expect(countDiagnosticsBySeverity(initial)).toEqual({
      error: 1,
      warning: 1,
      info: 1,
      hint: 0,
    });

    const dispose = render(
      () =>
        createComponent(NovenEditor, {
          value: 'extends Node\n  sonar_pulse()\nvar x = 1',
          format: 'gdscript',
          extraExtensions: createNovenDiagnosticsExtension(initial),
          onViewReady: (v: EditorView) => {
            view = v;
          },
        }),
      container
    );

    expect(view).toBeDefined();
    expect(container.querySelectorAll('.cm-noven-diag--error').length).toBeGreaterThanOrEqual(1);
    // Warning (col 1..5) overlaps error (col 3..14), so CM6 splits it across 2 spans.
    expect(container.querySelectorAll('.cm-noven-diag--warning').length).toBe(2);
    expect(container.querySelectorAll('.cm-noven-diag--info').length).toBe(1);

    // Line 2 has both error and warning -> gutter marker escalates to error
    const gutterMarkers = container.querySelectorAll('.cm-noven-diag-gutter');
    expect(gutterMarkers.length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('.cm-noven-diag-gutter--error')).not.toBeNull();
    expect(container.querySelector('.cm-noven-diag-gutter--info')).not.toBeNull();

    // Update with out-of-range line/col -> must clamp safely without throwing
    updateEditorDiagnostics(view!, [
      {
        line: 999,
        col: 999,
        endLine: 1200,
        endCol: 50,
        severity: 'warning',
        message: 'Clamped warning',
      },
    ]);
    expect(container.querySelectorAll('.cm-noven-diag--error').length).toBe(0);
    expect(container.querySelectorAll('.cm-noven-diag--warning, .cm-noven-diag-line--warning').length).toBe(1);

    // Clear all diagnostics
    updateEditorDiagnostics(view!, []);
    expect(container.querySelectorAll('.cm-noven-diag').length).toBe(0);
    expect(container.querySelectorAll('.cm-noven-diag-line').length).toBe(0);

    dispose();
    container.remove();
  });
});

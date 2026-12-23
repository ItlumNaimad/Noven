import { describe, it, expect, beforeAll, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent } from 'solid-js';
import type { EditorView } from '@codemirror/view';
import {
  NovenEditor,
  createNovenDebugExtension,
  toggleBreakpointLine,
  updateEditorBreakpoints,
  updateEditorDebugLine,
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

describe('@noven/editor debug extension', () => {
  it('toggles breakpoint lines cleanly in sorted order', () => {
    expect(toggleBreakpointLine([10, 2], 5)).toEqual([2, 5, 10]);
    expect(toggleBreakpointLine([2, 5, 10], 5)).toEqual([2, 10]);
    expect(toggleBreakpointLine([2], 0)).toEqual([2]);
  });

  it('renders breakpoint gutter markers and active execution line highlight and updates via effects', () => {
    const onToggleBreakpoint = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    let view: EditorView | undefined;

    const dispose = render(
      () =>
        createComponent(NovenEditor, {
          value: 'func _ready():\n  var hp = 100\n  print(hp)\n',
          format: 'gdscript',
          extraExtensions: createNovenDebugExtension({
            initialBreakpoints: [
              { line: 2, verified: true },
              { line: 3, verified: false, condition: 'hp < 50' },
            ],
            initialDebugLine: 2,
            onToggleBreakpoint,
          }),
          onViewReady: (v: EditorView) => {
            view = v;
          },
        }),
      container
    );

    expect(view).toBeDefined();
    expect(container.querySelectorAll('.cm-noven-bp-marker--verified').length).toBe(1);
    expect(container.querySelectorAll('.cm-noven-bp-marker--unverified').length).toBe(1);
    expect(container.querySelectorAll('.cm-noven-debug-active-line').length).toBe(1);
    expect(
      container
        .querySelector('.cm-noven-debug-active-line')
        ?.getAttribute('data-debug-active-line')
    ).toBe('2');

    // Out-of-bounds line clamps safely to last doc line
    updateEditorDebugLine(view!, 999);
    expect(
      container
        .querySelector('.cm-noven-debug-active-line')
        ?.getAttribute('data-debug-active-line')
    ).toBe('4');

    // Clear active debug line & breakpoints
    updateEditorDebugLine(view!, null);
    updateEditorBreakpoints(view!, []);
    expect(container.querySelectorAll('.cm-noven-debug-active-line').length).toBe(0);
    expect(container.querySelectorAll('.cm-noven-bp-marker').length).toBe(0);

    dispose();
    container.remove();
  });
});

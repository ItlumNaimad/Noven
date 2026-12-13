import { describe, it, expect, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent, createSignal } from 'solid-js';
import { EditorView } from '@codemirror/view';
import { undo } from '@codemirror/commands';
import {
  detectLiteFormat,
  getLanguageExtension,
  nvtLanguage,
  NovenEditor,
  type LiteFormat,
} from './index.ts';

describe('@noven/editor', () => {
  it('detects format from file extension and JSON content heuristics', () => {
    expect(detectLiteFormat('nvt')).toBe('nvt');
    expect(detectLiteFormat('.md')).toBe('md');
    expect(detectLiteFormat('markdown')).toBe('md');
    expect(detectLiteFormat('txt')).toBe('txt');
    expect(detectLiteFormat('json')).toBe('json');
    expect(detectLiteFormat(undefined, '{"schema_version": 1}')).toBe('json');
    expect(detectLiteFormat(undefined, '[1, 2, 3]')).toBe('json');
    expect(detectLiteFormat(undefined, '# Heading\n@task{abc}')).toBe('nvt');
  });

  it('tokenizes NovumText directives, bindings, callouts, and inline syntax', () => {
    expect(nvtLanguage.name).toBe('novumtext');
    const parser = nvtLanguage.parser;

    const sample = [
      '# Tytuł projektu',
      '+[ ] Zaimplementować @task{t-1} oraz @event{ev-2}',
      'kanban{group="core", limit=5}',
      'box{label="Info", border=#6366f1}',
      'Tekst *{pogrubiony} i _{kursywa} oraz [[Notatka]] i p{align=center}',
    ].join('\n');

    const tree = parser.parse(sample);
    expect(tree.length).toBe(sample.length);

    const tokenNames: string[] = [];
    tree.iterate({
      enter(node) {
        tokenNames.push(node.name);
      },
    });

    expect(tokenNames.length).toBeGreaterThan(5);
    expect(getLanguageExtension('nvt')).toBe(nvtLanguage);
    expect(getLanguageExtension('txt')).toEqual([]);
  });

  it('mounts NovenEditor in jsdom and reconfigures compartments without losing undo or cursor', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    let capturedView: EditorView | undefined;
    const onChange = vi.fn();

    const [docValue, setDocValue] = createSignal('Początkowy tekst');
    const [format, setFormat] = createSignal<LiteFormat>('nvt');
    const [readOnly, setReadOnly] = createSignal(false);
    const [wordWrap, setWordWrap] = createSignal(true);
    const [lineNumbers, setLineNumbers] = createSignal(true);
    const [fontSize, setFontSize] = createSignal(14);

    const dispose = render(
      () =>
        createComponent(NovenEditor, {
          get value() {
            return docValue();
          },
          onChange(next: string) {
            setDocValue(next);
            onChange(next);
          },
          get format() {
            return format();
          },
          get readOnly() {
            return readOnly();
          },
          get wordWrap() {
            return wordWrap();
          },
          get lineNumbers() {
            return lineNumbers();
          },
          get fontSize() {
            return fontSize();
          },
          onViewReady(v: EditorView) {
            capturedView = v;
          },
        }),
      container
    );

    expect(capturedView).toBeDefined();
    const view = capturedView!;
    expect(view.state.doc.toString()).toBe('Początkowy tekst');

    // Simulate user edit and move cursor
    view.dispatch({
      changes: { from: view.state.doc.length, insert: ' + edycja' },
      selection: { anchor: 5 },
    });
    expect(view.state.doc.toString()).toBe('Początkowy tekst + edycja');
    expect(onChange).toHaveBeenCalledWith('Początkowy tekst + edycja');

    // Reconfigure compartments dynamically
    setFormat('json');
    setReadOnly(true);
    setWordWrap(false);
    setLineNumbers(false);
    setFontSize(18);

    // Same EditorView instance remains, cursor & undo history preserved
    expect(view.state.selection.main.anchor).toBe(5);
    expect(view.state.readOnly).toBe(true);

    // Switch back to writable and run undo — undo history survived reconfiguration!
    setReadOnly(false);
    expect(view.state.readOnly).toBe(false);
    const undone = undo(view);
    expect(undone).toBe(true);
    expect(view.state.doc.toString()).toBe('Początkowy tekst');

    dispose();
    container.remove();
  });
});

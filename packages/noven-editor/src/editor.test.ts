import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render } from 'solid-js/web';
import { batch, createComponent, createSignal } from 'solid-js';
import { EditorView } from '@codemirror/view';
import { isolateHistory, undo } from '@codemirror/commands';
import {
  detectLiteFormat,
  detectEditorLanguage,
  getLanguageExtension,
  nvtLanguage,
  NovenEditor,
  createNovenTodoCodeLensExtension,
  createNovenEditorTheme,
  type LiteFormat,
  type NovenEditorSession,
  type TodoCodeLensMatch,
} from './index.ts';

beforeAll(() => {
  if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: function* () {},
    }) as unknown as DOMRectList;
  }
  if (typeof Range !== 'undefined' && !Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () =>
      ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  }
});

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

  it('rehydrates NovenEditorSession across unmount/remount preserving cursor, undo, and new onChange closure', () => {
    const sessions = new Map<string, NovenEditorSession>();
    const onChangeFirst = vi.fn();
    const onChangeSecond = vi.fn();

    // 1. Mount first instance (e.g. Lite mode)
    const c1 = document.createElement('div');
    document.body.appendChild(c1);
    let view1: EditorView | undefined;

    const dispose1 = render(
      () =>
        createComponent(NovenEditor, {
          value: 'Base content',
          sessionKey: 'tab-rehydrate',
          onChange: onChangeFirst,
          onSessionSave: (key: string, session: NovenEditorSession) => {
            sessions.set(key, session);
          },
          onViewReady: (v: EditorView) => {
            view1 = v;
          },
        }),
      c1
    );

    expect(view1).toBeDefined();
    view1!.dispatch({
      changes: { from: view1!.state.doc.length, insert: ' + lite edit' },
      selection: { anchor: 7 },
    });
    expect(onChangeFirst).toHaveBeenCalledWith('Base content + lite edit');

    // Unmount first instance -> saves session
    dispose1();
    c1.remove();
    const saved = sessions.get('tab-rehydrate');
    expect(saved).toBeDefined();
    expect(saved!.state.doc.toString()).toBe('Base content + lite edit');
    expect(saved!.state.selection.main.anchor).toBe(7);

    // 2. Mount second instance (e.g. Full IDE mode) with saved session & new onChange
    const c2 = document.createElement('div');
    document.body.appendChild(c2);
    let view2: EditorView | undefined;

    const dispose2 = render(
      () =>
        createComponent(NovenEditor, {
          value: 'Base content + lite edit',
          sessionKey: 'tab-rehydrate',
          session: saved,
          onChange: onChangeSecond,
          onSessionSave: (key: string, session: NovenEditorSession) => {
            sessions.set(key, session);
          },
          onViewReady: (v: EditorView) => {
            view2 = v;
          },
        }),
      c2
    );

    expect(view2).toBeDefined();
    expect(view2!.state.doc.toString()).toBe('Base content + lite edit');
    expect(view2!.state.selection.main.anchor).toBe(7);

    // Edit in newly mounted editor (isolated history step so both steps are distinct) -> fires onChangeSecond, NOT stale onChangeFirst
    onChangeFirst.mockClear();
    view2!.dispatch({
      changes: { from: view2!.state.doc.length, insert: ' + full' },
      annotations: isolateHistory.of('before'),
    });
    expect(onChangeFirst).not.toHaveBeenCalled();
    expect(onChangeSecond).toHaveBeenCalledWith('Base content + lite edit + full');

    // Undo history survived unmount/remount across both edits
    expect(undo(view2!)).toBe(true);
    expect(view2!.state.doc.toString()).toBe('Base content + lite edit');
    expect(undo(view2!)).toBe(true);
    expect(view2!.state.doc.toString()).toBe('Base content');

    dispose2();
    c2.remove();
  });

  it('swaps per-tab sessionKey without clobbering outgoing tab state or undo history', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const sessionMap = new Map<string, NovenEditorSession>();
    const tabContents: Record<string, string> = {
      'tab-a': 'Alpha',
      'tab-b': 'Beta',
    };
    const [activeKey, setActiveKey] = createSignal('tab-a');
    const [activeValue, setActiveValue] = createSignal(tabContents['tab-a']);
    let currentView: EditorView | undefined;

    const dispose = render(
      () =>
        createComponent(NovenEditor, {
          get sessionKey() {
            return activeKey();
          },
          get session() {
            return sessionMap.get(activeKey());
          },
          get value() {
            return activeValue();
          },
          onChange(val: string) {
            tabContents[activeKey()] = val;
            setActiveValue(val);
          },
          onSessionSave(key: string, session: NovenEditorSession) {
            sessionMap.set(key, session);
          },
          onViewReady(v: EditorView) {
            currentView = v;
          },
        }),
      container
    );

    // Edit Tab A and move cursor to pos 3
    currentView!.dispatch({
      changes: { from: 5, insert: ' edited' },
      selection: { anchor: 3 },
    });
    expect(currentView!.state.doc.toString()).toBe('Alpha edited');

    // Swap to Tab B (uncached) atomically as a store would
    batch(() => {
      setActiveKey('tab-b');
      setActiveValue(tabContents['tab-b']);
    });
    expect(sessionMap.get('tab-a')?.state.doc.toString()).toBe('Alpha edited');
    expect(sessionMap.get('tab-a')?.state.selection.main.anchor).toBe(3);
    expect(currentView!.state.doc.toString()).toBe('Beta');

    // Edit Tab B and move cursor to pos 2
    currentView!.dispatch({
      changes: { from: 4, insert: ' two' },
      selection: { anchor: 2 },
    });
    expect(currentView!.state.doc.toString()).toBe('Beta two');

    // Swap back to Tab A -> preserves Tab A content, cursor, and undo history
    batch(() => {
      setActiveKey('tab-a');
      setActiveValue(tabContents['tab-a']);
    });
    expect(currentView!.state.doc.toString()).toBe('Alpha edited');
    expect(currentView!.state.selection.main.anchor).toBe(3);
    expect(undo(currentView!)).toBe(true);
    expect(currentView!.state.doc.toString()).toBe('Alpha');

    // Swap back to Tab B -> Tab B still has 'Beta two', cursor 2, and its own undo
    batch(() => {
      setActiveKey('tab-b');
      setActiveValue(tabContents['tab-b']);
    });
    expect(currentView!.state.doc.toString()).toBe('Beta two');
    expect(currentView!.state.selection.main.anchor).toBe(2);
    expect(undo(currentView!)).toBe(true);
    expect(currentView!.state.doc.toString()).toBe('Beta');

    dispose();
    container.remove();
  });

  it('detects Tier-1 programming/config languages and provides highlighters', () => {
    expect(detectEditorLanguage('PlayerController.cs')).toBe('csharp');
    expect(detectEditorLanguage('src/engine/physics.cpp')).toBe('cpp');
    expect(detectEditorLanguage('include/math.hpp')).toBe('cpp');
    expect(detectEditorLanguage('cmd/server/main.go')).toBe('go');
    expect(detectEditorLanguage('scripts/player.gd')).toBe('gdscript');
    expect(detectEditorLanguage('src/App.tsx')).toBe('typescript');
    expect(detectEditorLanguage('scripts/build.mjs')).toBe('javascript');
    expect(detectEditorLanguage('.github/workflows/ci.yml')).toBe('yaml');
    expect(detectEditorLanguage('Cargo.toml')).toBe('toml');
    expect(detectEditorLanguage('migrations/001.sql')).toBe('sql');
    expect(detectEditorLanguage('docker/Dockerfile')).toBe('dockerfile');
    expect(detectEditorLanguage('crates/noven-core/src/lib.rs')).toBe('rust');
    expect(detectEditorLanguage('themes/custom.nvtheme')).toBe('json');
    expect(detectEditorLanguage('docs/spec.nvt')).toBe('nvt');

    expect(getLanguageExtension('csharp')).toBeTruthy();
    expect(getLanguageExtension('gdscript')).toBeTruthy();
    expect(getLanguageExtension('sql')).toBeTruthy();
    expect(getLanguageExtension('dockerfile')).toBeTruthy();
    expect(getLanguageExtension('plaintext')).toEqual([]);
  });

  it('renders TODO(@noven) CodeLens block decorations and handles Open in HUD clicks', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const opened: TodoCodeLensMatch[] = [];
    let capturedView: EditorView | undefined;

    const codeLensExt = createNovenTodoCodeLensExtension({
      resolveTask: (id) =>
        id === 'NV-42' ? { columnName: 'In Progress', title: 'Wire PTY resize' } : undefined,
      onOpenInHud: (match) => opened.push(match),
    });

    const sampleCode = [
      'fn main() {',
      '  // TODO(@noven id=NV-42): Wire PTY resize',
      '  println!("hello");',
      '  # TODO(@noven): Check GDScript parser',
      '}',
    ].join('\n');

    const dispose = render(
      () =>
        createComponent(NovenEditor, {
          value: sampleCode,
          format: 'rust',
          extraExtensions: codeLensExt,
          syntaxTokens: { keyword: '#f472b6', string: '#22d3ee' },
          onViewReady: (v: EditorView) => {
            capturedView = v;
          },
        }),
      container
    );

    expect(capturedView).toBeDefined();
    const lenses = container.querySelectorAll('.cm-noven-codelens-btn');
    expect(lenses.length).toBe(2);
    expect(lenses[0].textContent).toContain('Atom #NV-42');
    expect(lenses[0].textContent).toContain('In Progress');
    expect(lenses[0].textContent).toContain('Open in HUD');
    expect(lenses[1].textContent).toContain('Atom (unlinked)');

    (lenses[0] as HTMLButtonElement).click();
    expect(opened.length).toBe(1);
    expect(opened[0].taskId).toBe('NV-42');
    expect(opened[0].line).toBe(2);

    // Ensure createNovenEditorTheme accepts syntaxTokens
    const themeExt = createNovenEditorTheme({ syntaxTokens: { keyword: '#ff00ff' } });
    expect(Array.isArray(themeExt)).toBe(true);

    dispose();
    container.remove();
  });
});

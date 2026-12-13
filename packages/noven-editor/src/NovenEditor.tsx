import { type Component, type JSX, createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { Compartment, EditorState } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import { getLanguageExtension, type LiteFormat } from './formats.ts';
import { createNovenEditorTheme } from './theme.ts';

export interface NovenEditorProps {
  value: string;
  onChange?: (value: string) => void;
  format?: LiteFormat;
  readOnly?: boolean;
  wordWrap?: boolean;
  lineNumbers?: boolean;
  fontSize?: number;
  fontFamily?: 'sans' | 'mono' | 'serif' | string;
  placeholder?: string;
  class?: string;
  style?: JSX.CSSProperties;
  onViewReady?: (view: EditorView) => void;
}

export interface NovenEditorCompartments {
  languageCompartment: Compartment;
  readOnlyCompartment: Compartment;
  themeCompartment: Compartment;
  wrapCompartment: Compartment;
  gutterCompartment: Compartment;
}

export function createNovenEditorCompartments(): NovenEditorCompartments {
  return {
    languageCompartment: new Compartment(),
    readOnlyCompartment: new Compartment(),
    themeCompartment: new Compartment(),
    wrapCompartment: new Compartment(),
    gutterCompartment: new Compartment(),
  };
}

export const NovenEditor: Component<NovenEditorProps> = (props) => {
  let hostRef: HTMLDivElement | undefined;
  let view: EditorView | undefined;
  let syncingFromProp = false;

  const [useFallback, setUseFallback] = createSignal(false);

  const compartments = createNovenEditorCompartments();

  onMount(() => {
    if (!hostRef) return;

    try {
      const initialFormat = props.format ?? 'nvt';
      const initialReadOnly = Boolean(props.readOnly);
      const initialWrap = props.wordWrap !== false;
      const initialLineNumbers = props.lineNumbers !== false;

      const extensions = [
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        highlightActiveLine(),
        compartments.languageCompartment.of(getLanguageExtension(initialFormat)),
        compartments.readOnlyCompartment.of([
          EditorState.readOnly.of(initialReadOnly),
          EditorView.editable.of(!initialReadOnly),
        ]),
        compartments.themeCompartment.of(
          createNovenEditorTheme({
            fontSize: props.fontSize,
            fontFamily: props.fontFamily,
          })
        ),
        compartments.wrapCompartment.of(initialWrap ? EditorView.lineWrapping : []),
        compartments.gutterCompartment.of(
          initialLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []
        ),
        ...(props.placeholder ? [cmPlaceholder(props.placeholder)] : []),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !syncingFromProp) {
            props.onChange?.(update.state.doc.toString());
          }
        }),
      ];

      const state = EditorState.create({
        doc: props.value ?? '',
        extensions,
      });

      view = new EditorView({
        state,
        parent: hostRef,
      });

      props.onViewReady?.(view);
    } catch {
      setUseFallback(true);
    }
  });

  // Reconfigure language format without destroying EditorView (preserves cursor & undo)
  createEffect(() => {
    const fmt = props.format ?? 'nvt';
    if (!view) return;
    view.dispatch({
      effects: compartments.languageCompartment.reconfigure(getLanguageExtension(fmt)),
    });
  });

  // Reconfigure readOnly state
  createEffect(() => {
    const readOnly = Boolean(props.readOnly);
    if (!view) return;
    view.dispatch({
      effects: compartments.readOnlyCompartment.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  });

  // Reconfigure theme / typography
  createEffect(() => {
    const fontSize = props.fontSize;
    const fontFamily = props.fontFamily;
    if (!view) return;
    view.dispatch({
      effects: compartments.themeCompartment.reconfigure(
        createNovenEditorTheme({ fontSize, fontFamily })
      ),
    });
  });

  // Reconfigure word wrapping
  createEffect(() => {
    const wrap = props.wordWrap !== false;
    if (!view) return;
    view.dispatch({
      effects: compartments.wrapCompartment.reconfigure(wrap ? EditorView.lineWrapping : []),
    });
  });

  // Reconfigure line number gutters
  createEffect(() => {
    const showLineNumbers = props.lineNumbers !== false;
    if (!view) return;
    view.dispatch({
      effects: compartments.gutterCompartment.reconfigure(
        showLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []
      ),
    });
  });

  // Sync external value changes only when document content actually differs
  createEffect(() => {
    const nextValue = props.value ?? '';
    if (!view) return;
    const current = view.state.doc.toString();
    if (nextValue !== current) {
      syncingFromProp = true;
      try {
        view.dispatch({
          changes: { from: 0, to: current.length, insert: nextValue },
        });
      } finally {
        syncingFromProp = false;
      }
    }
  });

  onCleanup(() => {
    view?.destroy();
    view = undefined;
  });

  return (
    <Show
      when={!useFallback()}
      fallback={
        <textarea
          class={props.class}
          value={props.value ?? ''}
          readOnly={Boolean(props.readOnly)}
          placeholder={props.placeholder}
          onInput={(e) => props.onChange?.(e.currentTarget.value)}
          style={{
            flex: '1',
            width: '100%',
            height: '100%',
            background: 'var(--editor-bg, #131316)',
            color: 'var(--text-primary, #e4e1e6)',
            border: 'none',
            outline: 'none',
            padding: '18px 20px',
            'font-family': 'var(--font-mono, monospace)',
            'font-size': `${props.fontSize ?? 14}px`,
            'line-height': '1.65',
            resize: 'none',
            'box-sizing': 'border-box',
            ...props.style,
          }}
        />
      }
    >
      <div
        ref={hostRef}
        class={props.class}
        data-noven-editor="cm6"
        data-format={props.format ?? 'nvt'}
        style={{
          flex: '1',
          display: 'flex',
          'flex-direction': 'column',
          width: '100%',
          height: '100%',
          'min-height': '0',
          overflow: 'hidden',
          ...props.style,
        }}
      />
    </Show>
  );
};

import {
  type Component,
  type JSX,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
  Show,
  untrack,
} from 'solid-js';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import { getLanguageExtension, type EditorLanguage } from './formats.ts';
import { createNovenEditorTheme } from './theme.ts';

export interface NovenEditorCompartments {
  languageCompartment: Compartment;
  readOnlyCompartment: Compartment;
  themeCompartment: Compartment;
  wrapCompartment: Compartment;
  gutterCompartment: Compartment;
  extraCompartment: Compartment;
  listenerCompartment: Compartment;
  placeholderCompartment: Compartment;
}

export interface NovenEditorSession {
  state: EditorState;
  compartments: NovenEditorCompartments;
}

export interface NovenEditorProps {
  value: string;
  onChange?: (value: string) => void;
  format?: EditorLanguage;
  readOnly?: boolean;
  wordWrap?: boolean;
  lineNumbers?: boolean;
  fontSize?: number;
  fontFamily?: 'sans' | 'mono' | 'serif' | string;
  placeholder?: string;
  class?: string;
  style?: JSX.CSSProperties;
  onViewReady?: (view: EditorView) => void;
  session?: NovenEditorSession;
  sessionKey?: string;
  onSessionSave?: (key: string, session: NovenEditorSession) => void;
  extraExtensions?: Extension;
  syntaxTokens?: Record<string, string>;
}

export function createNovenEditorCompartments(): NovenEditorCompartments {
  return {
    languageCompartment: new Compartment(),
    readOnlyCompartment: new Compartment(),
    themeCompartment: new Compartment(),
    wrapCompartment: new Compartment(),
    gutterCompartment: new Compartment(),
    extraCompartment: new Compartment(),
    listenerCompartment: new Compartment(),
    placeholderCompartment: new Compartment(),
  };
}

export const NovenEditor: Component<NovenEditorProps> = (props) => {
  let hostRef: HTMLDivElement | undefined;
  let view: EditorView | undefined;
  let syncingFromProp = false;
  let currentSessionKey: string | undefined;
  let lastSyncedPropValue = '';

  const [useFallback, setUseFallback] = createSignal(false);

  let activeCompartments = createNovenEditorCompartments();

  const createListenerExtension = (): Extension =>
    EditorView.updateListener.of((update) => {
      if (update.docChanged && !syncingFromProp) {
        props.onChange?.(update.state.doc.toString());
      }
    });

  const buildFreshState = (docValue: string, compartments: NovenEditorCompartments): EditorState => {
    const initialFormat = props.format ?? 'nvt';
    const initialReadOnly = Boolean(props.readOnly);
    const initialWrap = props.wordWrap !== false;
    const initialLineNumbers = props.lineNumbers !== false;

    const extensions: Extension[] = [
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
          syntaxTokens: props.syntaxTokens,
        })
      ),
      compartments.wrapCompartment.of(initialWrap ? EditorView.lineWrapping : []),
      compartments.gutterCompartment.of(
        initialLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []
      ),
      compartments.placeholderCompartment.of(
        props.placeholder ? cmPlaceholder(props.placeholder) : []
      ),
      compartments.extraCompartment.of(props.extraExtensions ?? []),
      compartments.listenerCompartment.of(createListenerExtension()),
    ];

    return EditorState.create({
      doc: docValue,
      extensions,
    });
  };

  const reconfigureAllCompartments = (
    targetView: EditorView,
    compartments: NovenEditorCompartments
  ) => {
    const fmt = props.format ?? 'nvt';
    const readOnly = Boolean(props.readOnly);
    const wrap = props.wordWrap !== false;
    const showLineNumbers = props.lineNumbers !== false;

    targetView.dispatch({
      effects: [
        compartments.languageCompartment.reconfigure(getLanguageExtension(fmt)),
        compartments.readOnlyCompartment.reconfigure([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
        compartments.themeCompartment.reconfigure(
          createNovenEditorTheme({
            fontSize: props.fontSize,
            fontFamily: props.fontFamily,
            syntaxTokens: props.syntaxTokens,
          })
        ),
        compartments.wrapCompartment.reconfigure(wrap ? EditorView.lineWrapping : []),
        compartments.gutterCompartment.reconfigure(
          showLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []
        ),
        compartments.placeholderCompartment.reconfigure(
          props.placeholder ? cmPlaceholder(props.placeholder) : []
        ),
        compartments.extraCompartment.reconfigure(props.extraExtensions ?? []),
        compartments.listenerCompartment.reconfigure(createListenerExtension()),
      ],
    });
  };

  onMount(() => {
    if (!hostRef) return;

    try {
      currentSessionKey = untrack(() => props.sessionKey);
      lastSyncedPropValue = untrack(() => props.value ?? '');
      const initialSession = untrack(() => props.session);

      if (initialSession) {
        activeCompartments = initialSession.compartments;
        view = new EditorView({
          state: initialSession.state,
          parent: hostRef,
        });
        untrack(() => reconfigureAllCompartments(view!, activeCompartments));
      } else {
        activeCompartments = createNovenEditorCompartments();
        const state = untrack(() => buildFreshState(lastSyncedPropValue, activeCompartments));
        view = new EditorView({
          state,
          parent: hostRef,
        });
      }

      props.onViewReady?.(view);
    } catch {
      setUseFallback(true);
    }
  });

  // Handle per-tab sessionKey swaps AND external value updates without clobbering outgoing sessions
  createEffect(() => {
    const nextKey = props.sessionKey;
    const nextValue = props.value ?? '';
    if (!view) return;

    if (nextKey !== currentSessionKey) {
      if (currentSessionKey !== undefined) {
        untrack(() =>
          props.onSessionSave?.(currentSessionKey!, {
            state: view!.state,
            compartments: activeCompartments,
          })
        );
      }

      currentSessionKey = nextKey;
      const nextSession = untrack(() => props.session);
      if (nextSession) {
        activeCompartments = nextSession.compartments;
        view.setState(nextSession.state);
        untrack(() => reconfigureAllCompartments(view!, activeCompartments));
      } else {
        activeCompartments = createNovenEditorCompartments();
        const freshState = untrack(() => buildFreshState(nextValue, activeCompartments));
        view.setState(freshState);
      }

      lastSyncedPropValue = nextValue;
      untrack(() => props.onViewReady?.(view!));
      return;
    }

    if (nextValue !== lastSyncedPropValue) {
      lastSyncedPropValue = nextValue;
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
    }
  });

  // Reconfigure language format without destroying EditorView (preserves cursor & undo)
  createEffect(() => {
    const fmt = props.format ?? 'nvt';
    if (!view) return;
    view.dispatch({
      effects: activeCompartments.languageCompartment.reconfigure(getLanguageExtension(fmt)),
    });
  });

  // Reconfigure readOnly state
  createEffect(() => {
    const readOnly = Boolean(props.readOnly);
    if (!view) return;
    view.dispatch({
      effects: activeCompartments.readOnlyCompartment.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  });

  // Reconfigure theme / typography / syntaxTokens
  createEffect(() => {
    const fontSize = props.fontSize;
    const fontFamily = props.fontFamily;
    const syntaxTokens = props.syntaxTokens;
    if (!view) return;
    view.dispatch({
      effects: activeCompartments.themeCompartment.reconfigure(
        createNovenEditorTheme({ fontSize, fontFamily, syntaxTokens })
      ),
    });
  });

  // Reconfigure word wrapping
  createEffect(() => {
    const wrap = props.wordWrap !== false;
    if (!view) return;
    view.dispatch({
      effects: activeCompartments.wrapCompartment.reconfigure(
        wrap ? EditorView.lineWrapping : []
      ),
    });
  });

  // Reconfigure line number gutters
  createEffect(() => {
    const showLineNumbers = props.lineNumbers !== false;
    if (!view) return;
    view.dispatch({
      effects: activeCompartments.gutterCompartment.reconfigure(
        showLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []
      ),
    });
  });

  // Reconfigure placeholder
  createEffect(() => {
    const placeholderText = props.placeholder;
    if (!view) return;
    view.dispatch({
      effects: activeCompartments.placeholderCompartment.reconfigure(
        placeholderText ? cmPlaceholder(placeholderText) : []
      ),
    });
  });

  // Reconfigure extraExtensions (e.g. TODO(@noven) CodeLens)
  createEffect(() => {
    const extra = props.extraExtensions;
    if (!view) return;
    view.dispatch({
      effects: activeCompartments.extraCompartment.reconfigure(extra ?? []),
    });
  });

  onCleanup(() => {
    if (view && currentSessionKey !== undefined) {
      props.onSessionSave?.(currentSessionKey, {
        state: view.state,
        compartments: activeCompartments,
      });
    }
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

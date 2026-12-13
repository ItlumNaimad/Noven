import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

export interface NovenEditorThemeOptions {
  fontSize?: number;
  fontFamily?: 'sans' | 'mono' | 'serif' | string;
}

function resolveFontFamily(fontFamily?: string): string {
  switch (fontFamily) {
    case 'sans':
      return "var(--font-ui, 'Inter', system-ui, -apple-system, sans-serif)";
    case 'serif':
      return "'Merriweather', Georgia, serif";
    case 'mono':
    case undefined:
      return "var(--font-mono, 'JetBrains Mono', 'Fira Code', monospace)";
    default:
      return fontFamily;
  }
}

export const novenHighlightStyle = HighlightStyle.define([
  { tag: tags.heading, color: 'var(--text-primary, #e4e1e6)', fontWeight: '700' },
  { tag: tags.strong, color: 'var(--text-primary, #e4e1e6)', fontWeight: '700' },
  { tag: tags.emphasis, color: 'var(--text-secondary, #c7c4d7)', fontStyle: 'italic' },
  { tag: tags.strikethrough, color: 'var(--text-muted, #908fa0)', textDecoration: 'line-through' },
  { tag: tags.keyword, color: 'var(--accent, #6366f1)', fontWeight: '600' },
  { tag: tags.tagName, color: 'var(--info, #38bdf8)', fontWeight: '600' },
  { tag: tags.attributeName, color: '#c084fc' },
  { tag: tags.propertyName, color: '#38bdf8' },
  { tag: tags.string, color: 'var(--success, #34d399)' },
  { tag: tags.number, color: 'var(--warning, #fbbf24)' },
  { tag: tags.atom, color: 'var(--accent-hover, #818cf8)', fontWeight: '600' },
  { tag: tags.bool, color: 'var(--warning, #fbbf24)' },
  { tag: tags.null, color: 'var(--text-muted, #908fa0)' },
  { tag: tags.comment, color: 'var(--text-muted, #908fa0)', fontStyle: 'italic' },
  { tag: tags.link, color: 'var(--accent-hover, #818cf8)', textDecoration: 'underline' },
  { tag: tags.url, color: 'var(--info, #38bdf8)' },
  { tag: tags.meta, color: 'var(--text-muted, #908fa0)' },
  { tag: tags.monospace, color: '#e2e8f0', fontFamily: 'var(--font-mono, monospace)' },
  { tag: tags.bracket, color: 'var(--text-secondary, #c7c4d7)' },
  { tag: tags.operator, color: 'var(--text-muted, #908fa0)' },
]);

export function createNovenEditorTheme(options: NovenEditorThemeOptions = {}): Extension {
  const fontSize = options.fontSize ?? 14;
  const fontFamily = resolveFontFamily(options.fontFamily);

  const editorTheme = EditorView.theme({
    '&': {
      height: '100%',
      width: '100%',
      backgroundColor: 'var(--editor-bg, #131316)',
      color: 'var(--text-primary, #e4e1e6)',
      fontSize: `${fontSize}px`,
      fontFamily,
    },
    '.cm-scroller': {
      overflow: 'auto',
      fontFamily,
      lineHeight: '1.65',
    },
    '.cm-content': {
      padding: '18px 20px',
      caretColor: 'var(--accent, #6366f1)',
    },
    '.cm-line': {
      padding: '0 2px',
    },
    '.cm-gutters': {
      backgroundColor: 'var(--editor-gutter, #1a1a24)',
      color: 'var(--text-muted, #908fa0)',
      borderRight: '1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))',
      minWidth: '38px',
    },
    '.cm-activeLine': {
      backgroundColor: 'var(--surface-subtle, rgba(255, 255, 255, 0.04))',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'var(--surface-hover, rgba(255, 255, 255, 0.08))',
      color: 'var(--text-primary, #e4e1e6)',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--accent, #6366f1)',
      borderLeftWidth: '2px',
    },
    '&.cm-focused': {
      outline: 'none',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'var(--accent-subtle, rgba(99, 102, 241, 0.22))',
    },
    '.cm-placeholder': {
      color: 'var(--text-muted, #908fa0)',
    },
  });

  return [editorTheme, syntaxHighlighting(novenHighlightStyle)];
}

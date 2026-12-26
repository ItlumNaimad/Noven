import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags, type Tag } from '@lezer/highlight';

export interface NovenEditorThemeOptions {
  fontSize?: number;
  fontFamily?: 'sans' | 'mono' | 'serif' | string;
  syntaxTokens?: Record<string, string>;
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

const DEFAULT_HIGHLIGHT_SPECS: Array<{
  key: string;
  aliases?: string[];
  tag: Tag;
  color: string;
  fontWeight?: string;
  fontStyle?: string;
  textDecoration?: string;
  fontFamily?: string;
}> = [
  { key: 'heading', tag: tags.heading, color: 'var(--text-primary, #e4e1e6)', fontWeight: '700' },
  { key: 'strong', tag: tags.strong, color: 'var(--text-primary, #e4e1e6)', fontWeight: '700' },
  { key: 'emphasis', tag: tags.emphasis, color: 'var(--text-secondary, #c7c4d7)', fontStyle: 'italic' },
  { key: 'strikethrough', tag: tags.strikethrough, color: 'var(--text-muted, #908fa0)', textDecoration: 'line-through' },
  { key: 'keyword', tag: tags.keyword, color: 'var(--accent, #6366f1)', fontWeight: '600' },
  { key: 'tagName', aliases: ['tag'], tag: tags.tagName, color: 'var(--info, #38bdf8)', fontWeight: '600' },
  { key: 'attributeName', aliases: ['attribute'], tag: tags.attributeName, color: '#c084fc' },
  { key: 'propertyName', aliases: ['property'], tag: tags.propertyName, color: '#38bdf8' },
  { key: 'typeName', aliases: ['type'], tag: tags.typeName, color: '#38bdf8' },
  { key: 'variableName', aliases: ['variable', 'identifier'], tag: tags.variableName, color: 'var(--text-primary, #e4e1e6)' },
  { key: 'function', tag: tags.function(tags.variableName), color: '#818cf8' },
  { key: 'string', tag: tags.string, color: 'var(--success, #34d399)' },
  { key: 'number', tag: tags.number, color: 'var(--warning, #fbbf24)' },
  { key: 'atom', tag: tags.atom, color: 'var(--accent-hover, #818cf8)', fontWeight: '600' },
  { key: 'bool', tag: tags.bool, color: 'var(--warning, #fbbf24)' },
  { key: 'null', tag: tags.null, color: 'var(--text-muted, #908fa0)' },
  { key: 'comment', tag: tags.comment, color: 'var(--text-muted, #908fa0)', fontStyle: 'italic' },
  { key: 'link', tag: tags.link, color: 'var(--accent-hover, #818cf8)', textDecoration: 'underline' },
  { key: 'url', tag: tags.url, color: 'var(--info, #38bdf8)' },
  { key: 'meta', tag: tags.meta, color: 'var(--text-muted, #908fa0)' },
  { key: 'monospace', tag: tags.monospace, color: 'var(--text-primary, #e4e1e6)', fontFamily: 'var(--font-mono, monospace)' },
  { key: 'bracket', tag: tags.bracket, color: 'var(--text-secondary, #c7c4d7)' },
  { key: 'operator', tag: tags.operator, color: 'var(--text-muted, #908fa0)' },
];

export function buildHighlightStyle(syntaxTokens?: Record<string, string>): HighlightStyle {
  if (!syntaxTokens || Object.keys(syntaxTokens).length === 0) {
    return novenHighlightStyle;
  }

  return HighlightStyle.define(
    DEFAULT_HIGHLIGHT_SPECS.map((spec) => {
      const override =
        syntaxTokens[spec.key] ??
        spec.aliases?.map((alias) => syntaxTokens[alias]).find((v) => typeof v === 'string' && v.trim().length > 0);
      return {
        tag: spec.tag,
        color: override || spec.color,
        ...(spec.fontWeight ? { fontWeight: spec.fontWeight } : {}),
        ...(spec.fontStyle ? { fontStyle: spec.fontStyle } : {}),
        ...(spec.textDecoration ? { textDecoration: spec.textDecoration } : {}),
        ...(spec.fontFamily ? { fontFamily: spec.fontFamily } : {}),
      };
    })
  );
}

export const novenHighlightStyle = HighlightStyle.define(
  DEFAULT_HIGHLIGHT_SPECS.map((spec) => ({
    tag: spec.tag,
    color: spec.color,
    ...(spec.fontWeight ? { fontWeight: spec.fontWeight } : {}),
    ...(spec.fontStyle ? { fontStyle: spec.fontStyle } : {}),
    ...(spec.textDecoration ? { textDecoration: spec.textDecoration } : {}),
    ...(spec.fontFamily ? { fontFamily: spec.fontFamily } : {}),
  }))
);

export function createNovenEditorTheme(options: NovenEditorThemeOptions = {}): Extension {
  const fontSize = options.fontSize ?? 14;
  const fontFamily = resolveFontFamily(options.fontFamily);
  const highlightStyle = buildHighlightStyle(options.syntaxTokens);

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
    '.cm-noven-codelens': {
      padding: '2px 2px 1px',
      display: 'flex',
      alignItems: 'center',
      userSelect: 'none',
    },
    '.cm-noven-codelens-btn': {
      appearance: 'none',
      border: '1px solid var(--accent-border, rgba(99, 102, 241, 0.35))',
      background: 'var(--accent-subtle, rgba(99, 102, 241, 0.14))',
      color: 'var(--accent-hover, #a5b4fc)',
      borderRadius: '4px',
      padding: '1px 7px',
      fontSize: '11px',
      fontWeight: '600',
      fontFamily: "var(--font-ui, 'Inter', system-ui, sans-serif)",
      lineHeight: '1.4',
      cursor: 'pointer',
    },
    '.cm-noven-codelens-btn:hover': {
      background: 'var(--accent, #6366f1)',
      color: '#ffffff',
    },
  });

  return [editorTheme, syntaxHighlighting(highlightStyle)];
}

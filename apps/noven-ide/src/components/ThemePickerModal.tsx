import {
  type Component,
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import AlertTriangle from 'lucide-solid/icons/triangle-alert';
import Check from 'lucide-solid/icons/check';
import CircleAlert from 'lucide-solid/icons/circle-alert';
import CircleCheck from 'lucide-solid/icons/circle-check';
import Contrast from 'lucide-solid/icons/contrast';
import Moon from 'lucide-solid/icons/moon';
import Palette from 'lucide-solid/icons/palette';
import Plus from 'lucide-solid/icons/plus';
import RefreshCw from 'lucide-solid/icons/refresh-cw';
import Save from 'lucide-solid/icons/save';
import Sparkles from 'lucide-solid/icons/sparkles';
import Sun from 'lucide-solid/icons/sun';
import Trash from 'lucide-solid/icons/trash';
import Upload from 'lucide-solid/icons/upload';
import X from 'lucide-solid/icons/x';
import {
  THEMES,
  applyNvThemeTokens,
  validateNvThemeV1,
  type NvThemeV1,
  type NvThemeVariant,
} from '@noven/ui-tokens';

export interface LocalThemeEntry {
  id: string;
  path: string;
  raw_json: string;
}

export interface ThemePickerModalProps {
  open: boolean;
  activeThemeId?: string;
  customThemes?: LocalThemeEntry[];
  onClose: () => void;
  onSelectTheme?: (themeId: string, theme: NvThemeV1) => void | Promise<void>;
  onLoadLocalThemes?: () => Promise<LocalThemeEntry[]>;
  onSaveLocalTheme?: (id: string, rawJson: string) => Promise<LocalThemeEntry>;
  onDeleteLocalTheme?: (id: string) => Promise<boolean>;
}

const HIGH_CONTRAST_UI_TOKENS: Record<string, string> = {
  '--bg-primary': '#000000',
  '--bg-secondary': '#0a0a0a',
  '--bg-tertiary': '#141414',
  '--bg-hover': '#1f1f1f',
  '--bg-active': '#292929',
  '--text-primary': '#ffffff',
  '--text-secondary': '#e5e5e5',
  '--text-muted': '#b3b3b3',
  '--text-inverse': '#000000',
  '--border': '#ffffff',
  '--border-subtle': '#808080',
  '--sidebar-bg': '#000000',
  '--editor-bg': '#000000',
  '--graph-bg': '#000000',
  '--accent': '#38bdf8',
  '--accent-hover': '#7dd3fc',
};

const BUILTIN_THEMES: NvThemeV1[] = [
  {
    schema_version: 1,
    id: 'dark',
    name: THEMES.dark?.name ?? 'Noven Dark',
    variant: 'dark',
    author: 'Noven',
    ui_tokens: { ...THEMES.dark?.colors, '--accent': '#6366f1' },
    syntax_tokens: { keyword: '#c084fc', string: '#34d399', comment: '#71717a' },
  },
  {
    schema_version: 1,
    id: 'midnight',
    name: THEMES.midnight?.name ?? 'Noven Midnight (OLED)',
    variant: 'midnight',
    author: 'Noven',
    ui_tokens: { ...THEMES.midnight?.colors, '--accent': '#818cf8' },
    syntax_tokens: { keyword: '#a78bfa', string: '#4ade80', comment: '#7a7a96' },
  },
  {
    schema_version: 1,
    id: 'light',
    name: THEMES.light?.name ?? 'Noven Light',
    variant: 'light',
    author: 'Noven',
    ui_tokens: { ...THEMES.light?.colors, '--accent': '#4f46e5' },
    syntax_tokens: { keyword: '#7c3aed', string: '#059669', comment: '#64748b' },
  },
  {
    schema_version: 1,
    id: 'high-contrast',
    name: 'High Contrast',
    variant: 'high-contrast',
    author: 'Noven',
    ui_tokens: HIGH_CONTRAST_UI_TOKENS,
    syntax_tokens: { keyword: '#7dd3fc', string: '#86efac', comment: '#d4d4d4' },
  },
];

const SAMPLE_CUSTOM_TEMPLATE = JSON.stringify(
  {
    schema_version: 1,
    id: 'custom-obsidian',
    name: 'Custom Obsidian',
    variant: 'dark',
    author: 'Local',
    ui_tokens: {
      '--bg-primary': '#0f111a',
      '--bg-secondary': '#181b28',
      '--text-primary': '#e6e8f2',
      '--accent': '#38bdf8',
      '--border': '#2d334d',
    },
    syntax_tokens: {
      keyword: '#c792ea',
      string: '#c3e88d',
      comment: '#676e95',
    },
  },
  null,
  2
);

function hasTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as Record<string, unknown>;
  return Boolean(win.__TAURI_INTERNALS__ || win.__TAURI__);
}

function getSwatchColors(theme: NvThemeV1): string[] {
  const base = THEMES[theme.variant]?.colors ?? THEMES.dark.colors;
  const ui = theme.ui_tokens;
  return [
    ui['--bg-primary'] ?? ui['bg-primary'] ?? base['--bg-primary'] ?? '#131316',
    ui['--bg-secondary'] ?? ui['bg-secondary'] ?? base['--bg-secondary'] ?? '#1f1f22',
    ui['--accent'] ?? ui['accent'] ?? '#6366f1',
    ui['--text-primary'] ?? ui['text-primary'] ?? base['--text-primary'] ?? '#e4e1e6',
  ];
}

function parseCustomEntry(entry: LocalThemeEntry): {
  entry: LocalThemeEntry;
  theme: NvThemeV1 | null;
  errors: string[];
} {
  try {
    const parsed: unknown = JSON.parse(entry.raw_json);
    const result = validateNvThemeV1(parsed);
    if (result.valid && result.theme) {
      return { entry, theme: result.theme, errors: [] };
    }
    return { entry, theme: null, errors: result.errors };
  } catch (err) {
    return {
      entry,
      theme: null,
      errors: [err instanceof Error ? err.message : String(err)],
    };
  }
}

function renderVariantIcon(variant: NvThemeVariant) {
  if (variant === 'light') return <Sun size={13} />;
  if (variant === 'midnight') return <Sparkles size={13} />;
  if (variant === 'high-contrast') return <Contrast size={13} />;
  return <Moon size={13} />;
}

export const ThemePickerModal: Component<ThemePickerModalProps> = (props) => {
  const [localThemes, setLocalThemes] = createSignal<LocalThemeEntry[]>([]);
  const [selectedId, setSelectedId] = createSignal<string>(props.activeThemeId ?? 'dark');
  const [loading, setLoading] = createSignal(false);
  const [showEditor, setShowEditor] = createSignal(false);
  const [draftJson, setDraftJson] = createSignal(SAMPLE_CUSTOM_TEMPLATE);
  const [saving, setSaving] = createSignal(false);
  const [deletingId, setDeletingId] = createSignal<string | null>(null);
  const [feedback, setFeedback] = createSignal<{ kind: 'ok' | 'error'; message: string } | null>(
    null
  );

  let fileInputRef: HTMLInputElement | undefined;

  const effectiveActiveId = createMemo(() => props.activeThemeId ?? selectedId());

  const parsedCustomThemes = createMemo(() => localThemes().map(parseCustomEntry));

  const draftValidation = createMemo(() => {
    const raw = draftJson().trim();
    if (!raw) {
      return { valid: false, errors: ['Theme JSON must not be empty'], theme: undefined };
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      return validateNvThemeV1(parsed);
    } catch (err) {
      return {
        valid: false,
        errors: [err instanceof Error ? err.message : String(err)],
        theme: undefined,
      };
    }
  });

  const loadThemes = async () => {
    setLoading(true);
    try {
      if (props.onLoadLocalThemes) {
        setLocalThemes(await props.onLoadLocalThemes());
      } else if (props.customThemes !== undefined) {
        setLocalThemes(props.customThemes);
      } else if (hasTauriRuntime()) {
        setLocalThemes(await invoke<LocalThemeEntry[]>('themes_list_local'));
      } else {
        setLocalThemes([]);
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: `Failed to load local themes: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setLoading(false);
    }
  };

  createEffect(() => {
    if (props.open) {
      setFeedback(null);
      if (props.activeThemeId) {
        setSelectedId(props.activeThemeId);
      }
      if (props.customThemes !== undefined && !props.onLoadLocalThemes) {
        setLocalThemes(props.customThemes);
      } else {
        void loadThemes();
      }
    }
  });

  createEffect(() => {
    if (!props.open || typeof window === 'undefined') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        props.onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    onCleanup(() => {
      window.removeEventListener('keydown', handleKeyDown);
    });
  });

  const applyTheme = async (theme: NvThemeV1) => {
    try {
      const applied = applyNvThemeTokens(theme, theme.variant);
      setSelectedId(applied.id);
      if (props.onSelectTheme) {
        await props.onSelectTheme(applied.id, applied);
      }
      setFeedback({ kind: 'ok', message: `Applied "${applied.name}".` });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleSaveCustom = async () => {
    const validation = draftValidation();
    if (!validation.valid || !validation.theme) {
      setFeedback({
        kind: 'error',
        message: validation.errors.join('; ') || 'Invalid .nvtheme v1 payload',
      });
      return;
    }

    const themeId = validation.theme.id;
    const rawJson = draftJson();
    setSaving(true);
    setFeedback(null);
    try {
      let saved: LocalThemeEntry;
      if (props.onSaveLocalTheme) {
        saved = await props.onSaveLocalTheme(themeId, rawJson);
      } else if (hasTauriRuntime()) {
        saved = await invoke<LocalThemeEntry>('themes_save_local', {
          id: themeId,
          rawJson,
        });
      } else {
        saved = { id: themeId, path: `local://${themeId}.nvtheme`, raw_json: rawJson };
      }

      setLocalThemes((prev) => {
        const next = prev.filter((item) => item.id !== saved.id);
        next.push(saved);
        return next.sort((a, b) => a.id.localeCompare(b.id));
      });
      setShowEditor(false);
      await applyTheme(validation.theme);
      setFeedback({ kind: 'ok', message: `Saved and applied "${validation.theme.name}".` });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustom = async (entry: LocalThemeEntry) => {
    setDeletingId(entry.id);
    setFeedback(null);
    try {
      let deleted = true;
      if (props.onDeleteLocalTheme) {
        deleted = await props.onDeleteLocalTheme(entry.id);
      } else if (hasTauriRuntime()) {
        deleted = await invoke<boolean>('themes_delete_local', { id: entry.id });
      }
      if (deleted) {
        setLocalThemes((prev) => prev.filter((item) => item.id !== entry.id));
        setFeedback({ kind: 'ok', message: `Deleted theme "${entry.id}".` });
      } else {
        setFeedback({ kind: 'error', message: `Theme "${entry.id}" was not found.` });
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleFileUpload = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setDraftJson(content);
      setShowEditor(true);
      setFeedback(null);
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      input.value = '';
    }
  };

  const handleBackdropClick = (event: MouseEvent) => {
    if (event.target === event.currentTarget) {
      props.onClose();
    }
  };

  return (
    <Show when={props.open}>
      <div
        class="ide-theme-modal-backdrop"
        data-testid="theme-picker-backdrop"
        onClick={handleBackdropClick}
        style={{
          position: 'fixed',
          inset: '0',
          'z-index': 'var(--z-modal, 1150)',
          display: 'flex',
          'align-items': 'center',
          'justify-content': 'center',
          padding: '16px',
          background: 'var(--bg-overlay, rgba(0, 0, 0, 0.72))',
          'backdrop-filter': 'blur(4px)',
        }}
      >
        <div
          class="ide-theme-modal"
          data-testid="theme-picker-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Theme Picker"
          style={{
            width: 'min(680px, calc(100vw - 32px))',
            'max-height': 'min(640px, 84vh)',
            display: 'flex',
            'flex-direction': 'column',
            overflow: 'hidden',
            'border-radius': 'var(--radius-lg, 12px)',
            border: '1px solid var(--border, #2a2a3a)',
            background: 'var(--bg-secondary, #1f1f22)',
            color: 'var(--text-primary, #e4e1e6)',
            'box-shadow': 'var(--shadow-modal, 0 24px 64px rgba(0, 0, 0, 0.8))',
            'font-family': 'var(--font-ui, inherit)',
          }}
        >
          {/* Header */}
          <div
            style={{
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'space-between',
              gap: '12px',
              padding: '12px 16px',
              background: 'var(--bg-tertiary, #252532)',
              'border-bottom': '1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))',
            }}
          >
            <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
              <Palette size={16} />
              <span style={{ 'font-size': '14px', 'font-weight': '600' }}>Theme Picker</span>
              <span
                style={{
                  'font-size': '11px',
                  'font-family': 'var(--font-mono, monospace)',
                  color: 'var(--text-muted, #908fa0)',
                }}
              >
                .nvtheme v1
              </span>
            </div>

            <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
              <input
                ref={(el) => {
                  fileInputRef = el;
                }}
                type="file"
                accept=".nvtheme,.json,application/json"
                onChange={(e) => void handleFileUpload(e)}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                data-testid="theme-picker-upload-btn"
                title="Load .nvtheme JSON file"
                onClick={() => fileInputRef?.click()}
                style={{
                  display: 'inline-flex',
                  'align-items': 'center',
                  gap: '5px',
                  padding: '4px 8px',
                  'border-radius': '6px',
                  'font-size': '11px',
                  border: '1px solid var(--border, #2a2a3a)',
                  background: 'var(--bg-secondary, #1f1f22)',
                  color: 'var(--text-primary, #e4e1e6)',
                  cursor: 'pointer',
                }}
              >
                <Upload size={12} />
                <span>Import</span>
              </button>
              <button
                type="button"
                data-testid="theme-picker-refresh-btn"
                title="Reload local themes"
                aria-label="Reload local themes"
                disabled={loading()}
                onClick={() => void loadThemes()}
                style={{
                  display: 'inline-flex',
                  'align-items': 'center',
                  'justify-content': 'center',
                  width: '26px',
                  height: '26px',
                  'border-radius': '6px',
                  border: '1px solid var(--border, #2a2a3a)',
                  background: 'var(--bg-secondary, #1f1f22)',
                  color: 'var(--text-secondary, #c7c4d7)',
                  cursor: 'pointer',
                }}
              >
                <RefreshCw size={12} />
              </button>
              <button
                type="button"
                data-testid="theme-picker-close-btn"
                title="Close (Escape)"
                aria-label="Close Theme Picker"
                onClick={() => props.onClose()}
                style={{
                  display: 'inline-flex',
                  'align-items': 'center',
                  'justify-content': 'center',
                  width: '26px',
                  height: '26px',
                  'border-radius': '6px',
                  color: 'var(--text-secondary, #c7c4d7)',
                  cursor: 'pointer',
                }}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Body */}
          <div
            style={{
              flex: '1',
              'overflow-y': 'auto',
              padding: '14px 16px',
              display: 'flex',
              'flex-direction': 'column',
              gap: '16px',
            }}
          >
            <Show when={feedback()}>
              {(msg) => (
                <div
                  data-testid="theme-picker-feedback"
                  role="status"
                  style={{
                    display: 'flex',
                    'align-items': 'center',
                    gap: '8px',
                    padding: '8px 10px',
                    'border-radius': '8px',
                    'font-size': '12px',
                    border:
                      msg().kind === 'ok'
                        ? '1px solid rgba(52, 211, 153, 0.45)'
                        : '1px solid rgba(244, 63, 94, 0.45)',
                    background:
                      msg().kind === 'ok'
                        ? 'rgba(52, 211, 153, 0.12)'
                        : 'rgba(244, 63, 94, 0.12)',
                    color: 'var(--text-primary, #e4e1e6)',
                  }}
                >
                  <Show when={msg().kind === 'ok'} fallback={<CircleAlert size={14} />}>
                    <CircleCheck size={14} />
                  </Show>
                  <span>{msg().message}</span>
                </div>
              )}
            </Show>

            {/* Built-in themes */}
            <section>
              <div
                style={{
                  'font-size': '11px',
                  'font-weight': '600',
                  'text-transform': 'uppercase',
                  'letter-spacing': '0.05em',
                  color: 'var(--text-muted, #908fa0)',
                  'margin-bottom': '8px',
                }}
              >
                Built-in Themes
              </div>
              <div
                style={{
                  display: 'grid',
                  'grid-template-columns': 'repeat(auto-fill, minmax(220px, 1fr))',
                  gap: '10px',
                }}
              >
                <For each={BUILTIN_THEMES}>
                  {(theme) => {
                    const isActive = () => effectiveActiveId() === theme.id;
                    const swatches = getSwatchColors(theme);
                    return (
                      <button
                        type="button"
                        data-testid={`theme-card-${theme.id}`}
                        data-theme-id={theme.id}
                        aria-pressed={isActive()}
                        onClick={() => void applyTheme(theme)}
                        style={{
                          display: 'flex',
                          'flex-direction': 'column',
                          gap: '8px',
                          padding: '10px 12px',
                          'border-radius': '8px',
                          'text-align': 'left',
                          border: isActive()
                            ? '1px solid var(--accent, #6366f1)'
                            : '1px solid var(--border, #2a2a3a)',
                          background: isActive()
                            ? 'var(--accent-subtle, rgba(99, 102, 241, 0.15))'
                            : 'var(--bg-tertiary, #252532)',
                          color: 'var(--text-primary, #e4e1e6)',
                          cursor: 'pointer',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            'align-items': 'center',
                            'justify-content': 'space-between',
                            width: '100%',
                            gap: '8px',
                          }}
                        >
                          <span
                            style={{
                              display: 'inline-flex',
                              'align-items': 'center',
                              gap: '6px',
                              'font-size': '13px',
                              'font-weight': '600',
                            }}
                          >
                            {renderVariantIcon(theme.variant)}
                            <span>{theme.name}</span>
                          </span>
                          <Show when={isActive()}>
                            <span
                              style={{
                                display: 'inline-flex',
                                'align-items': 'center',
                                gap: '3px',
                                'font-size': '11px',
                                color: 'var(--accent-hover, #818cf8)',
                              }}
                            >
                              <Check size={13} />
                            </span>
                          </Show>
                        </div>

                        <div
                          data-testid={`theme-swatches-${theme.id}`}
                          style={{ display: 'flex', gap: '4px', width: '100%' }}
                        >
                          <For each={swatches}>
                            {(color) => (
                              <span
                                style={{
                                  flex: '1',
                                  height: '14px',
                                  'border-radius': '4px',
                                  background: color,
                                  border: '1px solid var(--border-subtle, rgba(255,255,255,0.12))',
                                }}
                                title={color}
                              />
                            )}
                          </For>
                        </div>
                      </button>
                    );
                  }}
                </For>
              </div>
            </section>

            {/* Custom local .nvtheme themes */}
            <section>
              <div
                style={{
                  display: 'flex',
                  'align-items': 'center',
                  'justify-content': 'space-between',
                  'margin-bottom': '8px',
                }}
              >
                <span
                  style={{
                    'font-size': '11px',
                    'font-weight': '600',
                    'text-transform': 'uppercase',
                    'letter-spacing': '0.05em',
                    color: 'var(--text-muted, #908fa0)',
                  }}
                >
                  Custom Themes (.nvtheme)
                </span>
                <button
                  type="button"
                  data-testid="theme-picker-toggle-editor-btn"
                  onClick={() => setShowEditor((prev) => !prev)}
                  style={{
                    display: 'inline-flex',
                    'align-items': 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    'border-radius': '6px',
                    'font-size': '11px',
                    border: '1px solid var(--accent-border, rgba(99, 102, 241, 0.38))',
                    background: 'var(--accent-subtle, rgba(99, 102, 241, 0.15))',
                    color: 'var(--text-primary, #e4e1e6)',
                    cursor: 'pointer',
                  }}
                >
                  <Plus size={12} />
                  <span>{showEditor() ? 'Hide Editor' : 'New Custom Theme'}</span>
                </button>
              </div>

              <Show when={showEditor()}>
                <div
                  data-testid="theme-picker-custom-editor"
                  style={{
                    display: 'flex',
                    'flex-direction': 'column',
                    gap: '8px',
                    padding: '12px',
                    'margin-bottom': '12px',
                    'border-radius': '8px',
                    border: '1px solid var(--border, #2a2a3a)',
                    background: 'var(--bg-primary, #131316)',
                  }}
                >
                  <textarea
                    data-testid="theme-picker-json-input"
                    aria-label="Custom .nvtheme v1 JSON"
                    value={draftJson()}
                    onInput={(e) => setDraftJson(e.currentTarget.value)}
                    spellcheck={false}
                    rows={9}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      'border-radius': '6px',
                      border: '1px solid var(--border, #2a2a3a)',
                      background: 'var(--surface-input, #0b0b10)',
                      color: 'var(--text-primary, #e4e1e6)',
                      'font-family': 'var(--font-mono, monospace)',
                      'font-size': '12px',
                      resize: 'vertical',
                    }}
                  />

                  <Show
                    when={draftValidation().valid && draftValidation().theme}
                    fallback={
                      <div
                        data-testid="theme-picker-validation-errors"
                        style={{
                          display: 'flex',
                          'align-items': 'flex-start',
                          gap: '6px',
                          'font-size': '11px',
                          color: '#fb7185',
                        }}
                      >
                        <AlertTriangle size={13} />
                        <span>{draftValidation().errors.join(' • ')}</span>
                      </div>
                    }
                  >
                    {(validTheme) => (
                      <div
                        data-testid="theme-picker-validation-ok"
                        style={{
                          display: 'flex',
                          'align-items': 'center',
                          'justify-content': 'space-between',
                          gap: '10px',
                          'font-size': '11px',
                          color: '#34d399',
                        }}
                      >
                        <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px' }}>
                          <CircleCheck size={13} />
                          <span>
                            Valid: {validTheme().name} ({validTheme().id})
                          </span>
                        </span>
                        <div style={{ display: 'flex', gap: '4px', width: '96px' }}>
                          <For each={getSwatchColors(validTheme())}>
                            {(color) => (
                              <span
                                style={{
                                  flex: '1',
                                  height: '12px',
                                  'border-radius': '3px',
                                  background: color,
                                  border: '1px solid var(--border-subtle, rgba(255,255,255,0.12))',
                                }}
                              />
                            )}
                          </For>
                        </div>
                      </div>
                    )}
                  </Show>

                  <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '8px' }}>
                    <button
                      type="button"
                      data-testid="theme-picker-preview-btn"
                      disabled={!draftValidation().valid || !draftValidation().theme}
                      onClick={() => {
                        const t = draftValidation().theme;
                        if (t) void applyTheme(t);
                      }}
                      style={{
                        display: 'inline-flex',
                        'align-items': 'center',
                        gap: '5px',
                        padding: '5px 10px',
                        'border-radius': '6px',
                        'font-size': '12px',
                        border: '1px solid var(--border, #2a2a3a)',
                        background: 'var(--bg-secondary, #1f1f22)',
                        color: 'var(--text-primary, #e4e1e6)',
                        cursor: 'pointer',
                        opacity: draftValidation().valid ? '1' : '0.5',
                      }}
                    >
                      <Palette size={12} />
                      <span>Apply Live</span>
                    </button>
                    <button
                      type="button"
                      data-testid="theme-picker-save-btn"
                      disabled={!draftValidation().valid || saving()}
                      onClick={() => void handleSaveCustom()}
                      style={{
                        display: 'inline-flex',
                        'align-items': 'center',
                        gap: '5px',
                        padding: '5px 12px',
                        'border-radius': '6px',
                        'font-size': '12px',
                        'font-weight': '600',
                        border: '1px solid var(--accent-border, rgba(99, 102, 241, 0.38))',
                        background: 'var(--accent, #6366f1)',
                        color: '#ffffff',
                        cursor: 'pointer',
                        opacity: draftValidation().valid && !saving() ? '1' : '0.5',
                      }}
                    >
                      <Save size={12} />
                      <span>{saving() ? 'Saving...' : 'Save Theme'}</span>
                    </button>
                  </div>
                </div>
              </Show>

              <Show
                when={parsedCustomThemes().length > 0}
                fallback={
                  <div
                    data-testid="theme-picker-custom-empty"
                    style={{
                      padding: '14px',
                      'border-radius': '8px',
                      border: '1px dashed var(--border, #2a2a3a)',
                      color: 'var(--text-muted, #908fa0)',
                      'font-size': '12px',
                      'text-align': 'center',
                    }}
                  >
                    {loading()
                      ? 'Loading local themes...'
                      : 'No custom .nvtheme files found locally.'}
                  </div>
                }
              >
                <div style={{ display: 'flex', 'flex-direction': 'column', gap: '8px' }}>
                  <For each={parsedCustomThemes()}>
                    {(item) => {
                      const isActive = () =>
                        Boolean(item.theme && effectiveActiveId() === item.theme.id);
                      return (
                        <div
                          data-testid={`custom-theme-card-${item.entry.id}`}
                          data-theme-id={item.entry.id}
                          style={{
                            display: 'flex',
                            'align-items': 'center',
                            'justify-content': 'space-between',
                            gap: '12px',
                            padding: '10px 12px',
                            'border-radius': '8px',
                            border: isActive()
                              ? '1px solid var(--accent, #6366f1)'
                              : '1px solid var(--border, #2a2a3a)',
                            background: isActive()
                              ? 'var(--accent-subtle, rgba(99, 102, 241, 0.15))'
                              : 'var(--bg-tertiary, #252532)',
                          }}
                        >
                          <div style={{ flex: '1', 'min-width': '0' }}>
                            <Show
                              when={item.theme}
                              fallback={
                                <div
                                  data-testid={`custom-theme-invalid-${item.entry.id}`}
                                  style={{
                                    display: 'flex',
                                    'flex-direction': 'column',
                                    gap: '3px',
                                  }}
                                >
                                  <span
                                    style={{
                                      display: 'inline-flex',
                                      'align-items': 'center',
                                      gap: '6px',
                                      'font-size': '12px',
                                      'font-weight': '600',
                                      color: '#fb7185',
                                    }}
                                  >
                                    <AlertTriangle size={13} />
                                    <span>{item.entry.id} (invalid .nvtheme)</span>
                                  </span>
                                  <span
                                    style={{
                                      'font-size': '11px',
                                      color: 'var(--text-muted, #908fa0)',
                                    }}
                                  >
                                    {item.errors.join(' • ')}
                                  </span>
                                </div>
                              }
                            >
                              {(validTheme) => (
                                <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
                                  <div
                                    style={{
                                      display: 'flex',
                                      'align-items': 'center',
                                      gap: '8px',
                                      'flex-wrap': 'wrap',
                                    }}
                                  >
                                    <span style={{ 'font-size': '13px', 'font-weight': '600' }}>
                                      {validTheme().name}
                                    </span>
                                    <span
                                      style={{
                                        'font-size': '10px',
                                        'font-family': 'var(--font-mono, monospace)',
                                        padding: '1px 6px',
                                        'border-radius': '4px',
                                        background: 'var(--bg-secondary, #1f1f22)',
                                        border: '1px solid var(--border, #2a2a3a)',
                                        color: 'var(--text-secondary, #c7c4d7)',
                                      }}
                                    >
                                      {validTheme().variant}
                                    </span>
                                    <Show when={validTheme().author}>
                                      <span
                                        style={{
                                          'font-size': '11px',
                                          color: 'var(--text-muted, #908fa0)',
                                        }}
                                      >
                                        by {validTheme().author}
                                      </span>
                                    </Show>
                                  </div>
                                  <div style={{ display: 'flex', gap: '4px', 'max-width': '180px' }}>
                                    <For each={getSwatchColors(validTheme())}>
                                      {(color) => (
                                        <span
                                          style={{
                                            flex: '1',
                                            height: '12px',
                                            'border-radius': '3px',
                                            background: color,
                                            border:
                                              '1px solid var(--border-subtle, rgba(255,255,255,0.12))',
                                          }}
                                          title={color}
                                        />
                                      )}
                                    </For>
                                  </div>
                                </div>
                              )}
                            </Show>
                          </div>

                          <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                            <Show when={item.theme}>
                              {(validTheme) => (
                                <button
                                  type="button"
                                  data-testid={`custom-theme-apply-${item.entry.id}`}
                                  onClick={() => void applyTheme(validTheme())}
                                  style={{
                                    display: 'inline-flex',
                                    'align-items': 'center',
                                    gap: '4px',
                                    padding: '4px 10px',
                                    'border-radius': '6px',
                                    'font-size': '11px',
                                    border: isActive()
                                      ? '1px solid var(--accent, #6366f1)'
                                      : '1px solid var(--border, #2a2a3a)',
                                    background: 'var(--bg-secondary, #1f1f22)',
                                    color: 'var(--text-primary, #e4e1e6)',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Show when={isActive()} fallback={<span>Apply</span>}>
                                    <Check size={12} />
                                    <span>Active</span>
                                  </Show>
                                </button>
                              )}
                            </Show>
                            <button
                              type="button"
                              data-testid={`custom-theme-delete-${item.entry.id}`}
                              aria-label={`Delete theme ${item.entry.id}`}
                              title={`Delete ${item.entry.id}`}
                              disabled={deletingId() === item.entry.id}
                              onClick={() => void handleDeleteCustom(item.entry)}
                              style={{
                                display: 'inline-flex',
                                'align-items': 'center',
                                'justify-content': 'center',
                                width: '26px',
                                height: '26px',
                                'border-radius': '6px',
                                border: '1px solid var(--border, #2a2a3a)',
                                background: 'var(--bg-secondary, #1f1f22)',
                                color: '#fb7185',
                                cursor: 'pointer',
                              }}
                            >
                              <Trash size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    }}
                  </For>
                </div>
              </Show>
            </section>
          </div>
        </div>
      </div>
    </Show>
  );
};

import { type Component, createSignal, createMemo, For, Show } from 'solid-js';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Palette,
  RotateCcw,
  Upload,
} from 'lucide-solid';
import {
  THEMES,
  applyNvThemeTokens,
  serializeNvTheme,
  themeManager,
  validateNvThemeV1,
  type NvThemeV1,
  type NvThemeValidationResult,
  type NvThemeVariant,
} from '@noven/ui-tokens';

export interface NvThemeImporterProps {
  onThemeApplied?: (theme: NvThemeV1) => void;
}

export function parseNvThemeJson(raw: string): NvThemeValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, errors: ['Wklej lub wczytaj plik .nvtheme (JSON v1).'] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return { valid: false, errors: [`Nieprawidłowy JSON: ${detail}`] };
  }

  return validateNvThemeV1(parsed);
}

export function buildActiveNvThemePayload(): NvThemeV1 {
  const customActive = themeManager.getActiveNvTheme();
  if (customActive) {
    return customActive;
  }

  const currentId = themeManager.getCurrentTheme();
  const baseTheme = THEMES[currentId] ?? THEMES.dark;
  const variant: NvThemeVariant =
    currentId === 'light' || currentId === 'midnight' || currentId === 'high-contrast'
      ? currentId
      : 'dark';
  const activeAccent = themeManager.getCurrentAccent();

  return {
    schema_version: 1,
    id: `noven-${baseTheme.id}`,
    name: baseTheme.name,
    variant,
    ui_tokens: {
      ...baseTheme.colors,
      '--accent': activeAccent,
    },
    syntax_tokens: {},
  };
}

export const NvThemeImporter: Component<NvThemeImporterProps> = (props) => {
  const [rawJson, setRawJson] = createSignal('');
  const [statusMessage, setStatusMessage] = createSignal<string | null>(null);
  const [statusKind, setStatusKind] = createSignal<'success' | 'error'>('success');
  const [activeThemeName, setActiveThemeName] = createSignal<string | null>(
    themeManager.getActiveNvTheme()?.name ?? null
  );
  let fileInputRef: HTMLInputElement | undefined;

  const validation = createMemo<NvThemeValidationResult | null>(() => {
    const text = rawJson();
    if (!text.trim()) return null;
    return parseNvThemeJson(text);
  });

  const canApply = createMemo(() => Boolean(validation()?.valid && validation()?.theme));

  const setFeedback = (kind: 'success' | 'error', message: string) => {
    setStatusKind(kind);
    setStatusMessage(message);
  };

  const handleFileChange = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const content = typeof evt.target?.result === 'string' ? evt.target.result : '';
      setRawJson(content);
      const res = parseNvThemeJson(content);
      if (res.valid && res.theme) {
        setFeedback('success', `Wczytano poprawny motyw „${res.theme.name}” (${file.name}).`);
      } else {
        setFeedback('error', `Błąd walidacji pliku ${file.name}. Sprawdź listę błędów poniżej.`);
      }
    };
    reader.onerror = () => {
      setFeedback('error', 'Nie udało się odczytać wybranego pliku .nvtheme.');
    };
    reader.readAsText(file);
    input.value = '';
  };

  const handleApply = () => {
    const res = parseNvThemeJson(rawJson());
    if (!res.valid || !res.theme) {
      setFeedback('error', res.errors[0] ?? 'Nieprawidłowy plik .nvtheme v1.');
      return;
    }

    try {
      const applied = applyNvThemeTokens(res.theme);
      setActiveThemeName(applied.name);
      setFeedback('success', `Zastosowano motyw „${applied.name}” (${applied.variant}).`);
      props.onThemeApplied?.(applied);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setFeedback('error', `Nie udało się zastosować motywu: ${detail}`);
    }
  };

  const handleExport = () => {
    try {
      const payload = buildActiveNvThemePayload();
      const serialized = serializeNvTheme(payload);
      setRawJson(serialized);

      if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof document !== 'undefined') {
        const blob = new Blob([serialized], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${payload.id}.nvtheme`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      }

      setFeedback('success', `Wyeksportowano motyw „${payload.name}” jako ${payload.id}.nvtheme.`);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setFeedback('error', `Błąd eksportu motywu: ${detail}`);
    }
  };

  const handleResetBuiltin = () => {
    themeManager.applyTheme(themeManager.getCurrentTheme(), themeManager.getCurrentAccent());
    setActiveThemeName(null);
    setFeedback('success', 'Przywrócono aktywny motyw wbudowany.');
  };

  return (
    <div
      class="settings-group"
      style={{
        border: '1px solid var(--border)',
        'border-radius': 'var(--radius-md)',
        padding: '14px',
        'background-color': 'var(--bg-primary)',
        display: 'flex',
        'flex-direction': 'column',
        gap: '10px',
      }}
    >
      <div
        style={{
          display: 'flex',
          'align-items': 'center',
          'justify-content': 'space-between',
          gap: '8px',
          'flex-wrap': 'wrap',
        }}
      >
        <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
          <Palette size={15} style={{ color: 'var(--accent)', 'flex-shrink': 0 }} />
          <div>
            <div class="settings-row-label" style={{ 'font-size': '13px' }}>
              Import / Eksport motywu (.nvtheme v1)
            </div>
            <div class="settings-row-hint">
              Walidacja bezpieczeństwa CSS i palety ANSI 16 przed zastosowaniem na żywo
            </div>
          </div>
        </div>

        <Show when={activeThemeName()}>
          {(name) => (
            <span
              style={{
                'font-size': '11px',
                'font-family': 'var(--font-mono)',
                color: 'var(--accent)',
                'background-color': 'var(--accent-subtle)',
                border: '1px solid var(--accent-border)',
                'border-radius': 'var(--radius-sm)',
                padding: '2px 8px',
              }}
            >
              Aktywny: {name()}
            </span>
          )}
        </Show>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".nvtheme,.json,application/json"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />

      <textarea
        class="form-control"
        rows={6}
        spellcheck={false}
        aria-label="Zawartość pliku .nvtheme JSON"
        placeholder='{"schema_version": 1, "id": "my-theme", "name": "My Theme", "variant": "dark", "ui_tokens": {"--accent": "#10b981"}, "syntax_tokens": {}}'
        value={rawJson()}
        onInput={(e) => {
          setRawJson(e.currentTarget.value);
          setStatusMessage(null);
        }}
        style={{
          width: '100%',
          'font-family': 'var(--font-mono)',
          'font-size': '11.5px',
          'line-height': '1.45',
          resize: 'vertical',
          'background-color': 'var(--bg-secondary)',
          color: 'var(--text-primary)',
          border: '1px solid var(--border)',
          'border-radius': 'var(--radius-sm)',
          padding: '8px 10px',
          'box-sizing': 'border-box',
        }}
      />

      <Show when={validation()}>
        {(res) => (
          <Show
            when={res().valid && res().theme}
            fallback={
              <div
                role="alert"
                style={{
                  display: 'flex',
                  'flex-direction': 'column',
                  gap: '4px',
                  padding: '8px 10px',
                  'border-radius': 'var(--radius-sm)',
                  border: '1px solid var(--error)',
                  'background-color': 'var(--bg-secondary)',
                  color: 'var(--error)',
                  'font-size': '12px',
                }}
              >
                <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'font-weight': 600 }}>
                  <AlertCircle size={14} style={{ 'flex-shrink': 0 }} />
                  <span>Nieprawidłowy motyw ({res().errors.length})</span>
                </div>
                <ul style={{ margin: '2px 0 0 18px', padding: 0, 'font-size': '11.5px' }}>
                  <For each={res().errors}>{(err) => <li>{err}</li>}</For>
                </ul>
              </div>
            }
          >
            {(theme) => (
              <div
                style={{
                  display: 'flex',
                  'align-items': 'center',
                  gap: '6px',
                  padding: '6px 10px',
                  'border-radius': 'var(--radius-sm)',
                  border: '1px solid var(--success)',
                  'background-color': 'var(--bg-secondary)',
                  color: 'var(--success)',
                  'font-size': '12px',
                }}
              >
                <CheckCircle2 size={14} style={{ 'flex-shrink': 0 }} />
                <span>
                  Poprawny schemat v1: <strong>{theme().name}</strong> ({theme().variant})
                </span>
              </div>
            )}
          </Show>
        )}
      </Show>

      <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex-wrap': 'wrap' }}>
        <button
          type="button"
          onClick={() => fileInputRef?.click()}
          style={{
            display: 'inline-flex',
            'align-items': 'center',
            gap: '6px',
            padding: '6px 10px',
            'font-size': '12px',
            'font-weight': 500,
            'border-radius': 'var(--radius-sm)',
            border: '1px solid var(--border)',
            'background-color': 'var(--bg-tertiary)',
            color: 'var(--text-primary)',
            cursor: 'pointer',
          }}
        >
          <Upload size={13} />
          Wczytaj plik
        </button>

        <button
          type="button"
          disabled={!canApply()}
          onClick={handleApply}
          style={{
            display: 'inline-flex',
            'align-items': 'center',
            gap: '6px',
            padding: '6px 12px',
            'font-size': '12px',
            'font-weight': 600,
            'border-radius': 'var(--radius-sm)',
            border: '1px solid var(--accent-border)',
            'background-color': canApply() ? 'var(--accent)' : 'var(--bg-tertiary)',
            color: canApply() ? 'var(--text-inverse)' : 'var(--text-muted)',
            cursor: canApply() ? 'pointer' : 'not-allowed',
            opacity: canApply() ? 1 : 0.7,
          }}
        >
          <CheckCircle2 size={13} />
          Zastosuj na żywo
        </button>

        <button
          type="button"
          onClick={handleExport}
          style={{
            display: 'inline-flex',
            'align-items': 'center',
            gap: '6px',
            padding: '6px 10px',
            'font-size': '12px',
            'font-weight': 500,
            'border-radius': 'var(--radius-sm)',
            border: '1px solid var(--border)',
            'background-color': 'var(--bg-tertiary)',
            color: 'var(--text-primary)',
            cursor: 'pointer',
          }}
        >
          <Download size={13} />
          Eksportuj aktywny
        </button>

        <Show when={activeThemeName()}>
          <button
            type="button"
            onClick={handleResetBuiltin}
            style={{
              display: 'inline-flex',
              'align-items': 'center',
              gap: '6px',
              padding: '6px 10px',
              'font-size': '12px',
              'font-weight': 500,
              'border-radius': 'var(--radius-sm)',
              border: '1px solid var(--border-subtle)',
              'background-color': 'transparent',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={13} />
            Przywróć wbudowany
          </button>
        </Show>
      </div>

      <Show when={statusMessage()}>
        {(msg) => (
          <div
            style={{
              'font-size': '11.5px',
              color: statusKind() === 'success' ? 'var(--success)' : 'var(--error)',
            }}
          >
            {msg()}
          </div>
        )}
      </Show>
    </div>
  );
};

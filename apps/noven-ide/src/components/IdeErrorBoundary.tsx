import { ErrorBoundary, Show, createSignal, type JSX } from 'solid-js';

export interface IdeErrorBoundaryProps {
  children: JSX.Element;
  onResetToWelcome?: () => void;
  title?: string;
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message || err.name || 'Nieznany błąd aplikacji';
  }
  if (typeof err === 'string' && err.trim() !== '') {
    return err.trim();
  }
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

function formatErrorDetails(err: unknown): string {
  if (err instanceof Error) {
    return err.stack ? `${err.name}: ${err.message}\n${err.stack}` : `${err.name}: ${err.message}`;
  }
  return formatErrorMessage(err);
}

export function IdeErrorBoundary(props: IdeErrorBoundaryProps) {
  const [copied, setCopied] = createSignal(false);

  const handleCopy = async (err: unknown) => {
    const details = formatErrorDetails(err);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(details);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      setCopied(false);
    }
  };

  return (
    <ErrorBoundary
      fallback={(err, reset) => (
        <div
          role="alert"
          style={{
            display: 'flex',
            'align-items': 'center',
            'justify-content': 'center',
            width: '100%',
            height: '100%',
            'min-height': '240px',
            padding: '24px',
            background: 'var(--ide-bg, var(--graph-bg, var(--bg-primary, #0a0a10)))',
            color: 'var(--ide-text, var(--text-primary, #e4e1e6))',
            'font-family': 'var(--font-ui, system-ui, sans-serif)',
          }}
        >
          <div
            style={{
              width: '100%',
              'max-width': '520px',
              padding: '24px',
              'border-radius': '12px',
              background: 'var(--ide-surface, var(--bg-secondary, #16161d))',
              border: '1px solid var(--ide-border, var(--border, #2a2a3a))',
              'box-shadow': '0 12px 32px rgba(0, 0, 0, 0.24)',
              display: 'flex',
              'flex-direction': 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', 'align-items': 'flex-start', gap: '12px' }}>
              <div
                aria-hidden="true"
                style={{
                  width: '36px',
                  height: '36px',
                  'border-radius': '8px',
                  display: 'inline-flex',
                  'align-items': 'center',
                  'justify-content': 'center',
                  'flex-shrink': '0',
                  border: '1px solid var(--ide-border, var(--border, #2a2a3a))',
                  background: 'var(--ide-bg, var(--graph-bg, rgba(127, 127, 127, 0.1)))',
                  color: 'var(--ide-accent, var(--accent, #6366f1))',
                }}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              </div>
              <div style={{ display: 'flex', 'flex-direction': 'column', gap: '4px', 'min-width': '0' }}>
                <h2
                  style={{
                    margin: '0',
                    'font-size': '16px',
                    'font-weight': '600',
                    color: 'var(--ide-text, var(--text-primary, #e4e1e6))',
                  }}
                >
                  {props.title ?? 'Wystąpił błąd w widoku IDE'}
                </h2>
                <p
                  style={{
                    margin: '0',
                    'font-size': '13px',
                    'line-height': '1.45',
                    color: 'var(--ide-muted, var(--text-secondary, #9ca3af))',
                  }}
                >
                  Ten panel napotkał nieoczekiwany problem podczas renderowania. Możesz ponowić próbę lub wrócić do ekranu startowego.
                </p>
              </div>
            </div>

            <div
              style={{
                padding: '12px',
                'border-radius': '8px',
                background: 'var(--ide-bg, var(--graph-bg, rgba(0, 0, 0, 0.25)))',
                border: '1px solid var(--ide-border, var(--border, #2a2a3a))',
                color: 'var(--ide-text, var(--text-primary, #e4e1e6))',
                'font-family': 'var(--font-mono, ui-monospace, SFMono-Regular, monospace)',
                'font-size': '12px',
                'line-height': '1.5',
                'word-break': 'break-word',
                'max-height': '140px',
                overflow: 'auto',
              }}
            >
              {formatErrorMessage(err)}
            </div>

            <div
              style={{
                display: 'flex',
                'flex-wrap': 'wrap',
                'align-items': 'center',
                'justify-content': 'space-between',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', 'flex-wrap': 'wrap', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setCopied(false);
                    reset();
                  }}
                  style={{
                    padding: '8px 14px',
                    'border-radius': '7px',
                    'font-size': '13px',
                    'font-weight': '600',
                    background: 'var(--ide-accent, var(--accent, #6366f1))',
                    color: '#ffffff',
                    border: '1px solid transparent',
                    cursor: 'pointer',
                  }}
                >
                  Spróbuj ponownie
                </button>

                <Show when={props.onResetToWelcome}>
                  <button
                    type="button"
                    onClick={() => {
                      setCopied(false);
                      props.onResetToWelcome?.();
                      reset();
                    }}
                    style={{
                      padding: '8px 14px',
                      'border-radius': '7px',
                      'font-size': '13px',
                      'font-weight': '500',
                      background: 'transparent',
                      color: 'var(--ide-text, var(--text-primary, #e4e1e6))',
                      border: '1px solid var(--ide-border, var(--border, #2a2a3a))',
                      cursor: 'pointer',
                    }}
                  >
                    Wróć do Welcome
                  </button>
                </Show>
              </div>

              <button
                type="button"
                onClick={() => void handleCopy(err)}
                style={{
                  padding: '8px 10px',
                  'border-radius': '7px',
                  'font-size': '12px',
                  'font-weight': '500',
                  background: 'transparent',
                  color: 'var(--ide-muted, var(--text-secondary, #9ca3af))',
                  border: '1px solid transparent',
                  cursor: 'pointer',
                }}
              >
                {copied() ? 'Skopiowano' : 'Kopiuj szczegóły'}
              </button>
            </div>
          </div>
        </div>
      )}
    >
      {props.children}
    </ErrorBoundary>
  );
}

export default IdeErrorBoundary;

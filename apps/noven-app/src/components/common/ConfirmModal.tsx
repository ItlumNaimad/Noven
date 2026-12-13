import { type Component, Show, createEffect, onCleanup } from 'solid-js';
import { AlertTriangle, Info, X } from 'lucide-solid';
import { confirmState, resolveConfirm } from '../../stores/confirmStore';

export const ConfirmModal: Component = () => {
  createEffect(() => {
    const active = confirmState();
    if (!active) return;

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        resolveConfirm(false);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        resolveConfirm(true);
      }
    };

    window.addEventListener('keydown', handleKey, true);
    onCleanup(() => window.removeEventListener('keydown', handleKey, true));
  });

  return (
    <Show when={confirmState()}>
      {(state) => {
        const isDanger = () => state().options.variant === 'danger';
        return (
          <div
            class="modal-overlay"
            style={{ 'z-index': 10500 }}
            onClick={() => resolveConfirm(false)}
          >
            <div
              class="modal-content"
              style={{ width: '440px', 'max-width': '92vw' }}
              role="alertdialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
            >
              <div class="modal-header">
                <div style={{ display: 'flex', 'align-items': 'center', gap: '10px' }}>
                  <div
                    style={{
                      width: '30px',
                      height: '30px',
                      'border-radius': '8px',
                      display: 'flex',
                      'align-items': 'center',
                      'justify-content': 'center',
                      background: isDanger() ? 'rgba(239, 68, 68, 0.15)' : 'var(--accent-subtle)',
                      border: `1px solid ${isDanger() ? 'rgba(239, 68, 68, 0.35)' : 'rgba(99, 102, 241, 0.35)'}`,
                      color: isDanger() ? '#f87171' : 'var(--accent)',
                    }}
                  >
                    <Show when={isDanger()} fallback={<Info size={16} />}>
                      <AlertTriangle size={16} />
                    </Show>
                  </div>
                  <h3 class="modal-title">{state().options.title}</h3>
                </div>
                <button
                  type="button"
                  class="modal-close-btn"
                  onClick={() => resolveConfirm(false)}
                  aria-label="Zamknij"
                >
                  <X size={16} />
                </button>
              </div>

              <div class="modal-body" style={{ 'white-space': 'pre-line', 'line-height': '1.55', color: 'var(--text-secondary)', 'font-size': '13.5px' }}>
                {state().options.message}
              </div>

              <div class="modal-footer">
                <Show when={!state().options.hideCancel}>
                  <button
                    type="button"
                    class="btn btn-secondary"
                    onClick={() => resolveConfirm(false)}
                  >
                    {state().options.cancelLabel}
                  </button>
                </Show>
                <button
                  type="button"
                  class={isDanger() ? 'btn btn-danger-solid' : 'btn btn-primary'}
                  onClick={() => resolveConfirm(true)}
                  autofocus
                >
                  {state().options.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        );
      }}
    </Show>
  );
};

import { type Component, type JSX, Show, createEffect, onCleanup } from 'solid-js';
import { X } from 'lucide-solid';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  headerIcon?: JSX.Element;
  width?: string;
  children: JSX.Element;
  footer?: JSX.Element;
  zIndex?: number;
}

/** Wspólny kontener okien dialogowych z obsługą Escape, przewijaniem i responsywnością. */
export const Modal: Component<ModalProps> = (props) => {
  createEffect(() => {
    if (!props.isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        props.onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    onCleanup(() => window.removeEventListener('keydown', handleKeyDown));
  });

  return (
    <Show when={props.isOpen}>
      <div
        class="modal-overlay"
        style={{ 'z-index': props.zIndex ?? 1000 }}
        onClick={props.onClose}
      >
        <div
          class="modal-content"
          role="dialog"
          aria-modal="true"
          style={{
            width: props.width || '560px',
            'max-width': '94vw',
            'max-height': '90vh',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <Show when={props.title}>
            <div class="modal-header">
              <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'min-width': 0 }}>
                {props.headerIcon}
                <h3 class="modal-title">{props.title}</h3>
              </div>
              <button
                type="button"
                class="modal-close-btn"
                onClick={props.onClose}
                aria-label="Zamknij okno"
              >
                <X size={16} />
              </button>
            </div>
          </Show>

          <div class="modal-body">{props.children}</div>

          <Show when={props.footer}>
            <div class="modal-footer">{props.footer}</div>
          </Show>
        </div>
      </div>
    </Show>
  );
};

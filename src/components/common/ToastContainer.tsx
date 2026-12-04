import { type Component, For, Show } from 'solid-js';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-solid';
import { toastStore, type ToastType } from '../../services/toastStore';
import '../../styles/toast.css';

export const ToastContainer: Component = () => {
  const renderIcon = (type: ToastType) => {
    switch (type) {
      case 'success':
        return <CheckCircle2 size={16} />;
      case 'warning':
        return <AlertTriangle size={16} />;
      case 'error':
        return <XCircle size={16} />;
      case 'info':
      default:
        return <Info size={16} />;
    }
  };

  return (
    <div class="toast-container" aria-live="polite">
      <For each={toastStore.toasts()}>
        {(item) => (
          <div class={`toast-item ${item.type}`}>
            <span class="toast-icon">{renderIcon(item.type)}</span>
            <span class="toast-message">{item.message}</span>
            <Show when={item.action}>
              {(action) => (
                <button
                  type="button"
                  class="toast-action-btn"
                  onClick={() => {
                    action().onClick();
                    toastStore.remove(item.id);
                  }}
                >
                  {action().label}
                </button>
              )}
            </Show>
            <button
              type="button"
              class="toast-close"
              onClick={() => toastStore.remove(item.id)}
              aria-label="Zamknij powiadomienie"
            >
              <X size={14} />
            </button>
          </div>
        )}
      </For>
    </div>
  );
};

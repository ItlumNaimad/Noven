import { type Component, For } from 'solid-js';
import { toastStore, type ToastType } from '../../services/toastStore';
import '../../styles/toast.css';

export const ToastContainer: Component = () => {
  const getIcon = (type: ToastType) => {
    switch (type) {
      case 'success':
        return '✓';
      case 'warning':
        return '⚠';
      case 'error':
        return '✕';
      case 'info':
      default:
        return 'ℹ';
    }
  };

  return (
    <div class="toast-container" aria-live="polite">
      <For each={toastStore.toasts()}>
        {(item) => (
          <div class={`toast-item ${item.type}`}>
            <span class="toast-icon">{getIcon(item.type)}</span>
            <span class="toast-message">{item.message}</span>
            <button
              class="toast-close"
              onClick={() => toastStore.remove(item.id)}
              aria-label="Zamknij powiadomienie"
            >
              &times;
            </button>
          </div>
        )}
      </For>
    </div>
  );
};

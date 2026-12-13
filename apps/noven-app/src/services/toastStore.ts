import { createSignal } from 'solid-js';

export type ToastType = 'success' | 'info' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
  durationMs?: number;
  action?: ToastAction;
}

const [toasts, setToasts] = createSignal<ToastItem[]>([]);

export const toastStore = {
  toasts,

  add(
    message: string,
    type: ToastType = 'info',
    durationMs: number = 3000,
    action?: ToastAction
  ) {
    const id = Math.random().toString(36).substring(2, 9);
    const item: ToastItem = { id, message, type, durationMs, action };

    setToasts((prev) => [...prev, item]);

    if (durationMs > 0) {
      setTimeout(() => {
        this.remove(id);
      }, durationMs);
    }

    return id;
  },

  success(message: string, durationMs?: number, action?: ToastAction) {
    return this.add(message, 'success', durationMs, action);
  },

  info(message: string, durationMs?: number, action?: ToastAction) {
    return this.add(message, 'info', durationMs, action);
  },

  warning(message: string, durationMs?: number, action?: ToastAction) {
    return this.add(message, 'warning', durationMs, action);
  },

  error(message: string, durationMs?: number, action?: ToastAction) {
    return this.add(message, 'error', durationMs, action);
  },

  remove(id: string) {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  },

  clear() {
    setToasts([]);
  },
};

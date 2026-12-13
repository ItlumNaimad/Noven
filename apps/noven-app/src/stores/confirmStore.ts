import { createSignal } from 'solid-js';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger';
  hideCancel?: boolean;
}

interface PendingConfirm {
  options: ConfirmOptions;
  resolve: (result: boolean) => void;
}

const [pending, setPending] = createSignal<PendingConfirm | null>(null);

export const confirmState = pending;

export function confirmAction(options: ConfirmOptions | string): Promise<boolean> {
  const normalized: ConfirmOptions =
    typeof options === 'string'
      ? {
          title: 'Potwierdzenie',
          message: options,
          confirmLabel: 'Potwierdź',
          cancelLabel: 'Anuluj',
          variant: 'danger',
        }
      : {
          title: options.title || 'Potwierdzenie',
          confirmLabel: options.confirmLabel || 'Potwierdź',
          cancelLabel: options.cancelLabel || 'Anuluj',
          variant: options.variant || 'danger',
          hideCancel: options.hideCancel ?? false,
          message: options.message,
        };

  return new Promise<boolean>((resolve) => {
    setPending({ options: normalized, resolve });
  });
}

export function resolveConfirm(value: boolean): void {
  const current = pending();
  if (current) {
    setPending(null);
    current.resolve(value);
  }
}

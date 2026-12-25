export type ChecklistAutosaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

export interface ChecklistAutosaveOptions<T = string> {
  /** Debounce delay in milliseconds before persisting. Defaults to 500ms. */
  delayMs?: number;
  /** Optional delay in milliseconds before resetting 'saved' back to 'idle'. Defaults to 0 (no auto-reset). */
  savedResetMs?: number;
  /** Async or sync persistence callback invoked with the latest scheduled value. */
  onSave: (value: T) => Promise<void> | void;
  /** Optional listener notified whenever the autosave status changes. */
  onStatusChange?: (status: ChecklistAutosaveStatus, error?: unknown) => void;
}

export interface ChecklistAutosaveController<T = string> {
  schedule: (value: T) => void;
  flush: () => Promise<void>;
  cancel: () => void;
  getStatus: () => ChecklistAutosaveStatus;
  hasPending: () => boolean;
}

/**
 * Reusable debounced autosave controller for checklist mutations.
 *
 * Uses a monotonically increasing version counter so overlapping async saves
 * or calls to `cancel()` never allow a stale completion to clobber newer state.
 */
export function createChecklistAutosaveController<T = string>(
  options: ChecklistAutosaveOptions<T>
): ChecklistAutosaveController<T> {
  const delayMs = options.delayMs ?? 500;
  const savedResetMs = options.savedResetMs ?? 0;

  let status: ChecklistAutosaveStatus = 'idle';
  let timer: ReturnType<typeof setTimeout> | null = null;
  let savedResetTimer: ReturnType<typeof setTimeout> | null = null;
  let hasPendingValue = false;
  let pendingValue: T | undefined;
  let version = 0;

  const clearDebounceTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const clearSavedResetTimer = () => {
    if (savedResetTimer !== null) {
      clearTimeout(savedResetTimer);
      savedResetTimer = null;
    }
  };

  const setStatus = (next: ChecklistAutosaveStatus, error?: unknown) => {
    status = next;
    options.onStatusChange?.(next, error);
  };

  const flush = async (): Promise<void> => {
    clearDebounceTimer();
    if (!hasPendingValue) return;

    const valueToSave = pendingValue as T;
    const saveVersion = version;
    hasPendingValue = false;
    pendingValue = undefined;
    clearSavedResetTimer();
    setStatus('saving');

    try {
      await options.onSave(valueToSave);
      if (saveVersion !== version) return;
      setStatus('saved');
      if (savedResetMs > 0) {
        savedResetTimer = setTimeout(() => {
          savedResetTimer = null;
          if (saveVersion === version && status === 'saved') {
            setStatus('idle');
          }
        }, savedResetMs);
      }
    } catch (err) {
      if (saveVersion !== version) return;
      setStatus('error', err);
    }
  };

  const schedule = (value: T): void => {
    clearDebounceTimer();
    clearSavedResetTimer();
    version += 1;
    pendingValue = value;
    hasPendingValue = true;
    setStatus('pending');
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, delayMs);
  };

  const cancel = (): void => {
    clearDebounceTimer();
    clearSavedResetTimer();
    version += 1;
    hasPendingValue = false;
    pendingValue = undefined;
    if (status !== 'idle') {
      setStatus('idle');
    }
  };

  return {
    schedule,
    flush,
    cancel,
    getStatus: () => status,
    hasPending: () => hasPendingValue,
  };
}

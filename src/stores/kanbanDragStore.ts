import { createSignal } from 'solid-js';

// Centralny store stanu przeciągania atomów zadań w Kanbanie
export const [draggedTaskId, setDraggedTaskId] = createSignal<string | null>(null);
let globalDragTimer: any = null;

export function startDraggingTask(taskId: string) {
  if (globalDragTimer) {
    clearTimeout(globalDragTimer);
    globalDragTimer = null;
  }
  setDraggedTaskId(taskId);
}

export function endDraggingTask() {
  // Bezpieczne opóźnienie 200ms zapobiega wyzerowaniu ID przed zdarzeniem drop w WebView2
  if (globalDragTimer) clearTimeout(globalDragTimer);
  globalDragTimer = setTimeout(() => {
    setDraggedTaskId(null);
    globalDragTimer = null;
  }, 200);
}

export function clearDraggingTaskImmediate() {
  if (globalDragTimer) {
    clearTimeout(globalDragTimer);
    globalDragTimer = null;
  }
  setDraggedTaskId(null);
}

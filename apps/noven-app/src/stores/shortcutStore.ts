import { createSignal } from 'solid-js';

export interface ShortcutDefinition {
  id: string;
  label: string;
  category: 'Aplikacja' | 'Nawigacja' | 'Zadania' | 'Edytor' | 'AI';
  defaultKey: string;
  currentKey: string;
  description?: string;
}

export const DEFAULT_SHORTCUTS: ShortcutDefinition[] = [
  {
    id: 'open_command_palette',
    label: 'Paleta Komend',
    category: 'Nawigacja',
    defaultKey: 'Ctrl+K',
    currentKey: 'Ctrl+K',
    description: 'Błyskawiczne wyszukiwanie i uruchamianie akcji',
  },
  {
    id: 'open_settings',
    label: 'Ustawienia i AI Matrix',
    category: 'Aplikacja',
    defaultKey: 'Ctrl+,',
    currentKey: 'Ctrl+,',
    description: 'Konfiguracja motywów, integracji LLM i parametrów',
  },
  {
    id: 'open_quick_task',
    label: 'Szybkie Nowe Zadanie',
    category: 'Zadania',
    defaultKey: 'Ctrl+Shift+N',
    currentKey: 'Ctrl+Shift+N',
    description: 'Okno szybkiego tworzenia taska z dowolnego miejsca',
  },
  {
    id: 'open_noven_lite',
    label: 'Noven Lite (Edytor Zen)',
    category: 'Edytor',
    defaultKey: 'Ctrl+Shift+L',
    currentKey: 'Ctrl+Shift+L',
    description: 'Szybki bezrozproszeniowy czytnik i edytor notatek',
  },
  {
    id: 'open_novus',
    label: 'Agent Novus AI',
    category: 'AI',
    defaultKey: 'Ctrl+Shift+A',
    currentKey: 'Ctrl+Shift+A',
    description: 'Otwiera panel agenta i czat multispektralny',
  },
  {
    id: 'new_project',
    label: 'Nowy Projekt',
    category: 'Aplikacja',
    defaultKey: 'Ctrl+N',
    currentKey: 'Ctrl+N',
    description: 'Kreator nowego projektu w Noven',
  },
  {
    id: 'save_document',
    label: 'Zapisz Dokument / Notatkę',
    category: 'Edytor',
    defaultKey: 'Ctrl+S',
    currentKey: 'Ctrl+S',
    description: 'Zapisuje zmiany w bieżącym pliku .nvt do bazy',
  },
  {
    id: 'toggle_sidebar',
    label: 'Przełącz Pasek Boczny',
    category: 'Nawigacja',
    defaultKey: 'Ctrl+B',
    currentKey: 'Ctrl+B',
    description: 'Zwija lub rozwija główny panel nawigacyjny',
  },
  {
    id: 'nav_home',
    label: 'Ekran Główny / Pulpit',
    category: 'Nawigacja',
    defaultKey: 'Alt+0',
    currentKey: 'Alt+0',
    description: 'Powrót do ekranu startowego projektów',
  },
  {
    id: 'nav_kanban',
    label: 'Widok: Tablica Kanban',
    category: 'Nawigacja',
    defaultKey: 'Alt+1',
    currentKey: 'Alt+1',
    description: 'Przełącza aktywną zakładkę na Kanban',
  },
  {
    id: 'nav_notes',
    label: 'Widok: Notatki NovumText',
    category: 'Nawigacja',
    defaultKey: 'Alt+2',
    currentKey: 'Alt+2',
    description: 'Przełącza aktywną zakładkę na Notatki',
  },
  {
    id: 'nav_charts',
    label: 'Widok: Wykresy i Metryki',
    category: 'Nawigacja',
    defaultKey: 'Alt+3',
    currentKey: 'Alt+3',
    description: 'Przełącza aktywną zakładkę na Wykresy',
  },
  {
    id: 'nav_graph',
    label: 'Widok: Graf Wiedzy',
    category: 'Nawigacja',
    defaultKey: 'Alt+4',
    currentKey: 'Alt+4',
    description: 'Przełącza aktywną zakładkę na Graf Powiązań',
  },
  {
    id: 'nav_sprints',
    label: 'Widok: Planowanie Sprintów',
    category: 'Nawigacja',
    defaultKey: 'Alt+5',
    currentKey: 'Alt+5',
    description: 'Przełącza aktywną zakładkę na Sprinty',
  },
  {
    id: 'nav_table',
    label: 'Widok: Tabela Wszystkich Zadań',
    category: 'Nawigacja',
    defaultKey: 'Alt+6',
    currentKey: 'Alt+6',
    description: 'Przełącza aktywną zakładkę na Tabelę Zadań',
  },
  {
    id: 'nav_calendar',
    label: 'Widok: Kalendarz Projektu',
    category: 'Nawigacja',
    defaultKey: 'Alt+7',
    currentKey: 'Alt+7',
    description: 'Przełącza aktywną zakładkę na Kalendarz projektu',
  },
  {
    id: 'nav_timeline',
    label: 'Widok: Terminarz i Oś Czasu',
    category: 'Nawigacja',
    defaultKey: 'Alt+8',
    currentKey: 'Alt+8',
    description: 'Przełącza aktywną zakładkę na Oś Czasu',
  },
  {
    id: 'toggle_pomodoro',
    label: 'Start / Pauza Pomodoro',
    category: 'Aplikacja',
    defaultKey: 'Alt+P',
    currentKey: 'Alt+P',
    description: 'Uruchamia lub wstrzymuje globalny timer Pomodoro',
  },
];

const STORAGE_KEY = 'noven_custom_shortcuts';

function loadStoredShortcuts(): ShortcutDefinition[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const overrides: Record<string, string> = JSON.parse(raw);
      return DEFAULT_SHORTCUTS.map((sc) => ({
        ...sc,
        currentKey: overrides[sc.id] || sc.defaultKey,
      }));
    }
  } catch (e) {
    console.error('Failed to load custom shortcuts:', e);
  }
  return DEFAULT_SHORTCUTS;
}

export const [shortcuts, setShortcuts] = createSignal<ShortcutDefinition[]>(loadStoredShortcuts());

export function getShortcutKey(actionId: string): string {
  const sc = shortcuts().find((s) => s.id === actionId);
  return sc ? sc.currentKey : '';
}

export function updateShortcutKey(actionId: string, newKey: string): void {
  const updated = shortcuts().map((s) =>
    s.id === actionId ? { ...s, currentKey: newKey.trim() } : s
  );
  setShortcuts(updated);

  const overrides: Record<string, string> = {};
  updated.forEach((s) => {
    if (s.currentKey !== s.defaultKey) {
      overrides[s.id] = s.currentKey;
    }
  });

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
  } catch (e) {
    console.error('Failed to persist shortcuts:', e);
  }
}

export function resetAllShortcuts(): void {
  setShortcuts(DEFAULT_SHORTCUTS);
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (e) {
    console.error('Failed to reset shortcuts:', e);
  }
}

/**
 * Normalizuje KeyboardEvent do postaci np. "Ctrl+K", "Ctrl+Shift+N", "Alt+1"
 */
export function formatKeyboardEvent(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  let key = e.key;
  if (key === 'Control' || key === 'Alt' || key === 'Shift' || key === 'Meta') {
    return parts.join('+');
  }

  if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toUpperCase();

  parts.push(key);
  return parts.join('+');
}

/**
 * Sprawdza czy dany KeyboardEvent pasuje do akcji o identyfikatorze actionId
 */
export function matchesShortcut(e: KeyboardEvent, actionId: string): boolean {
  const currentKey = getShortcutKey(actionId);
  if (!currentKey) return false;

  const eventCombo = formatKeyboardEvent(e);
  return eventCombo.toLowerCase() === currentKey.toLowerCase();
}

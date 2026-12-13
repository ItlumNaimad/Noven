import { createSignal } from 'solid-js';

export interface SlashCommand {
  id: string;
  trigger: string;       // Słowo kluczowe po ukośniku, np. "tip", "task", "table"
  title: string;
  subtitle: string;
  badge: string;
  badgeColor?: string;
  iconType:
    | 'tip'
    | 'info'
    | 'warn'
    | 'error'
    | 'table'
    | 'chart'
    | 'code'
    | 'image'
    | 'box'
    | 'column'
    | 'atom'
    | 'note'
    | 'hash';
  template: string;      // Treść do wstawienia
  isCustom?: boolean;
}

export const BUILTIN_SLASH_COMMANDS: SlashCommand[] = [
  {
    id: 'cmd-task',
    trigger: 'task',
    title: 'Zadanie z tablicy Kanban',
    subtitle: 'Wstawia pozycję checklisty powiązaną z bazą SQLite',
    badge: 'NVT Task',
    badgeColor: '56, 189, 248',
    iconType: 'column',
    template: '+[] Nowe zadanie @task{}',
  },
  {
    id: 'cmd-tip',
    trigger: 'tip',
    title: 'Wskazówka (Callout Tip)',
    subtitle: 'Wyróżnienie informacyjne z jasną poradą',
    badge: 'Tip',
    badgeColor: '56, 189, 248',
    iconType: 'tip',
    template: ':::callout[tip]{title="Wskazówka"}\nTutaj wpisz treść wskazówki lub najlepszą praktykę...\n:::',
  },
  {
    id: 'cmd-note',
    trigger: 'note',
    title: 'Informacja (Callout Info)',
    subtitle: 'Neutralny blok wyróżniony z ikoną info',
    badge: 'Info',
    badgeColor: '129, 140, 248',
    iconType: 'info',
    template: ':::callout[info]{title="Informacja"}\nWażna notatka kontekstowa dla zespołu...\n:::',
  },
  {
    id: 'cmd-warn',
    trigger: 'warn',
    title: 'Ostrzeżenie (Callout Warning)',
    subtitle: 'Bursztynowy blok ostrzegawczy',
    badge: 'Warning',
    badgeColor: '245, 158, 11',
    iconType: 'warn',
    template: ':::callout[warning]{title="Ostrzeżenie"}\nUwaga na potencjalne ryzyko lub wyjątek...\n:::',
  },
  {
    id: 'cmd-error',
    trigger: 'error',
    title: 'Krytyczny Rygor (Callout Danger)',
    subtitle: 'Czerwony alert dla krytycznych zasad i błędów',
    badge: 'Danger',
    badgeColor: '244, 63, 94',
    iconType: 'error',
    template: ':::callout[danger]{title="Krytyczny Rygor"}\nNaruszenie tego paradygmatu skutkuje błędem krytycznym...\n:::',
  },
  {
    id: 'cmd-success',
    trigger: 'success',
    title: 'Sukces (Callout Success)',
    subtitle: 'Zielony callout potwierdzający wykonanie zadania',
    badge: 'Success',
    badgeColor: '16, 185, 129',
    iconType: 'tip',
    template: ':::callout[success]{title="Sukces"}\nZadanie lub etap wdrożenia zakończony pomyślnie.\n:::',
  },
  {
    id: 'cmd-table',
    trigger: 'table',
    title: 'Tabela Markdown / NVT',
    subtitle: 'Formatowana siatka danych z nagłówkami',
    badge: 'Tabela',
    badgeColor: '16, 185, 129',
    iconType: 'table',
    template: '| Kolumna 1 | Kolumna 2 | Status |\n| :--- | :--- | :---: |\n| Element A | Wartość 1 | Gotowe |\n| Element B | Wartość 2 | W toku |',
  },
  {
    id: 'cmd-burndown',
    trigger: 'burndown',
    title: 'Wykres Burndown (Spalanie)',
    subtitle: 'Interaktywny wykres postępu bieżącego sprintu',
    badge: 'Wykres',
    badgeColor: '168, 85, 247',
    iconType: 'chart',
    template: 'burndown{\n  labels: ["Pn", "Wt", "Śr", "Cz", "Pt"],\n  ideal: [40, 32, 24, 16, 8, 0],\n  actual: [40, 36, 28, 19]\n}',
  },
  {
    id: 'cmd-bar',
    trigger: 'bar',
    title: 'Wykres Słupkowy (Bar Graph)',
    subtitle: 'Wykres dystrybucji lub alokacji zasobów',
    badge: 'Wykres',
    badgeColor: '168, 85, 247',
    iconType: 'chart',
    template: 'bar_graph{\n  title: "Alokacja Zadań",\n  "Backend": 14,\n  "Frontend": 22,\n  "DevOps": 6\n}',
  },
  {
    id: 'cmd-code',
    trigger: 'code',
    title: 'Blok Kodu Źródłowego',
    subtitle: 'Blok kodu z podświetlaniem składni',
    badge: 'Code',
    badgeColor: '226, 232, 240',
    iconType: 'code',
    template: '```rust\n// Kod źródłowy Noven\npub fn execute() {\n    println!("Noven Ready");\n}\n```',
  },
  {
    id: 'cmd-box',
    trigger: 'box',
    title: 'Panel Kontenera (Box Glow)',
    subtitle: 'Nowoczesny boks z poświatą neonową i tytułem',
    badge: 'Box',
    badgeColor: '192, 132, 252',
    iconType: 'box',
    template: ':::box[glow]{title="Panel Informacyjny"}\nWpisz zawartość wyróżnionego panelu modułowego...\n:::',
  },
  {
    id: 'cmd-link',
    trigger: 'link',
    title: 'Odnośnik do Notatki p{}',
    subtitle: 'Interaktywny punkt grafu wiedzy',
    badge: 'Link',
    badgeColor: '56, 189, 248',
    iconType: 'note',
    template: 'p{}',
  },
  {
    id: 'cmd-wiki',
    trigger: 'wiki',
    title: 'Wikilink [[...]]',
    subtitle: 'Dwukierunkowe powiązanie Obsidian-style',
    badge: 'Wikilink',
    badgeColor: '168, 85, 247',
    iconType: 'note',
    template: '[[]]',
  },
  {
    id: 'cmd-divider',
    trigger: 'hr',
    title: 'Linia Pozioma (Separator)',
    subtitle: 'Dyskretny separator wizualny między sekcjami',
    badge: 'Divider',
    badgeColor: '148, 163, 184',
    iconType: 'hash',
    template: '---\n',
  },
  {
    id: 'cmd-mermaid',
    trigger: 'mermaid',
    title: 'Diagram Mermaid',
    subtitle: 'Wstaw blok diagramu Mermaid (graf, sekwencja, stany)',
    badge: 'Mermaid',
    badgeColor: '56, 189, 248',
    iconType: 'chart',
    template: '```mermaid\ngraph TD\n    A[Początek] --> B{Decyzja}\n    B -->|Tak| C[Sukces]\n    B -->|Nie| D[Koniec]\n```\n',
  },
  {
    id: 'cmd-align-center',
    trigger: 'center',
    title: 'Wyśrodkowanie Tekstu',
    subtitle: 'Blok tekstu wyśrodkowany na stronie (center{...})',
    badge: 'Wyrównanie',
    badgeColor: '129, 140, 248',
    iconType: 'tip',
    template: 'center{\nWyśrodkowany tekst dokumentu...\n}\n',
  },
  {
    id: 'cmd-align-right',
    trigger: 'right',
    title: 'Wyrównanie do Prawej',
    subtitle: 'Blok tekstu wyrównany do prawej (right{...})',
    badge: 'Wyrównanie',
    badgeColor: '129, 140, 248',
    iconType: 'tip',
    template: 'right{\nTekst wyrównany do prawej krawędzi...\n}\n',
  },
  {
    id: 'cmd-align-justify',
    trigger: 'justify',
    title: 'Wypełnienie / Wyjustowanie',
    subtitle: 'Tekst wyjustowany do obu marginesów (justify{...})',
    badge: 'Wyrównanie',
    badgeColor: '129, 140, 248',
    iconType: 'tip',
    template: 'justify{\nTreść wyjustowana do obu krawędzi kolumny czytnika...\n}\n',
  },
  {
    id: 'cmd-align-left',
    trigger: 'left',
    title: 'Wyrównanie do Lewej',
    subtitle: 'Blok tekstu od lewej krawędzi (left{...})',
    badge: 'Wyrównanie',
    badgeColor: '129, 140, 248',
    iconType: 'tip',
    template: 'left{\nTekst od lewej krawędzi...\n}\n',
  },
  {
    id: 'cmd-image',
    trigger: 'image',
    title: 'Obrazek NVT (ze skalowaniem)',
    subtitle: 'Wstaw grafikę z parametrami scale, width, align i shadow',
    badge: 'Obrazek',
    badgeColor: '56, 189, 248',
    iconType: 'image',
    template: 'image{src="https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800", width=520, align=center, scale=1.0, shadow=true, radius=10}\n',
  },
];

const STORAGE_KEY = 'noven_custom_slash_commands';

function loadStoredCustomCommands(): SlashCommand[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch (e) {
    console.error('Failed to load custom slash commands from localStorage:', e);
  }
  return [];
}

const [customCommands, setCustomCommands] = createSignal<SlashCommand[]>(loadStoredCustomCommands());

export function getCustomCommands(): SlashCommand[] {
  return customCommands();
}

export function getAllSlashCommands(): SlashCommand[] {
  return [...BUILTIN_SLASH_COMMANDS, ...customCommands()];
}

export function addCustomCommand(cmd: Omit<SlashCommand, 'id' | 'isCustom'>): SlashCommand {
  const newCmd: SlashCommand = {
    ...cmd,
    id: `custom-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    isCustom: true,
  };
  const updated = [...customCommands(), newCmd];
  setCustomCommands(updated);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('Failed to save custom command:', e);
  }
  return newCmd;
}

export function updateCustomCommand(id: string, updates: Partial<SlashCommand>): void {
  const updated = customCommands().map((c) => (c.id === id ? { ...c, ...updates } : c));
  setCustomCommands(updated);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('Failed to update custom command:', e);
  }
}

export function deleteCustomCommand(id: string): void {
  const updated = customCommands().filter((c) => c.id !== id);
  setCustomCommands(updated);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('Failed to delete custom command:', e);
  }
}

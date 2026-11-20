#!/usr/bin/env node

/**
 * Noven MCP (Model Context Protocol) Server v2.1
 * Pełna integracja środowiska Noven z agentami AI: Antigravity, Claude Desktop, Cursor, Freebuff, Kimi.
 * Umożliwia pełne sterowanie projektami, zadaniami (Kanban & planowanie), sprintami,
 * wydarzeniami kalendarza (przedziały godzinowe, wydarzenia wielodniowe, harmonogram tygodnia, Kokpit),
 * dokumentami .nvt (@event{}, calendar{}, @task{}), grafem wiedzy, analityką Pryzmat, blokadami oraz Git/Vault.
 */

import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

function getNovenDataDir() {
  if (process.env.NOVEN_HOME) {
    return process.env.NOVEN_HOME;
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'noven');
  }
  return path.join(os.homedir(), '.local', 'share', 'noven');
}

function getNovenApiConfig() {
  const dataDir = getNovenDataDir();
  let port = process.env.NOVEN_API_PORT;
  let token = process.env.NOVEN_API_TOKEN;

  if (!port) {
    const portFile = path.join(dataDir, '.api_port');
    if (fs.existsSync(portFile)) {
      try {
        port = fs.readFileSync(portFile, 'utf8').trim();
      } catch {}
    }
  }

  if (!token) {
    const tokenFile = path.join(dataDir, '.api_token');
    if (fs.existsSync(tokenFile)) {
      try {
        token = fs.readFileSync(tokenFile, 'utf8').trim();
      } catch {}
    }
  }

  return { port: port || '48901', token: token || '' };
}

function buildQuery(params) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

async function callNovenApi(endpoint, options = {}) {
  const { port, token } = getNovenApiConfig();
  const url = `http://127.0.0.1:${port}${endpoint}`;

  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const response = await fetch(url, {
      ...options,
      headers,
    });

    if (!response.ok) {
      const errText = await response.text();
      return {
        error: true,
        status: response.status,
        message: `Błąd Noven API (${response.status}): ${errText}`,
      };
    }

    return await response.json();
  } catch (err) {
    return {
      error: true,
      message: `Nie można połączyć się z aplikacją Noven na porcie ${port}. Upewnij się, że Noven jest uruchomiony. (${err.message})`,
    };
  }
}

const NVT_SYNTAX_GUIDE = `# NovumText (.nvt) — Szybka ściągawka dla agenta AI
- Nagłówki: # H1, ## H2, ### H3, #### H4 z opcjonalną kotwicą @id{moj-slug}
- Formatowanie inline: *{bold}, /{italic}, __{underline}, ~{strike}, c{cyan}[tekst], \`code\`
- Nowa linia wymuszona: \\n (sekwencja ukośnik + n generuje <br />)
- Checkboxy lokalne: +[] otwarte, +[x] ukończone, +[/] w toku, +[~] anulowane
- Zadania Kanban Live: +[] Tytuł @task{column="To Do", priority=high, est="2h"}
- Wydarzenia Kalendarza Live:
  - Odnośnik inline do wydarzenia: @event{short_id} lub @event{Tytuł} lub @event{short_id|Własna etykieta}
  - Osadzony blok harmonogramu: calendar{days=14, project="current", limit=8, title="Nadchodzące wydarzenia"}
- Wykresy live z SQLite: burndown{sprint="active"}, progress_bar{sprint="active"}, bar_graph{days=7}, circle_graph{title="Status"}
- Callouty: note{...}, tip{...}, warn{...}, error{...}, box{label="...", border=#6366f1}
- Powiązania grafu: [[Tytuł Notatki]], p{notatka#sekcja | alias}
- Tabele zaawansowane: table{border=1} [!Nagłówek! | Kolumna] [dane |> | v] [|^ | dane]
`;

export const TOOLS = [
  // --- SYSTEM, SCHEMA & LOCKS ---
  {
    name: 'noven_get_status',
    description: 'Pobiera stan działania aplikacji Noven, wersję i listę otwartych projektów.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'noven_inspect_schema',
    description: 'Pobiera bezpiecznie strukturę schematu tabel i kolumn bazy SQLite projektu (zastępuje blokowane zapytania PRAGMA).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'noven_list_locks',
    description: 'Zwraca listę aktywnych blokad plików/zasobów zarezerwowanych przez agentów AI (AGENTS.md).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'noven_acquire_lock',
    description: 'Rezerwuje wyłączną blokadę na pliku lub podkatalogu przed jego modyfikacją (system lockowania z TTL).',
    inputSchema: {
      type: 'object',
      properties: {
        resource: { type: 'string', description: 'Ścieżka zasobu/pliku np. src-tauri/src/db/' },
        locked_by: { type: 'string', description: 'Nazwa agenta np. antigravity, freebuff, kimi, mcp' },
        ttl_seconds: { type: 'number', description: 'Czas wygaśnięcia blokady w sekundach (domyślnie 7200)' },
        force: { type: 'boolean', description: 'Wymuś przejęcie istniejącej blokady' },
      },
      required: ['resource', 'locked_by'],
    },
  },
  {
    name: 'noven_release_lock',
    description: 'Zwalnia blokadę zasobu po zakończeniu prac agenta.',
    inputSchema: {
      type: 'object',
      properties: {
        resource: { type: 'string', description: 'Ścieżka zasobu do zwolnienia' },
        locked_by: { type: 'string', description: 'Nazwa agenta zwalniającego blokadę' },
        force: { type: 'boolean', description: 'Wymuś zwolnienie niezależnie od właściciela' },
      },
      required: ['resource'],
    },
  },

  // --- PROJECTS ---
  {
    name: 'noven_list_projects',
    description: 'Zwraca listę wszystkich projektów w Noven wraz z ich identyfikatorami, katalogami Vault, terminami oddania i opisami.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'noven_get_project',
    description: 'Pobiera szczegółowe metadane wybranego projektu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_create_project',
    description: 'Tworzy nowy projekt w aplikacji Noven z opcjonalnym powiązaniem z lokalnym katalogiem Vault i terminem oddania.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Nazwa projektu' },
        short_desc: { type: 'string', description: 'Krótki opis projektu' },
        color: { type: 'string', description: 'Kolor akcentu projektu (kod HEX, np. #6366f1)' },
        has_sprints: { type: 'boolean', description: 'Czy projekt używa sprintów Scrum' },
        project_dir: { type: 'string', description: 'Ścieżka do fizycznego katalogu Vault (np. C:/Dropbox/MojProjekt)' },
        target_date: { type: 'string', description: 'Termin oddania projektu (RRRR-MM-DD)' },
      },
      required: ['name'],
    },
  },
  {
    name: 'noven_update_project',
    description: 'Aktualizuje nazwę, opis, kolor, tryb sprintów, ścieżkę Vault lub termin oddania projektu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        name: { type: 'string' },
        short_desc: { type: 'string' },
        color: { type: 'string' },
        has_sprints: { type: 'boolean' },
        project_dir: { type: 'string' },
        target_date: { type: 'string', description: 'Termin oddania (RRRR-MM-DD lub pusty string aby usunąć)' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_set_project_target_date',
    description: 'Ustawia lub czyści twardy termin oddania projektu (widoczny w Kokpicie i Kalendarzu projektu).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        target_date: { type: ['string', 'null'], description: 'Data RRRR-MM-DD lub null aby wyczyścić' },
      },
      required: ['project_id'],
    },
  },

  // --- KANBAN & TASKS ---
  {
    name: 'noven_list_columns',
    description: 'Pobiera listę kolumn tablicy Kanban (np. Backlog, To Do, In Progress, Review, Done).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_list_tasks',
    description: 'Zwraca listę zadań na tablicy Kanban dla wskazanego projektu (opcjonalnie filtrując po kolumnie lub sprincie).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        column_id: { type: 'string', description: 'Opcjonalny filtr po ID kolumny' },
        sprint_id: { type: 'string', description: 'Opcjonalny filtr po ID sprintu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_get_task',
    description: 'Pobiera szczegóły pojedynczego zadania po ID lub short_id.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        task_id: { type: 'string', description: 'UUID zadania lub 4-znakowe short_id' },
      },
      required: ['project_id', 'task_id'],
    },
  },
  {
    name: 'noven_get_kanban_board',
    description: 'Pobiera kompletną tablicę Kanban (kolumny z pogrupowanymi i posortowanymi zadaniami) w jednym zapytaniu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_create_task',
    description: 'Tworzy nowe zadanie w wybranej kolumnie projektu Noven (obsługuje column_id lub column_name np. "To Do", "Backlog").',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        column_id: { type: 'string', description: 'ID kolumny Kanbanu (opcjonalne jeśli podano column_name)' },
        column_name: { type: 'string', description: 'Nazwa kolumny Kanbanu (np. "To Do", "Backlog", "In Progress", "Done")' },
        title: { type: 'string', description: 'Tytuł zadania' },
        description: { type: 'string', description: 'Opis zadania (obsługuje Markdown/NVT)' },
        priority: {
          type: 'string',
          enum: ['none', 'low', 'medium', 'high', 'critical'],
          description: 'Priorytet zadania',
        },
        estimated_hours: { type: 'number', description: 'Szacowany czas wykonania w godzinach' },
        due_date: { type: 'string', description: 'Termin wykonania (RRRR-MM-DD)' },
        scheduled_date: { type: 'string', description: 'Zaplanowany dzień pracy nad zadaniem w Kokpicie/Planerze (RRRR-MM-DD)' },
        sprint_id: { type: 'string', description: 'Opcjonalne ID sprintu' },
      },
      required: ['project_id', 'title'],
    },
  },
  {
    name: 'noven_update_task',
    description: 'Aktualizuje tytuł, opis, priorytet, estymację, terminy (due_date, scheduled_date) lub kolumnę istniejącego zadania.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        task_id: { type: 'string', description: 'UUID lub short_id zadania' },
        title: { type: 'string', description: 'Nowy tytuł zadania' },
        description: { type: 'string', description: 'Nowy opis' },
        priority: { type: 'string', enum: ['none', 'low', 'medium', 'high', 'critical'] },
        estimated_hours: { type: 'number' },
        actual_hours: { type: 'number' },
        due_date: { type: 'string', description: 'RRRR-MM-DD lub "" aby wyczyścić' },
        scheduled_date: { type: 'string', description: 'RRRR-MM-DD lub "" aby wyczyścić' },
        sprint_id: { type: 'string', description: 'ID sprintu lub "none"' },
        column_id: { type: 'string', description: 'Nowe ID kolumny Kanbanu' },
      },
      required: ['project_id', 'task_id'],
    },
  },
  {
    name: 'noven_move_task',
    description: 'Przenosi zadanie do innej kolumny Kanbanu (obsługuje target_column_id / new_column_id lub target_column_name np. "Done").',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        task_id: { type: 'string', description: 'UUID lub short_id zadania' },
        target_column_id: { type: 'string', description: 'ID docelowej kolumny Kanban' },
        new_column_id: { type: 'string', description: 'Alias dla target_column_id' },
        target_column_name: { type: 'string', description: 'Nazwa docelowej kolumny Kanban (np. "Done", "Review", "In Progress")' },
        sort_order: { type: 'number', description: 'Opcjonalna pozycja w kolumnie' },
      },
      required: ['project_id', 'task_id'],
    },
  },
  {
    name: 'noven_schedule_task',
    description: 'Planuje lub odpina zadanie na konkretny dzień (RRRR-MM-DD) w Kokpicie Dnia i Planie Tygodnia.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        task_id: { type: 'string', description: 'UUID lub short_id zadania' },
        scheduled_date: { type: ['string', 'null'], description: 'Data RRRR-MM-DD lub null aby odpiąć z dnia' },
      },
      required: ['project_id', 'task_id'],
    },
  },
  {
    name: 'noven_complete_task',
    description: 'Przełącza stan ukończenia zadania i automatycznie przenosi je na tablicy Kanban między kolumną końcową (is_done) a startową.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        task_id: { type: 'string', description: 'UUID lub short_id zadania' },
      },
      required: ['project_id', 'task_id'],
    },
  },
  {
    name: 'noven_delete_task',
    description: 'Usuwa zadanie z tablicy projektu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        task_id: { type: 'string', description: 'ID zadania do usunięcia' },
      },
      required: ['project_id', 'task_id'],
    },
  },

  // --- CALENDAR EVENTS, TIMETABLE & DAILY COCKPIT ---
  {
    name: 'noven_get_cockpit',
    description: 'Pobiera pełne dane Kokpitu Dnia: podsumowania projektów i terminów oddania, zadania na dziś, pilne zadania, nadchodzące wydarzenia oraz plan bieżącego tygodnia.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'noven_get_week_schedule',
    description: 'Pobiera układ tygodnia ("plan lekcji", Pn-Nd) dla wskazanego tygodnia z wydarzeniami czasowymi, wielodniowymi, zadaniami oraz deadline-ami projektów.',
    inputSchema: {
      type: 'object',
      properties: {
        week_start: { type: 'string', description: 'Dowolna data w szukanym tygodniu (RRRR-MM-DD). Domyślnie bieżący tydzień.' },
        project_id: { type: 'string', description: 'Opcjonalne ID projektu aby zawęzić plan do jednego projektu' },
      },
    },
  },
  {
    name: 'noven_list_events',
    description: 'Zwraca listę wydarzeń z kalendarza (z obsługą nakładania się wydarzeń wielodniowych i przedziałów godzinowych).',
    inputSchema: {
      type: 'object',
      properties: {
        start_date: { type: 'string', description: 'Początek zakresu (RRRR-MM-DD)' },
        end_date: { type: 'string', description: 'Koniec zakresu (RRRR-MM-DD)' },
        project_id: { type: 'string', description: 'Opcjonalne ID projektu' },
      },
    },
  },
  {
    name: 'noven_get_event',
    description: 'Pobiera szczegóły pojedynczego wydarzenia po UUID, 4-znakowym short_id (np. do @event{short_id}) lub tytule.',
    inputSchema: {
      type: 'object',
      properties: {
        event_query: { type: 'string', description: 'UUID wydarzenia, short_id lub fragment tytułu' },
      },
      required: ['event_query'],
    },
  },
  {
    name: 'noven_create_event',
    description: 'Tworzy wydarzenie w kalendarzu. Obsługuje konkretne przedziały godzinowe ("2026-11-11T10:15" do "2026-11-11T11:45"), wydarzenia kilkudniowe ("2026-11-11" do "2026-11-14"), lokalizację oraz przypisanie do projektu. Zwraca short_id używalne w notatkach jako @event{short_id}.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Tytuł wydarzenia' },
        event_date: { type: 'string', description: 'Start: "RRRR-MM-DD" (cały dzień) lub "RRRR-MM-DDTHH:MM" (z godziną)' },
        end_date: { type: 'string', description: 'Koniec: "RRRR-MM-DD" lub "RRRR-MM-DDTHH:MM" (wymagane dla przedziałów czasowych lub wydarzeń kilkudniowych)' },
        all_day: { type: 'boolean', description: 'Czy wydarzenie jest całodniowe (domyślnie wnioskowane z obecności godziny w event_date)' },
        event_type: {
          type: 'string',
          enum: ['meeting', 'deadline', 'lecture', 'exam', 'call', 'event'],
          description: 'Typ wydarzenia (meeting, deadline, lecture, exam, call, event)',
        },
        color: { type: 'string', description: 'Opcjonalny kolor HEX (np. #38bdf8)' },
        project_id: { type: 'string', description: 'Opcjonalne ID projektu (null/brak = wydarzenie ogólne)' },
        location: { type: 'string', description: 'Sala, miejsce spotkania lub link (np. "Sala C-13", "Zoom")' },
        description: { type: 'string', description: 'Dodatkowy opis/agenda wydarzenia' },
        short_id: { type: 'string', description: 'Opcjonalne własne short_id (domyślnie generowane z UUID)' },
      },
      required: ['title', 'event_date'],
    },
  },
  {
    name: 'noven_update_event',
    description: 'Aktualizuje istniejące wydarzenie kalendarza (po ID, short_id lub tytule): zmianę godzin, rozciągnięcie na wiele dni, lokalizację, typ lub projekt.',
    inputSchema: {
      type: 'object',
      properties: {
        event_id: { type: 'string', description: 'UUID, short_id lub tytuł wydarzenia' },
        title: { type: 'string' },
        event_date: { type: 'string', description: 'Nowa data/czas startu (RRRR-MM-DD lub RRRR-MM-DDTHH:MM)' },
        end_date: { type: 'string', description: 'Nowa data/czas końca (lub "" aby wyczyścić)' },
        all_day: { type: 'boolean' },
        event_type: { type: 'string', enum: ['meeting', 'deadline', 'lecture', 'exam', 'call', 'event'] },
        color: { type: 'string' },
        project_id: { type: 'string', description: 'ID projektu lub "" aby zmienić na wydarzenie ogólne' },
        location: { type: 'string' },
        description: { type: 'string' },
      },
      required: ['event_id'],
    },
  },
  {
    name: 'noven_delete_event',
    description: 'Usuwa wydarzenie z kalendarza po UUID lub short_id.',
    inputSchema: {
      type: 'object',
      properties: {
        event_id: { type: 'string', description: 'UUID lub short_id wydarzenia do usunięcia' },
      },
      required: ['event_id'],
    },
  },
  {
    name: 'noven_import_ics',
    description: 'Importuje wydarzenia w formacie iCalendar (.ics RFC 5545) z obsługą lokalizacji i wydarzeń całodniowych/czasowych.',
    inputSchema: {
      type: 'object',
      properties: {
        ics_content: { type: 'string', description: 'Surowa treść pliku .ics (BEGIN:VCALENDAR ...)' },
        project_id: { type: 'string', description: 'Opcjonalne ID projektu dla importowanych wydarzeń' },
      },
      required: ['ics_content'],
    },
  },

  // --- SPRINTS (SCRUM) ---
  {
    name: 'noven_list_sprints',
    description: 'Pobiera listę wszystkich sprintów projektu (zarówno aktywnych, jak i archiwalnych).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_get_active_sprint',
    description: 'Pobiera obecnie trwający (aktywny) sprint dla projektu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_create_sprint',
    description: 'Tworzy nowy sprint z określonym celem i ramami czasowymi.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        name: { type: 'string', description: 'Nazwa sprintu (np. Sprint 1 - Start)' },
        goal: { type: 'string', description: 'Główny cel sprintu' },
        start_date: { type: 'string', description: 'Data startu (RRRR-MM-DD)' },
        end_date: { type: 'string', description: 'Data zakończenia (RRRR-MM-DD)' },
      },
      required: ['project_id', 'name', 'start_date', 'end_date'],
    },
  },
  {
    name: 'noven_start_sprint',
    description: 'Uruchamia zaplanowany sprint.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        sprint_id: { type: 'string', description: 'ID sprintu' },
      },
      required: ['project_id', 'sprint_id'],
    },
  },
  {
    name: 'noven_end_sprint',
    description: 'Zamyka aktywny sprint i oblicza prędkość (velocity).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        sprint_id: { type: 'string', description: 'ID sprintu' },
        velocity: { type: 'number', description: 'Opcjonalne ręczne nadpisanie velocity' },
      },
      required: ['project_id', 'sprint_id'],
    },
  },
  {
    name: 'noven_assign_task_to_sprint',
    description: 'Przypisuje zadanie do sprintu (lub odłącza poprzez podanie "none").',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        sprint_id: { type: 'string', description: 'ID sprintu lub "none"' },
        task_id: { type: 'string', description: 'ID zadania' },
      },
      required: ['project_id', 'sprint_id', 'task_id'],
    },
  },

  // --- ANALYTICS (PRYZMAT) ---
  {
    name: 'noven_get_kpi_summary',
    description: 'Pobiera kluczowe wskaźniki wydajności projektu: wskaźnik ukończenia, zadania opóźnione, rozkład pracy.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_get_burndown',
    description: 'Pobiera dane wykresu spalania (Burndown Chart) dla aktywnego sprintu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_get_velocity',
    description: 'Pobiera historię velocity zespołu z ostatnich sprintów.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },

  // --- NOTES & KNOWLEDGE BASE (.NVT) ---
  {
    name: 'noven_list_notes',
    description: 'Zwraca listę dokumentów i notatek w formacie NovumText (.nvt) w projekcie.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_get_note',
    description: 'Pobiera pełną treść i metadane wskazanej notatki NovumText.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        note_id: { type: 'string', description: 'ID notatki' },
      },
      required: ['project_id', 'note_id'],
    },
  },
  {
    name: 'noven_create_note',
    description: 'Tworzy nowy dokument NovumText (.nvt) z obsługą calloutów, zadań @task{}, referencji kalendarza @event{short_id}, bloku calendar{} i linków wiedzy.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        title: { type: 'string', description: 'Tytuł notatki' },
        content: { type: 'string', description: 'Treść w formacie NovumText (.nvt)' },
        folder: { type: 'string', description: 'Opcjonalna nazwa folderu notatki' },
      },
      required: ['project_id', 'title'],
    },
  },
  {
    name: 'noven_update_note',
    description: 'Aktualizuje tytuł, folder lub treść istniejącego dokumentu NovumText.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        note_id: { type: 'string', description: 'ID notatki' },
        title: { type: 'string', description: 'Nowy tytuł' },
        content: { type: 'string', description: 'Nowa treść .nvt' },
        folder: { type: 'string', description: 'Nowy folder' },
      },
      required: ['project_id', 'note_id'],
    },
  },
  {
    name: 'noven_delete_note',
    description: 'Usuwa dokument z bazy wiedzy projektu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        note_id: { type: 'string', description: 'ID notatki' },
      },
      required: ['project_id', 'note_id'],
    },
  },
  {
    name: 'noven_get_graph',
    description: 'Pobiera węzły i krawędzie interaktywnego Grafu Powiązań Wiedzy projektu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_get_global_graph',
    description: 'Pobiera globalny Graf Wiedzy ze wszystkich projektów Noven.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'noven_parse_nvt',
    description: 'Parsuje składnię NovumText (.nvt) do wynikowego HTML i drzewa AST (z opcjonalnym project_id dla żywych widgetów @event{}, calendar{}, burndown{}).',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'Tekst w formacie NovumText (.nvt)' },
        project_id: { type: 'string', description: 'Opcjonalne ID projektu do wiązania danych z SQLite' },
      },
      required: ['content'],
    },
  },

  // --- VAULT DIRECTORY & GIT CONTROL ---
  {
    name: 'noven_vault_sync',
    description: 'Wykonuje pełną dwukierunkową synchronizację projektu z jego fizycznym folderem Vault (zapis/odczyt plików .nvt i .json do Dropboxa, Google Drive lub Git).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_git_status',
    description: 'Sprawdza stan repozytorium Git w katalogu Vault projektu (zmodyfikowane pliki, branch, clean status).',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Ścieżka do katalogu projektu' },
      },
      required: ['path'],
    },
  },
  {
    name: 'noven_git_commit',
    description: 'Tworzy commit w repozytorium Git projektu (wykonuje git add . oraz git commit z podanym komunikatem).',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Ścieżka do katalogu projektu' },
        message: { type: 'string', description: 'Wiadomość commita' },
      },
      required: ['path', 'message'],
    },
  },
  {
    name: 'noven_sync_project_files',
    description: 'Synchronizuje stan między bazą SQLite (data.db) a plikami dyskowymi .noven/*.json oraz .nvt projektu, emitując event odświeżenia UI.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
];

export const RESOURCES = [
  {
    uri: 'noven://projects',
    name: 'Lista projektów Noven',
    description: 'Bieżący katalog wszystkich otwartych projektów w Noven',
    mimeType: 'application/json',
  },
  {
    uri: 'noven://cockpit',
    name: 'Kokpit Dnia i Plan Tygodnia',
    description: 'Aktualny stan Kokpitu Dnia: zadania na dziś, nadchodzące wydarzenia i bieżący tydzień',
    mimeType: 'application/json',
  },
  {
    uri: 'noven://nvt-syntax',
    name: 'Specyfikacja składni NovumText (.nvt)',
    description: 'Skrótowa referencja znaczników .nvt (w tym @event{}, calendar{}, @task{}, p{}, wykresów)',
    mimeType: 'text/markdown',
  },
];

export async function handleToolCall(name, args = {}) {
  switch (name) {
    // --- SYSTEM & LOCKS ---
    case 'noven_get_status':
      return await callNovenApi('/api/status');

    case 'noven_inspect_schema':
      return await callNovenApi('/api/system/schema');

    case 'noven_list_locks':
      return await callNovenApi('/api/locks');

    case 'noven_acquire_lock':
      return await callNovenApi('/api/locks', {
        method: 'POST',
        body: JSON.stringify(args),
      });

    case 'noven_release_lock':
      return await callNovenApi('/api/locks/release', {
        method: 'POST',
        body: JSON.stringify(args),
      });

    // --- PROJECTS ---
    case 'noven_list_projects':
      return await callNovenApi('/api/projects');

    case 'noven_get_project':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}`);

    case 'noven_create_project':
      return await callNovenApi('/api/projects', {
        method: 'POST',
        body: JSON.stringify(args),
      });

    case 'noven_update_project': {
      const { project_id, ...body } = args;
      return await callNovenApi(`/api/projects/${encodeURIComponent(project_id)}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
    }

    case 'noven_set_project_target_date':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/target-date`, {
        method: 'PUT',
        body: JSON.stringify({ target_date: args.target_date ?? null }),
      });

    // --- KANBAN & TASKS ---
    case 'noven_list_columns':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/columns`);

    case 'noven_list_tasks':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks${buildQuery({
          column_id: args.column_id,
          sprint_id: args.sprint_id,
        })}`
      );

    case 'noven_get_task':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks/${encodeURIComponent(args.task_id)}`
      );

    case 'noven_get_kanban_board':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/board`);

    case 'noven_create_task':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          column_id: args.column_id,
          column_name: args.column_name,
          title: args.title,
          description: args.description || '',
          priority: args.priority || 'none',
          estimated_hours: args.estimated_hours,
          due_date: args.due_date,
          scheduled_date: args.scheduled_date,
          sprint_id: args.sprint_id,
          source: 'mcp',
        }),
      });

    case 'noven_update_task':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks/${encodeURIComponent(args.task_id)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ ...args, source: 'mcp' }),
        }
      );

    case 'noven_move_task':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks/${encodeURIComponent(args.task_id)}/move`,
        {
          method: 'POST',
          body: JSON.stringify({
            target_column_id: args.target_column_id || args.new_column_id,
            target_column_name: args.target_column_name,
            sort_order: args.sort_order,
            source: 'mcp',
          }),
        }
      );

    case 'noven_schedule_task':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks/${encodeURIComponent(args.task_id)}/schedule`,
        {
          method: 'POST',
          body: JSON.stringify({ scheduled_date: args.scheduled_date ?? null }),
        }
      );

    case 'noven_complete_task':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks/${encodeURIComponent(args.task_id)}/complete`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );

    case 'noven_delete_task':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks/${encodeURIComponent(args.task_id)}`,
        { method: 'DELETE' }
      );

    // --- CALENDAR EVENTS & COCKPIT ---
    case 'noven_get_cockpit':
      return await callNovenApi('/api/cockpit');

    case 'noven_get_week_schedule':
      return await callNovenApi(
        `/api/calendar/week${buildQuery({
          week_start: args.week_start,
          project_id: args.project_id,
        })}`
      );

    case 'noven_list_events':
      return await callNovenApi(
        `/api/calendar/events${buildQuery({
          start_date: args.start_date,
          end_date: args.end_date,
          project_id: args.project_id,
        })}`
      );

    case 'noven_get_event':
      return await callNovenApi(`/api/calendar/events/${encodeURIComponent(args.event_query)}`);

    case 'noven_create_event':
      return await callNovenApi('/api/calendar/events', {
        method: 'POST',
        body: JSON.stringify({ ...args, source: 'mcp' }),
      });

    case 'noven_update_event': {
      const { event_id, ...body } = args;
      return await callNovenApi(`/api/calendar/events/${encodeURIComponent(event_id)}`, {
        method: 'PUT',
        body: JSON.stringify({ ...body, source: 'mcp' }),
      });
    }

    case 'noven_delete_event':
      return await callNovenApi(`/api/calendar/events/${encodeURIComponent(args.event_id)}`, {
        method: 'DELETE',
      });

    case 'noven_import_ics':
      return await callNovenApi('/api/calendar/import-ics', {
        method: 'POST',
        body: JSON.stringify({
          ics_content: args.ics_content,
          project_id: args.project_id,
          source: 'mcp',
        }),
      });

    // --- SPRINTS ---
    case 'noven_list_sprints':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/sprints`);

    case 'noven_get_active_sprint':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/sprints/active`);

    case 'noven_create_sprint':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/sprints`, {
        method: 'POST',
        body: JSON.stringify(args),
      });

    case 'noven_start_sprint':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/sprints/${encodeURIComponent(args.sprint_id)}/start`,
        { method: 'POST', body: JSON.stringify({}) }
      );

    case 'noven_end_sprint':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/sprints/${encodeURIComponent(args.sprint_id)}/end`,
        {
          method: 'POST',
          body: JSON.stringify({ velocity: args.velocity }),
        }
      );

    case 'noven_assign_task_to_sprint':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/sprints/${encodeURIComponent(args.sprint_id)}/tasks/${encodeURIComponent(args.task_id)}`,
        { method: 'POST', body: JSON.stringify({}) }
      );

    // --- ANALYTICS ---
    case 'noven_get_kpi_summary':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/charts/kpi`);

    case 'noven_get_burndown':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/charts/burndown`);

    case 'noven_get_velocity':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/charts/velocity`);

    // --- NOTES & GRAPH (.NVT) ---
    case 'noven_list_notes':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/notes`);

    case 'noven_get_note':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/notes/${encodeURIComponent(args.note_id)}`
      );

    case 'noven_create_note':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/notes`, {
        method: 'POST',
        body: JSON.stringify({
          title: args.title,
          content: args.content || '',
          folder: args.folder,
          source: 'mcp',
        }),
      });

    case 'noven_update_note':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/notes/${encodeURIComponent(args.note_id)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            title: args.title,
            content: args.content,
            folder: args.folder,
            source: 'mcp',
          }),
        }
      );

    case 'noven_delete_note':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/notes/${encodeURIComponent(args.note_id)}`,
        { method: 'DELETE' }
      );

    case 'noven_get_graph':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/graph`);

    case 'noven_get_global_graph':
      return await callNovenApi('/api/graph');

    case 'noven_parse_nvt':
      return await callNovenApi('/api/nvt/parse', {
        method: 'POST',
        body: JSON.stringify({
          content: args.content,
          project_id: args.project_id || null,
        }),
      });

    // --- VAULT & GIT ---
    case 'noven_vault_sync':
    case 'noven_sync_project_files':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/vault/sync`, {
        method: 'POST',
        body: JSON.stringify({}),
      });

    case 'noven_git_status':
      return await callNovenApi(`/api/git/status?path=${encodeURIComponent(args.path)}`);

    case 'noven_git_commit':
      return await callNovenApi('/api/git/commit', {
        method: 'POST',
        body: JSON.stringify(args),
      });

    default:
      return { error: true, message: `Nieznane narzędzie: ${name}` };
  }
}

export async function handleJsonRpcRequest(request) {
  const { id, method, params } = request;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: {
          tools: {},
          resources: {},
        },
        serverInfo: {
          name: 'noven-mcp',
          version: '2.1.0',
        },
      },
    };
  }

  if (method === 'notifications/initialized') {
    return null;
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: TOOLS,
      },
    };
  }

  if (method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources: RESOURCES,
      },
    };
  }

  if (method === 'resources/read') {
    const { uri } = params || {};
    let textContent = '';
    let mimeType = 'application/json';
    if (uri === 'noven://projects') {
      const projects = await callNovenApi('/api/projects');
      textContent = JSON.stringify(projects, null, 2);
    } else if (uri === 'noven://cockpit') {
      const cockpit = await callNovenApi('/api/cockpit');
      textContent = JSON.stringify(cockpit, null, 2);
    } else if (uri === 'noven://nvt-syntax') {
      mimeType = 'text/markdown';
      textContent = NVT_SYNTAX_GUIDE;
    } else {
      textContent = JSON.stringify({ error: `Resource not found: ${uri}` });
    }

    return {
      jsonrpc: '2.0',
      id,
      result: {
        contents: [
          {
            uri,
            mimeType,
            text: textContent,
          },
        ],
      },
    };
  }

  if (method === 'tools/call') {
    const { name, arguments: args } = params || {};
    const resultData = await handleToolCall(name, args || {});

    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [
          {
            type: 'text',
            text: typeof resultData === 'string' ? resultData : JSON.stringify(resultData, null, 2),
          },
        ],
        isError: resultData?.error === true,
      },
    };
  }

  if (id !== undefined) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  }
  return null;
}

// Uruchamiamy pętlę stdio tylko gdy plik odpalany jest bezpośrednio jako serwer MCP
const selfPath = path.resolve(fileURLToPath(import.meta.url));
const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isMain =
  entryPath !== '' &&
  (process.platform === 'win32'
    ? entryPath.toLowerCase() === selfPath.toLowerCase()
    : entryPath === selfPath);

if (isMain) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: false,
  });

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    try {
      const request = JSON.parse(trimmed);
      const response = await handleJsonRpcRequest(request);
      if (response) {
        process.stdout.write(JSON.stringify(response) + '\n');
      }
    } catch (err) {
      process.stderr.write(`[Noven MCP Error]: ${err.message}\n`);
    }
  });
}

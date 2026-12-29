/**
 * Definicje narzędzi (TOOLS) oraz zasobów (RESOURCES) serwera Noven MCP.
 * Wydzielone bez nagłówka shebang (#!), aby umożliwić bezpieczny import w testach Vite/Vitest.
 */
export const TOOLS = [
  // --- SYSTEM, SCHEMA & LOCKS ---
  {
    name: 'noven_get_status',
    description: 'Pobiera stan działania aplikacji Noven, wersję i listę otwartych projektów.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'noven_get_active_context',
    description: 'Pobiera aktywny kontekst UI aplikacji Noven (aktualnie otwarty projekt, widok/zakładka, notatka oraz zadanie) bez konieczności ręcznego kopiowania ID.',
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
        resource: { type: 'string', description: 'Ścieżka zasobu/pliku np. apps/noven-app/src-tauri/src/db/' },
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
    name: 'noven_get_project_context',
    description: 'Zwraca kompaktową migawkę kontekstu projektu (oszczędzającą tokeny): aktywny sprint, liczby zadań w kolumnach, top pilne zadania, ostatnie notatki oraz liczbę blokad.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        urgent_limit: {
          type: 'number',
          description: 'Maksymalna liczba pilnych zadań w migawce (domyślnie 5, max 10)',
        },
        notes_limit: {
          type: 'number',
          description: 'Maksymalna liczba ostatnich notatek w migawce (domyślnie 5, max 10)',
        },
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
    description: 'Zwraca listę zadań na tablicy Kanban dla wskazanego projektu z opcjonalnym filtrowaniem po kolumnie, sprincie, priorytecie, statusie (open/done), przeterminowaniu (overdue), frazie (search) lub osobie przypisanej (assignee_id).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        column_id: { type: 'string', description: 'Opcjonalny filtr po ID kolumny' },
        sprint_id: { type: 'string', description: 'Opcjonalny filtr po ID sprintu' },
        priority: {
          type: 'string',
          enum: ['none', 'low', 'medium', 'high', 'critical'],
          description: 'Opcjonalny filtr po priorytecie zadania',
        },
        status: {
          type: 'string',
          enum: ['open', 'done'],
          description: 'Opcjonalny filtr po statusie ukończenia ("open" lub "done")',
        },
        overdue: {
          type: 'boolean',
          description: 'Gdy true, zwraca tylko otwarte zadania po terminie (due_date < dziś)',
        },
        search: {
          type: 'string',
          description: 'Opcjonalna fraza wyszukiwania (bez rozróżniania wielkości liter) w tytule, opisie i short_id',
        },
        assignee_id: {
          type: 'string',
          description: 'Opcjonalny filtr po ID przypisanej osoby (lub "unassigned")',
        },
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
    name: 'noven_manage_task_relations',
    description: 'Zarządza strukturalnymi relacjami zadania (podzadania subtask oraz blokery blocked_by): list, add, remove z walidacją cykli i self-reference.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        task_id: { type: 'string', description: 'UUID lub short_id zadania nadrzędnego / blokowanego' },
        action: {
          type: 'string',
          enum: ['list', 'add', 'remove'],
          description: 'Operacja do wykonania (domyślnie list)',
        },
        related_task_id: {
          type: 'string',
          description: 'UUID lub short_id powiązanego zadania (wymagane dla add, opcjonalne dla remove jeśli podano relation_id)',
        },
        relation_type: {
          type: 'string',
          enum: ['subtask', 'blocked_by'],
          description: 'Typ relacji: subtask (podzadanie) lub blocked_by (bloker)',
        },
        relation_id: {
          type: 'string',
          description: 'Opcjonalne ID relacji do usunięcia (dla action=remove)',
        },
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
  {
    name: 'noven_batch_tasks',
    description: 'Wykonuje wsadowe operacje na zadaniach (create, update, move, complete) w jednym wywołaniu API ze zbiorczym raportem wyników per element oraz emisją zdarzeń EventBus.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        operations: {
          type: 'array',
          description: 'Lista operacji (max 100): każda wymaga pola op oraz odpowiednich pól zadania',
          items: {
            type: 'object',
            properties: {
              op: {
                type: 'string',
                enum: ['create', 'update', 'move', 'complete'],
                description: 'Rodzaj operacji',
              },
              task_id: { type: 'string', description: 'ID lub short_id zadania (wymagane dla update/move/complete)' },
              title: { type: 'string', description: 'Tytuł zadania (wymagane dla create)' },
              description: { type: 'string', description: 'Opis zadania' },
              column_id: { type: 'string', description: 'ID kolumny docelowej' },
              column_name: { type: 'string', description: 'Nazwa kolumny docelowej' },
              target_column_id: { type: 'string', description: 'ID kolumny docelowej dla move' },
              target_column_name: { type: 'string', description: 'Nazwa kolumny docelowej dla move' },
              sort_order: { type: 'number', description: 'Opcjonalna kolejność w kolumnie' },
              priority: {
                type: 'string',
                enum: ['none', 'low', 'medium', 'high', 'critical'],
              },
              estimated_hours: { type: 'number' },
              actual_hours: { type: 'number' },
              due_date: { type: 'string' },
              scheduled_date: { type: 'string' },
              sprint_id: { type: 'string' },
              assignee_id: { type: 'string' },
              base_updated_at: { type: 'string' },
            },
            required: ['op'],
          },
        },
      },
      required: ['project_id', 'operations'],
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
    name: 'noven_get_time_blocking',
    description: 'Analizuje obłożenie dnia dla projektu (zajęte godziny, wolne okna ≥30 min, konflikty czasowe i status przeciążenia) na podstawie wydarzeń kalendarza oraz zadań.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        date: { type: 'string', description: 'Data do analizy w formacie RRRR-MM-DD (domyślnie dziś)' },
        work_start: { type: 'number', description: 'Początek dnia pracy w minutach od północy (domyślnie 540 = 09:00)' },
        work_end: { type: 'number', description: 'Koniec dnia pracy w minutach od północy (domyślnie 1020 = 17:00)' },
      },
      required: ['project_id'],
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

  {
    name: 'noven_search',
    description: 'Zunifikowane wyszukiwanie pełnotekstowe (bez rozróżniania wielkości liter) po zadaniach (tytuł, opis, short_id), notatkach (tytuł, treść ze snippetem) oraz wydarzeniach kalendarza (tytuł, opis, lokalizacja).',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Szukana fraza' },
        project_id: { type: 'string', description: 'Opcjonalne ID projektu zawężające wyszukiwanie' },
        types: {
          type: 'string',
          description: 'Opcjonalna lista typów oddzielona przecinkami: tasks,notes,events (domyślnie wszystkie)',
        },
        limit: {
          type: 'number',
          description: 'Maksymalna liczba wyników (domyślnie 20, max 100)',
        },
      },
      required: ['q'],
    },
  },

  // --- NOTES & KNOWLEDGE BASE (.NVT) ---
  {
    name: 'noven_list_notes',
    description: 'Zwraca listę dokumentów i notatek w formacie NovumText (.nvt) w projekcie. Domyślnie zwraca metadane i krótki excerpt (~200 znaków) bez pełnej treści, aby oszczędzać tokeny; użyj include_content: true dla pełnej treści.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        include_content: {
          type: 'boolean',
          description: 'Czy zwrócić pełną treść notatek (domyślnie false — zwraca metadane i excerpt)',
        },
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
    name: 'noven_get_note_outline',
    description: 'Pobiera kompaktowy konspekt notatki NovumText (.nvt): listę nagłówków (#–####), kotwic @id{slug}, numerów linii, liczby linii oraz content_hash MD5 bez pobierania pełnej treści.',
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
    name: 'noven_patch_note',
    description: 'Przyrostowo edytuje dokument NovumText (.nvt) bez wysyłania całej treści: dopisywanie (append, prepend), wstawianie pod nagłówkiem lub kotwicą @id{slug} (insert_under_heading) oraz zamiana fragmentu (replace). Obsługuje expected_content_hash (409 Conflict przy konflikcie).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        note_id: { type: 'string', description: 'ID notatki' },
        mode: {
          type: 'string',
          enum: ['append', 'prepend', 'insert_under_heading', 'replace'],
          description: 'Tryb edycji przyrostowej',
        },
        content: {
          type: 'string',
          description: 'Tekst do wstawienia (dla trybów append, prepend, insert_under_heading)',
        },
        heading: {
          type: 'string',
          description: 'Tekst nagłówka lub kotwica @id{slug} (wymagane dla insert_under_heading)',
        },
        position: {
          type: 'string',
          enum: ['end', 'start'],
          description: 'Pozycja pod nagłówkiem: koniec sekcji ("end", domyślnie) lub zaraz pod nagłówkiem ("start")',
        },
        target: {
          type: 'string',
          description: 'Dokładny fragment tekstu do zamiany (wymagane dla replace)',
        },
        replacement: {
          type: 'string',
          description: 'Tekst zastępujący target (wymagane dla replace)',
        },
        replace_all: {
          type: 'boolean',
          description: 'Dla replace: czy zamienić wszystkie wystąpienia (domyślnie false)',
        },
        expected_content_hash: {
          type: 'string',
          description: 'Opcjonalny hash MD5 treści do wykrywania konfliktów (409 Conflict)',
        },
      },
      required: ['project_id', 'note_id', 'mode'],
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

  // --- NOVEN IDE (6 tools) ---
  {
    name: 'noven_ide_status',
    description: 'Sprawdza status działania aplikacji Noven IDE (wersja, otwarty workspace, stan mostka HTTP). Gdy IDE jest offline, zwraca { online: false }.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'noven_ide_discover_projects',
    description: 'Wykrywa projekty programistyczne przez Noven IDE lub skanując standardowe katalogi użytkownika (~/Documents, ~/Projects, ~/dev, ~/code) do głębokości 2.',
    inputSchema: {
      type: 'object',
      properties: {
        roots: {
          type: 'array',
          items: { type: 'string' },
          description: 'Opcjonalna lista katalogów do skanowania w trybie offline (domyślnie ~/Documents, ~/Projects, ~/dev, ~/code)',
        },
        max_depth: {
          type: 'number',
          description: 'Maksymalna głębokość skanowania w trybie offline (domyślnie 2, max 4)',
        },
      },
    },
  },
  {
    name: 'noven_ide_open',
    description: 'Otwiera plik lub katalog w Noven IDE (z opcjonalnym numerem linii i ID projektu). Gdy mostek HTTP jest niedostępny, próbuje uruchomić binarkę noven-ide.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Ścieżka do pliku lub katalogu projektu' },
        line: { type: 'number', description: 'Opcjonalny numer linii do otwarcia' },
        project_id: { type: 'string', description: 'Opcjonalne ID projektu Noven' },
      },
      required: ['path'],
    },
  },
  {
    name: 'noven_ide_workspace_search',
    description: 'Przeszukuje tekst w plikach workspace przez Noven IDE lub fallback Node.js fs grep (pomija .git, node_modules, target, dist i pliki > 1 MiB).',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: 'Katalog główny wyszukiwania' },
        query: { type: 'string', description: 'Szukana fraza' },
        case_sensitive: { type: 'boolean', description: 'Rozróżnianie wielkości liter (domyślnie false)' },
        whole_word: { type: 'boolean', description: 'Dopasowanie całych słów (domyślnie false)' },
        extension_filter: { type: 'string', description: 'Opcjonalny filtr rozszerzeń (np. "rs", ".ts" lub "ts,tsx")' },
        max_results: { type: 'number', description: 'Maksymalna liczba wyników (domyślnie 100, max 500)' },
      },
      required: ['root', 'query'],
    },
  },
  {
    name: 'noven_ide_git_changes',
    description: 'Zwraca listę zmian Git w katalogu roboczym przez Noven IDE lub fallback `git status --porcelain=v1 -b`.',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: 'Ścieżka do katalogu repozytorium Git' },
      },
      required: ['root'],
    },
  },
  {
    name: 'noven_ide_diagnostics',
    description: 'Pobiera bieżące błędy i ostrzeżenia diagnostyczne (LSP/kompilator) z uruchomionego Noven IDE.',
    inputSchema: { type: 'object', properties: {} },
  },

  // --- NOVEN PHOTO (6 tools) ---
  {
    name: 'noven_photo_status',
    description: 'Sprawdza status działania aplikacji Noven Photo oraz obecność lokalnego modelu RMBG-1.4.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'noven_photo_list_recent',
    description: 'Zwraca listę ostatnio otwieranych projektów/obrazów w Noven Photo (online z API lub offline z photo_recent.json).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'noven_photo_open',
    description: 'Otwiera obraz lub projekt w Noven Photo. Gdy mostek HTTP jest offline, próbuje uruchomić `noven-photo --open <path>`.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Ścieżka do pliku graficznego lub projektu' },
      },
      required: ['path'],
    },
  },
  {
    name: 'noven_photo_insert_layer',
    description: 'Wstawia nową warstwę (z pliku, PNG base64 lub data URL) do aktywnego dokumentu w uruchomionym Noven Photo.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Opcjonalna nazwa warstwy' },
        path: { type: 'string', description: 'Opcjonalna ścieżka do obrazu na dysku' },
        png_base64: { type: 'string', description: 'Opcjonalne dane PNG zakodowane w base64' },
        data_url: { type: 'string', description: 'Opcjonalny data URL obrazu' },
        x: { type: 'number', description: 'Opcjonalna pozycja X warstwy' },
        y: { type: 'number', description: 'Opcjonalna pozycja Y warstwy' },
      },
    },
  },
  {
    name: 'noven_photo_ai_providers',
    description: 'Sprawdza dostępność providerów generowania obrazu AI (ComfyUI, A1111/SD WebUI, lokalny serwer SD). Offline sonduje lokalne porty 8188, 7860 i 8080.',
    inputSchema: {
      type: 'object',
      properties: {
        provider: { type: 'string', description: 'Opcjonalna nazwa providera do sprawdzenia' },
        endpoint_url: { type: 'string', description: 'Opcjonalny adres URL endpointu AI' },
        cli_binary_path: { type: 'string', description: 'Opcjonalna ścieżka do lokalnej binarki CLI (np. sd-cli)' },
      },
    },
  },
  {
    name: 'noven_photo_ai_generate',
    description: 'Generuje obraz AI przez uruchomionego Noven Photo (timeout 180s). Chroni output_path przez Lock Guard (assertResourceUnlocked).',
    inputSchema: {
      type: 'object',
      properties: {
        provider: { type: 'string', description: 'Nazwa providera AI (np. comfyui, a1111, sd_cpp, local_http)' },
        endpoint_url: { type: 'string', description: 'Opcjonalny adres URL endpointu AI' },
        cli_binary_path: { type: 'string', description: 'Opcjonalna ścieżka do binarki CLI' },
        model_path: { type: 'string', description: 'Opcjonalna ścieżka do modelu' },
        prompt: { type: 'string', description: 'Prompt generowania obrazu' },
        negative_prompt: { type: 'string', description: 'Opcjonalny prompt negatywny' },
        width: { type: 'number', description: 'Szerokość obrazu w pikselach' },
        height: { type: 'number', description: 'Wysokość obrazu w pikselach' },
        steps: { type: 'number', description: 'Liczba kroków samplowania' },
        cfg_scale: { type: 'number', description: 'Skala CFG' },
        seed: { type: 'number', description: 'Opcjonalne ziarno losowości (seed)' },
        checkpoint: { type: 'string', description: 'Opcjonalna nazwa checkpointu' },
        sampler: { type: 'string', description: 'Opcjonalny sampler' },
        timeout_secs: { type: 'number', description: 'Opcjonalny timeout generowania po stronie backendu w sekundach' },
        output_path: { type: 'string', description: 'Opcjonalna ścieżka zapisu pliku wynikowego (chroniona blokadą MCP)' },
        insert_as_layer: { type: 'boolean', description: 'Czy automatycznie wstawić wynik jako warstwę' },
        layer_name: { type: 'string', description: 'Opcjonalna nazwa wstawianej warstwy' },
      },
      required: ['provider', 'prompt'],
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

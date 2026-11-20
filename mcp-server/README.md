# Noven MCP Server (`noven-mcp`) v2.1.0

Serwer **Model Context Protocol (MCP)** dla aplikacji desktopowej **Noven**. Pozwala agentom AI (Antigravity, Cursor, Claude Desktop, Claude Code CLI, OpenCode, Codex) bezpiecznie odczytywać i modyfikować lokalną bazę SQLite projektu Noven przez standardowe wywołania **JSON-RPC over stdio**.

> Pełny przewodnik instalacji dla użytkowników i agentów AI znajduje się również w pliku [`../docs/AI_AGENTS_AND_MCP.md`](../docs/AI_AGENTS_AND_MCP.md).

---

## Wymagania

- Node.js **22.5+** (serwer wykorzystuje wbudowany moduł `node:sqlite` — nie wymaga dodatkowych natywnych zależności `npm`).
- Zbudowana lub uruchomiona aplikacja Noven (lokalna baza SQLite w `%APPDATA%/noven/noven.db` na Windows lub standardowym katalogu danych aplikacji na macOS/Linux; ścieżkę można też wskazać zmienną `NOVEN_DB_PATH`).

---

## Szybka Konfiguracja

### Opcja 1: Skrypt pomocniczy (Claude Desktop & Cursor)

W katalogu `mcp-server` uruchom:

```bash
node setup-clients.js
```

Skrypt automatycznie wykrywa ścieżkę tego repozytorium i dopisuje sekcję `mcpServers.noven` w konfiguracji Claude Desktop oraz Cursor, a dla pozostałych klientów (np. Antigravity, Claude Code CLI) wypisuje gotowy blok JSON do wklejenia.

### Opcja 2: Ręczna konfiguracja (`mcp_config.json` / `mcp.json` / `claude_desktop_config.json`)

Zastąp `<SCIEZKA_DO_REPO_NOVEN>` absolutną ścieżką do sklonowanego lub rozpakowanego katalogu z plikiem `mcp-server/index.js`:

```json
{
  "mcpServers": {
    "noven": {
      "command": "node",
      "args": ["<SCIEZKA_DO_REPO_NOVEN>/mcp-server/index.js"]
    }
  }
}
```

Jeśli chcesz wskazać niestandardową lokalizację bazy danych, dodaj `env`:

```json
{
  "mcpServers": {
    "noven": {
      "command": "node",
      "args": ["<SCIEZKA_DO_REPO_NOVEN>/mcp-server/index.js"],
      "env": {
        "NOVEN_DB_PATH": "<SCIEZKA_DO_BAZY>/noven.db"
      }
    }
  }
}
```

---

## Zasoby MCP (3 zasoby)

| URI | Opis |
|-----|------|
| `noven://projects` | Lista projektów wraz z podsumowaniem aktywności |
| `noven://cockpit` | Dzisiejszy stan Kokpitu Dnia (zadania Focus, zaległości, wydarzenia) |
| `noven://nvt-syntax` | Wbudowana specyfikacja składni **NovumText (.nvt)** wraz z widgetami i bindingami |

---

## Dostępne Narzędzia MCP (49 narzędzi)

### System, Schemat i Blokady Współbieżne (`AGENTS.md`)
- `noven_get_status` — status bazy SQLite, liczba projektów/zadań/notatek/wydarzeń
- `noven_inspect_schema` — podgląd tabel i kolumn bazy danych
- `noven_list_locks` — lista aktywnych blokad (TTL locks) agentów AI
- `noven_acquire_lock` — rezerwacja pliku/zakresu przez agenta AI
- `noven_release_lock` — zwolnienie blokady

### Projekty i Kolumny Kanban
- `noven_list_projects`, `noven_get_project`, `noven_create_project`, `noven_update_project`, `noven_set_project_target_date`
- `noven_list_columns`

### Zadania (Tasks), Kanban i Planowanie Czasowe
- `noven_list_tasks`, `noven_get_task`, `noven_get_kanban_board`
- `noven_create_task`, `noven_update_task`, `noven_move_task`, `noven_schedule_task`, `noven_complete_task`, `noven_delete_task`

### Kokpit Dnia, Kalendarz i Plan Tygodniowy
- `noven_get_cockpit` — dzienny raport fokusowy i zadania do wykonania
- `noven_get_week_schedule` — plan tygodniowy z wydarzeniami wielodniowymi i przedziałami godzinowymi
- `noven_list_events`, `noven_get_event`, `noven_create_event`, `noven_update_event`, `noven_delete_event`
- `noven_import_ics` — import wydarzeń z formatu iCalendar (`.ics`)

### Sprinty (Iskry) i Metryki
- `noven_list_sprints`, `noven_get_active_sprint`, `noven_create_sprint`, `noven_start_sprint`, `noven_end_sprint`, `noven_assign_task_to_sprint`
- `noven_get_kpi_summary`, `noven_get_burndown`, `noven_get_velocity`

### Notatki NovumText (.nvt), Graf Wiedzy, Vault i Git
- `noven_list_notes`, `noven_get_note`, `noven_create_note`, `noven_update_note`, `noven_delete_note`
- `noven_get_graph`, `noven_get_global_graph`
- `noven_parse_nvt` — walidacja/parsowanie składni `.nvt`
- `noven_vault_sync`, `noven_sync_project_files`
- `noven_git_status`, `noven_git_commit`

---

## Weryfikacja Działania

Uruchom wbudowany test JSON-RPC stdio:

```bash
node mcp-server/test-mcp.js
```

Test automatycznie sprawdza inicjalizację protokołu MCP (`2024-11-05`), rejestrację narzędzi (`tools/list`), zasoby (`resources/list`) oraz wywołanie `noven_get_status`.

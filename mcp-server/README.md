# Noven MCP Server (`noven-mcp`) v2.1.0

Serwer **Model Context Protocol (MCP)** dla aplikacji desktopowej **Noven**. Pozwala agentom AI (Antigravity, Cursor, Claude Desktop, Claude Code CLI, OpenCode, Codex) bezpiecznie odczytywać i modyfikować dane projektu Noven przez wywołania **JSON-RPC over stdio** kierowane do lokalnego serwera REST API uruchomionej aplikacji Noven Desktop (właściciela bazy `data.db`).

> Pełny przewodnik instalacji dla użytkowników i agentów AI znajduje się również w pliku [`../docs/AI_AGENTS_AND_MCP.md`](../docs/AI_AGENTS_AND_MCP.md).

---

## Wymagania

- **Node.js 20+** (zalecane **Node.js 22 LTS**, wymagane przez natywne `fetch` / `AbortSignal.timeout` — brak zewnętrznych zależności `npm`).
- **Uruchomiona w tle aplikacja Noven Desktop:** serwer MCP komunikuje się z lokalnym serwerem HTTP Axum aplikacji (`127.0.0.1:.api_port`), odczytując automatycznie pliki `.api_port` oraz `.api_token` z katalogu danych Noven (`%APPDATA%/noven` na Windows, `~/Library/Application Support/noven` na macOS, `~/.local/share/noven` na Linux). W przypadku korzystania z wcześniejszej paczki `v0.9.2-beta.1` część endpointów `0.9.4-beta-0.5` (`noven_search`, `noven_patch_note`) wymaga wersji zbudowanej ze źródeł z bieżącego repozytorium.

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

Opcjonalnie możesz nadpisać wykrywanie katalogu danych, portu/tokenu API lub katalogu blokad przez `env`:

```json
{
  "mcpServers": {
    "noven": {
      "command": "node",
      "args": ["<SCIEZKA_DO_REPO_NOVEN>/mcp-server/index.js"],
      "env": {
        "NOVEN_HOME": "<KATALOG_DANYCH_NOVEN>",
        "NOVEN_API_PORT": "48901",
        "NOVEN_API_TOKEN": "<TOKEN_Z_.api_token>",
        "NOVEN_LOCKS_DIR": "<KATALOG_BLOKAD>"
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

## Dostępne Narzędzia MCP (57 narzędzi)

### System, Schemat i Blokady Współbieżne (`AGENTS.md`)
- `noven_get_status` — status bazy SQLite, liczba projektów/zadań/notatek/wydarzeń
- `noven_get_active_context` — aktywny widok UI, projekt, notatka i zadanie w otwartej aplikacji Noven
- `noven_inspect_schema` — podgląd tabel i kolumn bazy danych
- `noven_list_locks` — lista aktywnych blokad (TTL locks) agentów AI
- `noven_acquire_lock` — rezerwacja pliku/zakresu przez agenta AI
- `noven_release_lock` — zwolnienie blokady

### Projekty i Kolumny Kanban
- `noven_list_projects`, `noven_get_project`, `noven_get_project_context`, `noven_create_project`, `noven_update_project`, `noven_set_project_target_date`
- `noven_list_columns`

### Zadania (Tasks), Kanban i Planowanie Czasowe
- `noven_list_tasks`, `noven_get_task`, `noven_get_kanban_board`
- `noven_create_task`, `noven_update_task`, `noven_move_task`, `noven_schedule_task`, `noven_complete_task`, `noven_delete_task`, `noven_batch_tasks`, `noven_manage_task_relations`

### Kokpit Dnia, Kalendarz i Plan Tygodniowy
- `noven_get_cockpit` — dzienny raport fokusowy i zadania do wykonania
- `noven_get_week_schedule` — plan tygodniowy z wydarzeniami wielodniowymi i przedziałami godzinowymi
- `noven_get_time_blocking` — analiza obłożenia dnia projektu (wolne okna ≥30 min, konflikty, przeciążenie)
- `noven_list_events`, `noven_get_event`, `noven_create_event`, `noven_update_event`, `noven_delete_event`
- `noven_import_ics` — import wydarzeń z formatu iCalendar (`.ics`)

### Sprinty (Iskry) i Metryki
- `noven_list_sprints`, `noven_get_active_sprint`, `noven_create_sprint`, `noven_start_sprint`, `noven_end_sprint`, `noven_assign_task_to_sprint`
- `noven_get_kpi_summary`, `noven_get_burndown`, `noven_get_velocity`

### Wyszukiwanie Pełnotekstowe
- `noven_search` — wyszukiwanie zadań, notatek (ze snippetem) i wydarzeń z opcjonalnym filtrem `project_id`, `types`, `limit`

### Notatki NovumText (.nvt), Graf Wiedzy, Vault i Git
- `noven_list_notes`, `noven_get_note`, `noven_get_note_outline`, `noven_create_note`, `noven_update_note`, `noven_patch_note`, `noven_delete_note`
  - *Uwaga:* `noven_list_notes` domyślnie zwraca metadane i excerpt (przekaż `include_content: true` dla pełnej treści); `noven_patch_note` wspiera tryby `append`, `prepend`, `insert_under_heading` i `replace` z opcjonalną ochroną `expected_content_hash` (`409 Conflict`).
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

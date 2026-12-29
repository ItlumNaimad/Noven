# Noven dla Agentów AI — MCP Server i Skill NovenText (.nvt)

> Ten dokument jest przewodnikiem zarówno dla **użytkowników aplikacji Noven**, którzy chcą podpiąć zewnętrznego agenta AI (np. Antigravity, Cursor, Claude Desktop, Claude Code CLI, Codex CLI), jak i dla **samych agentów AI**, aby potrafiły poprawnie odkryć, skonfigurować i używać narzędzi Noven (stan źródeł: **`0.9.4-beta-0.5`**; wcześniejszy instalator Open Beta **`v0.9.2-beta.1`** obsługuje 49 narzędzi i nie zawiera jeszcze `noven_search`, `noven_patch_note` ani bloków `task_list{}` / `kanban{}`).

---

## 1. Jakie narzędzia AI udostępnia Noven?

W repozytorium projektu [`https://github.com/ItlumNaimad/Noven`](https://github.com/ItlumNaimad/Noven) znajdują się dwa kluczowe komponenty do współpracy z zewnętrznymi agentami AI:

1. **Noven MCP Server (`mcp-server/index.js`, v2.2.0)**
   Zunifikowany mostek **Model Context Protocol (stdio JSON-RPC ↔ HTTP REST)** łączący agenta AI z pakietem **Noven Desktop** (`127.0.0.1:.api_port`, `.api_token`), **Noven IDE** (`127.0.0.1:.ide_api_port`, `.ide_api_token`) oraz **Noven Photo** (`127.0.0.1:.photo_api_port`, `.photo_api_token`). Mostki IDE i Photo nie fallbackują do `.api_port`/`.api_token` głównej aplikacji. Sama baza SQLite (`data.db`) pozostaje własnością działającego procesu Noven Desktop:
   - **69 narzędzi MCP:** `57` narzędzi głównych (projekty, kolumny, zadania Kanban, wsadowe `noven_batch_tasks`, relacje zadań, wyszukiwanie `noven_search`, planowanie czasowe i `noven_get_time_blocking`, Kokpit Dnia, kalendarz z importem `.ics`, sprinty „Iskry”, metryki KPI/burndown/velocity, notatki `.nvt` z `noven_get_note_outline` i `noven_patch_note`, graf wiedzy, Vault sync, Git, blokady wieloagentowe), **`6` narzędzi `noven_ide_*`** oraz **`6` narzędzi `noven_photo_*`**.
   - **3 zasoby MCP:**
     - `noven://projects` — lista projektów i podsumowanie stanu
     - `noven://cockpit` — dzisiejszy stan Kokpitu Dnia (zadania Focus, zaległości, wydarzenia)
     - `noven://nvt-syntax` — wbudowana referencja składni NovumText (`.nvt`)

2. **Skill `noven-text` (`.agents/skills/noven-text/SKILL.md`)**
   Kompletny podręcznik składni aktywnego formatu dokumentów **NovumText (`.nvt`)**, który uczy agenta AI poprawnego zapisu typografii (`*{bold}`, `_{italic}`, `__{underline}`, `~{strike}`), wyrównania tekstu, tabel ze scalaniem (`colspan`/`rowspan`), calloutów, diagramów Mermaid, obrazów ze skalowaniem oraz aktywnych powiązań z bazą (`@task{}`, `@event{}`, `task_list{}`, `kanban{}`, `calendar{}`, `burndown{}`, `progress_bar{}`).

---

## 2. Jak pobrać i skonfigurować Noven MCP Server

### Krok 1: Wymagania
- **Node.js 20+** (zalecane **Node.js 22 LTS**, wymagane m.in. przez natywne `fetch` / `AbortSignal.timeout` bez dodatkowych pakietów npm).
- **Sklonowane lub rozpakowane repozytorium Noven na dysku:** sam instalator `.msi` / `.exe` z GitHub Releases **nie instaluje** folderów `mcp-server/` ani `.agents/skills/`, dlatego należy zachować kopię repozytorium ze skryptem `mcp-server/index.js`.
- **Uruchomiona w tle aplikacja Noven Desktop** podczas używania MCP — przy starcie aplikacja otwiera lub tworzy bazę `data.db` oraz zapisuje aktywny port i token w plikach `.api_port` i `.api_token` w katalogu danych (`%APPDATA%/noven` na Windows, `~/Library/Application Support/noven` na macOS lub `~/.local/share/noven` na Linux).

### Krok 2A: Automatyczna konfiguracja (Claude Desktop & Cursor)
```bash
node mcp-server/setup-clients.js
```
Skrypt automatycznie wykryje absolutną ścieżkę do `mcp-server/index.js`, zaktualizuje konfigurację Claude Desktop oraz Cursor i wypisze gotowy fragment JSON dla pozostałych klientów.

### Krok 2B: Konfiguracja ręczna (`mcp_config.json` / `mcp.json` / CLI)

Wstaw poniższy blok do pliku konfiguracyjnego swojego klienta MCP (zastępując `<SCIEZKA_DO_REPO_NOVEN>` prawdziwą ścieżką na dysku):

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

Opcjonalnie możesz nadpisać wykrywanie katalogu danych, portu/tokenu API albo katalogu blokad zmiennymi środowiskowymi w `env`:

```json
{
  "mcpServers": {
    "noven": {
      "command": "node",
      "args": ["<SCIEZKA_DO_REPO_NOVEN>/mcp-server/index.js"],
      "env": {
        "NOVEN_HOME": "<OPCJONALNY_KATALOG_DANYCH_NOVEN>",
        "NOVEN_API_PORT": "48901",
        "NOVEN_API_TOKEN": "<TOKEN_Z_.api_token>",
        "NOVEN_IDE_API_PORT": "<PORT_Z_.ide_api_port>",
        "NOVEN_IDE_API_TOKEN": "<TOKEN_Z_.ide_api_token>",
        "NOVEN_IDE_BIN": "<OPCJONALNA_BINARKA_NOVEN_IDE>",
        "NOVEN_PHOTO_API_PORT": "<PORT_Z_.photo_api_port>",
        "NOVEN_PHOTO_API_TOKEN": "<TOKEN_Z_.photo_api_token>",
        "NOVEN_PHOTO_BIN": "<OPCJONALNA_BINARKA_NOVEN_PHOTO>",
        "NOVEN_LOCKS_DIR": "<OPCJONALNY_KATALOG_BLOKAD>"
      }
    }
  }
}
```

### Krok 3: Test poprawności serwera MCP
```bash
node mcp-server/test-mcp.js
```
Oczekiwany wynik: zaliczone testy Lock Guard (`assertResourceUnlocked`), mostków HTTP i fallbacków offline IDE/Photo oraz walidacji JSON-RPC (`initialize` v`2.2.0`, `tools/list` zawierające **69** narzędzi, `resources/list` z **3** zasobami oraz `tools/call: noven_get_status`).

---

## 3. Jak zainstalować i aktywować Skill `noven-text`

Aby agent AI nie generował zwykłego Markdowna (`**tekst**`) w miejscu aktywnej składni NovumText (`*{tekst}`, `@task{}`, `@event{}`, `calendar{}`), udostępnij mu plik **`.agents/skills/noven-text/SKILL.md`**:

- **W repozytorium Noven lub dowolnym projekcie ze wsparciem `.agents/skills`:**
  Skopiuj folder `.agents/skills/noven-text/` do katalogu `.agents/skills/` swojego workspace'u (lub globalnie do katalogu skilli swojego klienta, np. `~/.gemini/antigravity/skills/noven-text/` albo `.claude/skills/noven-text/`).
- **W dowolnym innym agencie / czacie:**
  Poproś agenta w pierwszej wiadomości o odczytanie zasobu MCP `noven://nvt-syntax` albo załącz plik `.agents/skills/noven-text/SKILL.md` do kontekstu rozmowy.

---

## 4. Przykładowy Prompt Startowy dla Agenta AI

Możesz skopiować i wkleić poniższy prompt swojemu agentowi AI po skonfigurowaniu MCP:

```text
Połącz się z serwerem MCP "noven".
1. Sprawdź status bazy przez noven_get_status i pobierz listę projektów przez noven_list_projects.
2. Przed tworzeniem lub edycją notatek .nvt przeczytaj zasób MCP noven://nvt-syntax
   (oraz plik .agents/skills/noven-text/SKILL.md, jeśli masz do niego dostęp).
3. Korzystaj wyłącznie z narzędzi noven_* do zarządzania zadaniami, sprintami, kalendarzem i notatkami.
```

---

## 5. Przegląd Narzędzi MCP (`noven_*` — 69 narzędzi)

| Obszar | Narzędzia |
|---|---|
| **System & Locki** | `noven_get_status`, `noven_get_active_context`, `noven_inspect_schema`, `noven_list_locks`, `noven_acquire_lock`, `noven_release_lock` |
| **Projekty & Kolumny** | `noven_list_projects`, `noven_get_project`, `noven_get_project_context`, `noven_create_project`, `noven_update_project`, `noven_set_project_target_date`, `noven_list_columns` |
| **Zadania Kanban** | `noven_list_tasks`, `noven_get_task`, `noven_get_kanban_board`, `noven_create_task`, `noven_update_task`, `noven_move_task`, `noven_schedule_task`, `noven_complete_task`, `noven_delete_task`, `noven_batch_tasks`, `noven_manage_task_relations` |
| **Wyszukiwanie** | `noven_search` *(zadania, notatki z excerptem i wydarzenia)* |
| **Kokpit & Kalendarz** | `noven_get_cockpit`, `noven_get_week_schedule`, `noven_get_time_blocking`, `noven_list_events`, `noven_get_event`, `noven_create_event`, `noven_update_event`, `noven_delete_event`, `noven_import_ics` |
| **Sprinty & Metryki** | `noven_list_sprints`, `noven_get_active_sprint`, `noven_create_sprint`, `noven_start_sprint`, `noven_end_sprint`, `noven_assign_task_to_sprint`, `noven_get_kpi_summary`, `noven_get_burndown`, `noven_get_velocity` |
| **Notatki & Graf & Vault** | `noven_list_notes`, `noven_get_note`, `noven_get_note_outline`, `noven_create_note`, `noven_update_note`, `noven_patch_note`, `noven_delete_note`, `noven_get_graph`, `noven_get_global_graph`, `noven_parse_nvt`, `noven_vault_sync`, `noven_sync_project_files`, `noven_git_status`, `noven_git_commit` |
| **Noven IDE (`noven_ide_*`)** | `noven_ide_status`, `noven_ide_discover_projects`, `noven_ide_open`, `noven_ide_workspace_search`, `noven_ide_git_changes`, `noven_ide_diagnostics` *(live HTTP + fallbacki offline dla statusu, odkrywania projektów, grep, `git status` i startu binarki)* |
| **Noven Photo (`noven_photo_*`)** | `noven_photo_status`, `noven_photo_list_recent`, `noven_photo_open`, `noven_photo_insert_layer`, `noven_photo_ai_providers`, `noven_photo_ai_generate` *(live HTTP + fallbacki offline dla RMBG, `photo_recent.json`, sondowania 8188/7860/8080 i startu `--open`; `ai_generate` ma timeout 180s i Lock Guard na `output_path`)* |

Szczegółowa specyfikacja uruchomieniowa znajduje się w [`mcp-server/README.md`](../mcp-server/README.md), a opis lokalnego serwera REST/WebSocket i blokad wieloagentowych w [`.agents/AGENTS.md`](../.agents/AGENTS.md).

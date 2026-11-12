# Noven dla Agentów AI — MCP Server i Skill NovenText (.nvt)

> Ten dokument jest przewodnikiem zarówno dla **użytkowników aplikacji Noven**, którzy chcą podpiąć zewnętrznego agenta AI (np. Antigravity, Cursor, Claude Desktop, Claude Code CLI, Codex CLI), jak i dla **samych agentów AI**, aby potrafiły poprawnie odkryć, skonfigurować i używać narzędzi Noven w wersji **Open Beta v0.9.0**.

---

## 1. Jakie narzędzia AI udostępnia Noven?

W repozytorium projektu [`https://github.com/ItlumNaimad/Noven`](https://github.com/ItlumNaimad/Noven) znajdują się dwa kluczowe komponenty do współpracy z zewnętrznymi agentami AI:

1. **Noven MCP Server (`mcp-server/index.js`, v2.1.0)**
   Lokalny serwer **Model Context Protocol (stdio JSON-RPC)** łączący agenta AI bezpośrednio z bazą danych SQLite aplikacji Noven (`noven.db`):
   - **49 narzędzi MCP** (projekty, kolumny, zadania Kanban, planowanie czasowe, Kokpit Dnia, kalendarz z wydarzeniami wielodniowymi i importem `.ics`, sprinty „Iskry”, metryki KPI/burndown/velocity, notatki `.nvt`, graf wiedzy, Vault sync, Git, blokady wieloagentowe).
   - **3 zasoby MCP:**
     - `noven://projects` — lista projektów i podsumowanie stanu
     - `noven://cockpit` — dzisiejszy stan Kokpitu Dnia (zadania Focus, zaległości, wydarzenia)
     - `noven://nvt-syntax` — wbudowana referencja składni NovumText (`.nvt`)

2. **Skill `noven-text` (`.agents/skills/noven-text/SKILL.md`)**
   Kompletny podręcznik składni aktywnego formatu dokumentów **NovumText (`.nvt`)**, który uczy agenta AI poprawnego zapisu typografii (`*{bold}`, `_{italic}`, `__{underline}`, `~{strike}`), wyrównania tekstu, tabel ze scalaniem (`colspan`/`rowspan`), calloutów, diagramów Mermaid, obrazów ze skalowaniem oraz aktywnych powiązań z bazą (`@task{}`, `@event{}`, `calendar{}`, `kanban{}`, `burndown{}`, `progress_bar{}`).

---

## 2. Jak pobrać i skonfigurować Noven MCP Server

### Krok 1: Wymagania
- **Node.js 22.5+** (MCP Server używa wbudowanego modułu `node:sqlite`, bez potrzeby instalowania dodatkowych pakietów npm).
- Skopiowany / sklonowany katalog repozytorium Noven (zawierający folder `mcp-server/`) lub pobrany pakiet źródłowy z oficjalnego repozytorium GitHub.
- Uruchomiona przynajmniej raz aplikacja **Noven Desktop**, aby została utworzona baza SQLite (domyślnie `%APPDATA%/noven/noven.db` na Windows, `~/.local/share/noven/noven.db` na Linux lub `~/Library/Application Support/noven/noven.db` na macOS).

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

Opcjonalnie możesz jawnie wskazać lokalizację pliku bazy danych:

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

### Krok 3: Test poprawności serwera MCP
```bash
node mcp-server/test-mcp.js
```
Oczekiwany wynik: zaliczone wszystkie 4 etapy walidacji JSON-RPC (`initialize`, `tools/list >= 40`, `resources/list`, `tools/call: noven_get_status`).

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

## 5. Przegląd Narzędzi MCP (`noven_*` — 49 narzędzi)

| Obszar | Narzędzia |
|---|---|
| **System & Locki** | `noven_get_status`, `noven_inspect_schema`, `noven_list_locks`, `noven_acquire_lock`, `noven_release_lock` |
| **Projekty & Kolumny** | `noven_list_projects`, `noven_get_project`, `noven_create_project`, `noven_update_project`, `noven_set_project_target_date`, `noven_list_columns` |
| **Zadania Kanban** | `noven_list_tasks`, `noven_get_task`, `noven_get_kanban_board`, `noven_create_task`, `noven_update_task`, `noven_move_task`, `noven_schedule_task`, `noven_complete_task`, `noven_delete_task` |
| **Kokpit & Kalendarz** | `noven_get_cockpit`, `noven_get_week_schedule`, `noven_list_events`, `noven_get_event`, `noven_create_event`, `noven_update_event`, `noven_delete_event`, `noven_import_ics` |
| **Sprinty & Metryki** | `noven_list_sprints`, `noven_get_active_sprint`, `noven_create_sprint`, `noven_start_sprint`, `noven_end_sprint`, `noven_assign_task_to_sprint`, `noven_get_kpi_summary`, `noven_get_burndown`, `noven_get_velocity` |
| **Notatki & Graf & Vault** | `noven_list_notes`, `noven_get_note`, `noven_create_note`, `noven_update_note`, `noven_delete_note`, `noven_get_graph`, `noven_get_global_graph`, `noven_parse_nvt`, `noven_vault_sync`, `noven_sync_project_files`, `noven_git_status`, `noven_git_commit` |

Szczegółowa specyfikacja uruchomieniowa znajduje się w [`mcp-server/README.md`](../mcp-server/README.md).

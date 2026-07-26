# Noven 1.0 — Plan Implementacji

> Desktopowa aplikacja do zarządzania projektami: Tauri 2 + Rust + SolidJS + SQLite.
> Notatki w formacie NovumText (.nvt) jako aktywne dokumenty powiązane z bazą danych projektu.

## Stan projektu

Projekt jest na etapie **greenfield** — istnieją tylko pliki dokumentacyjne:
- [README.md](file:///C:/Users/naimad/Documents/Noven/README.md) — pełna specyfikacja (2461 linii)
- [AGENTS.md](file:///C:/Users/naimad/Documents/Noven/AGENTS.md) — protokół współpracy AI agentów (975 linii)

Brak jakiegokolwiek kodu źródłowego, konfiguracji ani zależności.

---

## User Review Required

> [!IMPORTANT]
> Plan dzieli implementację na **7 faz** (~14 tygodni). Każda faza jest logicznie zamknięta i dostarczalna.
> Potrzebna decyzja: **czy zaczynamy od Fazy 1**, czy chcesz modyfikacje w priorytetach/zakresie.

> [!WARNING]
> **AGENTS.md identyfikuje 5 krytycznych problemów architektonicznych (P1, P2, P3, P13 + P4).** Ten plan uwzględnia poprawki tych problemów od samego początku, zamiast odkładać je na później. Konkretnie:
> - **P3 (SQLite Pool antypattern)** — od razu implementujemy single writer + multiple readers
> - **P7 (Priority magic numbers)** — od razu TEXT enum zamiast INTEGER
> - **P4 (Author tracking)** — pole `source` w tabelach od początku
> - **P11 (Ścieżki Windows)** — `dirs` crate zamiast hardcoded `~/.noven/`
> - **P13 (Dual-write .nvt/SQLite)** — pole `sync_status` w tasks od migracji 001
> - **P1 (API dla CLI)** i **P2 (Race conditions)** — odłożone do Fazy 7 (CLI API nie jest krytyczne dla MVP 1.0)

## Open Questions

> [!IMPORTANT]
> **Q1: Kolejność implementacji** — README.md sugeruje 7 sprintów po 2 tygodnie.
> Czy chcesz trzymać się tego harmonogramu, czy wolisz zacząć od innej fazy?

> [!IMPORTANT]
> **Q2: Scope Fazy 1** — Czy chcesz, żebym od razu zaczął implementację Fazy 1 po zatwierdzeniu planu,
> czy wolisz najpierw review każdej fazy osobno?

> [!NOTE]
> **Q3: Wersja `@solidjs/router`** — AGENTS.md (P10, §7.4) zaleca aktualizację do 0.15.x.
> Czy chcesz 0.14 (jak w README) czy najnowszą stabilną?

---

## Architektura Ogólna

```mermaid
graph TB
    subgraph Frontend["Frontend (SolidJS + TypeScript)"]
        UI["WebView UI"]
        Stores["SolidJS Stores"]
        Router["SolidJS Router"]
    end
    
    subgraph IPC["Tauri IPC Bridge"]
        Invoke["invoke()"]
        Listen["listen()"]
        Emit["emit()"]
    end
    
    subgraph Backend["Backend (Rust)"]
        Commands["Tauri Commands"]
        DB["SQLite (rusqlite)"]
        Parser["NVT Parser"]
        Services["Services (Undo, Backup, Settings)"]
    end
    
    subgraph Storage["System plików"]
        SQLiteFile["data.db"]
        NVT["pliki .nvt"]
        Settings["settings.json"]
        Themes["*.nvt-theme"]
    end
    
    UI --> Invoke --> Commands
    Commands --> DB --> SQLiteFile
    Commands --> Parser --> NVT
    Commands --> Services --> Settings
    Listen --> UI
    Commands --> Emit --> Listen
```

---

## Proposed Changes

### Faza 1: Fundament (Tydzień 1-2)

**Cel:** Działający szkielet aplikacji — Tauri 2 startuje, SolidJS renderuje layout, SQLite przyjmuje dane.

---

#### Backend — Inicjalizacja projektu Tauri 2

##### [NEW] `src-tauri/Cargo.toml`
Zależności Rust:
- `tauri = "2"` z features: `shell-open`, `tray-icon`, `global-shortcut`
- `rusqlite = "0.31"` z `bundled`
- `serde`, `serde_json`, `uuid`, `chrono`
- `dirs = "5"` (cross-platform ścieżki — **poprawka P11**)
- `tokio` (async runtime wymagany przez Tauri 2)

##### [NEW] `src-tauri/src/main.rs`
Entry point Tauri. Rejestracja komend, setup bazy danych, inicjalizacja pluginów.

##### [NEW] `src-tauri/src/lib.rs`
Module exports dla wszystkich submodułów.

##### [NEW] `src-tauri/src/db/mod.rs`
Moduł bazy danych — reexporty.

##### [NEW] `src-tauri/src/db/connection.rs`
**Poprawka P3:** Zamiast "pool":
```rust
pub struct Database {
    writer: Mutex<Connection>,    // Single writer
    reader_pool: Vec<Connection>, // Multiple read-only connections
}
```
- Writer z `Mutex<Connection>` — jeden zapis naraz
- Readery z `PRAGMA query_only = true`
- Automatyczna inicjalizacja katalogu danych przez `dirs::data_dir()` (**P11**)

##### [NEW] `src-tauri/src/db/migrations.rs`
System migracji:
- Migracja 001: `projects`, `kanban_columns`, `tasks`, `tags`, `project_tags`, `task_tags`, `task_groups`, `task_group_members`
- **Poprawka P7:** `priority TEXT DEFAULT 'none'` zamiast `INTEGER DEFAULT 0`
- **Poprawka P4:** pole `source TEXT DEFAULT 'ui'` w `tasks` i `task_movements`
- **Poprawka P13:** pole `sync_status TEXT DEFAULT 'synced'` w `tasks`
- `PRAGMA journal_mode=WAL` dla lepszej współbieżności
- `PRAGMA foreign_keys=ON`

##### [NEW] `src-tauri/src/db/models.rs`
Struktury danych (serde Serialize/Deserialize):
- `Project`, `KanbanColumn`, `Task`, `Tag`, `TaskGroup`
- Priority jako enum: `None | Low | Medium | High | Critical`

##### [NEW] `src-tauri/src/db/projects.rs`
CRUD operacje na projektach:
- `create_project`, `get_project`, `list_projects`, `update_project`, `delete_project`
- Auto-tworzenie 5 domyślnych kolumn kanban przy nowym projekcie

##### [NEW] `src-tauri/src/db/columns.rs`
CRUD operacje na kolumnach kanban:
- `create_column`, `list_columns`, `update_column`, `delete_column`, `reorder_columns`

##### [NEW] `src-tauri/src/utils/mod.rs` + `id.rs`
UUID v4 generation utility.

##### [NEW] `src-tauri/src/commands/mod.rs`
Rejestracja komend Tauri (macro `generate_handler!`).

##### [NEW] `src-tauri/src/commands/project_commands.rs`
`#[tauri::command]` wrappery dla project CRUD.

##### [NEW] `src-tauri/src/commands/column_commands.rs`
`#[tauri::command]` wrappery dla column CRUD.

---

#### Frontend — Inicjalizacja SolidJS

##### [NEW] `package.json`
Zależności:
```json
{
  "dependencies": {
    "@tauri-apps/api": "^2",
    "solid-js": "^1.8",
    "@solidjs/router": "^0.15"
  },
  "devDependencies": {
    "@tauri-apps/cli": "^2",
    "vite": "^5",
    "vite-plugin-solid": "^2",
    "typescript": "^5"
  }
}
```

##### [NEW] `tsconfig.json`, `vite.config.ts`
Standardowa konfiguracja Vite + SolidJS + Tauri.

##### [NEW] `src/index.html`
Entry point HTML z `<div id="root">`.

##### [NEW] `src/App.tsx`
Root component + Router setup.

##### [NEW] `src/styles/global.css`
- Reset CSS
- CSS custom properties z motywu (dark theme domyślny z README sekcja 13)
- Scrollbar styling
- Typografia (Inter, JetBrains Mono)

##### [NEW] `src/styles/layout.css`
Layout: sidebar (64px) + main area.

##### [NEW] `src/styles/sidebar.css`
Discord-style icon sidebar.

##### [NEW] `src/components/layout/AppShell.tsx`
Główny layout: `<Sidebar>` + `<MainArea>`.

##### [NEW] `src/components/layout/Sidebar.tsx`
Wąski sidebar (64px) z ikonami projektów, logo Noven, przycisk "+", przycisk "⚙".

##### [NEW] `src/components/layout/SidebarProjectIcon.tsx`
Pojedyncza ikona projektu z tooltip.

##### [NEW] `src/components/layout/MainArea.tsx`
Główny obszar z TabBar.

##### [NEW] `src/components/layout/HomeScreen.tsx`
Ekran startowy: logo, "Nowy projekt", skróty klawiszowe.

##### [NEW] `src/stores/projectStore.ts`
SolidJS store dla projektów — `createStore` + Tauri invoke.

##### [NEW] `src/lib/tauri-api.ts`
Typed wrapper na `invoke()` — type-safe API calls.

##### [NEW] `src/types/project.ts`, `src/types/column.ts`
Definicje typów TypeScript matching Rust models.

##### [NEW] `src/components/common/Modal.tsx`, `Button.tsx`, `Input.tsx`
Reużywalne komponenty UI z design systemem.

---

### Faza 2: System Kanban (Tydzień 3-4)

**Cel:** Pełna tablica kanban z drag & drop, kartami zadań, filtrami i grupami.

---

#### Backend

##### [NEW] `src-tauri/src/db/tasks.rs`
CRUD zadań + operacje:
- `create_task`, `get_task`, `list_tasks`, `update_task`, `delete_task`
- `move_task` — zmiana kolumny + zapis do `task_movements` + auto `completed_at`
- `set_active_task` — oznacz jako aktywne (max 1 per projekt)
- `get_tasks_by_group`, `get_tasks_by_sprint`

##### [NEW] `src-tauri/src/db/tags.rs`
CRUD tagów + powiązania `project_tags`, `task_tags`.

##### [NEW] `src-tauri/src/db/stats.rs`
Aktualizacja `daily_stats` przy operacjach na taskach.
**Poprawka P12:** trigger rekalkuracji `daily_stats` przy modyfikacji `completed_at`.

##### [NEW] `src-tauri/src/commands/task_commands.rs`
Komendy Tauri: create, list, update, delete, move, set_active.

#### Frontend

##### [NEW] `src/styles/kanban.css`
Stylowanie tablicy kanban: board, kolumny, karty, drag overlay, WIP limit warning.

##### [NEW] `src/components/kanban/KanbanBoard.tsx`
Tablica kanban — kontener kolumn z horizontal scroll.

##### [NEW] `src/components/kanban/KanbanColumn.tsx`
Kolumna z nagłówkiem, licznikiem tasków, WIP limit indicator, drop zone.

##### [NEW] `src/components/kanban/KanbanColumnHeader.tsx`
Nagłówek kolumny z kolorem, nazwą, WIP limit badge, menu kontekstowe.

##### [NEW] `src/components/kanban/TaskCard.tsx`
Karta zadania: tytuł, priority badge, tagi, deadline, drag handle.

##### [NEW] `src/components/kanban/TaskModal.tsx`
Modal szczegółów taska: edycja wszystkich pól, grupy, tagi, historia przeniesień.

##### [NEW] `src/components/kanban/TaskForm.tsx`
Formularz tworzenia/edycji taska.

##### [NEW] `src/components/kanban/QuickAddTask.tsx`
Inline dodawanie taska u dołu kolumny.

##### [NEW] `src/components/kanban/AddColumnModal.tsx`
Modal dodawania/edycji kolumny.

##### [NEW] `src/stores/taskStore.ts`
SolidJS store dla tasków — CRUD + optimistic updates.

##### [NEW] `src/stores/columnStore.ts`
SolidJS store dla kolumn.

##### [NEW] `src/components/layout/ProjectContextPanel.tsx`
Wysuwany panel kontekstu po najechaniu na ikonę projektu w sidebar.

##### [NEW] `src/components/layout/StatusBar.tsx`
Dolny pasek: aktywny sprint, aktywny task, timer.

##### [NEW] `src/components/layout/TabBar.tsx`
Przełączanie widoków: Kanban | Notatki | Wykresy | Graf | Sprint.

##### [NEW] `src/components/common/PriorityBadge.tsx`, `TagBadge.tsx`, `ContextMenu.tsx`, `Tooltip.tsx`
Komponenty pomocnicze.

##### [NEW] `src/lib/shortcuts.ts`
Manager skrótów klawiszowych (Kanban: N, E, Delete, ←→↑↓, Space, 1234).

---

### Faza 3: Wykresy i Sprinty (Tydzień 5-6)

**Cel:** Dashboard statystyk z 5 typami wykresów + pełny system sprintów.

---

#### Backend

##### `src-tauri/src/db/migrations.rs`
Migracja 002: `sprints`, `daily_stats`, `task_movements` (jeśli nie w 001).

##### [NEW] `src-tauri/src/db/sprints.rs`
CRUD sprintów:
- `create_sprint`, `start_sprint`, `end_sprint`
- `assign_tasks_to_sprint`, `calculate_velocity`
- Constraint: max 1 aktywny sprint per projekt

##### [NEW] `src-tauri/src/commands/sprint_commands.rs`
Komendy Tauri dla sprintów.

##### [NEW] `src-tauri/src/commands/chart_commands.rs`
Komendy do pobierania danych wykresów:
- `get_daily_completed` — dane do bar chart
- `get_column_distribution` — dane do circle chart
- `get_burndown_data` — burndown per sprint
- `get_velocity_data` — velocity między sprintami
- Wszystkie z filtrem `group_slug` i `sprint_id`

#### Frontend

Zależności do dodania: `chart.js`, `solid-chartjs`.

##### [NEW] `src/styles/charts.css`
Styling dashboard wykresów.

##### [NEW] `src/components/charts/ChartDashboard.tsx`
Dashboard layout: 2x2 grid z wykresami + kontrolkami.

##### [NEW] `src/components/charts/BarChart.tsx`
Wykres słupkowy: zadania ukończone / dzień.

##### [NEW] `src/components/charts/ProgressCircle.tsx`
Wykres kołowy: rozkład tasków po kolumnach.

##### [NEW] `src/components/charts/SprintBurndown.tsx`
Burndown chart z linią idealną i faktyczną.

##### [NEW] `src/components/charts/VelocityChart.tsx`
Porównanie velocity między sprintami.

##### [NEW] `src/components/charts/ChartControls.tsx`
Filtry: grupa, zakres dat, sprint.

##### [NEW] `src/components/sprint/SprintView.tsx`
Widok aktywnego sprintu: cel, postęp, taski, burndown.

##### [NEW] `src/components/sprint/SprintPlanner.tsx`
Planowanie sprintu: drag tasków z backlogu.

##### [NEW] `src/components/sprint/SprintTimer.tsx`
Countdown do końca sprintu.

##### [NEW] `src/components/sprint/SprintHistory.tsx`
Lista zakończonych sprintów z metrykami.

##### [NEW] `src/stores/sprintStore.ts`
SolidJS store dla sprintów.

---

### Faza 4: Notatki i Parser NovumText (Tydzień 7-9)

**Cel:** Pełny edytor .nvt z live preview, parser NVT (lexer → AST → HTML), synchronizacja checkboxów z kanbanem.

> [!IMPORTANT]
> To najobszerniejsza faza — parser NVT to serce aplikacji.
> Faza ta zajmie ~3 tygodnie (najdłuższa).

---

#### Backend

##### `src-tauri/src/db/migrations.rs`
Migracja 003: `notes`, `note_links`.

##### [NEW] `src-tauri/src/db/notes.rs`
CRUD notatek:
- `create_note`, `get_note`, `list_notes`, `update_note`, `delete_note`
- `get_note_content` — odczyt .nvt z dysku
- `save_note_content` — zapis .nvt + update `content_hash`

##### [NEW] `src-tauri/src/commands/note_commands.rs`
Komendy Tauri dla notatek.

##### [NEW] `src-tauri/src/nvt_parser/mod.rs`
Moduł parsera NovumText — reexporty.

##### [NEW] `src-tauri/src/nvt_parser/tokens.rs`
Definicje tokenów:
```rust
enum Token {
    Heading(u8, String),       // # ## ### ####
    Text(String),
    Bold(String),              // *{...}
    Italic(String),            // _{...}
    Strikethrough(String),     // ~{...}
    Underline(String),         // __{...}
    SizePlus(u8, String),      // +{} ++{} +++{}
    SizeMinus(u8, String),     // -{} --{}
    InlineCode(String),        // `...`
    CodeBlock(Option<String>, String), // code{lang} ... code{}
    HorizontalRule(HashMap<String,String>), // ---{options}
    ListStart, ListItem(String), ListEnd,
    EnumStart, EnumItem(u32, String), EnumEnd,
    Checkbox(CheckboxState, String, Option<TaskAnnotation>),
    Reference(String, Option<String>),  // ref{path, text}
    PointLink(Vec<String>),    // p{slug1, slug2}
    Embed(String, Option<String>), // embed{path::heading}
    Image(String, HashMap<String,String>),
    TableStart(HashMap<String,String>),
    TableRow(Vec<TableCell>),
    TableEnd,
    Callout(CalloutType, String),
    LiveBinding(BindingType, HashMap<String,String>),
    Conditional(String),       // if{condition}
    RawBlock(String),
    Id(String),                // @id{...}
    Group(Vec<String>),        // @group{...}
    AiBlock(HashMap<String,String>, String), // ai{} (render jako static callout w 1.0)
    Newline,
    Eof,
}
```

##### [NEW] `src-tauri/src/nvt_parser/lexer.rs`
Tokenizer — char-by-char scanner z escape handling (`\`).

##### [NEW] `src-tauri/src/nvt_parser/ast.rs`
Definicje węzłów AST: `Document`, `Block`, `Inline`, `HeadingNode`, `TableNode`, etc.

##### [NEW] `src-tauri/src/nvt_parser/parser.rs`
Parser: tokens → AST. Error recovery — przy błędzie parsuj dalej.

##### [NEW] `src-tauri/src/nvt_parser/table_parser.rs`
Specjalizowany parser tabel: colspan (`|>`), rowspan (`v`, `|^`).

##### [NEW] `src-tauri/src/nvt_parser/renderer.rs`
AST → HTML rendering z CSS class annotations.

##### [NEW] `src-tauri/src/nvt_parser/data_binder.rs`
Resolving live bindings:
- `bar_graph{group=X}` → query do SQLite → JSON data
- `kanban{group=X}` → query → HTML embedded kanban
- `task_list{filter=X}` → query → HTML lista
- `progress_bar{}` → query → HTML progress bar
- `countdown{sprint=current}` → calculate → text

##### [NEW] `src-tauri/src/nvt_parser/validator.rs`
Walidacja + error recovery — graceful degradation.

##### [NEW] `src-tauri/src/services/file_watcher.rs`
Hot-reload .nvt:
- **Poprawka P2/P8:** Tauri 2 `watcher` API zamiast `notify` crate
- Debounce 500ms
- Hash validation przed operacjami

#### Frontend

##### [NEW] `src/styles/editor.css`
Stylowanie edytora: split view, line numbers, syntax highlighting preview.

##### [NEW] `src/components/notes/NoteTree.tsx`
Drzewko folderów/plików — create/rename/delete/drag reorder.

##### [NEW] `src/components/notes/NoteEditor.tsx`
Textarea z line numbers (monospace font), auto-resize.

##### [NEW] `src/components/notes/NotePreview.tsx`
Renderowany HTML z live widgetami (wykresy, embedded kanban).

##### [NEW] `src/components/notes/NoteSplitView.tsx`
Split: edytor | preview z sync scroll.

##### [NEW] `src/components/notes/NoteToolbar.tsx`
Toolbar: bold, italic, heading, list, table, insert binding.

##### [NEW] `src/components/notes/NoteNewModal.tsx`
Modal tworzenia notatki.

##### [NEW] `src/stores/noteStore.ts`
SolidJS store dla notatek.

---

### Faza 5: Graf Powiązań (Tydzień 10-11)

**Cel:** Interaktywny graf wiedzy z d3-force — atomizacja nagłówków, point links, zoom/pan/filter.

---

#### Backend

##### [NEW] `src-tauri/src/commands/graph_commands.rs`
Komendy:
- `get_project_graph` — graf per projekt
- `get_global_graph` — graf wszystkich projektów (home screen)
- Budowanie nodes z nagłówków .nvt, edges z `p{}`, `embed{}`, `ref{}`
- **Poprawka P6:** LRU cache (TTL 30s) na dane grafu, invalidacja przy zmianie `notes`/`note_links`

#### Frontend

Zależności do dodania: `d3-force`, `d3-selection`.

##### [NEW] `src/styles/graph.css`
Stylowanie widoku grafu: canvas area, kontrolki, minimap.

##### [NEW] `src/components/graph/GraphView.tsx`
Canvas + d3-force simulation:
- Nodes: rozmiar wg heading level, kolor wg projektu
- Edges: grubość wg type (point/embed/reference)
- Opacity: niedawno edytowane = jasne

##### [NEW] `src/components/graph/GraphControls.tsx`
Zoom, filtry (projekt, tag, typ krawędzi), search.

##### [NEW] `src/components/graph/GraphTooltip.tsx`
Tooltip na hover: nazwa, projekt, ostatnia edycja, ilość powiązań.

##### [NEW] `src/components/graph/GraphMinimap.tsx`
Minimapa w rogu.

##### [NEW] `src/lib/graph-simulation.ts`
d3-force setup: `forceSimulation`, `forceLink`, `forceManyBody`, `forceCollide`, `forceCenter`.

##### [NEW] `src/stores/graphStore.ts`
SolidJS store dla danych grafu.

---

### Faza 6: Polish i UX (Tydzień 12-13)

**Cel:** Undo/redo, backup, theming, settings, command palette, widget, system tray, animacje.

---

#### Backend

##### [NEW] `src-tauri/src/services/undo_redo.rs`
Undo/redo stack:
- In-memory stack + persystencja do `undo_history`
- **Poprawka P5:** pole `is_ai_generated` w undo_history
- Max N kroków (konfigurowalne)
- Batch actions support

##### [NEW] `src-tauri/src/services/backup.rs`
Auto-backup:
- Kopia `data.db` co N godzin (konfigurowalne)
- Backup przy zamykaniu aplikacji
- Rotacja: max N plików
- Manual backup trigger

##### [NEW] `src-tauri/src/services/settings.rs`
Load/save `settings.json`:
- `AppSettings` z pełną strukturą z README sekcja 12
- Default values
- Debounce 1s na zapis

##### [NEW] `src-tauri/src/services/theme.rs`
- Parse `.nvt-theme` JSON
- Apply CSS variables do frontend
- Custom CSS injection

##### [NEW] `src-tauri/src/services/export.rs`
Export do HTML (PDF — przyszłościowe).

##### [NEW] `src-tauri/src/commands/settings_commands.rs`
Komendy: `get_settings`, `update_settings`, `reset_settings`.

##### [NEW] `src-tauri/src/commands/backup_commands.rs`
Komendy: `create_backup`, `list_backups`, `restore_backup`.

##### [NEW] `src-tauri/src/commands/theme_commands.rs`
Komendy: `list_themes`, `load_theme`, `get_current_theme`.

#### Frontend

##### [NEW] `src/styles/modal.css`, `settings.css`, `widget.css`, `command-palette.css`
Stylowanie modali, ustawień, widgetu, command palette.

##### [NEW] `src/components/settings/SettingsModal.tsx`
Modal ustawień z tabami: General, Appearance, Editor, Kanban, Shortcuts, AI, Advanced.

##### [NEW] `src/components/settings/Settings*.tsx` (7 plików)
Poszczególne sekcje ustawień.

##### [NEW] `src/components/common/CommandPalette.tsx`
Command Palette (Ctrl+K):
- Fuzzy search
- Komendy, projekty, taski, notatki
- Sekcja "ostatnio używane"

##### [NEW] `src/components/common/Toast.tsx`
System notyfikacji toast.

##### [NEW] `src/stores/settingsStore.ts`, `uiStore.ts`, `undoStore.ts`
Stores dla ustawień, UI state, undo.

##### [NEW] `src/lib/theme.ts`
Ładowanie motywu → CSS variables na `:root`.

##### [NEW] `assets/default-themes/noven-dark.nvt-theme`
##### [NEW] `assets/default-themes/noven-light.nvt-theme`
##### [NEW] `assets/default-themes/noven-midnight.nvt-theme`
3 bundlowane motywy z pełnymi definicjami kolorów z README sekcja 13.

#### Widget i System Tray

##### Widget — Tauri multi-window
Mini-okno 320x480px: postęp projektu, aktywny task z timerem, lista następnych tasków.

##### System Tray
Ikona z menu kontekstowym: otwórz, szybki task, aktywny task, sprint info, zamknij.

---

### Faza 7: QA, Release i CLI API (Tydzień 14)

**Cel:** Testowanie, profiling, bundling + opcjonalny lokalny API serwer (dla przyszłej integracji CLI).

---

#### Testowanie
- Edge cases parser NVT (malformed input, nested bindings, escape chars)
- Performance: 500+ tasków, 100+ notatek
- Memory leak check
- Wszystkie keyboard shortcuts

#### Bundling
- Windows `.exe` (Tauri bundler) — **priorytet** (docelowa platforma)
- Linux `.AppImage` / `.deb` (opcjonalnie)

#### Opcjonalnie: Lokalny API serwer (**poprawki P1**)

##### [NEW] `src-tauri/src/api_server/` (cały moduł)
- `server.rs` — axum na localhost z dynamicznym portem
- `routes/` — REST API (tasks, projects, notes, sprints, columns, graph, charts, system)
- `ws.rs` — WebSocket event bus
- `auth.rs` — Bearer token z `~/.noven/.api_token`
- **Poprawka P9:** generowanie `noven.json` w katalogu projektu

> [!NOTE]
> API serwer jest oznaczony jako **opcjonalny w MVP 1.0**. Wymagany dopiero dla Noven 2.0 (AI CLI orkiestracja).
> Implementacja tego modułu może być odłożona, jeśli priorytetem jest release core features.

---

## Podsumowanie Plików

| Faza | Nowe pliki | Kluczowe komponenty |
|------|-----------|---------------------|
| **1. Fundament** | ~25 | Tauri init, SQLite, layout, sidebar, home screen |
| **2. Kanban** | ~18 | Board, columns, cards, drag&drop, task modal |
| **3. Wykresy + Sprinty** | ~14 | Chart.js dashboard, sprint planner, burndown |
| **4. NovumText** | ~16 | Lexer, parser, AST, renderer, data binder, editor |
| **5. Graf** | ~8 | d3-force graph, minimap, controls |
| **6. Polish** | ~20 | Undo/redo, themes, settings, command palette, widget |
| **7. QA + Release** | ~10 | Tests, bundler config, API server (opcjonalny) |
| **Łącznie** | **~111** | |

## Poprawki AGENTS.md wbudowane w plan

| Problem | Krytyczność | Rozwiązanie w planie | Faza |
|---------|-------------|---------------------|------|
| **P3** — SQLite Pool | 🔴 Krytyczny | `Mutex<Connection>` writer + read-only readers | 1 |
| **P7** — Priority magic numbers | 🟡 Średni | `TEXT` enum zamiast `INTEGER` | 1 |
| **P4** — Brak author tracking | 🟠 Wysoki | `source TEXT` w tasks, task_movements | 1 |
| **P11** — Ścieżki Windows | 🟡 Niski | `dirs` crate, `NOVEN_HOME` env var | 1 |
| **P13** — Dual-write .nvt/SQLite | 🔴 Krytyczny | `sync_status` w tasks, jednokierunkowy sync | 1+4 |
| **P12** — daily_stats niespójne | 🟢 Obserwacja | Trigger rekalkuracji przy zmianach | 2 |
| **P5** — Undo/Redo pętle | 🟠 Wysoki | `is_ai_generated` w undo_history | 6 |
| **P6** — Brak cache grafu | 🟠 Wysoki | LRU cache z TTL 30s | 5 |
| **P8** — notify crate na Windows | 🟡 Średni | Tauri 2 watcher API + debounce | 4 |
| **P2** — Race conditions .nvt | 🔴 Krytyczny | File locking + debounce + hash validation | 4 |
| **P1** — Brak API dla CLI | 🔴 Krytyczny | Opcjonalny axum serwer | 7 |
| **P9** — Brak noven.json | 🟡 Średni | Auto-generowanie noven.json | 7 |

---

## Verification Plan

### Automated Tests
```bash
# Rust unit tests (parser NVT, db operations, migrations)
cargo test

# Frontend lint
npm run lint

# Rust formatting + clippy
cargo fmt --check
cargo clippy -- -D warnings

# Build verification
cargo tauri build
```

### Manual Verification
- Uruchomienie `cargo tauri dev` po każdej fazie
- Tworzenie projektu → dodawanie kolumn → tworzenie tasków → drag & drop
- Tworzenie notatki .nvt z live bindings → weryfikacja preview
- Graf powiązań: tworzenie `p{}` links → sprawdzenie renderowania
- Undo/redo na każdej operacji
- Przełączanie motywów (dark/light/midnight)
- Command palette: fuzzy search po taskach, notatkach
- Widget: weryfikacja real-time update aktywnego taska

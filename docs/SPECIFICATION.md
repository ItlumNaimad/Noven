

# Noven — Dokumentacja Projektowa v1.0

> [!NOTE]
> **Kontekst struktury Monorepo (`0.9.4-beta-0.5`):** Poniższy dokument stanowi pierwotną specyfikację projektową i model koncepcyjny z etapu *Noven v1.0*. Od kamienia milowego `0.9.4-beta-0.5` kod został podzielony na monorepo:
> - `src/` → [`apps/noven-app/src/`](../apps/noven-app/src/) (+ współdzielone `@noven/editor` i `@noven/ui-tokens` w `packages/`)
> - `src-tauri/` → [`apps/noven-app/src-tauri/`](../apps/noven-app/src-tauri/) (+ współdzielone `crates/noven-core/` i `crates/noven-nvt-core/`)
> - Zbiorczy przegląd aktualnej architektury i komend startowych znajduje się w [`README.md`](../README.md).

## Spis Treści

```
1. Wizja Produktu
2. Architektura Techniczna
3. Stos Technologiczny
4. Struktura Projektu
5. Baza Danych
6. Interfejs Użytkownika
7. System Kanban
8. NovumText (.nvt) — Specyfikacja Formatu
9. System Wykresów i Statystyk
10. Widok Grafu Powiązań
11. System Sprintów
12. Ustawienia Aplikacji
13. System Motywów (Theming)
14. Skróty Klawiszowe
15. Widget i System Tray
16. Backup i Migracje
17. Undo/Redo
18. Command Palette
19. Mapa Implementacji
20. Przyszłość — Noven 2.0
```

---

## 1. Wizja Produktu

### Czym jest Noven

Noven to desktopowa aplikacja do zarządzania projektami łącząca tablicę Kanban, system notatek w autorskim formacie NovumText (.nvt), wizualizację postępów przez wykresy oraz graf powiązań wiedzy w stylu Obsidian.

### Kluczowe Założenia

```
LEKKA         — Tauri, ~20 MB instalka, ~80 MB RAM
SZYBKA        — Rust backend, SolidJS frontend, SQLite
OFFLINE-FIRST — wszystko lokalne, zero zależności od chmury
ROZSZERZALNA  — przygotowana pod AI orkiestrację (Noven 2.0)
SPÓJNA        — notatki .nvt są aktywnym interfejsem do danych projektu
```

### Problem Który Rozwiązujemy

Istniejące narzędzia zmuszają do przeskakiwania między:
- Tablicą kanban (Trello/Jira) — zarządzanie taskami
- Notatnikiem (Obsidian/Notion) — dokumentacja i wiedza
- Arkuszem/dashboardem — statystyki i wykresy
- Osobnym narzędziem — sprinty i planowanie

Noven łączy to w jedną aplikację gdzie **notatki NovumText są aktywnym dokumentem** — reagują na bazę danych projektu i mają na nią wpływ. Plik .nvt to jednocześnie notatka, interfejs do kanbana, dashboard statystyk i dokument do eksportu.

---

## 2. Architektura Techniczna

### Schemat Warstw

```
┌─────────────────────────────────────────────────────┐
│           Warstwa Prezentacji (WebView)              │
│              SolidJS + TypeScript                    │
│    Kanban UI, Edytor NVT, Wykresy, Graf, Widget     │
├─────────────────────────────────────────────────────┤
│             Tauri IPC Bridge (JSON)                  │
│         invoke() / listen() / emit()                 │
├─────────────────────────────────────────────────────┤
│             Warstwa Logiki (Rust)                    │
│   SQLite (rusqlite) — jedyne źródło prawdy          │
│   Parser NovumText (lexer → AST → HTML)             │
│   Undo/Redo Stack                                   │
│   Backup Manager                                    │
│   Theme Loader                                      │
│   Settings Manager                                  │
│   Shortcut Manager (global hotkeys)                 │
├─────────────────────────────────────────────────────┤
│           System Plików                              │
│   ~/.noven/                                         │
│   ├── data.db              (SQLite)                 │
│   ├── settings.json                                 │
│   ├── backups/                                      │
│   ├── themes/                                       │
│   ├── projects/                                     │
│   │   └── {project_id}/                             │
│   │       ├── notes/       (pliki .nvt)             │
│   │       ├── assets/      (obrazki, pliki)         │
│   │       └── docs/        (dokumentacja)           │
│   └── widget.html                                   │
└─────────────────────────────────────────────────────┘
```

### Zasady Architektury

```
1. SINGLE SOURCE OF TRUTH
   SQLite jest jedynym źródłem prawdy.
   Pliki .nvt na dysku to reprezentacja — przy konflikcie
   wygrywa baza danych.

2. UNIDIRECTIONAL DATA FLOW
   UI → invoke() → Rust Command → SQLite → Response → UI
   Nigdy: UI → bezpośrednio SQLite

3. EVENT-DRIVEN SYNC
   Gdy .nvt zmienia task w bazie → emituj event → UI odświeża kanban
   Gdy kanban zmienia task → emituj event → edytor .nvt odświeża checkbox

4. LAZY LOADING
   Graf powiązań buduj on-demand (nie przy starcie).
   Parsuj .nvt dopiero gdy użytkownik otwiera notatkę.

5. GRACEFUL DEGRADATION
   Jeśli plik .nvt zawiera błąd składni — renderuj to co się da,
   pokaż ostrzeżenie, nie crashuj.
```

---

## 3. Stos Technologiczny

### Backend (Rust)

```toml
# src-tauri/Cargo.toml
[dependencies]
tauri = { version = "2", features = [
    "shell-open",
    "system-tray",
    "global-shortcut",
    "window-all"
] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
rusqlite = { version = "0.31", features = ["bundled"] }
uuid = { version = "1", features = ["v4"] }
chrono = { version = "0.4", features = ["serde"] }
notify = "6"           # file watcher do hot-reload .nvt
```

### Frontend (SolidJS + TypeScript)

```json
{
    "dependencies": {
        "@tauri-apps/api": "^2",
        "solid-js": "^1.8",
        "@solidjs/router": "^0.14",
        "chart.js": "^4.4",
        "solid-chartjs": "^1",
        "@thisbeyond/solid-dnd": "^0.7",
        "d3-force": "^3",
        "d3-selection": "^3"
    },
    "devDependencies": {
        "@tauri-apps/cli": "^2",
        "vite": "^5",
        "vite-plugin-solid": "^2",
        "typescript": "^5"
    }
}
```

---

## 4. Struktura Projektu

```
noven/
├── src-tauri/                           # RUST BACKEND
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   ├── icons/
│   └── src/
│       ├── main.rs                      # Entry point, Tauri builder
│       ├── lib.rs                       # Module exports
│       │
│       ├── db/
│       │   ├── mod.rs
│       │   ├── connection.rs            # Pool, inicjalizacja
│       │   ├── models.rs                # Struktury danych (serde)
│       │   ├── migrations.rs            # Wersjonowanie schematu
│       │   ├── projects.rs              # CRUD projekty
│       │   ├── tasks.rs                 # CRUD zadania + statystyki
│       │   ├── columns.rs               # CRUD kolumny kanban
│       │   ├── notes.rs                 # CRUD notatki
│       │   ├── sprints.rs               # CRUD sprinty
│       │   ├── tags.rs                  # CRUD tagi
│       │   └── stats.rs                 # Agregacje do wykresów
│       │
│       ├── commands/
│       │   ├── mod.rs                   # Rejestracja komend Tauri
│       │   ├── project_commands.rs
│       │   ├── task_commands.rs
│       │   ├── column_commands.rs
│       │   ├── note_commands.rs
│       │   ├── sprint_commands.rs
│       │   ├── chart_commands.rs
│       │   ├── graph_commands.rs
│       │   ├── settings_commands.rs
│       │   ├── backup_commands.rs
│       │   └── theme_commands.rs
│       │
│       ├── nvt_parser/
│       │   ├── mod.rs
│       │   ├── lexer.rs                 # Tokenizer NovumText
│       │   ├── tokens.rs                # Definicje tokenów
│       │   ├── parser.rs                # Tokeny → AST
│       │   ├── ast.rs                   # Definicje węzłów AST
│       │   ├── renderer.rs              # AST → HTML
│       │   ├── data_binder.rs           # Resolving live bindings
│       │   ├── table_parser.rs          # Parser tabel
│       │   └── validator.rs             # Walidacja i error recovery
│       │
│       ├── services/
│       │   ├── mod.rs
│       │   ├── undo_redo.rs             # Stos undo/redo
│       │   ├── backup.rs                # Auto-backup
│       │   ├── settings.rs              # Load/save ustawień
│       │   ├── theme.rs                 # Load/parse motywów
│       │   ├── file_watcher.rs          # Hot-reload .nvt
│       │   └── export.rs                # Export do HTML/PDF
│       │
│       └── utils/
│           ├── mod.rs
│           └── id.rs                    # UUID generation
│
├── src/                                 # SOLIDJS FRONTEND
│   ├── index.html
│   ├── App.tsx                          # Root component + router
│   │
│   ├── styles/
│   │   ├── global.css                   # Reset, zmienne CSS, scrollbar
│   │   ├── layout.css                   # Sidebar, main area
│   │   ├── sidebar.css                  # Discord-style icons, context
│   │   ├── kanban.css                   # Board, columns, cards
│   │   ├── editor.css                   # NVT editor + preview
│   │   ├── charts.css                   # Wykresy
│   │   ├── graph.css                    # Widok grafu
│   │   ├── modal.css                    # Modale
│   │   ├── settings.css                 # Panel ustawień
│   │   ├── widget.css                   # Mini-okno
│   │   └── command-palette.css          # Command palette
│   │
│   ├── components/
│   │   ├── layout/
│   │   │   ├── AppShell.tsx             # Główny layout (sidebar + main)
│   │   │   ├── Sidebar.tsx              # Lewy panel z ikonami
│   │   │   ├── SidebarProjectIcon.tsx   # Pojedyncza ikona projektu
│   │   │   ├── ProjectContextPanel.tsx  # Wysuwany panel kontekstu
│   │   │   ├── MainArea.tsx             # Obszar główny z tabami
│   │   │   ├── HomeScreen.tsx           # Ekran startowy
│   │   │   ├── StatusBar.tsx            # Dolny pasek statusu
│   │   │   └── TabBar.tsx               # Przełączanie widoków
│   │   │
│   │   ├── kanban/
│   │   │   ├── KanbanBoard.tsx          # Tablica kanban
│   │   │   ├── KanbanColumn.tsx         # Kolumna (customizowalna)
│   │   │   ├── KanbanColumnHeader.tsx   # Nagłówek kolumny + WIP
│   │   │   ├── TaskCard.tsx             # Karta zadania
│   │   │   ├── TaskModal.tsx            # Modal szczegółów
│   │   │   ├── TaskForm.tsx             # Formularz tworzenia/edycji
│   │   │   ├── AddColumnModal.tsx       # Dodawanie kolumny
│   │   │   └── QuickAddTask.tsx         # Szybkie dodawanie inline
│   │   │
│   │   ├── notes/
│   │   │   ├── NoteTree.tsx             # Drzewko plików (lewy panel)
│   │   │   ├── NoteEditor.tsx           # Edytor surowego .nvt
│   │   │   ├── NotePreview.tsx          # Renderowany podgląd
│   │   │   ├── NoteSplitView.tsx        # Edytor | Preview
│   │   │   ├── NoteToolbar.tsx          # Pasek narzędzi edytora
│   │   │   └── NoteNewModal.tsx         # Tworzenie nowej notatki
│   │   │
│   │   ├── charts/
│   │   │   ├── ChartDashboard.tsx       # Dashboard z wykresami
│   │   │   ├── ProgressCircle.tsx       # Wykres kółkowy
│   │   │   ├── BarChart.tsx             # Wykres słupkowy
│   │   │   ├── SprintBurndown.tsx       # Burndown chart
│   │   │   ├── VelocityChart.tsx        # Tempo pracy w czasie
│   │   │   └── ChartControls.tsx        # Filtry, zakres dat
│   │   │
│   │   ├── graph/
│   │   │   ├── GraphView.tsx            # Widok grafu (canvas)
│   │   │   ├── GraphControls.tsx        # Zoom, filtry, fizyka
│   │   │   ├── GraphTooltip.tsx         # Tooltip na hover nad node
│   │   │   └── GraphMinimap.tsx         # Minimapa
│   │   │
│   │   ├── sprint/
│   │   │   ├── SprintView.tsx           # Widok aktywnego sprintu
│   │   │   ├── SprintPlanner.tsx        # Planowanie sprintu
│   │   │   ├── SprintTimer.tsx          # Odliczanie do końca
│   │   │   └── SprintHistory.tsx        # Historia zakończonych
│   │   │
│   │   ├── settings/
│   │   │   ├── SettingsModal.tsx         # Główny modal ustawień
│   │   │   ├── SettingsGeneral.tsx
│   │   │   ├── SettingsAppearance.tsx
│   │   │   ├── SettingsEditor.tsx
│   │   │   ├── SettingsKanban.tsx
│   │   │   ├── SettingsShortcuts.tsx
│   │   │   ├── SettingsAI.tsx           # Przyszłościowe
│   │   │   └── SettingsAdvanced.tsx
│   │   │
│   │   └── common/
│   │       ├── Button.tsx
│   │       ├── Checkbox.tsx
│   │       ├── Input.tsx
│   │       ├── Select.tsx
│   │       ├── Modal.tsx
│   │       ├── TagBadge.tsx
│   │       ├── PriorityBadge.tsx
│   │       ├── Tooltip.tsx
│   │       ├── ContextMenu.tsx
│   │       ├── CommandPalette.tsx
│   │       └── Toast.tsx                # Notyfikacje
│   │
│   ├── stores/
│   │   ├── projectStore.ts              # Stan projektów
│   │   ├── taskStore.ts                 # Stan zadań
│   │   ├── columnStore.ts               # Stan kolumn kanban
│   │   ├── noteStore.ts                 # Stan notatek
│   │   ├── sprintStore.ts              # Stan sprintów
│   │   ├── graphStore.ts               # Stan grafu
│   │   ├── settingsStore.ts            # Stan ustawień
│   │   ├── uiStore.ts                  # Stan UI (modals, sidebar)
│   │   └── undoStore.ts                # Stan undo/redo
│   │
│   ├── lib/
│   │   ├── tauri-api.ts                # Typed wrapper na invoke()
│   │   ├── shortcuts.ts                # Keyboard shortcuts manager
│   │   ├── theme.ts                    # Ładowanie motywów
│   │   ├── graph-simulation.ts         # d3-force setup
│   │   └── utils.ts                    # Helpery
│   │
│   └── types/
│       ├── project.ts
│       ├── task.ts
│       ├── column.ts
│       ├── note.ts
│       ├── sprint.ts
│       ├── chart.ts
│       ├── graph.ts
│       ├── settings.ts
│       └── theme.ts
│
├── assets/
│   ├── icons/
│   ├── fonts/
│   │   ├── Inter/                       # UI font
│   │   └── JetBrainsMono/              # Editor font
│   └── default-themes/
│       ├── noven-dark.nvt-theme
│       ├── noven-light.nvt-theme
│       └── noven-midnight.nvt-theme
│
├── docs/
│   ├── ARCHITECTURE.md
│   ├── NVT_SPEC.md                      # Ta dokumentacja
│   └── CHANGELOG.md
│
├── AGENTS.md
├── package.json
├── tsconfig.json
├── vite.config.ts
└── README.md
```

---

## 5. Baza Danych (SQLite)

### Kompletny Schemat

```sql
-- ============================================================
-- WERSJONOWANIE SCHEMATU
-- ============================================================
CREATE TABLE IF NOT EXISTS schema_version (
    version     INTEGER PRIMARY KEY,
    applied_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================
-- PROJEKTY
-- ============================================================
CREATE TABLE projects (
    id              TEXT PRIMARY KEY,           -- UUID v4
    name            TEXT NOT NULL,
    short_desc      TEXT DEFAULT '',
    icon_path       TEXT,                       -- relatywna ścieżka do custom ikony
    color           TEXT DEFAULT '#6366f1',     -- kolor fallback gdy brak ikony
    detailed_doc    TEXT,                       -- ścieżka do pliku .nvt z dokumentacją
    has_sprints     INTEGER DEFAULT 0,          -- 0/1 boolean
    created_at      TEXT NOT NULL,              -- ISO 8601
    updated_at      TEXT NOT NULL,
    last_opened_at  TEXT,
    sort_order      INTEGER DEFAULT 0,
    is_archived     INTEGER DEFAULT 0           -- soft delete
);

CREATE INDEX idx_projects_sort ON projects(sort_order);
CREATE INDEX idx_projects_archived ON projects(is_archived);

-- ============================================================
-- TAGI (globalne, współdzielone między projektami)
-- ============================================================
CREATE TABLE tags (
    id      TEXT PRIMARY KEY,
    name    TEXT NOT NULL UNIQUE,
    color   TEXT DEFAULT '#8b5cf6'
);

CREATE TABLE project_tags (
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (project_id, tag_id)
);

CREATE TABLE task_tags (
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    tag_id  TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, tag_id)
);

-- ============================================================
-- KOLUMNY KANBAN (per projekt, customizowalne)
-- ============================================================
CREATE TABLE kanban_columns (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    color       TEXT DEFAULT '#6366f1',
    sort_order  INTEGER NOT NULL,
    is_done     INTEGER DEFAULT 0,     -- czy kolumna oznacza "ukończone"
    is_start    INTEGER DEFAULT 0,     -- czy kolumna oznacza "start" (backlog)
    wip_limit   INTEGER DEFAULT 0,     -- 0 = brak limitu
    created_at  TEXT NOT NULL
);

CREATE INDEX idx_columns_project ON kanban_columns(project_id, sort_order);

-- ============================================================
-- GRUPY ZADAŃ (do linkowania z wykresami i .nvt)
-- ============================================================
CREATE TABLE task_groups (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,              -- np. "Backend Tasks", "Sprint 3 Goals"
    slug        TEXT NOT NULL,              -- np. "backend-tasks" (do użycia w .nvt)
    color       TEXT DEFAULT '#6366f1',
    description TEXT DEFAULT '',
    created_at  TEXT NOT NULL,
    UNIQUE(project_id, slug)
);

CREATE TABLE task_group_members (
    task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    group_id    TEXT NOT NULL REFERENCES task_groups(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, group_id)
);

-- ============================================================
-- ZADANIA
-- ============================================================
CREATE TABLE tasks (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    column_id       TEXT NOT NULL REFERENCES kanban_columns(id),
    sprint_id       TEXT REFERENCES sprints(id) ON DELETE SET NULL,
    title           TEXT NOT NULL,
    description     TEXT DEFAULT '',
    priority        INTEGER DEFAULT 0,       -- 0=none, 1=low, 2=medium, 3=high, 4=critical
    sort_order      INTEGER NOT NULL,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    completed_at    TEXT,                     -- data ukończenia
    due_date        TEXT,                     -- deadline
    estimated_hours REAL,                    -- szacowany czas
    actual_hours    REAL,                    -- faktyczny czas
    is_active       INTEGER DEFAULT 0,       -- aktualnie robione (jedno na projekt)
    nvt_source_id   TEXT,                    -- ID notatki .nvt która stworzyła ten task
    nvt_checkbox_id TEXT                     -- ID checkboxa w .nvt (do synchronizacji)
);

CREATE INDEX idx_tasks_project ON tasks(project_id);
CREATE INDEX idx_tasks_column ON tasks(column_id, sort_order);
CREATE INDEX idx_tasks_sprint ON tasks(sprint_id);
CREATE INDEX idx_tasks_active ON tasks(project_id, is_active);

-- ============================================================
-- HISTORIA PRZENIESIEŃ ZADAŃ (do wykresów)
-- ============================================================
CREATE TABLE task_movements (
    id              TEXT PRIMARY KEY,
    task_id         TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    from_column_id  TEXT REFERENCES kanban_columns(id),
    to_column_id    TEXT NOT NULL REFERENCES kanban_columns(id),
    moved_at        TEXT NOT NULL
);

CREATE INDEX idx_movements_task ON task_movements(task_id);
CREATE INDEX idx_movements_date ON task_movements(moved_at);

-- ============================================================
-- SPRINTY
-- ============================================================
CREATE TABLE sprints (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    goal        TEXT DEFAULT '',
    start_date  TEXT NOT NULL,
    end_date    TEXT NOT NULL,
    is_active   INTEGER DEFAULT 0,
    is_completed INTEGER DEFAULT 0,
    velocity    REAL,                       -- obliczone po zakończeniu
    created_at  TEXT NOT NULL
);

CREATE INDEX idx_sprints_project ON sprints(project_id);
CREATE INDEX idx_sprints_active ON sprints(project_id, is_active);

-- ============================================================
-- NOTATKI (.nvt pliki w bazie — metadane)
-- ============================================================
CREATE TABLE notes (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    parent_id       TEXT REFERENCES notes(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    file_path       TEXT NOT NULL,           -- relatywna ścieżka do .nvt na dysku
    is_folder       INTEGER DEFAULT 0,
    sort_order      INTEGER DEFAULT 0,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    last_parsed_at  TEXT,                    -- kiedy ostatnio parsowano
    content_hash    TEXT                     -- hash treści do detekcji zmian
);

CREATE INDEX idx_notes_project ON notes(project_id);
CREATE INDEX idx_notes_parent ON notes(parent_id);

-- ============================================================
-- POWIĄZANIA MIĘDZY NOTATKAMI (do grafu)
-- ============================================================
CREATE TABLE note_links (
    id              TEXT PRIMARY KEY,
    source_note_id  TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    target_note_id  TEXT REFERENCES notes(id) ON DELETE SET NULL,
    source_heading  TEXT,                    -- slug nagłówka źródłowego
    target_heading  TEXT,                    -- slug nagłówka docelowego
    link_type       TEXT DEFAULT 'point',    -- 'point' | 'reference' | 'embed'
    created_at      TEXT NOT NULL
);

CREATE INDEX idx_links_source ON note_links(source_note_id);
CREATE INDEX idx_links_target ON note_links(target_note_id);

-- ============================================================
-- DZIENNE STATYSTYKI (prekalkulowane dla szybkości)
-- ============================================================
CREATE TABLE daily_stats (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    date            TEXT NOT NULL,           -- YYYY-MM-DD
    tasks_completed INTEGER DEFAULT 0,
    tasks_created   INTEGER DEFAULT 0,
    tasks_moved     INTEGER DEFAULT 0,
    hours_logged    REAL DEFAULT 0,
    UNIQUE(project_id, date)
);

CREATE INDEX idx_stats_project_date ON daily_stats(project_id, date);

-- ============================================================
-- USTAWIENIA APLIKACJI (key-value)
-- ============================================================
CREATE TABLE settings (
    key         TEXT PRIMARY KEY,
    value       TEXT NOT NULL,
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================
-- HISTORIA UNDO (persystentna między sesjami)
-- ============================================================
CREATE TABLE undo_history (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    action_type TEXT NOT NULL,
    action_data TEXT NOT NULL,              -- JSON serializowana akcja
    created_at  TEXT NOT NULL,
    session_id  TEXT NOT NULL               -- grupowanie per sesja
);

CREATE INDEX idx_undo_session ON undo_history(session_id, id);
```

### Domyślne Kolumny Kanban (przy tworzeniu projektu)

```sql
-- Tworzone automatycznie z nowym projektem
INSERT INTO kanban_columns (id, project_id, name, color, sort_order, is_start, is_done)
VALUES
    (uuid(), :pid, 'Backlog',     '#64748b', 0, 1, 0),
    (uuid(), :pid, 'To Do',       '#3b82f6', 1, 0, 0),
    (uuid(), :pid, 'In Progress', '#f59e0b', 2, 0, 0),
    (uuid(), :pid, 'Review',      '#8b5cf6', 3, 0, 0),
    (uuid(), :pid, 'Done',        '#22c55e', 4, 0, 1);
```

---

## 6. Interfejs Użytkownika

### Layout Główny

```
┌──┬──────────────────────────────────────────────────────┐
│  │  Tab Bar: [Kanban] [Notatki] [Wykresy] [Graf] [Sprint]│
│I │──────────────────────────────────────────────────────│
│K │                                                      │
│O │                                                      │
│N │              AKTYWNY WIDOK PROJEKTU                   │
│Y │                                                      │
│  │     (Kanban Board / Edytor NVT / Dashboard /         │
│P │      Graf Powiązań / Sprint View)                    │
│R │                                                      │
│O │                                                      │
│J │                                                      │
│E │                                                      │
│K │                                                      │
│T │                                                      │
│Ó │                                                      │
│W │                                                      │
│  ├──────────────────────────────────────────────────────│
│  │ Status: Sprint 3 — 5 dni │ Aktywny: "Parser NVT" │⚙│
│+│──────────────────────────────────────────────────────│
└──┴──────────────────────────────────────────────────────┘
```

### Sidebar — Szczegóły

```
WĄSKI SŁUPEK (64px):
┌────┐
│ Nv │  ← Logo Noven (klik → home screen)
├────┤
│ 🟣 │  ← Projekt 1 (custom ikona lub inicjał + kolor)
├────┤
│ 🔵 │  ← Projekt 2
├────┤
│ 🟢 │  ← Projekt 3
├────┤
│    │
│    │
├────┤
│ +  │  ← Nowy projekt
├────┤
│ ⚙  │  ← Ustawienia
└────┘

Po najechaniu na ikonę projektu wysuwa się PANEL KONTEKSTU (280px):
┌────────────────────────────────┐
│ Nazwa Projektu                 │
│ Krótki opis projektu...        │
│                                │
│ ████████████░░░░░ 72%          │
│ 18/25 zadań ukończonych        │
│                                │
│ ▸ Aktualnie: Implementacja X   │
│ ✓ Ostatnie: Fix buga #42       │
│                                │
│ Tempo: 2.3 zadań/dzień         │
│                                │
│ [rust] [backend] [v1.0]        │
└────────────────────────────────┘
```

### Ekran Główny (Home Screen)

```
┌─────────────────────────────────────────────────────────┐
│                                                         │
│                    ╔═══════════╗                         │
│                    ║   NOVEN   ║                         │
│                    ╚═══════════╝                         │
│                                                         │
│         ┌───────────────────────────────┐                │
│         │  + Nowy Projekt    (Ctrl+N)   │                │
│         └───────────────────────────────┘                │
│                                                         │
│   ┌─────────────────────────────────────────────────┐   │
│   │          GRAF POWIĄZAŃ WSZYSTKICH PROJEKTÓW      │   │
│   │                                                  │   │
│   │     [Projekt A] ──── [Notatka X]                 │   │
│   │          │                │                       │   │
│   │     [Projekt B]    [Notatka Y]                   │   │
│   │                                                  │   │
│   │  (Każdy node = nagłówek # z pliku .nvt)          │   │
│   │  (Krawędź = p{} link między notatkami)           │   │
│   │  (Kolor node = kolor projektu)                   │   │
│   └─────────────────────────────────────────────────┘   │
│                                                         │
│   Skróty Klawiszowe:                                    │
│   Ctrl+N  Nowy projekt    Ctrl+K  Paleta komend         │
│   Ctrl+,  Ustawienia      Ctrl+G  Widok grafu           │
│   Ctrl+1  Projekt #1      Ctrl+Tab  Następny projekt    │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

---

## 7. System Kanban

### Struktura Danych

```rust
// Kolumna kanban — w pełni customizowalna
pub struct KanbanColumn {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub color: String,
    pub sort_order: i32,
    pub is_done: bool,       // zadania tu = ukończone
    pub is_start: bool,      // zadania tu = nowe/backlog
    pub wip_limit: i32,      // Work In Progress limit (0 = brak)
}

// Zadanie
pub struct Task {
    pub id: String,
    pub project_id: String,
    pub column_id: String,
    pub sprint_id: Option<String>,
    pub title: String,
    pub description: String,      // opis w plain text lub NVT
    pub priority: i32,            // 0-4
    pub sort_order: i32,
    pub created_at: String,
    pub updated_at: String,
    pub completed_at: Option<String>,
    pub due_date: Option<String>,
    pub estimated_hours: Option<f64>,
    pub actual_hours: Option<f64>,
    pub is_active: bool,
    pub nvt_source_id: Option<String>,    // notatka która stworzyła task
    pub nvt_checkbox_id: Option<String>,  // checkbox w .nvt
}

// Grupa zadań — do linkowania z wykresami i NVT
pub struct TaskGroup {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub slug: String,          // użyteczne w NVT: kanban{group=backend-tasks}
    pub color: String,
    pub description: String,
}
```

### Mechanika Grup Zadań

Grupy zadań rozwiązują problem **"który wykres pokazuje które taski"**:

```
Projekt "Noven" ma grupy:
├── "backend"        (slug: backend)
├── "frontend"       (slug: frontend)
├── "parser-nvt"     (slug: parser-nvt)
└── "sprint-3-goals" (slug: sprint-3-goals)

Zadanie "Napisać lexer" należy do grup:
├── backend
├── parser-nvt
└── sprint-3-goals

W pliku .nvt możesz napisać:

    bar_graph{group=parser-nvt, days=14}

I wykres pokaże TYLKO taski z grupy "parser-nvt".

    kanban{group=frontend, compact=true}

I embedded kanban pokaże TYLKO taski frontendowe.
```

### Operacje Kanban

```
TWORZENIE KOLUMNY:
  → Dodaj na końcu lub wstaw między istniejące
  → Ustaw kolor, WIP limit, czy jest "done"/"start"
  → Przelicz sort_order

USUWANIE KOLUMNY:
  → Jeśli ma taski → pytaj co z nimi (przenieś do innej / usuń)
  → Zapisz w undo stack

PRZENOSZENIE TASKA (drag & drop):
  1. Aktualizuj column_id i sort_order w tasks
  2. Wstaw wpis do task_movements (historia)
  3. Jeśli docelowa kolumna ma is_done=1 → ustaw completed_at
  4. Jeśli źródłowa kolumna miała is_done=1 → wyczyść completed_at
  5. Aktualizuj daily_stats
  6. Emituj event "task-moved" → frontend odświeża kanban + edytor NVT
  7. Jeśli task ma nvt_checkbox_id → zaktualizuj checkbox w .nvt

OZNACZANIE AKTYWNEGO TASKA:
  → Tylko jeden task na projekt może mieć is_active=1
  → Wyświetlany w: sidebar context, status bar, widget, tray tooltip
```

---

## 8. NovumText (.nvt) — Kompletna Specyfikacja Formatu

### Filozofia Formatu

```
NovumText to AKTYWNY DOKUMENT — nie pasywny plik tekstowy.

1. CZYTELNY SUROWO — jak Markdown, da się czytać w dowolnym edytorze
2. POWIĄZANY Z DANYMI — live bindings do bazy danych projektu Noven
3. DWUKIERUNKOWY — zmiana w .nvt wpływa na bazę, zmiana w bazie
   aktualizuje renderowany .nvt
4. IDENTYFIKOWALNY — elementy mają ID do trackowania i linkowania
5. EXPORTOWALNY — renderuje się do HTML/PDF bez live features
```

### Nazewnictwo

```
Pełna nazwa:  NovumText
Skrót:        Novext
Rozszerzenie: .nvt
MIME type:    text/novumtext
```

### Znak Ucieczki

```
Backslash \ przed dowolnym znakiem specjalnym:
  \+{to nie jest duży tekst}
  \#to nie jest nagłówek
  \p{to nie jest link}

Blok surowy (raw block):
  raw{s}
  Tutaj wszystko jest plain text.
  Nawet +{to} i p{tamto} i #nagłówek.
  raw{e}
```

### Nagłówki

```
# Nagłówek poziomu 1
## Nagłówek poziomu 2
### Nagłówek poziomu 3
#### Nagłówek poziomu 4

Każdy nagłówek automatycznie generuje SLUG (identyfikator):
  # Mój Nagłówek → slug: "moj-naglowek"
  
Nadawanie custom ID:
  # Mój Nagłówek @id{custom-id}
  
Nagłówek staje się ATOMEM w grafie powiązań.
Atom = najmniejsza jednostka adresowalna w grafie.
```

### Tekst i Rozmiary

```
Bazowy rozmiar fontu (domyślnie 14px):
  font_base{16}

Tekst większy (relatywnie do base):
  +{tekst o czcionce base + 4px}
  ++{tekst o czcionce base + 8px}
  +++{tekst o czcionce base + 14px}

Tekst mniejszy:
  -{tekst o czcionce base - 2px}
  --{tekst o czcionce base - 4px}
  ---{tekst o czcionce base - 8px}

Pogrubienie:
  *{pogrubiony tekst}

Kursywa:
  _{tekst kursywą}

Przekreślenie:
  ~{przekreślony tekst}

Podkreślenie:
  __{podkreślony tekst}

Inline code:
  `kod inline`

Łączenie:
  *+{pogrubiony i większy tekst}
  ~*{przekreślony i pogrubiony}
  ~*_{przekreślona, pogrubiona kursywa}
  
```

### Blok Kodu

````
Blok kodu z podświetlaniem składni:

code{s, rust}
fn main() {
    println!("Hello Noven!");
}
code{e}

Blok kodu bez języka:
code{}
plain text block
code{}
````

### Linie Oddzielające

```
Linia pozioma przez cały dokument:
---

Linia ze stylowaniem:
---{align=center, margin=20}
  → align: left | center | right
  → margin: margines px z obu stron (center) lub z jednej (left/right)

Linia z custom marginesami:
---{align=center, margin_left=20, margin_right=40}

Linia pionowa:
|||{align=left, margin_top=10, margin_bottom=10}
```

### Listy

```
Lista punktowa:
list{
- Pierwszy element
- Drugi element
  - Zagnieżdżony element
  - Drugi zagnieżdżony
- Trzeci element
}

Lista numerowana:
enum{
1. Pierwszy
2. Drugi
   \2.1 Zagnieżdżony numerowany   (dodałem backlash tutaj bo Obisidan psuł formatowanie, ale nie powinno go tam być)
3. Trzeci
}

Lista punktowa coś takiego parser powinien również przepuścić:
list{- raz - dwa - trzy}
```

### Checkboxy

```
Podstawowe:
+[]  Nieodznaczony checkbox
+[x] Odznaczony checkbox (zrobione)
+[/] Przekreślony checkbox (anulowane/pominięte)

Checkbox POWIĄZANY z taskiem w kanbanie:
+[]{task="Zaimplementować parser", column="To Do", group="backend", priority=2} 

Gdy odznaczysz checkbox w notatce:
  → Task w kanbanie przenosi się do kolumny is_done=1
  → completed_at ustawia się na teraz
  
Gdy w kanbanie przeniesiesz task do "Done":
  → Checkbox w notatce zmienia się na +[x]

Checkbox z custom etykietą stanu:
+[~] W trakcie (custom state — renderuje się jako partially done)
```

### Linki i Powiązania

```
Link do pliku/strony internetowej:
ref{ścieżka/do/pliku.nvt, Wyświetlany tekst}
ref{https://example.com, Strona WWW}

Powiązanie w grafie (point link) — łączy atomy w grafie:
p{slug-nagłówka-docelowego}
p{nazwa-pliku::slug-nagłówka}
p{plik1, plik2, plik3}

Embed innej notatki (wstawia treść):
embed{ścieżka/do/notatki.nvt}
embed{ścieżka/do/notatki.nvt::konkretny-nagłówek}
```

### Obrazki i Media

```
Obrazek:
img{ścieżka/do/pliku.png}
img{ścieżka/do/pliku.png, width=50%, align=center}
img{ścieżka/do/pliku.png, width=300, caption="Opis obrazka"}
img{https://url.com/obraz.jpg, border=1, rounded=8}

Galeria:
gallery{folder=screenshots/, columns=3, gap=8}

Video (renderowane jako player):
video{demo.mp4}
video{demo.mp4, autoplay=false, width=100%, controls=true}

SVG inline:
svg{
<circle cx="50" cy="50" r="40" fill="#6366f1"/>
}
```

### Tabele

```
SKŁADNIA TABEL NOVUMTEXT:

Marker startu: table lub table{opcje}
Wiersz:        [komórka | komórka | komórka]
Nagłówek:      [!Nagłówek! | !Nagłówek! | !Nagłówek!]
Colspan:       [Scalona |> | Normalna]
   |> oznacza "ta komórka jest scalona z lewą"
Rowspan start: [Wysoka v | Normalna | Normalna]
   v na końcu treści oznacza "ta komórka rozciąga się w dół"
Rowspan cont:  [|^ | Normalna | Normalna]
   |^ oznacza "kontynuacja komórki z wiersza wyżej"

OPCJE TABELI:
table{border=1, stripe=true, width=100%, align=center, id=moja-tabela}

PRZYKŁAD PROSTY:
table
[!Imię! | !Nazwisko! | !Wiek!]
[Jan    | Kowalski   | 30    ]
[Anna   | Nowak      | 25    ]
[Piotr  | Wiśniewski | 42    ]

PRZYKŁAD ZE SCALANIEM:
table{border=1, stripe=true}
[!Przedmiot!  | !Poniedziałek! | !Wtorek!  | !Środa!  ]
[Matematyka   | 8:00-9:30      | —         | 8:00-9:30]
[Fizyka v     | 10:00-11:30    | 10:00 |>  |>         ]
[|^           | —              | 12:00     | 12:00    ]
[Informatyka  | 14:00 |>       |>          | —        ]

RENDERUJE SIĘ JAKO:
┌─────────────┬──────────────┬──────────┬──────────┐
│ Przedmiot   │ Poniedziałek │ Wtorek   │ Środa    │
├─────────────┼──────────────┼──────────┴──────────┤
│ Matematyka  │ 8:00-9:30    │ —        │ 8:00-9:30│
├─────────────┼──────────────┼──────────────────────┤
│             │ 10:00-11:30  │ 10:00                │
│ Fizyka      ├──────────────┼──────────┬──────────┤
│             │ —            │ 12:00    │ 12:00    │
├─────────────┼──────────────┴──────────┴──────────┤
│ Informatyka │ 14:00                    │ —        │
└─────────────┴────────────────────────────────────┘

EDGE CASES:
- Pusta komórka: [  |  |  ] (spacje)
- Pipe w treści: [dane \| więcej | kolumna2] (escape backslash)
- Brak nagłówka: table{no_header} — pierwszy wiersz nie jest boldem
```

### Custom Pola (Callout Boxes)

```
Predefiniowane typy:
note{
Treść notatki informacyjnej.
}

warn{
Treść ostrzeżenia.
}

error{
Treść błędu/ważnej informacji.
}

tip{
Treść wskazówki.
}

Custom callout:
box{label="Moja Etykieta", border=#ff6600, bg=#fff3e0, icon="⚡"}
Treść custom boxa.
box{}

Customowe pole ze znacznikiem (oryginalna składnia rozwinięta):
callout{marker="TODO", border=#f59e0b, color=#92400e, padding=16}
Rzeczy do zrobienia w przyszłości.
callout{}
```

### Identyfikatory i Grupy

```
Każdy element blokowy może mieć identyfikator:
  # Nagłówek @id{moj-naglowek}
  
  table{id=tabela-wyników}
  [...]
  
  note{id=wazna-notatka}
  Treść...
  note{}

Grupy — do łączenia elementów w logiczne zestawy:
  +[] Task 1 @group{sprint-3}
  +[] Task 2 @group{sprint-3}
  +[] Task 3 @group{sprint-3, backend}

Grupy służą do:
  1. Filtrowania w wykresach: bar_graph{group=sprint-3}
  2. Linkowania w kanbanie: kanban{group=backend}
  3. Zbiorczego odnoszenia się w grafie
  4. Filtrowania widoku w edytorze
```

### Live Data Bindings — Wykresy z Bazy Danych

```
WYKRES SŁUPKOWY (tasks completed per day):
bar_graph{source=daily_completed, days=14, color=#6366f1}
bar_graph{group=backend, days=30, color=#22c55e, title="Backend Progress"}

WYKRES KÓŁKOWY (rozkład po kolumnach kanban):
circle_graph{source=column_distribution}
circle_graph{group=frontend, title="Frontend Tasks"}

PASEK POSTĘPU PROJEKTU:
progress_bar{}
progress_bar{group=parser-nvt, label="Parser NVT"}
progress_bar{sprint=current}

BURNDOWN CHART (sprinty):
burndown{sprint=current}
burndown{sprint=3}

VELOCITY CHART (tempo między sprintami):
velocity{sprints=5}

Wykresy renderują się jako LIVE WIDGETY w podglądzie.
Przy eksporcie do HTML/PDF — generują się jako statyczne obrazy
z datą wygenerowania.

Opcje wspólne dla wykresów:
  width=100%       — szerokość
  height=300       — wysokość w px
  title="Tytuł"    — nagłówek wykresu
  theme=dark       — override motywu wykresu
  legend=true      — legenda
  animate=true     — animacja przy renderowaniu
```

### Embedded Kanban

```
Osadzenie tablicy kanban w notatce:

kanban{}
  → Pełna tablica aktualnego projektu

kanban{compact=true}
  → Kompaktowa wersja (tylko nazwy tasków, bez opisów)

kanban{group=backend}
  → Tylko taski z grupy "backend"

kanban{sprint=current, compact=true}
  → Taski aktualnego sprintu, kompaktowo

kanban{columns="To Do,In Progress,Done"}
  → Tylko wybrane kolumny
```

### Embedded Lista Zadań

```
Lista zadań z bazy:

task_list{}
  → Wszystkie taski projektu

task_list{filter=incomplete}
  → Tylko nieukończone

task_list{filter=priority:high, limit=5}
  → Top 5 zadań o wysokim priorytecie

task_list{group=sprint-3-goals, sort=priority}
  → Taski z konkretnej grupy, posortowane

task_list{sprint=current, filter=active}
  → Aktualnie robiony task ze sprintu

Renderuje się jako interaktywna lista:
  ☐ Task 1 (High) — In Progress
  ☐ Task 2 (Med)  — To Do
  ✓ Task 3 (Low)  — Done
```

### Sprint Info

```
Informacja o sprincie inline:

sprint_info{current}
  → Renderuje: "Sprint 3 — 5/14 dni — 12/20 tasków (60%)"

sprint_timeline{current}
  → Oś czasu sprintu z oznaczeniem dnia dzisiejszego

countdown{sprint=current}
  → "Do końca sprintu: 9 dni 4h 22min"
```

### Warunkowa Widoczność

```
Pokaż blok tylko gdy warunek jest spełniony:

if{sprint.active}
Sprint jest aktywny!
Pozostało: countdown{sprint=current}
burndown{sprint=current}
if{}

if{tasks.overdue > 0}
warn{
Masz tasks.overdue zaległych zadań!
task_list{filter=overdue}
}
if{}

if{project.progress >= 80}
tip{
Projekt jest prawie ukończony! Zostało project.remaining zadań.
}
if{}

Warunki:
  sprint.active         — czy sprint jest aktywny
  tasks.overdue > 0     — czy są zaległe taski
  project.progress >= N — procent ukończenia
  group.X.progress < N  — procent ukończenia grupy X
  day = monday          — dzień tygodnia
```

### AI Context Blocks (przyszłościowe, Noven 2.0)

```
Oznaczanie treści wygenerowanej przez AI:

ai{model=claude, date=2025-07-15, prompt="Zaproponuj architekturę"}
Tutaj treść wygenerowana przez AI.
Może być wieloliniowa.
ai{}

Sugestia AI:
ai_suggest{priority=high, model=antigravity}
Rozważ użycie message queue.
ai_suggest{}

Artefakt AI z metadanymi:
ai_artifact{
    model: claude-sonnet-4-20250514,
    tool: antigravity-cli,
    timestamp: 2025-07-15T14:30:00Z,
    confidence: 0.85,
    source_files: ["src/main.rs", "src/parser.rs"],
    prompt_hash: "a1b2c3"
}
Wygenerowany kod lub analiza...
ai_artifact{}

Te bloki pozwalają:
  - Filtrować/ukrywać treści AI w edytorze
  - Śledzić które fragmenty napisał człowiek a które AI
  - Wracać do kontekstu generacji
  - Mierzyć "AI assistance ratio" projektu
```

### Pełna Tabela Składni (Cheat Sheet)

```
╔════════════════════════╦═══════════════════════════════════════╗
║ ELEMENT                ║ SKŁADNIA                              ║
╠════════════════════════╬═══════════════════════════════════════╣
║ Nagłówek               ║ # ## ### ####                         ║
║ Nagłówek z ID          ║ # Tytuł @id{moj-id}                  ║
║ Tekst większy          ║ +{} ++{} +++{}                        ║
║ Tekst mniejszy         ║ -{} --{}                              ║
║ Pogrubienie            ║ *{tekst}                              ║
║ Kursywa                ║ _{tekst}                              ║
║ Przekreślenie          ║ ~{tekst}                              ║
║ Podkreślenie           ║ __{tekst}                             ║
║ Inline code            ║ `kod`                                 ║
║ Blok kodu              ║ code{lang} ... code{}                 ║
║ Font bazowy            ║ font_base{16}                         ║
║ Linia pozioma          ║ ---                                   ║
║ Linia stylowana        ║ ---{align=center, margin=20}          ║
║ Linia pionowa          ║ |||{align=left, mt=10, mb=10}         ║
║ Lista punktowa         ║ list{ - element }                     ║
║ Lista numerowana       ║ enum{ 1. element }                    ║
║ Checkbox               ║ +[] +[x] +[/] +[~]                   ║
║ Checkbox + task        ║ +[] tekst @task{...opcje...}          ║
║ Link/referencja        ║ ref{ścieżka, tekst}                  ║
║ Powiązanie grafu       ║ p{slug} p{plik::slug}                 ║
║ Embed notatki          ║ embed{ścieżka.nvt}                    ║
║ Embed nagłówka         ║ embed{ścieżka.nvt::slug}              ║
║ Obrazek                ║ img{ścieżka, width=50%}               ║
║ Galeria                ║ gallery{folder=x/, columns=3}         ║
║ Video                  ║ video{plik.mp4, controls=true}        ║
║ SVG inline             ║ svg{ <svg>...</svg> }                 ║
║ Tabela                 ║ table{opcje} [cel|cel|cel]            ║
║ Colspan                ║ [scalona |> | normalna]               ║
║ Rowspan start          ║ [wysoka v | normalna]                 ║
║ Rowspan continue       ║ [|^ | normalna]                       ║
║ Callout note           ║ note{ treść } lub note{}              ║
║ Callout warn           ║ warn{ treść }                         ║
║ Callout error          ║ error{ treść }                        ║
║ Callout tip            ║ tip{ treść }                          ║
║ Custom box             ║ box{label="X", border=#f00} ... box{} ║
║ Custom callout         ║ callout{marker="X"} ... callout{}     ║
║ Identyfikator          ║ @id{moj-identyfikator}                ║
║ Grupa                  ║ @group{nazwa} @group{a, b}            ║
║ Wykres słupkowy        ║ bar_graph{source=X, days=14}          ║
║ Wykres kółkowy         ║ circle_graph{source=X}                ║
║ Pasek postępu          ║ progress_bar{group=X}                 ║
║ Burndown               ║ burndown{sprint=current}              ║
║ Velocity               ║ velocity{sprints=5}                   ║
║ Embedded kanban        ║ kanban{group=X, compact=true}         ║
║ Lista zadań            ║ task_list{filter=X, limit=N}          ║
║ Sprint info            ║ sprint_info{current}                  ║
║ Sprint timeline        ║ sprint_timeline{current}              ║
║ Countdown              ║ countdown{sprint=current}             ║
║ Warunek                ║ if{warunek} ... if{}                  ║
║ Blok surowy            ║ raw{ ... }                            ║
║ Znak ucieczki          ║ \znak                                 ║
║ AI context             ║ ai{model=X} ... ai{}                  ║
║ AI suggestion          ║ ai_suggest{} ... ai_suggest{}         ║
║ AI artifact            ║ ai_artifact{...} ... ai_artifact{}    ║
╚════════════════════════╩═══════════════════════════════════════╝
```

### Mechanizm Synchronizacji .nvt ↔ Baza Danych

```
FLOW: Edycja w NVT → Baza Danych

1. Użytkownik pisze w edytorze NVT:
   +[] Nowy task @task{column="To Do", group="backend", priority=2}

2. Parser NVT wykrywa @task{} anotację

3. Rust backend:
   a) Tworzy nowy task w tabeli tasks
   b) Przypisuje go do grupy "backend" w task_group_members
   c) Ustawia nvt_source_id = ID notatki
   d) Ustawia nvt_checkbox_id = wygenerowany UUID checkboxa
   e) Aktualizuje checkbox w .nvt:
      +[] Nowy task @task{id=abc123, column="To Do", ...}

4. Emituje event "task-created"

5. Frontend: kanban board odświeża się

---

FLOW: Zmiana w Kanbanie → NVT

1. Użytkownik przeciąga task "abc123" do kolumny "Done"

2. Rust backend:
   a) Aktualizuje column_id w tasks
   b) Ustawia completed_at
   c) Zapisuje do task_movements
   d) Sprawdza: czy task ma nvt_checkbox_id?
   e) Jeśli tak: szuka checkboxa w pliku .nvt
   f) Zmienia +[] na +[x] w pliku .nvt

3. Emituje event "task-moved" i "nvt-updated"

4. Frontend: edytor NVT odświeża podgląd

---

FLOW: Usuwanie synchronizacji

Użytkownik usunął @task{} anotację z checkboxa:
  +[x] Zrobiony task (bez @task{})
  → Task pozostaje w kanbanie ale traci nvt_checkbox_id
  → Staje się "odłączonym" taskiem
  → W kanbanie pojawia się ikonka "⚠ odłączony od notatki"
```

### Plik .nvt Powiązany z Projektem

```
Każdy plik .nvt MUSI być powiązany z projektem.
Relacja: notes.project_id → projects.id

Plik .nvt może zawierać live bindings TYLKO do swojego projektu.
Cross-project bindings nie są obsługiwane (celowo — izolacja danych).

Powiązania w grafie (p{}) MOGĄ łączyć notatki z różnych projektów.
Ale wykresy i kanban embeds zawsze dotyczą jednego projektu.

Ścieżka pliku na dysku:
  ~/.noven/projects/{project_id}/notes/{note_path}.nvt
  
Np:
  ~/.noven/projects/abc123/notes/architektura/backend.nvt
  ~/.noven/projects/abc123/notes/sprinty/sprint-3-raport.nvt
```

---

## 9. System Wykresów i Statystyk

### Źródła Danych

```rust
// Dane do wykresów pobierane z bazy

pub struct ChartData {
    pub daily_completed: Vec<DailyPoint>,       // bar_graph
    pub column_distribution: Vec<ColumnCount>,  // circle_graph
    pub sprint_burndown: Option<Vec<BurndownPoint>>,
    pub velocity_history: Vec<VelocityPoint>,
}

pub struct DailyPoint {
    pub date: String,      // YYYY-MM-DD
    pub count: i32,
}

pub struct ColumnCount {
    pub column_name: String,
    pub color: String,
    pub count: i32,
    pub percentage: f64,
}

pub struct BurndownPoint {
    pub date: String,
    pub remaining: i32,    // ile tasków zostało
    pub ideal: f64,        // idealna linia trendu
}

pub struct VelocityPoint {
    pub sprint_name: String,
    pub completed: i32,    // ile tasków ukończono w sprincie
    pub planned: i32,      // ile było zaplanowanych
}
```

### Filtrowanie po Grupach

```rust
#[tauri::command]
pub async fn get_chart_data(
    db: State<'_, Database>,
    project_id: String,
    group_slug: Option<String>,    // filtr po grupie
    sprint_id: Option<String>,     // filtr po sprincie
    days: Option<i32>,             // zakres dni (domyślnie 14)
) -> Result<ChartData, String> {
    // Jeśli group_slug podany → JOIN z task_group_members
    // Jeśli sprint_id podany → WHERE sprint_id = ?
    // days → WHERE date >= date('now', '-N days')
    db.get_filtered_chart_data(&project_id, group_slug, sprint_id, days)
        .map_err(|e| e.to_string())
}
```

### Dashboard Wykresów

```
┌─────────────────────────────────────────────────────────┐
│ Wykresy — Projekt: Noven     [Grupa: Wszystkie ▼]      │
│                               [Zakres: 14 dni   ▼]     │
├──────────────────────────┬──────────────────────────────┤
│                          │                              │
│  ZADANIA UKOŃCZONE/DZIEŃ │   ROZKŁAD PO KOLUMNACH       │
│                          │                              │
│  ██                      │        ╭──────╮              │
│  ██ ██                   │      ╭─┤ Done ├──╮           │
│  ██ ██    ██             │    ╭─┤ │  35% │  │           │
│  ██ ██ ██ ██ ██          │    │  │ ╰──────╯  │           │
│  ██ ██ ██ ██ ██ ██       │    │  │ In Prog   │           │
│  Po Wt Sr Cz Pt So Nd   │    │  │   25%     │           │
│                          │    ╰──┤ To Do 40% ├──╯       │
│                          │                              │
├──────────────────────────┴──────────────────────────────┤
│                                                         │
│  BURNDOWN CHART — Sprint 3 (jeśli aktywny)              │
│                                                         │
│  20 ┤╲                                                  │
│  15 ┤  ╲___                                             │
│  10 ┤      ╲                     ideal ----             │
│   5 ┤       ╲___╲                actual ━━━━            │
│   0 ┤            ╲___                                   │
│     └──┬──┬──┬──┬──┬──┬──┬──┬──┬──┬──┬──┬──┬──        │
│       D1 D2 D3 D4 D5 D6 D7 D8 D9 ...  D14             │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

---

## 10. Widok Grafu Powiązań

### Atomizacja

```
Każdy nagłówek # w pliku .nvt = jeden NODE w grafie
Każde p{} = jedna EDGE w grafie
Każde embed{} = EDGE typu "embed"
Każde ref{plik.nvt} = EDGE typu "reference"

WIZUALNIE:
  Rozmiar node = poziom nagłówka (# duży, #### mały)
  Kolor node = kolor projektu
  Grubość edge = typ (p{} cienka, embed{} gruba)
  Opacity = aktywność (niedawno edytowane = jasne)
```

### Dane Grafu

```rust
pub struct GraphNode {
    pub id: String,             // "{note_id}::{heading_slug}"
    pub label: String,          // tekst nagłówka
    pub note_id: String,        // ID notatki w bazie
    pub note_title: String,     // nazwa pliku .nvt
    pub heading_level: u8,      // 1-4
    pub project_id: String,
    pub project_name: String,
    pub color: String,          // kolor projektu
    pub last_modified: String,  // do obliczania opacity
}

pub struct GraphEdge {
    pub source: String,         // node ID
    pub target: String,         // node ID
    pub edge_type: String,      // "point" | "embed" | "reference" | "heading_child"
}
```

### Interakcje Grafu

```
KLIKNIĘCIE na node:
  → Otwiera notatkę .nvt na tym nagłówku w edytorze
  → Przełącza na tab "Notatki"

HOVER nad node:
  → Tooltip: nazwa, projekt, ostatnia edycja, ilość powiązań

PRAWY KLIK na node:
  → Menu: Otwórz w edytorze | Pokaż powiązania | Usuń notatkę

SCROLL:
  → Zoom in/out

DRAG tła:
  → Pan (przesuwanie)

FILTROWANIE:
  → Po projekcie (dropdown)
  → Po tagu
  → Po typie krawędzi
  → Szukanie (highlight matching nodes)
```

### Ekran Główny — Graf Globalny

```
Na ekranie głównym (home screen) wyświetlany jest graf
WSZYSTKICH projektów jednocześnie.

Kolory rozróżniają projekty.
Klastry tworzą się naturalnie — notatki tego samego
projektu są gęściej połączone między sobą.

Po kliknięciu na klaster → przejście do projektu.
```

---

## 11. System Sprintów

### Dane

```rust
pub struct Sprint {
    pub id: String,
    pub project_id: String,
    pub name: String,             // "Sprint 3"
    pub goal: String,             // cel sprintu
    pub start_date: String,
    pub end_date: String,
    pub is_active: bool,          // max 1 aktywny per projekt
    pub is_completed: bool,
    pub velocity: Option<f64>,    // obliczone po zakończeniu
    pub created_at: String,
}
```

### Mechanika

```
TWORZENIE SPRINTU:
  1. Ustaw nazwę, cel, daty start/end
  2. Przypisz taski (drag z backlogu do sprintu)
  3. Aktywuj sprint → uruchom timer

PODCZAS SPRINTU:
  - W status barze: "Sprint 3 — 5/14 dni — 12/20 tasków"
  - Burndown chart aktualizuje się live
  - Nie można edytować dat aktywnego sprintu
  - Można dodawać taski (ale to widoczne w raporcie jako scope creep)

ZAKOŃCZENIE SPRINTU:
  1. Oblicz velocity (ukończone taski / zaplanowane)
  2. Przenieś nieukończone taski do backlogu lub nowego sprintu
  3. Zapisz raport w historii
  4. Sprint staje się is_completed=1

HISTORIA:
  - Lista zakończonych sprintów z metrykami
  - Velocity chart (porównanie sprintów)
  - Raport per sprint: co ukończono, co nie, scope creep
```

---

## 12. Ustawienia Aplikacji

### Struktura

```rust
pub struct AppSettings {
    pub general: GeneralSettings,
    pub appearance: AppearanceSettings,
    pub editor: EditorSettings,
    pub kanban: KanbanSettings,
    pub shortcuts: HashMap<String, String>,
    pub ai: AiSettings,
    pub advanced: AdvancedSettings,
}

pub struct GeneralSettings {
    pub language: String,                     // "pl" | "en"
    pub start_with_last_project: bool,        // true
    pub auto_save_interval_sec: u32,          // 30
    pub default_project_columns: Vec<String>, // ["Backlog","To Do",...]
    pub date_format: String,                  // "DD.MM.YYYY"
    pub first_day_of_week: u8,                // 1 = poniedziałek
    pub minimize_to_tray: bool,               // true
    pub launch_on_startup: bool,              // false
    pub widget_enabled: bool,
    pub widget_position: (i32, i32),
    pub data_directory: String,               // ~/.noven/
    pub backup_enabled: bool,
    pub backup_interval_hours: u32,           // 24
    pub backup_max_count: u32,                // 10
}

pub struct AppearanceSettings {
    pub theme: String,                        // "dark" | "light" | "custom"
    pub custom_theme_path: Option<String>,
    pub accent_color: String,                 // "#6366f1"
    pub font_family_ui: String,               // "Inter"
    pub font_family_mono: String,             // "JetBrains Mono"
    pub font_size_base: u32,                  // 14
    pub sidebar_position: String,             // "left" | "right"
    pub animations_enabled: bool,
    pub animation_speed: f32,                 // 1.0
    pub compact_mode: bool,
    pub graph_node_size: u32,                 // 8
    pub graph_physics: GraphPhysicsSettings,
}

pub struct GraphPhysicsSettings {
    pub force_strength: f32,      // -300
    pub link_distance: f32,       // 100
    pub collision_radius: f32,    // 30
    pub alpha_decay: f32,         // 0.02
}

pub struct EditorSettings {
    pub font_family: String,              // "JetBrains Mono"
    pub font_size: u32,                   // 14
    pub line_height: f32,                 // 1.6
    pub tab_size: u32,                    // 4
    pub word_wrap: bool,                  // true
    pub show_line_numbers: bool,          // false
    pub auto_preview: bool,               // true
    pub preview_position: String,         // "right" | "bottom"
    pub spell_check: bool,                // true
    pub spell_check_lang: String,         // "pl"
    pub auto_close_brackets: bool,        // true
    pub highlight_current_line: bool,     // true
    pub sync_scroll: bool,               // true (preview scrolls with editor)
}

pub struct KanbanSettings {
    pub card_size: String,                // "compact" | "normal" | "detailed"
    pub show_description: bool,           // true
    pub show_tags: bool,                  // true
    pub show_priority: bool,              // true
    pub show_due_date: bool,              // true
    pub show_estimated_time: bool,        // false
    pub confirm_delete: bool,             // true
    pub auto_archive_done: bool,          // false
    pub auto_archive_after_days: u32,     // 7
    pub wip_limit_enabled: bool,          // false
    pub wip_limit_default: u32,           // 5
    pub column_min_width: u32,            // 280
}

pub struct AiSettings {
    pub enabled: bool,                             // false (Noven 2.0)
    pub default_tool: String,                      // "antigravity"
    pub cli_paths: HashMap<String, String>,         // tool → path
    pub default_model: String,
    pub context_max_tokens: u32,                   // 8000
    pub sandbox_mode: bool,                        // true
    pub show_ai_blocks_in_editor: bool,            // true
    pub track_ai_contributions: bool,              // true
}

pub struct AdvancedSettings {
    pub log_level: String,                 // "info"
    pub log_to_file: bool,                 // false
    pub max_undo_steps: u32,               // 50
    pub developer_tools: bool,             // false
    pub custom_css_enabled: bool,          // false
    pub custom_css_path: Option<String>,
    pub file_watcher_enabled: bool,        // true
    pub file_watcher_debounce_ms: u32,     // 500
    pub database_vacuum_on_exit: bool,     // false
}
```

### Persystencja

```
Ustawienia zapisywane w: ~/.noven/settings.json
Format: JSON (serde_json)
Ładowane przy starcie aplikacji.
Zapisywane po każdej zmianie (debounce 1s).
```

---

## 13. System Motywów (Theming)

### Format Motywu

```
Plik: *.nvt-theme (JSON)
Lokalizacja: ~/.noven/themes/ lub assets/default-themes/

Motywy bundlowane:
  noven-dark.nvt-theme      — domyślny ciemny
  noven-light.nvt-theme     — jasny
  noven-midnight.nvt-theme  — ultra ciemny (OLED)
```

### Struktura Motywu

```json
{
    "name": "Noven Dark",
    "author": "Noven",
    "version": "1.0",
    "type": "dark",
    
    "colors": {
        "bg-primary":       "#0f0f12",
        "bg-secondary":     "#1a1a24",
        "bg-tertiary":      "#252532",
        "bg-hover":         "#2a2a3a",
        "bg-active":        "#32324a",
        "bg-overlay":       "#000000cc",
        
        "text-primary":     "#e4e4ef",
        "text-secondary":   "#9494a8",
        "text-muted":       "#5c5c72",
        "text-inverse":     "#0f0f12",
        
        "accent":           "#6366f1",
        "accent-hover":     "#818cf8",
        "accent-muted":     "#4338ca",
        "accent-subtle":    "#6366f120",
        
        "border":           "#2a2a3a",
        "border-focus":     "#6366f1",
        "border-subtle":    "#1f1f2e",
        
        "success":          "#22c55e",
        "success-bg":       "#22c55e15",
        "warning":          "#f59e0b",
        "warning-bg":       "#f59e0b15",
        "error":            "#ef4444",
        "error-bg":         "#ef444415",
        "info":             "#3b82f6",
        "info-bg":          "#3b82f615",
        
        "sidebar-bg":       "#0a0a10",
        "sidebar-icon-bg":  "#1a1a24",
        "sidebar-icon-active": "#6366f1",
        
        "kanban-bg":        "#12121a",
        "kanban-column-bg": "#1a1a24",
        "kanban-card-bg":   "#252532",
        "kanban-card-hover":"#2e2e42",
        
        "editor-bg":            "#0f0f12",
        "editor-gutter":        "#1a1a24",
        "editor-line-highlight":"#1a1a2440",
        "editor-selection":     "#6366f140",
        "editor-cursor":        "#e4e4ef",
        
        "graph-bg":         "#0a0a10",
        "graph-node":       "#6366f1",
        "graph-edge":       "#3a3a52",
        "graph-node-hover": "#818cf8",
        
        "chart-grid":       "#1f1f2e",
        "chart-text":       "#9494a8",
        
        "scrollbar-track":  "#1a1a24",
        "scrollbar-thumb":  "#3a3a52",
        "scrollbar-thumb-hover": "#4a4a62",

        "priority-none":     "#64748b",
        "priority-low":      "#22c55e",
        "priority-medium":   "#f59e0b",
        "priority-high":     "#ef4444",
        "priority-critical": "#dc2626"
    },
    
    "typography": {
        "font-family-ui":     "Inter, system-ui, sans-serif",
        "font-family-mono":   "JetBrains Mono, Fira Code, monospace",
        "font-size-2xs":      "10px",
        "font-size-xs":       "11px",
        "font-size-sm":       "12px",
        "font-size-base":     "14px",
        "font-size-lg":       "16px",
        "font-size-xl":       "20px",
        "font-size-2xl":      "24px",
        "font-size-3xl":      "32px",
        "font-weight-normal": "400",
        "font-weight-medium": "500",
        "font-weight-semibold":"600",
        "font-weight-bold":   "700",
        "line-height-tight":  "1.25",
        "line-height-normal": "1.5",
        "line-height-relaxed":"1.75"
    },
    
    "spacing": {
        "radius-sm":   "4px",
        "radius-md":   "8px",
        "radius-lg":   "12px",
        "radius-xl":   "16px",
        "radius-full": "9999px"
    },
    
    "effects": {
        "shadow-sm":    "0 1px 2px rgba(0,0,0,0.3)",
        "shadow-md":    "0 4px 12px rgba(0,0,0,0.4)",
        "shadow-lg":    "0 8px 24px rgba(0,0,0,0.5)",
        "shadow-xl":    "0 16px 48px rgba(0,0,0,0.6)",
        "backdrop-blur":"12px",
        "transition-fast":   "100ms ease",
        "transition-normal": "150ms ease",
        "transition-slow":   "300ms ease"
    }
}
```

### Ładowanie Motywu

```
1. Rust czyta plik .nvt-theme → parsuje JSON
2. Przesyła do frontendu przez event "theme-loaded"
3. Frontend iteruje po colors/typography/spacing/effects
4. Ustawia CSS custom properties na :root
5. Cały UI automatycznie się aktualizuje (bo używa var(--...))

Dodatkowy custom CSS:
  Jeśli advanced.custom_css_enabled = true
  → Ładuje plik z advanced.custom_css_path
  → Wstrzykuje jako <style id="noven-custom-css">
  → Pozwala na overridy bez modyfikacji motywu
```

---

## 14. Skróty Klawiszowe

### Mapa Domyślna

```
═══════════════════════════════════════════════════
GLOBALNE (działają zawsze)
═══════════════════════════════════════════════════
Ctrl+N              Nowy projekt
Ctrl+Shift+N        Szybkie nowe zadanie (popup)
Ctrl+,              Ustawienia
Ctrl+K              Command Palette
Ctrl+Z              Undo
Ctrl+Shift+Z        Redo
Ctrl+1..9           Przejdź do projektu 1-9
Ctrl+Tab            Następny projekt
Ctrl+Shift+Tab      Poprzedni projekt
Ctrl+G              Widok grafu
Ctrl+W              Zamknij aktywny tab/modal
F11                 Fullscreen
Ctrl+Q              Zamknij aplikację (lub minimize to tray)

═══════════════════════════════════════════════════
NAWIGACJA WIDOKÓW (w projekcie)
═══════════════════════════════════════════════════
Alt+1               Tab: Kanban
Alt+2               Tab: Notatki
Alt+3               Tab: Wykresy
Alt+4               Tab: Graf
Alt+5               Tab: Sprint

═══════════════════════════════════════════════════
KANBAN
═══════════════════════════════════════════════════
N                   Nowy task w aktywnej kolumnie
E                   Edytuj zaznaczony task
Delete              Usuń zaznaczony task (z potwierdzeniem)
← →                 Przenieś task lewo/prawo (zmiana kolumny)
↑ ↓                 Nawigacja między taskami
Enter               Otwórz szczegóły taska
Space               Oznacz jako aktualnie robiony
1 2 3 4             Ustaw priorytet (none/low/med/high)
F                   Filtruj taski
/                   Szukaj w taskach

═══════════════════════════════════════════════════
EDYTOR NOTATEK
═══════════════════════════════════════════════════
Ctrl+S              Zapisz
Ctrl+P              Toggle podgląd (preview)
Ctrl+Shift+P        Toggle split view
Ctrl+/              Toggle komentarz (jeśli dodany)
Tab                 Indent
Shift+Tab           Unindent
Ctrl+Shift+V        Wklej jako plain text
Ctrl+F              Szukaj w notatce
Ctrl+H              Szukaj i zamień
Ctrl+Shift+F        Szukaj we wszystkich notatkach

═══════════════════════════════════════════════════
GRAF
═══════════════════════════════════════════════════
Ctrl+0              Reset zoom
+ / =               Zoom in
- / _               Zoom out
Ctrl+F              Szukaj node
Escape              Deselect
```

### Customizacja

```
Skróty zapisywane w settings jako HashMap<String, String>:
  "shortcuts": {
      "global.new_project":     "Ctrl+N",
      "global.quick_task":      "Ctrl+Shift+N",
      "kanban.new_task":        "N",
      "kanban.move_left":       "ArrowLeft",
      "editor.save":            "Ctrl+S",
      ...
  }

W ustawieniach: tabela z akcjami i przypisanymi klawiszami.
Klik na klawisz → naciśnij nową kombinację → zapisz.
Wykrywanie konfliktów (dwa skróty na to samo).
Reset do domyślnych per-skrót lub wszystkie.
```

---

## 15. Widget i System Tray

### Widget (mini-okno)

```
Tauri multi-window: okno 320x480px, always-on-top, frameless.

┌──────────────────────────┐
│ NOVEN          ─  □  ✕   │  ← custom titlebar (drag area)
├──────────────────────────┤
│                          │
│ Projekt: Noven           │
│ Sprint 3 — 5 dni         │
│                          │
│ ████████████░░░ 72%      │
│ 18/25 tasków             │
│                          │
│ ▸ Teraz: Parser NVT      │
│   ⏱ 0:45:12              │  ← timer aktualnego taska
│                          │
│ Następne:                │
│   ○ Renderer AST→HTML    │
│   ○ Walidator składni    │
│                          │
│ [+ Nowy Task]            │
│                          │
└──────────────────────────┘

INTERAKCJE:
  Klik "Teraz" → otwiera Noven na tym tasku
  Klik "+ Nowy Task" → popup z szybkim formularzem
  Drag titlebar → przesuwanie widgetu
  Prawy klik titlebar → zamknij widget / ustawienia
```

### System Tray

```
Ikona Noven obok zegara systemowego.

Lewy klik → toggle okno główne (show/hide)
Prawy klik → menu kontekstowe:

  ┌─────────────────────────┐
  │ Otwórz Noven            │
  │ Szybki task  (Ctrl+Sh+N)│
  ├─────────────────────────┤
  │ ▸ Parser NVT  ⏱ 0:45   │  ← aktywny task
  │ Sprint 3: 5 dni         │
  │ Postęp: 72%             │
  ├─────────────────────────┤
  │ Widget: ✓ Włączony      │
  ├─────────────────────────┤
  │ Zamknij Noven           │
  └─────────────────────────┘
```

---

## 16. Backup i Migracje

### Auto-Backup

```
Triggered:
  - Co N godzin (ustawienie backup_interval_hours)
  - Przy zamykaniu aplikacji
  - Ręcznie (przycisk w ustawieniach)

Backup zawiera:
  - Kopię data.db (SQLite)
  - NIE kopiuje plików .nvt i assets (za duże)
  - Plik .nvt jest odtwarzalny z bazy (metadane) + pliki na dysku

Lokalizacja: ~/.noven/backups/
Nazewnictwo: noven_backup_20250715_143022.db
Rotacja: usuwa najstarsze gdy przekroczy backup_max_count
```

### Migracje Bazy

```rust
pub const MIGRATIONS: &[(&str, &str)] = &[
    ("001", r#"
        -- Initial schema
        CREATE TABLE schema_version (...);
        CREATE TABLE projects (...);
        CREATE TABLE kanban_columns (...);
        CREATE TABLE tasks (...);
        CREATE TABLE tags (...);
        CREATE TABLE project_tags (...);
        CREATE TABLE task_tags (...);
    "#),
    
    ("002", r#"
        -- Notatki i powiązania
        CREATE TABLE notes (...);
        CREATE TABLE note_links (...);
    "#),
    
    ("003", r#"
        -- Sprinty i statystyki
        CREATE TABLE sprints (...);
        CREATE TABLE daily_stats (...);
        CREATE TABLE task_movements (...);
    "#),
    
    ("004", r#"
        -- Grupy zadań
        CREATE TABLE task_groups (...);
        CREATE TABLE task_group_members (...);
    "#),
    
    ("005", r#"
        -- Undo historia
        CREATE TABLE undo_history (...);
    "#),
];

// Przy starcie aplikacji:
// 1. Sprawdź aktualną wersję w schema_version
// 2. Wykonaj brakujące migracje po kolei
// 3. Zaktualizuj schema_version
// 4. W przypadku błędu: rollback + log + pokaż error userowi
```

---

## 17. Undo/Redo

### Architektura

```rust
pub enum UndoAction {
    // Projekty
    CreateProject { project: Project },
    DeleteProject { project: Project, columns: Vec<KanbanColumn>, tasks: Vec<Task> },
    EditProject { old: Project, new: Project },
    
    // Kolumny
    CreateColumn { column: KanbanColumn },
    DeleteColumn { column: KanbanColumn, tasks: Vec<Task> },
    EditColumn { old: KanbanColumn, new: KanbanColumn },
    ReorderColumns { project_id: String, old_order: Vec<String>, new_order: Vec<String> },
    
    // Taski
    CreateTask { task: Task },
    DeleteTask { task: Task },
    EditTask { old: Task, new: Task },
    MoveTask { task_id: String, from_col: String, to_col: String, from_order: i32, to_order: i32 },
    
    // Notatki
    EditNote { note_id: String, old_content: String, new_content: String },
    CreateNote { note: Note },
    DeleteNote { note: Note, content: String },
    
    // Batch (grupowanie wielu akcji jako jedna operacja undo)
    Batch { actions: Vec<UndoAction>, label: String },
}

// Undo stack: max N kroków (ustawienie max_undo_steps)
// Persystentny między sesjami (tabela undo_history)
// Redo stack: czyszczony po nowej akcji
```

---

## 18. Command Palette

```
Otwieranie: Ctrl+K

┌──────────────────────────────────────────────────┐
│ 🔍 Wpisz komendę lub szukaj...                  │
├──────────────────────────────────────────────────┤
│ OSTATNIO UŻYWANE                                 │
│   ↩ Nowy task                        Ctrl+Shift+N│
│   ↩ Parser NVT (task)                            │
│                                                  │
│ KOMENDY                                          │
│   ⊕ Nowy projekt                          Ctrl+N │
│   ⊕ Nowe zadanie                    Ctrl+Shift+N │
│   ⚙ Ustawienia                           Ctrl+, │
│   🔄 Zmień motyw                                 │
│   📊 Pokaż wykresy                        Alt+3  │
│   🔗 Widok grafu                          Ctrl+G │
│                                                  │
│ PROJEKTY                                         │
│   📁 Noven                                Ctrl+1 │
│   📁 Website                              Ctrl+2 │
│                                                  │
│ TASKI (szukaj po tytule)                         │
│   ☐ Zaimplementować lexer NVT                    │
│   ☐ Dodać drag & drop do kanbana                 │
│                                                  │
│ NOTATKI (szukaj po tytule i treści)              │
│   📝 Architektura systemu                        │
│   📝 Sprint 3 raport                             │
└──────────────────────────────────────────────────┘

Fuzzy search: wpisanie "kan" pokazuje "Kanban Board", "kanban{}", etc.
Enter: wykonaj akcję
Esc: zamknij
↑↓: nawigacja
```

---

## 19. Mapa Implementacji

### Sprint 1 (Tydzień 1-2): Fundament

```
BACKEND:
  □ Inicjalizacja projektu Tauri 2
  □ Konfiguracja Cargo.toml z zależnościami
  □ Setup SQLite (rusqlite, connection pool)
  □ Migracja 001: projects, kanban_columns, tasks, tags
  □ CRUD projects (commands)
  □ CRUD kanban_columns (commands)
  □ UUID generation utility

FRONTEND:
  □ Inicjalizacja SolidJS + Vite + TypeScript
  □ Global CSS z zmiennymi motywu
  □ Komponent AppShell (layout)
  □ Komponent Sidebar (ikony projektów, discord-style)
  □ Komponent HomeScreen (strona główna)
  □ ProjectStore (SolidJS store)
  □ Typed tauri-api wrapper
  □ Modal tworzenia projektu
```

### Sprint 2 (Tydzień 3-4): Kanban

```
BACKEND:
  □ CRUD tasks (commands)
  □ Move task (z zapisem do task_movements)
  □ Set active task
  □ Daily stats recording
  □ Task groups CRUD
  □ Task-group membership

FRONTEND:
  □ KanbanBoard z kolumnami
  □ KanbanColumn z kartami
  □ TaskCard (priorytet, tagi, deadline)
  □ Drag & drop (@thisbeyond/solid-dnd)
  □ TaskModal (szczegóły, edycja)
  □ QuickAddTask (inline dodawanie)
  □ AddColumnModal
  □ Sidebar ProjectContextPanel (hover)
  □ StatusBar
  □ TabBar (nawigacja widoków)
  □ Keyboard shortcuts (kanban)
```

### Sprint 3 (Tydzień 5-6): Wykresy + Sprinty

```
BACKEND:
  □ Migracja 003: sprints, daily_stats, task_movements
  □ CRUD sprints (commands)
  □ Chart data aggregation (commands)
  □ Sprint velocity calculation
  □ Burndown data computation

FRONTEND:
  □ ChartDashboard (layout)
  □ BarChart (daily completed, Chart.js)
  □ ProgressCircle (column distribution)
  □ SprintBurndown
  □ VelocityChart
  □ ChartControls (filtr po grupie, zakres dat)
  □ SprintView
  □ SprintPlanner (przypisywanie tasków)
  □ SprintTimer (countdown w status bar)
  □ SprintHistory
```

### Sprint 4 (Tydzień 7-9): Notatki i NovumText

```
BACKEND:
  □ Migracja 002: notes, note_links
  □ CRUD notes (commands)
  □ File I/O (zapis/odczyt .nvt z dysku)
  □ NVT Lexer (tokenizer)
  □ NVT Parser (tokens → AST)
  □ NVT Renderer (AST → HTML)
  □ NVT Table Parser
  □ NVT Data Binder (live bindings → SQL queries)
  □ NVT Validator (error recovery)
  □ Synchronizacja checkboxów ↔ tasków
  □ File watcher (hot-reload na zmiany .nvt)

FRONTEND:
  □ NoteTree (drzewko folderów/plików)
  □ NoteEditor (textarea z line numbers)
  □ NotePreview (renderowany HTML)
  □ NoteSplitView (edytor | preview)
  □ NoteToolbar
  □ NoteNewModal
  □ Live preview refresh on edit
  □ Sync scroll (edytor ↔ preview)
  □ Renderowanie live widgets (wykresy w preview)
  □ Renderowanie embedded kanban w preview
```

### Sprint 5 (Tydzień 10-11): Graf Powiązań

```
BACKEND:
  □ Graph data builder (atomizacja nagłówków)
  □ Point link resolver (p{} → node edges)
  □ Embed/reference link resolver
  □ Graph data command (filtry per projekt/tag)

FRONTEND:
  □ GraphView (canvas + d3-force)
  □ Node rendering (rozmiar wg heading level)
  □ Edge rendering (typ wg link type)
  □ Hover tooltip
  □ Klik → otwórz notatkę
  □ Zoom/pan controls
  □ GraphMinimap
  □ Filtrowanie (projekt, tag, search)
  □ Ekran główny: graf globalny
```

### Sprint 6 (Tydzień 12-13): Polish

```
BACKEND:
  □ Undo/Redo stack (in-memory + persystencja)
  □ Backup system (auto + manual)
  □ Settings load/save
  □ Theme loader
  □ Export to HTML/PDF

FRONTEND:
  □ Motywy (dark, light, midnight)
  □ Theme loader (CSS variables)
  □ Custom CSS support
  □ Command Palette (Ctrl+K)
  □ Pełna mapa keyboard shortcuts
  □ Context menus (prawy klik)
  □ Toast notifications
  □ Widget (mini-okno, always on top)
  □ System tray (ikona + menu)
  □ Settings modal (wszystkie sekcje)
  □ Animacje i przejścia
  □ Responsive column widths
  □ Error handling UI (toasty, fallback renders)
```

### Sprint 7 (Tydzień 14): QA i Release

```
  □ Testowanie all features end-to-end
  □ Edge cases NVT parser (malformed input)
  □ Performance profiling (duże projekty, 500+ tasków)
  □ Memory leak check
  □ Build Windows .exe (Tauri bundler)
  □ Build Linux .AppImage / .deb
  □ README.md
  □ CHANGELOG.md
  □ Ikona aplikacji
  □ Splash screen / loading screen
```

---

## 20. Przyszłość — Noven 2.0

### Orkiestracja AI CLI

```
Noven 2.0 dodaje Python sidecar process:

┌──────────┐     ┌──────────┐     ┌──────────────┐
│ SolidJS  │────▸│  Rust    │────▸│ Python       │
│ Frontend │ IPC │  Core    │pipe │ AI Sidecar   │
└──────────┘     └──────────┘     └──────────────┘
                                        │
                          ┌─────────────┼─────────────┐
                          ▼             ▼             ▼
                   ┌────────────┐┌────────────┐┌────────────┐
                   │Antigravity ││ Qodex CLI  ││ Kimi CLI   │
                   │  CLI/SDK   ││  --yolo    ││            │
                   └────────────┘└────────────┘└────────────┘

FEATURES 2.0:
  - AI generuje taski z dokumentacji projektu
  - AI sugeruje podział na sprinty
  - AI pisze kod w izolowanych git worktrees
  - Agent orchestrator zarządza wieloma agentami równolegle
  - NVT bloki ai{}, ai_suggest{}, ai_artifact{}
  - Dashboard "AI contributions" w wykresach
  - Voice-to-task (speech-to-text → task creation)
```

### Przygotowanie w 1.0

```
W Noven 1.0 przygotowujemy grunt:
  - Tabela settings z sekcją AI (wyłączona)
  - NVT parser rozpoznaje ai{}/ai_suggest{}/ai_artifact{} ale
    renderuje je jako statyczne callout boxy
  - Tauri sidecar API jest dostępne (nie używane)
  - AGENTS.md opisuje jak AI agenci powinni pracować z kodem
```

---

## Konwencje Nazewnictwa

```
APLIKACJA:     Noven  (lub N0VEN w logo)
FORMAT:        NovumText
SKRÓT FORMATU: Novext
ROZSZERZENIE:  .nvt
MOTYW:         .nvt-theme
DANE:          ~/.noven/
BAZA:          data.db
USTAWIENIA:    settings.json
BACKUP:        noven_backup_{timestamp}.db
```

---

## Wymagania Systemowe

```
OS:       Windows 10+ (WebView2), Linux (WebKitGTK), macOS 11+
RAM:      minimum 4 GB (aplikacja zużywa ~80 MB)
Dysk:     ~50 MB (instalacja) + dane użytkownika
Runtime:  brak (Tauri bundluje wszystko)
```
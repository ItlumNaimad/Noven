# Changelog — Noven Desktop

Wszystkie istotne zmiany w projekcie **Noven** są dokumentowane tutaj według konwencji [Keep a Changelog](https://keepachangelog.com/pl/1.1.0/) z podziałem na warstwy oraz materiałem wizualnym z katalogu [`docs/screenshots/`](docs/screenshots/README.md).

---

## [0.9.14-beta.1] - 2026-12-29 (Sprint 10 Pre-Release — Zunifikowane MCP dla IDE/Photo i lokalny AI Generator Studio w Noven Photo)

### Dodano
- **Zunifikowany serwer MCP `v2.2.0` (`#103`):**
  - Rozszerzono pojedynczy serwer `noven-mcp` z **57 do 69 narzędzi** o przestrzenie nazw `noven_ide_*` (6) oraz `noven_photo_*` (6).
  - Dodano izolowane czytniki konfiguracji mostków lokalnych (`.ide_api_port`/`.ide_api_token`, `.photo_api_port`/`.photo_api_token`, limity `AbortSignal.timeout`), bez fallbacku do `.api_port` głównej aplikacji.
  - Zaimplementowano tryby headless offline: wyszukiwanie plików, wykrywanie projektów, `git status` z wyczyszczonymi zmiennymi `GIT_*`, uruchamianie binarek (`NOVEN_IDE_BIN`, `NOVEN_PHOTO_BIN`), odczyt `photo_recent.json`, sprawdzanie lokalnego modelu RMBG oraz probe lokalnych dostawców AI (`8188`, `7860`, `8080`).
  - Wymuszono `Lock Guard` na zapisach `output_path` w `noven_photo_ai_generate`.
- **Noven IDE `v0.7.0` — Lokalny mostek HTTP API dla MCP (`#99`):**
  - Dodano serwer Axum `api_server.rs` (`127.0.0.1:48902` z fallbackiem `:0`), token Bearer `.ide_api_token` oraz restrykcyjny CORS dla localhost.
  - Wystawiono 7 endpointów `/api/ide/*`: `status`, `workspace/tree`, `workspace/search`, `workspace/diagnostics`, `git/changes`, `projects/discover`, `open`.
  - Dodano komendę `update_ide_active_workspace`, synchronizację stanu workspace w `ideStore.ts` oraz obsługę zdarzeń `ide:mcp-open`.
- **Noven Photo `v0.4.0` — Lokalny AI Generator Studio i mostek HTTP API (`#100`, `#101`, `#102`):**
  - Dodano klienta lokalnych generatorów GPU (`ai_generator.rs`) bez powiększania binarki: **ComfyUI** (`:8188`, 7-węzłowy workflow `/prompt` → `/history` → `/view`), **Automatic1111/Forge** (`:7860`) oraz **stable-diffusion.cpp** (tryb HTTP `:8080` i CLI przez tablicę argumentów z czyszczeniem plików tymczasowych).
  - Dodano mostek Axum `api_server.rs` (`127.0.0.1:48903` z fallbackiem `:0`, `.photo_api_port`/`.photo_api_token`, autoryzacja Bearer) z endpointami `/api/photo/*` (`status`, `recent`, `open`, `new`, `insert-layer`, `ai/health`, `ai/generate`, `export`).
  - Dodano panel **AI Generator Studio** (`AiGeneratorPanel.tsx`, skrót `Ctrl+Shift+G`) zgodny z tokenami `PHOTO-01..04`, automatyczne wykrywanie lokalnych dostawców, izolację skrótów klawiszowych (`stopPropagation`), `insertImageLayer` z Undo/Redo oraz nasłuch zdarzeń `photo:mcp-open/new/insert-layer`.
- **Podbicie wersji (`#104`):** Noven App `0.9.15`, Noven IDE `0.7.0`, Noven Photo `0.4.0`, Noven MCP `2.2.0`.

---

## [0.9.13-beta.1] - 2026-12-27 (Sprint 9 Pre-Release — IDE Smart Discovery & Review Flow, App NVT Canvas Export & Today Review, Photo Adjustments & Resize)

### Dodano / Naprawiono
- **Noven IDE `v0.6.0` — Inteligentne wykrywanie projektów, czyste ścieżki i `Move to Review` (`#91`, `#92`, `#93`, `#94`):**
  - Usunięto zakodowane na stałe placeholdery `C:/Projects/LightlessVR` i `noven-core`, dodano automatyczne czyszczenie `localStorage` i usuwanie nieistniejących ścieżek.
  - Dodano natywne dla OS komendy `discover_local_projects` oraz `check_paths_exist`, inteligentne dopasowywanie nazw folderów (**`Połącz: <folder>`**), sekcję Discovered Local Projects w `ProjectManagerModal` i `CatalystWelcome`, niestandardowe katalogi skanowania (scan roots) w `IdeSettingsModal` oraz przyciski odzyskiwania martwych ścieżek w Explorerze.
  - Zmieniono główną akcję w Context HUD na **`Move to Review`** (a po wejściu do Review na **`Move to Done`**) i dodano szybki selektor kolumny.
- **Noven App `v0.9.14` — Eksport NVT Canvas, Undo/Redo i przepływ Review (`#95`, `#96`):**
  - Dodano eksport NVT Canvas do **SVG i Markdown**, **30-krokowe Undo/Redo** (`Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y`) oraz cykliczną zmianę kolorów węzłów.
  - W widoku *Atomy na Dziś* dodano pigułkę filtra **`W Review`** oraz przycisk szybkiej akcji **`Do Review`**.
- **Noven Photo `v0.3.0` — Silnik korekcji kolorów, filtry, kolejność warstw i zmiana rozmiaru (`#97`):**
  - Dodano czysty silnik pikselowy RGBA (`applyColorAdjustments`, `applyInvert`, `applyGrayscale`, separowalny `applyBoxBlur` z obsługą kanału alfa, `resizeBuffer`).
  - Dodano zwijany panel **Korekcja i Filtry**, przyciski **Move Layer Up/Down** do zmiany kolejności warstw oraz okno **Zmień rozmiar...** (blokada proporcji + Nearest/Bilinear) z obsługą Undo.
- **Podbicie wersji (`#98`):** Noven App `0.9.14`, Noven IDE `0.6.0`, Noven Photo `0.3.0`.

---

## [0.9.12-beta.1] - 2026-12-27 (Sprint 8 Pre-Release — IDE Crash-Proof Switcher, App project_dir & NVT Canvas Templates, Photo Text & Crop)

### Dodano / Naprawiono
- **Noven IDE `v0.5.0` (P0) — Async FS/PTY, leniwy Explorer i ErrorBoundary (`#83`, `#84`, `#85`, `#86`):**
  - Offloading asynchroniczny komend `rfd`/FS/Git/search/PTY oraz panic hook **`ide-crash.log`** (`crash_log.rs`).
  - Leniwy Explorer plików (`list_directory_children`) z limitami `MAX_TREE_NODES=5000` / `SKIP_DIRS` i łagodną obsługą `Access Denied`.
  - Trwała mapa `projectId -> folderPath`, atomowy switcher z **`IdeErrorBoundary.tsx`**, serializowany debounced respawn PTY (300 ms), 1-klikowe podpinanie folderu oraz odznaka **"Brak folderu"**.
- **Noven App `v0.9.13` — `project_dir` picker i szablony NVT Canvas (`#87`, `#88`):**
  - Ulepszono wybór `project_dir` w modalach projektu (przycisk czyszczenia, guard przed podwójnym kliknięciem, toast błędu, podpowiedź Noven IDE).
  - Dodano szablony startowe NVT Canvas (**`Architektura`**, **`Tablica Sprintu`**, **`Burza Mózgów`**) oraz szybkie tworzenie karty tekstowej podwójnym kliknięciem.
- **Noven Photo `v0.2.1` — Interaktywne narzędzia Text i Crop (`#89`):**
  - Dodano interaktywne narzędzie **`Text (T)`** z pływającą edycją inline i rasteryzacją do warstwy oraz **`Crop (C)`** dla wielowarstwowego płótna z pełnym wsparciem Undo.
- **Podbicie wersji (`#90`):** Noven App `0.9.13`, Noven IDE `0.5.0`, Noven Photo `0.2.1`.

---

## [0.9.11-beta.1] — 2026-12-26 (Sprint 7 Pre-Release — IDE Projects/Git/Settings/Lang Advisor & Photo Shortcuts/Selection/Themes)

### Dodano
- **Noven IDE `v0.4.0` — Zarządzanie projektami, detekcja Git, ustawienia i doradca językowy (`#76`, `#77`, `#78`, `#79`):**
  - Dodano **`ProjectManagerModal.tsx`** z pełnym tworzeniem, otwieraniem i zarządzaniem projektami oraz integracją z `CatalystWelcome.tsx`, `TitleBar.tsx` i `FullWorkspaceShell.tsx`.
  - Rozszerzono backend **`fs_git.rs`** i **`git_actions.rs`** o detekcję repozytoriów Git, ulepszono `GitPanel.tsx` oraz `TerminalPanel.tsx`.
  - Wdrożono **`IdeSettingsModal.tsx`** z trwałą konfiguracją (`idePersistence.ts`, `ideStore.ts`).
  - Dodano **`languageAdvisor.ts`** i **`LanguageSuggestionBanner.tsx`** wraz z testami (`ide_sprint7_store.test.ts`).
- **Noven Photo `v0.2.0` — Skróty klawiszowe, usuwanie/przesuwanie zaznaczenia, motywy i ustawienia (`#80`, `#81`):**
  - Rozszerzono **`canvasEngine.ts`** i **`StudioWorkspace.tsx`** o operacje usuwania i przesuwania zaznaczenia oraz pełną obsługę skrótów klawiszowych.
  - Wdrożono **`PhotoSettingsModal.tsx`** i **`photoSettings.ts`** z obsługą motywów i ustawień studia (`photo.css`, `App.tsx`, `QuickStartView.tsx`, `ToolOptionsBar.tsx`) wraz z testami (`photo_shortcuts_settings.test.ts`, `canvas_engine.test.ts`).
- **Podbicie wersji (`#82`):** Noven App `0.9.12`, Noven IDE `0.4.0`, Noven Photo `0.2.0`.

---

## [0.9.10-beta.2] — 2026-12-26 (Hotfix — IDE CodeMirror 6 CSP, Light Theme Debugger/Terminal, App Sidebar & Iskra Widget Drag)

### Naprawiono
- **Noven App `v0.9.11` — Sidebar, widget Iskry i CSP (`#74`):**
  - Naprawiono układ sidebara oraz obsługę przeciągania i skracania (ellipsis) w odłączonym oknie widgetu Iskry (`DetachedTimerWindow.tsx`, `sidebar.css`, `timer.css`, `connection.rs`), dodano `"dangerousDisableAssetCspModification": ["style-src"]` w `tauri.conf.json` oraz testy (`sidebar_widget_layout.test.ts`).
- **Noven IDE `v0.3.2` — CodeMirror 6 CSP, motyw Light w Debuggerze i Terminalu (`#75`):**
  - Wyeliminowano blokowanie stylów **CodeMirror 6** przez CSP (`editor-base.css`, `theme.ts`, `tauri.conf.json`), poprawiono kontrast motywu Light w panelu Terminala i Debuggera (`TerminalPanel.tsx`, `ide.css`, `themeManager.ts`) oraz dodano testy (`ide_hotfix_v010.test.ts`).
- **Noven Photo `v0.1.1` — Parytet CSP:**
  - Dodano `"dangerousDisableAssetCspModification": ["style-src"]` w `apps/noven-photo/src-tauri/tauri.conf.json` dla pełnego parytetu CSP między wszystkimi trzema aplikacjami.
- **Podbicie wersji:** Noven App `0.9.11`, Noven IDE `0.3.2`, Noven Photo `0.1.1`.

---

## [0.9.10-beta.1] — 2026-12-26 (Sprint 6 Pre-Release — Noven Photo 0.1.0 MVP, App/IDE Photo Bridge & NVT Canvas Mode)

### Dodano
- **Noven Photo `v0.1.0` — Nowa aplikacja desktopowa do edycji obrazów (`#66`, `#67`, `#68`, `#69`, `#70`):**
  - Zaprojektowano specyfikację formatu i architektury **`docs/NOVEN_PHOTO_SPEC.md`** oraz dodano niezależną aplikację Tauri v2 + SolidJS **`apps/noven-photo`** (engine `canvasEngine.ts`, operacje backendowe `image_ops.rs`, format `.nvphoto` `nvphoto_format.rs`, usuwanie tła `bg_removal.rs`, most IPC `bridge.rs`).
  - Wdrożono interfejs studia (`QuickStartView.tsx`, `StudioWorkspace.tsx`, `ToolOptionsBar.tsx`, `InspectorPanel.tsx`, `ExportModal.tsx`) wraz z testami jednostkowymi (`canvas_engine.test.ts`, `export_modal.test.ts`, `photo_studio_ui.test.ts`).
- **Noven IDE `v0.3.1` — Most Noven Photo (`#71`):**
  - Dodano **`photo_bridge.rs`** oraz integrację w `FullWorkspaceShell.tsx` i `ideApi.ts` umożliwiającą otwieranie i edycję grafik bezpośrednio w Noven Photo, wraz z testami (`photo_bridge.test.ts`).
- **Noven App `v0.9.10` — Tryb NVT Canvas i Launcher Noven Photo (`#65`, `#72`):**
  - Dodano tryb **NVT Canvas** (`canvas_commands.rs`, `NvtCanvasView.tsx`, `nvtCanvas.ts`, `nvt-canvas.css`) zintegrowany z `NotesDashboard.tsx` oraz testami (`nvt_canvas.test.ts`).
  - Dodano launcher **Noven Photo** (`photo_launcher.rs`, `CommandPalette.tsx`, `InsertImageModal.tsx`) wraz z testami (`photo_launcher.test.ts`).
- **Sprint 6 Triple-App Autonomous Release (`#73`):**
  - Zmergowano gałęzie Team 4, Team 1 i Team 2, rozbudowano **`.github/workflows/release.yml`** o budowanie i publikację wszystkich trzech aplikacji (**Noven App `0.9.10`**, **Noven IDE `0.3.1`**, **Noven Photo `0.1.0`**) w jednym GitHub Pre-Release (**`v0.9.10-beta.1`**).

---

## [0.9.9-beta.1] — 2026-12-26 (Sprint 5 Pre-Release — IDE Search/Git/Themes/Marketplace Sync & App Live FTS5, GCal DB/UI & Time-Blocking MCP)

### Dodano
- **Noven IDE `v0.3.0` — Wyszukiwanie Full-Text, Source Control Git Panel, Synchronizacja Marketplace & ThemePicker (`#56`, `#57`, `#58`, `#59`):**
  - Dodano pełnotekstowe wyszukiwanie w przestrzeni roboczej (**`search.rs`, `SearchPanel.tsx`** pod skrótem `Ctrl+Shift+F`) wraz z testami (`search_panel.test.ts`).
  - Dodano bezpieczne akcje Git respektujące hooki oraz panel kontroli wersji (**`git_actions.rs`, `GitPanel.tsx`**) wraz z testami (`git_panel.test.ts`).
  - Wdrożono zdalną synchronizację Marketplace z obsługą `ETag` i bezpieczny lokalny instalator paczek (**`marketplace.rs`**) oraz testy (`marketplace_sync.test.ts`).
  - Dodano lokalny loader motywów **`.nvtheme`** oraz **`ThemePickerModal.tsx`** z synchronizacją na żywo (**`themes_fs.rs`**) i testami (`theme_picker.test.ts`).
- **Noven App `v0.9.9` — Live SQLite FTS5, Google Calendar DB/UI & Time-Blocking MCP (`#60`, `#61`, `#62`, `#63`):**
  - Dodano triggery na żywo dla **SQLite FTS5**, komendę Tauri **`search_fts_bm25`** (`search_fts.rs`, `search_commands.rs`) oraz podłączenie do **`CommandPalette.tsx`**.
  - Wdrożono schemat SQLite **`gcal_sync`** i komendy Tauri **OAuth2 PKCE** (`gcal_sync.rs`, `gcal_commands.rs`, `migrations.rs`).
  - Dodano endpoint REST **`/api/projects/:pid/time-blocking`** (`routes/time_blocking.rs`) oraz narzędzie MCP **`noven_get_time_blocking`** (`mcp-server/`).
  - Zastąpiono statyczny blok gotowości Google Calendar interaktywnym komponentem **`GoogleCalendarSettings.tsx`** w `SettingsModal.tsx` wraz z testami (`gcal_settings_ui.test.ts`).
- **Sprint 5 Autonomous Release (`#64`):**
  - Zmergowano gałęzie Team 1 i Team 2, podbito wersję **Noven App & workspace do `0.9.9`** oraz **Noven IDE do `0.3.0`** i przygotowano pre-release **`v0.9.9-beta.1`**.

---

## [0.9.8-beta.1] — 2026-12-25 (Sprint 4 Pre-Release — Dual Standalone Release: Noven App 0.9.8 + Noven IDE 0.2.0, GCal OAuth2 PKCE & Live-Test UX)

### Dodano
- **Noven IDE `v0.2.0` — Command Palette, Presety LSP/DAP, Launcher i Persystencja Sesji (`#47`, `#48`, `#49`, `#50`):**
  - Dodano **IdeCommandPalette (`IdeCommandPalette.tsx`, `fuzzySearch.ts`)** z szybkim wyszukiwaniem akcji, plików i komend.
  - Dodano **OutputPanel (`OutputPanel.tsx`)** oraz presety toolchainów **LSP/DAP (`lspDapPresets.ts`)** i testy (`output_presets.test.ts`).
  - Wdrożono **persystencję sesji IDE (`idePersistence.ts`, `ideStore.ts`)**, rozbudowany most `bridge.rs` i `LICENSE-installer.txt`.
- **Noven App `v0.9.8` — Google Calendar OAuth2 PKCE, IDE Launcher, FTS5/NVTheme UI & Dokumentacja QA (`#51`, `#52`, `#53`, `#54`):**
  - Dodano integrację **Google Calendar OAuth2 PKCE (`google_calendar.rs`, `googleCalendar.ts`)** wraz z testami jednostkowymi.
  - Rozbudowano **launcher Noven IDE (`project_commands.rs`)**, **wyszukiwanie w Command Palette (`commandSearch.ts`)** oraz **importer motywów `.nvtheme` (`NvThemeImporter.tsx`)** w `SettingsModal.tsx`.
  - Dodano przewodnik testowania aplikacji **`docs/TESTING_APPS_GUIDE.md`** oraz zaktualizowano `docs/FUTURE_IDEAS.md`.
- **Sprint 4 Dual-App Release (`#55`):**
  - Zmergowano gałęzie Team 1 i Team 2, podbito wersję **Noven App & workspace do `0.9.8`** oraz **Noven IDE do `0.2.0`**, a także rozbudowano `.github/workflows/release.yml` o budowanie i publikację obu aplikacji w jednym GitHub Pre-Release (`v0.9.8-beta.1`).

---

## [0.9.7-beta.1] — 2026-12-25 (Sprint 3 Pre-Release — Marketplace/WASM/.nvtheme v1, SQLite FTS5 BM25, Note Outline & Time-Blocking)

### Dodano
- **Noven IDE Marketplace, WASM Sandbox, `.nvtheme` v1 & Marketplace API (`#38`, `#39`, `#40`, `#41`):**
  - Dodano klienta **Marketplace (`apps/noven-ide/src-tauri/src/marketplace.rs`, `MarketplacePanel.tsx`)** oraz piaskownicę rozszerzeń **WASM (`extensions.rs`, `ExtensionsPermissionsPanel.tsx`)** z zarządzaniem uprawnieniami.
  - Rozbudowano pakiet `@noven/ui-tokens` o specyfikację motywów **`.nvtheme` v1 (`nvtheme.ts`, `themeManager.ts`)** oraz utwardzono backend **`services/marketplace-api`** (`security.rs`, `store.rs`).
- **Wyszukiwarka SQLite FTS5 BM25 & Note Outline (`#42`):**
  - Wdrożono pełnotekstowe wyszukiwanie **SQLite FTS5 BM25 (`search_fts.rs`, `routes/search.rs`)**, serwis struktury notatek **`note_outline.rs`** oraz narzędzie MCP `noven_get_note_outline` (**56 narzędzi MCP**).
- **Renderowanie `.nvt` SVG/Lucide & Autozapis Checklists w `TaskModal` (`#43`, `#44`):**
  - Rozszerzono `crates/noven-nvt-core/src/renderer.rs` o bezpieczne renderowanie SVG/Lucide oraz dodano autozapis list kontrolnych (`checklistAutosave.ts`) w `TaskModal.tsx`.
- **Time-Blocking & Deep-Work Windows (`#45`):**
  - Dodano planowanie bloków czasu i okien głębokiej pracy (`time_blocking.rs`, `TimeBlockingCard.tsx`, `timeBlocking.ts`) w *Kokpicie Dnia* wraz z testami jednostkowymi.
- **Sprint 3 Autonomous Release (`#46`):**
  - Zmergowano gałęzie Team 1 i Team 2, podbito wersję monorepo do `0.9.7` (`v0.9.7-beta.1`) i zaktualizowano opis wydania w `.github/workflows/release.yml`.

### Podgląd wizualny (Screenshoty)
Galeria zrzutów ekranu (`1440×900`, dane demo bez danych wrażliwych) znajduje się w [`docs/screenshots/v0.9.7/`](docs/screenshots/v0.9.7/README.md):

- **Kokpit Dnia — Poranny Briefing AI (offline) & Time-Blocking / GCal:**
  ![Kokpit Dnia v0.9.7-beta.1](docs/screenshots/v0.9.7/01-cockpit-briefing-timeblocking.png)
- **Tablica Kanban — filtr źródła AI/MCP, badge'e agentów i paski postępu checklisty:**
  ![Kanban v0.9.7-beta.1](docs/screenshots/v0.9.7/02-kanban-relations-ai-filter.png)
- **Edytor `.nvt` — `ModuleHeader` (ikony Lucide), bloki `decision{}` i `proposal{}`:**
  ![Edytor NVT v0.9.7-beta.1](docs/screenshots/v0.9.7/03-notes-nvt-decisions-lucide.png)
- **Noven IDE (Preview) — Catalyst Welcome & Tier-1 Language Packs:**
  ![Noven IDE Catalyst](docs/screenshots/v0.9.7/04-ide-catalyst-tier1.png)
- **Noven IDE (Preview) — Full Workspace, Context HUD & ProblemsPanel:**
  ![Noven IDE Full Workspace](docs/screenshots/v0.9.7/05-ide-full-workspace-hud-problems.png)
- **Noven IDE (Preview) — Marketplace & deklaratywny import `.vsix`:**
  ![Noven IDE Marketplace](docs/screenshots/v0.9.7/06-ide-marketplace-sandbox.png)

---

## [0.9.6-beta.1] — 2026-12-23 (Sprint 2 Pre-Release — Noven IDE DAP & Tier-1 Packs, Task Relations, Active AI Context & Morning Briefing)

### Dodano
- **Noven IDE DAP Bridge & Tier-1 Language Packs (`#32`, `#33`):**
  - Dodano most debugowania **DAP (`apps/noven-ide/src-tauri/src/dap.rs`)**, panel **Debug (`DebugPanel.tsx`)** oraz obsługę breakpointów i debugowania inline w `@noven/editor` (`debug.ts`).
  - Rozbudowano detekcję i obsługę **Tier-1 toolchains (`toolchains.rs`)** w *Catalyst Welcome* i `FullWorkspaceShell` wraz z testami jednostkowymi.
- **Relacje Zadań & Active AI Context (`#34`, `#35`):**
  - Wprowadzono relacje między zadaniami w SQLite (`task_relations.rs`), API serwera, komendach Tauri oraz UI (`TaskModal`, `TaskCard`, `KanbanBoard`) wraz z narzędziem MCP `noven_manage_task_relations`.
  - Dodano **Active Context (`context.rs`, `activeContextService.ts`)** śledzący bieżący kontekst pracy użytkownika w aplikacji oraz narzędzie MCP `noven_get_active_context` (**55 narzędzi MCP**).
- **Poranny Briefing & Dyrektywy `.nvt` (`#36`):**
  - Dodano kartę **Morning Briefing (`MorningBriefingCard.tsx`, `morningBriefing.ts`)** w *Kokpicie Dnia* oraz rozszerzono `noven-nvt-core` (`lexer.rs`, `options.rs`, `renderer.rs`) o nowe dyrektywy i renderowanie.
- **Sprint 2 Autonomous Release (`#37`):**
  - Zmergowano gałęzie Team 1 i Team 2, podbito wersję monorepo do `0.9.6` (`v0.9.6-beta.1`) i zaktualizowano opis wydania w `.github/workflows/release.yml`.

---

## [0.9.5-beta.1] — 2026-12-21 (Sprint 1 Pre-Release — Noven IDE Phase 1 & LSP Foundation, MCP Batch/Context, Interactive NVT & LeSS Pipeline)

### Dodano
- **Noven IDE Phase 1 & Fundament LSP Phase 2 (`#25`, `#26`):**
  - Utwardzono most `App ↔ IDE` (`bridge.rs`, `ro_db.rs`, `cli.rs`, `TerminalPanel`, `FullWorkspaceShell`): idempotentne powtórki Outbox, bezpieczna rotacja uchwytów RO SQLite (`.bak` fallback), obsługa konfliktów `409` oraz izolacja testów integracyjnych.
  - Dodano fundament **LSP (`apps/noven-ide/src-tauri/src/lsp.rs`)**, panel **Problems (`ProblemsPanel.tsx`)** oraz diagnostykę inline w `@noven/editor` (`diagnostics.ts`) z dekodowaniem `Content-Length` i reconnect backoff.
- **MCP Server v2.2 (53 narzędzia) & REST API (`#27`):**
  - Dodano `noven_get_project_context` (kompaktowy kontekst projektu dla agentów AI) oraz `noven_batch_tasks` (operacje zbiorcze na zadaniach) w `mcp-server/` i `apps/noven-app/src-tauri/src/api_server/`.
- **Interaktywne Widgety `.nvt` & UI Kanban/Notatki (`#28`, `#29`):**
  - Rozszerzono `noven-nvt-core` i `nvt_parser.rs` o interaktywne akcje widgetów `.nvt` oraz dodano wizualny diff linii (`lineDiff.ts`) w banerze zewnętrznych zmian `NoteSplitView` i szybkie filtry tablicy Kanban (`taskFilters.ts`).
- **LeSS Multi-Agent Pipeline & CI Hardening (`#23`, `#24`, `#30`, `#31`):**
  - Usunięto wyciek dziedziczonych zmiennych `GIT_*` w `fs_git.rs` (`run_git_command`) oraz `scripts/verify-and-push.mjs`, eliminując ryzyko mutacji `.git/config` podczas testów uruchamianych z hooków Git.

---

## [0.9.4-beta-0.5] — 2026-12-13 (Pre-Release Milestone — Monorepo, Agentic Productivity & Fundament Noven IDE)

> **Status kamienia milowego:** Wersja kodowa / dokumentacyjna przed publikacją kolejnego publicznego GitHub Release — celem jest domknięcie fundamentów monorepo i ergonomii wieloagentowej przed ukończeniem wstępnego **Noven IDE (`@noven/ide`)**.

### Dodano
- **Architektura Monorepo i współdzielone moduły (`package.json`, `Cargo.toml`, `apps/*`, `packages/*`, `crates/*`, `services/*`):**
  - Wydzielono główną aplikację desktopową do `apps/noven-app` (`@noven/app`) oraz dodano wstępny szkielet **`Noven IDE`** (`apps/noven-ide`, `@noven/ide` `v0.1.0` z widokami *Catalyst Welcome* i `LiteWorkspaceShell`).
  - Wydzielono współdzielone crate'y Rusta: `crates/noven-core` (kontrakty, ustawienia, ścieżki, blokady wieloagentowe, outbox, read-only SQLite) oraz `crates/noven-nvt-core` (parser, lexer i renderer NovumText `.nvt`).
  - Wydzielono współdzielone pakiety TypeScript/SolidJS: `packages/noven-ui-tokens` (tokeny motywów, `themeManager`, walidacja `.nvtheme`) oraz `packages/noven-editor` (wspólny komponent CodeMirror 6).
  - Dodano zalążek serwisu `services/marketplace-api` (`noven-marketplace-api` `v0.1.0`) dla paczek `.nvpkg` i `.nvtheme`.
- **Ochrona granic domenowych i CI/CD (`scripts/boundary-check.mjs`, `.githooks/pre-commit`, `.github/workflows/`):**
  - Egzekwowanie macierzy własności domen monorepo (`--scope`, reguły gałęzi, locki w `~/.noven/locks/`) z pełnym zestawem testów `scripts/boundary-check.test.mjs` oraz bramką 7 etapów w `npm run verify`.
- **Aktywne widgety `.nvt` z SQLite (`crates/noven-nvt-core`, `editor.css`):**
  - Nowe dyrektywy `task_list{}` i `kanban{}` z filtrowaniem statusu/priorytetu/grupy oraz renderowaniem aktualnych kart bezpośrednio w podglądzie `.nvt`.
- **Live Synchronizacja EventBus & Ergonomia AI (`events`, `mcp-server`, `TaskCard`, `TaskModal`):**
  - Rozszerzono `EventBus` o zdarzenia `calendar-updated` i `task-deleted`, dodano odświeżanie na żywo w Kokpicie i Notatkach oraz baner bezpiecznego przeładowania w `NoteSplitView` przy edycji zewnętrznej.
  - Rozbudowano REST API (`/api/search`, filtry zadań, przyrostowe `patch` notatek) oraz serwer MCP do **51 narzędzi** (`noven_search`, `noven_patch_note`).
  - Dodano na kartach Kanban badge źródła zmiany (`AI / MCP / Novus / NVT`), szybki skok do notatki źródłowej oraz interaktywny podgląd opisu w `TaskModal`.
  - Utworzono rejestr przyszłych pomysłów [`docs/FUTURE_IDEAS.md`](docs/FUTURE_IDEAS.md) (m.in. integracja Google Calendar).

### Zmieniono i Uporządkowano
- Usunięto przestarzałe pliki startowe i tymczasowe z katalogu głównego (`tmp/`, `test.db`, `implementation_plan.md`, `PROGRESS.md`, `instrukcja.md`, `QuickStart.md`) oraz zdjęto wyjątek dla `test.db` w `.github/workflows/ci.yml`.
- Zsynchronizowano licznik narzędzi MCP (**51**) i ścieżki monorepo w `README.md`, `docs/AI_AGENTS_AND_MCP.md`, `mcp-server/README.md`, `docs/adr/README.md`, `docs/SPECIFICATION.md`, `SettingsModal.tsx` oraz skillach `.agents/skills/`.

---

## [0.9.2-beta.1] — 2026-12-04 (Open Beta — UI/UX & Ergonomia)

### Dodano
- **Adaptacyjny Plan Tygodniowy i Kalendarz (`WeeklyPlannerView`, `DailyCockpit`, `CalendarEventsView`, `ProjectCalendarView`, `calendarLayout.ts`):**
  - Regulowany zoom osi czasu (`Kompaktowy 44px`, `Standard 68px`, `Rozszerzony 104px`, `Fokus 140px` + przyciski `-`/`+`), przełącznik zakresu dni (**1 dzień / 3 dni / Pn–Pt / 7 dni / Kartki**) oraz klikanie nagłówka dnia otwierające widok 1-dniowy.
  - **Rozwijanie pojedynczych godzin:** kliknięcie etykiety godziny (`.timetable-time-label`) rozszerza wybrany wiersz godziny z podziałką co `15 min`, ułatwiając odczyt nakładających się zdarzeń i precyzyjne dodawanie wydarzeń co `15/30 min`.
  - Bezpośrednia manipulacja: przeciąganie (D&D) i zmiana czasu trwania (resize) wydarzeń na siatce, upuszczanie zadań na konkretną godzinę (*time-blocking*), autoprzesuwanie do bieżącej godziny oraz wskaźnik `HH:MM`.
  - Persystencja preferencji widoków w `localStorage`, spójne filtry (projekt, typy wydarzeń, ukończone, deadline'y), zwijane sekcje `upcoming_events` i `urgent_tasks` w *Mój Dzień*, a także zadania oraz przełącznik **Kropki / Etykiety** w kalendarzu miesięcznym.
- **Nowoczesne Grafy Wiedzy (`GraphCanvas`, `GraphControls`, `GraphView`, `MiniGraphWidget`):**
  - Prawy szklany **Inspektor Węzła** (pojedyncze kliknięcie = podgląd metadanych i sąsiadów, dwuklik = otwarcie notatki), podświetlanie sąsiedztwa 1-hop, przypinanie węzłów (`fx`/`fy`), dolny pasek kamery (*Zoom-to-Fit*, `-`/`+`, `%`, *Pauza fizyki*), skróty klawiszowe i skok wyszukiwania (`Enter`).
  - Nowe filtry (nagłówki, węzły izolowane, głębokość 1/2-hop, projekty), siatka tła, krzywe łuki dla linków dwukierunkowych, groty kierunkowe, przezroczystość zależna od `last_modified` oraz etykiety bez kolizji.
- **Edytor Notatek `.nvt` — Narzędzia Power-User (`NoteSplitView`, `NotesDashboard`, `editorUtils.ts`):**
  - Zwijany panel drzewa folderów (`Ctrl+\`), **Tryb Skupienia (Zen)**, zapamiętywane proporcje podziału i tryb widoku, pogrupowany kompaktowy pasek narzędzi oraz realny pomiar czasu parsowania (`ms`).
  - Wewnętrzny stos **Undo/Redo (`Ctrl+Z` / `Ctrl+Y`)**, pasek **Szukaj/Zamień (`Ctrl+F` / `Ctrl+H`)**, opcjonalny **Scroll Sync**, zachowanie stanu otwartych bloków `<details>` oraz zwijany panel **Backlinków (odwołań przychodzących)**.
- **Ujednolicenie Design Systemu i Ergonomia Globalna (`global.css`, `themeManager.ts`, `CommandPalette`, `toastStore`, `bentoStore`, `Sidebar`):**
  - Kompletne tokeny motywów `Dark`, `Light` i `Midnight` dla wszystkich modułów, ujednolicona paleta priorytetów (`--prio-*`), aktywne ustawienia `font_size_base`, `animations_enabled`, `start_with_last_project`, `kanban.card_size` i `kanban.show_description`.
  - Globalne wyszukiwanie zadań i notatek w `CommandPalette` z nagłówkami grup i otwieraniem `TaskModal`, akcje systemowe, toasty z przyciskiem **„Cofnij”**, globalny przycisk `+ Atom` w Sidebarze oraz responsywny domyślny układ Bento pod okno `1200×800`.

### Naprawiono
- **Krytyczny błąd tasków w Widoku Tygodniowym i Mini-Kanbanie:** oddzielono dedykowany checkbox ukończenia od kliknięcia karty zadania (które teraz otwiera `TaskModal` zamiast przypadkowo kończyć zadanie) oraz dodano 2-liniowe zawijanie i rozwijaną sekcję *Zadania dnia* + przycisk `+ Zadanie` na wybrany dzień.
- **Wydajność i motywy `GraphCanvas`:** wyeliminowano skanowanie `O(E × N)` w pętli `draw()`, wdrożono renderowanie *on-demand* (zatrzymanie RAF w bezruchu), dodano `ResizeObserver` (HiDPI) oraz dynamiczny odczyt kolorów motywu.
- **Bezpieczeństwo danych i układ Edytora `.nvt`:** zamieniono `calc(100% - 95px)` na `flex: 1; min-height: 0;`, usunięto migotanie drzewa po autozapisie, zabezpieczono klikanie checkboxów w podglądzie przed nadpisaniem niezapisanych zmian, naprawiono Outline dla `@id{...}` oraz ujednolicono wszystkie modale notatek (`ChartBuilderModal`, `CustomBoxModal`, `InsertImageModal`, `CustomSlashCommandsModal`, `NvtGuideModal`).
- **Kaskada CSS & Integracja GitHub:** usunięto nadpisywanie `forms.css` przez `modal.css`, naprawiono przycisk **Zmień token** i wyłączanie auto-logowania `gh` CLI w `GitHubProjectModal`, a także wydzielono `mcp-server/schema.js` naprawiając import w Vitest/Vite 8.

### Podgląd wizualny (Screenshoty)
Pełna galeria zrzutów ekranu (`1440×900`, bez danych wrażliwych) znajduje się w [`docs/screenshots/v0.9.2/`](docs/screenshots/v0.9.2/README.md):

- **Adaptacyjny Plan Tygodniowy z rozwijaniem godzin (15 min) i czytelnymi zadaniami dnia:**  
  ![Plan Tygodniowy Noven v0.9.2-beta.1](docs/screenshots/v0.9.2/01-weekly-planner-hour-zoom.png)
- **Nowoczesny Graf Wiedzy z Inspektorem Węzła i podświetlaniem 1-hop:**  
  ![Graf Wiedzy Noven v0.9.2-beta.1](docs/screenshots/v0.9.2/02-graph-modern-inspector.png)
- **Edytor Notatek `.nvt` z pogrupowanym paskiem narzędzi, podglądem na żywo i Backlinkami:**  
  ![Edytor Notatek Noven v0.9.2-beta.1](docs/screenshots/v0.9.2/03-notes-editor-zen-backlinks.png)
- **Tablica Kanban w ujednoliconym motywie `Noven Light`:**  
  ![Kanban Noven Light v0.9.2-beta.1](docs/screenshots/v0.9.2/06-kanban-light-theme.png)

---

## [0.9.0-beta.1] — 2026-11-21 (Open Beta)

### Dodano
- **CI/CD & Standard Pracy Inżynierskiej (`.github/workflows/`, `scripts/`, `.agents/skills/noven-engineering-workflow/`):**
  - Równoległy pipeline GitHub Actions (`frontend-quality`, `rust-quality`, `hygiene-and-policy`, `auto-pr-on-green`) oraz bramka pre-release w `release.yml` z sumami kontrolnymi SHA-256.
  - Lokalny runner bramek jakości z auto-pushem po 100% sukcesie (`npm run push` / `scripts/verify-and-push.ps1`) oraz hook `.githooks/pre-push`.
  - Skill `noven-engineering-workflow` egzekwujący tworzenie Sprintu → GitHub Issues → tablicy GitHub Projects v2 przed implementacją, podział branchy na kategorie (`ui/`, `backend/`, `nvt/`, `sync/`, `mcp/`, `ci/`, `docs/`) i atomową segregację commitów.
- **Noven Lite & Integracja Systemowa Windows (`NovenLiteModal`, `tauri.conf.json`, `note_commands.rs`):**
  - Rejestracja powiązań plików `.nvt`, `.md`, `.markdown`, `.txt` oraz `.json` (*„Otwórz za pomocą → Noven”*).
  - Przełącznik formatów, walidacja/formatowanie JSON i bezpośredni zapis na dysk (`Ctrl+S`).
- **GitHub Issues & Projects v2 (`github/`, `docs/GITHUB_INTEGRATION.md`):**
  - Dwukierunkowa synchronizacja kolumn Status na tablicach **GitHub Projects v2**, zachowywanie własnych etykiet repozytorium przy PUSH oraz jawna diagnostyka uprawnień tokena (`gh auth refresh -s project` / PAT).

### Naprawiono
- **NovumText Parser & Mermaid (`src-tauri/src/nvt_parser/`, `mermaidRenderer.ts`):**
  - Scalanie sąsiednich tokenów inline do pojedynczego akapitu `<p>` zamiast rozbijania tekstu na osobne linie.
  - Wsparcie dyrektywy `font_base{15}` oraz mieszanych list z checkboxami (`- +[x]`, `- [x]`).
  - Normalizacja skalowania wysokich diagramów Mermaid (`flowchart TD`) z zachowaniem proporcji `viewBox`.
- **Clippy Strict Mode:** Wyczyszczono wszystkie ostrzeżenia `cargo clippy --all-targets -- -D warnings`.

### Podgląd wizualny (Screenshoty)
> Zrzuty ekranu dla kolejnych wydań trafiają do osobnych podkatalogów `docs/screenshots/<wersja>/` (np. `![Adaptacyjny Plan Tygodniowy](docs/screenshots/v0.9.2/01-weekly-planner-hour-zoom.png)`). Pełny indeks zrzutów znajduje się w [`docs/screenshots/README.md`](docs/screenshots/README.md).

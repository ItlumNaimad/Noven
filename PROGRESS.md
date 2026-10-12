# Noven - Dziennik Postępów (Progress Log)

Ten plik służy do śledzenia statusu implementacji projektu Noven i ułatwia wdrażanie się w bieżące prace.

---

## 🚀 Pożyteczne komendy

Aby uruchomić aplikację w trybie deweloperskim, upewnij się, że masz zainstalowany Node.js oraz zintegrowane środowisko dla języka Rust (oraz że `cargo` jest dostępne w zmiennej środowiskowej PATH).

| Czynność | Komenda / Skrót | Opis |
| :--- | :--- | :--- |
| **Instalacja zależności** | `npm install` | Pobiera i instaluje wszystkie paczki dla Frontendu (SolidJS) oraz Tauri CLI. |
| **Start trybu Dev (Tauri + Vite)** | `npm run tauri dev` | Kompiluje backend w Rust, uruchamia Vite na porcie 5173 i otwiera okno desktopowe aplikacji. Obserwuje zmiany w plikach i robi hot-reload. |
| **Kompilacja Frontend (Vite)** | `npm run dev` | Uruchamia sam frontend w przeglądarce pod adresem http://localhost:5173 (bez dostępu do natywnego API Rusta, przydatne do testowania UI). |
| **Budowa na produkcję** | `npm run tauri build` | Buduje finalną, zoptymalizowaną wersję aplikacji (`.exe` na Windowsie, `.dmg` na macOS). |
| **Formatowanie kodu Rust** | `cargo fmt` (w `src-tauri`) | Formatuje kod backendu w języku Rust. |
| **Analiza statyczna Rust** | `cargo clippy` (w `src-tauri`) | Linter dla Rusta, pomaga wyłapać błędy i antywzorce. |

---

## 📊 Status Implementacji (Zgodnie z Planem)

Obecnie znajdujemy się po zakończeniu **Fazy 1** oraz u progu **Fazy 2**. Aplikacja ma już gotowy szkielet, komunikację IPC i przygotowaną relacyjną bazę danych, gotową na dane z Kanbanu i Notatek.

### Faza 1: Fundament (Zakończona ✅)
- [x] Inicjalizacja Vite + SolidJS (w TypeScript).
- [x] Konfiguracja Tauri 2.
- [x] Utworzenie globalnego systemu powiązań styli (Vanilla CSS, nawiązujące do makiet UI z Google Stitch).
- [x] Szkielet aplikacji (AppShell, Sidebar, MainArea, HomeScreen).
- [x] Baza Danych: Stworzenie i uruchomienie instancji bazy SQLite w lokalizacji aplikacji (`dirs::data_dir`).
- [x] **Poprawka P3 (SQLite Pool)**: Zbudowano strukturę opartą o `Mutex<Connection>` (pojedynczy obiekt do zapisów), rezygnując z `r2d2` by uniknąć problemów.
- [x] Skrypty Migracyjne w Rust (Inicjalizacja 8 tabel w tym `projects`, `kanban_columns`, `tasks` itp).
- [x] **Poprawka P4 (Source)**: Dodane śledzenie autora zmian do definicji bazy zadań.
- [x] Połączenie komend z GUI (np. tworzenie projektu w Rust za pomocą UI w Solid).

### Faza 2: System Kanban (Zakończona ✅)
- [x] Stworzenie struktury tablic Kanban (Board, Kolumny, Karty).
- [x] Implementacja Drag & Drop dla zadań.
- [x] Integracja bazy (CRUD dla zadań, modyfikacje kolumn).
- [x] Okno dialogowe i edycja szczegółowych właściwości dla Tasków (Task Modal).
- [x] Powiązanie z grupami/systemami filtrującymi (Context Panel).

### Faza 3: Wykresy i Sprinty (Zakończona ✅)
- [x] Backendowe wyliczanie wykresu wypalenia zadań **Sprint Burndown** (`get_burndown_data` w `stats.rs`) z linią idealną i remaining.
- [x] Rozszerzenie agregacji ukończonych zadań `get_daily_completed` o dynamiczne filtrowanie po grupach zadań (`group_slug`).
- [x] Komendy zarządzania przypisywaniem zadań do sprintów (`assign_task_to_sprint`, `get_sprint_tasks`).
- [x] Automatyczne wyliczanie wskaźnika Velocity przy zamykaniu sprintu.
- [x] Komponent `SprintBurndown.tsx` w Chart.js z przerywaną linią trendu i wygładzonym obszarem zadań.
- [x] Interaktywny pasek filtrów `ChartControls.tsx` (zakres 7, 14, 30 dni + selektor grup z SQLite).
- [x] Dashboard analityczny `ChartDashboard.tsx` w siatce 2x2 z 4 kartami wykresów.
- [x] Dynamiczny licznik `SprintTimer.tsx` odliczający czas rzeczywisty z czyszczeniem w `onCleanup`.
- [x] Widok aktywnego sprintu `SprintView.tsx` z timerem, burndownem, paskiem postępu i listą zadań.
- [x] Planer sprintów `SprintPlanner.tsx` (kolejka, startowanie, przypisywanie zadań z Backlogu).
- [x] Historia zamkniętych iteracji `SprintHistory.tsx` z rejestrem osiągniętego Velocity.
- [x] Dolny pasek stanu `StatusBar.tsx` w `AppShell.tsx` z podglądem bazy i aktywnego sprintu.
- [x] Testy jednostkowe wyliczania danych Burndown w Rust (`db::stats::tests::test_burndown_data_calculation`).

### Faza 4: Notatki i Parser NovumText (Zakończona ✅)
- [x] Nowy lekser i parser NVT z obsługą ucieczek `\`, nagłówków z `@id{}`, bloków kodu i bloków surowych `raw{s}`.
- [x] Zaawansowany parser tabel `table_parser.rs` z obsługą scalania kolumn `|>` (`colspan`) i wierszy `v` / `|^` (`rowspan`).
- [x] Callout boxes (`note`, `warn`, `error`, `tip`, `box`).
- [x] **Rozwiązanie problemu P13 (Dual-write)**:
  - Automatyczne tworzenie zadań w SQLite z adnotacji `@task{...}` w notatce wraz z auto-przypisaniem ID.
  - Przeniesienie zadania na Kanbanie automatycznie aktualizuje stan checkboxa `+[]` ↔ `+[x]` w powiązanej notatce.
  - Interaktywne kliknięcie checkboxa w podglądzie notatki modyfikuje status w SQLite i odświeża Kanban.
- [x] Pasek narzędzi formatowania w `NoteSplitView.tsx` oraz arkusz stylów `src/styles/editor.css`.
- [x] Utworzenie referencyjnego dokumentu demonstracyjnego `demo_showcase.nvt` pokrywającego pełną specyfikację składni NVT.
- [x] Interaktywne okienko pomocnicze ze słowniczkiem składni NovumText `NvtCheatSheetModal.tsx` ze wstawianiem snippetów.
- [x] Zestaw testów jednostkowych i integracyjnych parsera Rust (`cargo test nvt_parser`).

### Faza 5: Graf Powiązań (Zakończona ✅)
- [x] Moduł backendowy `src-tauri/src/db/graph.rs` z atomizacją notatek i nagłówków do węzłów oraz powiązań `p{slug}` do krawędzi.
- [x] Komendy Tauri `get_project_graph` i `get_global_graph` w `graph_commands.rs`.
- [x] Test jednostkowy ekstrakcji i łączenia grafu wiedzy `test_graph_extraction`.
- [x] Integracja silnika fizyki `d3-force` z wydajnym renderowaniem na HTML5 Canvas (`GraphCanvas.tsx`) przy 60 FPS.
- [x] Hierarchia wizualna węzłów i krawędzi (rozmiary wg heading level, obwódki rootów, linie point/embed/reference).
- [x] Płynny Zoom & Pan kamery, przeciąganie węzłów (drag & drop) oraz hit-testing pod kursorem myszy (hover tooltip).
- [x] Panel kontrolny grafu `GraphControls.tsx` z wyszukiwarką w czasie rzeczywistym, suwakami sił i resetem widoku.
- [x] Integracja nowej zakładki "Graf Wiedzy" w menu projektu (`TabBar.tsx`, `AppShell.tsx`) z kliknięciem otwierającym notatkę.
- [x] Interaktywny Globalny Graf powiązań na ekranie głównym (`HomeScreen.tsx`) łączący wszystkie projekty.

### Faza 6: Polish i UX (Zakończona ✅)
- [x] Backendowe zarządzanie konfiguracją `settings.rs` z persystencją w `settings.json` w katalogu danych Noven (`dirs::data_dir`).
- [x] Komendy Tauri IPC: `get_app_settings`, `save_app_settings`, `reset_app_settings` z testami jednostkowymi.
- [x] Elastyczny system motywów `themeManager.ts` w czystym Vanilla CSS z obsługą:
  - **Noven Dark** (domyślny ciemny z eleganckim indygo)
  - **Noven Light** (jasny, nowoczesny z miękkimi cieniami)
  - **Noven Midnight** (głęboka czerń OLED)
  - Palety kolorów akcentu: Indygo, Szmaragd, Bursztyn, Róża, Lazurowy, Fiolet.
- [x] Rozbudowa `global.css` o pełny zestaw tokenów projektowych (cienie, zaokrąglenia, przejścia, kolory statusów).
- [x] Reaktywny system powiadomień Toast `toastStore.ts` i `ToastContainer.tsx` w prawym dolnym rogu.
- [x] Interaktywna paleta komend **Command Palette (`Ctrl+K`)** (`CommandPalette.tsx`) z fuzzy searchem po komendach, projektach, zadaniach i notatkach wraz z pełną obsługą klawiatury (strzałki, Enter, Esc).
- [x] Dwukolumnowe okno modalne Ustawień **`SettingsModal.tsx`** z zakładkami: Ogólne, Wygląd i Motyw, Edytor Notatek NVT, Tablica Kanban, Skróty klawiszowe, O programie.
- [x] Szybkie dodawanie zadań z dowolnego miejsca w aplikacji **`QuickTaskModal.tsx` (`Ctrl+Shift+N`)**.
- [x] Obsługa globalnych skrótów klawiszowych w `AppShell.tsx` (`Ctrl+K`, `Ctrl+,`, `Ctrl+N`, `Ctrl+Shift+N`, `Alt+1..5`).

### Faza 7: CLI API, Integracja LLM & Serwer MCP (Zakończona ✅)
- [x] **Lokalny serwer API (Axum)**: Uruchamiany automatycznie w tle aplikacji (`api_server/`), wystawiający REST API dla zewnętrznych narzędzi CLI i Agentów AI zgodnie ze specyfikacją `AGENTS.md`.
- [x] **Autoryzacja i Discovery**: Zapisywanie tokenu sesyjnego do `.api_token` oraz dynamicznego portu do `.api_port` w katalogu `%APPDATA%/noven`.
- [x] **Endpointy REST**: CRUD dla projektów, zadań, notatek, przesuwania kart kanban, pobierania grafu oraz parsowania NovumText.
- [x] **Uniwersalny klient LLM w Rust**: Moduł `src-tauri/src/ai/` wspierający lokalne modele (Ollama na `localhost:11434`, LM Studio) oraz chmurowe (OpenAI, DeepSeek, OpenRouter, Groq).
- [x] **Nowe komendy Tauri**: `ai_test_connection`, `ai_generate_subtasks`, `ai_extract_tasks_from_note`.
- [x] **Konfiguracja AI w UI**: Nowa zakładka *🤖 AI & Integracje* w `SettingsModal.tsx` z testem połączenia na żywo i wyborem providera.
- [x] **Asystent podzadań w Kanbanie**: Przycisk *🤖 Rozbij na podzadania (AI)* w oknie edycji zadania `TaskModal.tsx`, automatycznie generujący listę kontrolną w opisie.
- [x] **Serwer MCP dla Antigravity & Cursor**: Dedykowany serwer `mcp-server/index.js` implementujący protokół JSON-RPC 2.0 stdio z 11 narzędziami inspekcji i manipulacji danymi Noven.
- [x] **Dokumentacja**: Rozbudowa `QuickStart.md` o instrukcje połączenia z serwerem API, konfigurację modeli LLM oraz podpięcie serwera MCP.

### Faza 8: Pakiet 11 Usprawnień z instrukcja.md (Zakończona ✅)
- [x] **1. Kanban Drag & Drop**: Przeciąganie zadań myszą między kolumnami Kanban (`KanbanBoard.tsx`, `KanbanColumn.tsx`, `kanban.css`) z natychmiastowym przeliczaniem `sort_order` i synchronizacją bazy SQLite.
- [x] **2. Krótkie 4-znakowe ID zadań**:
  - Kolumna `short_id` w tabeli `tasks` (np. `[8b35]`).
  - Wyświetlanie czytelnych identyfikatorów na kartach Kanban i w oknie zadania z przyciskiem szybkiego kopiowania.
  - Obsługa w NVT składni `@task{8b35}` oraz `@task{id=8b35}` z automatyczną synchronizacją dwukierunkową.
- [x] **3. Custom Boxy z emoji i kolorami czcionki**:
  - Rozszerzenie parsowania bloków `custom_box` o parametry `emoji="..."` oraz `font_color="..."`.
  - Nowe okno dialogowe wyboru i generowania boxów `CustomBoxModal.tsx` podpięte pod toolbar edytora NVT.
- [x] **4. Linia pionowa w NovumText**:
  - Dodanie składni `|||` oraz `vline{height, color, margin, style, align}` w lekserze, parserze i rendererze HTML NVT.
  - Integracja przycisku wstawiania pionowej linii w toolbarze edytora notatek.
- [x] **5. Zarządzanie Zespołem (Team Management)**:
  - Tabela `team_members` w SQLite z migracją nr 5 (imię, rola, email, kolor/url awatara).
  - Backendowe komendy CRUD (`team_commands.rs`) i globalny sklep `teamStore.ts`.
  - Nowe okno dialogowe `TeamModal.tsx` dostępne ze stopki paska bocznego (`Sidebar.tsx`).
  - Przypisywanie członków zespołu do zadań (`TaskModal.tsx`), miniatury awatarów na kartach Kanban oraz widget obciążenia pracą `MemberWorkloadWidget.tsx`.
- [x] **6. Zdjęcia i Okładki Projektów**:
  - Pole `cover_image` w tabeli `projects` z migracją nr 5.
  - Wybór gradientów presetowych, wklejanie URL lub wgrywanie plików w `CreateProjectModal.tsx` i `EditProjectModal.tsx`.
  - Wizualne banery okładek na kafelkach ekranu głównego `HomeScreen.tsx` oraz w wysuwanym panelu kontekstowym `ProjectContextPanel.tsx`.
- [x] **7. Globalna Tabela Wszystkich Zadań**:
  - Komponent `TaskTableView.tsx` w zakładce *📋 Tabela* w menu projektu.
  - Wielopoziomowy pasek filtrów: projekt, status kolumny, priorytet, przypisany członek zespołu oraz wyszukiwarka tekstowa.
  - Sortowanie kolumn, eksport widoku do pliku CSV oraz szybkie akcje (oznaczanie jako ukończone, edycja).
- [x] **8. Terminarz i Oś Czasu (Timeline)**:
  - Komponent `TimelineView.tsx` w zakładce *📅 Terminarz*.
  - Wykres Gantta / kalendarza z wyróżnieniem dnia dzisiejszego, dynamicznymi paskami długości zadań oraz selektorem przypisywania dat dla zadań z backlogu.
  - Pełne multi-filtrowanie po projektach, statusach, priorytetach i członkach zespołu.
- [x] **9. Płynny Widget Czasomierza Sprintu z Oknem Zewnętrznym**:
  - Czasomierz sprintu z możliwością odczepienia na pulpit (`⧉ Na pulpit`) jako bezramkowe, półprzezroczyste okno systemowe typu always-on-top (`DetachedTimerWindow.tsx`).
  - Backendowa obsługa komend okien `timer_commands.rs` przez `WebviewWindowBuilder`.
- [x] **10. Widget Focus / Pomodoro**:
  - Wbudowany czasomierz Pomodoro z wyborem konkretnego zadania do skupienia.
  - Pływający widget narożny `InAppTimerWidget.tsx` oraz dedykowane okno desktopowe na pulpit.
- [x] **11. Dedykowana zakładka i agent "Novus AI"**:
  - Zakładka *🤖 Novus AI* w menu głównym projektu (`TabBar.tsx`) oraz globalny panel z paska bocznego (`Sidebar.tsx`) i skrótu `Ctrl+Shift+A`.
  - Backendowy moduł `novus.rs` analizujący wszystkie projekty, diagnozujący blokery, krytyczne zadania i opóźnienia.
  - Wyszukiwarka rozwiązań (Atomy Rozwiązań z Bazy Wiedzy) przeszukująca bazę wiedzy ze wszystkich notatek w projektach.
  - Wdrożenie 5 unikalnych filarów produktu:
    - ⚡ **Katalizator** — kickoff i init nowych projektów
    - 💎 **Krystalizacja** — dekompozycja pomysłów i notatki aktywne .nvt
    - 🌈 **Pryzmat** — overview postępów, analityka i burndown
    - ✨ **Iskra** — sprinty, iteracje i skupienie
    - ⚛️ **Atom** — pojedyncze zadanie oraz wyekstrahowane rozwiązanie z bazy wiedzy
  - Integracja z modelami LLM (np. LM Studio / OpenAI) z bezbłędnym trybem awaryjnym (heurystycznym) przy braku zewnętrznego połączenia oraz swobodnym, partnerskim tonem wypowiedzi.
  - Komponent `NovusDashboard.tsx` ze strumieniem czatu, kafelkami blokerów i odnalezionych Atomów Rozwiązań oraz szybkimi promptami analitycznymi.

---

## 🛠 Podjęte Decyzje Architektoniczne
* Zrezygnowano z bibliotek CSS takich jak Tailwind na rzecz precyzyjnie kontrolowanego **Vanilla CSS** zgodnie z instrukcjami systemowymi oraz nowym standardem dla tej aplikacji.
* Pliki CSS zostały zorganizowane w `src/styles` w ujęciu modułowym (np. `global.css`, `layout.css`, `sidebar.css`, `novus.css`, `table-view.css`, `timeline.css`, `timer.css`, `team.css`).
* Typy używane w bazie danych posiadają ścisłe odwzorowanie na warstwę Frontendu. Wprowadzono warianty enum w reprezentacji tekstowej do bazy by rozwiązać **Problem P7**.

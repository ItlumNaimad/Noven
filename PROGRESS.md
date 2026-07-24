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

### Faza 3: Wykresy i Sprinty (Planowane 📅)
- [ ] ...

### Faza 4: Notatki i Parser NovumText (Planowane 📅)
- [ ] ...

### Faza 5: Graf Powiązań (Planowane 📅)
- [ ] ...

### Faza 6: Polish i UX (Planowane 📅)
- [ ] ...

### Faza 7: QA, Release i CLI API (Planowane 📅)
- [ ] ...

---

## 🛠 Podjęte Decyzje Architektoniczne
* Zrezygnowano z bibliotek CSS takich jak Tailwind na rzecz precyzyjnie kontrolowanego **Vanilla CSS** zgodnie z instrukcjami systemowymi oraz nowym standardem dla tej aplikacji.
* Pliki CSS zostały zorganizowane w `src/styles` w ujęciu modułowym (np. `global.css`, `layout.css`, `sidebar.css`).
* Typy używane w bazie danych posiadają ścisłe odwzorowanie na warstwę Frontendu. Wprowadzono warianty enum w reprezentacji tekstowej do bazy by rozwiązać **Problem P7**.

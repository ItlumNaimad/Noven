# Rejestr Przyszłych Pomysłów i Funkcji (Future Ideas Registry)

> **Status dokumentu:** Aktywny rejestr pomysłów (Issues & Discovery)  
> **Ostatnia aktualizacja:** 2026-12-25  
> **Powiązane zgłoszenie:** Refs #22  

Ten dokument gromadzi propozycje nowych funkcji, ulepszeń UX/UI, narzędzi AI/MCP oraz usprawnień architektury i synchronizacji odkrytych podczas rozwoju aplikacji **Noven**.

---

## Kategorie

1. **Integracje Zewnętrzne** — połączenia z usługami zewnętrznymi (kalendarze, GitHub, komunikatory, chmura).
2. **AI & MCP** — narzędzia dla agentów AI, Novus AI, ergonomia MCP, automatyzacja pracy.
3. **NovumText (.nvt)** — nowe dyrektywy, aktywne widgety, parser, renderowanie i edytor.
4. **UI/UX & Produktywność** — Kokpit Dnia, Kanban, skróty, wizualizacje, ergonomia pracy użytkownika.
5. **Architektura & Sync** — EventBus, SQLite, wydajność, bezpieczeństwo, synchronizacja wieloprocesowa i offline-first.

---

## Spis Pomysłów

| ID | Tytuł | Kategoria | Priorytet / Horyzont | Status | Źródło |
|----|-------|-----------|----------------------|--------|--------|
| `IDEA-001` | Integracja z Google Calendar (dwukierunkowa synchronizacja OAuth2 i time-blocking) | Integracje Zewnętrzne | Wysoki / Krótki–Średni | 🟡 Phase 1+2 gotowe (`v0.9.7` Time-Blocking + `v0.9.8` OAuth2 PKCE engine; wymaga własnego Google Cloud Client ID dla live sync) | `feature-scout` (wymaganie bazowe) |
| `IDEA-002` | Karta „Poranny Briefing AI” w Kokpicie Dnia | AI & MCP | Wysoki / Krótki | ✅ Wdrożone (`v0.9.6-beta.1`) | `feature-scout` |
| `IDEA-003` | Strukturalne Podzadania i Blokery (`subtasks` & zależności między zadaniami) | UI/UX & Produktywność | Wysoki / Średni | ✅ Wdrożone (`v0.9.6-beta.1`) | `feature-scout` |
| `IDEA-004` | Narzędzie MCP `noven_get_active_context` (świadomość aktualnego widoku w UI) | AI & MCP | Średni / Krótki | ✅ Wdrożone (`v0.9.6-beta.1`) | `feature-scout` |
| `IDEA-005` | Interaktywne bloki Decyzji i Propozycji AI w NovumText (`decision{}`, `proposal{}`) | NovumText (.nvt) | Średni / Średni | ✅ Wdrożone (`v0.9.6-beta.1`) | `feature-scout` |
| `IDEA-006` | Podgląd diffu i 3-way merge przy zewnętrznej edycji notatki (`NoteSplitView`) | Architektura & Sync | Wysoki / Krótki | ✅ Wdrożone (`v0.9.5-beta.1`) | `sync-worker` |
| `IDEA-007` | Źródło zmiany (`source`) w payloadach Tauri i wskaźnik aktywności AI | Architektura & Sync | Średni / Krótki | ✅ Wdrożone (`v0.9.6-beta.1`) | `sync-worker` |
| `IDEA-008` | Selektywne odświeżanie kanałowe (patch) zamiast pełnego `fetchCockpit()` | Architektura & Sync | Średni / Średni | ✅ Wdrożone (`v0.9.6-beta.1`) | `sync-worker` |
| `IDEA-009` | Mini pasek postępu checklisty bezpośrednio na karcie `TaskCard` | UI/UX & Produktywność | Średni / Krótki | ✅ Wdrożone (`v0.9.5-beta.1`) | `ui-worker` |
| `IDEA-010` | Filtrowanie tablicy Kanban według źródła (`AI / MCP / Novus / NVT / UI`) | UI/UX & Produktywność | Średni / Krótki | ✅ Wdrożone (`v0.9.5-beta.1`) | `ui-worker` |
| `IDEA-011` | Debounced auto-save checklisty w trybie Podgląd w `TaskModal` | UI/UX & Produktywność | Średni / Krótki | ✅ Wdrożone (`v0.9.7-beta.1`) | `ui-worker` |
| `IDEA-012` | Interaktywne akcje z poziomu live widgetów (`task_list{}` / `kanban{}`) | NovumText (.nvt) | Wysoki / Krótki | ✅ Wdrożone (`v0.9.5-beta.1`) | `nvt-worker` |
| `IDEA-013` | Parametry `sprint=active` i `sort` w `task_list{}` oraz `kanban{}` | NovumText (.nvt) | Średni / Krótki | ✅ Wdrożone (`v0.9.5-beta.1`) | `nvt-worker` |
| `IDEA-014` | Unikalne ID gradientów SVG w wykresach i ikony Lucide w `ModuleHeader` | NovumText (.nvt) | Niski / Krótki | ✅ Wdrożone (`v0.9.7-beta.1`) | `nvt-worker` |
| `IDEA-015` | Batch endpoint i narzędzie MCP dla zadań (`noven_batch_tasks`) | AI & MCP | Wysoki / Krótki | ✅ Wdrożone (`v0.9.5-beta.1`) | `mcp-worker` |
| `IDEA-016` | Narzędzie `noven_get_project_context` (kompaktowy snapshot startowy dla agenta) | AI & MCP | Wysoki / Krótki | ✅ Wdrożone (`v0.9.5-beta.1`) | `mcp-worker` |
| `IDEA-017` | Spis treści notatki (`noven_get_note_outline`) oraz indeks SQLite FTS5 dla `/api/search` | AI & MCP | Średni / Średni | ✅ Wdrożone (`v0.9.7-beta.1`) | `mcp-worker` |

---

## Szczegółowe Opisy Pomysłów

### IDEA-001: Integracja z Google Calendar (dwukierunkowa synchronizacja OAuth2 i time-blocking)

- **Tytuł:** Integracja z Google Calendar (dwukierunkowa synchronizacja OAuth2 i time-blocking)
- **Kategoria:** Integracje Zewnętrzne
- **Priorytet / Horyzont:** Wysoki / Krótki–Średni (następny duży milestone)
- **Źródło (kto zaproponował):** `feature-scout` (wymaganie bazowe projektu)
- **Problem / Kontekst:**  
  Noven posiada lokalną tabelę `calendar_events` w SQLite, Kokpit Dnia (`DailyCockpit`) oraz aktywne odwołania w notatkach (`@event{}`, `calendar{}`). W codziennej pracy większość spotkań, terminów i bloków czasowych użytkownika żyje jednak w Google Calendar. Brak synchronizacji zmusza do ręcznego przepisywania wydarzeń, utrudnia realną ocenę dostępnego czasu na zadania oraz powoduje konflikty między planem w Novenie a kalendarzem firmowym/prywatnym.
- **Propozycja rozwiązania:**  
  1. **Dwukierunkowa synchronizacja OAuth2 z Google Calendar API:**  
     - Przepływ OAuth2 z lokalnym callbackiem (loopback redirect) i bezpiecznym przechowywaniem tokenów (refresh token w systemowym keychainie / zaszyfrowanym configu).  
     - Inkrementalna synchronizacja z użyciem `syncToken` Google Calendar API oraz mapowanie zewnętrznego `google_event_id` i `etag` na rekordy w tabeli `calendar_events` (obsługa reguły rozstrzygania konfliktów *last-write-wins* lub wyboru wersji).  
  2. **Mapowanie na `calendar_events` i pełna widoczność w Novenie:**  
     - Zsynchronizowane wydarzenia trafiają bezpośrednio do `calendar_events` (z oznaczeniem źródła `source = 'google_calendar'`, kolorem kalendarza i linkiem do Google Meet/wydarzenia).  
     - Dzięki temu stają się natychmiast widoczne w **Kokpicie Dnia**, w widoku kalendarza oraz w aktywnych notatkach `.nvt` poprzez `@event{}` i widget `calendar{}`.  
  3. **Wykrywanie konfliktów czasowych i obliczanie realnego wolnego czasu (time-blocking):**  
     - Analiza nakładających się przedziałów czasowych między wydarzeniami z Google Calendar a zadaniami posiadającymi zaplanowane bloki lub `estimated_hours` na dany dzień.  
     - Kokpit Dnia wylicza realne „okna głębokiej pracy” (np. *„Dziś masz 3.5h wolnego czasu między spotkaniami”*) i ostrzega przed przeładowaniem dnia lub kolizją terminów.  
  4. **Przypisanie konkretnego kalendarza Google do projektu w Novenie:**  
     - W ustawieniach projektu opcja powiązania wybranego kalendarza (lub kilku kalendarzy) Google z konkretnym `project_id` (np. kalendarz „Praca” → projekt firmowy, kalendarz „Uczelnia” → projekt inżynierski), z opcją filtrowania widoczności *tylko odczyt* vs *pełny zapis*.
- **Wartość dla użytkownika:**  
  Eliminacja podwójnego wprowadzania wydarzeń, jedno wiarygodne centrum planowania dnia w Kokpicie oraz realistyczne planowanie zadań w oparciu o faktycznie dostępny czas między spotkaniami.

---

### IDEA-002: Karta „Poranny Briefing AI” w Kokpicie Dnia

- **Tytuł:** Karta „Poranny Briefing AI” w Kokpicie Dnia
- **Kategoria:** AI & MCP
- **Priorytet / Horyzont:** Wysoki / Krótki
- **Źródło (kto zaproponował):** `feature-scout`
- **Problem / Kontekst:**  
  Po otwarciu aplikacji użytkownik widzi surową listę zaległych zadań, aktywny sprint i wydarzenia dnia, ale sam musi dokonać triażu: co jest najważniejsze, co jest zagrożone opóźnieniem i od czego zacząć.
- **Propozycja rozwiązania:**  
  Dodać w `DailyCockpit` opcjonalną, zwijaną kartę **Poranny Briefing AI** (generowaną lokalnie lub przez Novus AI raz dziennie / na żądanie), która analizuje zaległe zadania, priorytety `critical`/`high`, zbliżające się `due_date`, wydarzenia z `calendar_events` oraz ostatnio edytowane notatki `.nvt`. Karta prezentuje zwięzłe 3-punktowe podsumowanie: *Top 3 priorytety na dziś*, *Ryzyka / zaległości* oraz *Proponowany plan bloków czasowych* z przyciskiem „Zastosuj fokus”.
- **Wartość dla użytkownika:**  
  Natychmiastowy start dnia bez paraliżu decyzyjnego i szybsze przejście od przeglądu do realizacji najważniejszych zadań.

---

### IDEA-003: Strukturalne Podzadania i Blokery (`subtasks` & zależności między zadaniami)

- **Tytuł:** Strukturalne Podzadania i Blokery (`subtasks` & zależności między zadaniami)
- **Kategoria:** UI/UX & Produktywność
- **Priorytet / Horyzont:** Wysoki / Średni
- **Źródło (kto zaproponował):** `feature-scout`
- **Problem / Kontekst:**  
  Obecnie większe zadania przechowują kroki pośrednie wyłącznie jako checklisty Markdown/NVT w polu `description`. Choć interaktywny podgląd w `TaskModal` ułatwia ich odhaczanie, nadal nie da się przypisać terminu, estymacji czasu czy blokady do pojedynczego kroku ani zobaczyć zależności typu „Zadanie B jest zablokowane przez Zadanie A”.
- **Propozycja rozwiązania:**  
  Wprowadzić lekką tabelę `task_relations` (`parent_id` dla podzadań oraz `blocked_by_task_id` dla blokerów) w SQLite oraz wsparcie w API/MCP. Na `TaskCard` pokazywać kompaktowy wskaźnik postępu podzadań (np. `3/5`) oraz ikonę blokady (Lucide `Lock` / `AlertTriangle`), jeśli zadanie ma otwarty bloker, bez zaśmiecania tablicy Kanban osobnymi kartami dla drobnych kroków.
- **Wartość dla użytkownika:**  
  Lepsze modelowanie złożonych zadań, przejrzysta widoczność wąskich gardeł w projekcie i precyzyjniejsze metryki postępu sprintu.

---

### IDEA-004: Narzędzie MCP `noven_get_active_context` (świadomość aktualnego widoku w UI)

- **Tytuł:** Narzędzie MCP `noven_get_active_context` (świadomość aktualnego widoku w UI)
- **Kategoria:** AI & MCP
- **Priorytet / Horyzont:** Średni / Krótki
- **Źródło (kto zaproponował):** `feature-scout`
- **Problem / Kontekst:**  
  Zewnętrzni agenci AI podłączeni przez serwer MCP (`mcp-server`) nie wiedzą, na co użytkownik aktualnie patrzy w aplikacji desktopowej (który projekt jest otwarty, która notatka `.nvt` jest otwarta w edytorze, czy użytkownik przegląda Kokpit, Kanban czy Graf). Wymaga to każdorazowego ręcznego podawania kontekstu w prompcie.
- **Propozycja rozwiązania:**  
  Dodać w backendzie Tauri lekki stan `ActiveUiContext` aktualizowany przez frontend przy zmianie widoku/projektu/notatki/zaznaczonego taska i wystawić go przez `GET /api/context/active` oraz narzędzie MCP `noven_get_active_context`. Dzięki temu polecenia typu *„rozpisz zadania z notatki, którą mam teraz otwartą”* będą działać od ręki.
- **Wartość dla użytkownika:**  
  Znacznie bardziej naturalna współpraca z asystentami AI bez kopiowania ID projektów i tytułów notatek.

---

### IDEA-005: Interaktywne bloki Decyzji i Propozycji AI w NovumText (`decision{}`, `proposal{}`)

- **Tytuł:** Interaktywne bloki Decyzji i Propozycji AI w NovumText (`decision{}`, `proposal{}`)
- **Kategoria:** NovumText (.nvt)
- **Priorytet / Horyzont:** Średni / Średni
- **Źródło (kto zaproponował):** `feature-scout`
- **Problem / Kontekst:**  
  Notatki projektowe `.nvt` często służą do projektowania architektury lub zbierania propozycji od AI, ale brakuje w nich natywnego mechanizmu akceptacji/odrzucenia propozycji (np. utworzenia paczki tasków z dokumentu lub zatwierdzenia ADR-a bezpośrednio z poziomu wyrenderowanej notatki).
- **Propozycja rozwiązania:**  
  Rozszerzyć parser/renderer `.nvt` o dyrektywy `decision{status=proposed|accepted|rejected, owner=...}` (stylizowane karty ADR z metadanymi) oraz `proposal{action=create_tasks}` renderujące przycisk „Zatwierdź i wykonaj”, który po kliknięciu wywołuje odpowiednie akcje w SQLite i aktualizuje status bloku w dokumencie.
- **Wartość dla użytkownika:**  
  Płynne przejście od burzy mózgów i propozycji AI w notatce do realnych decyzji i zadań w bazie projektu.

---

### IDEA-006: Podgląd diffu i 3-way merge przy zewnętrznej edycji notatki (`NoteSplitView`)

- **Tytuł:** Podgląd diffu i 3-way merge przy zewnętrznej edycji notatki (`NoteSplitView`)
- **Kategoria:** Architektura & Sync
- **Priorytet / Horyzont:** Wysoki / Krótki
- **Źródło (kto zaproponował):** `sync-worker`
- **Problem / Kontekst:**  
  Gdy AI lub MCP zaktualizuje aktualnie otwartą notatkę w tle, a użytkownik ma w edytorze niezapisane zmiany, obecny mechanizm oferuje jedynie binarny wybór w banerze („Przeładuj najnowszą wersję” lub „Zignoruj”), co grozi utratą jednej z wersji.
- **Propozycja rozwiązania:**  
  Dodać lekki modal z porównaniem side-by-side (wersja lokalna vs zewnętrzna) oraz akcjami „Scal sekcje” (3-way merge na bazie ostatniego zapisanego snapshotu) i „Zachowaj moją jako kopię”.
- **Wartość dla użytkownika:**  
  Zero utraconej pracy przy równoczesnym pisaniu notatki przez człowieka i modyfikowaniu jej przez agenta AI.

---

### IDEA-007: Źródło zmiany (`source`) w payloadach Tauri i wskaźnik aktywności AI

- **Tytuł:** Źródło zmiany (`source`) w payloadach Tauri i wskaźnik aktywności AI
- **Kategoria:** Architektura & Sync
- **Priorytet / Horyzont:** Średni / Krótki
- **Źródło (kto zaproponował):** `sync-worker`
- **Problem / Kontekst:**  
  Wstecznie kompatybilne eventy Tauri (`task-updated`, `note-updated`, `calendar-updated`) nie przekazują nazwy agenta (`source: mcp / freebuff / kimi`), przez co UI nie odróżnia własnego zapisu od edycji zewnętrznej bez dodatkowego odpytywania backendu.
- **Propozycja rozwiązania:**  
  Wprowadzić jeden lekki store w SolidJS subskrybujący ujednolicony kanał `noven-event` (zawierający `source` i `timestamp`), który ignoruje własne echa z `source: "ui"` oraz wyświetla dyskretny wskaźnik/toast w stylu *„AI zaktualizowało 2 zadania i wydarzenie”*.
- **Wartość dla użytkownika:**  
  Przejrzystość co i kiedy zmienił agent AI w aplikacji oraz brak zbędnych przeładowań wywołanych własnymi akcjami.

---

### IDEA-008: Selektywne odświeżanie kanałowe (patch) zamiast pełnego `fetchCockpit()`

- **Tytuł:** Selektywne odświeżanie kanałowe (patch) zamiast pełnego `fetchCockpit()`
- **Kategoria:** Architektura & Sync
- **Priorytet / Horyzont:** Średni / Średni
- **Źródło (kto zaproponował):** `sync-worker`
- **Problem / Kontekst:**  
  `DailyCockpit` przy każdym evencie `task-*` lub `calendar-updated` (nawet po debouncie 250 ms) wykonuje 4 równoległe zapytania (`getCockpitData`, `listCalendarEvents`, `getWeekSchedule`, `list_all_tasks`), co generuje zbędny narzut przy częstych operacjach AI.
- **Propozycja rozwiązania:**  
  Rozdzielić odświeżanie na osobne kanały (np. `calendar-updated` odświeża wyłącznie wydarzenia dnia i tygodnia, a `task-*` tylko zadania i podsumowanie projektów) lub przesyłać zmieniony rekord bezpośrednio w payloadzie eventu do optymistycznego patchowania stanu w SolidJS.
- **Wartość dla użytkownika:**  
  Szybszy, bardziej responsywny Kokpit Dnia i mniejsze zużycie zasobów podczas intensywnej pracy agentów AI.

---

### IDEA-009: Mini pasek postępu checklisty bezpośrednio na karcie `TaskCard`

- **Tytuł:** Mini pasek postępu checklisty bezpośrednio na karcie `TaskCard`
- **Kategoria:** UI/UX & Produktywność
- **Priorytet / Horyzont:** Średni / Krótki
- **Źródło (kto zaproponował):** `ui-worker`
- **Problem / Kontekst:**  
  Gdy zadanie ma w opisie podzadania w formie checklisty (`- [ ]` / `+[]`), ich postęp (np. `2/4`) widać dopiero po otwarciu `TaskModal`. Na samej tablicy Kanban trudno ocenić stopień ukończenia rozbitych zadań.
- **Propozycja rozwiązania:**  
  Wyświetlać w stopce `TaskCard` kompaktowy wskaźnik postępu (np. `2/4` z ikoną `CheckSquare` z Lucide oraz cienkim mini paskiem postępu), liczony bezpośrednio z opisu zadania.
- **Wartość dla użytkownika:**  
  Natychmiastowy wgląd w postęp rozbitych zadań bez konieczności przeklikiwania każdej karty na tablicy.

---

### IDEA-010: Filtrowanie tablicy Kanban według źródła (`AI / MCP / Novus / NVT / UI`)

- **Tytuł:** Filtrowanie tablicy Kanban według źródła (`AI / MCP / Novus / NVT / UI`)
- **Kategoria:** UI/UX & Produktywność
- **Priorytet / Horyzont:** Średni / Krótki
- **Źródło (kto zaproponował):** `ui-worker`
- **Problem / Kontekst:**  
  Po wprowadzeniu badge'y źródła (`task.source`) łatwo wizualnie odróżnić karty utworzone przez AI, ale przy większej tablicy Kanban brakuje szybkiego filtra pozwalającego wyświetlić np. wyłącznie zadania wygenerowane przez agentów lub wymagające przeglądu człowieka.
- **Propozycja rozwiązania:**  
  Dodać w pasku filtrów `KanbanBoard` przełącznik „Tylko AI” oraz wielokrotny filtr po `task.source` (`mcp`, `novus`, `nvt_editor`, `ui`), przyspieszający poranny triage zadań zaproponowanych przez asystentów.
- **Wartość dla użytkownika:**  
  Szybki przegląd i kontrola jakości zadań tworzonych automatycznie przez agentów AI.

---

### IDEA-011: Debounced auto-save checklisty w trybie Podgląd w `TaskModal`

- **Tytuł:** Debounced auto-save checklisty w trybie Podgląd w `TaskModal`
- **Kategoria:** UI/UX & Produktywność
- **Priorytet / Horyzont:** Średni / Krótki
- **Źródło (kto zaproponował):** `ui-worker`
- **Problem / Kontekst:**  
  Kliknięcie checkboxa w interaktywnym podglądzie `TaskModal` aktualizuje lokalny stan `description()`, ale nadal wymaga ręcznego kliknięcia „Zapisz Zmiany”, aby utrwalić postęp w SQLite.
- **Propozycja rozwiązania:**  
  Dodać opcjonalny zapis z debouncem (np. 500 ms) przy przełączaniu checkboxów w trybie Podgląd wraz z subtelnym wskaźnikiem „Zapisano”, zachowując pełną spójność z historią zmian i EventBusem.
- **Wartość dla użytkownika:**  
  Płynne, natychmiastowe odhaczanie podzadań w stylu Notion/Linear bez ryzyka utraty zmian przy zamknięciu okna.

---

### IDEA-012: Interaktywne akcje z poziomu live widgetów (`task_list{}` / `kanban{}`)

- **Tytuł:** Interaktywne akcje z poziomu live widgetów (`task_list{}` / `kanban{}`)
- **Kategoria:** NovumText (.nvt)
- **Priorytet / Horyzont:** Wysoki / Krótki
- **Źródło (kto zaproponował):** `nvt-worker`
- **Problem / Kontekst:**  
  `renderer.rs` emituje już atrybuty `data-task-id` na wierszach `.nvt-task-row` i kartach `.nvt-kanban-card`, ale `NoteSplitView.tsx` obsługuje obecnie kliknięcia wyłącznie dla `.nvt-checkbox`. Z poziomu wyrenderowanego dokumentu nie da się otworzyć zadania ani odhaczyć go bezpośrednio na liście.
- **Propozycja rozwiązania:**  
  Dodać delegację zdarzeń w podglądzie NVT: kliknięcie karty lub wiersza z `data-task-id` otwiera `TaskModal`, a kliknięcie `.nvt-task-check` wewnątrz `task_list{}` przełącza status ukończenia zadania bezpośrednio w SQLite i odświeża widok.
- **Wartość dla użytkownika:**  
  Notatki `.nvt` stają się w pełni interaktywnym pulpitem roboczym, a nie tylko podglądem danych.

---

### IDEA-013: Parametry `sprint=active` i `sort` w `task_list{}` oraz `kanban{}`

- **Tytuł:** Parametry `sprint=active` i `sort` w `task_list{}` oraz `kanban{}`
- **Kategoria:** NovumText (.nvt)
- **Priorytet / Horyzont:** Średni / Krótki
- **Źródło (kto zaproponował):** `nvt-worker`
- **Problem / Kontekst:**  
  `render_progress_bar_with_db` obsługuje już `sprint=active`, natomiast widgety `task_list{}` i `kanban{}` filtrują na razie tylko po `filter`, `priority` i `group`.
- **Propozycja rozwiązania:**  
  Dodać parametry `sprint=active|<id>` oraz `sort=priority|due_date|created` do `task_list{}` i `kanban{}` w `renderer.rs`, aby notatki z planowania i retrospektyw sprintów dynamicznie śledziły bieżący sprint bez ręcznej aktualizacji ID.
- **Wartość dla użytkownika:**  
  Żywe dokumenty sprintowe, które same aktualizują swoją zawartość przy starcie każdego kolejnego sprintu.

---

### IDEA-014: Unikalne ID gradientów SVG w wykresach i ikony Lucide w `ModuleHeader`

- **Tytuł:** Unikalne ID gradientów SVG w wykresach i ikony Lucide w `ModuleHeader`
- **Kategoria:** NovumText (.nvt)
- **Priorytet / Horyzont:** Niski / Krótki
- **Źródło (kto zaproponował):** `nvt-worker`
- **Problem / Kontekst:**  
  Wykresy w `renderer.rs` (np. `bar_graph` z `id="nvtBarGrad"`) używają stałych identyfikatorów w `<defs>`, co przy dwóch wykresach w jednej notatce powoduje kolizję stylów SVG. Ponadto `ModuleHeader` wciąż używa natywnych emoji (`📦`, `⚡`, `🖥️`, `👤`, `🏷️`) zamiast `render_icon_svg`.
- **Propozycja rozwiązania:**  
  Generować unikalne/deterministyczne sufiksy ID per instancja widgetu w `renderer.rs` oraz zastąpić pozostałe natywne emoji w `ModuleHeader` spójnymi ikonami Lucide z `render_icon_svg`.
- **Wartość dla użytkownika:**  
  Poprawne renderowanie wielu wykresów w jednym dokumencie oraz spójna, estetyczna ikonografia w całym NovumText.

---

### IDEA-015: Batch endpoint i narzędzie MCP dla zadań (`noven_batch_tasks`)

- **Tytuł:** Batch endpoint i narzędzie MCP dla zadań (`noven_batch_tasks`)
- **Kategoria:** AI & MCP
- **Priorytet / Horyzont:** Wysoki / Krótki
- **Źródło (kto zaproponował):** `mcp-worker`
- **Problem / Kontekst:**  
  `TaskService::create_tasks_batch` istnieje już w `services/task_service.rs`, ale nie jest wystawiony w REST API ani na serwerze MCP. Agent AI rozbijający plan pracy na 10 zadań musi obecnie wykonać 10 osobnych wywołań `noven_create_task`.
- **Propozycja rozwiązania:**  
  Dodać endpoint `POST /api/projects/:pid/tasks/batch` (tworzenie i przenoszenie paczki zadań w jednej transakcji SQLite) oraz narzędzie MCP `noven_batch_tasks`.
- **Wartość dla użytkownika:**  
  Kilkunastokrotnie szybsze generowanie planów sprintów i list zadań przez agentów AI oraz atomowość operacji.

---

### IDEA-016: Narzędzie `noven_get_project_context` (kompaktowy snapshot startowy dla agenta)

- **Tytuł:** Narzędzie `noven_get_project_context` (kompaktowy snapshot startowy dla agenta)
- **Kategoria:** AI & MCP
- **Priorytet / Horyzont:** Wysoki / Krótki
- **Źródło (kto zaproponował):** `mcp-worker`
- **Problem / Kontekst:**  
  Agent AI na początku pracy nad projektem wykonuje sekwencję kilku zapytań (`get_project`, `list_columns`, `get_active_sprint`, `list_tasks`, `list_notes`), zanim zgromadzi pełny obraz sytuacji i zacznie działać.
- **Propozycja rozwiązania:**  
  Dodać `GET /api/projects/:pid/context` oraz narzędzie MCP `noven_get_project_context`, które zwraca w jednym lekkim JSON-ie metadane projektu, kolumny z licznikami zadań, aktywny sprint, pilne/przeterminowane zadania oraz spis notatek z `excerpt` i `content_hash`.
- **Wartość dla użytkownika:**  
  Mniejsze zużycie tokenów kontekstu, szybsze odpowiedzi asystenta i spójniejszy start każdej sesji AI.

---

### IDEA-017: Spis treści notatki (`noven_get_note_outline`) oraz indeks SQLite FTS5 dla `/api/search`

- **Tytuł:** Spis treści notatki (`noven_get_note_outline`) oraz indeks SQLite FTS5 dla `/api/search`
- **Kategoria:** AI & MCP
- **Priorytet / Horyzont:** Średni / Średni
- **Źródło (kto zaproponował):** `mcp-worker`
- **Problem / Kontekst:**  
  `noven_patch_note` (`insert_under_heading`) potrafi precyzyjnie wstawiać treść pod wskazanym nagłówkiem lub kotwicą `@id{slug}`, ale agent przed otwarciem całej notatki nie zna jej struktury. Ponadto przy bardzo dużych bazach wiedzy `GET /api/search` skorzystałby z natywnego indeksu pełnotekstowego.
- **Propozycja rozwiązania:**  
  Dodać narzędzie `noven_get_note_outline` (zwracające listę nagłówków `#..####`, kotwice `@id{slug}` i `content_hash`) oraz opcjonalną wirtualną tabelę `SQLite FTS5` z rankingiem BM25 dla `notes` i `tasks`.
- **Wartość dla użytkownika:**  
  Precyzyjna edycja długich dokumentów przez AI bez marnowania kontekstu oraz błyskawiczne wyszukiwanie w rozbudowanych bazach projektowych.

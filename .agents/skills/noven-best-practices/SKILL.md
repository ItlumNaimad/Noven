---
name: noven-best-practices
description: >-
  Kompleksowy podręcznik architektury, dobrych praktyk i rozwiązań problemów w aplikacji Noven (Tauri v2 + Rust + SolidJS + SQLite). Użyj tego skilla przy projektowaniu nowych funkcji, refaktoryzacji, rozwiązywaniu problemów z timerami, IPC, przeciąganiem zadań (drag & drop), silnikiem NovumText (.nvt), integracją AI oraz wdrażaniem ikon Lucide.
---

# Noven Best Practices & Architecture Guide

Przewodnik stworzony na bazie doświadczeń, rozwiązanych problemów technicznych oraz wytycznych projektowych w ekosystemie Noven.

---

## 1. Nomenklatura Domenowa Novena (Domain Taxonomy)

W aplikacji Noven wszystkie moduły, widoki i przyciski posługują się spójną, zdefiniowaną terminologią:

| Pojęcie | Moduł / Rola | Komponent Lucide | Wizualne znaczenie i kontekst |
| :--- | :--- | :--- | :--- |
| **Katalizator** | Inicjalizacja / Nowy Projekt | `<Rocket />` | Wystrzelenie nowego projektu, generowanie architektury, szkieletu i zadań bazowych. |
| **Krystalizacja** | Dokumenty NovumText (.nvt) | `<Gem />` | Krystalizacja myśli, specyfikacji technicznych i architektury pamięci w aktywny dokument reagujący na bazę danych. |
| **Pryzmat** | Analityka & Macierz Postępów | `<Triangle />` / `<Activity />` | Rozszczepienie spektrum projektu na metyki: Cycle Time, Sprint Predictability, Tech Debt, AI Assistance. |
| **Iskra** | Sprinty & Cele Czasowe | `<Flame />` | Skupienie na iteracji, cel bieżącego sprintu, płomień energii zespołu i zegar dowozu. |
| **Atom** | Zadanie Kanban / Rozwiązanie | `<Atom />` | Niepodzielna cząstka pracy w tablicy Kanban lub atomowe rozwiązanie problemu wyekstrahowane z bazy wiedzy. |

---

## 2. Rozwiązane Problemy Techniczne & Wzorce Ochronne (Post-Mortem & Fixes)

### 🔴 Problem 1: Wieczne ładowanie / zawieszanie się aplikacji (LM Studio & Baza Danych)
- **Przyczyna**:
  1. Brak timeoutów w zapytaniach HTTP (`reqwest`) do lokalnego LLM (LM Studio). Gdy serwer nie odpowiadał, zapytanie blokowało wątek w nieskończoność.
  2. Próba współbieżnego zapisu do SQLite z wielu wątków bez konfiguracji `busy_timeout` powodowała natychmiastowe błędy `SQLITE_BUSY` lub zakleszczenia muteksu.
- **Zasady ochrony**:
  - **Zawsze sztywne timeouty HTTP**: Maksymalnie 3-5 sekund na test połączenia (health check) i 30 sekund na generowanie odpowiedzi AI:
    ```rust
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(3))
        .build()?;
    ```
  - **Single-Writer Mutex w SQLite**: Wszelkie operacje zapisu muszą przechodzić przez jedno połączenie chronione `Mutex<Connection>`.
  - **PRAGMA busy_timeout = 5000** oraz tryb **WAL**: Każde połączenie musi mieć ustawiony `PRAGMA journal_mode = WAL;` oraz `PRAGMA busy_timeout = 5000;`.
  - **Fallback i UI Feedback**: Błędy sieciowe lub bazodanowe muszą natychmiast zwracać `Err(String)` do frontendu, który wyświetla `toastStore.error(...)` zamiast wieszać spinner ładowania.

---

### 🔴 Problem 2: Desktopowa nakładka Pomodoro zacina się po 1 sekundzie
- **Przyczyna**:
  1. **Pętla zwrotna (Self-Echo) w Tauri IPC**: Okno timera emitowało `emit('noven-timer-sync')`, a następnie samo odbierało ten event, cofając stan do poprzedniego.
  2. **Odczyt niezatwierdzonego sygnału SolidJS**: W wywołaniu `setPomodoroTimeLeft(prev => { broadcastState(); return prev - 1; })` funkcja broadcastująca odczytywała `pomodoroTimeLeft()`, które w SolidJS miało jeszcze starą wartość przed zatwierdzeniem.
  3. **Dryf zegara**: Zwykłe `setInterval` z dekrementacją `timeLeft - 1` rozjeżdża się przy minimalizacji okna.
- **Zasady ochrony**:
  - **Unikalny `INSTANCE_ID` nadawcy**: Każde okno generuje unikalny ID przy starcie. Eventy synchronizacyjne zawierają `senderId`, a odbiornik odrzuca własne zdarzenia:
    ```typescript
    const INSTANCE_ID = Math.random().toString(36).substring(2, 9);
    // Przy odbiorze:
    if (payload.senderId === INSTANCE_ID) return;
    ```
  - **Czas docelowy w milisekundach (`targetEndTime`)**:
    Zamiast odliczania po 1 sekundzie, obliczaj bezwzględny timestamp zakończenia:
    ```typescript
    const targetEndTime = Date.now() + remainingSeconds * 1000;
    // W interwale:
    const remaining = Math.max(0, Math.ceil((targetEndTime - Date.now()) / 1000));
    ```

---

### 🔴 Problem 3: Brak możliwości przesuwania zadań myszą w Kanbanie (Drag & Drop na Windows)
- **Przyczyna**:
  - W Tauri v2 na systemie Windows domyślnie aktywny jest natywny menedżer przeciągania plików OLE (`IDropTarget`). Przechwytuje on zdarzenia myszy i całkowicie blokuje standardowe zdarzenia HTML5 Drag and Drop (`dragstart`, `dragover`, `drop`).
- **Zasady ochrony**:
  - **Wyłączenie natywnego drag-drop w oknach**:
    W [tauri.conf.json](file:///c:/Users/naimad/Documents/Noven/src-tauri/tauri.conf.json) w sekcji każdego okna **musi** być ustawione:
    ```json
    {
      "app": {
        "windows": [
          {
            "title": "Noven",
            "dragDropEnabled": false
          }
        ]
      }
    }
    ```
    oraz w kodzie tworzącym okna w Rust: `.drag_and_drop(false)`.
  - **Buforowanie stanu przeciągania w SolidJS**:
    Zdarzenie `dragend` czyści stan szybciej niż następuje wykonanie `drop`. Używaj dedykowanego store'a ([kanbanDragStore.ts](file:///c:/Users/naimad/Documents/Noven/src/stores/kanbanDragStore.ts)) z buforem opóźnienia i zatrzymuj bąbelkowanie:
    ```typescript
    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation(); // Zapobiega wielokrotnemu dropowi w elementach nadrzędnych
      // ...
    };
    ```
  - **Styl karty zadania**: Dzieci przeciąganej karty powinny mieć `pointer-events: none`, aby `dragenter`/`dragleave` nie migotały przy najechaniu na tekst czy badge.

---

### 🟠 Problem 4: Skalowalność edytora NVT i ucięte kontrolki paska narzędzi
- **Przyczyna**:
  - Narzędzia formatowania NVT nie mieściły się na mniejszych ekranach, nie miały poziomego scrolla, a przyciski akcji krytycznych (np. Przewodnik NVT) znikały poza ekranem.
- **Zasady ochrony**:
  - **Oddzielenie akcji krytycznych od paska formatowania**: Przyciski takie jak *Przewodnik NVT*, *Zapisz* czy *Dekompozycja AI* muszą znajdować się w stałym nagłówku (`note-header-actions`), a nie na pasku narzędzi.
  - **Płynny scroll poziomy kółkiem myszy**:
    ```tsx
    <div 
      class="note-toolbar"
      onWheel={(e) => {
        if (e.deltaY !== 0) {
          e.currentTarget.scrollLeft += e.deltaY;
          e.preventDefault();
        }
      }}
    >
    ```
  - **Draggable Splitter**: Regulacja szerokości edytora i podglądu musi być płynna (oparta na `PointerEvent` z clampowaniem 20%-80%), z możliwością szybkiego wyboru trybów widoku: **Kod (100%)**, **Podzielony (suwak)**, **Podgląd (100%)**.

---

### 🟠 Problem 5: Antywzorzec `window.prompt` przy tworzeniu zadań
- **Przyczyna**:
  - Używanie przeglądarkowego `prompt()` blokowało wątek interfejsu, wyglądało archaicznie i nie pozwalało na wybór priorytetu, opisu, członka zespołu czy generowania podzadań przez AI.
- **Zasady ochrony**:
  - Zawsze stosować dedykowane komponenty modalne (np. [CreateTaskModal.tsx](file:///c:/Users/naimad/Documents/Noven/src/components/kanban/CreateTaskModal.tsx)) z obsługą klawiatury (`Escape`, `Ctrl+Enter`), automatycznym `inputRef.focus()` oraz asynchronicznym wsparciem AI.

---

### 🔴 Problem 6: Dual-Write pomiędzy plikiem `.nvt` a bazą SQLite
- **Przyczyna**:
  - Zapisywanie zadań w notatkach przez `@task{}` oraz w bazie SQLite tworzy ryzyko rozsynchronizowania danych i powstawania "zadań-widm".
- **Zasady ochrony**:
  - **Baza SQLite jest jedynym źródłem prawdy (Single Source of Truth)**.
  - Gdy użytkownik wpisze w notatce nowe zadanie `+[] Zrobić testy @task{priority=high}`, backend podczas parsowania nadaje unikalny identyfikator `id="uuid"` i odsyła zaktualizowaną treść do edytora:
    ```typescript
    if (updatedNote && updatedNote.content && updatedNote.content !== content()) {
      setContent(updatedNote.content);
    }
    ```

---

## 3. Wytyczne UI/UX & Design System (Antigravity & Google Stitch)

Aplikacja Noven musi prezentować najwyższy poziom estetyki wizualnej (efekt "WOW"):

1. **Komponenty Ikon Lucide zamiast Emotek**:
   - **Nigdy** nie używaj natywnych emotek platformy Windows/macOS w nazwach zakładek, przyciskach, nagłówkach ani tagach.
   - W SolidJS importuj bezpośrednio z `lucide-solid`:
     ```tsx
     import { Rocket, Gem, Atom, Triangle, Flame, Send, Loader2 } from 'lucide-solid';
     ```
   - Każda ikona ma spójny rozmiar (zazwyczaj 13-16px w przyciskach, 18-22px w nagłówkach) i kolor dziedziczony lub akcentowy.

2. **Silnik Parsowania Rust NVT (`renderer.rs`)**:
   - Callouty i własne boxy w NVT (`box{icon="rocket"}`) renderują ostre wektory SVG Lucide przez metodę `Renderer::render_icon_svg(name)`, dzięki czemu wyrenderowany dokument w WebView2 wygląda ultra-nowocześnie i czysto.

3. **Stylistyka Kosmosu Antigravity**:
   - Głębokie tła: `#0d0d12`, `#131318`, `#1a1a24`.
   - Dynamiczny canvas WebGL w tle ekranu startowego ([AntigravityCanvas.tsx](file:///c:/Users/naimad/Documents/Noven/src/components/layout/AntigravityCanvas.tsx)).
   - Szklany glassmorphism z `backdrop-filter: blur(16px)` oraz obramowania z subtelnym świeceniem `box-shadow: 0 0 14px rgba(99, 102, 241, 0.25)`.
   - Typografia monospace (`JetBrains Mono`, `Fira Code`) dla identyfikatorów atomów, telemetrii JIT oraz czasów wykonania.

4. **Karty KPI w stylu Stitch Pryzmat**:
   - Każda metryka prezentuje: Nazwę, Wartość bieżącą, Badge statusu (np. `STABLE`, `LOW RISK`), Cel SLA oraz miniaturowy wykres sparkline.

---

## 4. Checklista Jakościowa Przed Zakończeniem Prac (Pre-Flight Checklist)

Przed zatwierdzeniem jakichkolwiek zmian upewnij się, że:

1. [ ] **Kompilacja TypeScript / SolidJS**: Uruchomiono `npm run build` i zakończył się kodem 0.
2. [ ] **Kompilacja i Linter Rust**: Uruchomiono `cargo check` w katalogu `src-tauri` bez ostrzeżeń krytycznych.
3. [ ] **Testy Jednostkowe**: Uruchomiono `cargo test --lib` i wszystkie testy (w tym parser NVT i baza danych) przechodzą pomyślnie.
4. [ ] **Brak Emotek w UI**: Przejrzano nowe komponenty pod kątem obecności niepożądanych emotek tekstowych — zastąpiono je komponentami `lucide-solid`.
5. [ ] **Ochrona Tauri IPC**: Wszelkie listenery zdarzeń sprawdzają `senderId !== INSTANCE_ID`.
6. [ ] **Obsługa Drag & Drop**: Jeśli tworzono nowe okno lub modyfikowano kanban, upewniono się, że `dragDropEnabled: false` jest ustawione w konfiguracji Tauri.
7. [ ] **Obsługa Błędów**: Żadne asynchroniczne zapytanie do bazy lub LLM nie może wisieć bez timeoutu i obsługi błędów w UI.

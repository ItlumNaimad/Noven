---
name: noven-text
description: >-
  Kompleksowy podręcznik tworzenia, formatowania i strukturyzowania aktywnych dokumentów w formacie Noven Text / NovumText (.nvt) dla aplikacji Noven. Użyj tego skilla za każdym razem, gdy użytkownik prosi o: pisanie, redagowanie, edycję, generowanie lub naprawę notatek w formacie Noven Text (.nvt), tworzenie dokumentacji technicznej, specyfikacji, planów architektury, list zadań, zaawansowanych tabel ze scalaniem komórek, calloutów, diagramów Mermaid, wyrównania tekstu, obrazów ze skalowaniem oraz aktywnych powiązań z bazą danych (@task{}, @event{}, calendar{}, burndown{}, progress_bar{}, kanban{}).
---

# Noven Text (.nvt) / NovumText — Kompletny Podręcznik Autora

Format **NovumText (`.nvt`)** w aplikacji **Noven** to standard **aktywnego dokumentu** (Active Document).
Łączy przejrzysty, czytelny zapis markdownowy z reaktywnymi połączeniami do bazy danych projektu SQLite (tablica Kanban, sprinty, graf powiązań, metryki Pryzmat).

---

## 1. Zasady Fundamentalne & Architektura Danych

1. **Baza SQLite jest jedynym źródłem prawdy (Single Source of Truth)**:
   - Dokument `.nvt` odzwierciedla stan bazy danych. Gdy w notatce dodasz zadanie `@task{...}`, silnik Noven tworzy rekord w bazie i automatycznie uzupełnia krótki identyfikator (`short_id` np. `8b35`) lub UUID.
   - Przeniesienie karty na Kanbanie automatycznie aktualizuje stan checkboxa w notatce (`+[]` ↔ `+[x]`).
2. **Zachowanie ucieczek (Escaping)**:
   - Wszelkie znaki formatujące (`*`, `_`, `~`, `+`, `-`, `@`, `#`, `{`, `}`) poprzedzaj ukośnikiem odwrotnym `\`, jeśli mają być traktowane jako zwykły tekst: `\{tekst w klamrach\}` lub `\$100`.
3. **Węzły grafu wiedzy**:
   - Każdy nagłówek z kotwicą `@id{slug}` staje się automatycznie węzłem (Atomem) w interaktywnym grafie wiedzy Noven.

---

## 2. Typografia Inline i Formatowanie Tekstu

### Rozmiar Bazowy i Style Podstawowe
- **Bazowy rozmiar czcionki dokumentu**: `font_base{15}` (opcjonalna dyrektywa blokowa na początku notatki, zakres `10`–`32` px; domyślnie `14` px).
- **Ważna zasada zamykania stylów inline**: Formatowanie kończy się wyłącznie klamrą `}` — **NIE** dopisuj gwiazdki ani podkreślenia po nawiasie (pisz `*{tekst}`, **nie** `*{tekst}*` ani `*{tekst*}`). Podobnie checkboxy pisz samodzielnie na początku linii (`+[x] Zadanie`), **bez** myślnika `- +[x]` przed nimi.

| Styl | Składnia NVT | Przykład |
| :--- | :--- | :--- |
| **Pogrubienie** | `*{tekst}` | `*{Kluczowy moduł}` |
| **Kursywa** | `_{tekst}` | `_{Wymagane wyjaśnienie}` |
| **Przekreślenie** | `~{tekst}` | `~{Przestarzała funkcja}` |
| **Podkreślenie** | `__{tekst}` | `__{Ważna data}` |
| **Kod w linii** | `` `kod` `` | `` `cargo test` `` |

### Skalowanie Rozmiaru Tekstu
* **Powiększanie**:
  * `+{tekst}` — powiększony (+4px)
  * `++{tekst}` — duży (+8px)
  * `+++{tekst}` — bardzo duży (+14px)
* **Zmniejszanie**:
  * `-{tekst}` — mniejszy / przypis (-2px)
  * `--{tekst}` — drobny druk (-4px)
  * `---{tekst}` — mikro-tekst (-8px)
* **Łączenie stylów**:
  * `*+{pogrubiony i większy}`
  * `~*{przekreślony i wytłuszczony}`

### Wyrównanie Tekstu (Text Alignment)
Bloki wyrównania pozwalają kontrolować układ akapitów:
```
align{center}
# Wyśrodkowany Tytuł Dokumentu
Ten akapit jest w całości wyśrodkowany.
align{}

align{right}
Warszawa, 28 października 2026
align{}

align{justify}
Długi tekst uzasadnienia biznesowego wyjustowany równomiernie do obu krawędzi strony.
align{}
```

---

## 3. Nagłówki, Kotwice i Węzły Grafu

```
# Główny Tytuł Notatki @id{architektura-systemu}
## 1. Moduł Backendowy @id{backend-core}
### 1.1 Silnik Parsowania @id{parser-nvt}
#### Szczegóły tokenizacji
```
- Kotwica `@id{unikalny-slug}` nadaje nagłówkowi stały identyfikator.
- Do nagłówka można linkować z dowolnego miejsca w projekcie poprzez `p{backend-core}` lub z innej notatki: `p{inna-notatka::backend-core}`.

---

## 4. Separatory i Linie

* **Linia pozioma**: `---`
* **Linia pionowa (skrócona)**: `|||`
* **Linia pionowa (konfigurowalna)**:
  ```
  vline{height="60px", color="#6366f1", margin="0 18px", style="solid", align="center"}
  ```

---

## 5. Bloki Kodu, Literalny Tekst i Diagramy Mermaid

### Bloki Kodu ze Wskazaniem Języka
```
code{rust}
pub fn parse_document(source: &str) -> Result<AstDocument, ParseError> {
    let tokens = Lexer::tokenize(source)?;
    Parser::parse(tokens)
}
code{}
```
*(Alternatywna składnia: `code{s, typescript}` ... `code{e}`)*

### Bloki Literalnego Tekstu (Raw)
Zawartość bloku `raw` jest renderowana dokładnie w postaci wpisanej, bez interpretowania formatowania NVT:
```
raw{s}
W tym bloku znaki takie jak *{nie są pogrubieniem}* ani # nagłówkiem.
raw{e}
```

### Interaktywne Diagramy Mermaid
Noven zawiera wbudowany silnik Mermaid.js:
```
mermaid{s}
graph TD
    A[Start Zlecenia] --> B{Weryfikacja Warunków}
    B -->|Zgodne| C[Kolejka Sprintu]
    B -->|Niezgodne| D[Odrzucenie]
    C --> E[Realizacja Atomu]
mermaid{e}
```

---

## 6. Zaawansowane Tabele ze Scalaniem (Colspan & Rowspan)

Format tabeli w Noven Text operuje na wierszach w nawiasach kwadratowych `[...]`:
* `!Nagłówek!` — komórka nagłówkowa
* `|>` — scalenie z komórką po lewej (**colspan**)
* `v` na końcu treści komórki — początek scalania pionowego w dół (**rowspan**)
* `|^` — kontynuacja scalenia pionowego z wiersza powyżej

### Przykład Pełnej Tabeli:
```
table{border=1, stripe=true}
[! Moduł !|! Komponent !|! Odpowiedzialność !|! Status !]
[ Rdzeń v | Parser NVT | Analiza leksykalna i AST | Gotowe ]
[ |^      | Baza SQLite | Obsługa Single-Writer Mutex | Gotowe ]
[ Frontend v | Tablica Kanban | Zarządzanie kartami i DnD | Gotowe ]
[ |^         | Wykresy Pryzmat | Burndown i Velocity | Gotowe ]
[ Serwer MCP | Narzędzia AI |> |> ]
```

---

## 7. Bloki Wyróżnień (Callouty i Custom Boxy)

### Standardowe Callouty:
```
note{
Ważna informacja kontekstowa dla zespołu projektowego.
}

warn{
Uwaga na blokady muteksu przy równoległych zapisach do bazy!
}

error{
Błąd krytyczny: Brak pliku konfiguracyjnego projektu.
}

tip{
Wskazówka: Użyj skrótu Ctrl+K, aby otworzyć Command Palette.
}
```

### Własne Boxy (Custom Box z Ikoną lub Emoji):
```
box{label="Architektura Noven", border=#6366f1, bg=#1e1b4b, icon="rocket"}
Decyzje dotyczące modularności i architektury offline-first.
box{}

box{label="Priorytet Klienta", emoji="🔥", font_color="#fecaca", border=#ef4444, bg=#450a0a}
Wymóg bezwzględnego dostarczenia do końca bieżącego sprintu.
box{}
```

### Etykiety Zadaniowe:
```
callout{marker="TODO", border=#f59e0b}
Dokończyć integrację z synchronizacją folderu Vault.
callout{}
```

---

## 8. Checkboxy i Wiązania Zadań Kanban (@task{})

### Zwykłe Checkboxy (niepowiązane z bazą):
* `+[]` — otwarty
* `+[x]` — zaznaczony / ukończony
* `+[/]` — anulowany
* `+[~]` — w trakcie

### Aktywne Zadania Powiązane z Bazą Danych:
```
+[] Przygotować testy jednostkowe parsera @task{column="To Do", priority="high", group="backend"}
+[] Poprawić błąd zawijania wierszy @task{8b35}
+[x] Skonfigurować lokalny serwer Axum @task{id=uuid-1234, column="Done"}
```

**Reguły dla Agentów AI**:
1. Gdy tworzysz **nowe zadanie**, podaj kolumnę i priorytet: `@task{column="To Do", priority="high"}`. Backend Novena nada zadaniu krótki identyfikator.
2. Gdy odwołujesz się do **istniejącego zadania**, używaj krótkiego ID: `@task{8b35}` lub `@task{id=8b35}`.
3. Nigdy nie zmieniaj sztucznie stanu zadania w pliku na dysku bez synchronizacji z API.

---

## 9. Skalowanie Obrazów i Mediów

```
image{src="https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800", width=520, margin="20px auto", align="center", radius=12, shadow=true, alt="Podgląd Grafu", caption="Wizualizacja Grafu Wiedzy w module Krystalizacja"}
```
Parametry:
* `src` — ścieżka względna, bezwzględna lub URL
* `width` — szerokość w pikselach (np. `500`) lub procentach (`80%`)
* `align` — `center`, `left`, `right`
* `radius` — zaokrąglenie rogów (w px)
* `shadow` — `true` / `false`
* `caption` — podpis pod obrazem

---

## 10. Aktywne Widżety i Powiązania Danych (Live Bindings)

| Widżet | Składnia NVT | Opis |
| :--- | :--- | :--- |
| **Wykres Burndown** | `burndown{sprint=current}` | Wykres spalania bieżącego sprintu na żywo |
| **Velocity** | `velocity{sprints=5}` | Średnia prędkość dowozu z ostatnich 5 iteracji |
| **Pasek Postępu** | `progress_bar{group="backend"}` | Procent ukończenia zadań w danej grupie |
| **Wykres Słupkowy** | `bar_graph{source=daily_completed, days=14, color=#6366f1}` | Dzienna liczba ukończonych zadań |
| **Rozkład Zadań** | `circle_graph{source=column_distribution}` | Wykres kołowy podziału zadań na kolumny |
| **Mini Kanban** | `kanban{group="backend", compact=true}` | Interaktywna miniatura tablicy Kanban |
| **Lista Zadań** | `task_list{filter=incomplete, limit=10}` | Dynamiczna lista zadań z bazy |
| **Link do Węzła** | `p{backend-core}` | Połączenie krawędzią w grafie wiedzy |
| **Link Zewnętrzny** | `ref{target, Etykieta}` | Odnośnik do zewnętrznego pliku lub adresu URL |
| **Osadzenie** | `embed{notatka.nvt}` | Transkluzja (osadzenie treści innej notatki) |

---

### Aktywne Linki Wydarzeń i Widżet Kalendarza (`@event{}` & `calendar{}`)

NovumText łączy dokumentację z bazą kalendarza oraz planem tygodniowym aplikacji Noven (obsługuje wydarzenia jednodniowe, godzinowe, całodniowe oraz wielodniowe):

- **Odwołanie inline do wydarzenia:** `@event{short_id}`, `@event{id="<uuid>"}`, `@event{title="Nazwa wydarzenia"}`, `@event{event="<id_lub_tytul>"}` lub z własnym aliasem wyświetlania `@event{short_id|Konsultacje Projektowe}`.
  Renderuje interaktywny chip `.nvt-event-chip` z kropką koloru wydarzenia, tytułem, sformatowanym zakresem czasu (np. `2026-11-15 • 10:00–12:00` lub zakresem wielodniowym `→`) oraz lokalizacją.
- **Aktywny widżet listy wydarzeń (`calendar{}`):**
  `calendar{from="2026-11-01", to="2026-11-30", days=14, limit=8, project="current", title="Nadchodzący harmonogram"}`
  Dostępne parametry:
  - `from`, `to` — zakres dat `YYYY-MM-DD` (domyślnie od dzisiaj przez `days`, gdzie `days` ma zakres `1..90`, domyślnie `14`).
  - `limit` — maksymalna liczba widocznych wydarzeń (`1..50`, domyślnie `8`).
  - `project` — `"current"` (domyślnie aktywny projekt), `"all"` lub `"*"` (wszystkie projekty i wydarzenia ogólne) albo dokładne ID projektu.
  - `title` — nagłówek widżetu kalendarza.

## 11. Referencyjny Szablon Kompletnej Notatki (.nvt)

```nvt
# Plan Architektury Integracji AI @id{architektura-ai}

align{center}
*{Dokument Aktywny — Specyfikacja Nowego Modułu}*
align{}

---

## 1. Kontekst Biznesowy i Założenia @id{zalozenia-biznesowe}

Noven wymaga bezpośredniej integracji z asystentami AI poprzez protokół Model Context Protocol (MCP).

note{
Wszystkie operacje bazodanowe muszą być kierowane przez lokalne API lub serwer MCP, aby zapobiec problemowi dual-write.
}

---

## 2. Zadania Realizacyjne @id{zadania-realizacyjne}

+[] Zaimplementować obsługę narzędzi MCP dla zadań Kanban @task{column="To Do", priority="high", group="mcp"}
+[] Dodać testy walidacyjne JSON-RPC stdio @task{column="To Do", priority="medium", group="mcp"}
+[x] Opracować specyfikację formatu NovumText @task{column="Done", priority="critical"}

---

## 3. Architektura Przepływu Danych @id{przeplyw-danych}

mermaid{s}
sequenceDiagram
    participant Agent as Antigravity AI
    participant MCP as Noven MCP Server
    participant DB as SQLite (data.db)
    Agent->>MCP: noven_create_task(title, column)
    MCP->>DB: INSERT INTO tasks (...)
    DB-->>MCP: ID zadania (np. 8b35)
    MCP-->>Agent: Potwierdzenie utworzenia
mermaid{e}

---

## 4. Macierz Odpowiedzialności @id{macierz-odpowiedzialnosci}

table{border=1, stripe=true}
[! Rola !|! Narzędzie !|! Zakres Działań !]
[ Architekt v | Antigravity | Projektowanie API i modułów Rust |> ]
[ |^          | Kimi CLI     | Implementacja parsera i optymalizacja SQLite |> ]
[ Tester      | Qodex CLI    | Ciągłe testy endpointów REST |]

---

## 5. Metryki Realizacji Projektu @id{metryki}

burndown{sprint=current}
progress_bar{group="mcp"}
```

# ADR-0004: Identyfikatory zadań: Pełne UUID i ochrona unikalności short_id

## Status
Zaakceptowany (Accepted)

## Data
2026-10-21

## Kontekst
W pierwotnej implementacji `short_id` składał się z pierwszych 4 znaków hex UUID (tylko 65 536 wariantów). Przy około 300 zadaniach prawdopodobieństwo kolizji wynosiło aż ~50% (paradoks dnia urodzin). Co gorsza, zapytania mutujące w SQL (DELETE, UPDATE) stosowały warunek `WHERE id = ?1 OR short_id = ?1` bez ograniczenia do danego projektu, co mogło spowodować przypadkowe usunięcie lub przesunięcie zadania w innym projekcie (znalezisko DATA-01).

## Decyzja
Wdrażamy bezpieczny model identyfikacji zadań:
1. **Rozszerzenie `short_id` i unikalność w projekcie**:
   - `short_id` generowany z pierwszych 8 znaków UUID (ponad 4 miliardy kombinacji).
   - Indeks w bazie SQLite: `CREATE UNIQUE INDEX idx_tasks_project_short_id ON tasks(project_id, short_id);`.
2. **Rozdzielenie odczytu i mutacji (`resolve_task_id`)**:
   - Wyszukiwanie zadania po krótkim identyfikatorze dopuszczalne jest wyłącznie przez funkcję pomocniczą z wymogiem podania `project_id`.
   - Wszystkie operacje mutujące w bazie (DELETE, UPDATE, logowanie czasu) wykonują się **wyłącznie** na pełnym, jednoznacznym UUID (`WHERE id = ?1`).

> [!NOTE]
> **Stan implementacji w `0.9.4-beta-0.5`:** W bieżącym schemacie (`apps/noven-app/src-tauri/src/db/migrations.rs`, `tasks.rs`) `short_id` nadal generuje 4-znakowy prefiks UUID (`nth(4)` / `substr(id, 1, 4)`) z indeksem `idx_tasks_short_id` oraz wsparciem pełnego i krótkiego ID w `resolve_task_id`, natomiast usuwanie wykonuje się po rozwiązaniu pełnego UUID (`WHERE id = ?1`). Docelowe rozszerzenie do 8 znaków i indeksu unikalności `(project_id, short_id)` pozostaje zaplanowanym wzmocnieniem przy kolejnej migracji bazy.

## Konsekwencje
### Pozytywne
- Całkowita eliminacja ryzyka przypadkowego usunięcia obcego zadania w przypadku kolizji prefiksu.
- Wygoda użytkowników piszących notatki w formacie NovumText (`@task{abcd1234}`) z gwarancją stabilności powiązań.

### Negatywne / Trade-offs
- Wymagana migracja schematu v8 dla istniejących baz danych.

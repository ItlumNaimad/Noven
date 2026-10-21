Oto szczegółowy raport techniczny dla Agenta AI oraz programisty rozwijającego backend Novena i serwer MCP. Raport dokumentuje napotkane przeszkody, zidentyfikowane błędy w bazie SQLite oraz rekomendacje architektoniczne, które znacznie usprawnią współpracę AI z Novenem.

---

# Raport Techniczny: Diagnoza, Błędy i Rekomendacje dla Noven Backend & MCP Server

## 1. Krytyczny błąd spójności danych: Konflikt triggerów z klauzulą `ON CONFLICT` (UPSERT)

### 🔴 Problem

Podczas próby wykonania standardowej dla SQLite operacji idempotentnej (UPSERT):

```sql
INSERT INTO tasks (...) VALUES (...)
ON CONFLICT(id) DO UPDATE SET ...
```

Silnik SQLite rzucał wyjątek krytyczny:

```text
sqlite3.IntegrityError: UNIQUE constraint failed: daily_stats.project_id, daily_stats.date
```

### 🔍 Przyczyna w schemacie bazy (`data.db`)

W bazie danych zdefiniowane są dwa triggery:

```sql
CREATE TRIGGER ensure_daily_stats_exists
BEFORE INSERT ON tasks
BEGIN
    INSERT OR IGNORE INTO daily_stats (id, project_id, date, tasks_created, tasks_completed, tasks_moved)
    VALUES (lower(hex(randomblob(16))), NEW.project_id, date('now'), 0, 0, 0);
END;

CREATE TRIGGER ensure_daily_stats_exists_update
BEFORE UPDATE ON tasks
BEGIN
    INSERT OR IGNORE INTO daily_stats (id, project_id, date, tasks_created, tasks_completed, tasks_moved)
    VALUES (lower(hex(randomblob(16))), NEW.project_id, date('now'), 0, 0, 0);
END;
```

Tabela `daily_stats` posiada klucz główny `id TEXT PRIMARY KEY` oraz kompozytowy indeks unikalny `UNIQUE(project_id, date)`.

1. Gdy silnik SQLite przetwarza `INSERT ... ON CONFLICT DO UPDATE`, najpierw uruchamia trigger `BEFORE INSERT`.
2. Jeśli wykryty zostanie konflikt na kluczu głównym `tasks.id`, SQLite przełącza się na gałąź `UPDATE` i wywołuje trigger `BEFORE UPDATE`.
3. W tym kaskadowym łańcuchu SQLite gubi kontekst `OR IGNORE` dla indeksu kompozytowego `(project_id, date)` i traktuje próbę ponownego wstawienia rekordu dzisiejszej daty jako naruszenie unikalności (`IntegrityError`).

### 💡 Rekomendowane rozwiązanie dla Backend Agenta

1. **Zastąpienie `OR IGNORE` nowoczesną składnią `ON CONFLICT DO NOTHING`:**

   ```sql
   INSERT INTO daily_stats (id, project_id, date, tasks_created, tasks_completed, tasks_moved)
   VALUES (lower(hex(randomblob(16))), NEW.project_id, date('now'), 0, 0, 0)
   ON CONFLICT(project_id, date) DO NOTHING;
   ```

2. **Uproszczenie klucza głównego `daily_stats`:**
   Zamiast generować losowy ciąg `id` jako Primary Key, kluczem głównym tabeli statystyk dziennych powinien być naturalny klucz kompozytowy:

   ```sql
   PRIMARY KEY (project_id, date)
   ```

   Eliminuje to zbędną kolumnę `id` i kolizje w triggerach.
3. **Alternatywa architektoniczna:** Przeniesienie inkrementacji statystyk do warstwy aplikacji w Rust/Tauri zamiast kruchych triggerów bazodanowych.

---

## 2. Braki funkcjonalne serwera MCP (`sqlite-noven`)

### 🔴 Problem: Zbyt niski poziom abstrakcji (Brak narzędzi domenowych)

Aktualny serwer MCP udostępnia wyłącznie generyczne zapytania SQL: `read_query`, `write_query`, `list_tables`, `describe_table`.
Zmusza to Agenta AI do:

- Ręcznego wyszukiwania identyfikatorów kolumn (`column_id`) na podstawie nazw stringowych ("Backlog", "To Do").
- Ręcznego generowania UUID, `short_id` (np. `9ac7`) oraz wyliczania `sort_order`.
- Pamiętania o polach `source`, `sync_status`, `created_at` i formatach ISO8601.

### 💡 Rekomendowane narzędzia domenowe dla Serwera MCP

Serwer MCP powinien udostępniać wysokopoziomowe narzędzia dedykowane dla AI:

- `create_task(project_id, title, description, column_name, sprint_name, priority)` — backend sam wyznacza UUID, `short_id`, przypisuje właściwe `column_id` i `sort_order`.
- `move_task(task_id, target_column_name)` — automatycznie rejestruje wpis w `task_movements` i aktualizuje `daily_stats`.
- `get_kanban_board(project_id)` — zwraca od razu kompletny widok tablicy z pogrupowanymi zadaniami w kolumnach (zamiast wielokrotnych SELECT-ów z JOIN).
- `create_sprint(project_id, name, goal, start_date, end_date)`.

---

## 3. Problem podwójnego stanu: Baza SQLite (`data.db`) vs Pliki `.noven/*.json`

### 🔴 Problem: Desynchronizacja stanu

Noven posiada architekturę hybrydową:

1. Dane operacyjne żyją w bazie SQLite: `%APPDATA%\noven\data.db`.
2. Dane projektu eksportowane są do plików lokalnych: `<project_dir>/.noven/tasks.json` oraz `sprints.json`.

Jeśli Agent wykona operację w bazie danych przez MCP (`write_query`), pliki `.noven/*.json` na dysku stają się nieaktualne. Jeśli z kolei Agent zedytuje plik `.json`, aplikacja desktopowa Novena nie odświeża bazy SQLite.

### 💡 Rekomendacja

Serwer MCP powinien posiadać narzędzie:

```json
{
  "name": "sync_project_files",
  "description": "Zrzuca aktualny stan projektu z SQLite do plików .noven/*.json oraz emituje event przeładowania do okna Tauri"
}
```

Dzięki temu po jakiejkolwiek modyfikacji ze strony AI, stan bazy i plików dyskowych jest natychmiast spójny, a interfejs Novena odświeża się bez restartu.

---

## 4. Ograniczenie narzędzia `read_query` (Blokowanie zapytań `PRAGMA`)

### 🔴 Problem

Próba diagnostyki ścieżki bazy poleceniem `PRAGMA database_list;` zakończyła się błędem:

```text
Error: Only SELECT queries are allowed for read_query
```

Chociaż zapytania `PRAGMA` w trybie odczytu (np. `PRAGMA table_info`, `PRAGMA foreign_keys`, `PRAGMA database_list`) są operacjami bezpiecznymi (read-only), parser narzędzia `read_query` odrzuca je ze względu na sprawdzanie słowa kluczowego `SELECT`.

### 💡 Rekomendacja

Zezwolenie w `read_query` na instrukcje rozpoczynające się od słowa kluczowego `PRAGMA` lub udostępnienie ich poprzez składnię funkcji tabelarycznych: `SELECT * FROM pragma_table_info('tasks');`.

---

## 5. Powiązanie notatek NovumText (`.nvt`) z systemem zadań (Live Binding)

### 🔴 Obserwacja

W specyfikacji `novumtext-parser-spec` przewidziano mechanizm:

```novumtext
+[] Implementacja testów GUT @task{id=uuid-123, column="To Do"}
```

W rzeczywistej bazie danych tabela `tasks` posiadała kolumny `nvt_source_id` oraz `nvt_checkbox_id`, jednak wszystkie rekordy miały tam wartość `NULL`.
Ponadto w tabeli `notes` brakuje kolumny `file_path`, przez co powiązanie między fizycznym plikiem `.nvt` na dysku (np. `gameDoc/Inżynierka/notes/Instrukcja.nvt`) a rekordem w bazie SQLite jest niejednoznaczne.

### 💡 Rekomendacja

1. Dodać kolumnę `file_path` lub `relative_path` do tabeli `notes`.
2. Wdrożyć w backendzie Novena automatyczny skaner notatek: gdy w pliku `.nvt` pojawi się zadanie z `@task`, backend Novena powinien automatycznie utworzyć lub zsynchronizować zadanie w Kanbanie i podpiąć jego `id`.

---

### Podsumowanie dla Agenta AI Novena

Wdrożenie dedykowanych narzędzi domenowych w MCP oraz zastąpienie zapytania w triggerach przez `ON CONFLICT DO NOTHING` wyeliminuje 100% problemów, z którymi zewnętrzny model musi się mierzyć przy integracji z Novenem, czyniąc go najwygodniejszym narzędziem PM dla asystentów AI na rynku.

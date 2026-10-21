# ADR-0001: SQLite - Model pojedynczego writera w transakcji oraz pula czytelników query_only

## Status
Zaakceptowany (Accepted)

## Data
2026-10-21

## Kontekst
W Noven v1.0 cała aplikacja korzystała z pojedynczego połączenia SQLite opakowanego w `Arc<Mutex<rusqlite::Connection>>`. Taki model powodował, że czytelnicy (np. zapytania do dashboardu, watcher Vaulta odpytujący co 2 sekundy, renderer dokumentów NVT) blokowali się wzajemnie z zapisami, tworząc wąskie gardło i ryzyko zatrucia mutexu (`PoisonError`) w razie awarii. Ponadto w całym backendzie brakowało jawnych transakcji, co stwarzało ryzyko częściowych zapisów (problem P3 i P13 z `AGENTS.md`).

## Decyzja
Wdrażamy architekturę dostępu do danych opartą na dwóch dedykowanych ścieżkach:
1. **Pojedynczy Writer w transakcji (`db.writer`)**:
   - Wszystkie operacje mutujące (INSERT, UPDATE, DELETE) są wykonywane wyłącznie przez `db.write(|tx| ...)` lub dedykowane funkcje przyjmujące `&rusqlite::Transaction`.
   - Każda operacja zapisu wykonuje się atomowo w transakcji SQLite z rollbackiem w przypadku błędu.
   - Włączony tryb `PRAGMA busy_timeout = 5000` zapobiegający natychmiastowym błędom `SQLITE_BUSY`.
2. **Pula czytelników (`db.reader_pool`)**:
   - Połączenia do odczytu posiadają wymuszoną flagę `PRAGMA query_only = ON`.
   - Współbieżne zapytania odczytujące (UI, Novus AI, REST API) wykonują się równolegle w trybie WAL bez blokowania writera.
3. **Odporność na zatrucie Mutexu (`poison recovery`)**:
   - Wszelkie blokady na `writer` korzystają z `unwrap_or_else(|p| p.into_inner())`, co gwarantuje, że pojedynczy panic nie paraliżuje całej bazy do restartu aplikacji.

## Konsekwencje
### Pozytywne
- Wyeliminowano deadlocki i błędy `SQLITE_BUSY` przy równoległej pracy agentów CLI i UI.
- Gwarancja atomowości wielokrokowych operacji (np. `move_task` zapisujący zadanie, ruch w `task_movements` i aktualizujący notatkę NVT).
- Zwiększona przepustowość odczytu (WAL mode + czytelnicy `query_only`).

### Negatywne / Trade-offs
- Wymóg przekazywania referencji do transakcji `&rusqlite::Transaction` zamiast `&Database` w metodach repozytorium.

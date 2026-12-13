# ADR-0002: Wydzielenie warstwy serwisów domenowych (services/) i adapterów IPC/REST

## Status
Zaakceptowany (Accepted)

## Data
2026-10-21

> [!NOTE]
> **Kontekst po migracji Monorepo (`0.9.4-beta-0.5`):** Historyczne ścieżki `src-tauri/src/...` w poniższym rekordzie odnoszą się obecnie do backendu głównej aplikacji w `apps/noven-app/src-tauri/src/...`.

## Kontekst
Poprzednia architektura Novena posiadała dwie niezależne, równoległe ścieżki mutacji danych:
1. Komendy Tauri IPC (`src-tauri/src/commands/`) wywoływane przez interfejs SolidJS.
2. Endpointy REST Axum (`src-tauri/src/api_server/routes.rs`) wywoływane przez agentów AI CLI oraz serwer MCP.

Taki dualizm powodował duplikację logiki biznesowej (np. przeliczanie dat ukończenia zadania, rejestrowanie ruchów kanban, emitowanie zdarzeń). W efekcie niektóre reguły domenowe były egzekwowane wyłącznie przy wywołaniach z UI, a pomijane przez REST (lub odwrotnie).

## Decyzja
Wprowadzamy czystą architekturę warstwową (Hexagonal / Clean Architecture):
1. **Warstwa serwisów domenowych (`src-tauri/src/services/`)**:
   - `TaskService`: koordynacja tworzenia zadań (także w batchu), przenoszenia (`move_task`), logowania czasu pracy i usuwania.
   - `NoteService`: CRUD notatek, integracja z NVT i przeliczanie powiązań grafowych.
   - `ProjectService`: zarządzanie projektami i kolumnami tablicy Kanban.
   - `SprintService`: cykl życia sprintów i przypisywanie zadań.
2. **Adaptery wejściowe (cienkie warstwy transportowe)**:
   - **Tauri IPC (`commands/`)**: Parsują parametry z JavaScript, wywołują odpowiedni serwis domenowy i zwracają wynik do okna aplikacji.
   - **Axum REST API (`api_server/routes/`)**: Parsują żądania HTTP JSON/Query, weryfikują autoryzację tokenową i delegują logikę do tych samych serwisów domenowych.
   - **MCP Server**: komunikuje się z aplikacją za pośrednictwem serwisu lub lokalnego REST API.

## Konsekwencje
### Pozytywne
- Całkowita spójność reguł biznesowych niezależnie od źródła wywołania (UI vs CLI vs MCP).
- Ułatwione testowanie jednostkowe i integracyjne logiki domenowej bez konieczności uruchamiania środowiska WebView czy serwera HTTP.
- Znaczne odchudzenie kodu kontrolerów i komend.

### Negatywne / Trade-offs
- Dodatkowa warstwa abstrakcji wymagająca przekazywania `EventBus` i `Database` do konstruktorów lub metod serwisów.

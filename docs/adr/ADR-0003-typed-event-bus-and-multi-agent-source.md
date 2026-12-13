# ADR-0003: Typowany EventBus z DomainEvent i śledzeniem autorstwa zmian (Source)

## Status
Zaakceptowany (Accepted)

## Data
2026-10-21

> [!NOTE]
> **Kontekst po migracji Monorepo (`0.9.4-beta-0.5`):** Moduł `EventBus` znajduje się obecnie pod ścieżką `apps/noven-app/src-tauri/src/events/mod.rs`.

## Kontekst
Zgodnie z audytem architektury oraz specyfikacją współpracy wielu agentów (`AGENTS.md` P4), brakowało śledzenia tożsamości autora zmian (`source`) oraz centralnej szyny zdarzeń. Zdarzenia emitowane przez komendy Tauri docierały tylko do WebView, a zdarzenia z REST API były emitowane wybiórczo. W efekcie agenci CLI byli odcięci od zmian wprowadzanych przez człowieka w UI, a UI nie zawsze reagowało na operacje agentów w tle.

## Decyzja
Implementujemy ujednoliconą szynę zdarzeń [`EventBus`](../../apps/noven-app/src-tauri/src/events/mod.rs):
1. **Enum `Source`**:
   Identyfikuje pochodzenie każdej akcji w systemie:
   - `Ui` – interfejs graficzny użytkownika (człowiek).
   - `Freebuff`, `Kimi`, `Antigravity`, `Qodex`, `Novus` – dedykowane narzędzia i agenci AI CLI.
   - `NvtEditor` – edytor dokumentów NovumText (przełączanie checkboxów inline).
   - `Mcp` – serwer protokołu kontekstowego modelu.
   - `System` – mechanizmy automatyczne (np. watcher dysku, import).
2. **Enum `DomainEvent`**:
   Ściśle typowane zdarzenia domenowe dla zadań, notatek, sprintów i projektów (`TaskCreated`, `TaskMoved`, `NoteUpdated`, etc.).
3. **Podwójny kanał rozgłoszeniowy**:
   Każde wywołanie `event_bus.publish(event)` automatycznie:
   - Wysyła zdarzenie do kanału WebSocket (`tokio::sync::broadcast`) dla podłączonych klientów CLI/agentów.
   - Emituje zdarzenie do okien Tauri IPC (`AppHandle::emit`), umożliwiając natychmiastowe odświeżenie widoków SolidJS.

## Konsekwencje
### Pozytywne
- Pełna dwukierunkowa synchronizacja w czasie rzeczywistym między człowiekiem w UI a agentami w terminalu.
- Możliwość audytowania zmian i analizy wskaźnika asysty AI w historii projektu (`source` zapisywany w `tasks` i `task_movements`).
- Bezpieczeństwo typów — usunięto rozproszone hardcodowane stringi eventów.

### Negatywne / Trade-offs
- Konieczność buforowania wiadomości w kanale broadcast (ustalono bufor na 200 zdarzeń).

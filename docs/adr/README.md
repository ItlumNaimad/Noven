# Architecture Decision Records (ADRs) — Noven

Dokumentacja kluczowych decyzji architektonicznych podjętych podczas rozwoju i audytu aplikacji Noven (Tauri v2 + Rust + SolidJS + SQLite).

## Spis ADR-ów

| ADR | Tytuł | Status | Data |
|---|---|:---:|:---:|
| [ADR-0001](file:///c:/Users/naimad/Documents/Noven/docs/adr/ADR-0001-sqlite-single-writer-pool.md) | SQLite: Model pojedynczego writera w transakcji oraz pula czytelników query_only | Zaakceptowany | 2026-10-21 |
| [ADR-0002](file:///c:/Users/naimad/Documents/Noven/docs/adr/ADR-0002-domain-services-layer.md) | Wydzielenie warstwy serwisów domenowych (services/) i adapterów IPC/REST | Zaakceptowany | 2026-10-21 |
| [ADR-0003](file:///c:/Users/naimad/Documents/Noven/docs/adr/ADR-0003-typed-event-bus-and-multi-agent-source.md) | Typowany EventBus z DomainEvent i śledzeniem autorstwa zmian (Source) | Zaakceptowany | 2026-10-21 |
| [ADR-0004](file:///c:/Users/naimad/Documents/Noven/docs/adr/ADR-0004-task-identifiers-and-short-id-safety.md) | Identyfikatory zadań: Pełne UUID i ochrona unikalności short_id | Zaakceptowany | 2026-10-21 |
| [ADR-0005](file:///c:/Users/naimad/Documents/Noven/docs/adr/ADR-0005-vault-sync-hashes-and-conflict-avoidance.md) | Vault: Deduplikacja nazw notatek, sumy kontrolne sync_hashes.json i eliminacja pętli echo-import | Zaakceptowany | 2026-10-21 |

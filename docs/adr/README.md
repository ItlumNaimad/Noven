# Architecture Decision Records (ADRs) — Noven

Dokumentacja kluczowych decyzji architektonicznych podjętych podczas rozwoju i audytu aplikacji Noven (Tauri v2 + Rust + SolidJS + SQLite).

> [!NOTE]
> Decyzje `ADR-0001`–`ADR-005` powstały przed migracją repozytorium do struktury Monorepo (`0.9.4-beta-0.5`). Dawne odniesienia do `src-tauri/src/` odpowiadają obecnie katalogom [`apps/noven-app/src-tauri/src/`](../../apps/noven-app/src-tauri/src/) oraz wydzielonym crate'om [`crates/noven-core/`](../../crates/noven-core/) i [`crates/noven-nvt-core/`](../../crates/noven-nvt-core/).

## Spis ADR-ów

| ADR | Tytuł | Status | Data |
|---|---|:---:|:---:|
| [ADR-0001](ADR-0001-sqlite-single-writer-pool.md) | SQLite: Model pojedynczego writera w transakcji oraz pula czytelników `query_only` | Zaakceptowany | 2026-10-21 |
| [ADR-0002](ADR-0002-domain-services-layer.md) | Wydzielenie warstwy serwisów domenowych (`services/`) i adapterów IPC/REST | Zaakceptowany | 2026-10-21 |
| [ADR-0003](ADR-0003-typed-event-bus-and-multi-agent-source.md) | Typowany `EventBus` z `DomainEvent` i śledzeniem autorstwa zmian (`Source`) | Zaakceptowany | 2026-10-21 |
| [ADR-004](ADR-004-task-identifiers-and-short-id-safety.md) | Identyfikatory zadań: Pełne UUID i ochrona unikalności `short_id` | Zaakceptowany | 2026-10-21 |
| [ADR-005](ADR-005-vault-sync-hashes-and-conflict-avoidance.md) | Vault: Deduplikacja nazw notatek, sumy kontrolne `sync_hashes.json` i eliminacja pętli echo-import | Zaakceptowany | 2026-10-21 |

# AGENTS.md — System Współpracy Agentów AI

> **Wersja:** 1.1 (zaktualizowano pod Monorepo `0.9.4-beta-0.5`)  
> **Data:** 2026-12-13 *(pierwotna analiza: 2026-07-23)*  
> **Status:** Protokół aktywny — część luk z sekcji 2 (`P1`, `P3`, `P4`, `P7`, `P11`, `4.3`–`4.5`) jest już wdrożona w kodzie

> [!NOTE]
> **Aktualny stan wdrożenia (`0.9.4-beta-0.5`):**
> - **Wdrożone:** lokalny serwer Axum + WebSocket `EventBus` (`apps/noven-app/src-tauri/src/api_server/`, `events/mod.rs`, `.api_port` + `.api_token`), model SQLite *Single-Writer* (`Mutex<Connection>`) + czytelnicy `query_only` (`noven-core::ro_db`), śledzenie `source`, enum `Priority`, cross-platformowe ścieżki (`dirs::data_dir()` / `NOVEN_HOME`), blokady `.lock.json` z TTL i egzekwowanie granic domen przez `scripts/boundary-check.mjs`, `mcp-server/index.js` oraz `.githooks/`.
> - **Kontekst historyczny:** Sekcja 2 zachowuje pierwotny rejestr problemów z analizy `v1.0` jako punkt odniesienia; w praktyce deweloperskiej stosuj komendy monorepo (`npm run tauri dev`, `npm run verify`, `npm run check:boundaries`, `npm run push`).

---

## Spis Treści

1. [Wprowadzenie — Filozofia Współpracy](#1-wprowadzenie--filozofia-współpracy)
2. [Analiza Architektury — Znalezione Problemy](#2-analiza-architektury--znalezione-problemy)
3. [Role Agentów AI CLI](#3-role-agentów-ai-cli)
4. [Specyfikacja Współpracy](#4-specyfikacja-współpracy)
5. [Protokół Komunikacji Lokalnej](#5-protokół-komunikacji-lokalnej)
6. [Integracja z GIT](#6-integracja-z-git)
7. [Zarządzanie Konfliktami](#7-zarządzanie-konfliktami)
8. [Tauri v2: Permission System dla API Servera](#8-tauri-v2-permission-system-dla-api-servera)
9. [Security & Sandboxing](#9-security--sandboxing)
10. [Szybki Start — Jak Użyć Każdego CLI](#10-szybki-start--jak-użyć-każdego-cli)

---

## 1. Wprowadzenie — Filozofia Współpracy

Noven to desktopowa aplikacja do zarządzania projektami zbudowana na Tauri + Rust + SolidJS + SQLite.
Jej unikalną cechą jest format **NovumText (.nvt)** — aktywny dokument reagujący na bazę danych projektu.

Aplikacja jest projektowana jako **offline-first, single-user**. Aby umożliwić pracę z wieloma AI CLI tools
(Freebuff CLI, Qodex CLI, Kimi CLI, Antigravity CLI), konieczne jest dodanie **warstwy abstrakcji komunikacyjnej**
ponieważ bazowa architektura Tauri IPC (invoke/listen/emit) jest zamknięta w WebView i nieosiągalna z CLI.

### Cel AGENTS.md

1. Zdefiniować **role i odpowiedzialności** każdego CLI toola w ekosystemie Noven
2. Wskazać **luki w architekturze** i zaproponować konkretne łatki
3. Ustanowić **protokół współpracy** — jak CLI narzędzia komunikują się ze sobą i z Novenem
4. Opisać **scenariusze użycia** i dobre praktyki dla developerów

---

## 2. Analiza Architektury — Znalezione Problemy

Poniższe problemy zostały zidentyfikowane podczas analizy README.md (dokumentacja projektowa Noven v1.0).
Każdy problem ma przypisany poziom **krytyczności** i **rekomendację**.

### 🔴 P1 — Krytyczne: Brak warstwy API dla CLI

| Pole           | Opis |
|----------------|------|
| **Problem**    | Tauri IPC (invoke/listen/emit) działa tylko między WebView a Rust backendem. CLI tools nie mogą wywoływać komend Tauri ani subskrybować eventów. |
| **Skutek**     | CLI tools nie mogą czytać/zapisywać danych projektu, tworzyć tasków, modyfikować .nvt, ani reagować na zmiany. Są ślepe i głuche. |
| **Rozwiązanie** | Dodać **lokalny serwer HTTP/WebSocket** (np. na porcie losowym, z auth tokenem w pliku `~/.noven/.api_token`) uruchamiany razem z aplikacją. Serwer wystawia REST API + WebSocket dla eventów. |

### 🔴 P2 — Krytyczne: Race conditions na plikach .nvt

| Pole           | Opis |
|----------------|------|
| **Problem**    | Użycie `notify = "6"` crate do file watchingu na Windows (win32) ma znane problemy z niezawodnością. Gdy wiele CLI tools jednocześnie modyfikuje .nvt, mogą wystąpić race conditions. |
| **Skutek**     | Częściowe zapisy, utrata danych, nieskończone pętle sync (CLI → zapis pliku → watcher → event → CLI → znowu zapis). |
| **Rozwiązanie** | 1) Zastąpić `notify` crate przez `watcher-api` z Tauri 2 (stabilniejszy na Windows). 2) Wprowadzić **file locking** (flock/lockf) na plikach .nvt. 3) Dodać **debounce** (min. 500ms) dla eventów file watchingu. |

### 🔴 P3 — Krytyczne: SQLite + "Pool" to antypattern

| Pole           | Opis |
|----------------|------|
| **Problem**    | Architektura zakłada "pool" w `connection.rs`. SQLite nie wspiera współbieżnych zapisów (tylko jeden writer na raz). Pool dla SQLite to symptom myślenia w kategoriach PostgreSQL. |
| **Skutek**     | `SQLITE_BUSY` przy próbie równoległych zapisów, deadlocki, spowolnienia. |
| **Rozwiązanie** | Użyć **pojedyncze połączenie write + wiele read-only** z `rusqlite::Connection` + `Mutex<Connection>` dla write. Dla readerów: osobne read-only connection z `PRAGMA query_only = true`. |

### 🟠 P4 — Wysoki: Brak tożsamości zmian (author tracking)

| Pole           | Opis |
|----------------|------|
| **Problem**    | Nie ma kolumny `modified_by` ani `source` w żadnej tabeli. Nie wiadomo czy zmianę zrobił człowiek przez UI, czy AI przez CLI. |
| **Skutek**     | Niemożliwe audytowanie, cofanie tylko zmian AI, mierzenie "AI assistance ratio". |
| **Rozwiązanie** | Dodać do `tasks`, `notes`, `task_movements` pole `source TEXT DEFAULT 'ui'` (możliwe wartości: `ui`, `freebuff`, `kimi`, `antigravity`, `qodex`). |

### 🟠 P5 — Wysoki: Undo/Redo w SQLite = ryzyko pętli

| Pole           | Opis |
|----------------|------|
| **Problem**    | `undo_history` tabela w SQLite. Operacja undo cofa zmiany w bazie, ale sama zmienia tabelę undo_history. CLI tools mogą robić zmiany poza mechanizmem undo. |
| **Skutek**     | Niespójny stan undo po zmianach z CLI, brak możliwości cofnięcia operacji AI. |
| **Rozwiązanie** | 1) CLI tools **muszą** używać API do raportowania swoich akcji. 2) Undo dla CLI: push reverse action do osobnego stosu. 3) Dodać `is_ai_generated` do undo_history. |

### 🟠 P6 — Wysoki: Brak cache warstwy dla grafu powiązań

| Pole           | Opis |
|----------------|------|
| **Problem**    | Graf powiązań build on-demand. Jeśli CLI tools wielokrotnie pytają o ten sam graf (np. Freebuff do analizy zależności), będzie niepotrzebnie przebudowywany. |
| **Skutek**     | Spowolnienie, zwiększone zużycie CPU, dłuższy czas odpowiedzi CLI. |
| **Rozwiązanie** | Dodać **in-memory cache** (np. `lru` crate) dla grafu z TTL = 30s. Cache invalidowany gdy zmieni się notes/note_links. Dla CLI: opcjonalny parametr `cache_buster` w API. |

### 🟡 P7 — Średni: Priority to magic number

| Pole           | Opis |
|----------------|------|
| **Problem**    | `priority INTEGER DEFAULT 0` z zakresem 0-4 (0=none, 4=critical). Brak enum, brak mapowania na nazwy. Różne CLI tools mogą interpretować inaczej (np. jeden uzna 0=low, inny 0=none). |
| **Skutek**     | Niespójne sortowanie, trudności w integracji z narzędziami zewnętrznymi. |
| **Rozwiązanie** | Zastąpić INTEGER przez TEXT z enum: `'none' | 'low' | 'medium' | 'high' | 'critical'` lub dodać widok mapujący. |

### 🟡 P8 — Średni: Notify crate na Windows jest zawodny

| Pole           | Opis |
|----------------|------|
| **Problem**    | `notify = "6"` crate ma [znane problemy](https://github.com/notify-rs/notify/issues?q=is%3Aissue+windows) na Windows: opóźnione eventy, brak eventów dla rename na niektórych dyskach, problemy z sieciowymi dyskami. |
| **Skutek**     | Hot-reload .nvt nie działa niezawodnie, CLI tools mogą operować na nieaktualnych danych. |
| **Rozwiązanie** | 1) Użyć `watcher` API z Tauri 2 (bardziej stabilne). 2) Dodać polling fallback co 2s. 3) Dla CLI: zawsze waliduj hash pliku przed operacją. |

### 🟡 P9 — Średni: Brak pliku konfiguracyjnego projektu

| Pole           | Opis |
|----------------|------|
| **Problem**    | CLI tools muszą wiedzieć z którym projektem Noven pracują, ale nie ma pliku `noven.json`/`.novenconfig` w katalogu projektu. |
| **Skutek**     | Każdy CLI tool musi sam odkrywać projekt przez `~/.noven/projects/` co jest powolne i kruche. |
| **Rozwiązanie** | Dodać opcjonalny `noven.json` w projekcie: `{ "project_id": "...", "api_port": 0 }`. CLI tools czytają ten plik by połączyć się z API. |

### 🔴 P13 — Krytyczne: Dual-write między .nvt a SQLite

| Pole           | Opis |
|----------------|------|
| **Problem**    | Architektura mówi "SQLite jest jedynym źródłem prawdy", ale `.nvt` również przechowuje dane tasków przez `@task{}` anotacje. To tworzy **dual-write problem**: parser NVT musi zapisać task do SQLite, ale także zaktualizować plik .nvt na dysku. Jeśli jedna z tych operacji się nie powiedzie (crash, brak uprawnień, konflikt), dane się desynchronizują. Dla CLI tools które modyfikują .nvt bezpośrednio (np. sed/awk/skrypt), problem jest jeszcze większy — mogą pominąć SQLite całkowicie. |
| **Skutek**     | • Desynchronizacja między .nvt a SQLite<br>• Taski istnieją w kanbanie ale checkbox w .nvt nie jest zaktualizowany<br>• Odwrotnie: checkbox z `@task{id=...}` wskazuje na nieistniejący task<br>• CLI tools tworzą "widma" — taski tylko w pliku bez wpisu w bazie |
| **Rozwiązanie** | 1) Wprowadzić **jednokierunkowy sync**: tylko baza danych może być źródłem prawdy. .nvt na dysku to zawsze rendering/binding.<br>2) Przy starcie Noven: skanuj wszystkie .nvt i waliduj referencje `@task{}` → uszkodzone linki oznacz flagą `broken_sync`.<br>3) CLI tools **muszą używać REST API** do wszystkich CRUD operacji. Nigdy nie edytują .nvt ręcznie jeśli chcą zmienić stan taska.<br>4) Dodać kolumnę `sync_status` do `tasks`: `'synced' | 'pending_nvt_update' | 'orphaned' | 'conflict'`.<br>5) Przy wykryciu konfliktu: wyświetl modal/notification "Task X jest zdesynchronizowany. Kliknij by wybrać wersję." |

### 🟡 P10 — Średni: Cross-project bindings zbyt restrykcyjne

| Pole           | Opis |
|----------------|------|
| **Problem**    | Dokument mówi: "Plik .nvt może zawierać live bindings TYLKO do swojego projektu." W praktyce projekty (np. mikroserwisy) mają cross-cutting concerns. |
| **Skutek**    | Użytkownicy będą omijać to ograniczenie ręcznie, tworząc niespójności. |
| **Rozwiązanie** | Dodać opcjonalne cross-project bindings: `kanban{project=inny-projekt, group=api}`. Domyślnie wyłączone. CLI tools mogą zarządzać tymi bindingami. |

### 🟡 P11 — Niski: Ścieżki Windows vs Unix

| Pole           | Opis |
|----------------|------|
| **Problem**    | Użycie `~/.noven/` jest Unix-centryczne. Na Windows standard to `%APPDATA%/noven`. |
| **Skutek**     | CLI tools na Windows zapisują w złym miejscu. |
| **Rozwiązanie** | Użyć `tauri::api::path::app_data_dir()` lub `dirs::data_dir()` który działa cross-platform. Dla CLI: dodać zmienną środowiskową `NOVEN_HOME`. |

### 🟢 P12 — Obserwacja: daily_stats może być niespójne

| Pole           | Opis |
|----------------|------|
| **Problem**    | Prekalkulowane `daily_stats` nie są recalculated gdy CLI tools dodają backdated taski lub zmieniają historię. |
| **Skutek**    | Wykresy pokazują nieprawidłowe dane dla przeszłych dni. |
| **Rozwiązanie** | Dodać `PRAGMA recursive_triggers` + trigger recalculacji daily_stats przy insert/update/delete na tasks z `completed_at`. Dla CLI: API zawsze zwraca świeże dane. |

---

## 3. Role Agentów AI CLI

Każdy z czterech CLI tools ma unikalne mocne strony.
Poniżej definiujemy ich **role** w ekosystemie Noven.

### 3.1 Freebuff CLI — Orchestrator

| Atrybut | Wartość |
|---------|---------|
| **Rola** | **Główny orchestrator AI** — planowanie, koordynacja, kodowanie |
| **Mocne strony** | Subagenty (code-reviewer, file-picker, browser-use), wsparcie wielu modeli (Deepseek, Kimi, GLM), darmowy |
| **Zadania w Noven** | • Implementacja nowych funkcji (Rust backend + SolidJS frontend)<br>• Code review PR-ów<br>• Refaktoring architektury<br>• Integracja API dla CLI<br>• Debugowanie i testowanie |
| **Użycie** | `freebuff` (interactive) lub `freebuff --task "dodaj nową kolumnę kanban"` |
| **Rola w zespole** | Tech lead / Senior developer |

**Subagenty Freebuff w kontekście Noven:**
- `code-reviewer-deepseek-flash` — review zmian w Rust/SolidJS
- `file-picker` — znajdowanie właściwych plików w projekcie
- `researcher-web` / `researcher-docs` — research dokumentacji bibliotek
- `browser-use` — testowanie UI Noven w WebView
- `basher` — uruchamianie testów i kompilacji

### 3.2 Kimi CLI — Specjalista od Backendu

| Atrybut | Wartość |
|---------|---------|
| **Rola** | **Backend specialist** — Rust, SQLite, parser NVT |
| **Mocne strony** | Silny w zadaniach technicznych, tani, dobry dla zadań batch |
| **Zadania w Noven** | • Implementacja parsera NovumText (lexer → AST → HTML)<br>• Optymalizacja zapytań SQLite<br>• Implementacja lokalnego API serwera<br>• Implementacja WebSocket event bus<br>• Integracja z bazą danych |
| **Użycie** | `kimi` (interactive) lub `kimi --task "zaimplementuj lexer dla .nvt"` |
| **Rola w zespole** | Backend developer / Rust specialist |

### 3.3 Antigravity CLI — Architekt Rozwiązań

| Atrybut | Wartość |
|---------|---------|
| **Rola** | **Architect & Multi-agent commander** — wielowątkowe zadania, deep analysis |
| **Mocne strony** | Wiele agentów równolegle, background taski, Google infra, szybki (Go) |
| **Zadania w Noven** | • Projektowanie architektury API dla CLI<br>• Implementacja warstwy komunikacyjnej (REST + WebSocket)<br>• Analiza wydajności i refaktoring<br>• Implementacja pluginu d3-force do grafu powiązań<br>• Zarządzanie dużymi refaktorami |
| **Użycie** | `antigravity` lub `antigravity --background "refaktor architektury bazy danych"` |
| **Rola w zespole** | Architect / Senior full-stack |

### 3.4 Qodex CLI — Tester API

| Atrybut | Wartość |
|---------|---------|
| **Rola** | **API Tester & QA** — ciągłe testowanie endpointów |
| **Mocne strony** | Automatyzacja testów API, raportowanie, CI/CD integration |
| **Zadania w Noven** | • Testowanie lokalnego API serwera Noven<br>• Testowanie WebSocket eventów<br>• Walidacja poprawności danych w SQLite<br>• Testowanie parsera NVT (boundary cases)<br>• Integracja z CI/CD pipeline |
| **Użycie** | `qodex test --collection noven-api-tests.json` |
| **Rola w zespole** | QA Engineer / API tester |

---

## 4. Specyfikacja Współpracy

### 4.1 Przepływ Pracy z Wieloma CLI

```mermaid
sequenceDiagram
    participant Dev as Developer
    participant FB as Freebuff CLI
    participant AG as Antigravity CLI
    participant KM as Kimi CLI
    participant QD as Qodex CLI
    participant NV as Noven App
    
    Note over Dev,QD: Faza 1: Architektura
    Dev->>AG: Zaprojektuj API serwer dla CLI
    AG->>NV: Modyfikuje apps/noven-app/src-tauri/ (serwer HTTP)
    AG-->>Dev: Gotowe! Serwer na porcie 48901
    
    Note over Dev,QD: Faza 2: Implementacja backendu
    Dev->>KM: Zaimplementuj parser NVT
    KM->>NV: Modyfikuje crates/noven-nvt-core/
    KM-->>Dev: Parser gotowy, testy przechodzą
    
    Note over Dev,QD: Faza 3: Implementacja frontendu
    Dev->>FB: Zaimplementuj widok grafu
    FB->>NV: Modyfikuje apps/noven-app/src/components/graph/
    FB-->>Dev: Gotowe, przejrzyj proszę
    
    Note over Dev,QD: Faza 4: Testowanie
    Dev->>QD: Przetestuj API Noven
    QD->>NV: Wykonuje testy endpointów
    QD-->>Dev: 18/20 testów OK, 2 błędy
    
    Note over Dev,QD: Faza 5: Debugowanie
    Dev->>FB: Fix błędów z raportu Qodex
    FB->>NV: Naprawia błędy
    FB-->>Dev: Gotowe!
```

### 4.2 Zasady Współpracy

```
1. JEDEN GŁÓWNY AGENT NA RAZ
   - Tylko jeden CLI tool może modyfikować pliki w danym momencie.
   - Użyj flagi `--lock` przed rozpoczęciem (rezerwuje subdir lub plik).
   - Freebuff (orchestrator) zarządza kolejką zadań.

2. KOMUNIKUJ ZMIANY PRZEZ API
   - Nie modyfikuj na ślepo .nvt ani bazy danych.
   - Używaj lokalnego API Noven do wszystkich CRUD operacji.
   - Jeśli API nie istnieje → zgłoś do orkiestratora (Freebuff).

3. RAPORTUJ CO ZROBIŁEŚ
   - Każdy CLI tool po zakończeniu zadania zapisuje raport:
     → `~/.noven/logs/{tool}-{timestamp}.json`
   - Format: `{ tool, action, files_changed, duration_ms, success }`

4. NIE NADPISUJ CUDZYCH ZMIAN
   - Sprawdź czy plik się zmienił od ostatniego odczytu (sprawdzaj hash).
   - Jeśli plik ma hash inny niż oczekiwany → abort i raport.

5. UŻYWAJ TEJ SAMEJ KONWENCJI KODU
   - Rust: rustfmt + clippy (strict mode)
   - TypeScript: prettier + eslint (solidjs-tsx rules)
   - SQL: snake_case + nazwy tabel w plural
```

### 4.3 System Lockowania

Aby uniknąć konfliktów w monorepo Noven, wprowadzamy system lockowania oparty na plikach `.lock` / `.lock.json` w `~/.noven/locks/` (lub `%APPDATA%/noven/locks/` na Windows; z nadpisaniem przez `NOVEN_LOCKS_DIR`):

```bash
# Rezerwacja zasobów monorepo przez CLI tool
~/.noven/locks/
├── crates_noven-nvt-core.lock.json      → { "resource": "crates/noven-nvt-core/", "locked_by": "kimi", "until": "2026-12-13T15:00Z" }
├── apps_noven-app_src-tauri.lock.json   → { "resource": "apps/noven-app/src-tauri/", "locked_by": "antigravity", "until": "..." }
├── apps_noven-app_src.lock.json         → { "resource": "apps/noven-app/src/", "locked_by": "freebuff", "until": "..." }
└── mcp-server.lock.json                 → { "resource": "mcp-server/", "locked_by": "qodex", "until": "..." }
```

**Zasady:**
- Lock wygasa automatycznie po 2h (TTL) — wygasłe locki są automatycznie ignorowane/usuwane przez `scripts/boundary-check.mjs`, `noven-core::locks` oraz `mcp-server`.
- Obsługiwane są oba schematy locków: `{ resource, locked_by, until }` (API/Rust) oraz `{ path, locked_by, expires_at, files }` (CLI/AGENTS).
- Lock można override z flagą `--force`.
- Freebuff (orchestrator) ma prawo anulować lock innego agenta po potwierdzeniu przez dewelopera.

### 4.4 Event Bus dla CLI

Każdy CLI tool subskrybuje eventy przez WebSocket:

```typescript
// Typy eventów
interface NovenEvent {
  type: 'task.created' | 'task.moved' | 'task.updated' | 'task.deleted'
      | 'note.created' | 'note.updated' | 'note.deleted'
      | 'sprint.started' | 'sprint.ended'
      | 'project.opened' | 'project.closed'
      | 'nvt.file_changed' | 'nvt.sync_required';
  payload: Record<string, unknown>;
  source: 'ui' | 'freebuff' | 'kimi' | 'antigravity' | 'qodex';
  timestamp: string; // ISO 8601
}
```

**Flow CLI → Noven:**
1. CLI wywołuje REST endpoint (np. `POST /api/tasks`)
2. Noven API zapisuje do bazy, emituje WebSocket event
3. Inne CLI (i UI Noven) dostają event i reagują

### 4.5 Monorepo Domain Ownership & Boundary Matrix

Aby wieloagentowe prace równoległe między **Noven App**, **Noven IDE**, współdzielonymi crate'ami Rust, pakietami JS/TS oraz serwisami nie powodowały kolizji, każda ścieżka repozytorium należy do jawnej domeny własnościowej egzekwowanej automatycznie przez `scripts/boundary-check.mjs`, `.githooks/pre-commit`, `scripts/verify-and-push.mjs` oraz CI:

| Domain ID | Owned Paths / Globs | Primary Agent Role | Lock Resource Prefix (`~/.noven/locks/`) |
| :--- | :--- | :--- | :--- |
| `noven-app-frontend` | `apps/noven-app/src/**`, `apps/noven-app/index.html`, `apps/noven-app/public/**`, `apps/noven-app/vite.config.ts`, `apps/noven-app/vitest.config.ts`, `apps/noven-app/tsconfig*.json`, `apps/noven-app/package.json` | `freebuff` (UI) | `apps/noven-app/src/` |
| `noven-app-backend` | `apps/noven-app/src-tauri/**` | `antigravity` (API/arch), `kimi` (DB/sync) | `apps/noven-app/src-tauri/` |
| `noven-ide-frontend` | `apps/noven-ide/src/**`, `apps/noven-ide/index.html`, `apps/noven-ide/vite.config.ts`, `apps/noven-ide/vitest.config.ts`, `apps/noven-ide/tsconfig*.json`, `apps/noven-ide/package.json` | `freebuff` (IDE UI) | `apps/noven-ide/src/` |
| `noven-ide-backend` | `apps/noven-ide/src-tauri/**` | `antigravity` / `kimi` | `apps/noven-ide/src-tauri/` |
| `noven-photo-frontend` | `apps/noven-photo/src/**`, `apps/noven-photo/public/**`, `apps/noven-photo/index.html`, `apps/noven-photo/vite.config.ts`, `apps/noven-photo/vitest.config.ts`, `apps/noven-photo/tsconfig*.json`, `apps/noven-photo/package.json` | Team 4 (`freebuff` / Photo UI) | `apps/noven-photo/src/` |
| `noven-photo-backend` | `apps/noven-photo/src-tauri/**` | Team 4 (`antigravity` / `kimi` Photo backend) | `apps/noven-photo/src-tauri/` |
| `shared-rust-nvt` | `crates/noven-nvt-core/**` | `kimi` (NVT parser) | `crates/noven-nvt-core/` |
| `shared-rust-core` | `crates/noven-core/**` | `antigravity` (Core contracts) | `crates/noven-core/` |
| `shared-ui-tokens` | `packages/noven-ui-tokens/**` | `freebuff` (Design tokens) | `packages/noven-ui-tokens/` |
| `shared-editor` | `packages/noven-editor/**` | `freebuff` (CM6 editor) | `packages/noven-editor/` |
| `marketplace-api` | `services/marketplace-api/**` | `kimi` / `antigravity` | `services/marketplace-api/` |
| `mcp-server` | `mcp-server/**` | `antigravity` / `qodex` | `mcp-server/` |
| `ci-infra` | `.github/**`, `scripts/**`, `.githooks/**`, `Cargo.toml`, `Cargo.lock`, `package.json`, `package-lock.json`, `tsconfig.base.json`, `.gitignore`, `.gitattributes` | Orchestrator / `antigravity` | `scripts/` |
| `docs-agents` | `docs/**`, `.agents/**`, `README.md`, `CHANGELOG.md`, `LICENSE`, `*.md`, `*.nvt` | All (non-code docs) | `docs/` |

**Zasady izolacji granic:**
- Gałęzie jednodomenowe (`ui/*`, `backend/*`, `nvt/*`, `mcp/*`, `docs/*` oraz 3-segmentowe `{tool}/ui/*`, `{tool}/backend/*`, `{tool}/nvt/*`, `{tool}/mcp/*`, `{tool}/docs/*`) muszą modyfikować wyłącznie pliki w swoich domenach (zawsze dozwolone jest również `docs-agents`), chyba że ustawiono `--allow-multi-domain` / `NOVEN_ALLOW_MULTI_DOMAIN=1`.
- Gdy ustawiono `--scope <domeny>` lub `NOVEN_AGENT_SCOPE=<domeny>`, agent może modyfikować wyłącznie zadeklarowane domeny (plus `docs-agents`).
- Gdy ustawiono `--enforce-single-domain` lub `NOVEN_ENFORCE_SINGLE_DOMAIN=1`, nawet na gałęziach orkiestracyjnych (`feat/*`, `fix/*`, `refactor/*`, `{tool}/feat/*`) niedozwolone jest jednoczesne dotykanie więcej niż jednej domeny kodu.

---

## 5. Protokół Komunikacji Lokalnej

Ponieważ Tauri IPC nie jest dostępny z CLI, definiujemy **lokalny protokół REST + WebSocket**.

### 5.1 Lokalny Serwer API

```
Nowy moduł: apps/noven-app/src-tauri/src/api_server/
├── mod.rs
├── server.rs              # HTTP server (actix-web lub axum)
├── routes/
│   ├── mod.rs
│   ├── tasks.rs           # CRUD tasków
│   ├── projects.rs        # CRUD projektów
│   ├── notes.rs           # CRUD notatek + .nvt
│   ├── sprints.rs         # CRUD sprintów
│   ├── columns.rs         # CRUD kolumn kanban
│   ├── graph.rs           # Graf powiązań
│   ├── charts.rs          # Dane do wykresów
│   └── system.rs          # Health check, status, locki
├── ws.rs                  # WebSocket handler dla eventów
├── auth.rs                # Token-based auth
└── middleware.rs           # Logging, CORS, rate limiting
```

### 5.2 Szczegóły Techniczne

```rust
// Propozycja konfiguracji serwera API
use axum::{
    routing::{get, post, put, delete, patch},
    Router,
};

pub fn create_api_router(state: AppState) -> Router {
    Router::new()
        // System
        .route("/api/health", get(health_check))
        .route("/api/status", get(get_status))
        // Tasks
        .route("/api/projects/:pid/tasks", get(list_tasks).post(create_task))
        .route("/api/projects/:pid/tasks/:tid", get(get_task).put(update_task).delete(delete_task))
        .route("/api/projects/:pid/tasks/:tid/move", post(move_task))
        // Projects
        .route("/api/projects", get(list_projects).post(create_project))
        .route("/api/projects/:pid", get(get_project).put(update_project).delete(delete_project))
        // Notes
        .route("/api/projects/:pid/notes", get(list_notes).post(create_note))
        .route("/api/projects/:pid/notes/:nid", get(get_note).put(update_note).delete(delete_note))
        // Graph
        .route("/api/projects/:pid/graph", get(get_project_graph))
        .route("/api/graph", get(get_global_graph))
        // Charts
        .route("/api/projects/:pid/charts/:chart_type", get(get_chart_data))
        // WebSocket
        .route("/ws", get(ws_handler))
        .layer(AuthLayer)
        .layer(CorsLayer::permissive())
}
```

### 5.3 Autoryzacja

```bash
# Token zapisywany przy starcie Noven
~/.noven/.api_token
# Zawiera: "noven_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"

# CLI tools czytają token z pliku lub zmiennej środowiskowej
export NOVEN_API_TOKEN="noven_xxxxxxxxxxxx"
export NOVEN_API_URL="http://127.0.0.1:48901"

# Użycie w API
curl -H "Authorization: Bearer ${NOVEN_API_TOKEN}" \
     http://127.0.0.1:48901/api/health
```

### 5.4 Port i Odkrywanie

Serwer API uruchamia się na **dynamicznym porcie** (aby uniknąć kolizji).

**Problem z port discovery przez plik:**
Zapis `~/.noven/.api_port` jest podatny na desynchronizację (crash Noven bez cleanup, restart, drugi proces).

**Zalecana strategia (priority order):**

| Metoda | Zalety | Wady |
|--------|--------|------|
| **Unix socket / Windows named pipe** | Brak kolizji portów, bezpieczniejszy, nie wymaga otwierania portu TCP | Bardziej skomplikowana implementacja, nie wszystkie HTTP klienty wspierają |
| **Połączenie stdout pipe** | 100% niezawodne — Noven wypisuje port na stdout po starcie | Wymaga uruchamiania Noven przez wrapper CLI, nie działa jeśli Noven startuje osobno |
| **Plik `.api_port` + heartbeat** | Proste w implementacji, dobre dla dev | Ryzyko desynchronizacji przy crashu |
| **mDNS / zeroconf** | Automatyczne odkrywanie w sieci localhost | Złożoność, rzadko używane na Windows |

**Rekomendacja dla MVP:** Plik `.api_port` + heartbeat co 30s (Noven zapisuje timestamp w pliku, CLI sprawdza czy jest aktualny).

```bash
# Odczytaj port (z walidacją heartbeat)
if [ -f ~/.noven/.api_port ]; then
  source ~/.noven/.api_port  # export NOVEN_API_PORT=48901
  HEARTBEAT=$(cat ~/.noven/.api_heartbeat)
  NOW=$(date +%s)
  if [ $((NOW - HEARTBEAT)) -gt 60 ]; then
    echo "Noven API nie odpowiada (ostatni heartbeat > 60s temu)"
    exit 1
  fi
fi
```

### 5.5 Kompletny Schemat API (Przykład)

```typescript
// POST /api/projects/:pid/tasks
// Request Body:
{
  "title": "Zaimplementować parser NVT",
  "column_id": "uuid-kolumny",
  "priority": "high",  // none | low | medium | high | critical
  "group_slugs": ["backend", "parser-nvt"],
  "description": "Należy zaimplementować lexer i parser...",
  "estimated_hours": 8.0,
  "due_date": "2026-07-30",
  "source": "kimi"  // które CLI stworzyło task
}

// Response (201 Created):
{
  "id": "uuid-tasku",
  "title": "Zaimplementować parser NVT",
  "column_id": "uuid-kolumny",
  "column_name": "To Do",
  "column_color": "#3b82f6",
  "priority": "high",
  "sort_order": 1,
  "groups": [
    { "id": "uuid", "name": "Backend", "slug": "backend" },
    { "id": "uuid", "name": "Parser NVT", "slug": "parser-nvt" }
  ],
  "created_at": "2026-07-23T12:00:00Z",
  "source": "kimi"
}

// GET /api/projects/:pid/tasks
// Query params: column_id, group_slug, sprint_id, priority, is_active, search, limit, offset
// Response (200 OK):
{
  "total": 42,
  "offset": 0,
  "limit": 20,
  "items": [
    {
      "id": "...",
      "title": "...",
      "column": { "id": "...", "name": "To Do", "color": "#3b82f6" },
      "priority": "high",
      "is_active": false,
      "created_at": "...",
      "source": "kimi"
    }
  ]
}

// POST /api/projects/:pid/tasks/:tid/move
// Request Body:
{
  "target_column_id": "uuid-kolumny-done",
  "sort_order": 0,
  "source": "freebuff"
}

// Response (200 OK):
{
  "id": "uuid-tasku",
  "column_id": "uuid-kolumny-done",
  "completed_at": "2026-07-23T12:30:00Z",
  "source": "freebuff"
}

// GET /api/projects/:pid/graph
// Query params: max_depth (default 3), include_isolated (default false), group_by_project (default true)
// Response (200 OK):
{
  "nodes": [
    { "id": "note-uuid", "type": "note", "title": "Architektura", "project_color": "#6366f1", "size": 3 },
    { "id": "heading-uuid", "type": "heading", "title": "Parser NVT", "level": 2, "parent_note": "note-uuid" }
  ],
  "edges": [
    { "source": "note-uuid", "target": "other-note-uuid", "type": "point", "weight": 1 }
  ]
}

// WebSocket Event (przychodzący do CLI):
// {
//   "type": "task.created",
//   "payload": {
//     "id": "uuid-tasku",
//     "title": "Zaimplementować parser NVT",
//     "column_id": "uuid-kolumny"
//   },
//   "source": "kimi",
//   "timestamp": "2026-07-23T12:00:00Z"
// }
```

### 5.6 WebSocket dla Eventów

```typescript
// Klient WebSocket dla CLI
const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${TOKEN}`);

ws.onmessage = (event) => {
  const data: NovenEvent = JSON.parse(event.data);
  switch (data.type) {
    case 'task.moved':
      // Odśwież lokalny cache
      // Jeśli pracujesz nad .nvt który ma binding do tego taska → zaktualizuj checkbox
      break;
    case 'nvt.file_changed':
      // Ktoś zmienił .nvt na dysku → przeczytaj ponownie
      break;
  }
};
```

---

## 6. Integracja z GIT

### 6.1 Polityka Branchowania i Commitów

Każdy CLI tool musi przestrzegać konwencji GIT, aby zachować czytelną historię. Bramki `scripts/verify-and-push.mjs` oraz `.github/workflows/ci.yml` akceptują zarówno gałęzie kategorii Noven (`{typ}/{krótki-opis}`), jak i 3-segmentowe gałęzie narzędziowe (`{tool}/{typ}/{krótki-opis}`), oraz zarówno format `[{tool}] {typ}: {opis}`, jak i standardowy Conventional Commits (`{typ}(scope): {opis}`):

```bash
# Konwencja branchy:
# 1) {tool}/{typ}/{krótki-opis}  (agents-coordinator-noven)
# 2) {typ}/{krótki-opis}         (gałęzie kategorii Noven)

freebuff/feat/ai-task-suggestions
kimi/fix/parser-table-rowspan
antigravity/refactor/api-server-axum
qodex/test/endpoint-tasks
ui/kanban-polish
backend/sqlite-wal-fix
nvt/table-colspan

# Konwencja commit message:
# 1) [{tool}] {typ}: {opis}
# 2) {typ}(scope): {opis}        (Conventional Commits)
#
# [freebuff] feat: dodano AI task suggestions dla kanbana
# [kimi] fix: naprawiono rowspan w table parserze
# [antigravity] refactor: przeniesiono API server do osobnego modułu
# [qodex] test: dodano testy endpointu POST /api/tasks
# feat(ui): dodano podgląd NVT
# fix(nvt): naprawiono parsowanie nagłówków
```

### 6.2 Kto i Kiedy Commit'uje?

| Agent | Commit'uje sam? | Kiedy? |
|-------|----------------|--------|
| **Freebuff** | ✅ Tak | Po zakończeniu zadania, przed przejściem do następnego |
| **Kimi** | ✅ Tak | Po każdej funkcjonalnej zmianie (1 commit = 1 feature/fix) |
| **Antigravity** | ✅ Tak | Po każdej fazie refaktora (commit per logical change) |
| **Qodex** | ❌ Nie | Tylko dodaje testy do kolekcji, które developer commit'uje |

**Zasada:** Żaden agent nie pushuje do maina bez PR i code review.
Freebuff (orchestrator) może tworzyć PR i przypisywać do dewelopera.

### 6.3 Automatyzacja przez Hooki

Plik `noven.json` definiuje hooki GIT uruchamiane przez CLI tools:

```json
{
  "hooks": {
    "pre_commit": [
      "cargo fmt --check",
      "cargo clippy -- -D warnings",
      "npm run lint"
    ],
    "post_commit": [
      "kimi --check-syntax"
    ],
    "pre_push": [
      "cargo test",
      "npm run test"
    ]
  }
}
```

Hooki uruchamiane są przez agenta który wykonuje commita — nie przez dewelopera.
Jeśli hook fail, commit jest odrzucany.

---

## 7. Zarządzanie Konfliktami

### 7.1 Scenariusze Konfliktowe

| Scenariusz | Rozwiązanie |
|------------|-------------|
| **Dwóch agentów edytuje ten sam .nvt** | Lock plikowy + sprawdzanie hash. Drugi agent czeka (poll co 500ms) lub abort. |
| **CLI zmienia task, UI też zmienia** | Ostatni zapis wygrywa (last-write-wins). Event `task.updated` powiadamia wszystkich. |
| **Agent edytuje plik .rs, user w IDE też** | Brak ochrony — standardowe narzędzia GIT do mergowania. |
| **CLI dodaje task, ale sprint się zakończył** | API waliduje: `sprint_id` musi być aktywnego sprintu. Zwraca błąd 409 Conflict. |
| **Lock timeout — agent przestał odpowiadać (crash)** | Lock wygasa automatycznie po 2h. Freebuff może force unlock. Agent musi wysyłać heartbeat co 30s by przedłużać lock. |
| **Agent zawiesza się mid-write do .nvt** | .nvt zapis atomiczny: write do pliku tymczasowego → rename. Jeśli plik .tmp istnieje dłużej niż 5min → oznacz jako uszkodzony. |

### 7.2 Mechanizm Lockowania z Heartbeatem

```rust
// Struktura locka z heartbeatem
pub struct FileLock {
    pub path: String,              // relatywna ścieżka
    pub locked_by: String,         // 'freebuff' | 'kimi' | 'antigravity'
    pub locked_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>, // locked_at + 2h (absolute timeout)
    pub last_heartbeat: DateTime<Utc>, // odświeżane co 30s
    pub purpose: String,
    pub files: Vec<String>,        // konkretne pliki (nie cały katalog)
}

// Heartbeat endpoint (CLI woła co 30s):
// POST /api/locks/heartbeat
// { "path": "crates/noven-nvt-core/", "locked_by": "kimi" }
// → 200 OK (przedłuża expires_at o 30s)
// → 409 Conflict (lock wygasł lub ktoś przejął)
```

### 7.3 Strategia Rozwiązywania Konfliktów

```
1. PREWENCJA
   - Lockowanie przed edycją
   - Sprawdzanie hash przed zapisem
   - Walidacja po stronie API (nie CLI!)

2. DETEKCJA
   - Porównanie hash pliku przed/po
   - Event system powiadamia o konflikcie
   - Logi konfliktów w ~/.noven/logs/conflicts/

3. REZOLUCJA
   - Auto-merge dla plików .nvt (linie z ID)
   - Ręczna rezolucja przez dewelopera (flag --conflict)
   - W ostateczności: git diff + wybór wersji
```

---

### 7.4 Uwaga: @solidjs/router w wersji 0.14

Dokumentacja projektowa wymienia `@solidjs/router: "^0.14"`. Obecna stabilna wersja to ~0.15.x, która wprowadza zmiany w API (np. `createAsyncRoute` zamiast starych wrapperów). CLI tools powinny:

1. Sprawdzić zainstalowaną wersję przed użyciem (`npm ls @solidjs/router`)
2. Jeśli wersja w projekcie to 0.14 — używać starego API (zgodność wsteczna nie jest gwarantowana między 0.14 a 0.15)
3. Przy tworzeniu nowych plików — używać API zgodnego z wersją w `package.json`

**Rekomendacja:** Zaktualizować do najnowszej wersji 0.15.x przed rozpoczęciem intensywnego developmentu frontendu.

---

## 8. Tauri v2: Permission System dla API Servera

### 8.1 Problem

Tauri v2 używa **capability-based permissions**. Aby uruchomić serwer HTTP, trzeba dodać odpowiednie capability w `tauri.conf.json`. Bez tego serwer nie wystartuje.

### 8.2 Konfiguracja

```json
// apps/noven-app/src-tauri/tauri.conf.json (fragment)
{
  "app": {
    "security": {
      "capabilities": [
        {
          "identifier": "api-server",
          "windows": ["main"],
          "permissions": [
            "core:default",
            "shell:allow-open",
            {
              "identifier": "http:default",
              "allow": [
                { "url": "http://127.0.0.1:*" },
                { "url": "ws://127.0.0.1:*" }
              ]
            }
          ]
        }
      ]
    }
  }
}
```

Jeśli używamy axum (lub innego HTTP servera) bezpośrednio w Rust, nie potrzebujemy capabilities HTTP — tylko `shell:allow-open` jeśli CLI tools mają otwierać przeglądarkę. Sam serwer TCP działa na poziomie Rust, poza WebView.

### 8.3 Alternatywa: Zamiast HTTP Servera — Tauri Plugins

Tauri 2 wspiera plugin system. Można napisać **tauri-plugin-api-server** który:
- Działa jako Tauri plugin (znany przez permission system)
- Eksponuje REST API jako Tauri commands rozszerzone o HTTP binding
- Używa `tauri::plugin::Builder` z custom IPC

To może być czystsze niż osobny serwer axum, ale bardziej złożone.

**Rekomendacja dla MVP:** axum server na porcie localhost. Jest prostszy i bardziej zrozumiały dla CLI tools. Tauri plugin w przyszłości.

---

## 9. Security & Sandboxing

### 9.1 Zasady Bezpieczeństwa

```yaml
security:
  # API token
  api_auth: "Bearer token z ~/.noven/.api_token"
  token_rotation: "co 24h lub przy restarcie"
  
  # Ograniczenia API
  rate_limiting: "100 req/s per token"
  max_payload: "10 MB na request"
  
  # CLI tools
  cli_restrictions:
    - "Nie mogą uruchamiać dowolnych komend systemowych przez API"
    - "Nie mogą czytać plików poza ~/.noven/ i katalogiem projektu"
    - "Nie mogą modyfikować plików binarnych (tylko .nvt, .rs, .ts, .tsx, .css, .json)"
    
  # Audyt
  audit_log: "Wszystkie operacje API logowane do ~/.noven/logs/api/"
  sensitive_ops: "DELETE / update is_archived wymagają potwierdzenia (flag --confirm)"
```

### 9.2 Sandboxing CLI

Każdy CLI tool działa w **procesie Noven** z ograniczonymi uprawnieniami:

| Uprawnienie | Freebuff | Kimi | Antigravity | Qodex |
|-------------|----------|------|-------------|-------|
| **Odczyt bazy** | ✅ | ✅ | ✅ | ✅ |
| **Zapis bazy** | ✅ | ✅ | ✅ | ❌ (read-only) |
| **Modyfikacja .rs/.ts** | ✅ | ✅ | ✅ | ❌ |
| **Modyfikacja .nvt** | ✅ | ✅ | ✅ | ❌ |
| **Usuwanie danych** | ⚠️ (wymaga potwierdzenia) | ❌ | ⚠️ | ❌ |
| **Zarządzanie sprintami** | ✅ | ❌ | ✅ | ❌ |
| **Zarządzanie ustawieniami** | ✅ | ❌ | ✅ | ❌ |
| **Uruchamianie testów** | ✅ | ✅ | ✅ | ✅ (tylko CI/CD) |

> **Uwaga odnośnie Qodex CLI:** Qodex nie jest interaktywnym agentem developerskim — to narzędzie do **continuous API testing** przeznaczone głównie do pipeline'ów CI/CD. W kontekście Noven, Qodex działa na zasadzie predefiniowanych kolekcji testów (np. `qodex test --collection api-tests.yaml`), które walidują endpointy REST API Noven. Nie uczestniczy w interaktywnym workflow developerskim jak pozostałe CLI.

---

## 10. Szybki Start — Jak Użyć Każdego CLI

### 10.1 Instalacja

```bash
# Freebuff CLI
npm install -g freebuff

# Kimi CLI (via npm)
npm install -g @moonshot/kimi-cli

# Antigravity CLI (via Google)
# https://antigravity.google.com/download

# Qodex CLI
npm install -g @qodex/qodex-cli
```

### 10.2 Praca z Novenem

```bash
# 1. Uruchom Noven App (automatycznie startuje lokalny serwer Axum; na PowerShell użyj npm.cmd)
npm run tauri dev
# (Wstępne Noven IDE: npm run tauri:ide dev)

# 2. Sprawdź czy API działa (w drugim terminalu)
export NOVEN_PORT=$(cat ~/.noven/.api_port)
curl http://127.0.0.1:$NOVEN_PORT/api/health

# 3. Freebuff — główny orchestrator
freebuff
# W sesji: "/analyze architecture" lub "/plan implementacji"

# 4. Kimi — backend tasks
kimi --task "zaimplementuj parser NVT tabel"

# 5. Antigravity — architektura
antigravity --background "dodaj REST API dla CLI tools"

# 6. Qodex — testowanie
qodex test --collection tests/api/noven-api.json
```

### 10.3 Przykładowy Workflow

```bash
# DEVELOPER: Chcę dodać nową funkcję "AI-powered task suggestions"

# Krok 1: Freebuff planuje implementację
freebuff --task "zaplanuj implementację AI task suggestions"
# → W sesji Freebuff: analizuje kod, tworzy plan, dzieli na zadania

# Krok 2: Antigravity projektuje API
antigravity --task "zaprojektuj REST endpoint dla AI suggestions"
# → Dodaje endpoint POST /api/tasks/suggest

# Krok 3: Kimi implementuje backend
kimi --task "zaimplementuj AI suggestions backend"
# → Implementuje logikę w Rust
# → Dodaje integration z modelem AI

# Krok 4: Freebuff implementuje frontend
freebuff --task "dodaj UI dla task suggestions"
# → Dodaje komponent w SolidJS
# → Łączy z API

# Krok 5: Lokalne testowanie
npm run tauri dev  # uruchom Noven App (na Windows PowerShell: npm.cmd run tauri dev)
# Manualnie przetestuj w UI

# Krok 6: Qodex testuje API w CI/CD (po push)
git add -A && git commit -m "[freebuff] AI task suggestions"
git push origin feature/ai-suggestions
# → GitHub Actions uruchamia Qodex:
#   qodex test --collection tests/api/suggestions.yaml --ci
# → Raport: wszystkie testy przechodzą ✅

# Krok 7: Freebuff robi code review
freebuff --task "przejrzyj wszystkie zmiany AI suggestions"
# → Używa subagenta code-reviewer-deepseek-flash
# → Raport: brak krytycznych błędów ✅
```

---

## Appendix A: Konfiguracja Noven dla CLI

### Zmienne Środowiskowe

```bash
export NOVEN_HOME="$HOME/.noven"                 # Lokalizacja danych Noven
export NOVEN_LOCKS_DIR="$HOME/.noven/locks"      # Nadpisanie katalogu locków (opcjonalne, przydatne w testach/CI)
export NOVEN_AGENT="antigravity"                 # Identyfikator bieżącego agenta dla boundary-check i locków
export NOVEN_AGENT_SCOPE="shared-rust-core"      # Lista dozwolonych domen (CSV, np. noven-app-frontend,shared-ui-tokens)
export NOVEN_ALLOW_MULTI_DOMAIN="0"              # 1 = zezwól na modyfikację wielu domen na gałęzi jednodomenowej
export NOVEN_ENFORCE_SINGLE_DOMAIN="0"           # 1 = wymuś maks. 1 domenę kodu na zmianę nawet na feat/*
export NOVEN_API_PORT="48901"                    # Force port (opcjonalne)
export NOVEN_API_TOKEN="noven_xxx"               # Token autoryzacji
export NOVEN_PROJECT_ID="uuid-projektu"          # Aktywny projekt
export NOVEN_AI_LOCK_TIMEOUT="7200"              # Lock timeout (s)
export NOVEN_LOG_LEVEL="info"                    # debug | info | warn | error
```

### Plik noven.json (w katalogu projektu)

```json
{
  "project_id": "abc12345-...",
  "name": "Noven App",
  "api_port": 48901,
  "api_token_env": "NOVEN_API_TOKEN",
  "default_cli": "freebuff",
  "allowed_agents": ["freebuff", "kimi", "antigravity", "qodex"],
  "hooks": {
    "pre_commit": ["kimi --check-syntax", "freebuff --quick-lint"],
    "post_commit": ["qodex test --quick"],
    "pre_task_create": ["antigravity --validate-requirements"]
  },
  "ai_preferences": {
    "preferred_model": "deepseek-v4",
    "max_parallel_agents": 2,
    "auto_commit": true,
    "code_review_required": true
  }
}
```

---

## Appendix B: Plik dołączany jako komentarz w projekcie: `.novenconfig`

> Ten plik może być stworzony w przyszłości dla lepszej integracji CLI z projektem.

Możliwe rozszerzenia:
```yaml
# .novenconfig.yaml
project:
  id: "abc-123"
  name: "Noven"
  
cli:
  default: freebuff
  orchestrator: freebuff
  backend: kimi
  architect: antigravity
  tester: qodex
  
api:
  port: 48901
  auto_start: true
  cors_origins:
    - "tauri://localhost"
    - "http://localhost:5173"
    - "http://localhost:5174"
    - "http://localhost:1420"
    
events:
  subscribe:
    - task.*
    - note.*
    - sprint.*
    
hooks:
  on_task_moved:
    - command: "freebuff --quick-lint"
      when: "after"
```

---

## Appendix C: Diagram Zależności Między Agentami

```
                    ┌─────────────────────────────┐
                    │       DEVELOPER              │
                    │   (człowiek-decyduje)        │
                    └──────────┬──────────────────┘
                               │
                    ┌──────────▼──────────────────┐
                    │     FREEBUFF CLI              │
                    │  (ORCHESTRATOR / TECH LEAD)  │
                    │  Planuje, dzieli, przegląda  │
                    └────┬──────┬──────┬──────────┘
                         │      │      │
              ┌──────────▼┐ ┌──▼───┐ ┌▼───────────┐
              │ KIMI CLI  │ │ANTI- │ │ QODEX CLI  │
              │ (Backend) │ │GRAV  │ │ (API Test) │
              │ Rust/SQL/ │ │(Arch)│ │ End2End    │
              │ Parser    │ │Multi │ │ Testy      │
              └───────────┘ │Agent │ └────────────┘
                           └──────┘
```

**Kluczowa Zasada:** Developer zawsze ma ostatnie słowo.
Każdy agent może proponować zmiany, ale **tylko developer zatwierdza merge do maina**.

---

## Appendix D: Plik Lockowania

```json
// ~/.noven/locks/crates_noven-nvt-core.lock.json (lub %APPDATA%/noven/locks/)
{
  "resource": "crates/noven-nvt-core/",
  "path": "crates/noven-nvt-core/",
  "locked_by": "kimi",
  "created_at": "2026-12-13T12:00:00Z",
  "until": "2026-12-13T14:00:00Z",
  "expires_at": "2026-12-13T14:00:00Z",
  "ttl_seconds": 7200,
  "purpose": "Implementacja parsera tabel NVT",
  "files": [
    "crates/noven-nvt-core/src/table_parser.rs",
    "crates/noven-nvt-core/src/parser.rs"
  ]
}
```

---

*AGENTS.md v1.1 — Ostatnia aktualizacja: 2026-12-13 (Monorepo 0.9.4-beta-0.5)*
*Autor: Analiza architektury Noven + Research CLI tools (Freebuff, Qodex, Kimi, Antigravity)*

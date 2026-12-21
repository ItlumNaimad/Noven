---
name: noven-engineering-workflow
description: >-
  Kompleksowy standard pracy inżynierskiej w projekcie Noven: planowanie Sprintu (Iskry) i zadań w GitHub Issues / Projects v2 przed implementacją, podział gałęzi według kategorii (ui/, backend/, nvt/, sync/, mcp/, ci/, docs/), segregacja małych atomowych commitów, dokumentacja i patchnote'y ze screenshotami oraz automatyczna weryfikacja CI/CD przed pushem. Aktywuj ten skill zawsze przed rozpoczęciem pracy nad nową funkcją, poprawką, pushem lub tworzeniem patchnote'ów.
---

# Standard Pracy Inżynierskiej & CI/CD w Noven

Ten skill definiuje profesjonalny, powtarzalny cykl dostarczania zmian w projekcie Noven — od zaplanowania Sprintu i Issues w GitHub Projects v2, przez podział gałęzi i atomowe commity, aż po automatyczną weryfikację testami, auto-push i wizualne patchnote'y ze screenshotami.

---

## 1. Złota Zasada Przed Kodowaniem: Najpierw Sprint → Potem Issues → Tablica Kanban (GitHub Projects v2)

**NIGDY** nie zaczynaj implementacji nowej funkcjonalności ani większej refaktoryzacji „z głowy” bezpośrednio na plikach. Każdy cykl prac musi przejść kolejno przez 3 kroki przygotowawcze:

### Krok 1: Utwórz Sprint (Iskrę) z jasnymi założeniami
1. Zdefiniuj cel Sprintu, zakres (Co robimy / Czego NIE robimy), ramy czasowe (`start_date`, `end_date`) oraz **Definition of Done (DoD)**.
2. Utwórz Sprint w Novenie (w widoku **Sprinty** lub przez narzędzie MCP `noven_create_sprint` + `noven_start_sprint`) albo opisz założenia w opisie Milestone na GitHubie.

### Krok 2: Rozbij założenia na atomowe GitHub Issues (gotowe pod Kanban)
Utwórz osobne, konkretne Issue dla każdego niezależnego zadania, tak aby dało się je śledzić jako kartę w **GitHub Projects v2** oraz w **Kanbanie Noven**:
- Format tytułu: `[Kategoria] Zwięzły opis zadania` (np. `[UI] Poprawić układ filtrów w Kokpicie Dnia`, `[NVT] Dodać obsługę przypisów w parserze`).
- Każde Issue musi zawierać:
  - **Kontekst / Problem** (co i dlaczego zmieniamy),
  - **Kryteria Akceptacji** (checklista `- [ ] ...` testowalnych warunków),
  - **Powiązanie ze Sprintem / Milestone**,
  - **Etykietę obszaru** (`ui`, `backend`, `nvt-parser`, `sync`, `mcp`, `ci-cd`, `docs`) oraz **priorytet** (`priority:high` / `priority:critical`, jeśli dotyczy).
- Możesz utworzyć Issues przez `gh issue create` (+ podpięcie `gh project item-add`) lub w Novenie (`noven_create_task` + synchronizacja z GitHub Projects v2 — szczegóły w `docs/GITHUB_INTEGRATION.md`).

### Krok 3: Zweryfikuj widoczność w GitHub Projects v2 (Kanban)
Przed napisaniem pierwszej linii kodu sprawdź, czy utworzone Issues pojawiły się na tablicy **GitHub Projects v2** (w kolumnie `Todo` / `Backlog`) i przesuń aktualnie realizowane zadanie na `In Progress` (w Novenie lub na tablicy GitHub).

---

## 2. Podział Gałęzi (Branch Taxonomy) według Kategorii Zmian

**Zakaz pracy i commitowania bezpośrednio na `main`.**  
Nazwy gałęzi muszą używać prefiksu odpowiadającego głównej kategorii zmian (`kebab-case`, małe litery):

| Prefiks gałęzi | Zakres zmian | Przykładowe nazwy |
| :--- | :--- | :--- |
| **`ui/`** | Komponenty SolidJS (`apps/*/src/`, `packages/*`), CSS, układ widoków, dostępność | `ui/cockpit-timetable-polish`, `ui/novenlite-toolbar-layout` |
| **`backend/`** | Rust (`apps/*/src-tauri/`, `crates/noven-core/`, `services/*`), SQLite, Axum, Novus AI | `backend/sqlite-wal-locking`, `backend/novus-prompt-tuning` |
| **`nvt/`** | Lexer, parser AST, renderer HTML, tabele i live bindings (`crates/noven-nvt-core/`) | `nvt/inline-paragraph-coalescing`, `nvt/font-base-directive` |
| **`sync/`** | Synchronizacja Vault, File Watcher, GitHub Issues & Projects v2, import `.ics` | `sync/github-projects-v2-pull`, `sync/vault-debounce` |
| **`mcp/`** | Lokalny serwer MCP (`mcp-server/`), narzędzia JSON-RPC, zasoby MCP | `mcp/calendar-events-tools`, `mcp/nvt-syntax-resource` |
| **`ci/`** | Workflow GitHub Actions (`.github/`), skrypty weryfikacji (`scripts/`), hooki Git | `ci/clippy-strict-gate`, `ci/release-sha256-notes` |
| **`docs/`** | `README.md`, specyfikacje, poradniki, `CHANGELOG.md`, screenshoty w `docs/screenshots/` | `docs/github-integration-guide`, `docs/beta-screenshots-update` |
| **`fix/`** | Szybkie hotfixy punktowe wykraczające poza aktywną gałąź tematyczną | `fix/nvt-checkbox-empty-bullet`, `fix/wix-license-encoding` |

> **Reguła izolacji:** Jeśli podczas pracy nad gałęzią `ui/...` odkryjesz niezależny błąd w `crates/noven-nvt-core`, nie mieszaj go w jednym wielkim worku z PR-em UI — albo wyizoluj go w osobnym atomowym commicie z wyraźnym zakresem, albo otwórz osobną gałąź `fix/nvt-...`.

---

## 3. Segregacja Commitów (Koniec z „Chaotyczną Wrzutką”)

Jeden ogromny commit dotykający wszystkiego naraz jest niemożliwy do zrecenzowania i trudny do cofnięcia przez `git bisect` lub `git revert`.

### Zasady Atomowych Commitów:
1. **1 logiczna zmiana = 1 commit** (zwykle `1–8` powiązanych plików z jednej warstwy).
2. **Stosuj selektywny staging:** Używaj `git add <konkretne-pliki>` lub `git add -p`, zamiast bezrefleksyjnego `git add -A` wrzucającego wszystko naraz.
3. **Format Conventional Commits:**
   ```text
   <typ>(<zakres>): <zwięzły opis zmiany w trybie rozkazującym>
   ```
   Opcjonalna stopka wiążąca z Kanbanem / GitHub Issues:
   ```text
   Refs #42
   ```
   Dozwolone typy: `feat`, `fix`, `refactor`, `style`, `test`, `docs`, `ci`, `chore`, `perf`.
4. **Kolejność commitów wewnątrz gałęzi (od fundamentu w górę):**
   1. `refactor(db): ...` / `feat(nvt): ...` — model danych, parser, migracje
   2. `feat(backend): ...` / `fix(sync): ...` — logika Rust, komendy Tauri, API
   3. `feat(ui): ...` / `style(ui): ...` — komponenty SolidJS i style CSS
   4. `test(...): ...` — testy jednostkowe i regresyjne (lub razem z funkcją w małym PR)
   5. `docs(...): ...` — dokumentacja + screenshoty

**Antywzorzec (ZABRONIONE):**
- `git commit -m "poprawki różne"`, `git commit -m "wip"`, lub jeden commit mieszający refaktor backendu, zmiany CSS, nowy workflow CI i poprawki w bazie bez podziału.

---

## 4. Automatyzacja Jakości CI/CD & Auto-Push po Udanych Testach

> **Dobór modeli w pracy z wieloma agentami (`/swarm` / subagenci):** Zgodnie z [agents-coordination](../agents-coordination/SKILL.md) (Sekcja 4), orchestrator/PO korzysta z **Gemini Neon (Medium / High)**, zadania badawcze/docs/git/weryfikacji z **Gemini Helium (Low)**, standardowe kodowanie z **Gemini Helium (High)**, a trudne błędy i konflikty merge z **Gemini Neon (Low / Medium)**. Izolacja równoległych zespołów odbywa się przez **Git Worktrees** (`../Noven-wt-ide`, `../Noven-wt-app`), a usprawnienia/błędy DX/API są zgłaszane jako GitHub Issues z etykietą **`ai-feedback`**.

### Lokalna Bramka i Auto-Push (`npm run push` / `scripts/verify-and-push.ps1`)
Zamiast ręcznego `git push` bez sprawdzenia kompilacji i Clippy'ego, używaj automatycznego runnera:
```bash
# Weryfikacja lokalna (bez wypychania):
npm run verify

# Pełna weryfikacja + AUTOMATYCZNY push na origin po zaliczeniu 100% testów:
npm run push
# lub w PowerShell:
./scripts/verify-and-push.ps1
```
Skrypt uruchamia po kolei:
0. Kontrolę granic domenowych monorepo i aktywnych locków (`node scripts/boundary-check.mjs`) oraz walidację gałęzi/commitów,
1. TypeScript typecheck dla wszystkich workspace'ów (`npm run typecheck`),
2. Testy frontendu (`npm test`) oraz testy strażnika granic (`node scripts/boundary-check.test.mjs`),
3. Produkcyjny build workspace'ów (`npm run build`),
4. Walidację serwera MCP (`node mcp-server/test-mcp.js` — 51 narzędzi i Lock Guard),
5. Rust Workspace Clippy w trybie rygorystycznym (`cargo clippy --workspace --all-targets -- -D warnings`),
6. Testy backendu całego workspace'u (`cargo test --workspace --lib`).

Jeśli którykolwiek krok zawiedzie — **push zostaje zablokowany**. Po przejściu całości commity lecą automatycznie na `origin/<branch>`.

Aby zablokować też omyłkowy surowy `git push`, aktywuj lokalny hook z repozytorium:
```bash
npm run hooks:install
```

### Pipeline GitHub Actions (`.github/workflows/`)
- **`ci.yml`** uruchamia równolegle bramki jakości na PR do `main` oraz na gałęziach tematycznych (`ui/**`, `backend/**`, `nvt/**`, `sync/**`, `mcp/**`, `ci/**`, `docs/**`, `feat/**`, `fix/**`), a po pełnym sukcesie może automatycznie otworzyć gotowy Pull Request do `main` z etykietą `ci:verified`.
- **`release.yml`** przed paczkowaniem instalatorów (`.exe`, `.msi`) dla tagów `v*` wymusza pełne przejście testów i generuje sumy kontrolne **SHA-256**.

---

## 5. Dokumentacja i Patchnote'y ze Screenshotami (`docs/screenshots/`)

Użytkownicy i recenzenci muszą **widzieć**, co się zmieniło w interfejsie i dokumentach. Dlatego przy każdym wydaniu oraz większej zmianie UI/NVT:

1. **Przechowuj zrzuty ekranu w repozytorium:**
   ```text
   docs/screenshots/<wersja-lub-temat>/
   ├── 01-kokpit-i-plan-tygodnia.png
   ├── 02-noventext-diagramy-mermaid.png
   ├── 03-github-projects-sync.png
   └── 04-noven-lite-json-reader.png
   ```
2. **Osadzaj je bezpośrednio w `CHANGELOG.md`, dokumentacjach `docs/*.md` i opisach Release Notes:**
   - W plikach w repo używaj ścieżek relatywnych:
     ```markdown
     ![Widok podziału NovumText z diagramem Mermaid](docs/screenshots/v0.9.0/02-noventext-diagramy-mermaid.png)
     ```
   - W GitHub Release Notes możesz wrzucać obrazy bezpośrednio w edytor Release na GitHubie (lub linkować `raw.githubusercontent.com/ItlumNaimad/Noven/<tag>/docs/screenshots/...`).
3. **Checklista zrzutu ekranu do dokumentacji:**
   - Czysty, czytelny widok (bez losowych okien błędu w tle i bez uciętych etykiet),
   - **Zero danych poufnych** na screenie (żadnych kluczy API, tokenów PAT `ghp_`/`github_pat_`, prywatnych e-maili),
   - Krótki podpis pod każdym obrazkiem tłumaczący, na jaką funkcję użytkownik patrzy i jak ją włączyć.

---

## 6. Szybka Checklista Pracy Agenta / Dewelopera

- [ ] Utworzono **Sprint (Iskrę)** i zdefiniowano cel + założenia?
- [ ] Rozpisano **GitHub Issues** i są widoczne na tablicy **GitHub Projects v2**?
- [ ] Pracujesz na właściwej gałęzi z prefiksem kategorii (`ui/`, `backend/`, `nvt/`, `sync/`, `mcp/`, `ci/`, `docs/`)?
- [ ] Commity są posegregowane warstwami w formacie Conventional Commits (brak jednej chaotycznej wrzutki)?
- [ ] Przy zmianach wizualnych/wydaniu dodano zrzuty ekranu do `docs/screenshots/` i podlinkowano w patchnote'ach?
- [ ] Push wykonano przez `npm run push` (po zaliczeniu wszystkich testów + `cargo clippy -- -D warnings`)?

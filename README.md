<div align="center">

# ✨ Noven
### Aktywny Workspace Projektowy, Ekosystem Monorepo & Baza Wiedzy AI-Ready

[![Version](https://img.shields.io/badge/Milestone-v0.9.4--beta--0.5_(Pre--Release)-6366f1)](CHANGELOG.md)
[![Latest Release](https://img.shields.io/badge/Latest_Installer-v0.9.2--beta.1-10b981)](https://github.com/ItlumNaimad/Noven/releases)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2.11-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-1.77+-DEA584?logo=rust&logoColor=white)](https://www.rust-lang.org)
[![SolidJS](https://img.shields.io/badge/SolidJS-1.9-2C4F7C?logo=solid&logoColor=white)](https://www.solidjs.com)
[![SQLite WAL](https://img.shields.io/badge/SQLite-WAL_SingleWriter-003B57?logo=sqlite&logoColor=white)](https://sqlite.org)
[![MCP Protocol](https://img.shields.io/badge/MCP-Server_v2.1_(51_Tools)-8A2BE2?logo=anthropic&logoColor=white)](docs/AI_AGENTS_AND_MCP.md)
[![License: Non-Commercial Source-Available](https://img.shields.io/badge/License-Non--Commercial_v1.0-orange.svg)](LICENSE)

*Noven (**kamień milowy źródeł `0.9.4-beta-0.5`**, najnowszy opublikowany instalator Open Beta: [`v0.9.2-beta.1`](https://github.com/ItlumNaimad/Noven/releases)) to lekka, szybka i w 100% lokalna (offline-first) platforma desktopowa łącząca tablicę Kanban, Kokpit Dnia i Plan Tygodniowy, system sprintów Scrum, interaktywny graf wiedzy, lokalnego asystenta **Novus AI** oraz aktywne dokumenty **NovumText (`.nvt`)**, zintegrowana z zewnętrznymi agentami AI przez REST API, WebSocket EventBus i serwer MCP.*

[Pobierz Ostatnią Betę (`v0.9.2-beta.1`)](https://github.com/ItlumNaimad/Noven/releases) • [Szybki Start](#-szybki-start) • [Struktura Monorepo](#-struktura-monorepo) • [GitHub Issues & Projects v2](docs/GITHUB_INTEGRATION.md) • [Agenci AI & MCP (51 narzędzi)](docs/AI_AGENTS_AND_MCP.md) • [CHANGELOG](CHANGELOG.md)

</div>

---

## 📌 Nawigacja po Dokumentacji

| Dokument | Dla kogo / Co zawiera |
|---|---|
| [`README.md`](README.md) | Punkt startowy: przegląd funkcji, układ monorepo, instalacja, komendy dev/build i licencja |
| [`CHANGELOG.md`](CHANGELOG.md) | Historia zmian (`0.9.4-beta-0.5`, `0.9.2-beta.1`, `0.9.0-beta.1`) i galeria podglądów |
| [`docs/AI_AGENTS_AND_MCP.md`](docs/AI_AGENTS_AND_MCP.md) | Konfiguracja **Noven MCP Server v2.1.0 (51 narzędzi, 3 zasoby)**, REST API i skilla `noven-text` |
| [`mcp-server/README.md`](mcp-server/README.md) | Techniczna referencja JSON-RPC stdio i lista wszystkich 51 narzędzi `noven_*` |
| [`docs/GITHUB_INTEGRATION.md`](docs/GITHUB_INTEGRATION.md) | Dwukierunkowa synchronizacja z GitHub Issues, Milestones i GitHub Projects v2 (CLI `gh` / PAT) |
| [`docs/FUTURE_IDEAS.md`](docs/FUTURE_IDEAS.md) | Rejestr planowanych funkcji i pomysłów (`IDEA-001`–`IDEA-017`, m.in. Google Calendar) |
| [`docs/adr/README.md`](docs/adr/README.md) | Architecture Decision Records (SQLite single-writer, serwisy domenowe, EventBus, Vault) |
| [`docs/SPECIFICATION.md`](docs/SPECIFICATION.md) | Bazowa dokumentacja projektowa v1.0 (kontekst historyczny i model koncepcyjny) |
| [`docs/screenshots/v0.9.2/README.md`](docs/screenshots/v0.9.2/README.md) | Galeria zrzutów ekranu aplikacji w rozdzielczości `1440×900` |
| [`.agents/AGENTS.md`](.agents/AGENTS.md) | Protokół współpracy wieloagentowej, blokady `.lock`, macierz domen i lokalne API HTTP/WS |

---

## 💡 Dlaczego Noven?

Tradycyjny workflow dewelopera i twórcy wymusza ciągłe przeskakiwanie między wieloma narzędziami:
- **Jira / Trello** do zadań,
- **Obsidian / Notion** do notatek i dokumentacji,
- **Arkusze kalkulacyjne** do metryk sprintu,
- **Osobne okna AI** do analizy kodu.

**Noven eliminuje ten podział.** W Novenie dokumenty tekstowe **NovumText (`.nvt`)** nie są statycznymi plikami — to żywe interfejsy reagujące na bazę danych SQLite projektu:
- Zaznaczenie checkboxa `@task{...}` w notatce natychmiast przenosi zadanie do kolumny **Done** na tablicy Kanban.
- Bloki `task_list{}` i `kanban{}` w notatkach na żywo renderują aktualne zadania i kolumny z bazy SQLite.
- Zmiany wykonane przez agentów AI (MCP, REST API, Novus AI) emitują zdarzenia przez `EventBus`, odświeżają Kokpit, Kalendarz i Edytor na żywo oraz oznaczają autorstwo zmiany (`source`).
- Całość danych może być przechowywana w **zwykłych plikach tekstowych na Twoim dysku**, dając pełną swobodę wersjonowania w **Gitcie**, podglądu w **GitHub Desktop** oraz synchronizacji przez **Dropbox** lub **Dysk Google**.

---

## 🧱 Struktura Monorepo

Od kamienia milowego **`0.9.4-beta-0.5`** projekt jest zorganizowany jako monorepo łączące **npm workspaces** (`apps/*`, `packages/*`) oraz **Cargo workspace**:

```text
Noven/
├── apps/
│   ├── noven-app/                  # Główna aplikacja desktopowa Noven (@noven/app, Tauri v2 + SolidJS)
│   │   ├── src/                    # Frontend SolidJS (Kanban, Kokpit, Plan Tygodnia, Edytor, Grafy, Pryzmat)
│   │   └── src-tauri/              # Backend Tauri v2 (SQLite, komendy IPC, lokalny serwer Axum, GitHub sync)
│   └── noven-ide/                  # Wstępny fundament Noven IDE (@noven/ide, v0.1.0 — Catalyst Welcome & Lite Shell)
├── crates/
│   ├── noven-core/                 # Współdzielone kontrakty Rust, ustawienia, ścieżki, blokady, outbox, RO-SQLite
│   └── noven-nvt-core/             # Silnik parsera NovumText (.nvt): Lexer -> AST -> Renderer HTML + widgety live
├── packages/
│   ├── noven-ui-tokens/            # Współdzielone tokeny design systemu, themeManager i walidacja .nvtheme
│   └── noven-editor/               # Współdzielony edytor CodeMirror 6 (NovenEditor dla .nvt / .md / .json / .txt)
├── services/
│   └── marketplace-api/            # Zalążek serwisu HTTP Axum (v0.1.0) dla paczek .nvpkg / .nvtheme
├── mcp-server/                     # Noven MCP Server v2.1.0 (51 narzędzi, 3 zasoby, guard blokad)
├── scripts/                        # Bramki jakości: boundary-check.mjs, verify-and-push.mjs / .ps1
├── docs/                           # Dokumentacja użytkowa, ADR-y, screenshoty i rejestr FUTURE_IDEAS.md
└── .agents/                        # Protokół AGENTS.md oraz skille dla agentów AI (.agents/skills/)
```

> [!NOTE]
> **Status `Noven IDE` (`apps/noven-ide`, `v0.1.0`):** Wersja **`0.9.4-beta-0.5`** przygotowuje architekturę współdzielonych pakietów (`noven-core`, `noven-nvt-core`, `@noven/editor`, `@noven/ui-tokens`) i wstępny szkielet IDE. Dlatego kod jest zasygnowany jako kamień milowy `0.9.4-beta-0.5` bez publikacji nowego GitHub Release — kolejnym krokiem będzie dokończenie pełnego Noven IDE przed kolejnym publicznym wydaniem.

---

## 🚀 Kluczowe Możliwości

### 📅 1. Kokpit Dnia, Kalendarz & Adaptacyjny Plan Tygodniowy
- **Mój Dzień:** karty kluczowych projektów z odliczaniem terminu oddania, lista zadań Focus na dziś, nadchodzące wydarzenia i pilne atomy.
- **Układ Tygodnia (Plan Tygodniowy):** tryby `1 dzień / 3 dni / Pn–Pt / 7 dni / Kartki`, 4 poziomy zoomu godzinowego (`44px`–`140px`), rozwijanie pojedynczych godzin z podziałką co `15 min`, przeciąganie/rozciąganie wydarzeń oraz wczytywanie plików `.ics`.

### 📂 2. Hybrid Vault Directory & GitHub Issues / Projects v2
- Dwukierunkowy sync projektu na dysk (`notes/*.nvt`, `.noven/*.json`) dla Git, Dropbox lub Google Drive z wykrywaniem zmian na żywo (*File Watcher*).
- Pełna integracja z **GitHub Issues**, **Milestones** (jako *Iskry*) oraz **GitHub Projects v2** wraz z rozwiązywaniem konfliktów ([`docs/GITHUB_INTEGRATION.md`](docs/GITHUB_INTEGRATION.md)).

### 📝 3. NovumText (`.nvt`) — Aktywny Format Wiedzy
- Silnik Rust (`crates/noven-nvt-core`): callouty (`note{}`, `tip{}`, `warn{}`, `error{}`, `box{}`), zaawansowane tabele ze scalaniem komórek (`colspan`/`rowspan`), diagramy Mermaid, wzory matematyczne KaTeX, wikilinki `p{...}` i obrazy ze skalowaniem.
- Aktywne powiązania z bazą SQLite: `@task{}`, `@event{}`, `calendar{}`, `burndown{}`, `progress_bar{}`, `task_list{}` oraz `kanban{}`.
- Edytor z trybem **Zen**, stosem **Undo/Redo** (`Ctrl+Z` / `Ctrl+Y`), paskiem **Znajdź** (`Ctrl+F`) oraz **Szukaj i Zamień** (`Ctrl+H`), podglądem **Scroll Sync**, wykrywaniem zadań-widm i panelem **Backlinków**.

### 📊 4. Kanban, Sprinty (Iskry), Telemetria (Pryzmat) & Graf Wiedzy
- Tablica Kanban z limitami WIP, oznaczaniem źródła AI (`source`), wyszukiwarką pełnotekstową i wypinanym widgetem Pomodoro / Sprint Timer (*always-on-top*).
- Zmodernizowany **Graf Wiedzy** na HTML5 Canvas (60 FPS, `d3-force`, podświetlenie sąsiedztwa 1-hop, przypinanie węzłów, szklany HUD i prawy **Inspektor Węzła**).

### 🤖 5. Novus AI & MCP Server v2.1.0 (51 narzędzi)
- **Novus AI w aplikacji:** czat osadzony w bazie SQLite (`novus_conversations` / `novus_messages`) z kontekstem bieżącego projektu, kalendarza i zadań.
- **Zewnętrzni Agenci AI:** wbudowany serwer MCP ([`mcp-server/index.js`](mcp-server/index.js) — **51 narzędzi** i **3 zasoby** w tym `noven://nvt-syntax`), lokalny serwer HTTP/WebSocket oraz skill **NovenText** ([`.agents/skills/noven-text/SKILL.md`](.agents/skills/noven-text/SKILL.md)).

---

## 🛠️ Stos Technologiczny

| Warstwa | Technologia | Zastosowanie |
|---|---|---|
| **Powłoka Desktopowa** | [Tauri v2](https://tauri.app) (`v2.11`) | Lekka aplikacja desktopowa (`Noven App` i powstające `Noven IDE`), bezpieczne IPC i tray |
| **Backend** | [Rust](https://www.rust-lang.org) (`1.77+`, Cargo workspace) | Parser `noven-nvt-core`, kontrakty `noven-core`, serwer Axum + WS EventBus, Vault & GitHub sync |
| **Frontend** | [SolidJS 1.9](https://www.solidjs.com) + CodeMirror 6 + Vite 8 | Reaktywność *Fine-Grained*, `@noven/editor`, `@noven/ui-tokens`, motywy Dark/Light/Midnight |
| **Baza Danych** | [SQLite](https://sqlite.org) w trybie WAL | Model *Single-Writer* (`Mutex<Connection>`) + czytelnicy `query_only` |
| **Wizualizacja** | [D3.js Force](https://d3js.org) + Chart.js + Three.js | Graf wiedzy na Canvasie 2D, wykresy Pryzmat i tło WebGL |
| **AI Protocol** | [MCP Protocol](https://modelcontextprotocol.io) | 51 narzędzi JSON-RPC over stdio + REST/WS API dla agentów CLI |

---

## 🏁 Szybki Start

> [!IMPORTANT]
> **Instalator Open Beta (`v0.9.2-beta.1`) vs Źródła (`0.9.4-beta-0.5`):**
> - Jeśli chcesz po prostu używać aplikacji bez kompilacji źródeł, pobierz gotowy instalator z [**GitHub Releases**](https://github.com/ItlumNaimad/Noven/releases). Pamiętaj jednak, że **instalator `.msi` / `.exe` nie wypakowuje folderów `mcp-server/` ani `.agents/skills/`** oraz obejmuje wcześniejszy stan `v0.9.2-beta.1` (przed zmianami `0.9.4-beta-0.5`: `noven_search`, `noven_patch_note`, blokami `task_list{}` / `kanban{}` i szkieletem `@noven/ide`).
> - Aby korzystać z **Noven MCP Server v2.1 (51 narzędzi)** i nowości z `0.9.4-beta-0.5`, sklonuj lub pobierz repozytorium na stałe w wybranym katalogu i uruchom build ze źródeł.

### Wymagania wstępne (budowanie ze źródeł):
- [**Node.js 20+**](https://nodejs.org) (zalecane **Node.js 22 LTS**, wymagane przez natywne `fetch` / `AbortSignal.timeout` w serwerze MCP oraz Vite 8) + `npm`
- [**Rust & Cargo**](https://rustup.rs) (kanał `stable`, min. `1.77.2`)
- **Na Windows:** **Microsoft Visual Studio C++ Build Tools** (obciążenie *Programowanie aplikacji klasycznych w języku C++*: narzędzia MSVC v143 + Windows 10/11 SDK) oraz **Edge WebView2 Runtime** (wbudowany w Windows 11)

### Uruchomienie deweloperskie:
```bash
# 1. Klonowanie repozytorium
git clone https://github.com/ItlumNaimad/Noven.git
cd Noven

# 2. Instalacja wszystkich workspace'ów (root + apps/* + packages/*)
npm install

# 3. Uruchomienie głównej aplikacji desktopowej (Tauri + Vite + lokalny serwer Axum)
npm run tauri dev

# Alternatywnie: sam podgląd frontendu w przeglądarce (port 5173, BEZ backendu Tauri/SQLite — wywołania IPC będą zgłaszać błędy)
npm run dev

# Wstępny statyczny prototyp powstającego Noven IDE (@noven/ide v0.1.0, port 5174):
npm run dev:ide        # lub okno Tauri: npm run tauri:ide dev
```

> [!TIP]
> **Windows PowerShell:** Jeśli domyślna polityka wykonywania skryptów blokuje `npm.ps1`, w PowerShellu zamiast `npm` używaj `npm.cmd` (np. `npm.cmd install`, `npm.cmd run tauri dev`, `npm.cmd run verify`).

### Weryfikacja jakości i budowanie instalatora:
```bash
# Pełna bramka jakości monorepo (0/7..6/7: granice domen, tsc, testy TS, build, MCP, Clippy strict, cargo test --workspace)
npm run verify

# Włączenie lokalnych hooków Git (.githooks/pre-commit i .githooks/pre-push)
npm run hooks:install

# Weryfikacja granic domenowych i blokad wieloagentowych
npm run check:boundaries

# Budowa produkcyjnego instalatora Noven App (.msi / .exe)
npm run tauri build

# Budowa wstępnej binarki Noven IDE (v0.1.0)
npm run tauri:ide build
```
Gotowe binarki i instalatory (`.msi` / `.exe`) trafiają do wspólnego katalogu workspace'u Cargo: **`target/release/bundle/`** (oraz `target/release/app.exe`). Oficjalne paczki dla użytkowników publikowane są wyłącznie w [**GitHub Releases**](https://github.com/ItlumNaimad/Noven/releases).

---

## 🤖 Integracja z Agentami AI (MCP Server & Skill NovenText)

Noven dostarcza gotowy **Serwer MCP (`mcp-server/index.js`, v2.1.0)** z **51 narzędziami** i **3 zasobami** (`noven://projects`, `noven://cockpit`, `noven://nvt-syntax`) oraz dedykowany **Skill NovenText** (`.agents/skills/noven-text/SKILL.md`), dzięki któremu agenci AI potrafią poprawnie pisać aktywne notatki `.nvt` (`@task{}`, `@event{}`, `task_list{}`, `kanban{}`, `calendar{}`, tabele, Mermaid).

> [!IMPORTANT]
> **Wymagane uruchomienie Noven Desktop:** `mcp-server/index.js` działa jako mostek **stdio JSON-RPC ↔ lokalne REST API Axum** (`http://127.0.0.1:${port}`, odczytując `.api_port` i `.api_token` z katalogu danych aplikacji — domyślnie `%APPDATA%/noven` na Windows, `~/Library/Application Support/noven` na macOS, `~/.local/share/noven` na Linux). Podczas używania narzędzi MCP **aplikacja Noven Desktop musi być uruchomiona w tle** (baza SQLite ma nazwę `data.db` i jest obsługiwana wyłącznie przez proces aplikacji).
>
> Pełna instrukcja pobierania, konfiguracji, weryfikacji i gotowe prompty startowe: [`docs/AI_AGENTS_AND_MCP.md`](docs/AI_AGENTS_AND_MCP.md) oraz [`mcp-server/README.md`](mcp-server/README.md).

```bash
cd mcp-server
node setup-clients.js
# Weryfikacja protokołu MCP (51 narzędzi, 3 zasoby, Lock Guard; przy działającym Noven sprawdza też odpowiedź noven_get_status):
node test-mcp.js
```

Skrypt `setup-clients.js` automatycznie doda wpis serwera Noven do:
- **Cursor:** `~/.cursor/mcp.json`
- **Claude Desktop:** `%APPDATA%\Claude\claude_desktop_config.json` (oraz odpowiedniki na macOS/Linux)
- Wypisze gotowy fragment JSON dla **Antigravity**, **Claude Code CLI** i innych klientów MCP.

### Ręczna konfiguracja w `mcp.json` / `mcp_config.json`:
```json
{
  "mcpServers": {
    "noven": {
      "command": "node",
      "args": ["<ścieżka_do_katalogu_Noven>/mcp-server/index.js"]
    }
  }
}
```

### Praca wieloagentowa nad kodem Noven:
Jeśli używasz agentów AI do modyfikacji samego kodu monorepo, przeczytaj [`.agents/AGENTS.md`](.agents/AGENTS.md) oraz skille w `.agents/skills/` (`agents-coordination`, `noven-engineering-workflow`, `noven-best-practices`, `solidjs-reactivity`, `tauri-v2-patterns`, `sqlite-rusqlite-patterns`, `novumtext-parser-spec`, `d3-graph-canvas`). Zmiany waliduje automatyczny skrypt `npm run check:boundaries` oraz `npm run push`.

---

## ⌨️ Przydatne Skróty Klawiszowe (Noven App)

Skróty można dostosować w **Ustawieniach (`Ctrl+,`)** (sekcja skrótów w `shortcutStore.ts`):

| Skrót | Działanie |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>K</kbd> | Otwarcie **Palety Komend** (wyszukiwanie zadań, notatek, motywów i akcji) |
| <kbd>Ctrl</kbd> + <kbd>N</kbd> | Utworzenie nowego projektu |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>N</kbd> | Szybkie dodanie zadania na tablicę (Quick Task) |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>L</kbd> | **Noven Lite** (bezrozproszeniowy edytor plików z dysku) |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>A</kbd> | Wywołanie asystenta **Novus AI** |
| <kbd>Ctrl</kbd> + <kbd>,</kbd> | Ustawienia aplikacji (motywy, dźwięki, czcionka, konfiguracja AI) |
| <kbd>Ctrl</kbd> + <kbd>S</kbd> | Zapis bieżącej notatki / dokumentu |
| <kbd>Ctrl</kbd> + <kbd>B</kbd> | Przełączenie głównego paska bocznego (Sidebar) |
| <kbd>Ctrl</kbd> + <kbd>\\</kbd> | Zwijanie / rozwijanie drzewa folderów w widoku Notatek |
| <kbd>Ctrl</kbd> + <kbd>F</kbd> / <kbd>Ctrl</kbd> + <kbd>H</kbd> | Pasek **Znajdź** / **Szukaj i Zamień** w edytorze `.nvt` |
| <kbd>Alt</kbd> + <kbd>P</kbd> | Start / Pauza globalnego timera **Pomodoro** |
| <kbd>Alt</kbd> + <kbd>0</kbd> | Przejście do **Ekranu Głównego (Bento)** |
| <kbd>Alt</kbd> + <kbd>1</kbd> .. <kbd>8</kbd> | Przełączanie widoków *(wymaga aktywnego projektu)*: `Alt+1` Zadania (Kanban), `Alt+2` Notatki, `Alt+3` Wykresy/Analityka, `Alt+4` Graf Wiedzy, `Alt+5` Sprinty (Iskry), `Alt+6` Tabela Zadań, `Alt+7` Kalendarz Projektu, `Alt+8` Terminarz/Oś Czasu *(kolejność zakładek w pasku górnym różni się od numeracji skrótów)* |

---

## 📄 Licencja i Zasady Dystrybucji

Projekt udostępniany jest na autorskiej licencji **Noven Non-Commercial Source-Available License v1.0** ([pełny tekst w pliku `LICENSE`](LICENSE)).

Najważniejsze zasady:
1. **Zakaz zarabiania i użycia komercyjnego:** Zabrania się sprzedaży, płatnego hostingu (SaaS), płatnych wdrożeń oraz jakiegokolwiek zarabiania na aplikacji Noven lub jej modyfikacjach.
2. **Modyfikacje tylko z oznaczeniem autora:** Możesz tworzyć własne wersje i modyfikacje do użytku niekomercyjnego, pod warunkiem wyraźnego i widocznego oznaczenia autora aplikacji bazowej (**Damian / ItlumNaimad**) oraz wskazania zmian.
3. **Zakaz redystrybucji w innych miejscach:** Oficjalne wydania oraz instalatory Open Beta dostępne są wyłącznie w [GitHub Releases](https://github.com/ItlumNaimad/Noven/releases). Zabrania się ponownego hostowania lub rozpowszechniania aplikacji i instalatorów na innych portalach, mirrorach czy repozytoriach.
4. **Zakaz podszywania się pod autorstwo:** Zabrania się przypisywania sobie autorstwa aplikacji bazowej Noven oraz podszywania własnych forków pod oficjalne wydanie.

- ✅ **Darmowy użytek:** Zezwala się na bezpłatną instalację, uruchamianie i edycję kodu we własnym zakresie.
- 🔗 **Forki i atrybucja:** Wszelkie forki i publiczne redystrybucje wymagają oznaczenia oryginalnego autora (**Damian / ItlumNaimad**) oraz publikacji na tej samej licencji.
- 🚫 **Użytek niekomercyjny:** Bezwzględny zakaz zarabiania na dystrybucji, sprzedaży i komercyjnym licencjonowaniu oprogramowania.
- 🛡️ **Zakaz podszywania się:** Bezwzględny zakaz podszywania się pod autora projektu.

Szczegółowy tekst licencji znajduje się w pliku [`LICENSE`](LICENSE).

---

<div align="center">
  <sub>Stworzone z pasją dla niezależnych twórców, programistów i architektów wiedzy.</sub>
</div>

<div align="center">

# ✨ Noven
### Aktywny Workspace Projektowy & Baza Wiedzy AI-Ready

[![Tauri v2](https://img.shields.io/badge/Tauri-v2.11-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-1.77+-DEA584?logo=rust&logoColor=white)](https://www.rust-lang.org)
[![SolidJS](https://img.shields.io/badge/SolidJS-1.9-2C4F7C?logo=solid&logoColor=white)](https://www.solidjs.com)
[![SQLite WAL](https://img.shields.io/badge/SQLite-WAL_SingleWriter-003B57?logo=sqlite&logoColor=white)](https://sqlite.org)
[![MCP Protocol](https://img.shields.io/badge/MCP-Server_v2.1_(49_Tools)-8A2BE2?logo=anthropic&logoColor=white)](docs/AI_AGENTS_AND_MCP.md)
[![License: Non-Commercial Source-Available](https://img.shields.io/badge/License-Non--Commercial_v1.0-orange.svg)](LICENSE)

*Noven (**Open Beta v0.9.0**) to lekka, szybka i w 100% lokalna (offline-first) aplikacja desktopowa łącząca tablicę Kanban, Kokpit Dnia i Plan Tygodniowy, system sprintów Scrum, interaktywny graf wiedzy, lokalnego asystenta **Novus AI** z historią rozmów oraz aktywne dokumenty **NovumText (.nvt)**, w pełni zintegrowana z agentami AI (Antigravity, Cursor, Claude Desktop, Claude Code CLI).*

[Pobierz Open Beta (v0.9.0)](https://github.com/ItlumNaimad/Noven/releases) • [Instrukcja Szybkiego Startu](#-szybki-start) • [GitHub Issues & Projects v2](docs/GITHUB_INTEGRATION.md) • [Agenci AI, MCP & Skill (.nvt)](docs/AI_AGENTS_AND_MCP.md) • [Skill NovenText](.agents/skills/noven-text/SKILL.md) • [Specyfikacja Techniczna](docs/SPECIFICATION.md)

</div>

---

## 💡 Dlaczego Noven?

Tradycyjny workflow dewelopera i twórcy wymusza ciągłe przeskakiwanie między wieloma narzędziami:
- **Jira / Trello** do zadań,
- **Obsidian / Notion** do notatek i dokumentacji,
- **Arkusze kalkulacyjne** do metryk sprintu,
- **Osobne okna AI** do analizy kodu.

**Noven eliminuje ten podział.** W Novenie dokumenty tekstowe **NovumText (`.nvt`)** nie są statycznymi plikami — to żywe interfejsy reagujące na bazę danych projektu:
- Zaznaczenie checkboxa `@task{...}` w notatce natychmiast przenosi zadanie do kolumny **Done** na tablicy Kanban.
- Zadania dodane przez AI wprost z Cursora lub Claude Desktop od razu pojawiają się w dokumentacji.
- Całość danych może być przechowywana w **zwykłych plikach tekstowych na Twoim dysku**, dając pełną swobodę wersjonowania w **Gitcie**, podglądu w **GitHub Desktop** oraz synchronizacji przez **Dropbox** lub **Dysk Google**.

---

## 🚀 Kluczowe Możliwości

### 📂 1. Hybrid Vault Directory (Git, Dropbox & Google Drive)
- **Zero blokad bazodanowych:** Dane projektu mogą być zapisywane bezpośrednio w wybranym folderze na dysku jako czytelne pliki:
  - `notes/*.nvt` — rzeczywiste pliki tekstowe dokumentacji,
  - `.noven/tasks.json`, `.noven/sprints.json`, `.noven/project.json` — czysty JSON atomów zadań.
- **Git & GitHub Desktop:** Natywna obsługa kontroli wersji (status, commit, push, pull) oraz przycisk otwierający repozytorium bezpośrednio w **GitHub Desktop**.
- **Cichy File Watcher w tle:** Noven automatycznie wykrywa zmiany wykonane w zewnętrznych edytorach (VS Code, Notatnik) lub pobrane przez chmurę i odświeża interfejs w czasie rzeczywistym.

### 📝 2. NovumText (.nvt) — Aktywny Format Wiedzy
- Autorski parser Rust (Lexer -> AST -> HTML) zapewniający błyskawiczny rendering.
- Wsparcie dla zaawansowanych calloutów z tytułami i markerami: `callout[tip, label="Wskazówka"]{ ... }`.
- Dwukierunkowe powiązania wiedzy (Wikilinki `p{id-naglowka}`) i anotacje `@task{id=...}`.

### 📊 3. Kanban, Sprinty (Iskry) & Analityka (Pryzmat)
- Płynna tablica zadań Kanban (60 FPS drag & drop) z ograniczeniami WIP i priorytetami.
- Planowanie i prowadzenie sprintów Scrum: automatyczne wyliczanie prędkości zespołu (*Velocity*) oraz wykresów spalania (*Burndown Chart*).
- Panel telemetryczny **Pryzmat** monitorujący wskaźniki ukończenia i przewidywalności.

### 🕸️ 4. Interaktywny Graf Powiązań (Obsidian-Style)
- Silnik fizyki `d3-force` renderowany na HTML5 Canvas w 60 FPS.
- Wizualizacja powiązań między dokumentami, nagłówkami i zadaniami.
- Tryb globalnego kosmicznego tła z animacją antygrawitacyjną.

### ⏱️ 5. Wypinany Widget Pomodoro & Sprint Timer
- Miniaturowe, frameless okno pulpitu typu *always-on-top*, które możesz umieścić w dowolnym rogu ekranu podczas pracy w IDE.
- Precyzyjny licznik skupienia synchronizowany ze statystykami sprintu.

### 🤖 6. Głęboka Integracja AI: Novus AI & MCP Server v2.1.0 (49 narzędzi)
- **Novus AI w aplikacji:** Multispektralny czat osadzony w bazie SQLite — trwała historia konwersacji (`novus_conversations` / `novus_messages`), kontekstowe prompty z zadaniami, kalendarzem i sprintami oraz zapis odpowiedzi bezpośrednio jako notatka `.nvt`.
- **Zewnętrzni Agenci AI (MCP + Skill `.nvt`):** Wbudowany serwer MCP (`mcp-server/index.js`, 49 narzędzi i 3 zasoby w tym `noven://nvt-syntax`) oraz skill **NovenText** (`.agents/skills/noven-text/SKILL.md`) dla Antigravity, Cursor, Claude Code CLI, Claude Desktop i Codex.
- **Kokpit Dnia i Plan Tygodniowy:** Widok dnia Focus oraz harmonogram tygodniowy typu plan lekcji z wydarzeniami przedziałowymi i wielodniowymi oraz importem `.ics`.
Noven zawiera wbudowany serwer **Model Context Protocol** z **25 gotowymi narzędziami**, umożliwiając agentom AI (Cursor, Claude Desktop, Antigravity, Kimi, Freebuff) pełną kontrolę nad Twoim workspace'em:
- Tworzenie i reorganizacja zadań na tablicy Kanban,
- Planowanie sprintów,
- Analiza i tworzenie notatek `.nvt`,
- Podgląd grafu powiązań i statystyk telemetrycznych.

---

## 🛠️ Stos Technologiczny

| Warstwa | Technologia | Zastosowanie |
|---|---|---|
| **Powłoka Desktopowa** | [Tauri v2](https://tauri.app) | Lekka (~20 MB instalator, ~80 MB RAM), bezpieczna architektura IPC |
| **Backend** | [Rust 1.77+](https://www.rust-lang.org) | Parser NVT, operacje systemowe Git, Vault Engine, serwer Axum |
| **Frontend** | [SolidJS 1.9](https://www.solidjs.com) | Reaktywność *Fine-Grained*, brak narzutu Virtual DOM, maksymalna wydajność |
| **Baza Danych** | [SQLite](https://sqlite.org) w trybie WAL | Lokalny, superszybki indeks bazy wiedzy i bufor 60 FPS |
| **Wizualizacja** | [D3.js Force](https://d3js.org) + Canvas | Interaktywny graf powiązań wiedzy |
| **AI Protocol** | [MCP Protocol](https://modelcontextprotocol.io) | Standaryzowana komunikacja JSON-RPC ze środowiskami AI |

---

## 🏁 Szybki Start

### Wymagania wstępne:
- Zainstalowany [Node.js](https://nodejs.org) (v18+)
- Zainstalowane środowisko [Rust & Cargo](https://rustup.rs)

### Uruchomienie deweloperskie:
```bash
# 1. Klonowanie repozytorium
git clone https://github.com/ItlumNaimad/Noven.git
cd Noven

# 2. Instalacja zależności frontendu
npm install

# 3. Uruchomienie aplikacji w trybie deweloperskim (Tauri + Vite)
npm run tauri dev
```

### Budowanie produkcyjnego instalatora:
```bash
npm run tauri build
```
Gotowy instalator (`.msi` / `.exe`) znajdziesz w katalogu `src-tauri/target/release/bundle/`. Oficjalne paczki binarne Open Beta dla użytkowników publikowane są w sekcji **GitHub Releases** (nie w drzewie gita).

---

## 🤖 Integracja z Agentami AI (MCP Server & Skill NovenText)

Noven dostarcza gotowy **Serwer MCP (`mcp-server/index.js`, v2.1.0)** z **49 narzędziami** i **3 zasobami** (`noven://projects`, `noven://cockpit`, `noven://nvt-syntax`) oraz dedykowany **Skill NovenText** (`.agents/skills/noven-text/SKILL.md`), dzięki któremu agenci AI potrafią poprawnie pisać aktywne notatki `.nvt` (`@task{}`, `@event{}`, `calendar{}`, tabele, Mermaid).

> Pełna instrukcja pobierania, konfiguracji, weryfikacji i gotowe prompty dla użytkowników oraz agentów AI: [`docs/AI_AGENTS_AND_MCP.md`](docs/AI_AGENTS_AND_MCP.md).

```bash
cd mcp-server
node setup-clients.js
# Opcjonalna weryfikacja protokołu MCP (stdio JSON-RPC):
node test-mcp.js
```

Skrypt automatycznie doda wpis serwera Noven do:
- **Cursor:** `~/.cursor/mcp.json`
- **Claude Desktop:** `%APPDATA%\Claude\claude_desktop_config.json`
- Wypisze gotowy fragment JSON dla **Antigravity IDE**, **Claude Code CLI** i innych klientów MCP.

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

### Skill NovenText (`.agents/skills/noven-text/SKILL.md`):
- Jeśli używasz agenta AI obsługującego `.agents/skills/` (np. Antigravity, Codex, Claude Code), skopiuj katalog `.agents/skills/noven-text/` do katalogu skilli swojego projektu lub globalnej konfiguracji agenta.
- W innych narzędziach wskaż agentowi zasób MCP `noven://nvt-syntax` albo plik `.agents/skills/noven-text/SKILL.md`.

Po uruchomieniu aplikacji Noven asystent AI może bezpośrednio zarządzać Twoimi projektami, harmonogramem i notatkami:
> *"Sprawdź zadania w aktywnej tablicy Novena, dodaj spotkanie do kalendarza i wygeneruj podsumowanie sprintu jako notatkę .nvt."*

---

## ⌨️ Przydatne Skróty Klawiszowe

| Skrót | Działanie |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>K</kbd> | Otwarcie **Palety Komend** (szybkie wyszukiwanie i akcje) |
| <kbd>Ctrl</kbd> + <kbd>N</kbd> | Utworzenie nowego projektu |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>N</kbd> | Szybkie dodanie zadania na tablicę (Quick Task) |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>A</kbd> | Wywołanie asystenta Novus AI |
| <kbd>Ctrl</kbd> + <kbd>,</kbd> | Ustawienia aplikacji (dźwięki, motywy, lore) |
| <kbd>Alt</kbd> + <kbd>1</kbd> .. <kbd>6</kbd> | Szybkie przełączanie widoków (Zadania, Sprinty, Notatki, Analityka, Graf, AI) |

---

## 📄 Licencja i Zasady Dystrybucji (Open Beta v0.9.0)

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

Szczegółowy tekst licencji znajduje się w pliku [LICENSE](LICENSE).

---

<div align="center">
  <sub>Stworzone z pasją dla niezależnych twórców, programistów i architektów wiedzy.</sub>
</div>
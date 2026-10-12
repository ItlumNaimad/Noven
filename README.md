<div align="center">

# ✨ Noven
### Aktywny Workspace Projektowy & Baza Wiedzy AI-Ready

[![Tauri v2](https://img.shields.io/badge/Tauri-v2.11-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-1.77+-DEA584?logo=rust&logoColor=white)](https://www.rust-lang.org)
[![SolidJS](https://img.shields.io/badge/SolidJS-1.9-2C4F7C?logo=solid&logoColor=white)](https://www.solidjs.com)
[![SQLite WAL](https://img.shields.io/badge/SQLite-WAL_SingleWriter-003B57?logo=sqlite&logoColor=white)](https://sqlite.org)
[![MCP Protocol](https://img.shields.io/badge/MCP-Protocol_v2.0-8A2BE2?logo=anthropic&logoColor=white)](https://modelcontextprotocol.io)
[![License: CC BY-NC-SA 4.0](https://img.shields.io/badge/License-CC_BY--NC--SA_4.0-lightgrey.svg)](LICENSE)

*Noven to lekka, szybka i w 100% lokalna (offline-first) aplikacja desktopowa łącząca tablicę Kanban, system sprintów Scrum, interaktywny graf wiedzy oraz aktywne dokumenty w autorskim formacie **NovumText (.nvt)**, w pełni zintegrowana z agentami AI (Cursor, Claude Desktop, Antigravity).*

[Pobierz Beta Release](https://github.com/ItlumNaimad/Noven/releases) • [Instrukcja Szybkiego Startu](#-szybki-start) • [Serwer MCP dla AI](#-integracja-z-agentami-ai-mcp-server) • [Pełna Specyfikacja Techniczna](docs/SPECIFICATION.md)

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

### 🤖 6. Głęboka Integracja AI (MCP Server v2.0)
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
Gotowy instalator (`.msi` / `.exe`) znajdziesz w katalogu `src-tauri/target/release/bundle/`.

---

## 🤖 Integracja z Agentami AI (MCP Server)

Noven udostępnia automatyczny konfigurator dla najpopularniejszych klientów AI:

```bash
cd mcp-server
node setup-clients.js
```

Skrypt automatycznie doda wpis serwera Noven do:
- **Cursor:** `~/.cursor/mcp.json`
- **Claude Desktop:** `%APPDATA%\Claude\claude_desktop_config.json`

### Ręczna konfiguracja w `mcp.json`:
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

Po uruchomieniu aplikacji Noven, asystent AI w Twoim IDE może bezpośrednio zarządzać Twoimi projektami, np.:
> *"Sprawdź zadania w aktywnej tablicy Novena i przenieś zadanie 'Refaktor bazy' do kolumny Done."*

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

## 📄 Licencja

Projekt udostępniany jest na licencji **Creative Commons Uznanie autorstwa - Użycie niekomercyjne - Na tych samych warunkach 4.0 Międzynarodowe ([CC BY-NC-SA 4.0](LICENSE))**.

- ✅ **Darmowy użytek:** Zezwala się na bezpłatną instalację, uruchamianie i edycję kodu we własnym zakresie.
- 🔗 **Forki i atrybucja:** Wszelkie forki i publiczne redystrybucje wymagają oznaczenia oryginalnego autora (**Damian / ItlumNaimad**) oraz publikacji na tej samej licencji.
- 🚫 **Użytek niekomercyjny:** Bezwzględny zakaz zarabiania na dystrybucji, sprzedaży i komercyjnym licencjonowaniu oprogramowania.
- 🛡️ **Zakaz podszywania się:** Bezwzględny zakaz podszywania się pod autora projektu.

Szczegółowy tekst licencji znajduje się w pliku [LICENSE](LICENSE).

---

<div align="center">
  <sub>Stworzone z pasją dla niezależnych twórców, programistów i architektów wiedzy.</sub>
</div>
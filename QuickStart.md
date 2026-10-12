# Noven — Szybki Start (Quick Start)

Przewodnik krok po kroku opisujący jak przygotować środowisko i uruchomić projekt **Noven** za pomocą terminala.

---

## 📋 Wymagania Wstępne (Prerequisites)

Przed pierwszym uruchomieniem upewnij się, że masz zainstalowane:

1. **Node.js** (wersja 18 lub nowsza) oraz **npm**:
   ```bash
   node -v
   npm -v
   ```
2. **Rust & Cargo** (najnowszy stabilny kanał):
   ```bash
   rustc --version
   cargo --version
   ```
   *Jeśli nie posiadasz Rusta, zainstaluj go ze strony [rustup.rs](https://rustup.rs).*
3. **Środowisko kompilacji C++ (Windows)**:
   - Microsoft C++ Build Tools (część *Visual Studio Installer* z zaznaczoną opcją *"Desktop development with C++"*).
   - WebView2 Runtime (domyślnie obecny w systemach Windows 10 i 11).

---

## 🚀 Krok po Kroku: Uruchomienie Projektu

### 1. Instalacja zależności frontendu

Otwórz terminal w głównym katalogu projektu (`Noven`) i pobierz wszystkie pakiety npm:

```bash
npm install
```

---

### 2. Uruchomienie aplikacji w trybie deweloperskim (Tauri + Vite)

Jest to główny tryb pracy łączący **backend w Rust** (baza SQLite, parser NVT, IPC) z **frontendem w SolidJS**:

```bash
npm run tauri dev
```

> **Co się dzieje po wpisaniu tej komendy?**
> 1. Vite startuje lokalny serwer frontendu (http://localhost:5173).
> 2. Cargo kompiluje kod Rust w katalogu `src-tauri/`.
> 3. Otwiera się natywne okno desktopowe aplikacji z automatycznym hot-reloadem zmian w kodzie.

---

### 3. Alternatywa: Uruchomienie samego frontendu w przeglądarce

Jeśli chcesz szybko przetestować lub ostylować komponenty UI bez uruchamiania natywnego okna desktopowego:

```bash
npm run dev
```

Aplikacja będzie dostępna pod adresem: `http://localhost:5173`.
*(Uwaga: w samej przeglądarce natywne wywołania Tauri IPC do bazy danych SQLite korzystają z wbudowanych fallbacków mockowych).*

---

## 🧪 Testy i Diagnostyka

### Testy jednostkowe backendu Rust

Weryfikacja bazy danych SQLite, parsera NovumText, modułu ustawień oraz wyliczania metryk sprintów:

```bash
# Z głównego katalogu:
cargo test --manifest-path src-tauri/Cargo.toml

# Lub bezpośrednio z katalogu src-tauri:
cd src-tauri
cargo test
```

### Sprawdzenie typowania TypeScript (Frontend)

```bash
npx tsc --noEmit
```

### Szybka weryfikacja kompilacji Rusta (bez linkowania)

```bash
cargo check --manifest-path src-tauri/Cargo.toml
```

---

## 📦 Budowanie Wersji Produkcyjnej (Instalator)

Aby zbudować zoptymalizowaną, finalną binarkę produkcyjną (`.exe` na Windowsie wraz z instalatorem):

```bash
npm run tauri build
```

Gotowy plik wykonywalny oraz instalator znajdziesz w katalogu:
`src-tauri/target/release/bundle/`

---

---

## 🤖 Integracja AI & Serwer API dla CLI / Agentów

Noven posiada wbudowany **lokalny serwer HTTP/REST API** (oparty na Axum) oraz **klienta LLM** wspierającego modele lokalne (Ollama, LM Studio) oraz chmurowe (OpenAI, DeepSeek, OpenRouter).

### 1. Lokalny Serwer API (CLI & Agenci)
Przy starcie aplikacji desktopowej Noven automatycznie uruchamia serwer REST na porcie `48901` (lub pierwszym wolnym) i generuje bezpieczny token sesyjny:
- **Port:** zapisywany w `%APPDATA%/noven/.api_port`
- **Token:** zapisywany w `%APPDATA%/noven/.api_token`

#### Przykładowe zapytanie cURL:
```bash
# Odczyt tokenu i portu (PowerShell):
$PORT = Get-Content "$env:APPDATA\noven\.api_port"
$TOKEN = Get-Content "$env:APPDATA\noven\.api_token"

# Sprawdzenie stanu aplikacji:
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:$PORT/api/health

# Lista projektów:
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:$PORT/api/projects
```

Dostępne endpointy:
- `GET /api/health`, `GET /api/status`
- `GET /api/projects`, `POST /api/projects`
- `GET /api/projects/:pid/tasks`, `POST /api/projects/:pid/tasks`
- `POST /api/projects/:pid/tasks/:tid/move`
- `GET /api/projects/:pid/notes`, `POST /api/projects/:pid/notes`
- `GET /api/projects/:pid/notes/:nid`
- `GET /api/projects/:pid/graph`
- `POST /api/nvt/parse`

---

### 2. Konfiguracja Modeli LLM w Aplikacji
1. Otwórz aplikację Noven i przejdź do **Ustawienia** (`Ctrl+,` lub ikona koła zębatego).
2. Wybierz zakładkę **🤖 AI & Integracje**.
3. Zaznacz **Włącz asystenta AI** i wybierz swojego dostawcę:
   - **Ollama:** Uruchom lokalnie `ollama run llama3` (domyślny adres: `http://localhost:11434`). Klucz API nie jest wymagany.
   - **LM Studio / Kompatybilny:** Uruchom lokalny serwer w LM Studio (`http://localhost:1234/v1`).
   - **OpenAI / DeepSeek / OpenRouter:** Wpisz swój klucz API (`sk-...`) oraz model (np. `deepseek-chat`, `gpt-4o-mini`).
4. Kliknij **⚡ Przetestuj połączenie z modelem**, aby zweryfikować łączność.
5. Kliknij **Zapisz ustawienia**.

#### Generowanie podzadań AI w Kanbanie:
- Kliknij na dowolne zadanie w widoku tablicy Kanban, aby otworzyć okno edycji.
- W sekcji opisu kliknij przycisk **🤖 Rozbij na podzadania (AI)**.
- Model przeanalizuje tytuł zadania i automatycznie wygeneruje interaktywną listę kontrolną kroków do zrobienia w formacie `- [ ] ...`.

---

### 3. Serwer MCP (Model Context Protocol) dla Antigravity / Cursor

Noven udostępnia lekki serwer MCP w katalogu `mcp-server/index.js`, umożliwiający agentom AI bezpośrednią inspekcję i edycję bazy danych Noven przez stdio JSON-RPC.

#### Konfiguracja w Antigravity (`.agents/mcp_config.json`):
```json
{
  "mcpServers": {
    "noven": {
      "command": "node",
      "args": ["./mcp-server/index.js"]
    }
  }
}
```

#### Konfiguracja w Cursor (`~/.cursor/mcp.json` lub plik projektu):
```json
{
  "mcpServers": {
    "noven": {
      "command": "node",
      "args": ["C:/Users/naimad/Documents/Noven/mcp-server/index.js"]
    }
  }
}
```

#### Dostępne Narzędzia MCP:
- `noven_get_status` — stan aplikacji, wersja, baza SQLite
- `noven_list_projects` — lista projektów
- `noven_create_project` — tworzenie nowego projektu
- `noven_list_tasks` — lista zadań w projekcie z filtrowaniem
- `noven_create_task` — dodawanie zadania do kolumny
- `noven_move_task` — przesuwanie zadania między kolumnami kanban
- `noven_list_notes` — lista dokumentów .nvt
- `noven_get_note` — pobieranie treści dokumentu
- `noven_create_note` — tworzenie nowej notatki
- `noven_get_graph` — pobranie węzłów i krawędzi grafu powiązań
- `noven_parse_nvt` — parsowanie składni NovumText do HTML i AST

---

## 🛠 Zestawienie Wszystkich Komend

| Czynność | Komenda | Opis |
| :--- | :--- | :--- |
| **Pobranie zależności** | `npm install` | Instaluje pakiety frontendu i Tauri CLI |
| **Uruchomienie Desktop (Dev)** | `npm run tauri dev` | Kompiluje Rust, odpala Vite i otwiera okno aplikacji |
| **Uruchomienie Browser (Dev)** | `npm run dev` | Uruchamia sam frontend na porcie 5173 |
| **Testy jednostkowe Rust** | `cargo test --manifest-path src-tauri/Cargo.toml` | Wykonuje zestaw testów NVT, SQLite i Settings |
| **Budowanie frontendu** | `npm run build` | Kompilacja TypeScript oraz bundling Vite |
| **Sprawdzenie Rust** | `cargo check --manifest-path src-tauri/Cargo.toml` | Błyskawiczny test poprawności składni backendu |
| **Test serwera MCP** | `node ./mcp-server/index.js` | Uruchomienie serwera MCP w trybie JSON-RPC stdio |
| **Budowa na produkcję** | `npm run tauri build` | Tworzy zoptymalizowany plik `.exe` i instalator |


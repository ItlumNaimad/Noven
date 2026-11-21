# Changelog — Noven Desktop

Wszystkie istotne zmiany w projekcie **Noven** są dokumentowane tutaj według konwencji [Keep a Changelog](https://keepachangelog.com/pl/1.1.0/) z podziałem na warstwy oraz materiałem wizualnym z katalogu [`docs/screenshots/`](docs/screenshots/README.md).

---

## [0.9.0-beta.1] — 2026-11-21 (Open Beta)

### Dodano
- **CI/CD & Standard Pracy Inżynierskiej (`.github/workflows/`, `scripts/`, `.agents/skills/noven-engineering-workflow/`):**
  - Równoległy pipeline GitHub Actions (`frontend-quality`, `rust-quality`, `hygiene-and-policy`, `auto-pr-on-green`) oraz bramka pre-release w `release.yml` z sumami kontrolnymi SHA-256.
  - Lokalny runner bramek jakości z auto-pushem po 100% sukcesie (`npm run push` / `scripts/verify-and-push.ps1`) oraz hook `.githooks/pre-push`.
  - Skill `noven-engineering-workflow` egzekwujący tworzenie Sprintu → GitHub Issues → tablicy GitHub Projects v2 przed implementacją, podział branchy na kategorie (`ui/`, `backend/`, `nvt/`, `sync/`, `mcp/`, `ci/`, `docs/`) i atomową segregację commitów.
- **Noven Lite & Integracja Systemowa Windows (`NovenLiteModal`, `tauri.conf.json`, `note_commands.rs`):**
  - Rejestracja powiązań plików `.nvt`, `.md`, `.markdown`, `.txt` oraz `.json` (*„Otwórz za pomocą → Noven”*).
  - Przełącznik formatów, walidacja/formatowanie JSON i bezpośredni zapis na dysk (`Ctrl+S`).
- **GitHub Issues & Projects v2 (`github/`, `docs/GITHUB_INTEGRATION.md`):**
  - Dwukierunkowa synchronizacja kolumn Status na tablicach **GitHub Projects v2**, zachowywanie własnych etykiet repozytorium przy PUSH oraz jawna diagnostyka uprawnień tokena (`gh auth refresh -s project` / PAT).

### Naprawiono
- **NovumText Parser & Mermaid (`src-tauri/src/nvt_parser/`, `mermaidRenderer.ts`):**
  - Scalanie sąsiednich tokenów inline do pojedynczego akapitu `<p>` zamiast rozbijania tekstu na osobne linie.
  - Wsparcie dyrektywy `font_base{15}` oraz mieszanych list z checkboxami (`- +[x]`, `- [x]`).
  - Normalizacja skalowania wysokich diagramów Mermaid (`flowchart TD`) z zachowaniem proporcji `viewBox`.
- **Clippy Strict Mode:** Wyczyszczono wszystkie ostrzeżenia `cargo clippy --all-targets -- -D warnings`.

### Podgląd wizualny (Screenshoty)
> Zrzuty ekranu dla kolejnych wydań trafiają do `docs/screenshots/v0.9.0/` i są linkowane tutaj w formie:
> `![Opis widoku](docs/screenshots/v0.9.0/01-nazwa-widoku.png)`

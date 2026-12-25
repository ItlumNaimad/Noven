# Przewodnik Testowania Aplikacji — Noven App & Noven IDE (Windows)

> **Ostatnia aktualizacja:** 2026-12-25  
> **Zakres:** Szybka weryfikacja live dla **Noven App** i **Noven IDE** na Windows (Sprint 4 / Issue `#54`).

---

## 1. Lokalizacje plików wykonywalnych (Windows)

Po zbudowaniu release (`cargo tauri build`):

| Aplikacja | Plik wykonywalny (release) | Instalatory / pakiety (bundle) |
|-----------|----------------------------|--------------------------------|
| **Noven App** | `target/release/app.exe` | `target/release/bundle/msi/*.msi`<br>`target/release/bundle/nsis/*.exe` |
| **Noven IDE** | `target/release/noven-ide.exe` | `target/release/bundle/msi/*.msi`<br>`target/release/bundle/nsis/*.exe` |

---

## 2. Zmienne środowiskowe (nadpisywanie ścieżek binarek)

Jeśli uruchamiasz aplikacje ze skryptów, niestandardowego katalogu lub chcesz przetestować konkretny build, ustaw:

```powershell
$env:NOVEN_APP_BIN = "C:\sciezka\do\app.exe"
$env:NOVEN_IDE_BIN = "C:\sciezka\do\noven-ide.exe"
```

Obie zmienne nadpisują domyślne wykrywanie plików wykonywalnych w bridge App ↔ IDE.

---

## 3. Checklista szybkich testów live

### A. Mostek App ↔ IDE (live bridge & flagi uruchomieniowe)
1. [ ] Uruchom **Noven App** i otwórz istniejący projekt.
2. [ ] Uruchom **Noven IDE** z App (lub ręcznie) z parametrem `--project <sciezka>` — sprawdź, czy IDE otwiera właściwy katalog roboczy i łączy się z lokalnym API/EventBus.
3. [ ] Przetestuj uruchomienie z flagą `--lite` (tryb odchudzony) oraz `--minimized` (start zminimalizowany do paska/zasobnika).
4. [ ] Zmień zadanie lub notatkę po jednej stronie i potwierdź natychmiastowe odświeżenie po drugiej stronie.

### B. Kokpit Dnia: Poranny Briefing & Time-Blocking
5. [ ] Otwórz Kokpit Dnia i sprawdź kartę **Poranny Briefing AI** (`IDEA-002`): podsumowanie priorytetów i szybkie akcje powinny ładować się bez błędów.
6. [ ] Przeciągnij zadanie na harmonogram dnia / utwórz blok czasowy (**Time-Blocking**, `v0.9.7`) i upewnij się, że zmiana utrzymuje się po przeładowaniu widoku.
7. [ ] Opcjonalnie sprawdź konfigurację silnika OAuth2 PKCE (`v0.9.8`) dla Google Calendar — live sync wymaga podania własnego Google Cloud Client ID.

### C. Kanban: filtr źródła AI i relacje `task_relations`
8. [ ] Na tablicy Kanban przefiltruj zadania według źródła (`AI / MCP / Novus / NVT / UI`, `IDEA-010`) i sprawdź zgodność wyników.
9. [ ] Otwórz szczegóły zadania i utwórz/zweryfikuj powiązania `task_relations` (podzadania / blokery, `IDEA-003`).
10. [ ] Sprawdź mini pasek postępu checklisty na `TaskCard` (`IDEA-009`) oraz auto-save w trybie Podgląd (`IDEA-011`).

### D. Wyszukiwanie FTS5 BM25 i import motywów `.nvtheme` v1
11. [ ] Uruchom wyszukiwanie (`/api/search` lub Command Palette) i zweryfikuj trafność rankingu **FTS5 BM25** dla tytułów oraz treści notatek (`IDEA-017`).
12. [ ] Zaimportuj motyw `.nvtheme` w formacie **v1** i sprawdź, czy tokeny kolorów / typografii poprawnie aplikują się w UI.

### E. Noven IDE: skróty, LSP/DAP, Marketplace i WASM
13. [ ] W **Noven IDE** otwórz szybkie akcje / polecenia AI przez `Ctrl+K` oraz wyszukiwarkę plików przez `Ctrl+P`.
14. [ ] Sprawdź dostępne presety **LSP/DAP** dla języków projektu (autouzupełnianie, diagnostyka, profil debugowania).
15. [ ] Przetestuj import rozszerzenia **`.vsix`** z poziomu Marketplace.
16. [ ] Zweryfikuj ekran/dialog uprawnień dla rozszerzeń **WASM** (dostęp do FS/sieci/procesów zgodnie z zadeklarowanym manifestem).

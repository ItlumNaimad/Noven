# ADR-0005: Vault - Deduplikacja nazw notatek, sumy kontrolne sync_hashes.json i eliminacja pętli echo-import

## Status
Zaakceptowany (Accepted)

## Data
2026-10-21

## Kontekst
Mechanizm Hybrid Vault eksportuje stan bazy SQLite do czytelnych plików na dysku (`.noven/tasks.json`, `.noven/sprints.json`, `notes/*.nvt`), a proces watchera w tle śledzi zmiany zewnętrzne (np. po `git pull`).
Zidentyfikowano dwa krytyczne problemy (DATA-08):
1. **Nadpisywanie notatek**: Nazwa pliku generowana była jako `sanitize(title) + ".nvt"`. Dwie notatki o tej samej nazwie (np. „Spotkanie”) nadpisywały jeden plik, powodując bezpowrotną utratę danych przy ponownym imporcie.
2. **Pętla echo-import**: Eksport z poziomu aplikacji zmieniał datę modyfikacji plików (`mtime`). Watcher traktował to jako „zewnętrzną modyfikację” i bezzwłocznie importował te same pliki do bazy, wywołując niepotrzebne triggery i odświeżenia UI.

## Decyzja
Wprowadzamy wielopoziomową ochronę spójności dyskowej:
1. **Deduplikacja nazw plików w katalogu `notes/`**:
   - Pierwsza notatka o danym tytule zapisywana jest pod czystą nazwą `{slug}.nvt`.
   - Każda kolejna notatka o kolidującym tytule otrzymuje unikalny sufiks oparty na identyfikatorze: `{slug}--{id8}.nvt`.
   - `notes_index.json` mapuje pełne identyfikatory notatek i ich oryginalne tytuły do fizycznych plików.
2. **Rejestr sum kontrolnych `.noven/sync_hashes.json`**:
   - Podczas eksportu do katalogu `.noven/` zapisywany jest słownik sum kontrolnych MD5 wszystkich wygenerowanych plików.
   - Watcher przed zadeklarowaniem zmian zewnętrznych porównuje bieżący hash MD5 pliku z wartością zapisaną w `sync_hashes.json`.
   - Jeśli hash pliku jest zgodny z eksportem Novena, zdarzenie jest ignorowane jako echo własnego zapisu.
3. **Inteligentny import**:
   - Import porównuje treść i metadane; notatki są aktualizowane w bazie tylko wówczas, gdy ich treść na dysku rzeczywiście uległa zmianie.

## Konsekwencje
### Pozytywne
- Całkowite wyeliminowanie pętli echo-import i niepotrzebnego obciążenia procesora.
- Bezpieczeństwo notatek o powtarzających się tytułach.
- Spójność z zewnętrznymi repozytoriami Git i chmurami synchronizującymi (Dropbox, Google Drive).

### Negatywne / Trade-offs
- Wymóg obliczania sumy MD5 (jest to jednak operacja bardzo szybka dla plików tekstowych).

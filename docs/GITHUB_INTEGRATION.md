# Integracja z GitHub Issues & GitHub Projects v2

Noven umożliwia dwukierunkową synchronizację tablicy Kanban (**Atomy Zadań**) oraz **Sprintów (Iskier)** bezpośrednio z **GitHub Issues**, **Milestones** oraz nowoczesnymi tablicami **GitHub Projects v2 (GraphQL)**.

---

## 1. Jak się autoryzować (2 sposoby)

Okno integracji otworzysz z poziomu dowolnego projektu: przejdź do zakładki **Zadania (Kanban)** i kliknij przycisk **GitHub** w prawym górnym rogu nagłówka tablicy.

### Sposób A — GitHub CLI (`gh`) [Najprostszy]
Jeśli używasz oficjalnego narzędzia `gh` w systemie Windows/macOS/Linux:
```bash
gh auth login
gh auth refresh -s project
```
> **Ważne:** Domyślne logowanie `gh auth login` nie obejmuje tablic **GitHub Projects v2**. Dopiero dodanie `gh auth refresh -s project` odblokowuje listę i zmianę kolumn tablic Projects v2. Noven wykrywa sesję `gh` automatycznie bez wklejania tokena.

### Sposób B — Personal Access Token (PAT) wklejony w aplikacji
W modalu **Integracja GitHub** wklej token w polu PAT i kliknij **Połącz**:

- **Classic PAT (najprostszy i obsługuje też projekty organizacji):**
  Zaznacz zakresy:
  - `repo` (pełny dostęp do Issues i repozytoriów prywatnych/publicznych)
  - `project` (pełny dostęp do tablic GitHub Projects v2)
  - *(opcjonalnie)* `read:org` — jeśli chcesz widzieć tablice Projects v2 należące do Twoich organizacji.
- **Fine-grained PAT (token szczegółowy):**
  - *Repository permissions:* **Issues → Read and write**, **Metadata → Read-only**
  - *Account permissions:* **Projects → Read and write**

---

## 2. Podłączenie repozytorium i tablicy GitHub Projects v2 krok po kroku

1. Otwórz projekt w Novenie → zakładka **Zadania**.
2. Kliknij przycisk **GitHub** na górnym pasku Kanban.
3. Sprawdź sekcję **Status Konta GitHub** (musi widnieć zielony badge **Zalogowano**).
4. Wybierz **Repozytorium GitHub** z listy konta (lub kliknij *„Wpisz ręcznie owner/repo”*, aby podać dowolne repo, np. `ItlumNaimad/Noven`) oraz **Kierunek synchronizacji**:
   - **Dwukierunkowa** *(zalecana)* — pobiera nowe Issues z GitHuba i wysyła zmiany/nowe zadania z Novena.
   - **Tylko pobieraj (PULL)** — traktuje GitHub jako źródło prawdy.
   - **Tylko wysyłaj (PUSH)** — wysyła zadania i zmiany z Novena na GitHub.
5. *(Opcjonalnie — GitHub Projects v2)* W sekcji **GitHub Projects v2 (GraphQL) i Automatyzacja**:
   - Wybierz z listy swoją tablicę **Tablica Projects v2**.
   - Noven automatycznie wykryje pole `Status` i spróbuje dopasować jego opcje (`Todo`, `In Progress`, `Done`) do Twoich kolumn w Novenie.
   - Możesz również włączyć **Auto-sync w tle** (co 5, 10 lub 30 minut) oraz **Synchronizuj GitHub Milestones jako Sprinty (Iskry)**.
6. W tabeli **Mapowanie Kolumn Kanbanu, Etykiet i Opcji Projects v2** sprawdź ustawienia dla każdej kolumny:
   - **Stan Issue:** `Issue Open` lub `Issue Closed (Done)`
   - **Etykieta statusu (opcjonalnie):** np. `status:in-progress`, `status:in-review` (Noven utworzy brakujące etykiety w repo automatycznie)
   - **Kolumna Project v2 (opcjonalnie):** wybór opcji pola `Status` na tablicy GitHub Project v2.
7. Kliknij **Zapisz i Połącz**, a następnie **Synchronizuj teraz** (lub ikonę odświeżania obok przycisku GitHub na pasku Kanban).

---

## 3. Jak działa synchronizacja i ochrona danych

- **Bezpieczne zachowywanie własnych etykiet na GitHubie:** Przy aktualizacji zadania z Novena aplikacja podmienia wyłącznie swoje etykiety statusu (`status:*` / zmapowane w kolumnach) oraz priorytetu (`priority:high`, `priority:critical`), pozostawiając wszystkie Twoje etykiety repozytorium (`bug`, `enhancement`, `v8-0` itp.) nietknięte.
- **Dwukierunkowe kolumny Projects v2:** Zmiana kolumny karty bezpośrednio na tablicy GitHub Projects v2 przesuwa zadanie na odpowiednią kolumnę w Novenie podczas PULL (nawet jeśli Issue nie zmieniło tytułu ani etykiet), a przeniesienie karty w Novenie aktualizuje pole `Status` w Project v2 podczas PUSH.
- **Milestones → Sprinty:** Otwarte i zamknięte kamienie milowe (Milestones) z repozytorium mogą być automatycznie importowane jako sprinty (*Iskry*), z przypisywaniem zadań powiązanych z danym Milestone.
- **Rozwiązywanie konfliktów (`SyncConflictModal`):** Jeśli to samo zadanie zostało zmienione jednocześnie lokalnie w Novenie i zdalnie na GitHubie od ostatniej synchronizacji, Noven **niczego nie nadpisuje po cichu** — oznacza zadanie pomarańczowym licznikiem konfliktów w nagłówku i pozwala ręcznie wybrać wersję (**Zachowaj z Novena [Push]** lub **Pobierz z GitHuba [Pull]**).

---

## 4. Najczęstsze problemy (FAQ)

- **Lista „Tablica Projects v2” jest pusta lub pojawia się ostrzeżenie o scope `project`:**
  - Jeśli zalogowano automatycznie przez lokalne GitHub CLI (`gh`) bez uprawnień `project`, możesz uruchomić `gh auth refresh -s project` w terminalu i kliknąć **Odśwież listy**, **albo** kliknąć **Zmień token** (lub **Podaj własny Token PAT** w komunikacie ostrzeżenia), aby nadpisać sesję CLI własnym PAT.
  - Przycisk **Wyłącz CLI** pozwala całkowicie wyłączyć automatyczne wykrywanie sesji `gh`, a **Użyj GitHub CLI (gh)** przywraca je z powrotem.
  - Jeśli używasz PAT, upewnij się, że zaznaczono `project` (Classic PAT) lub `Account permissions → Projects: Read & write` (Fine-grained PAT).
- **Wykryto konflikt po zmianie po obu stronach:**
  - Kliknij pomarańczowy przycisk z ikoną trójkąta ostrzegawczego w nagłówku Kanban (lub w oknie integracji GitHub) i wybierz wersję docelową.
- **Nie widać nowo utworzonej tablicy lub repozytorium:**
  - Kliknij **Odśwież listy** obok statusu konta w oknie **Integracja GitHub** lub wpisz repozytorium ręcznie w formacie `właściciel/nazwa`.

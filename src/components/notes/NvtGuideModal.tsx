import { type Component, createSignal, createEffect, For, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { invoke } from '@tauri-apps/api/core';
import { renderMermaidDiagrams } from '../../lib/mermaidRenderer';
import { BookOpen, FileText, Search, Copy, Check, ExternalLink, Sparkles, Plus, Grid, Columns } from 'lucide-solid';
import { handleEditorKeyDown } from '../../lib/editorUtils';
import { toastStore } from '../../services/toastStore';
import '../../styles/editor.css';

interface NvtGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsertSnippet?: (snippet: string) => void;
}

interface NvtPreset {
  id: string;
  category: string;
  name: string;
  badge: string;
  code: string;
}

interface NvtCardItem {
  id: string;
  category: 'tasks' | 'callouts' | 'formatting' | 'tables' | 'charts' | 'graph' | 'calendar';
  title: string;
  syntax: string;
  badge: string;
  description: string;
  code: string;
}

const NVT_PRESETS: NvtPreset[] = [
  {
    id: 'full_demo',
    category: 'all',
    name: '✦ Pełna Architektura AST (Stitch Showcase)',
    badge: 'AST v2.4',
    code: `module: "Noven.Core.Memory" | spec: 2.4.0
# Architektura Pamięci Zera-Kopii & Zadania Sprintu

:::callout[danger]{title="Krytyczny Rygor Pamięci WAL"}
Wszystkie bufory transakcyjne muszą zwalniać wskaźniki bez alokacji sterty.
Naruszenie paradygmatu skutkuje SIGSEGV w wątku replikatora.
:::

:::callout[tip]{title="Optymalizacja SIMD JSON"}
Wykorzystaj wektoryzację AVX2 / NEON do bezkopiącego parsowania AST.
:::

## Rejestr Zadań Wątku Atomowego:
+[] @task{id="ATOM-104", priority="critical", est="6h"} Naprawić deadlock połączenia SQLite
+[x] @task{id="ATOM-112", priority="high", est="3h"} Zaimplementować ring buffer zerokopii

table{border=1}
[! Segment Pamięci !|! Rejestr SIMD !|! Status Lock !]
[ WAL_Buffer_01  | YMM0 (256b)  | Zatwierdzony ]
[ Ring_Offset_64 | ZMM1 (512b)  | Oczekujący   ]

note{
Wszystkie operacje bazy danych Noven synchronizują się w trybie WAL z automatyczną deduplikacją.
}`,
  },
  {
    id: 'tasks',
    category: 'tasks',
    name: '[@task{} Zadania Atomowe & Checkboxy]',
    badge: 'Kanban Sync',
    code: `## Zadania Atomowe w Dokumencie

Zadania oznaczone znacznikiem @task są automatycznie mapowane w bazie SQLite projektu oraz widoczne w tablicy Kanban:

+[] Zaimplementować bezpieczną pulę SQLite @task{priority="critical", column="To Do", est="4h"}
+[] Dodać neonowe pasy nagłówków kolumn @task{priority="high", column="In Progress"}
+[x] Zintegrować shader WebGL Antigravity @task{priority="medium", column="Done"}

Lokalne punkty kontrolne (bez synchronizacji do Kanbana):
+[] Krok 1: Przegląd architektury
+[x] Krok 2: Konfiguracja modułu
+[/] Krok 3: Testy integracyjne w toku
+[~] Krok 4: Anulowany alternatywny wariant`,
  },
  {
    id: 'callouts',
    category: 'callouts',
    name: '[@callout{} Bloki Wyróżnień & Ramki]',
    badge: 'Stylowe Ramki',
    code: `# Rodzaje Bloków Wyróżnień

note{
To jest standardowa notatka informacyjna. Doskonale nadaje się do przekazywania kontekstu.
}

warn{
Uwaga: Zmiana struktury bazy danych wymaga uruchomienia migracji w transakcji!
}

error{
Krytyczny błąd: Próba zapisu do bazy bez blokady muteksu pisarza wywoła SQLITE_BUSY.
}

tip{
Wskazówka z zagnieżdżonym zadaniem Kanban:
+[] Zaimplementować parser NVT @task{column="To Do", priority=medium}
}

box{label="Decyzja Architektoniczna Novus", border=#6366f1, bg=#1f1f2e, icon="⚡", color="#c0c1ff"}
Wszystkie polecenia AI CLI tools (Freebuff, Kimi, Antigravity) komunikują się przez lokalne API REST i WebSocket.
box{}`,
  },
  {
    id: 'module_spec',
    category: 'callouts',
    name: '[Specyfikacja Modułu & Dyrektywy :::]',
    badge: 'Spec & Directives',
    code: `module: "Noven.Core.Memory" | spec: 2.4.0 | status: "Stable" | arch: "x86_64/arm64"

# Architektura Pamięci Zera-Kopii & Zadania Sprintu

:::callout[danger]{title="Krytyczny Rygor Pamięci WAL"}
Wszystkie bufory transakcyjne muszą zwalniać wskaźniki bez alokacji sterty.
Naruszenie paradygmatu skutkuje SIGSEGV w wątku replikatora.
:::

:::callout[tip]{title="Optymalizacja SIMD JSON"}
Wykorzystaj wektoryzację AVX2 / NEON do bezkopiącego parsowania AST.
:::

note{
Nagłówek "module: ... | spec: ..." tworzy luksusowy szklany pasek metadanych architektonicznych, a składnia ":::callout[rodzaj]{title=...} ... :::" to kompatybilny standard bloków wyróżnień.
}`,
  },
  {
    id: 'lists',
    category: 'formatting',
    name: '[Listy Wielopoziomowe & Podpunkty Tab]',
    badge: 'Podpunkty & Tab',
    code: `## Listy Wielopoziomowe i Podpunkty (Klawisz Tab)

Możesz używać klawisza Tab lub Shift+Tab do wcięć i tworzenia podpunktów:

- Główny moduł Noven
	- Silnik parsowania NovumText (.nvt)
		- Zagnieżdżanie zadań @task{} w boxach tip{} / note{}
		- Wielopoziomowe listy punktowane i numerowane
	- Warstwa SQLite (pojedynczy pisarz, tryb WAL)
- Widoki aplikacji
	- Tablica Kanban (Drag & Drop)
	- Wykresy i analityka projektu

1. Krok inicjalny
	1. Odczyt konfiguracji
	2. Uruchomienie lokalnego API
2. Krok wykonawczy`,
  },
  {
    id: 'tables',
    category: 'tables',
    name: '[Zaawansowane Tabele & Scalanie]',
    badge: 'Colspan / Rowspan',
    code: `# Tabele z Zaawansowanym Układem

table{border=1}
[! Komponent !|! Rola w Systemie !|! Status !]
[ Tauri v2    | Rust Core Backend | Stabilny ]
[ SolidJS     | Fine-grained UI   | Płynny 60fps ]
[ SQLite      | Jedyne źródło prawdy | Zero-sync-loss ]

Scalanie kolumn w prawo za pomocą znaku |>:
table{border=1}
[! Moduł !|! Zakres Funkcjonalności !|! Uwagi !]
[ Rdzeń Noven | Pełny dostęp do bazy i systemu plików |> | Architektura offline-first ]
[ Edytor NVT  | Kolorowanie składni | Live Preview | JIT Parser ]`,
  },
  {
    id: 'charts',
    category: 'charts',
    name: '[Wizualizacja Wykresów & Postęp SVG]',
    badge: 'SVG Live Charts',
    code: `# Wizualizacja Wykresów w Dokumentach NVT

Wykresy NovumText renderują interaktywne, stylowe wektory SVG bezpośrednio z adnotacji:

## 1. Pasek Postępu Projektu
progress_bar{value=78, max=100, label="Sprint 3 — Implementacja Silnika", color="#6366f1"}

## 2. Dzienny Dowóz Atomów (Słupkowy)
bar_graph{values="12,18,15,24,30,22,27", labels="Pn,Wt,Śr,Cz,Pt,So,Nd", title="Ukończone atomy w bieżącym tygodniu"}

## 3. Wykres Kołowy / Donut Statusu
circle_graph{done=16, in_progress=5, todo=3, title="Stan zadań bieżącego etapu"}

## 4. Wykres Burndown Sprintu
burndown{sprint="Sprint Alfa", total=35, days=10, values="35,31,28,24,20,16,11,8,3,0"}

## 5. Porównanie Velocity Sprintów
velocity{values="24,28,25,32,36", target=30}`,
  },
  {
    id: 'graph',
    category: 'graph',
    name: '[Graf Wiedzy & Wikilinki [[...]] i p{}]',
    badge: 'Knowledge Graph & Wikilinks',
    code: `# Architektura Systemu @id{architektura}

NovenText w pełni wspiera dwukierunkowe powiązania grafu wiedzy. Możesz używać składni \`p{}\` lub wikilinków \`[[...]]\`:

## Co można wpisać do p{...}?
1. Tytuł lub plik: \`p{Baza Danych}\`, \`p{architektura.nvt}\`, \`p{readme.md}\`, \`p{todo.txt}\`
2. Konkretny nagłówek w pliku: \`p{Baza Danych#migracje}\`
3. Nagłówek w bieżącym dokumencie: \`p{#backend}\`
4. Z własną etykietą wyświetlaną: \`p{Baza Danych#migracje | Zarządzanie Schematem}\`

💡 Wskazówka: Możesz po prostu przeciągnąć plik z drzewa notatek po lewej stronie i upuścić go na edytor tekstu — link wstawi się automatycznie w miejscu upuszczenia!

## Odpowiedniki w Wikilinkach ([[...]]):
- Link do notatki: [[Baza Danych]]
- Link z aliasem wyświetlania: [[Baza Danych|Dokumentacja SQLite]]
- Link do nagłówka: [[Baza Danych#migracje|Migracje Bazy]]

## Moduł Backend @id{backend}
Silnik bazy danych opiera się na SQLite ze ścisłym modelem pojedynczego pisarza.
Zapisanie tego dokumentu automatycznie zaktualizuje powiązania w tabeli \`note_links\` oraz na interaktywnym Grafie Wiedzy!`,
  },
  {
    id: 'images',
    category: 'formatting',
    name: '[Grafika & Obrazki NVT (Skalowanie i Marginesy)]',
    badge: 'Media & Obrazki',
    code: `# Osadzanie Grafiki i Obrazków w NVT

NovumText pozwala na wstawianie obrazków z pełną kontrolą nad skalowaniem, marginesami, wyrównaniem i podpisami.

## 1. Składnia Blokowa NVT: image{}
image{src="https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800", width=520, margin="20px auto", align="center", radius=12, shadow=true, alt="Abstrakcyjna geometria 3D", caption="Rysunek 1: Wizualizacja struktury atomowej"}

## 2. Składnia z Własnym Skalowaniem i Marginesem:
img{src="https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=600", scale=0.75, margin="16px 0", align="left", radius=10, border="#6366f1"}

## 3. Składnia Markdown z Parametrami NVT:
![Logo Noven](https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=400){width=360, margin="12px auto", align=center}
`,
  },
  {
    id: 'trace_and_colors',
    category: 'callouts',
    name: '[@trace{} Ślad Rozumowania AST & Kolory Tekstu]',
    badge: 'AST Trace & Kolory',
    code: `# Składany Ślad Rozumowania AST & Kolorowanie Tekstu

@trace{title="Wielo-spektralny ślad myślenia (AST Trace)", badge="4 fazy", collapsible=true}
c{#10b981}[[1. Katalizator Ingestion]] Zindeksowano zależności, schematy pamięci i dokumenty projektu.
c{#38bdf8}[[2. Krystalizacja AST]] Zmapowano dyrektywy formatu NovumText (.nvt) z zerową alokacją sterty.
c{#93c5fd}[[3. Atomy Decomp]] Wyodrębniono zadania robocze i powiązania kanbanu.
c{#fbbf24}[[4. Iskra Focus Check]] Zweryfikowano obciążenie bieżącego sprintu.
@end

## Kolorowanie Fragmentów Tekstu:
Możesz nadawać kolory dowolnym fragmentom tekstu:
- c{cyan}[Błękitny akcent neonowy]
- c{#10b981}[Szmaragdowy status sukcesu]
- c{amber}[Bursztynowe ostrzeżenie]
- c{rose}[Różowo-czerwony priorytet krytyczny]
- [Tekst z atrybutem koloru]{color="#a855f7"}

## Linia Pionowa w Tej Samej Linii:
||| c{emerald}[Szybki status] Linia pionowa i tekst w tej samej linijce!
vline{height="1.4em", color="#38bdf8"} c{cyan}[Wpis architektury] Tekst bezpośrednio obok separatora.
`,
  },
  {
    id: 'alignment',
    category: 'formatting',
    name: '[Pozycjonowanie Tekstu (Lewo, Środek, Prawo, Justowanie)]',
    badge: 'Wyrównanie & Align',
    code: `# Pozycjonowanie i Wyrównywanie Tekstu w NVT

NovumText wspiera dedykowane bloki i znaczniki inline do wyrównywania tekstu:

## 1. Wyśrodkowanie (center)
center{
Ten tekst jest idealnie wyśrodkowany na stronie dokumentu.
Możesz umieszczać tu dedykowane cytaty, wstępy lub hasła.
}

## 2. Wyrównanie do Prawej (right)
right{
Autor: Zespół Noven
Data wydania: 2026-10-24
Wersja specyfikacji: 2.5
}

## 3. Wyjustowanie / Wypełnienie Tekstu (justify)
justify{
Wyjustowany akapit rozkłada odstępy między wyrazami równomiernie od lewej do prawej krawędzi bloku, gwarantując elegancki, profesjonalny wygląd typograficzny artykułu lub raportu.
}

## 4. Wyrównanie Inline:
Możesz również formatować poszczególne fragmenty: center{wyśrodkowany fragment}, right{podpis po prawej} lub align{justify, długi wyjustowany fragment tekstu}.`,
  },
  {
    id: 'mermaid',
    category: 'charts',
    name: '[Diagramy Mermaid (Grafy, Sekwencje, Stany)]',
    badge: 'Mermaid AST',
    code: `# Diagramy Mermaid w Dokumentach NVT

Noven renderuje interaktywne diagramy Mermaid bezpośrednio w podglądzie dokumentu!

## 1. Graf Przepływu (Flowchart):
\`\`\`mermaid
graph TD
    A[Start: Inicjalizacja Projektu] --> B{Wybór Architektury}
    B -->|Tauri v2 + Rust| C[Wysoka Wydajność]
    B -->|Electron| D[Wysoki Narzut RAM]
    C --> E[Noven Core Ready]
\`\`\`

## 2. Diagram Sekwencji:
\`\`\`mermaid
sequenceDiagram
    autonumber
    actor Dev as Programista
    participant UI as Noven UI
    participant Rust as Rust Backend
    participant SQLite as SQLite WAL
    Dev->>UI: Wstaw zadanie @task
    UI->>Rust: parse_nvt_content
    Rust->>SQLite: Transakcja WAL
    SQLite-->>UI: Live Event task-created
\`\`\`

## 3. Diagram Stanów:
\`\`\`mermaid
stateDiagram-v2
    [*] --> Planowane
    Planowane --> WToku: Przeciągnięcie w Kanbanie
    WToku --> Przegląd: Oznaczenie checkboxa
    Przegląd --> Ukończone: Zatwierdzenie
    Ukończone --> [*]
\`\`\``,
  },
];

const NVT_CARDS: NvtCardItem[] = [
  {
    id: 'card_trace',
    category: 'callouts',
    title: 'Ślad Myślenia AST (Składany)',
    syntax: '@trace{badge="4 fazy", collapsible=true}',
    badge: 'AST Trace & Collapse',
    description: 'Składana ramka rozumowania Novusa z nagłówkiem, licznikiem faz, animowanym chevronem i kolorowym śladem.',
    code: `@trace{title="Wielo-spektralny ślad myślenia (AST Trace)", badge="4 fazy", collapsible=true}
c{#10b981}[[1. Katalizator Ingestion]] Zindeksowano zależności i schematy projektu.
c{#38bdf8}[[2. Krystalizacja AST]] Zmapowano dyrektywy formatu NovumText (.nvt).
c{#93c5fd}[[3. Atomy Decomp]] Wyodrębniono zadania robocze kanbanu.
c{#fbbf24}[[4. Iskra Focus Check]] Zweryfikowano obciążenie sprintu.
@end`,
  },
  {
    id: 'card_colored_text',
    category: 'formatting',
    title: 'Kolorowanie Fragmentów Tekstu',
    syntax: 'c{color}[tekst] | color{...}[tekst] | [tekst]{color=...}',
    badge: 'Kolorowy Tekst',
    description: 'Precyzyjne kolorowanie pojedynczych słów lub całych zdań kodami HEX (#38bdf8) lub nazwami (cyan, emerald, amber, rose).',
    code: `c{cyan}[Błękitny akcent] oraz c{#10b981}[Szmaragdowy sukces]
[Własny kolor z atrybutu]{color="#f59e0b"}`,
  },
  {
    id: 'card_inline_vline',
    category: 'formatting',
    title: 'Linia Pionowa w Linii Tekstu',
    syntax: '||| tekst | vline{color=...} tekst',
    badge: 'Inline VLine',
    description: 'Wstawia pionową kreskę rozdzielającą bez łamania wiersza — tekst kontynuuje się bezpośrednio w tej samej linii.',
    code: `||| c{emerald}[Status] Wszystkie testy zaliczone w tej samej linii!
vline{height="1.3em", color="#38bdf8"} c{cyan}[Architektura] Zero-alloc Rust AST.`,
  },
  {
    id: 'card_task',
    category: 'tasks',
    title: 'Zadanie Atomowe z Kanbana',
    syntax: '+[] @task{column="...", priority=...}',
    badge: 'Kanban Live Sync',
    description: 'Tworzy zadanie atomowe zsynchronizowane bezpośrednio z tablicą Kanban i bazą SQLite projektu.',
    code: `+[] Zaimplementować bezpieczną pulę SQLite @task{priority="critical", column="To Do", est="4h"}
+[x] Zintegrować shader WebGL Antigravity @task{priority="medium", column="Done"}`,
  },
  {
    id: 'card_checkbox',
    category: 'tasks',
    title: 'Checkboxy Wielostanowe',
    syntax: '+[] | +[x] | +[/] | +[~]',
    badge: 'Lokalne Punkty',
    description: 'Lokalne checkboxy dokumentu bez synchronizacji do Kanbana: puste, zrealizowane, w toku i anulowane.',
    code: `+[] Krok 1: Wstępna analiza
+[x] Krok 2: Konfiguracja modułu
+[/] Krok 3: Testy jednostkowe w toku
+[~] Krok 4: Anulowany wariant`,
  },
  {
    id: 'card_callouts',
    category: 'callouts',
    title: 'Bloki Wyróżnień Callout',
    syntax: 'tip{} | note{} | warn{} | error{}',
    badge: 'Stylizowane Ramki',
    description: 'Estetyczne panele z kolorowymi ramkami, ikonami i wsparciem dla zagnieżdżonych zadań atomowych.',
    code: `tip{
Wskazówka architektoniczna z zagnieżdżonym zadaniem:
+[] Optymalizacja indeksów @task{column="To Do", priority=high}
}

warn{
Uwaga: Migracje bazy danych SQLite wymagają wyłącznej blokady muteksu pisarza!
}`,
  },
  {
    id: 'card_box',
    category: 'callouts',
    title: 'Ramki Własne Box',
    syntax: 'box{label="...", border=..., bg=..., icon="..."}',
    badge: 'Custom UI Box',
    description: 'Dowolnie personalizowane ramki z własną etykietą, kolorem obramowania, tłem i ikoną Unicode.',
    code: `box{label="Decyzja Novus", border=#6366f1, bg=#1f1f2e, icon="⚡", color="#c0c1ff"}
Wszystkie polecenia AI CLI (Freebuff, Kimi, Antigravity) komunikują się przez lokalne API REST i WebSocket.
box{}`,
  },
  {
    id: 'card_lists',
    category: 'formatting',
    title: 'Wielopoziomowe Listy & Wcięcia Tab',
    syntax: '- Poziom 1 \\n \\t - Poziom 2',
    badge: 'Podpunkty & Tab',
    description: 'Pełna obsługa klawiszy Tab i Shift+Tab dla wcięć, list wielopoziomowych oraz podpunktów numerycznych.',
    code: `- Architektura Noven
	- Silnik parsowania NovumText (.nvt)
		- Zagnieżdżanie zadań @task{} w ramkach
		- Wykresy wektorowe SVG
	- Warstwa SQLite (pojedynczy pisarz)
1. Krok inicjalny
	1. Odczyt konfiguracji
	2. Uruchomienie lokalnego API`,
  },
  {
    id: 'card_formatting',
    category: 'formatting',
    title: 'Formatowanie Tekstu & Nagłówki',
    syntax: '*{bold} | _{italic} | __{underline} | ~{strike}',
    badge: 'Typografia',
    description: 'Bogate formatowanie tekstu z obsługą pogrubień, kursywy, podkreśleń, przekreśleń i rozmiarów czcionek.',
    code: `# Nagłówek H1 Główny
## Nagłówek H2 Podsekcji
Tekst *{pogrubiony}, _{kursywa}, __{podkreślony} oraz ~{przekreślony}.
+++{Powiększony tekst} oraz --{pomniejszony tekst kontekstowy}`,
  },
  {
    id: 'card_image',
    category: 'formatting',
    title: 'Obrazki, Marginesy & Skalowanie',
    syntax: 'image{src="...", width=..., margin="...", align="..."}',
    badge: 'Media & Obrazki',
    description: 'Osadzanie obrazków z pełną kontrolą nad skalowaniem (px, %, scale), marginesami, wyrównaniem (center, left, right) oraz podpisami.',
    code: `image{src="https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800", width=480, margin="18px auto", align="center", radius=10, shadow=true, caption="Wizualizacja NVT"}`,
  },
  {
    id: 'card_tables',
    category: 'tables',
    title: 'Zaawansowane Tabele & Scalanie',
    syntax: 'table{border=1} [! H1 !|! H2 !] [ C1 |> | C3 ]',
    badge: 'Colspan |>',
    description: 'Tabele z nagłówkami `[! ... !]`, zwykłymi komórkami oraz scalaniem kolumn w prawo za pomocą znaku `|>`',
    code: `table{border=1}
[! Komponent !|! Rola w Systemie !|! Status !]
[ Tauri v2    | Rust Core Backend | Stabilny ]
[ SolidJS     | Fine-grained UI   | Płynny 60fps ]
[ Rdzeń Noven | Pełny dostęp do bazy i dysku |> | Architektura offline-first ]`,
  },
  {
    id: 'card_progress',
    category: 'charts',
    title: 'Pasek Postępu Projektu',
    syntax: 'progress_bar{value=..., max=..., label="...", color="..."}',
    badge: 'SVG Live Chart',
    description: 'Neonowy, holograficzny pasek postępu ze wskaźnikiem realizacji, animacją rozkwitu i statystykami.',
    code: `progress_bar{value=78, max=100, label="Sprint 3 — Implementacja Silnika", color="#6366f1"}`,
  },
  {
    id: 'card_bargraph',
    category: 'charts',
    title: 'Wykres Słupkowy Dowozu',
    syntax: 'bar_graph{values="...", labels="...", title="..."}',
    badge: 'SVG Live Chart',
    description: 'Stylowe słupki z cieniami, szklanym połyskiem, dynamicznymi etykietami i automatyczną sumą/średnią.',
    code: `bar_graph{values="12,18,15,24,30,22,27", labels="Pn,Wt,Śr,Cz,Pt,So,Nd", title="Ukończone atomy w bieżącym tygodniu"}`,
  },
  {
    id: 'card_circle',
    category: 'charts',
    title: 'Wykres Kołowy / Donut Statusu',
    syntax: 'circle_graph{done=..., in_progress=..., todo=...}',
    badge: 'SVG Live Chart',
    description: 'Wykres kołowy donut z gradientem, animacją narastania okręgów i legendą statusów zadań.',
    code: `circle_graph{done=16, in_progress=5, todo=3, title="Stan zadań bieżącego etapu"}`,
  },
  {
    id: 'card_burndown',
    category: 'charts',
    title: 'Wykres Spalania Burndown',
    syntax: 'burndown{sprint="...", total=..., days=..., values="..."}',
    badge: 'SVG Live Chart',
    description: 'Wizualizacja linii idealnego spalania punktów vs rzeczywisty dowóz atomów zespołu w sprincie.',
    code: `burndown{sprint="Sprint Alfa", total=35, days=10, values="35,31,28,24,20,16,11,8,3,0"}`,
  },
  {
    id: 'card_velocity',
    category: 'charts',
    title: 'Wykres Velocity Sprintów',
    syntax: 'velocity{values="...", target=...}',
    badge: 'SVG Live Chart',
    description: 'Porównanie tempa pracy w kolejnych sprintach z zaznaczoną linią referencyjną celu.',
    code: `velocity{values="24,28,25,32,36", target=30}`,
  },
  {
    id: 'card_wikilinks',
    category: 'graph',
    title: 'Wikilinki Dwukierunkowe',
    syntax: '[[Notatka]] | [[Notatka|Alias]] | [[Notatka#nagłówek]]',
    badge: 'Knowledge Graph',
    description: 'Obsidianowe powiązania grafu wiedzy synchronizowane do SQLite: notatki, aliasy oraz bezpośrednie sekcje.',
    code: `- Link do notatki: [[Baza Danych]]
- Link z aliasem: [[Baza Danych|Dokumentacja SQLite]]
- Link do sekcji: [[Baza Danych#migracje]]`,
  },
  {
    id: 'card_anchors',
    category: 'graph',
    title: 'Kotwice @id{} & Odnośniki p{}',
    syntax: 'p{plik#sekcja | etykieta}',
    badge: 'Native Graph Links',
    description: 'Odnośniki punktowe do notatek (.nvt, .md, .txt), kotwic @id{} lub nagłówków #. Wspiera upuszczanie plików z drzewa.',
    code: `## Architektura Systemu @id{architektura}
Przejdź do pliku: p{baza-danych.nvt}
Przejdź do sekcji: p{architektura#backend | Backend Architektury}
Lokalny skok w dokumencie: p{#backend}`,
  },
  {
    id: 'card_event_ref',
    category: 'calendar',
    title: 'Odnośnik do Wydarzenia @event{}',
    syntax: '@event{short_id} | @event{tytuł} | @event{id|alias}',
    badge: 'Live Calendar Ref',
    description: 'Wstawia interaktywny chip wydarzenia z bazy SQLite (tytuł, przedział godzin lub wielodniowy zakres oraz lokalizację). Kliknięcie chipa pozwala na jego edycję.',
    code: `- Najbliższe konsultacje: @event{ev01}
- Z własną etykietą: @event{ev01|Konsultacje Semestralne}`,
  },
  {
    id: 'card_calendar_widget',
    category: 'calendar',
    title: 'Osadzony Widget Harmonogramu calendar{}',
    syntax: 'calendar{days=14, project="current"|"all", limit=8}',
    badge: 'Live Schedule Block',
    description: 'Generuje na żywo listę nadchodzących wydarzeń z kalendarza projektu lub wszystkich projektów na podstawie bazy danych.',
    code: `calendar{days=14, project="current", title="Nadchodzące wydarzenia projektu"}`,
  },
];

const CATEGORIES = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'tasks', label: 'Zadania & Atomy' },
  { id: 'calendar', label: 'Kalendarz & @event{}' },
  { id: 'callouts', label: 'Wyróżnienia & Ramki' },
  { id: 'formatting', label: 'Formatowanie & Listy' },
  { id: 'tables', label: 'Tabele' },
  { id: 'charts', label: 'Wykresy & Postęp' },
  { id: 'graph', label: 'Graf & Wikilinki' },
];

function resolveNvtColorJs(raw: string): { hex: string; className: string } {
  const trimmed = raw.trim().replace(/^['"]|['"]$/g, '');
  const lower = trimmed.toLowerCase();
  switch (lower) {
    case 'cyan':
    case 'sky':
    case '#38bdf8':
      return { hex: '#38bdf8', className: 'nvt-color-cyan' };
    case 'emerald':
    case 'green':
    case '#10b981':
      return { hex: '#10b981', className: 'nvt-color-emerald' };
    case 'amber':
    case 'yellow':
    case '#fbbf24':
      return { hex: '#fbbf24', className: 'nvt-color-amber' };
    case 'orange':
    case '#f59e0b':
      return { hex: '#f59e0b', className: 'nvt-color-orange' };
    case 'rose':
    case 'red':
    case 'pink':
    case '#f43f5e':
      return { hex: '#f43f5e', className: 'nvt-color-rose' };
    case 'blue':
    case '#60a5fa':
      return { hex: '#60a5fa', className: 'nvt-color-blue' };
    case '#93c5fd':
      return { hex: '#93c5fd', className: 'nvt-color-blue' };
    case 'indigo':
    case '#818cf8':
      return { hex: '#818cf8', className: 'nvt-color-indigo' };
    case '#6366f1':
      return { hex: '#6366f1', className: 'nvt-color-indigo' };
    case 'violet':
    case 'purple':
    case '#a855f7':
      return { hex: '#a855f7', className: 'nvt-color-violet' };
    case '#c0c1ff':
      return { hex: '#c0c1ff', className: 'nvt-color-indigo' };
    case 'slate':
    case 'gray':
    case 'grey':
    case '#94a3b8':
      return { hex: '#94a3b8', className: 'nvt-color-slate' };
    case 'zinc':
    case 'white':
    case '#f8fafc':
      return { hex: '#f8fafc', className: 'nvt-color-white' };
    default: {
      const safe = /^[#(),.%a-zA-Z0-9 -]+$/.test(trimmed);
      if (!safe) return { hex: 'inherit', className: '' };
      const hex =
        trimmed.startsWith('#') ||
        trimmed.startsWith('rgb') ||
        trimmed.startsWith('hsl') ||
        trimmed.startsWith('var(')
          ? trimmed
          : `#${trimmed}`;
      return { hex, className: '' };
    }
  }
}

function escapeHtmlJs(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInlineNvtFallback(line: string): string {
  let out = line;
  // vline{...} or |||
  out = out.replace(/vline\{([^}]*)\}/g, (_m, params: string) => {
    let height = '1.25em';
    let color = '#6366f1';
    for (const part of params.split(',')) {
      const [k, v] = part.split('=').map((s) => s?.trim());
      if (!k || !v) continue;
      const cleanV = v.replace(/^['"]|['"]$/g, '');
      if (k === 'height' || k === 'h') height = /^\d+$/.test(cleanV) ? `${cleanV}px` : cleanV;
      if (k === 'color' || k === 'c') color = resolveNvtColorJs(cleanV).hex;
    }
    return `<span class="nvt-vline-wrapper" data-nvt-height="${height}" style="display: inline-flex; align-items: stretch; margin: 0 8px; height: ${height}; vertical-align: middle;"><span class="nvt-vline" data-nvt-bg="${color}" style="display: inline-block; width: 2px; height: 100%; background-color: ${color}; border-radius: 1px;"></span></span>`;
  });
  out = out.replace(/\|\|\|/g, () => {
    return `<span class="nvt-vline-wrapper" data-nvt-height="1.25em" style="display: inline-flex; align-items: stretch; margin: 0 8px; height: 1.25em; vertical-align: middle;"><span class="nvt-vline" data-nvt-bg="#6366f1" style="display: inline-block; width: 2px; height: 100%; background-color: #6366f1; border-radius: 1px;"></span></span>`;
  });
  // c{color}[[text]] and c{color}[text]
  out = out.replace(/\b(?:c|color)\{([^}]+)\}\[\[([^\]]+)\]\]/g, (_m, rawCol: string, text: string) => {
    const col = rawCol.includes('=') ? rawCol.split('=')[1] : rawCol;
    const { hex, className } = resolveNvtColorJs(col);
    const cls = ['nvt-colored-text', className].filter(Boolean).join(' ');
    return `<span class="${cls}" data-nvt-color="${hex}" style="color: ${hex};">[${text}]</span>`;
  });
  out = out.replace(/\b(?:c|color)\{([^}]+)\}\[([^\]]+)\]/g, (_m, rawCol: string, text: string) => {
    const col = rawCol.includes('=') ? rawCol.split('=')[1] : rawCol;
    const { hex, className } = resolveNvtColorJs(col);
    const cls = ['nvt-colored-text', className].filter(Boolean).join(' ');
    return `<span class="${cls}" data-nvt-color="${hex}" style="color: ${hex};">${text}</span>`;
  });
  // [text]{color="..."}
  out = out.replace(/\[([^\]]+)\]\{(?:color|c)=([^}]+)\}/g, (_m, text: string, rawCol: string) => {
    const { hex, className } = resolveNvtColorJs(rawCol);
    const cls = ['nvt-colored-text', className].filter(Boolean).join(' ');
    return `<span class="${cls}" data-nvt-color="${hex}" style="color: ${hex};">${text}</span>`;
  });
  return out;
}

function compileNvtFallback(code: string): string {
  const lines = code.split(/\r?\n/);
  const blocks: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed) {
      i++;
      continue;
    }
    if (trimmed.startsWith('module:')) {
      const chips = trimmed
        .split('|')
        .map((part) => {
          const [k, v] = part.split(':').map((s) => s?.trim());
          const key = (k || '').toLowerCase();
          const val = (v || '').replace(/^['"]|['"]$/g, '');
          const cls =
            key === 'module'
              ? 'nvt-module-chip-primary'
              : key === 'spec'
                ? 'nvt-module-chip-spec'
                : key === 'status'
                  ? 'nvt-module-chip-status'
                  : key === 'arch'
                    ? 'nvt-module-chip-arch'
                    : 'nvt-module-chip-default';
          const label = key === 'module' ? 'MODUŁ' : key.toUpperCase();
          return `<div class="nvt-module-chip ${cls}"><span class="nvt-chip-label">${escapeHtmlJs(label)}</span><span class="nvt-chip-val">${escapeHtmlJs(val)}</span></div>`;
        })
        .join('');
      blocks.push(`<div class="nvt-module-header"><div class="nvt-module-header-glow"></div><div class="nvt-module-chips">${chips}</div></div>`);
      i++;
      continue;
    }
    if (trimmed.startsWith('@trace{') || trimmed.startsWith('trace{')) {
      const titleMatch = trimmed.match(/title="([^"]+)"/);
      const badgeMatch = trimmed.match(/badge="([^"]+)"/);
      const title = titleMatch ? titleMatch[1] : 'Wielo-spektralny ślad myślenia (AST Trace)';
      const badge = badgeMatch ? badgeMatch[1] : '4 fazy';
      i++;
      const stepHtml: string[] = [];
      while (i < lines.length && lines[i].trim() !== '@end' && lines[i].trim() !== '}') {
        const stepLine = lines[i].trim();
        if (stepLine) {
          stepHtml.push(`<div class="nvt-trace-step">${formatInlineNvtFallback(escapeHtmlJs(stepLine))}</div>`);
        }
        i++;
      }
      i++;
      blocks.push(
        `<details class="nvt-callout nvt-callout-trace nvt-collapsible-box" open><summary class="nvt-callout-header nvt-collapsible-summary"><div class="nvt-callout-header-left"><span class="nvt-callout-title">${escapeHtmlJs(title)}</span><span class="nvt-callout-badge">${escapeHtmlJs(badge)}</span></div></summary><div class="nvt-callout-body">${stepHtml.join('')}</div></details>`
      );
      continue;
    }
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const lvl = headingMatch[1].length;
      const text = headingMatch[2].replace(/@id\{[^}]+\}/g, '').trim();
      blocks.push(`<h${lvl} class="nvt-heading">${formatInlineNvtFallback(escapeHtmlJs(text))}</h${lvl}>`);
      i++;
      continue;
    }
    blocks.push(`<p>${formatInlineNvtFallback(escapeHtmlJs(trimmed))}</p>`);
    i++;
  }
  return blocks.join('\n');
}

function enhanceRenderedNvtHtml(html: string): string {
  if (!html) return html;
  let enhanced = formatInlineNvtFallback(html);

  // Ensure every .nvt-colored-text with style="color: ..." also carries data-nvt-color and semantic class
  enhanced = enhanced.replace(
    /<span\s+class="([^"]*\bnvt-colored-text\b[^"]*)"([^>]*)\bstyle="color:\s*([^;"]+?);?"([^>]*)>/gi,
    (_full, cls: string, before: string, rawColor: string, after: string) => {
      const { hex, className } = resolveNvtColorJs(rawColor);
      const classes = new Set(cls.split(/\s+/).filter(Boolean));
      if (className) classes.add(className);
      const hasDataColor = /data-nvt-color=/i.test(before) || /data-nvt-color=/i.test(after);
      const dataAttr = hasDataColor ? '' : ` data-nvt-color="${hex}"`;
      return `<span class="${Array.from(classes).join(' ')}"${before} style="color: ${hex};"${dataAttr}${after}>`;
    }
  );

  // Duplicate every style="..." into data-nvt-style="..." so CSP-blocked inline styles can be applied via CSSOM
  enhanced = enhanced.replace(/\bstyle="([^"]*)"/gi, (match, styleContent: string) => {
    return `${match} data-nvt-style="${styleContent}"`;
  });

  return enhanced;
}

export function applyPreviewDomStyles(container: Element | null): void {
  if (!container) return;

  const styledEls = container.querySelectorAll<HTMLElement>(
    '[data-nvt-style], [style], [data-nvt-color], [data-nvt-bg], [data-nvt-height], [data-font-base]'
  );

  styledEls.forEach((el) => {
    const rawStyle = el.getAttribute('data-nvt-style') || el.getAttribute('style');
    const isForcePriority =
      el.classList.contains('nvt-colored-text') ||
      el.classList.contains('nvt-vline') ||
      el.classList.contains('nvt-vline-wrapper');

    if (rawStyle) {
      for (const decl of rawStyle.split(';')) {
        const colonIdx = decl.indexOf(':');
        if (colonIdx === -1) continue;
        const prop = decl.slice(0, colonIdx).trim();
        const val = decl.slice(colonIdx + 1).trim();
        if (!prop || !val) continue;
        const hasImportant = val.toLowerCase().endsWith('!important');
        const cleanVal = hasImportant ? val.slice(0, -10).trim() : val;
        const priority = hasImportant || isForcePriority ? 'important' : '';
        el.style.setProperty(prop, cleanVal, priority);
      }
    }

    const dataColor = el.getAttribute('data-nvt-color');
    if (dataColor) {
      const { hex, className } = resolveNvtColorJs(dataColor);
      if (className) el.classList.add(className);
      el.style.setProperty('color', hex, 'important');
    }

    const dataBg = el.getAttribute('data-nvt-bg');
    if (dataBg) {
      const { hex } = resolveNvtColorJs(dataBg);
      el.style.setProperty('background-color', hex, 'important');
    }

    const dataHeight = el.getAttribute('data-nvt-height');
    if (dataHeight) {
      el.style.setProperty('height', dataHeight, 'important');
    }

    const fontBase = el.getAttribute('data-font-base');
    if (fontBase && el.classList.contains('nvt-font-base')) {
      el.style.setProperty('display', 'none', 'important');
      if (container instanceof HTMLElement) {
        container.style.fontSize = `${fontBase}px`;
      }
    }
  });
}

export const NvtGuideModal: Component<NvtGuideModalProps> = (props) => {
  const [guideViewMode, setGuideViewMode] = createSignal<'cards' | 'studio'>('cards');
  const [activeCategory, setActiveCategory] = createSignal<string>('all');
  const [searchQuery, setSearchQuery] = createSignal<string>('');
  const [activePresetId, setActivePresetId] = createSignal<string>('full_demo');
  const [playgroundText, setPlaygroundText] = createSignal<string>(NVT_PRESETS[0].code);
  const [renderedHtml, setRenderedHtml] = createSignal<string>('');
  const [copiedId, setCopiedId] = createSignal<string | null>(null);
  const [copiedStudio, setCopiedStudio] = createSignal(false);
  const [isParsing, setIsParsing] = createSignal(false);
  let previewContainerRef: HTMLDivElement | undefined;

  // Funkcja kompilacji NVT -> HTML
  const parseNvt = async (code: string) => {
    setIsParsing(true);
    try {
      const html = await invoke<string>('parse_nvt_content', { content: code });
      const processed = html
        ? enhanceRenderedNvtHtml(html)
        : '<div style="color: #908fa0; padding: 20px;" data-nvt-style="color: #908fa0; padding: 20px;">Dokument pusty...</div>';
      setRenderedHtml(processed);
    } catch (err) {
      console.warn('Tauri IPC parse_nvt_content fallback:', err);
      const fallbackHtml = code.trim()
        ? enhanceRenderedNvtHtml(compileNvtFallback(code))
        : '<div style="color: #908fa0; padding: 20px;" data-nvt-style="color: #908fa0; padding: 20px;">Dokument pusty...</div>';
      setRenderedHtml(fallbackHtml);
    } finally {
      setIsParsing(false);
    }
  };

  // Reaktywne odświeżanie podglądu z debounce
  createEffect(() => {
    if (!props.isOpen) return;
    const text = playgroundText();
    const timer = setTimeout(() => {
      parseNvt(text);
    }, 150);
    return () => clearTimeout(timer);
  });

  // Aplikowanie stylów CSSOM (kolory, vline, callouty) oraz diagramów Mermaid w podglądzie przewodnika
  createEffect(() => {
    const _html = renderedHtml();
    const _mode = guideViewMode();
    if (!props.isOpen || !_html || _mode !== 'studio') return;

    const targetEl = previewContainerRef ?? document.querySelector('.nvt-guide-preview');
    applyPreviewDomStyles(targetEl);

    const timer = setTimeout(async () => {
      try {
        const previewEl = previewContainerRef ?? document.querySelector('.nvt-guide-preview');
        applyPreviewDomStyles(previewEl);
        await renderMermaidDiagrams(previewEl);
      } catch (err) {
        console.warn('NvtGuideModal Mermaid render error:', err);
      }
    }, 40);
    return () => clearTimeout(timer);
  });

  const handleSelectPreset = (preset: NvtPreset) => {
    setActivePresetId(preset.id);
    setPlaygroundText(preset.code);
  };

  const handleTryInStudio = (card: NvtCardItem) => {
    setPlaygroundText(card.code);
    setActivePresetId('');
    setGuideViewMode('studio');
    toastStore.info(`Załadowano "${card.title}" do Poligonu AST`);
  };

  const handleCopyCard = (card: NvtCardItem) => {
    navigator.clipboard.writeText(card.code);
    setCopiedId(card.id);
    toastStore.success('Skopiowano kod do schowka!');
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleCopyStudioCode = () => {
    navigator.clipboard.writeText(playgroundText());
    setCopiedStudio(true);
    toastStore.success('Skopiowano kod NovumText do schowka!');
    setTimeout(() => setCopiedStudio(false), 2000);
  };

  const handleInsertCard = (card: NvtCardItem) => {
    if (props.onInsertSnippet) {
      props.onInsertSnippet(card.code);
      toastStore.success('Wstrzyknięto do aktywnej notatki!');
      props.onClose();
    } else {
      handleCopyCard(card);
    }
  };

  const handleInsertStudio = () => {
    if (props.onInsertSnippet) {
      props.onInsertSnippet(playgroundText());
      toastStore.success('Wstrzyknięto do aktywnej notatki!');
      props.onClose();
    } else {
      handleCopyStudioCode();
    }
  };

  // Obsługa skrótów klawiszowych (Esc, Ctrl+Enter)
  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      props.onClose();
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      parseNvt(playgroundText());
      toastStore.info('Odświeżono podgląd AST');
    }
  };

  createEffect(() => {
    if (props.isOpen) {
      window.addEventListener('keydown', handleKeyDown);
      parseNvt(playgroundText());
    } else {
      window.removeEventListener('keydown', handleKeyDown);
    }
  });

  const lineCount = () => {
    return playgroundText().split('\n').length;
  };

  const tokenCountApprox = () => {
    const words = playgroundText().trim().split(/\s+/).filter(Boolean);
    return Math.max(words.length, 1);
  };

  const filteredCards = () => {
    const q = searchQuery().toLowerCase().trim();
    const cat = activeCategory();
    return NVT_CARDS.filter((card) => {
      const matchCat = cat === 'all' || card.category === cat;
      const matchQuery =
        !q ||
        card.title.toLowerCase().includes(q) ||
        card.syntax.toLowerCase().includes(q) ||
        card.description.toLowerCase().includes(q) ||
        card.badge.toLowerCase().includes(q);
      return matchCat && matchQuery;
    });
  };

  return (
    <Show when={props.isOpen}>
      <Portal>
        <div class="nvt-cheatsheet-overlay" onClick={props.onClose}>
          <div
            class="nvt-cheatsheet-modal"
            style={{
              width: 'min(1080px, 94vw)',
              'max-width': '94vw',
              height: '88vh',
              'max-height': '860px',
              background: '#0c0d14',
              border: '1px solid rgba(192, 193, 255, 0.22)',
              'box-shadow': '0 25px 60px rgba(0, 0, 0, 0.9), 0 0 45px rgba(99, 102, 241, 0.18)',
              'border-radius': '16px',
              display: 'flex',
              'flex-direction': 'column',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* 1. TOP HEADER & VIEW MODE SWITCHER */}
            <div
              style={{
                display: 'flex',
                'align-items': 'center',
                'justify-content': 'space-between',
                padding: '12px 22px',
                background: '#12131c',
                'border-bottom': '1px solid rgba(192, 193, 255, 0.15)',
              }}
            >
              <div style={{ display: 'flex', 'align-items': 'center', gap: '12px' }}>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    'border-radius': '8px',
                    background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.25) 0%, rgba(168, 85, 247, 0.25) 100%)',
                    border: '1px solid rgba(192, 193, 255, 0.3)',
                    display: 'flex',
                    'align-items': 'center',
                    'justify-content': 'center',
                    'box-shadow': '0 0 15px rgba(99, 102, 241, 0.3)',
                  }}
                >
                  <BookOpen size={18} color="#c0c1ff" />
                </div>
                <div>
                  <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                    <span style={{ 'font-size': '15px', 'font-weight': '700', color: '#f1f0f5' }}>
                      Przewodnik & Ściągawka NovumText (.nvt)
                    </span>
                    <span
                      style={{
                        'font-size': '10px',
                        'font-family': 'monospace',
                        'font-weight': '700',
                        color: '#c0c1ff',
                        background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.2) 0%, rgba(168, 85, 247, 0.2) 100%)',
                        border: '1px solid rgba(192, 193, 255, 0.35)',
                        padding: '2px 7px',
                        'border-radius': '5px',
                        'box-shadow': '0 0 8px rgba(99, 102, 241, 0.2)',
                      }}
                    >
                      AST Engine v2.4
                    </span>
                  </div>
                  <div style={{ 'font-size': '11.5px', color: '#908fa0', 'margin-top': '2px' }}>
                    Przeglądaj wzorce składni lub testuj je w czasie rzeczywistym w poligońskim kompilatorze JIT
                  </div>
                </div>
              </div>

              {/* ŚRODKOWY PRZEŁĄCZNIK WIDOKÓW: [ ⊞ Katalog Kart ] vs [ ◫ Poligon & Podgląd ] */}
              <div
                style={{
                  display: 'flex',
                  'align-items': 'center',
                  gap: '4px',
                  background: 'rgba(255, 255, 255, 0.04)',
                  padding: '4px',
                  'border-radius': '8px',
                  border: '1px solid rgba(192, 193, 255, 0.16)',
                  'box-shadow': 'inset 0 1px 3px rgba(0, 0, 0, 0.4)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setGuideViewMode('cards')}
                  style={{
                    padding: '6px 14px',
                    'border-radius': '6px',
                    'font-size': '12px',
                    'font-weight': guideViewMode() === 'cards' ? '700' : '500',
                    background: guideViewMode() === 'cards'
                      ? 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)'
                      : 'transparent',
                    color: guideViewMode() === 'cards' ? '#ffffff' : '#94a3b8',
                    border: guideViewMode() === 'cards' ? '1px solid rgba(192, 193, 255, 0.4)' : '1px solid transparent',
                    'box-shadow': guideViewMode() === 'cards' ? '0 0 12px rgba(99, 102, 241, 0.4)' : 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    'align-items': 'center',
                    gap: '6px',
                    transition: 'all 0.18s ease',
                  }}
                >
                  <Grid size={14} />
                  <span>Katalog Kart</span>
                </button>

                <button
                  type="button"
                  onClick={() => setGuideViewMode('studio')}
                  style={{
                    padding: '6px 14px',
                    'border-radius': '6px',
                    'font-size': '12px',
                    'font-weight': guideViewMode() === 'studio' ? '700' : '500',
                    background: guideViewMode() === 'studio'
                      ? 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)'
                      : 'transparent',
                    color: guideViewMode() === 'studio' ? '#ffffff' : '#94a3b8',
                    border: guideViewMode() === 'studio' ? '1px solid rgba(192, 193, 255, 0.4)' : '1px solid transparent',
                    'box-shadow': guideViewMode() === 'studio' ? '0 0 12px rgba(99, 102, 241, 0.4)' : 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    'align-items': 'center',
                    gap: '6px',
                    transition: 'all 0.18s ease',
                  }}
                >
                  <Columns size={14} />
                  <span>Poligon & Podgląd</span>
                </button>
              </div>

              {/* PRAWA STRONA: JIT STATUS & CLOSE */}
              <div style={{ display: 'flex', 'align-items': 'center', gap: '12px' }}>
                <div
                  style={{
                    display: 'flex',
                    'align-items': 'center',
                    gap: '6px',
                    'font-size': '11px',
                    'font-family': 'monospace',
                    color: isParsing() ? '#c0c1ff' : '#34d399',
                    background: 'rgba(255, 255, 255, 0.04)',
                    padding: '4px 10px',
                    'border-radius': '6px',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                  }}
                >
                  <span
                    style={{
                      width: '7px',
                      height: '7px',
                      'border-radius': '50%',
                      background: isParsing() ? '#c0c1ff' : '#34d399',
                      display: 'inline-block',
                      'box-shadow': isParsing() ? '0 0 6px #c0c1ff' : '0 0 6px #34d399',
                    }}
                  />
                  <span>{isParsing() ? 'Kompilowanie...' : 'JIT AST 0.08ms'}</span>
                </div>

                <button
                  type="button"
                  class="modal-close-btn"
                  onClick={props.onClose}
                  style={{ 'font-size': '16px', padding: '6px 10px', 'border-radius': '6px', background: 'rgba(255,255,255,0.05)' }}
                  title="Zamknij (Esc)"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* 2. MAIN BODY CONDITIONAL: CARDS CATALOG VS STUDIO */}
            <Show when={guideViewMode() === 'cards'}>
              {/* === TRYB 1: KATALOG KART ZE SCROLLOWANĄ LISTĄ === */}
              <div style={{ display: 'flex', 'flex-direction': 'column', flex: 1, overflow: 'hidden' }}>
                {/* Search & Category Filter Bar */}
                <div
                  style={{
                    display: 'flex',
                    'align-items': 'center',
                    'justify-content': 'space-between',
                    gap: '16px',
                    padding: '12px 22px',
                    background: '#0e0f18',
                    'border-bottom': '1px solid rgba(192, 193, 255, 0.12)',
                    'flex-wrap': 'wrap',
                  }}
                >
                  {/* Category Pills */}
                  <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'overflow-x': 'auto' }}>
                    <For each={CATEGORIES}>
                      {(cat) => (
                        <button
                          type="button"
                          onClick={() => setActiveCategory(cat.id)}
                          style={{
                            padding: '5px 12px',
                            'border-radius': '6px',
                            'font-size': '11.5px',
                            'font-weight': activeCategory() === cat.id ? '700' : '500',
                            background: activeCategory() === cat.id
                              ? 'linear-gradient(135deg, rgba(99, 102, 241, 0.3) 0%, rgba(168, 85, 247, 0.3) 100%)'
                              : 'rgba(255, 255, 255, 0.04)',
                            color: activeCategory() === cat.id ? '#ffffff' : '#94a3b8',
                            border: activeCategory() === cat.id ? '1px solid #c0c1ff' : '1px solid rgba(255, 255, 255, 0.07)',
                            cursor: 'pointer',
                            'white-space': 'nowrap',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          {cat.label}
                        </button>
                      )}
                    </For>
                  </div>

                  {/* Search Input */}
                  <div
                    style={{
                      display: 'flex',
                      'align-items': 'center',
                      gap: '8px',
                      background: 'rgba(255, 255, 255, 0.04)',
                      border: '1px solid rgba(192, 193, 255, 0.18)',
                      'border-radius': '8px',
                      padding: '5px 12px',
                      width: '280px',
                    }}
                  >
                    <Search size={14} color="#94a3b8" />
                    <input
                      type="text"
                      placeholder="Szukaj składni lub znacznika..."
                      value={searchQuery()}
                      onInput={(e) => setSearchQuery(e.currentTarget.value)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        outline: 'none',
                        color: '#f1f0f5',
                        'font-size': '12px',
                        width: '100%',
                      }}
                    />
                    <Show when={searchQuery()}>
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', 'font-size': '11px' }}
                      >
                        ✕
                      </button>
                    </Show>
                  </div>
                </div>

                {/* Cards Scrollable Grid */}
                <div
                  style={{
                    flex: 1,
                    'overflow-y': 'auto',
                    padding: '20px 24px',
                    display: 'grid',
                    'grid-template-columns': 'repeat(auto-fill, minmax(360px, 1fr))',
                    gap: '18px',
                    background: 'radial-gradient(circle at 50% 0%, rgba(99, 102, 241, 0.04) 0%, transparent 70%)',
                  }}
                >
                  <For each={filteredCards()}>
                    {(card) => (
                      <div
                        style={{
                          background: 'linear-gradient(145deg, rgba(24, 25, 40, 0.85) 0%, rgba(13, 14, 24, 0.95) 100%)',
                          border: '1px solid rgba(192, 193, 255, 0.16)',
                          'border-radius': '12px',
                          padding: '16px 18px',
                          display: 'flex',
                          'flex-direction': 'column',
                          gap: '12px',
                          'box-shadow': '0 8px 24px -6px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.06)',
                          transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                        }}
                      >
                        {/* Header: Title + Badge */}
                        <div style={{ display: 'flex', 'align-items': 'flex-start', 'justify-content': 'space-between', gap: '8px' }}>
                          <div>
                            <div style={{ 'font-size': '14px', 'font-weight': '700', color: '#f1f0f5' }}>
                              {card.title}
                            </div>
                            <div
                              style={{
                                'font-family': 'var(--font-mono, monospace)',
                                'font-size': '11px',
                                color: '#c0c1ff',
                                'margin-top': '3px',
                                background: 'rgba(99, 102, 241, 0.12)',
                                padding: '2px 6px',
                                'border-radius': '4px',
                                display: 'inline-block',
                                border: '1px solid rgba(192, 193, 255, 0.2)',
                              }}
                            >
                              {card.syntax}
                            </div>
                          </div>

                          <span
                            style={{
                              'font-size': '10px',
                              'font-weight': '700',
                              color: '#a5b4fc',
                              background: 'rgba(99, 102, 241, 0.16)',
                              padding: '3px 8px',
                              'border-radius': '6px',
                              'border': '1px solid rgba(192, 193, 255, 0.25)',
                              'white-space': 'nowrap',
                            }}
                          >
                            {card.badge}
                          </span>
                        </div>

                        {/* Description */}
                        <p style={{ 'font-size': '12.5px', color: '#94a3b8', margin: 0, 'line-height': '1.45' }}>
                          {card.description}
                        </p>

                        {/* Snippet Code Box */}
                        <div
                          style={{
                            background: '#08080d',
                            border: '1px solid rgba(144, 143, 160, 0.2)',
                            'border-radius': '8px',
                            padding: '10px 12px',
                            'font-family': 'var(--font-mono, monospace)',
                            'font-size': '11.5px',
                            color: '#e2e8f0',
                            'white-space': 'pre',
                            'overflow-x': 'auto',
                            'max-height': '110px',
                            'line-height': '1.5',
                          }}
                        >
                          {card.code}
                        </div>

                        {/* Action Buttons */}
                        <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', 'margin-top': 'auto', 'padding-top': '4px' }}>
                          <button
                            type="button"
                            onClick={() => handleTryInStudio(card)}
                            style={{
                              padding: '5px 11px',
                              'border-radius': '6px',
                              background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.2) 0%, rgba(168, 85, 247, 0.2) 100%)',
                              color: '#c0c1ff',
                              border: '1px solid rgba(192, 193, 255, 0.35)',
                              'font-size': '11.5px',
                              'font-weight': '600',
                              cursor: 'pointer',
                              display: 'flex',
                              'align-items': 'center',
                              gap: '5px',
                              transition: 'all 0.15s ease',
                            }}
                          >
                            <ExternalLink size={12} />
                            <span>Wypróbuj w Poligonie ↗</span>
                          </button>

                          <div style={{ display: 'flex', gap: '6px' }}>
                            <button
                              type="button"
                              onClick={() => handleCopyCard(card)}
                              style={{
                                padding: '5px 10px',
                                'border-radius': '6px',
                                background: 'rgba(255, 255, 255, 0.05)',
                                color: '#e2e8f0',
                                border: '1px solid rgba(255, 255, 255, 0.1)',
                                'font-size': '11.5px',
                                cursor: 'pointer',
                                display: 'flex',
                                'align-items': 'center',
                                gap: '4px',
                              }}
                            >
                              {copiedId() === card.id ? <Check size={12} color="#34d399" /> : <Copy size={12} />}
                              <span>{copiedId() === card.id ? 'Skopiowano' : 'Kopiuj'}</span>
                            </button>

                            <Show when={props.onInsertSnippet}>
                              <button
                                type="button"
                                onClick={() => handleInsertCard(card)}
                                style={{
                                  padding: '5px 10px',
                                  'border-radius': '6px',
                                  background: 'rgba(99, 102, 241, 0.8)',
                                  color: '#ffffff',
                                  border: '1px solid #c0c1ff',
                                  'font-size': '11.5px',
                                  'font-weight': '600',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  'align-items': 'center',
                                  gap: '4px',
                                }}
                              >
                                <Plus size={12} />
                                <span>Wstaw</span>
                              </button>
                            </Show>
                          </div>
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </Show>

            <Show when={guideViewMode() === 'studio'}>
              {/* === TRYB 2: POLIGON & PODGLĄD NA ŻYWO (SPLIT SCREEN STUDIO) === */}
              <div style={{ display: 'flex', 'flex-direction': 'column', flex: 1, overflow: 'hidden' }}>
                {/* SUB-BAR: QUICK PRESET SELECTOR PILLS */}
                <div
                  style={{
                    display: 'flex',
                    'align-items': 'center',
                    gap: '8px',
                    padding: '8px 20px',
                    background: '#0e0f18',
                    'border-bottom': '1px solid rgba(192, 193, 255, 0.12)',
                    'overflow-x': 'auto',
                  }}
                >
                  <span
                    style={{
                      'font-size': '10px',
                      'font-weight': '700',
                      color: '#908fa0',
                      'text-transform': 'uppercase',
                      'letter-spacing': '0.06em',
                      'margin-right': '4px',
                    }}
                  >
                    Szablony:
                  </span>

                  <For each={NVT_PRESETS}>
                    {(preset) => (
                      <button
                        type="button"
                        style={{
                          padding: '5px 12px',
                          'border-radius': '6px',
                          'font-size': '11px',
                          'font-family': 'var(--font-mono, monospace)',
                          'font-weight': activePresetId() === preset.id ? '700' : '500',
                          background: activePresetId() === preset.id ? '#6366f1' : 'rgba(255, 255, 255, 0.05)',
                          color: activePresetId() === preset.id ? '#ffffff' : '#c7c5d6',
                          border: activePresetId() === preset.id ? '1px solid #c0c1ff' : '1px solid rgba(144, 143, 160, 0.2)',
                          cursor: 'pointer',
                          'white-space': 'nowrap',
                          transition: 'all 0.15s ease',
                        }}
                        onClick={() => handleSelectPreset(preset)}
                      >
                        {preset.name}
                      </button>
                    )}
                  </For>
                </div>

                {/* SPLIT SCREEN STUDIO (Left: Monospace Editor, Right: Real-time Live Canvas) */}
                <div
                  style={{
                    display: 'grid',
                    'grid-template-columns': '1fr 1fr',
                    flex: 1,
                    overflow: 'hidden',
                  }}
                >
                  {/* LEWA KOLUMNA: EDYTOR KODU NVT */}
                  <div
                    style={{
                      display: 'flex',
                      'flex-direction': 'column',
                      background: '#09090d',
                      'border-right': '1px solid rgba(192, 193, 255, 0.15)',
                      overflow: 'hidden',
                    }}
                  >
                    {/* Editor Header Bar */}
                    <div
                      style={{
                        display: 'flex',
                        'align-items': 'center',
                        'justify-content': 'space-between',
                        padding: '8px 16px',
                        background: '#13131a',
                        'border-bottom': '1px solid rgba(144, 143, 160, 0.15)',
                        'font-family': 'var(--font-mono, monospace)',
                        'font-size': '11px',
                        color: '#908fa0',
                      }}
                    >
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                        <span style={{ color: '#c0c1ff', display: 'inline-flex', 'align-items': 'center', gap: '5px' }}>
                          <FileText size={13} color="#c0c1ff" />
                          <span>sandbox_playground.nvt</span>
                        </span>
                        <span style={{ background: 'rgba(255,255,255,0.06)', padding: '2px 6px', 'border-radius': '4px' }}>
                          UTF-8 • NVT Mode
                        </span>
                      </div>
                      <div>
                        <span>{tokenCountApprox()} Tokens • {lineCount()} Linii</span>
                      </div>
                    </div>

                    {/* Editor Body with Gutter */}
                    <div style={{ display: 'flex', flex: 1, overflow: 'hidden', position: 'relative' }}>
                      {/* Line Numbers Gutter */}
                      <div
                        style={{
                          width: '42px',
                          padding: '12px 6px',
                          'text-align': 'right',
                          'font-family': 'var(--font-mono, monospace)',
                          'font-size': '11.5px',
                          'line-height': '22px',
                          color: 'rgba(144, 143, 160, 0.45)',
                          background: 'rgba(0, 0, 0, 0.3)',
                          'border-right': '1px solid rgba(144, 143, 160, 0.15)',
                          'user-select': 'none',
                          'overflow-y': 'hidden',
                        }}
                      >
                        <For each={Array.from({ length: Math.max(lineCount(), 15) })}>
                          {(_, i) => <div>{i() + 1}</div>}
                        </For>
                      </div>

                      {/* Textarea */}
                      <textarea
                        value={playgroundText()}
                        onInput={(e) => setPlaygroundText(e.currentTarget.value)}
                        onKeyDown={(e) => handleEditorKeyDown(e, playgroundText, setPlaygroundText, { onRun: () => parseNvt(playgroundText()) })}
                        style={{
                          flex: 1,
                          background: 'transparent',
                          color: '#e4e1e6',
                          'font-family': 'JetBrains Mono, monospace',
                          'font-size': '12.5px',
                          'line-height': '22px',
                          padding: '12px 16px',
                          border: 'none',
                          outline: 'none',
                          resize: 'none',
                          'white-space': 'pre',
                          'overflow-y': 'auto',
                        }}
                        placeholder="Wpisz lub wklej składnię NovumText..."
                        spellcheck={false}
                      />
                    </div>

                    {/* Editor Bottom Actions */}
                    <div
                      style={{
                        display: 'flex',
                        'align-items': 'center',
                        'justify-content': 'space-between',
                        padding: '10px 16px',
                        background: '#13131a',
                        'border-top': '1px solid rgba(144, 143, 160, 0.15)',
                      }}
                    >
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          type="button"
                          style={{
                            padding: '6px 14px',
                            'border-radius': '6px',
                            background: 'linear-gradient(135deg, #6366f1 0%, #4338ca 100%)',
                            color: '#ffffff',
                            'font-weight': '600',
                            'font-size': '11.5px',
                            border: '1px solid rgba(192, 193, 255, 0.3)',
                            cursor: 'pointer',
                            display: 'flex',
                            'align-items': 'center',
                            gap: '6px',
                          }}
                          onClick={() => parseNvt(playgroundText())}
                        >
                          <Sparkles size={13} />
                          <span>Kompiluj (Ctrl+Enter)</span>
                        </button>

                        <button
                          type="button"
                          style={{
                            padding: '6px 12px',
                            'border-radius': '6px',
                            background: 'rgba(255, 255, 255, 0.05)',
                            color: '#e4e1e6',
                            'font-size': '11.5px',
                            border: '1px solid rgba(144, 143, 160, 0.25)',
                            cursor: 'pointer',
                            display: 'flex',
                            'align-items': 'center',
                            gap: '6px',
                          }}
                          onClick={handleCopyStudioCode}
                        >
                          {copiedStudio() ? <Check size={13} color="#34d399" /> : <Copy size={13} />}
                          <span>{copiedStudio() ? 'Skopiowano!' : 'Kopiuj'}</span>
                        </button>

                        <Show when={props.onInsertSnippet}>
                          <button
                            type="button"
                            style={{
                              padding: '6px 12px',
                              'border-radius': '6px',
                              background: 'rgba(99, 102, 241, 0.15)',
                              color: '#c0c1ff',
                              'font-size': '11.5px',
                              border: '1px solid rgba(99, 102, 241, 0.35)',
                              cursor: 'pointer',
                            }}
                            onClick={handleInsertStudio}
                          >
                            + Wstrzyknij do notatki
                          </button>
                        </Show>
                      </div>

                      <div style={{ 'font-size': '11px', 'font-family': 'monospace', color: '#34d399' }}>
                        ● AST Check: Valid
                      </div>
                    </div>
                  </div>

                  {/* PRAWA KOLUMNA: REAL-TIME RENDERED CANVAS */}
                  <div
                    style={{
                      display: 'flex',
                      'flex-direction': 'column',
                      background: '#0b0b10',
                      overflow: 'hidden',
                    }}
                  >
                    {/* Canvas Controls Bar */}
                    <div
                      style={{
                        display: 'flex',
                        'align-items': 'center',
                        'justify-content': 'space-between',
                        padding: '8px 16px',
                        background: '#13131a',
                        'border-bottom': '1px solid rgba(144, 143, 160, 0.15)',
                        'font-family': 'var(--font-mono, monospace)',
                        'font-size': '11px',
                      }}
                    >
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                        <span style={{ color: '#c0c1ff', 'font-weight': '600' }}>Podgląd na żywo (Live Canvas)</span>
                        <span style={{ color: '#908fa0' }}>• HTML5 Native Rendering</span>
                      </div>

                      <div style={{ display: 'flex', 'align-items': 'center', gap: '10px', color: '#908fa0' }}>
                        <span style={{ color: '#34d399', display: 'flex', 'align-items': 'center', gap: '4px' }}>
                          <span style={{ width: '6px', height: '6px', 'border-radius': '50%', background: '#34d399' }} />
                          Active Sync
                        </span>
                      </div>
                    </div>

                    {/* Rendered Document Container */}
                    <div
                      style={{
                        flex: 1,
                        padding: '24px',
                        'overflow-y': 'auto',
                        background: 'radial-gradient(circle at 50% 0%, rgba(99, 102, 241, 0.05) 0%, transparent 70%)',
                      }}
                    >
                      <div
                        style={{
                          background: 'rgba(19, 19, 26, 0.94)',
                          border: '1px solid rgba(192, 193, 255, 0.2)',
                          'border-radius': '14px',
                          padding: '24px 28px',
                          'box-shadow': '0 14px 40px rgba(0, 0, 0, 0.7), 0 0 30px rgba(99, 102, 241, 0.1)',
                          'min-height': '100%',
                        }}
                      >
                        {/* Badge dokumentu */}
                        <div
                          class="nvt-ast-output-header"
                          style={{
                            display: 'flex',
                            'align-items': 'center',
                            'justify-content': 'space-between',
                            gap: '12px',
                            'flex-wrap': 'wrap',
                            'margin-bottom': '18px',
                            'padding-bottom': '12px',
                            'border-bottom': '1px solid rgba(192, 193, 255, 0.15)',
                          }}
                        >
                          <span
                            style={{
                              display: 'inline-flex',
                              'align-items': 'center',
                              'font-size': '10px',
                              'font-family': 'monospace',
                              'font-weight': '700',
                              color: '#c0c1ff',
                              background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.2) 0%, rgba(168, 85, 247, 0.2) 100%)',
                              border: '1px solid rgba(192, 193, 255, 0.3)',
                              padding: '4px 10px',
                              'border-radius': '5px',
                              'letter-spacing': '0.06em',
                              'white-space': 'nowrap',
                              'flex-shrink': 0,
                              'line-height': '1.2',
                            }}
                          >
                            DOKUMENT ZINTERPRETOWANY (AST OUTPUT)
                          </span>
                          <span
                            style={{
                              'font-size': '11px',
                              'font-family': 'monospace',
                              color: '#908fa0',
                              'white-space': 'nowrap',
                              'flex-shrink': 0,
                            }}
                          >
                            Parser: Rusqlite / NVT AST v2.4
                          </span>
                        </div>

                        {/* Treść HTML z parsowania NVT */}
                        <div
                          ref={previewContainerRef}
                          class="preview-content nvt-guide-preview"
                          innerHTML={renderedHtml()}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </Show>
          </div>
        </div>
      </Portal>
    </Show>
  );
};

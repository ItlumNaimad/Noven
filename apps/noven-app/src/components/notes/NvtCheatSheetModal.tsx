import { type Component, createSignal, For, Show } from 'solid-js';
import { Portal } from 'solid-js/web';

interface NvtCheatSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsertSnippet: (snippet: string) => void;
}

interface CheatSheetItem {
  name: string;
  syntax: string;
  description: string;
  snippet: string;
}

interface CheatSheetCategory {
  title: string;
  icon: string;
  items: CheatSheetItem[];
}

export const NvtCheatSheetModal: Component<NvtCheatSheetModalProps> = (props) => {
  const [selectedCategory, setSelectedCategory] = createSignal<number>(0);
  const [copiedIndex, setCopiedIndex] = createSignal<string | null>(null);

  const categories: CheatSheetCategory[] = [
    {
      title: 'Formatowanie tekstu',
      icon: '🔤',
      items: [
        {
          name: 'Pogrubienie',
          syntax: '*{tekst}',
          description: 'Mocne wyróżnienie tekstu w zdaniu.',
          snippet: '*{Ważna informacja}',
        },
        {
          name: 'Kursywa',
          syntax: '_{tekst}',
          description: 'Pochylenie tekstu (cytaty, pojęcia).',
          snippet: '_{Pochylony termin}',
        },
        {
          name: 'Przekreślenie',
          syntax: '~{tekst}',
          description: 'Oznaczenie treści jako nieaktualnej.',
          snippet: '~{Nieaktualna wersja}~',
        },
        {
          name: 'Podkreślenie',
          syntax: '__{tekst}',
          description: 'Liniowe podkreślenie tekstu.',
          snippet: '__{Wymagane działanie}__',
        },
        {
          name: 'Większy tekst',
          syntax: '+{tekst} ++{duży} +++{największy}',
          description: 'Zwiększenie rozmiaru czcionki inline.',
          snippet: '+{Nieco większy tekst}+',
        },
        {
          name: 'Mniejszy tekst',
          syntax: '-{tekst} --{mały} ---{najmniejszy}',
          description: 'Zmniejszenie rozmiaru czcionki (np. przypisy).',
          snippet: '-{Tekst przypisu}-',
        },
        {
          name: 'Kod inline',
          syntax: '`kod`',
          description: 'Wstawienie polecenia lub kodu w linii.',
          snippet: '`npm run dev`',
        },
      ],
    },
    {
      title: 'Nagłówki i Sekcje',
      icon: '📑',
      items: [
        {
          name: 'Nagłówek H1',
          syntax: '# Tytuł @id{custom-id}',
          description: 'Główny nagłówek dokumentu z opcjonalnym ID dla grafu.',
          snippet: '# Główny Nagłówek @id{rozdzial-1}\n\n',
        },
        {
          name: 'Nagłówek H2',
          syntax: '## Podsekcja @id{id}',
          description: 'Sekcja drugiego poziomu.',
          snippet: '## Sekcja Architektury @id{architektura}\n\n',
        },
        {
          name: 'Nagłówki H3 / H4',
          syntax: '### Poziom 3 / #### Poziom 4',
          description: 'Mniejsze sekcje składowe.',
          snippet: '### Podpunkt Szczegółowy\n\n',
        },
        {
          name: 'Linia pozioma (HR)',
          syntax: '--- lub ---{margin=20}',
          description: 'Separator horyzontalny sekcji.',
          snippet: '\n---\n\n',
        },
        {
          name: 'Linia pionowa (VLine)',
          syntax: '||| lub |||{height=100, color="#6366f1", margin="0 20px"}',
          description: 'Pionowy separator kolumn lub bloków treści z opcją wysokości i koloru.',
          snippet: '\n|||{height=80, color="#6366f1", margin="0 20px"}\n\n',
        },
      ],
    },
    {
      title: 'Zadania Kanban & Checkboxy',
      icon: '☑️',
      items: [
        {
          name: 'Zadanie powiązane z Kanbanem',
          syntax: '+[] Nazwa @task{column="...", priority=...}',
          description: 'Tworzy aktywne zadanie w SQLite zsynchronizowane z Kanbanem.',
          snippet: '+[] Zaimplementować funkcję @task{column="To Do", priority=high}\n',
        },
        {
          name: 'Zwykły checkbox',
          syntax: '+[] Nieukończone / +[x] Ukończone',
          description: 'Lokalny punkt kontrolny w notatce.',
          snippet: '+[] Krok do wykonania\n+[x] Krok zakończony\n',
        },
        {
          name: 'Checkbox w trakcie / anulowany',
          syntax: '+[/] W trakcie / +[~] Anulowany',
          description: 'Stany pośrednie zadań.',
          snippet: '+[/] Zadanie w toku realizacji\n+[~] Zadanie odrzucone\n',
        },
      ],
    },
    {
      title: 'Tabele i Scalanie Komórek',
      icon: '▦',
      items: [
        {
          name: 'Tabela podstawowa',
          syntax: 'table{border=1}\n[!Kol 1! | !Kol 2!]\n[A | B]',
          description: 'Tabela z nagłówkami oznaczonymi wykrzyknikami [!...!].',
          snippet: 'table{border=1}\n[! Nazwa !|! Typ !|! Opis !]\n[ Dane 1 | Tekst | Przykładowy opis ]\n[ Dane 2 | Liczba | 12345 ]\n\n',
        },
        {
          name: 'Scalanie kolumn (Colspan)',
          syntax: '[Scalona |> | Następna]',
          description: 'Znak |> rozszerza komórkę na kolejne kolumny w prawo.',
          snippet: '[ Scalona komórka na 2 kolumny |> | Normalna komórka ]\n',
        },
        {
          name: 'Scalanie wierszy (Rowspan)',
          syntax: '[Wysoka v | Komórka]\n[|^       | Komórka poniżej]',
          description: 'Znak v rozpoczyna scalanie w dół, a |^ kontynuuje w kolejnym wierszu.',
          snippet: '[ Komórka 2 wiersze v | Wiersz 1 ]\n[|^                   | Wiersz 2 ]\n',
        },
      ],
    },
    {
      title: 'Callouty i Ramki',
      icon: '💡',
      items: [
        {
          name: 'Notatka (Note)',
          syntax: 'note{\nTreść...\n}',
          description: 'Niebieska ramka informacyjna z ikoną ℹ️.',
          snippet: 'note{\nTo jest ważna notatka informacyjna.\n}\n\n',
        },
        {
          name: 'Ostrzeżenie (Warn)',
          syntax: 'warn{\nTreść...\n}',
          description: 'Bursztynowa ramka z ostrzeżeniem ⚠️.',
          snippet: 'warn{\nUważaj na współbieżne zapisy w bazie!\n}\n\n',
        },
        {
          name: 'Błąd (Error)',
          syntax: 'error{\nTreść...\n}',
          description: 'Czerwona ramka sygnalizująca krytyczną informację 🛑.',
          snippet: 'error{\nTen moduł nie może być wywoływany synchronicznie.\n}\n\n',
        },
        {
          name: 'Wskazówka (Tip)',
          syntax: 'tip{\nTreść...\n}',
          description: 'Zielona ramka z praktyczną radą 💡.',
          snippet: 'tip{\nUżywaj skrótu Ctrl+S, by błyskawicznie zapisać treść.\n}\n\n',
        },
        {
          name: 'Własny Box (Custom Box)',
          syntax: 'box{label="...", border=..., bg=..., icon="...", color="..."}\n...\nbox{}',
          description: 'W pełni konfigurowalny blok z ikoną emoji, obramowaniem, tłem oraz kolorem czcionki.',
          snippet: 'box{label="Decyzja Architektoniczna", border=#6366f1, bg=#1e1b4b, icon="🚀", color="#38bdf8"}\nTreść decyzji architektonicznej...\nbox{}\n\n',
        },
      ],
    },
    {
      title: 'Graf Wiedzy i Powiązania',
      icon: '🕸️',
      items: [
        {
          name: 'Odnośnik do pliku / nagłówka (p{})',
          syntax: 'p{Tytuł Notatki#Nagłówek | Etykieta}',
          description: 'Odnośnik do pliku (.nvt, .md, .txt) lub konkretnego nagłówka. Możesz też przeciągnąć notatkę z listy!',
          snippet: 'p{Architektura#Baza Danych | Model Danych}',
        },
        {
          name: 'Wikilink w stylu Obsidian ([[...]])',
          syntax: '[[Tytuł Notatki#Nagłówek|Etykieta]]',
          description: 'Dwukierunkowe powiązanie wiedzy kompatybilne z Obsidianem.',
          snippet: '[[Architektura#Baza Danych|Model Danych]]',
        },
        {
          name: 'Blok kodu wieloliniowego',
          syntax: 'code{język}\n...\ncode{}',
          description: 'Blok kodu z podświetlaniem i nagłówkiem języka.',
          snippet: 'code{rust}\nfn main() {\n    println!("Hello Noven!");\n}\ncode{}\n\n',
        },
      ],
    },
  ];

  const handleCopy = (snippet: string, id: string) => {
    navigator.clipboard.writeText(snippet);
    setCopiedIndex(id);
    setTimeout(() => setCopiedIndex(null), 1500);
  };

  return (
    <Show when={props.isOpen}>
      <Portal>
        <div class="nvt-cheatsheet-overlay" onClick={props.onClose}>
          <div class="nvt-cheatsheet-modal" onClick={(e) => e.stopPropagation()}>
            <div class="modal-header">
              <div class="modal-title-group">
                <span class="modal-badge">NovumText</span>
                <h3>Ściągawka Składni (.nvt)</h3>
              </div>
              <button class="modal-close-btn" onClick={props.onClose} title="Zamknij (Esc)">
                ✕
              </button>
            </div>

            <div class="modal-body-layout">
              {/* Nawigacja po kategoriach */}
              <div class="category-sidebar">
                <For each={categories}>
                  {(cat, idx) => (
                    <button
                      class={`category-tab ${selectedCategory() === idx() ? 'active' : ''}`}
                      onClick={() => setSelectedCategory(idx())}
                    >
                      <span class="cat-icon">{cat.icon}</span>
                      <span class="cat-name">{cat.title}</span>
                    </button>
                  )}
                </For>
              </div>

              {/* Lista reguł i przykładów */}
              <div class="category-content">
                <div class="category-header">
                  <h4>
                    {categories[selectedCategory()].icon} {categories[selectedCategory()].title}
                  </h4>
                  <span class="items-count">
                    {categories[selectedCategory()].items.length} reguł składni
                  </span>
                </div>

                <div class="items-grid">
                  <For each={categories[selectedCategory()].items}>
                    {(item, i) => {
                      const itemKey = `${selectedCategory()}-${i()}`;
                      return (
                        <div class="cheat-card">
                          <div class="cheat-card-header">
                            <span class="cheat-name">{item.name}</span>
                            <code class="cheat-syntax">{item.syntax}</code>
                          </div>
                          <p class="cheat-desc">{item.description}</p>
                          <div class="cheat-code-box">
                            <pre><code>{item.snippet}</code></pre>
                            <div class="cheat-actions">
                              <button
                                class="cheat-action-btn"
                                onClick={() => handleCopy(item.snippet, itemKey)}
                                title="Kopiuj do schowka"
                              >
                                {copiedIndex() === itemKey ? '✓ Skopiowano' : 'Kopiuj'}
                              </button>
                              <button
                                class="cheat-action-btn primary"
                                onClick={() => {
                                  props.onInsertSnippet(item.snippet);
                                  props.onClose();
                                }}
                                title="Wstaw do otwartej notatki"
                              >
                                + Wstaw
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    }}
                  </For>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Portal>
    </Show>
  );
};

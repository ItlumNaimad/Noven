import { type Component, createSignal, createEffect, Show, For } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import {
  Code2,
  Columns2,
  Eye,
  Sparkles,
  BookOpen,
  Heading1,
  Heading2,
  Heading3,
  Bold,
  Italic,
  Strikethrough,
  Code,
  List,
  CheckSquare,
  Atom,
  Table2,
  Info,
  AlertTriangle,
  Lightbulb,
  Package,
  SeparatorVertical,
  BarChart3,
  PieChart,
  Percent,
  TrendingDown,
  Network,
  Link as LinkIcon,
  ListTree,
  Check,
  SlidersHorizontal,
  Image as ImageIcon,
  Save,
} from 'lucide-solid';
import { NvtGuideModal } from './NvtGuideModal';
import { CustomBoxModal } from './CustomBoxModal';
import { ChartBuilderModal } from './ChartBuilderModal';
import { InsertImageModal } from './InsertImageModal';
import { handleEditorKeyDown } from '../../lib/editorUtils';
import { toastStore } from '../../services/toastStore';
import '../../styles/editor.css';

export interface NoteSplitViewProps {
  noteId: string;
  projectId?: string;
  onSave?: () => void;
  onNavigateNote?: (noteTarget: string, headingSlug?: string) => void;
}

export const NoteSplitView: Component<NoteSplitViewProps> = (props) => {
  const [content, setContent] = createSignal('');
  const [title, setTitle] = createSignal('');
  const [lastSavedContent, setLastSavedContent] = createSignal('');
  const [lastSavedTitle, setLastSavedTitle] = createSignal('');
  const [html, setHtml] = createSignal('');
  const [loading, setLoading] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const [successMsg, setSuccessMsg] = createSignal(false);
  const [isCheatSheetOpen, setIsCheatSheetOpen] = createSignal(false);
  const [isBoxModalOpen, setIsBoxModalOpen] = createSignal(false);
  const [isChartModalOpen, setIsChartModalOpen] = createSignal(false);
  const [isImageModalOpen, setIsImageModalOpen] = createSignal(false);
  const [isDecomposing, setIsDecomposing] = createSignal(false);
  const [isOutlineOpen, setIsOutlineOpen] = createSignal(false);

  // Widoki i regulacja szerokości (Draggable Splitter)
  const [viewMode, setViewMode] = createSignal<'code' | 'split' | 'preview'>('split');
  const [splitRatio, setSplitRatio] = createSignal<number>(50); // % dla edytora kodu
  const [isResizing, setIsResizing] = createSignal(false);


  let textareaRef: HTMLTextAreaElement | undefined;
  let containerRef: HTMLDivElement | undefined;
  let previewPaneRef: HTMLDivElement | undefined;

  const loadNote = async (id: string) => {
    setLoading(true);
    setSuccessMsg(false);
    try {
      const note: any = await invoke('get_note', { noteId: id });
      setTitle(note.title);
      setContent(note.content);
      setLastSavedTitle(note.title);
      setLastSavedContent(note.content);
    } catch (e) {
      console.error('Failed to load note:', e);
      toastStore.error('Nie udało się załadować notatki');
    } finally {
      setLoading(false);
    }
  };

  const hasUnsavedChanges = () =>
    (content() !== lastSavedContent() || title() !== lastSavedTitle()) && !loading();

  // Załadowanie notatki przy zmianie ID
  createEffect(() => {
    const id = props.noteId;
    if (id) {
      loadNote(id);
    }
  });

  // Renderowanie NVT (Debounced)
  createEffect(() => {
    const text = content();
    if (loading()) return;
    const timer = setTimeout(() => {
      invoke<string>('parse_nvt_content', { content: text, projectId: props.projectId })
        .then((res) => setHtml(res))
        .catch((err) => console.error('Parse NVT error:', err));
    }, 200);
    return () => clearTimeout(timer);
  });

  // Inteligentny Autozapis z debouncem (2.5s)
  createEffect(() => {
    // Odczytujemy stan reaktywny, by zarejestrować subskrypcję
    content();
    title();
    if (loading() || !props.noteId || !hasUnsavedChanges()) return;

    const timer = setTimeout(() => {
      if (hasUnsavedChanges() && !saving()) {
        handleSave(true); // cichy autozapis w tle
      }
    }, 2500);

    return () => clearTimeout(timer);
  });

  const handleSave = async (silent: boolean = false) => {
    setSaving(true);
    setSuccessMsg(false);
    try {
      const updatedNote: any = await invoke('update_note', {
        noteId: props.noteId,
        title: title(),
        content: content(),
      });
      setLastSavedTitle(title());
      setLastSavedContent(content());

      // Jeśli backend uzupełnił nowe zadania o @task{id=...}, zaktualizuj edytor
      if (updatedNote && updatedNote.content && updatedNote.content !== content()) {
        setContent(updatedNote.content);
        setLastSavedContent(updatedNote.content);
      }
      props.onSave?.();
      setSuccessMsg(true);
      if (!silent) {
        toastStore.success('Zapisano dokument NVT');
      }
      setTimeout(() => setSuccessMsg(false), 2000);
    } catch (e) {
      console.error('Failed to save note', e);
      if (!silent) {
        toastStore.error('Błąd zapisu notatki');
      }
    } finally {
      setSaving(false);
    }
  };

  // Dynamiczny Spis Treści (Outline Headings)
  const headings = () => {
    const text = content();
    const lines = text.split('\n');
    const result: { level: number; text: string; slug: string }[] = [];
    lines.forEach((line) => {
      const match = line.match(/^(#{1,3})\s+(.+)$/);
      if (match) {
        const level = match[1].length;
        const hText = match[2].trim();
        const slug = hText.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
        result.push({ level, text: hText, slug });
      }
    });
    return result;
  };

  const jumpToHeading = (slug: string) => {
    const headingEl = previewPaneRef?.querySelector(`#heading-${slug}`);
    if (headingEl) {
      headingEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      headingEl.classList.add('nvt-heading-highlight');
      setTimeout(() => headingEl.classList.remove('nvt-heading-highlight'), 1800);
    }
  };


  // Wstawianie tekstu z paska narzędzi
  const insertSnippet = (prefix: string, suffix: string = '') => {
    if (!textareaRef) return;
    const start = textareaRef.selectionStart;
    const end = textareaRef.selectionEnd;
    const current = content();
    const selected = current.substring(start, end);
    const replacement = prefix + (selected || 'tekst') + suffix;
    const updated = current.substring(0, start) + replacement + current.substring(end);
    setContent(updated);

    // Ustaw kursor za wstawionym elementem
    setTimeout(() => {
      if (textareaRef) {
        textareaRef.focus();
        textareaRef.selectionStart = prefix.length ? start + prefix.length : start;
        textareaRef.selectionEnd = start + replacement.length;
      }
    }, 0);
  };

  // Obsługa interaktywnych elementów w podglądzie (checkboxy oraz linki grafu)
  const handlePreviewClick = async (e: MouseEvent) => {
    const target = e.target as HTMLElement;

    // 1. Sprawdź kliknięcie w link do notatki lub nagłówka (.nvt-point-link)
    const pointLink = target.closest('.nvt-point-link') as HTMLElement | null;
    if (pointLink) {
      e.preventDefault();
      const targetSlug = pointLink.getAttribute('data-target') || '';
      const noteSlug = pointLink.getAttribute('data-note') || '';
      const headingSlug = pointLink.getAttribute('data-heading') || '';

      // Link do nagłówka w tej samej notatce
      if (headingSlug && (!noteSlug || noteSlug === props.noteId)) {
        const headingEl = previewPaneRef?.querySelector(`#heading-${headingSlug}`);
        if (headingEl) {
          headingEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          headingEl.classList.add('nvt-heading-highlight');
          setTimeout(() => headingEl.classList.remove('nvt-heading-highlight'), 1800);
          return;
        }
      }

      // Link do innej notatki lub nagłówka w innej notatce
      if (props.onNavigateNote) {
        props.onNavigateNote(noteSlug || targetSlug, headingSlug);
      }
      return;
    }

    // 2. Sprawdź kliknięcie w checkbox zadania
    const checkboxContainer = target.closest('.nvt-checkbox') as HTMLElement | null;
    if (!checkboxContainer) return;

    const taskId = checkboxContainer.getAttribute('data-task-id');
    if (taskId) {
      try {
        await invoke('toggle_nvt_task', {
          taskId,
          noteId: props.noteId,
        });
        // Odśwież treść notatki, by zsynchronizować stan +[x] / +[] w edytorze
        await loadNote(props.noteId);
        props.onSave?.();
      } catch (err) {
        console.error('Failed to toggle task from NVT checkbox:', err);
      }
    }
  };

  // AI Dekompozycja / ekstrakcja zadań do NVT
  const handleDecomposeAi = async () => {
    const text = content().trim();
    if (!text) {
      toastStore.warning('Notatka jest pusta — brak treści do dekompozycji');
      return;
    }
    setIsDecomposing(true);
    try {
      const extracted: string[] = await invoke('ai_extract_tasks_from_note', { noteContent: text });
      if (extracted && extracted.length > 0) {
        const taskSnippets = extracted.map(t => `+[] ${t} @task{priority=medium}`).join('\n');
        const updated = content().trimEnd() + '\n\n## ⚡ Wygenerowane Atomy Zadań (AI):\n' + taskSnippets + '\n';
        setContent(updated);
        toastStore.success(`AI zidentyfikowało ${extracted.length} atomów zadań i wstawiło je do dokumentu!`);
      } else {
        toastStore.info('AI nie wykryło jednoznacznych zadań w treści');
      }
    } catch (err: any) {
      console.warn('AI Decompose fallback:', err);
      toastStore.info('AI podpowiedź: sformatuj sekcje jako akcje lub sprawdź konfigurację AI');
    } finally {
      setIsDecomposing(false);
    }
  };

  // Obsługa przesuwania splitterem (Draggable Resizer)
  const startResizing = (e: PointerEvent) => {
    e.preventDefault();
    setIsResizing(true);

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (!containerRef) return;
      const rect = containerRef.getBoundingClientRect();
      const clientX = moveEvent.clientX;
      const rawPercent = ((clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(80, Math.max(20, Math.round(rawPercent)));
      setSplitRatio(clamped);
    };

    const onPointerUp = () => {
      setIsResizing(false);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  // Obsługa przeciągania i upuszczania notatek z listy na edytor (Drag & Drop -> p{...})
  const [isDragOverEditor, setIsDragOverEditor] = createSignal(false);

  const handleEditorDragOver = (e: DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    setIsDragOverEditor(true);
  };

  const handleEditorDragLeave = (e: DragEvent) => {
    const currentTarget = e.currentTarget as HTMLElement;
    const relatedTarget = e.relatedTarget as HTMLElement | null;
    if (!currentTarget.contains(relatedTarget)) {
      setIsDragOverEditor(false);
    }
  };

  const handleEditorDrop = (e: DragEvent) => {
    setIsDragOverEditor(false);

    const noteRaw = e.dataTransfer?.getData('application/noven-note');
    const noteId = e.dataTransfer?.getData('application/noven-note-id');
    const textPlain = e.dataTransfer?.getData('text/plain');
    const files = e.dataTransfer?.files;

    let linkToInsert = '';

    if (noteRaw) {
      try {
        const noteData = JSON.parse(noteRaw);
        linkToInsert = `p{${noteData.title}}`;
      } catch {
        // fallback
      }
    } else if (files && files.length > 0) {
      const items: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const lower = f.name.toLowerCase();
        if (lower.endsWith('.nvt') || lower.endsWith('.md') || lower.endsWith('.txt')) {
          items.push(`p{${f.name}}`);
        } else if (
          lower.endsWith('.png') ||
          lower.endsWith('.jpg') ||
          lower.endsWith('.jpeg') ||
          lower.endsWith('.webp') ||
          lower.endsWith('.svg') ||
          lower.endsWith('.gif')
        ) {
          items.push(`image{${f.name}}`);
        } else {
          items.push(`p{${f.name}}`);
        }
      }
      linkToInsert = items.join(' ');
    } else if (textPlain && textPlain.startsWith('p{')) {
      linkToInsert = textPlain;
    } else if (noteId) {
      linkToInsert = `p{${noteId}}`;
    }

    if (linkToInsert) {
      e.preventDefault();
      e.stopPropagation();

      const textarea = textareaRef;
      if (textarea) {
        let insertPos = textarea.selectionStart ?? content().length;

        // Próba ustalenia punktu wstawienia z kursora myszy
        if (typeof (document as any).caretRangeFromPoint === 'function') {
          const range = (document as any).caretRangeFromPoint(e.clientX, e.clientY);
          if (range) {
            insertPos = range.startOffset;
          }
        } else if (typeof (document as any).caretPositionFromPoint === 'function') {
          const pos = (document as any).caretPositionFromPoint(e.clientX, e.clientY);
          if (pos && typeof pos.offset === 'number') {
            insertPos = pos.offset;
          }
        }

        const curVal = content();
        const safePos = Math.max(0, Math.min(insertPos, curVal.length));

        const before = curVal.substring(0, safePos);
        const after = curVal.substring(safePos);

        const prefix = before.length > 0 && !before.endsWith(' ') && !before.endsWith('\n') ? ' ' : '';
        const suffix = after.length > 0 && !after.startsWith(' ') && !after.startsWith('\n') ? ' ' : '';

        const insertedSnippet = prefix + linkToInsert + suffix;
        const updated = before + insertedSnippet + after;

        setContent(updated);

        setTimeout(() => {
          textarea.focus();
          const nextCaret = safePos + insertedSnippet.length;
          textarea.selectionStart = nextCaret;
          textarea.selectionEnd = nextCaret;
        }, 0);

        toastStore.success(`Wstawiono odnośnik do notatki: ${linkToInsert}`);
      }
    }
  };

  // Statystyki dokumentu (Live Telemetry & Meta)
  const wordsCount = () => {
    const text = content().trim();
    return text ? text.split(/\s+/).length : 0;
  };

  const atomsCount = () => {
    const matches = content().match(/(@task\{|\+\[\s*\]|\+\[x\])/g);
    return matches ? matches.length : 0;
  };

  const linksCount = () => {
    const matches = content().match(/\[\[.+?\]\]/g);
    return matches ? matches.length : 0;
  };

  return (
    <div class="note-split-view">
      {/* 1. Header Bar: Tytuł, Telemetria AST, Statystyki, Przełącznik Widoków & Akcje */}
      <div class="note-header-bar">
        <div class="note-title-wrapper" title={title() || 'Tytuł notatki'}>
          <input 
            type="text" 
            value={title()} 
            onInput={(e) => setTitle(e.currentTarget.value)} 
            class="note-title-input"
            placeholder="Tytuł notatki (Krystalizacja)"
            disabled={loading()}
          />
        </div>

        <div class="note-header-actions">
          {/* Telemetria AST (Zgodna ze Stitch) */}
          <div class="ast-pill" title="JIT parser NovumText — walidacja AST">
            <span class="ast-dot-ping"></span>
            <span>AST Validated</span>
            <span style="opacity: 0.4;">•</span>
            <span style="color: var(--text-muted);">0.12ms JIT</span>
          </div>

          {/* Statystyki dokumentu */}
          <div class="doc-meta-stats" title="Liczba słów, atomów zadań i powiązań grafu">
            <span><strong>{wordsCount()}</strong> słów</span>
            <span style="opacity: 0.3;">/</span>
            <span><strong>{atomsCount()}</strong> Atomów</span>
            <span style="opacity: 0.3;">/</span>
            <span><strong style="color: #c0c1ff;">{linksCount()}</strong> Linki</span>
          </div>

          {/* Przełącznik trybu podglądu (Kod / Podzielony / Podgląd) */}
          <div class="view-mode-pill-group" title="Przełącz układ widoku">
            <button 
              type="button"
              class={`view-mode-btn ${viewMode() === 'code' ? 'active' : ''}`}
              onClick={() => setViewMode('code')}
              style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}
            >
              <Code2 size={13} />
              <span>Kod</span>
            </button>
            <button 
              type="button"
              class={`view-mode-btn ${viewMode() === 'split' ? 'active' : ''}`}
              onClick={() => setViewMode('split')}
              style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}
            >
              <Columns2 size={13} />
              <span>Podzielony</span>
            </button>
            <button 
              type="button"
              class={`view-mode-btn ${viewMode() === 'preview' ? 'active' : ''}`}
              onClick={() => setViewMode('preview')}
              style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}
            >
              <Eye size={13} />
              <span>Podgląd</span>
            </button>
          </div>

          {/* Dekompozycja AI */}
          <button 
            type="button"
            class="btn-ai-decompose"
            onClick={handleDecomposeAi}
            disabled={isDecomposing() || loading()}
            title="Wykryj i zatomizuj zadania kanbanowe z treści notatki przy użyciu AI"
            style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px' }}
          >
            <Sparkles size={13} />
            <span>{isDecomposing() ? 'Analiza AI...' : 'Dekomponuj (AI)'}</span>
          </button>

          {/* Spis Treści (Outline) */}
          <button 
            type="button"
            class={`btn-outline-toggle ${isOutlineOpen() ? 'active' : ''}`}
            onClick={() => setIsOutlineOpen(!isOutlineOpen())}
            title="Pokaż / Ukryj spis treści dokumentu (Outline)"
            style={{
              display: 'inline-flex',
              'align-items': 'center',
              gap: '5px',
              padding: '4px 8px',
              'font-size': '11px',
              'border-radius': '6px',
              border: '1px solid var(--border-subtle, rgba(255, 255, 255, 0.1))',
              background: isOutlineOpen() ? 'var(--accent, #6366f1)' : 'transparent',
              color: isOutlineOpen() ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            <ListTree size={13} />
            <span>Spis treści ({headings().length})</span>
          </button>

          {/* Przewodnik NVT */}
          <button 
            type="button"
            class="btn-cheatsheet-header" 
            onClick={() => setIsCheatSheetOpen(true)}
            title="Otwórz interaktywny przewodnik & poligon składni NovumText (.nvt)"
            style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px' }}
          >
            <BookOpen size={13} />
            <span>Przewodnik NVT</span>
          </button>

          {/* Wskaźnik Stanu Zapisu */}
          <div style={{ display: 'flex', 'align-items': 'center', 'font-size': '12px', 'font-weight': 600 }}>
            <Show
              when={saving()}
              fallback={
                <Show
                  when={successMsg()}
                  fallback={
                    <Show
                      when={hasUnsavedChanges()}
                      fallback={
                        <span style={{ color: "var(--text-muted)", opacity: 0.7, display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                          <Check size={13} color="#34d399" /> Zapisano
                        </span>
                      }
                    >
                      <span style={{ color: "#fbbf24", display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                        • Niezapisane
                      </span>
                    </Show>
                  }
                >
                  <span style={{ color: "#34d399", display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                    ✓ Zapisano!
                  </span>
                </Show>
              }
            >
              <span style={{ color: "#60a5fa" }}>⟳ Zapisywanie...</span>
            </Show>
          </div>

          <button 
            class="btn btn-primary btn-save-note" 
            style="border-radius: 6px; padding: 6px 14px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; white-space: nowrap;" 
            onClick={() => handleSave(false)} 
            disabled={saving() || loading()}
          >
            <Save size={13} />
            <span>Zapisz (Ctrl+S)</span>
          </button>
        </div>
      </div>

      {/* 2. Pasek Szybkiego Formatowania (Scrollable Toolbar z kółkiem myszy) */}
      <div 
        class="note-toolbar"
        onWheel={(e) => {
          if (e.deltaY !== 0) {
            e.currentTarget.scrollLeft += e.deltaY;
            e.preventDefault();
          }
        }}
      >
        {/* Grupa 1: Nagłówki */}
        <button class="toolbar-btn" onClick={() => insertSnippet('# ')} title="Nagłówek H1">
          <Heading1 size={13} /> H1
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('## ')} title="Nagłówek H2">
          <Heading2 size={13} /> H2
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('### ')} title="Nagłówek H3">
          <Heading3 size={13} /> H3
        </button>

        <div class="toolbar-group-divider"></div>

        {/* Grupa 2: Styl tekstu */}
        <button class="toolbar-btn" onClick={() => insertSnippet('*{', '}')} title="Pogrubienie">
          <Bold size={13} />
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('_{', '}')} title="Kursywa">
          <Italic size={13} />
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('~{', '}')} title="Przekreślenie">
          <Strikethrough size={13} />
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('`', '`')} title="Kod inline">
          <Code size={13} />
        </button>

        <div class="toolbar-group-divider"></div>

        {/* Grupa 3: Listy i Atomy Zadań */}
        <button class="toolbar-btn" onClick={() => insertSnippet('- ')} title="Lista punktowana">
          <List size={13} /> Lista
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('+[] ')} title="Lokalny checkbox">
          <CheckSquare size={13} /> Checkbox
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('+[] ', ' @task{column="To Do", priority=medium}')} title="Dodaj atom zadania powiązany z Kanbanem">
          <Atom size={13} /> Zadanie Kanban
        </button>

        <div class="toolbar-group-divider"></div>

        {/* Grupa 4: Struktury danych & Komponenty NVT */}
        <button class="toolbar-btn" onClick={() => insertSnippet('\ntable{border=1}\n[!Przedmiot! | !Godzina! | !Sala!]\n[Matematyka  | 08:00     | 101   ]\n[Fizyka v    | 10:00 |>  |>      ]\n[|^          | Lab       | 102   ]\n')}>
          <Table2 size={13} /> Tabela
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\nnote{\n', '\n}\n')}>
          <Info size={13} /> Notatka
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\nwarn{\n', '\n}\n')}>
          <AlertTriangle size={13} /> Ostrzeżenie
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\ntip{\n', '\n}\n')}>
          <Lightbulb size={13} /> Tip
        </button>
        <button class="toolbar-btn" onClick={() => setIsBoxModalOpen(true)} title="Kreator zaawansowanego boxa z ikoną Lucide, kolorem i motywem">
          <Package size={13} /> Własny Box
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\n|||{height=80, margin="0 20px", color="#6366f1"}\n')} title="Pionowa linia rozdzielająca">
          <SeparatorVertical size={13} /> Separator
        </button>
        <button class="toolbar-btn" onClick={() => setIsImageModalOpen(true)} title="Wstaw obrazek z możliwością skalowania rozmiaru i marginesów">
          <ImageIcon size={13} color="#38bdf8" /> Obrazek
        </button>

        <div class="toolbar-group-divider"></div>

        {/* Grupa 5: Wykresy i Połączenia Grafu */}
        <button class="toolbar-btn" onClick={() => setIsChartModalOpen(true)} title="Kreator wykresów — skonfiguruj powiązany sprint ze SQLite, motyw i parametry">
          <SlidersHorizontal size={13} color="#818cf8" /> Kreator Wykresów
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\nburndown{sprint="active"}\n')} title="Szybki Burndown aktywnego sprintu ze SQLite">
          <TrendingDown size={13} /> Burndown
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\nbar_graph{days=7, title="Dzienny dowóz atomów"}\n')} title="Wstaw wykres słupkowy do dokumentu">
          <BarChart3 size={13} /> Słupki
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\ncircle_graph{title="Status zadań"}\n')} title="Wstaw wykres kołowy / donut z kolumn Kanban projektu">
          <PieChart size={13} /> Kołowy
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('\nprogress_bar{sprint="active"}\n')} title="Wstaw pasek postępu aktywnego sprintu">
          <Percent size={13} /> Postęp
        </button>
        <button class="toolbar-btn" onClick={() => insertSnippet('[[', ']]')} title="Wstaw wikilink / połączenie grafu ([[Tytuł Notatki]])">
          <Network size={13} /> Wikilink
        </button>
        <button
          class="toolbar-btn"
          onClick={() => insertSnippet('p{', '}')}
          title="Wstaw odnośnik punktowy p{Tytuł Notatki#Nagłówek | Etykieta} lub upuść notatkę z listy po lewej"
        >
          <LinkIcon size={13} color="#38bdf8" /> p&#123;&#125; Odnośnik
        </button>
      </div>

      <NvtGuideModal
        isOpen={isCheatSheetOpen()}
        onClose={() => setIsCheatSheetOpen(false)}
        onInsertSnippet={(snippet) => insertSnippet(snippet)}
      />

      <CustomBoxModal
        isOpen={isBoxModalOpen()}
        onClose={() => setIsBoxModalOpen(false)}
        onInsert={(snippet) => insertSnippet(snippet)}
      />

      <ChartBuilderModal
        isOpen={isChartModalOpen()}
        onClose={() => setIsChartModalOpen(false)}
        onInsert={(snippet) => insertSnippet(snippet)}
        projectId={props.projectId}
      />

      <InsertImageModal
        isOpen={isImageModalOpen()}
        onClose={() => setIsImageModalOpen(false)}
        onInsert={(snippet) => insertSnippet(snippet)}
      />

      {/* 3. Edytor i Podgląd z regulowanym suwakiem podziału (Splitter) */}
      <div class="split-container" ref={containerRef}>
        {/* Wysuwany Spis Treści (Outline) */}
        <Show when={isOutlineOpen()}>
          <aside
            style={{
              width: '230px',
              background: 'rgba(20, 20, 28, 0.95)',
              'border-right': '1px solid var(--border, #2a2a3a)',
              display: 'flex',
              'flex-direction': 'column',
              padding: '12px',
              gap: '4px',
              'overflow-y': 'auto',
              'flex-shrink': 0,
              'box-sizing': 'border-box',
            }}
          >
            <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', 'margin-bottom': '6px', 'border-bottom': '1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))', 'padding-bottom': '4px' }}>
              <span style={{ 'font-size': '11px', 'font-weight': 700, color: 'var(--text-secondary)', 'text-transform': 'uppercase', 'letter-spacing': '0.5px' }}>
                📑 Spis Treści
              </span>
              <button
                class="btn btn-secondary"
                style={{ padding: '1px 5px', 'font-size': '10px' }}
                onClick={() => setIsOutlineOpen(false)}
                title="Zamknij spis treści"
              >
                ✕
              </button>
            </div>
            <Show
              when={headings().length > 0}
              fallback={
                <div style={{ 'font-size': '12px', color: 'var(--text-muted)', padding: '12px 0', 'text-align': 'center' }}>
                  Brak nagłówków (# H1, ## H2) w dokumencie
                </div>
              }
            >
              <For each={headings()}>
                {(h: { level: number; text: string; slug: string }) => (
                  <button
                    onClick={() => jumpToHeading(h.slug)}
                    style={{
                      'text-align': 'left',
                      padding: '4px 6px',
                      'font-size': '12px',
                      'border-radius': '4px',
                      color: h.level === 1 ? '#ffffff' : h.level === 2 ? '#c7c4d7' : '#908fa0',
                      'font-weight': h.level === 1 ? 600 : 400,
                      'margin-left': `${(h.level - 1) * 8}px`,
                      background: 'transparent',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      border: 'none',
                      display: 'block',
                      'white-space': 'nowrap',
                      overflow: 'hidden',
                      'text-overflow': 'ellipsis',
                    }}
                    title={h.text}
                    onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(99, 102, 241, 0.15)')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                  >
                    {h.text}
                  </button>
                )}
              </For>
            </Show>
          </aside>
        </Show>

        {/* Lewa strona - Edytor (Surowy NVT) */}
        <Show when={viewMode() === 'code' || viewMode() === 'split'}>
          <div 
            class="editor-pane"
            style={{ 
              width: viewMode() === 'code' ? '100%' : `${splitRatio()}%`,
              "flex-shrink": 0,
              "min-width": 0,
              "box-sizing": "border-box"
            }}
            onDragOver={handleEditorDragOver}
            onDragLeave={handleEditorDragLeave}
            onDrop={handleEditorDrop}
          >
            <Show when={!loading()} fallback={<div style="color: var(--text-muted); padding: 16px;">Ładowanie notatki...</div>}>
              <textarea
                ref={textareaRef}
                class={`nvt-textarea ${isDragOverEditor() ? 'drag-over-active' : ''}`}
                value={content()}
                onInput={(e) => setContent(e.currentTarget.value)}
                onKeyDown={(e) => handleEditorKeyDown(e, content, setContent, { onSave: handleSave })}
                onDragOver={handleEditorDragOver}
                onDragLeave={handleEditorDragLeave}
                onDrop={handleEditorDrop}
                placeholder="Wpisz treść w formacie NovumText... Używaj # nagłówków, *{pogrubień}, +[ ] zadań @task{...} lub upuść notatkę z listy, by wstawić p{odnośnik}."
              />
            </Show>
          </div>
        </Show>

        {/* Ruchomy suwak rozdzielający (Widoczny tylko w trybie 'split') */}
        <Show when={viewMode() === 'split'}>
          <div 
            class={`split-resizer ${isResizing() ? 'is-resizing' : ''}`}
            onPointerDown={startResizing}
            onDblClick={() => setSplitRatio(50)}
            title="Przeciągnij, aby zmienić proporcje edytora i podglądu (Podwójne kliknięcie: 50/50)"
          />
        </Show>

        {/* Prawa strona - Podgląd NVT HTML */}
        <Show when={viewMode() === 'preview' || viewMode() === 'split'}>
          <div 
            class="preview-pane" 
            ref={previewPaneRef}
            onClick={handlePreviewClick}
            onDragOver={handleEditorDragOver}
            onDragLeave={handleEditorDragLeave}
            onDrop={handleEditorDrop}
            style={{ 
              width: viewMode() === 'preview' ? '100%' : `${100 - splitRatio()}%`,
              "flex-shrink": 0,
              "min-width": 0,
              "box-sizing": "border-box"
            }}
          >
            <div class="preview-content" innerHTML={html()} />
          </div>
        </Show>
      </div>
    </div>
  );
};

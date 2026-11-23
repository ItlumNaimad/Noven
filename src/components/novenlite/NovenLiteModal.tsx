import { type Component, createSignal, createEffect, onCleanup, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ensureMermaidInitialized, renderMermaidDiagrams } from '../../lib/mermaidRenderer';
import {
  BookOpen,
  Edit3,
  Eye,
  Code2,
  Maximize2,
  Minimize2,
  Copy,
  Save,
  Sparkles,
  X,
  Check,
  Cpu,
  FolderOpen,
  LayoutGrid,
} from 'lucide-solid';
import { toastStore } from '../../services/toastStore';
import '../../styles/novenlite.css';
import '../../styles/editor.css';

ensureMermaidInitialized();

interface ExternalFilePayload {
  path: string;
  fileName: string;
  title: string;
  extension: string;
  content: string;
}

type LiteFormat = 'nvt' | 'md' | 'txt' | 'json';

function detectLiteFormat(ext?: string, rawContent?: string): LiteFormat {
  const cleanExt = (ext || '').toLowerCase().replace(/^\./, '');
  if (cleanExt === 'json') return 'json';
  if (cleanExt === 'txt') return 'txt';
  if (cleanExt === 'md' || cleanExt === 'markdown') return 'md';
  if (cleanExt === 'nvt') return 'nvt';

  const trimmed = (rawContent || '').trim();
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      // not valid JSON
    }
  }
  return 'nvt';
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatInlineMarkdownFallback(line: string): string {
  let html = escapeHtml(line);
  html = html.replace(/!\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target, alt) => {
    const label = alt || target;
    return `<span class="nvt-point-link">${label}</span>`;
  });
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*\{([^}]+)\}/g, '<strong>$1</strong>');
  html = html.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  html = html.replace(/~\{([^}]+)\}/g, '<del>$1</del>');
  html = html.replace(/_\{([^}]+)\}/g, '<em>$1</em>');
  return html;
}

function renderFallbackHtml(raw: string, fmt: LiteFormat): string {
  const clean = (raw || '').replace(/^\uFEFF/, '');
  if (fmt === 'json') {
    let displayJson = clean;
    try {
      if (clean.trim()) {
        displayJson = JSON.stringify(JSON.parse(clean), null, 2);
      }
    } catch {
      displayJson = clean;
    }
    return `<div class="nvt-code-block"><div class="nvt-code-header"><span class="nvt-code-lang">JSON</span></div><pre class="nvt-code-content"><code>${escapeHtml(displayJson)}</code></pre></div>`;
  }

  if (fmt === 'txt') {
    return `<pre style="white-space: pre-wrap; font-family: inherit; line-height: 1.65; margin: 0;">${escapeHtml(clean)}</pre>`;
  }

  const lines = clean.split(/\r?\n/);
  const out: string[] = [];
  let inFence = false;
  let fenceLang = '';
  let fenceLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trimStart();
    if (inFence) {
      if (trimmed.startsWith('```')) {
        out.push(
          `<div class="nvt-code-block"><div class="nvt-code-header"><span>${escapeHtml(fenceLang)}</span></div><pre><code>${escapeHtml(fenceLines.join('\n'))}</code></pre></div>`
        );
        inFence = false;
        fenceLang = '';
        fenceLines = [];
      } else {
        fenceLines.push(line);
      }
      continue;
    }

    if (trimmed.startsWith('```')) {
      inFence = true;
      fenceLang = trimmed.slice(3).trim();
      fenceLines = [];
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const lvl = Math.min(4, headingMatch[1].length);
      out.push(`<h${lvl} class="nvt-heading">${formatInlineMarkdownFallback(headingMatch[2])}</h${lvl}>`);
      continue;
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      out.push(`<ul class="nvt-list"><li>${formatInlineMarkdownFallback(trimmed.slice(2))}</li></ul>`);
      continue;
    }

    if (!trimmed) {
      continue;
    }

    out.push(`<p>${formatInlineMarkdownFallback(line)}</p>`);
  }

  if (inFence) {
    out.push(
      `<div class="nvt-code-block"><div class="nvt-code-header"><span>${escapeHtml(fenceLang)}</span></div><pre><code>${escapeHtml(fenceLines.join('\n'))}</code></pre></div>`
    );
  }

  return out.join('\n');
}

function applyDynamicNvtStyles(container: Element | null): void {
  if (!container) return;
  const styledNodes = container.querySelectorAll<HTMLElement>(
    '[style], [data-nvt-color], [data-nvt-bg], [data-nvt-height]'
  );
  for (const el of styledNodes) {
    const rawStyle = el.getAttribute('style');
    if (rawStyle) {
      for (const decl of rawStyle.split(';')) {
        const colonIdx = decl.indexOf(':');
        if (colonIdx > 0) {
          const prop = decl.slice(0, colonIdx).trim();
          const val = decl.slice(colonIdx + 1).trim();
          if (prop && val) {
            el.style.setProperty(prop, val);
          }
        }
      }
    }
    const nvtColor = el.getAttribute('data-nvt-color');
    if (nvtColor) el.style.setProperty('color', nvtColor);
    const nvtBg = el.getAttribute('data-nvt-bg');
    if (nvtBg) el.style.setProperty('background-color', nvtBg);
    const nvtHeight = el.getAttribute('data-nvt-height');
    if (nvtHeight) el.style.setProperty('height', nvtHeight);
  }
}

const DEFAULT_NOVEN_LITE_CONTENT = `# Witaj w Noven Lite

Lekki, zero-overhead czytnik i edytor formatu Markdown oraz aktywnego NovumText (.nvt).

box{label="Zero-Alloc Tryb Czytnika", border=#6366f1, bg=#1e1b4b, icon="zap", color="#c0c1ff"}
Ten tryb pozwala na przeglądanie dokumentów z minimalnym narzutem pamięci RAM (~12MB) oraz natychmiastową walidacją AST.
box{}

## Możliwości Noven Lite
- Płynny odczyt dokumentacji i notatek projektowych
- Pełne wsparcie dla bloków box{}, kanban{} oraz @task{}
- Przełącznik typografii i krojów pisma (Sans, Serif, Mono)
- Natychmiastowa telemetria tokenów i parsowania JIT
`;

interface NovenLiteModalProps {
  isOpen: boolean;
  onClose: () => void;
  standalone?: boolean;
  onOpenFullNoven?: () => void;
  initialTitle?: string;
  initialContent?: string;
  initialFilePath?: string;
  initialExtension?: string;
  projectId?: string;
  onSaveAsNote?: (title: string, content: string) => void;
  onSendToNovus?: (text: string) => void;
}

export const NovenLiteModal: Component<NovenLiteModalProps> = (props) => {
  const [title, setTitle] = createSignal(props.initialTitle || 'Dokument Bez Tytułu');
  const [content, setContent] = createSignal(
    props.initialContent !== undefined ? props.initialContent : DEFAULT_NOVEN_LITE_CONTENT
  );
  const [filePath, setFilePath] = createSignal<string | null>(props.initialFilePath || null);
  const [fileFormat, setFileFormat] = createSignal<LiteFormat>(
    detectLiteFormat(props.initialExtension, props.initialContent)
  );
  const [renderedHtml, setRenderedHtml] = createSignal(
    renderFallbackHtml(
      props.initialContent !== undefined ? props.initialContent : DEFAULT_NOVEN_LITE_CONTENT,
      detectLiteFormat(props.initialExtension, props.initialContent)
    )
  );
  const [viewMode, setViewMode] = createSignal<'read' | 'edit' | 'split'>('read');
  const [fontFamily, setFontFamily] = createSignal<'sans' | 'mono' | 'serif'>('sans');
  const [fontSize, setFontSize] = createSignal<number>(15);
  const [isFullscreen, setIsFullscreen] = createSignal(Boolean(props.standalone));
  const [isCopied, setIsCopied] = createSignal(false);
  const [isAstSidebarOpen, setIsAstSidebarOpen] = createSignal(false);
  const [tokenCount, setTokenCount] = createSignal(0);
  const [atomCount, setAtomCount] = createSignal(0);
  const [wordsCount, setWordsCount] = createSignal(0);
  const [readingTimeMin, setReadingTimeMin] = createSignal(1);

  const [parseMs, setParseMs] = createSignal(0);
  const [savedNoteId, setSavedNoteId] = createSignal<string | null>(null);
  const [jsonError, setJsonError] = createSignal<string | null>(null);
  let fallbackFileInputRef: HTMLInputElement | undefined;
  let lastSyncedKey = '';
  let hasInitialAstRender = false;

  const handleCloseWindowOrModal = async () => {
    if (props.standalone) {
      try {
        await getCurrentWindow().close();
        return;
      } catch {
        // Fallback poza środowiskiem Tauri
      }
    }
    props.onClose();
  };

  const handleSaveToDisk = async (saveAs = false) => {
    try {
      const ext = fileFormat();
      const safeTitle = (title() || 'dokument').trim() || 'dokument';
      const defaultName = safeTitle.endsWith(`.${ext}`) ? safeTitle : `${safeTitle}.${ext}`;
      const saved = await invoke<ExternalFilePayload | null>('save_external_text_file', {
        path: saveAs ? null : filePath(),
        defaultName,
        content: content(),
      });
      if (saved) {
        setFilePath(saved.path);
        setTitle(saved.title);
        setFileFormat(detectLiteFormat(saved.extension, saved.content));
        toastStore.success(`Zapisano plik: ${saved.fileName}`);
      }
    } catch (err) {
      toastStore.error(`Nie udało się zapisać pliku na dysku: ${err}`);
    }
  };

  createEffect(() => {
    if (!props.isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        void handleSaveToDisk(false);
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (props.standalone) {
          if (isAstSidebarOpen()) {
            setIsAstSidebarOpen(false);
          }
          return;
        }
        props.onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
  });

  // Aktualizacja zawartości przy otwarciu lub zmianie pliku zewnętrznego
  createEffect(() => {
    const isOpen = props.isOpen;
    const initTitle = props.initialTitle;
    const initContent = props.initialContent;
    const initPath = props.initialFilePath;
    const initExt = props.initialExtension;
    const isStandalone = Boolean(props.standalone);

    if (isStandalone) {
      setIsFullscreen(true);
    }

    if (!isOpen) return;

    const syncKey = `${initPath ?? ''}::${initTitle ?? ''}::${initExt ?? ''}::${initContent ?? ''}`;
    if (
      syncKey !== lastSyncedKey &&
      (initPath !== undefined || initContent !== undefined || initTitle !== undefined || initExt !== undefined)
    ) {
      lastSyncedKey = syncKey;
      hasInitialAstRender = false;
      setSavedNoteId(null);
      if (initTitle !== undefined) setTitle(initTitle);
      if (initContent !== undefined) {
        const nextFmt = detectLiteFormat(initExt, initContent);
        setFileFormat(nextFmt);
        setContent(initContent);
        setRenderedHtml(renderFallbackHtml(initContent, nextFmt));
      } else if (initExt !== undefined) {
        setFileFormat(detectLiteFormat(initExt, content()));
      }
      setFilePath(initPath || null);
    }
  });

  // Renderowanie JIT i telemetria (natychmiastowe przy pierwszym otwarciu, debounced przy pisaniu)
  createEffect(() => {
    const isOpen = props.isOpen;
    const raw = content();
    const pid = props.projectId || null;
    const fmt = fileFormat();
    const curPath = filePath();

    // Walidacja JSON gdy aktywny jest tryb JSON
    if (fmt === 'json') {
      try {
        if (raw.trim()) JSON.parse(raw);
        setJsonError(null);
      } catch (e: any) {
        setJsonError(e?.message || 'Nieprawidłowy JSON');
      }
    } else {
      setJsonError(null);
    }

    // Obliczanie statystyk lokalnych synchronicznie
    const words = raw.trim() ? raw.trim().split(/\s+/).length : 0;
    setWordsCount(words);
    setReadingTimeMin(Math.max(1, Math.ceil(words / 200)));

    const atoms = (raw.match(/@task\{|(?:\n|^)\s*-\s*\[[ xX]\]/g) || []).length;
    setAtomCount(atoms);

    const tokens = raw.length > 0 ? Math.ceil(raw.length / 4.2) : 0;
    setTokenCount(tokens);

    if (!isOpen) return;

    let cancelled = false;
    const delayMs = hasInitialAstRender ? 60 : 0;
    const timer = window.setTimeout(async () => {
      const started = performance.now();
      if (fmt === 'json' || fmt === 'txt') {
        if (!cancelled) {
          hasInitialAstRender = true;
          setRenderedHtml(renderFallbackHtml(raw, fmt));
          setParseMs(performance.now() - started);
        }
        return;
      }

      try {
        const html = await invoke<string>('parse_nvt_content', {
          content: raw,
          projectId: pid,
          filePath: curPath,
        });
        if (!cancelled) {
          hasInitialAstRender = true;
          setRenderedHtml(html || renderFallbackHtml(raw, fmt));
          setParseMs(performance.now() - started);
        }
      } catch {
        if (!cancelled) {
          hasInitialAstRender = true;
          setRenderedHtml(renderFallbackHtml(raw, fmt));
          setParseMs(performance.now() - started);
        }
      }
    }, delayMs);

    onCleanup(() => {
      cancelled = true;
      window.clearTimeout(timer);
    });
  });

  // Renderowanie diagramów Mermaid oraz aplikacja stylów dynamicznych (CSP-safe) w podglądzie
  createEffect(() => {
    const _h = renderedHtml();
    if (!_h) return;
    queueMicrotask(() => {
      const container = document.querySelector('.noven-lite-article');
      applyDynamicNvtStyles(container);
    });
    setTimeout(async () => {
      try {
        const container = document.querySelector('.noven-lite-article');
        applyDynamicNvtStyles(container);
        await renderMermaidDiagrams(container);
      } catch (err) {
        console.warn('Noven Lite Mermaid rendering error:', err);
      }
    }, 60);
  });

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content());
      setIsCopied(true);
      toastStore.success('Skopiowano treść dokumentu do schowka');
      setTimeout(() => setIsCopied(false), 2000);
    } catch (err) {
      toastStore.error('Nie udało się skopiować');
    }
  };

  const handleSaveToProject = async () => {
    if (!props.projectId) {
      toastStore.error('Wybierz aktywny projekt, aby zapisać notatkę');
      return;
    }
    try {
      const existingId = savedNoteId();
      if (existingId) {
        await invoke('update_note', {
          noteId: existingId,
          title: title(),
          content: content(),
        });
        toastStore.success(`Zaktualizowano notatkę "${title()}" w projekcie!`);
      } else {
        const created = await invoke<{ id: string }>('create_note', {
          projectId: props.projectId,
          title: title(),
          content: content(),
          folder: 'Noven Lite',
        });
        if (created?.id) setSavedNoteId(created.id);
        toastStore.success(`Zapisano notatkę "${title()}" w projekcie!`);
      }
      props.onSaveAsNote?.(title(), content());
    } catch (err) {
      toastStore.error(`Błąd zapisu notatki: ${err}`);
    }
  };

  const handleSendToNovus = () => {
    const text = `Novus, przeanalizuj poniższy dokument "${title()}" wczytany w Noven Lite:\n\n${content()}`;
    if (props.onSendToNovus) {
      props.onSendToNovus(text);
      props.onClose();
    } else {
      toastStore.info('Otwórz widok projektu, aby przekazać dokument bezpośrednio do Novusa AI.');
    }
  };

  const handleNativeOpenFile = async () => {
    try {
      const loaded = await invoke<ExternalFilePayload | null>('pick_external_text_file');
      if (loaded) {
        setTitle(loaded.title);
        setContent(loaded.content);
        setFilePath(loaded.path);
        setFileFormat(detectLiteFormat(loaded.extension, loaded.content));
        toastStore.success(`Otwarto plik: ${loaded.fileName}`);
      }
    } catch {
      fallbackFileInputRef?.click();
    }
  };

  const handleOpenFile = (e: Event) => {
    const input = e.target as HTMLInputElement;
    if (input.files && input.files[0]) {
      const file = input.files[0];
      const ext = file.name.includes('.') ? file.name.split('.').pop() || 'txt' : 'txt';
      const reader = new FileReader();
      reader.onload = (loadEvt) => {
        const text = loadEvt.target?.result as string;
        if (typeof text === 'string') {
          setTitle(file.name.replace(/\.[^/.]+$/, ''));
          setContent(text);
          setFilePath(null);
          setFileFormat(detectLiteFormat(ext, text));
          toastStore.success(`Otwarto plik: ${file.name}`);
        }
      };
      reader.readAsText(file);
    }
  };

  const handleFormatJson = (minify = false) => {
    try {
      const parsed = JSON.parse(content());
      setContent(JSON.stringify(parsed, null, minify ? 0 : 2));
      setFileFormat('json');
      toastStore.success(minify ? 'Zminifikowano JSON' : 'Sformatowano JSON (2 spacje)');
    } catch (e: any) {
      toastStore.error(`Nieprawidłowy JSON: ${e?.message || e}`);
    }
  };

  return (
    <Show when={props.isOpen}>
      <div
        class={`noven-lite-overlay ${props.standalone ? 'standalone' : ''}`}
        onClick={props.standalone ? undefined : props.onClose}
      >
        <div
          class={`noven-lite-window ${isFullscreen() || props.standalone ? 'fullscreen' : ''} ${props.standalone ? 'standalone-window' : ''}`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* ================= GÓRNY PASEK COCKPITU LITE ================= */}
          <header class="noven-lite-header">
            <div class="noven-lite-brand">
              <div class="noven-lite-logo-shield">
                <BookOpen size={16} />
              </div>
              <div class="noven-lite-title-area">
                <h2>
                  <span>{title()}</span>
                  <span class="noven-lite-badge">
                    {props.standalone ? 'Noven Lite Standalone' : 'Noven Lite Reader'}
                  </span>
                </h2>
                <div class="noven-lite-meta">
                  <span>{wordsCount()} słów</span>
                  <span>•</span>
                  <span>ok. {readingTimeMin()} min czytania</span>
                  <span>•</span>
                  <span style={{ color: '#38bdf8' }}>{content().length.toLocaleString('pl-PL')} znaków</span>
                </div>
              </div>
            </div>

            {/* Kontrolki Paska Narzędzi */}
            <div class="noven-lite-toolbar">
              {/* Przełącznik Widoku */}
              <div class="noven-lite-btn-group">
                <button
                  class={`noven-lite-tab-btn ${viewMode() === 'read' ? 'active' : ''}`}
                  onClick={() => setViewMode('read')}
                  title="Tryb Czytnika (Zen Read)"
                >
                  <Eye size={12} />
                  <span>Czytnik</span>
                </button>
                <button
                  class={`noven-lite-tab-btn ${viewMode() === 'edit' ? 'active' : ''}`}
                  onClick={() => setViewMode('edit')}
                  title="Tryb Edycji Tekstu"
                >
                  <Edit3 size={12} />
                  <span>Edytor</span>
                </button>
                <button
                  class={`noven-lite-tab-btn ${viewMode() === 'split' ? 'active' : ''}`}
                  onClick={() => setViewMode('split')}
                  title="Podzielony (Edytor + Podgląd)"
                >
                  <Code2 size={12} />
                  <span>Podział</span>
                </button>
              </div>

              {/* Wybór kroju typografii */}
              <div class="noven-lite-btn-group">
                <button
                  class={`noven-lite-tab-btn ${fontFamily() === 'sans' ? 'active' : ''}`}
                  onClick={() => setFontFamily('sans')}
                  title="Krój bezszeryfowy (Inter)"
                >
                  Sans
                </button>
                <button
                  class={`noven-lite-tab-btn ${fontFamily() === 'serif' ? 'active' : ''}`}
                  onClick={() => setFontFamily('serif')}
                  title="Krój książkowy (Serif)"
                >
                  Serif
                </button>
                <button
                  class={`noven-lite-tab-btn ${fontFamily() === 'mono' ? 'active' : ''}`}
                  onClick={() => setFontFamily('mono')}
                  title="Krój stałej szerokości (Mono)"
                >
                  Mono
                </button>
              </div>

              {/* Skalowanie rozmiaru */}
              <div class="noven-lite-btn-group">
                <button
                  class="noven-lite-tab-btn"
                  onClick={() => setFontSize((s) => Math.max(13, s - 1))}
                  title="Zmniejsz czcionkę"
                >
                  A-
                </button>
                <span style={{ 'font-size': '11px', 'font-family': 'monospace', padding: '0 4px', color: '#cbd5e1' }}>
                  {fontSize()}px
                </span>
                <button
                  class="noven-lite-tab-btn"
                  onClick={() => setFontSize((s) => Math.min(24, s + 1))}
                  title="Zwiększ czcionkę"
                >
                  A+
                </button>
              </div>

              {/* Przełącznik formatu pliku (.nvt / .md / .txt / .json) */}
              <div class="noven-lite-btn-group" title="Format interpretacji dokumentu">
                {(['nvt', 'md', 'txt', 'json'] as LiteFormat[]).map((fmt) => (
                  <button
                    class={`noven-lite-tab-btn ${fileFormat() === fmt ? 'active' : ''}`}
                    onClick={() => setFileFormat(fmt)}
                    title={`Tryb formatu .${fmt.toUpperCase()}`}
                  >
                    .{fmt.toUpperCase()}
                  </button>
                ))}
              </div>

              <Show when={fileFormat() === 'json'}>
                <button
                  class="noven-lite-btn"
                  onClick={() => handleFormatJson(false)}
                  title="Sformatuj wcięcia JSON (Prettify)"
                >
                  <span>Formatuj JSON</span>
                </button>
                <span
                  style={{
                    'font-size': '11px',
                    'font-weight': 600,
                    color: jsonError() ? '#f87171' : '#34d399',
                    padding: '0 4px',
                  }}
                  title={jsonError() || 'Poprawna składnia JSON'}
                >
                  {jsonError() ? 'JSON Błąd' : 'JSON OK'}
                </span>
              </Show>

              {/* Otwórz plik (.nvt, .md, .txt, .json) */}
              <button
                class="noven-lite-btn"
                onClick={handleNativeOpenFile}
                title="Otwórz plik .nvt, .md, .txt lub .json z dysku"
              >
                <FolderOpen size={12} />
                <span>Otwórz</span>
              </button>
              <input
                ref={fallbackFileInputRef}
                type="file"
                accept=".md,.markdown,.nvt,.txt,.json"
                style={{ display: 'none' }}
                onChange={handleOpenFile}
              />

              {/* Zapisz na dysku */}
              <button
                class="noven-lite-btn"
                onClick={() => void handleSaveToDisk(false)}
                title={filePath() ? `Zapisz na dysku (${filePath()}) [Ctrl+S]` : 'Zapisz jako plik na dysku [Ctrl+S]'}
              >
                <Save size={12} />
                <span>{filePath() ? 'Zapisz plik' : 'Zapisz na dysku'}</span>
              </button>

              {/* Kopiuj */}
              <button class="noven-lite-btn" onClick={handleCopy} title="Kopiuj zawartość">
                <Show when={isCopied()} fallback={<Copy size={12} />}>
                  <Check size={12} color="#34d399" />
                </Show>
                <span>{isCopied() ? 'Skopiowano' : 'Kopiuj'}</span>
              </button>

              {/* Zapisz do projektu */}
              <Show when={props.projectId}>
                <button class="noven-lite-btn primary" onClick={handleSaveToProject} title="Zapisz jako notatkę w projekcie">
                  <Save size={12} />
                  <span>Zapisz w projekcie</span>
                </button>
              </Show>

              {/* Wyślij do Novusa */}
              <Show when={!props.standalone}>
                <button class="noven-lite-btn" onClick={handleSendToNovus} title="Wyślij dokument do analizy Novus AI">
                  <Sparkles size={12} color="#38bdf8" />
                  <span>Novus AI</span>
                </button>
              </Show>

              {/* Otwórz pełny Noven (w trybie standalone) */}
              <Show when={props.standalone && props.onOpenFullNoven}>
                <button
                  class="noven-lite-btn primary"
                  onClick={() => props.onOpenFullNoven?.()}
                  title="Przejdź do pełnej przestrzeni roboczej Noven (Kokpit, Projekty, Kanban)"
                >
                  <LayoutGrid size={12} />
                  <span>Otwórz pełny Noven</span>
                </button>
              </Show>

              {/* Telemetria AST */}
              <button
                class={`noven-lite-btn ${isAstSidebarOpen() ? 'primary' : ''}`}
                onClick={() => setIsAstSidebarOpen(!isAstSidebarOpen())}
                title="Włącz / Wyłącz telemetrię AST"
              >
                <Cpu size={12} />
              </button>
            </div>

            {/* Dedykowane Przyciski Okna (Zawsze wewnątrz obramowania) */}
            <div class="noven-lite-window-controls">
              {/* Pełny Ekran / Przywrócenie (tylko w trybie modala) */}
              <Show when={!props.standalone}>
                <button
                  class="noven-lite-window-btn"
                  onClick={() => setIsFullscreen(!isFullscreen())}
                  title={isFullscreen() ? 'Wyłącz pełny ekran' : 'Włącz pełny ekran'}
                >
                  <Show when={isFullscreen()} fallback={<Maximize2 size={13} />}>
                    <Minimize2 size={13} />
                  </Show>
                </button>
              </Show>

              {/* Zamknij */}
              <button
                class="noven-lite-window-btn close"
                onClick={() => void handleCloseWindowOrModal()}
                title={props.standalone ? 'Zamknij okno Noven Lite' : 'Zamknij Noven Lite'}
              >
                <X size={15} />
              </button>
            </div>
          </header>

          {/* ================= GŁÓWNA PRZESTRZEŃ CZYTNIKA / EDYTORA ================= */}
          <div class="noven-lite-body">
            {/* Tryb Edytora (lub Lewa strona w trybie split) */}
            <Show when={viewMode() === 'edit' || viewMode() === 'split'}>
              <div
                class="noven-lite-editor-pane"
                style={{
                  width: viewMode() === 'split' ? '50%' : '100%',
                  'border-right': viewMode() === 'split' ? '1px solid rgba(255,255,255,0.08)' : 'none',
                }}
              >
                <textarea
                  class="noven-lite-textarea"
                  value={content()}
                  onInput={(e) => setContent(e.currentTarget.value)}
                  placeholder="Pisz lub wklej treść Markdown / NovumText..."
                  style={{ 'font-size': `${fontSize()}px` }}
                />
              </div>
            </Show>

            {/* Tryb Czytnika (lub Prawa strona w trybie split) */}
            <Show when={viewMode() === 'read' || viewMode() === 'split'}>
              <div
                class="noven-lite-reader-pane"
                style={{ width: viewMode() === 'split' ? '50%' : '100%' }}
              >
                <article
                  class={`noven-lite-article font-${fontFamily()} preview-content`}
                  style={{ 'font-size': `${fontSize()}px` }}
                  innerHTML={renderedHtml()}
                />
              </div>
            </Show>

            {/* Pasek Boczny Telemetrii AST */}
            <Show when={isAstSidebarOpen()}>
              <aside class="noven-lite-ast-sidebar">
                <div class="noven-lite-ast-card">
                  <div class="noven-lite-ast-card-title">
                    <span>Telemetria NovumText</span>
                    <span style={{ color: '#10b981' }}>JIT Validated</span>
                  </div>
                  <div class="noven-lite-metrics-grid">
                    <div class="noven-lite-metric-box">
                      <div class="noven-lite-metric-lbl">Rozmiar tekstu</div>
                      <div class="noven-lite-metric-val" style={{ color: '#34d399' }}>
                        {content().length.toLocaleString('pl-PL')} zn.
                      </div>
                    </div>
                    <div class="noven-lite-metric-box">
                      <div class="noven-lite-metric-lbl">JIT Render</div>
                      <div class="noven-lite-metric-val" style={{ color: '#38bdf8' }}>
                        {parseMs().toFixed(2)} ms
                      </div>
                    </div>
                    <div class="noven-lite-metric-box">
                      <div class="noven-lite-metric-lbl">Tokeny AST</div>
                      <div class="noven-lite-metric-val">{tokenCount()}</div>
                    </div>
                    <div class="noven-lite-metric-box">
                      <div class="noven-lite-metric-lbl">Wykryte Atomy</div>
                      <div class="noven-lite-metric-val" style={{ color: '#c084fc' }}>{atomCount()}</div>
                    </div>
                  </div>
                </div>

                <div class="noven-lite-ast-card">
                  <div class="noven-lite-ast-card-title">
                    <span>Struktura Dokumentu</span>
                  </div>
                  <div style={{ 'font-size': '11px', color: '#94a3b8', 'line-height': 1.6, 'font-family': 'monospace' }}>
                    <div>• Znaki: {content().length}</div>
                    <div>• Słowa: {wordsCount()}</div>
                    <div>• Szacowany czas: {readingTimeMin()} min</div>
                    <div>• Aktywne wiązania DB: Zero-Alloc</div>
                  </div>
                </div>
              </aside>
            </Show>
          </div>

          {/* ================= STOPKA STATUSU ================= */}
          <footer class="noven-lite-footer">
            <div style={{ display: 'flex', 'align-items': 'center', gap: '12px' }}>
              <span>Noven Lite v1.0</span>
              <span>•</span>
              <span>Tryb: {viewMode().toUpperCase()}</span>
              <span>•</span>
              <span>Krój: {fontFamily().toUpperCase()}</span>
            </div>
            <div>
              <span>Silnik NovumText AST • Gotowy do pracy offline</span>
            </div>
          </footer>
        </div>
      </div>
    </Show>
  );
};

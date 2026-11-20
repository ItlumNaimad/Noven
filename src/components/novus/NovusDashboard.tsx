import { type Component, createSignal, createEffect, createMemo, For, Show, onMount } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import {
  Bot,
  User,
  Triangle,
  Atom,
  Flame,
  Gem,
  Rocket,
  Send,
  Loader2,
  FolderKanban,
  FileText,
  AlertCircle,
  AlertTriangle,
  Target,
  CheckCircle2,
  Clock,
  Plus,
  Sparkles,
  ChevronDown,
  ExternalLink,
  Upload,
  Folder,
  FolderOpen,
  ArrowRight,
  BookOpen,
  Layers,
  Paperclip,
  FileUp,
  X,
  History,
  MessageSquarePlus,
  Copy,
  FilePlus2,
  BookmarkPlus,
  Pencil,
  Trash2,
  Cpu,
  Check,
} from 'lucide-solid';
import type { Project, Note } from '../../types/kanban';
import type { AppSettings } from '../../types/settings';
import { toastStore } from '../../services/toastStore';
import { confirmAction } from '../../stores/confirmStore';
import { NovenLiteModal } from '../novenlite/NovenLiteModal';
import { NovusApplyModal } from './NovusApplyModal';
import { normalizeMarkdownForNvt, shouldParseAsNvt } from '../../utils/nvtHelpers';
import {
  novusMessages,
  novusConversations,
  activeConversationId,
  addNovusMessage,
  isNovusLoading,
  setIsNovusLoading,
  isHistoryLoading,
  lastContextStats,
  setLastContextStats,
  loadNovusConversations,
  selectNovusConversation,
  startNewNovusThread,
  renameNovusThread,
  deleteNovusThread,
  type NovusChatMessage,
  type NovusResponse,
  type NovusSuggestedTask,
} from '../../stores/novusChatStore';
import '../../styles/novus.css';

interface NovusDashboardProps {
  projectId?: string;
  projects?: Project[];
  onOpenNote?: (noteId: string, projectId?: string) => void;
  onCreateProject?: () => void;
  onSelectProject?: (projectId: string) => void;
}

export type SpectrumMode = 'pryzmat' | 'atomy' | 'iskra' | 'krystalizacja' | 'katalizator' | 'all';

interface SpectrumConfig {
  id: SpectrumMode;
  label: string;
  badge: string;
  color: string;
  icon: Component<{ size?: number; color?: string; class?: string }>;
  query: string;
  bannerTitle: string;
}

const NovusBubbleContent: Component<{ content: string; projectId?: string }> = (props) => {
  const [renderedHtml, setRenderedHtml] = createSignal<string>('');

  createEffect(() => {
    const raw = props.content;
    if (!raw) {
      setRenderedHtml('');
      return;
    }

    if (shouldParseAsNvt(raw)) {
      const normalized = normalizeMarkdownForNvt(raw);
      const pid = props.projectId === 'all' ? undefined : props.projectId;
      invoke<string>('parse_nvt_content', { content: normalized, projectId: pid })
        .then((html) => setRenderedHtml(html))
        .catch(() => setRenderedHtml(''));
    } else {
      setRenderedHtml('');
    }
  });

  return (
    <Show
      when={renderedHtml()}
      fallback={<div style={{ 'white-space': 'pre-wrap', 'line-height': '1.65' }}>{props.content}</div>}
    >
      <div class="novus-msg-nvt-content" innerHTML={renderedHtml()} />
    </Show>
  );
};

export const NovusDashboard: Component<NovusDashboardProps> = (props) => {
  const [selectedProjectId, setSelectedProjectId] = createSignal<string>(props.projectId || 'all');

  createEffect(() => {
    setSelectedProjectId(props.projectId || 'all');
  });
  const [inputText, setInputText] = createSignal('');
  const [activeSpectrum, setActiveSpectrum] = createSignal<SpectrumMode>('all');
  const isGemActive = () => activeSpectrum() !== 'all';
  const [isSidebarOpen, setIsSidebarOpen] = createSignal(true);
  const [isHistoryOpen, setIsHistoryOpen] = createSignal(true);
  const [activeVaultFolder, setActiveVaultFolder] = createSignal<string>('Główne (Bez folderu)');
  const [vaultNotes, setVaultNotes] = createSignal<Note[]>([]);
  const [aiEngineLabel, setAiEngineLabel] = createSignal<string>('Ładowanie konfiguracji...');
  const [aiEnabledFlag, setAiEnabledFlag] = createSignal<boolean>(true);
  const [editingConvId, setEditingConvId] = createSignal<string | null>(null);
  const [editingConvTitle, setEditingConvTitle] = createSignal<string>('');
  const [droppedPdfName, setDroppedPdfName] = createSignal<string | null>(null);
  const [extractedPdfText, setExtractedPdfText] = createSignal<string | null>(null);
  const [pdfWordCount, setPdfWordCount] = createSignal<number>(0);
  const [isExtractingPdf, setIsExtractingPdf] = createSignal<boolean>(false);
  const [isNovenLiteOpen, setIsNovenLiteOpen] = createSignal<boolean>(false);

  // Modal Wdrażania Atomów i Krystalizacji .NVT
  const [isApplyModalOpen, setIsApplyModalOpen] = createSignal(false);
  const [applyModalMode, setApplyModalMode] = createSignal<'tasks' | 'note'>('tasks');
  const [applyNoteWriteMode, setApplyNoteWriteMode] = createSignal<'new' | 'append'>('new');
  const [applyTasks, setApplyTasks] = createSignal<NovusSuggestedTask[]>([]);
  const [applyNoteContent, setApplyNoteContent] = createSignal<string>('');
  const [applyNoteTitle, setApplyNoteTitle] = createSignal<string>('');

  const spectrumOptions: SpectrumConfig[] = [
    {
      id: 'pryzmat',
      label: 'Pryzmat',
      badge: 'Velocity & Health',
      color: '#f8fafc',
      icon: Triangle,
      query: 'Pryzmat: Pokaż pełne spektrum postępów, zaległości, tempo i stan zdrowia projektów',
      bannerTitle: 'PRYZMAT SPECTRUM (Macierz Zdrowia, Prędkość Zespołu & Analiza Stochastyczna)',
    },
    {
      id: 'atomy',
      label: 'Atomy',
      badge: 'Kanban & Tasks',
      color: '#93c5fd',
      icon: Atom,
      query: 'Atomy: Przeszukaj bazę wiedzy i notatek, aby znaleźć gotowe Atomy rozwiązań i fixy na obecne blokery',
      bannerTitle: 'ATOMY SPECTRUM (Mikroarchitektura Zadań & Tablica Kanban 2.0)',
    },
    {
      id: 'iskra',
      label: 'Iskra',
      badge: 'Sprint & Focus',
      color: '#fbbf24',
      icon: Flame,
      query: 'Iskra: Jak wygląda postęp bieżącego sprintu, skupienie i kluczowe cele?',
      bannerTitle: 'ISKRA SPECTRUM (Centrum Dowodzenia Sprintem & Focus HUD Pomodoro)',
    },
    {
      id: 'krystalizacja',
      label: 'Krystalizacja',
      badge: '.NVT Studio',
      color: '#38bdf8',
      icon: Gem,
      query: 'Krystalizacja: Skrystalizuj złożone pomysły i notatki w prostą, konkretną strukturę atomów zadań i dokumentów .nvt',
      bannerTitle: 'KRYSTALIZACJA SPECTRUM (Aktywne Dokumenty NovumText .nvt & Baza Wiedzy)',
    },
    {
      id: 'katalizator',
      label: 'Katalizator',
      badge: 'Ingest & Kickoff',
      color: '#34d399',
      icon: Rocket,
      query: 'Katalizator: Zaproponuj architekturę i szkielet nowego projektu lub przeanalizuj zaimportowane dokumenty',
      bannerTitle: 'KATALIZATOR SPECTRUM (Ekstrakcja PDF, Automatyzacja & Inicjacja Projektów)',
    },
  ];

  const currentSpectrumConfig = () =>
    spectrumOptions.find((s) => s.id === activeSpectrum()) || spectrumOptions[3];

  const refreshVaultNotes = async () => {
    try {
      const pid = selectedProjectId();
      const notes =
        pid && pid !== 'all'
          ? await invoke<Note[]>('list_notes', { projectId: pid })
          : await invoke<Note[]>('list_all_notes', { limit: 60 });
      setVaultNotes(notes || []);
    } catch (err) {
      console.warn('Nie udało się załadować notatek Vault:', err);
      setVaultNotes([]);
    }
  };

  const vaultFolders = createMemo(() => {
    const groups = new Map<string, Note[]>();
    for (const note of vaultNotes()) {
      const folder = note.folder?.trim() || 'Główne (Bez folderu)';
      const bucket = groups.get(folder) || [];
      bucket.push(note);
      groups.set(folder, bucket);
    }
    return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  });

  createEffect(() => {
    selectedProjectId();
    refreshVaultNotes();
  });

  const runAnalysis = async (queryText: string) => {
    if (!queryText.trim() || isNovusLoading()) return;

    const mode = activeSpectrum();
    const userMsg: NovusChatMessage = {
      id: `usr-${Date.now()}`,
      role: 'user',
      content: queryText,
      spectrum_mode: mode,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    addNovusMessage(userMsg);
    setInputText('');
    setIsNovusLoading(true);

    try {
      const pid = selectedProjectId() === 'all' ? null : selectedProjectId();
      const res = await invoke<NovusResponse>('ai_novus_analyze', {
        query: queryText,
        projectId: pid,
        conversationId: activeConversationId(),
        spectrumMode: mode,
        persist: true,
      });

      const assistantMsg: NovusChatMessage = {
        id: `ast-${Date.now()}`,
        role: 'assistant',
        content: res.message,
        problems: res.identified_problems,
        nuts: res.related_notes,
        tasks: res.related_tasks,
        suggested_tasks: res.suggested_tasks,
        model_used: res.model_used,
        llm_error: res.llm_error,
        spectrum_mode: mode,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      addNovusMessage(assistantMsg);
      if (res.context_stats) {
        setLastContextStats(res.context_stats);
      }
      if (res.conversation_id) {
        // Zsynchronizuj ID wątku oraz listę historii konwersacji z SQLite
        await loadNovusConversations(pid || undefined, true);
        if (activeConversationId() !== res.conversation_id) {
          await selectNovusConversation(res.conversation_id);
        }
      }
    } catch (err) {
      console.error('Błąd analizy Novus:', err);
      const errMsg: NovusChatMessage = {
        id: `err-${Date.now()}`,
        role: 'assistant',
        content: `Wystąpił błąd podczas analizy: ${err}`,
        llm_error: String(err),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      addNovusMessage(errMsg);
      toastStore.error(`Błąd analizy Novus: ${err}`);
    } finally {
      setIsNovusLoading(false);
    }
  };

  const handleOpenDeployModal = (tasks?: NovusSuggestedTask[]) => {
    setApplyModalMode('tasks');
    setApplyTasks(tasks || []);
    setIsApplyModalOpen(true);
  };

  const handleOpenSaveNoteModal = (
    content: string,
    title?: string,
    writeMode: 'new' | 'append' = 'new'
  ) => {
    setApplyModalMode('note');
    setApplyNoteWriteMode(writeMode);
    setApplyNoteContent(content);
    setApplyNoteTitle(
      title || `Notatka Novus — ${new Date().toLocaleDateString('pl-PL')}`
    );
    setIsApplyModalOpen(true);
  };

  const handleSaveConversationToNote = () => {
    const msgs = novusMessages();
    if (msgs.length === 0) {
      toastStore.info('Brak wiadomości w bieżącej rozmowie do zapisania');
      return;
    }
    const activeConv = novusConversations().find((c) => c.id === activeConversationId());
    const heading = activeConv?.title || 'Rozmowa z Novus AI';
    const body = msgs
      .map((m) => {
        const who = m.role === 'user' ? 'Użytkownik' : `Novus AI${m.model_used ? ` (${m.model_used})` : ''}`;
        return `## ${who} (${m.timestamp})\n\n${m.content.trim()}`;
      })
      .join('\n\n---\n\n');
    handleOpenSaveNoteModal(`# ${heading}\n\n${body}`, heading, 'new');
  };

  const handleCopyMessage = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toastStore.success('Skopiowano treść odpowiedzi do schowka');
    } catch {
      toastStore.error('Nie udało się skopiować do schowka');
    }
  };

  const handleRenameConversationSubmit = async (convId: string) => {
    const nextTitle = editingConvTitle().trim();
    setEditingConvId(null);
    if (!nextTitle) return;
    try {
      await renameNovusThread(convId, nextTitle);
      toastStore.success('Zmieniono tytuł rozmowy');
    } catch (err) {
      toastStore.error(`Błąd zmiany nazwy: ${err}`);
    }
  };

  const handleDeleteConversation = async (convId: string, title: string) => {
    const ok = await confirmAction({
      title: 'Usuń rozmowę Novus',
      message: `Czy na pewno chcesz usunąć wątek "${title}" wraz z całą jego historią?`,
      confirmLabel: 'Usuń wątek',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteNovusThread(convId);
      toastStore.success('Usunięto wątek rozmowy');
    } catch (err) {
      toastStore.error(`Nie udało się usunąć wątku: ${err}`);
    }
  };

  const handleSelectSpectrum = (sp: SpectrumConfig) => {
    if (activeSpectrum() === sp.id) {
      setActiveSpectrum('all');
    } else {
      setActiveSpectrum(sp.id);
    }
  };

  const handleFormSubmit = (e?: Event) => {
    if (e) e.preventDefault();
    if (isNovusLoading()) return;

    const currentText = inputText().trim();
    if (currentText) {
      runAnalysis(currentText);
    } else if (isGemActive()) {
      runAnalysis(currentSpectrumConfig().query);
    }
  };

  const handlePdfUpload = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    if (input.files && input.files[0]) {
      const file = input.files[0];
      setDroppedPdfName(file.name);
      setIsExtractingPdf(true);
      try {
        const buffer = await file.arrayBuffer();
        const bytes = Array.from(new Uint8Array(buffer));
        const res = await invoke<{ file_name: string; text: string; word_count: number; char_count: number }>(
          'extract_pdf_from_bytes',
          { bytes, fileName: file.name }
        );
        setExtractedPdfText(res.text);
        setPdfWordCount(res.word_count);
        toastStore.success(`Wyekstrahowano tekst z PDF (${res.word_count} słów): ${file.name}`);
      } catch (err) {
        console.error('Błąd ekstrakcji PDF:', err);
        toastStore.error(`Błąd ekstrakcji PDF: ${err}`);
      } finally {
        setIsExtractingPdf(false);
      }
    }
  };

  const handlePickPdfFromDisk = async () => {
    try {
      const filePath = await invoke<string | null>('pick_pdf_file');
      if (filePath) {
        setIsExtractingPdf(true);
        const res = await invoke<{ file_name: string; text: string; word_count: number; char_count: number }>(
          'extract_pdf_from_path',
          { path: filePath }
        );
        setDroppedPdfName(res.file_name);
        setExtractedPdfText(res.text);
        setPdfWordCount(res.word_count);
        toastStore.success(`Wyekstrahowano tekst z PDF (${res.word_count} słów): ${res.file_name}`);
      }
    } catch (err) {
      toastStore.error(`Błąd wyboru PDF: ${err}`);
    } finally {
      setIsExtractingPdf(false);
    }
  };

  const handleConvertPdf = async () => {
    const pdfName = droppedPdfName() || 'dokument.pdf';
    const text = extractedPdfText() || 'Brak wyekstrahowanego tekstu dokumentu.';
    const effectiveProjectId = selectedProjectId() !== 'all' ? selectedProjectId() : (props.projects && props.projects[0] ? props.projects[0].id : '');

    if (!effectiveProjectId) {
      toastStore.error('Wybierz projekt z listy powyżej, aby zapisać notatkę');
      return;
    }

    try {
      await invoke('convert_pdf_to_nvt_note', {
        projectId: effectiveProjectId,
        fileName: pdfName,
        text,
        folder: 'PDF Dokumenty'
      });
      toastStore.success(`Utworzono notatkę NovumText z pliku "${pdfName}" w folderze "PDF Dokumenty"!`);
      refreshVaultNotes();
      runAnalysis(
        `Novus, przeanalizuj wyekstrahowany dokument "${pdfName}":\n\n${text.slice(0, 3000)}\n\nWyodrębnij kluczowe ograniczenia i przekształć je bezpośrednio w notatkę NovumText (.nvt) z blokami note{} oraz zaplanuj atomy zadań dla bieżącego sprintu.`
      );
    } catch (err) {
      toastStore.error(`Błąd konwersji PDF do notatki: ${err}`);
    }
  };

  const handleLaunchNovenLite = () => {
    setIsNovenLiteOpen(true);
  };

  onMount(async () => {
    try {
      const cfg = await invoke<AppSettings>('get_app_settings');
      setAiEnabledFlag(Boolean(cfg.ai?.enabled));
      if (cfg.ai?.enabled) {
        setAiEngineLabel(`${cfg.ai.provider || 'ollama'} • ${cfg.ai.model || 'domyślny'}`);
      } else {
        setAiEngineLabel('Tryb Heurystyczny (LLM wyłączony)');
      }
    } catch {
      setAiEngineLabel('LLM (sprawdź Ustawienia → AI)');
    }

    const pid = selectedProjectId() === 'all' ? undefined : selectedProjectId();
    const list = await loadNovusConversations(pid, true);
    if (novusMessages().length === 0 && list.length > 0 && !activeConversationId()) {
      await selectNovusConversation(list[0].id);
    }
  });

  return (
    <div class="novus-container">
      {/* ================= GÓRNY PASEK COCKPITU ================= */}
      <header class="novus-top-bar">
        <div class="novus-identity">
          <div class="novus-avatar-shield">
            <Bot size={22} color="#38bdf8" class="core-pulse-active" />
            <span class="novus-status-dot" />
          </div>

          <div class="novus-header-text">
            <h1>
              Novus AI
              <span class="text-slate-500 font-normal mx-1">—</span>
              <span class="novus-header-title-gradient">
                Asystent Projektowy i Bazy Wiedzy
              </span>
              <span class="novus-quantum-badge">
                {aiEnabledFlag() ? 'LLM Ready' : 'Offline Heuristic'}
              </span>
            </h1>
            <p class="novus-header-sub">
              <span>
                Zakres: <strong class="text-slate-200">
                  {selectedProjectId() === 'all'
                    ? 'Wszystkie Przestrzenie'
                    : (props.projects || []).find((p) => p.id === selectedProjectId())?.name ||
                      'Aktywny Projekt'}
                </strong>
              </span>
              <span>•</span>
              <span class="text-emerald-400">SQLite Historia Aktywna</span>
              <span>•</span>
              <span class="text-slate-400">{aiEngineLabel()}</span>
            </p>
          </div>
        </div>

        {/* Kontrolki Zakresu i Akcji */}
        <div class="novus-header-controls">
          <div class="novus-scope-wrapper">
            <span class="novus-scope-icon-left">
              <FolderKanban size={13} />
            </span>
            <select
              class="novus-scope-select"
              value={selectedProjectId()}
              onChange={(e) => setSelectedProjectId(e.currentTarget.value)}
              title="Wybierz przestrzeń projektową Novusa"
            >
              <option value="all">Wszystkie projekty</option>
              <For each={props.projects || []}>
                {(p) => <option value={p.id}>{p.name}</option>}
              </For>
            </select>
            <span class="novus-scope-chevron">
              <ChevronDown size={13} />
            </span>
          </div>

          <button
            type="button"
            class={`novus-ctrl-btn toggle ${isHistoryOpen() ? 'active' : ''}`}
            onClick={() => setIsHistoryOpen(!isHistoryOpen())}
            title="Pokaż / ukryj panel zapisanych rozmów"
          >
            <History size={12} />
            <span>Historia ({novusConversations().length})</span>
          </button>

          <button
            type="button"
            class="novus-ctrl-btn reset"
            onClick={() => {
              startNewNovusThread();
              toastStore.info('Rozpoczęto nowy wątek rozmowy');
            }}
            title="Rozpocznij nową, czystą rozmowę (poprzednia pozostaje w historii)"
          >
            <MessageSquarePlus size={12} />
            <span>Nowy czat</span>
          </button>

          <Show when={novusMessages().length > 0}>
            <button
              type="button"
              class="novus-ctrl-btn"
              onClick={handleSaveConversationToNote}
              title="Zapisz całą bieżącą rozmowę jako nową notatkę .nvt"
            >
              <FilePlus2 size={12} color="#38bdf8" />
              <span>Zapisz wątek .nvt</span>
            </button>
          </Show>

          <Show when={props.onCreateProject}>
            <button
              type="button"
              class="novus-ctrl-btn primary"
              onClick={props.onCreateProject}
              title="Utwórz nowy projekt"
            >
              <Plus size={13} />
              <span>Nowy Projekt</span>
            </button>
          </Show>

          <button
            type="button"
            class={`novus-ctrl-btn toggle ${isSidebarOpen() ? 'active' : ''}`}
            onClick={() => setIsSidebarOpen(!isSidebarOpen())}
            title={isSidebarOpen() ? 'Zwiń panel operacyjny' : 'Rozwiń panel operacyjny'}
          >
            <Layers size={13} />
            <span>Vault &amp; PDF</span>
          </button>
        </div>
      </header>

      {/* ================= 5 PRZYCISKÓW MULTI-SPECTRUM (ANIMOWANE OBRAMÓWKI) ================= */}
      <nav class="novus-spectrum-bar">
        <For each={spectrumOptions}>
          {(sp) => {
            const Icon = sp.icon;
            return (
              <button
                type="button"
                class={`spectrum-pill-btn spectrum-btn-${sp.id} ${
                  activeSpectrum() === sp.id ? 'active' : ''
                }`}
                onClick={() => handleSelectSpectrum(sp)}
                title={`Włącz tryb Gem: ${sp.label} (${sp.badge})`}
              >
                <span class="spectrum-dot" />
                <Icon size={13} />
                <span class="spectrum-label">{sp.label}</span>
                <span class="spectrum-sub-badge">{sp.badge}</span>
              </button>
            );
          }}
        </For>
      </nav>

      {/* ================= PODZIAŁ: HISTORIA (LEWY) + CZAT (ŚRODEK) + PANEL OPERACYJNY (PRAWY) ================= */}
      <div class="novus-workspace">
        <Show when={isHistoryOpen()}>
          <aside class="novus-history-sidebar">
            <div class="novus-history-header">
              <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                <History size={13} color="#38bdf8" />
                <span>Historia rozmów</span>
              </div>
              <button
                type="button"
                class="novus-history-new-btn"
                onClick={() => startNewNovusThread()}
                title="Nowa rozmowa"
              >
                <Plus size={12} />
                <span>Nowa</span>
              </button>
            </div>

            <div class="novus-history-list">
              <Show when={isHistoryLoading()}>
                <div class="novus-history-empty">
                  <Loader2 size={14} class="animate-spin" />
                  <span>Wczytywanie wątków...</span>
                </div>
              </Show>

              <Show when={!isHistoryLoading() && novusConversations().length === 0}>
                <div class="novus-history-empty">
                  <span>Brak zapisanych rozmów. Wyślij pierwszą wiadomość, aby utworzyć wątek w SQLite.</span>
                </div>
              </Show>

              <For each={novusConversations()}>
                {(conv) => (
                  <div
                    class={`novus-history-item ${
                      activeConversationId() === conv.id ? 'active' : ''
                    }`}
                    onClick={() => {
                      if (editingConvId() !== conv.id) {
                        selectNovusConversation(conv.id);
                      }
                    }}
                  >
                    <Show
                      when={editingConvId() === conv.id}
                      fallback={
                        <>
                          <div class="novus-history-item-main">
                            <div class="novus-history-item-title" title={conv.title}>
                              {conv.title}
                            </div>
                            <div class="novus-history-item-meta">
                              <span>{conv.message_count} wiad.</span>
                              <Show when={conv.project_name}>
                                <span>• {conv.project_name}</span>
                              </Show>
                            </div>
                          </div>
                          <div
                            class="novus-history-item-actions"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              class="novus-history-icon-btn"
                              title="Zmień nazwę wątku"
                              onClick={() => {
                                setEditingConvId(conv.id);
                                setEditingConvTitle(conv.title);
                              }}
                            >
                              <Pencil size={11} />
                            </button>
                            <button
                              type="button"
                              class="novus-history-icon-btn danger"
                              title="Usuń wątek"
                              onClick={() => handleDeleteConversation(conv.id, conv.title)}
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </>
                      }
                    >
                      <div
                        class="novus-history-rename-row"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          class="novus-history-rename-input"
                          value={editingConvTitle()}
                          onInput={(e) => setEditingConvTitle(e.currentTarget.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleRenameConversationSubmit(conv.id);
                            if (e.key === 'Escape') setEditingConvId(null);
                          }}
                          autofocus
                        />
                        <button
                          type="button"
                          class="novus-history-icon-btn"
                          onClick={() => handleRenameConversationSubmit(conv.id)}
                          title="Zapisz"
                        >
                          <Check size={12} />
                        </button>
                      </div>
                    </Show>
                  </div>
                )}
              </For>
            </div>
          </aside>
        </Show>

        {/* KOLUMNA CZATU I ROZUMOWANIA */}
        <div class="novus-chat-column">
          {/* Baner aktywnego spektrum */}
          <div class="novus-active-banner">
            <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
              <Sparkles size={13} />
              <span>
                TRYB SPEKTRUM: <strong>{isGemActive() ? currentSpectrumConfig().bannerTitle : 'Hub Orkiestracji Novus AI (Czat Ogólny)'}</strong>
              </span>
            </div>
            <div style={{ display: 'flex', 'align-items': 'center', gap: '12px', 'font-size': '10px' }}>
              <span>
                Kontekst: <span style={{ color: '#10b981' }}>Baza SQLite + Kalendarz</span>
              </span>
              <span>
                Silnik: <span style={{ color: aiEnabledFlag() ? '#c084fc' : '#f59e0b' }}>{aiEngineLabel()}</span>
              </span>
            </div>
          </div>

          {/* Wiadomości Czat */}
          <div class="novus-chat-feed">
            <Show when={novusMessages().length === 0 && !isNovusLoading()}>
              <div class="novus-welcome-empty">
                <div class="novus-welcome-icon">
                  <Bot size={26} color="#38bdf8" />
                </div>
                <h3>Gotowy do pracy nad Twoimi projektami</h3>
                <p>
                  Zadaj pytanie o zadania, terminy, kalendarz lub notatki <code>.nvt</code>.
                  Wszystkie wątki zapisują się automatycznie w SQLite i możesz zapisać dowolną odpowiedź do notatki.
                </p>
                <div class="novus-welcome-chips">
                  <button
                    type="button"
                    class="novus-welcome-chip"
                    onClick={() =>
                      runAnalysis(
                        'Przeanalizuj aktualne zaległości, najbliższe wydarzenia w kalendarzu oraz zaproponuj plan na dziś.'
                      )
                    }
                  >
                    <Sparkles size={13} />
                    <span>Przegląd ryzyk i plan na dziś</span>
                  </button>
                  <button
                    type="button"
                    class="novus-welcome-chip"
                    onClick={() =>
                      runAnalysis(
                        'Zaproponuj zbiór konkretnych zadań (Atomów) dla bieżącego projektu na podstawie notatek i sprintu.'
                      )
                    }
                  >
                    <Atom size={13} />
                    <span>Zaproponuj Atomy zadań</span>
                  </button>
                  <button
                    type="button"
                    class="novus-welcome-chip"
                    onClick={() =>
                      runAnalysis(
                        'Przygotuj ustrukturyzowaną notatkę NovumText (.nvt) podsumowującą aktualny status i architekturę projektu.'
                      )
                    }
                  >
                    <Gem size={13} />
                    <span>Szkic raportu NovumText (.nvt)</span>
                  </button>
                </div>
              </div>
            </Show>

            <For each={novusMessages()}>
              {(msg) => (
                <div class={`novus-msg-row ${msg.role === 'user' ? 'user' : ''}`}>
                  <Show
                    when={msg.role === 'user'}
                    fallback={
                      <div class="novus-avatar-ai">
                        <Bot size={16} class="core-pulse-active" />
                      </div>
                    }
                  >
                    <div class="novus-avatar-user">
                      <User size={15} />
                    </div>
                  </Show>

                  <div class="novus-msg-bubble">
                    <div class="novus-msg-meta">
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex-wrap': 'wrap' }}>
                        <span style={{ 'font-weight': 700, color: msg.role === 'user' ? '#c0c1ff' : '#38bdf8' }}>
                          {msg.role === 'user' ? 'Ty (Architekt Noven)' : 'Novus AI'}
                        </span>
                        <Show when={msg.role === 'assistant' && msg.model_used}>
                          <span class="novus-model-pill" title="Model, który wygenerował odpowiedź">
                            <Cpu size={10} />
                            <span>{msg.model_used}</span>
                          </span>
                        </Show>
                        <Show when={msg.spectrum_mode && msg.spectrum_mode !== 'all'}>
                          <span class="novus-spectrum-pill">{msg.spectrum_mode}</span>
                        </Show>
                      </div>
                      <span>{msg.timestamp}</span>
                    </div>

                    {/* Ostrzeżenie gdy lokalny lub zdalny LLM nie odpowiedział */}
                    <Show when={msg.role === 'assistant' && msg.llm_error}>
                      <div class="novus-llm-warning">
                        <AlertTriangle size={14} color="#fbbf24" style={{ 'flex-shrink': 0 }} />
                        <div>
                          <strong>Tryb awaryjny (brak odpowiedzi LLM):</strong>{' '}
                          <span>{msg.llm_error}</span>
                        </div>
                      </div>
                    </Show>

                    {/* Główna treść wiadomości */}
                    <NovusBubbleContent content={msg.content} projectId={selectedProjectId()} />

                    {/* Zdiagnozowane Blokery */}
                    <Show when={msg.problems && msg.problems.length > 0}>
                      <div class="novus-problems-list">
                        <div
                          style={{
                            'font-size': '12px',
                            'font-weight': 700,
                            color: '#f87171',
                            display: 'flex',
                            'align-items': 'center',
                            gap: '5px',
                          }}
                        >
                          <AlertCircle size={14} color="#f87171" />
                          <span>Zdiagnozowane Blokery:</span>
                        </div>
                        <For each={msg.problems}>
                          {(prob) => (
                            <div class="novus-problem-badge">
                              <AlertTriangle size={13} color="#f59e0b" />
                              <span>{prob}</span>
                            </div>
                          )}
                        </For>
                      </div>
                    </Show>

                    {/* Zagrożone Zadania Kanban */}
                    <Show when={msg.tasks && msg.tasks.length > 0}>
                      <div style={{ 'margin-top': '12px' }}>
                        <div
                          style={{
                            'font-size': '12px',
                            'font-weight': 700,
                            color: '#cbd5e1',
                            display: 'flex',
                            'align-items': 'center',
                            gap: '6px',
                            'margin-bottom': '6px',
                          }}
                        >
                          <Target size={14} color="#cbd5e1" />
                          <span>Powiązane Atomy Zadań ({msg.tasks!.length}):</span>
                        </div>
                        <div class="novus-tasks-grid">
                          <For each={msg.tasks}>
                            {(t) => (
                              <div class="novus-task-card">
                                <div class="novus-task-header">
                                  <span class="novus-task-short-id">#{t.short_id}</span>
                                  <span
                                    style={{
                                      'font-size': '10px',
                                      'font-weight': 700,
                                      'text-transform': 'uppercase',
                                      color: t.priority === 'critical' ? '#ef4444' : '#f59e0b',
                                    }}
                                  >
                                    {t.priority}
                                  </span>
                                </div>
                                <div class="novus-task-title">{t.title}</div>
                                <div class="novus-task-meta">
                                  <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                                    <FolderKanban size={11} />
                                    {t.project_name}
                                  </span>
                                  <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                                    <Show
                                      when={t.is_completed}
                                      fallback={
                                        <>
                                          <Clock size={11} color="#94a3b8" />
                                          <span>Otwarte</span>
                                        </>
                                      }
                                    >
                                      <CheckCircle2 size={11} color="#10b981" />
                                      <span>Ukończone</span>
                                    </Show>
                                  </span>
                                </div>
                              </div>
                            )}
                          </For>
                        </div>
                      </div>
                    </Show>

                    {/* Odnalezione Atomy Rozwiązań (Baza Wiedzy) */}
                    <Show when={msg.nuts && msg.nuts.length > 0}>
                      <div style={{ 'margin-top': '14px' }}>
                        <div
                          style={{
                            'font-size': '12px',
                            'font-weight': 700,
                            color: '#10b981',
                            'margin-bottom': '6px',
                            display: 'flex',
                            'align-items': 'center',
                            gap: '6px',
                          }}
                        >
                          <Atom size={14} color="#10b981" />
                          <span>Odnalezione Atomy Rozwiązań (.NVT Vault):</span>
                        </div>
                        <For each={msg.nuts}>
                          {(atom) => (
                            <div
                              class="novus-nut-card"
                              onClick={() => {
                                const matchingProj = (props.projects || []).find(
                                  (p) => p.name === atom.project_name
                                );
                                props.onOpenNote?.(atom.id, matchingProj?.id);
                              }}
                              title="Kliknij, aby otworzyć tę notatkę w edytorze"
                            >
                              <div class="novus-nut-header">
                                <span
                                  class="novus-nut-title"
                                  style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px' }}
                                >
                                  <FileText size={12} />
                                  {atom.title}
                                </span>
                                <span
                                  class="novus-nut-proj"
                                  style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}
                                >
                                  <FolderKanban size={11} />
                                  {atom.project_name}
                                </span>
                              </div>
                              <div class="novus-nut-snippet">{atom.snippet}</div>
                            </div>
                          )}
                        </For>
                      </div>
                    </Show>

                    {/* Zaproponowane Atomy Zadań (Gotowe do wdrożenia) */}
                    <Show when={msg.suggested_tasks && msg.suggested_tasks.length > 0}>
                      <div class="novus-suggested-tasks-box">
                        <div class="novus-suggested-tasks-header">
                          <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                            <Atom size={14} color="#60a5fa" />
                            <span style={{ 'font-size': '12px', 'font-weight': 700, color: '#93c5fd' }}>
                              Zaproponowane Atomy Zadań ({msg.suggested_tasks!.length}):
                            </span>
                          </div>
                          <button
                            class="novus-deploy-direct-btn"
                            onClick={() => handleOpenDeployModal(msg.suggested_tasks)}
                            title="Otwórz okno wdrożenia tych atomów do Kanbanu"
                          >
                            <Atom size={12} />
                            <span>Wdróż do Kanbanu</span>
                          </button>
                        </div>
                        <div class="novus-suggested-tasks-list">
                          <For each={msg.suggested_tasks}>
                            {(st) => (
                              <div class="novus-suggested-task-item">
                                <span class="novus-suggested-task-dot" />
                                <span class="novus-suggested-task-title">{st.title}</span>
                                <span class={`novus-task-prio-badge ${st.priority}`}>{st.priority}</span>
                              </div>
                            )}
                          </For>
                        </div>
                      </div>
                    </Show>

                    {/* Karty Szybkich Akcji Między-spektralnych */}
                    <Show when={msg.role === 'assistant'}>
                      <div class="novus-action-cards-grid">
                        <div
                          class="novus-action-card"
                          onClick={() => handleOpenDeployModal(msg.suggested_tasks)}
                          title="Wdróż wygenerowane atomy do wybranej kolumny tablicy Kanban"
                        >
                          <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                            <div
                              style={{
                                width: '26px',
                                height: '26px',
                                'border-radius': '6px',
                                background: 'rgba(59, 130, 246, 0.2)',
                                color: '#60a5fa',
                                display: 'flex',
                                'align-items': 'center',
                                'justify-content': 'center',
                              }}
                            >
                              <Atom size={14} />
                            </div>
                            <div>
                              <div style={{ 'font-size': '11px', 'font-weight': 600, color: '#ffffff' }}>
                                Generuj zadania w Atomach
                              </div>
                              <div style={{ 'font-size': '10px', color: '#94a3b8', 'font-family': 'monospace' }}>
                                Wstrzyknij zadania do tablicy
                              </div>
                            </div>
                          </div>
                          <ArrowRight size={13} color="#60a5fa" />
                        </div>

                        <div
                          class="novus-action-card"
                          onClick={() => handleOpenSaveNoteModal(msg.content, undefined, 'new')}
                          title="Zapisz ten raport i specyfikację jako nowy dokument NovumText (.nvt)"
                        >
                          <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                            <div
                              style={{
                                width: '26px',
                                height: '26px',
                                'border-radius': '6px',
                                background: 'rgba(6, 182, 212, 0.2)',
                                color: '#38bdf8',
                                display: 'flex',
                                'align-items': 'center',
                                'justify-content': 'center',
                              }}
                            >
                              <Gem size={14} />
                            </div>
                            <div>
                              <div style={{ 'font-size': '11px', 'font-weight': 600, color: '#ffffff' }}>
                                Stwórz lub dopisz dokument .nvt
                              </div>
                              <div style={{ 'font-size': '10px', color: '#94a3b8', 'font-family': 'monospace' }}>
                                Zapisz odpowiedź w bazie wiedzy
                              </div>
                            </div>
                          </div>
                          <ArrowRight size={13} color="#38bdf8" />
                        </div>
                      </div>

                      {/* Interaktywny Action Dock */}
                      <div class="novus-action-dock">
                        <button
                          type="button"
                          class="novus-dock-btn atom-btn"
                          onClick={() => handleOpenDeployModal(msg.suggested_tasks)}
                          title="Wdróż wygenerowane atomy do Kanbanu"
                        >
                          <Atom size={13} />
                          <span>Wdróż atomy do Kanbanu</span>
                        </button>
                        <button
                          type="button"
                          class="novus-dock-btn gem-btn"
                          onClick={() => handleOpenSaveNoteModal(msg.content, undefined, 'new')}
                          title="Zapisz tę odpowiedź jako nową notatkę .nvt"
                        >
                          <FilePlus2 size={13} />
                          <span>Zapisz jako notatkę .nvt</span>
                        </button>
                        <button
                          type="button"
                          class="novus-dock-btn gem-btn"
                          onClick={() => handleOpenSaveNoteModal(msg.content, undefined, 'append')}
                          title="Dopisz tę odpowiedź na końcu istniejącej notatki .nvt"
                        >
                          <BookmarkPlus size={13} />
                          <span>Dopisz do notatki</span>
                        </button>
                        <button
                          type="button"
                          class="novus-dock-btn"
                          onClick={() => handleCopyMessage(msg.content)}
                          title="Kopiuj surową treść odpowiedzi"
                        >
                          <Copy size={13} />
                          <span>Kopiuj</span>
                        </button>
                      </div>
                    </Show>
                  </div>
                </div>
              )}
            </For>

            <Show when={isNovusLoading()}>
              <div class="novus-loading-state">
                <Loader2 size={16} class="animate-spin text-cyan-400" />
                <span style={{ color: '#38bdf8' }}>
                  Novus AI przetwarza graf wiedzy, ograniczenia AST i stan projektów...
                </span>
              </div>
            </Show>
          </div>

          {/* ================= DOLNY PASEK PROMPTU ================= */}
          <div class="novus-input-container">
            <form
              class={`novus-input-box ${isGemActive() ? `gem-active gem-active-${activeSpectrum()}` : ''}`}
              style={
                isGemActive()
                  ? {
                      'border-color': currentSpectrumConfig().color,
                      'box-shadow': `0 0 24px -2px ${currentSpectrumConfig().color}35, 0 4px 18px rgba(0, 0, 0, 0.4)`,
                    }
                  : undefined
              }
              onSubmit={handleFormSubmit}
            >
              {/* Tryb Gem — Wskaźnik wybranej operacji */}
              <Show when={isGemActive()}>
                <div
                  class="novus-gem-active-pill"
                  style={{
                    'border-color': `${currentSpectrumConfig().color}55`,
                    background: `${currentSpectrumConfig().color}14`,
                  }}
                >
                  <div class="novus-gem-pill-left">
                    <span
                      class="novus-gem-dot-pulse"
                      style={{
                        background: currentSpectrumConfig().color,
                        'box-shadow': `0 0 8px ${currentSpectrumConfig().color}`,
                      }}
                    />
                    {(() => {
                      const Icon = currentSpectrumConfig().icon;
                      return <Icon size={13} color={currentSpectrumConfig().color} />;
                    })()}
                    <span class="novus-gem-pill-title" style={{ color: currentSpectrumConfig().color }}>
                      Tryb Gem: {currentSpectrumConfig().label}
                    </span>
                    <span class="novus-gem-pill-badge">{currentSpectrumConfig().badge}</span>
                  </div>
                  <div class="novus-gem-pill-right">
                    <span class="novus-gem-pill-hint">
                      Wpisz szczegóły lub naciśnij Enter
                    </span>
                    <button
                      type="button"
                      class="novus-gem-clear-btn"
                      onClick={() => setActiveSpectrum('all')}
                      title="Wyłącz tryb Gem (powrót do neutralnego)"
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>
              </Show>

              <textarea
                class="novus-textarea"
                rows="2"
                placeholder={
                  isGemActive()
                    ? `Wpisz dodatkowe instrukcje dla [${currentSpectrumConfig().label}]... (Enter uruchamia analizę)`
                    : 'Wydaj polecenie Novus AI (np. /atomize, /krystalizuj, /analiza-ryzyka, /pdf-extract)...'
                }
                value={inputText()}
                onInput={(e) => setInputText(e.currentTarget.value)}
                disabled={isNovusLoading()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleFormSubmit();
                  }
                }}
              />

              <div class="novus-input-toolbar">
                <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                  <Show
                    when={isGemActive()}
                    fallback={
                      <div
                        style={{
                          display: 'inline-flex',
                          'align-items': 'center',
                          gap: '5px',
                          background: 'rgba(255, 255, 255, 0.05)',
                          border: '1px solid rgba(255, 255, 255, 0.1)',
                          padding: '3px 8px',
                          'border-radius': '6px',
                          'font-size': '11px',
                          'font-family': 'monospace',
                          color: '#94a3b8',
                        }}
                      >
                        <span style={{ width: '6px', height: '6px', 'border-radius': '50%', background: '#64748b' }} />
                        <span>Czat Ogólny</span>
                      </div>
                    }
                  >
                    <div
                      style={{
                        display: 'inline-flex',
                        'align-items': 'center',
                        gap: '5px',
                        background: `${currentSpectrumConfig().color}18`,
                        border: `1px solid ${currentSpectrumConfig().color}44`,
                        padding: '3px 8px',
                        'border-radius': '6px',
                        'font-size': '11px',
                        'font-family': 'monospace',
                        color: currentSpectrumConfig().color,
                      }}
                    >
                      <span
                        style={{
                          width: '6px',
                          height: '6px',
                          'border-radius': '50%',
                          background: currentSpectrumConfig().color,
                        }}
                      />
                      <span>Aktywny Gem: {currentSpectrumConfig().label}</span>
                    </div>
                  </Show>

                  {/* Załącznik / Plik */}
                  <label
                    style={{
                      cursor: 'pointer',
                      color: '#94a3b8',
                      display: 'inline-flex',
                      'align-items': 'center',
                      padding: '4px',
                      'border-radius': '6px',
                    }}
                    title="Załącz plik PDF lub dokument"
                  >
                    <input type="file" accept=".pdf,.txt,.md,.nvt" style={{ display: 'none' }} onChange={handlePdfUpload} />
                    <Paperclip size={15} />
                  </label>
                </div>

                <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                  <span style={{ 'font-size': '10px', 'font-family': 'monospace', color: '#64748b' }}>
                    Shift + Enter nowa linia
                  </span>
                  <button
                    class="novus-send-btn"
                    type="submit"
                    disabled={isNovusLoading() || (!inputText().trim() && !isGemActive())}
                    style={
                      isGemActive()
                        ? {
                            background: `linear-gradient(135deg, ${currentSpectrumConfig().color} 0%, #4f46e5 100%)`,
                            'box-shadow': `0 4px 14px ${currentSpectrumConfig().color}44`,
                            color: currentSpectrumConfig().id === 'pryzmat' ? '#0f172a' : '#ffffff',
                          }
                        : undefined
                    }
                  >
                    <Show
                      when={isNovusLoading()}
                      fallback={
                        <>
                          <span>
                            {isGemActive() && !inputText().trim()
                              ? `Uruchom ${currentSpectrumConfig().label}`
                              : 'Wykonaj'}
                          </span>
                          <Send size={13} />
                        </>
                      }
                    >
                      <Loader2 size={13} class="animate-spin" />
                      <span>Analizowanie...</span>
                    </Show>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>

        {/* ================= PRAWA KOLUMNA: PANEL OPERACYJNY & VAULT ================= */}
        <Show when={isSidebarOpen()}>
          <aside class="novus-ops-sidebar">
            {/* SEKCJA 1: KATALIZATOR — PDF TO TXT & NVT EXTRACTOR */}
            <div class="novus-ops-section">
              <div class="novus-ops-title">
                <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                  <FileUp size={14} color="#10b981" />
                  <span>PDF to TXT & NVT Extractor</span>
                </div>
                <span class="spectrum-sub-badge" style={{ color: '#10b981' }}>
                  Katalizator v2
                </span>
              </div>
              <p style={{ margin: 0, 'font-size': '11px', color: '#94a3b8', 'line-height': 1.4 }}>
                Przeciągnij dokumenty PDF, aby wyekstrahować czysty tekst i zsynchronizowane notatki <span style={{ color: '#38bdf8' }}>.nvt</span>.
              </p>

              {/* Strefa Dropzone */}
              <label class="novus-pdf-dropzone">
                <input type="file" accept=".pdf,.txt,.md" style={{ display: 'none' }} onChange={handlePdfUpload} />
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    'border-radius': '50%',
                    background: 'rgba(16, 185, 129, 0.15)',
                    color: '#10b981',
                    display: 'flex',
                    'align-items': 'center',
                    'justify-content': 'center',
                    'margin-bottom': '6px',
                  }}
                >
                  <Upload size={16} />
                </div>
                <div style={{ 'font-size': '11px', 'font-weight': 600, color: '#f1f5f9' }}>
                  {droppedPdfName() ? droppedPdfName() : 'Upuść plik PDF lub przeglądaj'}
                </div>
                <div style={{ 'font-size': '9px', 'font-family': 'monospace', color: '#64748b', 'margin-top': '2px' }}>
                  Obsługuje pliki PDF, DOCX, TXT
                </div>
              </label>

              {/* Status konwersji i szybki podgląd */}
              <div
                style={{
                  background: '#101016',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  padding: '8px 10px',
                  'border-radius': '8px',
                  display: 'flex',
                  'flex-direction': 'column',
                  gap: '4px',
                }}
              >
                <div style={{ display: 'flex', 'justify-content': 'space-between', 'font-size': '10px', 'font-family': 'monospace' }}>
                  <span style={{ color: '#e2e8f0' }}>{droppedPdfName() || 'Brak wybranego pliku'}</span>
                  <span style={{ color: '#10b981', 'font-weight': 700 }}>
                    {isExtractingPdf() ? 'Ekstrakcja...' : extractedPdfText() ? `${pdfWordCount()} Słów` : 'Oczekuje'}
                  </span>
                </div>
                <div style={{ 'font-size': '10px', color: '#94a3b8', 'font-family': 'monospace' }}>
                  {isExtractingPdf()
                    ? 'Parsowanie struktury PDF przez silnik backendu...'
                    : extractedPdfText()
                    ? 'Pomyślnie wyekstrahowano tekst do pamięci podręcznej'
                    : 'Wybierz plik PDF, aby wyodrębnić treść'}
                </div>
              </div>

              <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
                <button
                  type="button"
                  style={{
                    padding: '8px 12px',
                    background: 'rgba(16, 185, 129, 0.15)',
                    border: '1px solid rgba(16, 185, 129, 0.35)',
                    color: '#34d399',
                    'border-radius': '8px',
                    'font-size': '11px',
                    'font-weight': 600,
                    cursor: 'pointer',
                    display: 'flex',
                    'align-items': 'center',
                    'justify-content': 'center',
                    gap: '6px',
                  }}
                  onClick={handleConvertPdf}
                  disabled={isExtractingPdf()}
                >
                  <Sparkles size={12} />
                  <span>Konwertuj PDF na tekst / NVT</span>
                </button>

                <button
                  type="button"
                  class="novus-ctrl-btn"
                  style={{
                    'width': '100%',
                    'justify-content': 'center',
                    'font-size': '11px',
                    height: '30px',
                  }}
                  onClick={handlePickPdfFromDisk}
                >
                  <FolderOpen size={12} color="#34d399" />
                  <span>Przeglądaj PDF z dysku</span>
                </button>
              </div>
            </div>

            {/* SEKCJA 2: KRYSTALIZACJA — HIERARCHICAL DOCUMENT VAULT */}
            <div class="novus-ops-section">
              <div class="novus-ops-title">
                <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                  <FolderOpen size={14} color="#38bdf8" />
                  <span>Baza Wiedzy (.NVT Vault)</span>
                </div>
                <span class="spectrum-sub-badge" style={{ color: '#38bdf8' }}>
                  {vaultNotes().length} notatek
                </span>
              </div>

              <div class="novus-vault-tree">
                <Show
                  when={vaultFolders().length > 0}
                  fallback={
                    <div style={{ 'font-size': '11px', color: '#64748b', padding: '6px 4px' }}>
                      Brak notatek w bieżącym zakresie. Użyj „Zapisz jako notatkę .nvt” pod dowolną odpowiedzią.
                    </div>
                  }
                >
                  <For each={vaultFolders()}>
                    {([folderName, notes]) => {
                      const isOpen = () => activeVaultFolder() === folderName;
                      return (
                        <div>
                          <div
                            class={`novus-folder-item ${isOpen() ? 'active' : ''}`}
                            onClick={() =>
                              setActiveVaultFolder(isOpen() ? '' : folderName)
                            }
                          >
                            <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', overflow: 'hidden' }}>
                              <Show
                                when={isOpen()}
                                fallback={<Folder size={12} color="#94a3b8" />}
                              >
                                <FolderOpen size={12} color="#38bdf8" />
                              </Show>
                              <span style={{ overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                                {folderName}
                              </span>
                            </div>
                            <span class="spectrum-sub-badge">{notes.length}</span>
                          </div>
                          <Show when={isOpen()}>
                            <div class="novus-vault-note-list">
                              <For each={notes.slice(0, 12)}>
                                {(note) => (
                                  <button
                                    type="button"
                                    class="novus-vault-note-link"
                                    onClick={() => props.onOpenNote?.(note.id, note.project_id)}
                                    title={`Otwórz notatkę: ${note.title}`}
                                  >
                                    <FileText size={11} color="#64748b" style={{ 'flex-shrink': 0 }} />
                                    <span>{note.title}</span>
                                  </button>
                                )}
                              </For>
                            </div>
                          </Show>
                        </div>
                      );
                    }}
                  </For>
                </Show>
              </div>
            </div>

            {/* SEKCJA 3: NOVEN LITE READER LAUNCHER */}
            <div class="novus-lite-card">
              <div style={{ display: 'flex', 'align-items': 'flex-start', gap: '8px' }}>
                <div
                  style={{
                    width: '28px',
                    height: '28px',
                    'border-radius': '6px',
                    background: 'rgba(99, 102, 241, 0.25)',
                    color: '#c0c1ff',
                    display: 'flex',
                    'align-items': 'center',
                    'justify-content': 'center',
                    'flex-shrink': 0,
                  }}
                >
                  <BookOpen size={14} />
                </div>
                <div>
                  <div style={{ 'font-size': '12px', 'font-weight': 700, color: '#ffffff' }}>
                    Noven Lite Reader
                  </div>
                  <div style={{ 'font-size': '10px', color: '#94a3b8', 'margin-top': '2px', 'line-height': 1.35 }}>
                    Skupiony czytnik i edytor Markdown &amp; NovumText (.nvt) w pamięci.
                  </div>
                </div>
              </div>

              <button class="novus-lite-btn" onClick={handleLaunchNovenLite}>
                <ExternalLink size={14} style={{ 'flex-shrink': 0 }} />
                <span style={{ 'white-space': 'nowrap' }}>Uruchom Noven Lite</span>
              </button>
            </div>

            {/* SEKCJA 4: RZECZYWISTA TELEMETRIA KONTEKSTU */}
            <div class="novus-ops-section">
              <div class="novus-ops-title">
                <span>Kontekst Pracy Novusa</span>
                <span style={{ color: currentSpectrumConfig().color }}>
                  {currentSpectrumConfig().label}
                </span>
              </div>

              <div class="novus-telemetry-grid">
                <div class="novus-telemetry-cell">
                  <div class="novus-telemetry-label">Otwarte Atomy</div>
                  <div class="novus-telemetry-val">
                    {lastContextStats() ? lastContextStats()!.open_tasks_count : '—'}
                    <Show when={lastContextStats() && lastContextStats()!.overdue_tasks_count > 0}>
                      <span style={{ 'font-size': '10px', color: '#f87171', 'margin-left': '4px' }}>
                        ({lastContextStats()!.overdue_tasks_count} zaleg.)
                      </span>
                    </Show>
                  </div>
                </div>
                <div class="novus-telemetry-cell">
                  <div class="novus-telemetry-label">Zadania na dziś</div>
                  <div class="novus-telemetry-val" style={{ color: '#93c5fd' }}>
                    {lastContextStats() ? lastContextStats()!.today_tasks_count : '—'}
                  </div>
                </div>
                <div class="novus-telemetry-cell">
                  <div class="novus-telemetry-label">Notatki w Vault</div>
                  <div class="novus-telemetry-val" style={{ color: '#c084fc' }}>
                    {lastContextStats() ? lastContextStats()!.notes_count : vaultNotes().length}
                  </div>
                </div>
                <div class="novus-telemetry-cell">
                  <div class="novus-telemetry-label">Wydarzenia (14d)</div>
                  <div class="novus-telemetry-val" style={{ color: '#10b981' }}>
                    {lastContextStats() ? lastContextStats()!.upcoming_events_count : '—'}
                  </div>
                </div>
              </div>

              <Show when={lastContextStats()?.active_sprint_name}>
                <div class="novus-sprint-chip">
                  <Flame size={12} color="#fbbf24" />
                  <span>Aktywny sprint: {lastContextStats()!.active_sprint_name}</span>
                </div>
              </Show>
            </div>
          </aside>
        </Show>
      </div>

      {/* Noven Lite Reader / Zen Modal */}
      <NovenLiteModal
        isOpen={isNovenLiteOpen()}
        onClose={() => setIsNovenLiteOpen(false)}
        projectId={selectedProjectId() === 'all' ? undefined : selectedProjectId()}
        onSendToNovus={(text) => runAnalysis(text)}
      />

      {/* Novus Integration / Batch Deploy & Krystalizacja Modal */}
      <NovusApplyModal
        isOpen={isApplyModalOpen()}
        initialMode={applyModalMode()}
        initialNoteWriteMode={applyNoteWriteMode()}
        initialTasks={applyTasks()}
        initialNoteContent={applyNoteContent()}
        initialNoteTitle={applyNoteTitle()}
        projects={props.projects || []}
        activeProjectId={selectedProjectId()}
        onClose={() => setIsApplyModalOpen(false)}
        onTasksCreated={() => {
          toastStore.success('Atomy zostały pomyślnie dodane do Twojej tablicy Kanban!');
        }}
        onNoteSaved={() => {
          refreshVaultNotes();
        }}
        onOpenNote={props.onOpenNote}
      />
    </div>
  );
};

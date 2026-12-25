import { type Component, createSignal, createEffect, createMemo, onCleanup, For, Show, Switch, Match } from 'solid-js';
import { confirmAction } from '../../stores/confirmStore';
import { invoke } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import {
  Settings,
  Sliders,
  Palette,
  FileEdit,
  Kanban,
  Timer,
  Keyboard,
  Sparkles,
  Info,
  X,
  Play,
  Upload,
  Music,
  Trash2,
  Bot,
  Brain,
  Monitor,
  Terminal,
  Cloud,
  Zap,
  Check,
  Eye,
  EyeOff,
} from 'lucide-solid';
import type { AppSettings } from '../../types/settings';
import { themeManager, ACCENT_PRESETS } from '../../services/themeManager';
import { toastStore } from '../../services/toastStore';
import { shortcuts, resetAllShortcuts } from '../../stores/shortcutStore';
import {
  pomodoroSoundEnabled,
  pomodoroSoundType,
  pomodoroSoundVolume,
  customSoundFileName,
  saveCustomSound,
  removeCustomSound,
  updateSoundSettings,
  previewTimerSound,
} from '../../stores/timerStore';
import type { SoundType } from '../../services/soundService';
import { NvThemeImporter } from './NvThemeImporter';
import {
  CONFLICT_STRATEGY_OPTIONS,
  DEFAULT_GOOGLE_CALENDAR_SCOPE,
  DEFAULT_GOOGLE_LOOPBACK_PORT,
  buildGoogleRedirectUri,
  formatGoogleSyncReadiness,
  validateGoogleOAuthConfig,
  type ConflictResolutionStrategy,
} from '../../utils/googleCalendar';
import '../../styles/settings.css';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSettingsSaved?: (settings: AppSettings) => void;
}

const defaultSettings: AppSettings = {
  general: {
    language: 'pl',
    start_with_last_project: true,
    auto_save_interval_sec: 30,
    default_project_columns: ['Backlog', 'To Do', 'In Progress', 'Review', 'Done'],
    date_format: 'DD.MM.YYYY',
    first_day_of_week: 1,
    minimize_to_tray: true,
    launch_on_startup: false,
    widget_enabled: false,
    widget_position: [100, 100],
    data_directory: '',
    backup_enabled: true,
    backup_interval_hours: 24,
    backup_max_count: 10,
  },
  appearance: {
    theme: 'dark',
    accent_color: '#6366f1',
    font_family_ui: 'Inter, system-ui, sans-serif',
    font_family_mono: 'JetBrains Mono, monospace',
    font_size_base: 14,
    sidebar_position: 'left',
    animations_enabled: true,
    animation_speed: 1.0,
    compact_mode: false,
    graph_node_size: 8,
    graph_physics: {
      force_strength: -300.0,
      link_distance: 100.0,
      collision_radius: 30.0,
      alpha_decay: 0.02,
    },
  },
  editor: {
    font_family: 'JetBrains Mono, monospace',
    font_size: 14,
    line_height: 1.6,
    tab_size: 4,
    word_wrap: true,
    show_line_numbers: false,
    auto_preview: true,
    preview_position: 'right',
    spell_check: true,
    spell_check_lang: 'pl',
    auto_close_brackets: true,
    highlight_current_line: true,
    sync_scroll: true,
  },
  kanban: {
    card_size: 'compact',
    show_description: true,
    show_tags: true,
    show_priority: true,
    show_due_date: true,
    show_estimated_time: false,
    confirm_delete: true,
    auto_archive_done: false,
    auto_archive_after_days: 7,
    wip_limit_enabled: false,
    wip_limit_default: 5,
    column_min_width: 280,
  },
  shortcuts: {},
  ai: {
    enabled: true,
    provider: 'openai_compatible',
    api_url: 'http://127.0.0.1:1234',
    api_key: '',
    model: 'gemma-4-e2b-uncensored-hauhaucs-aggressive',
    temperature: 0.7,
    default_tool: 'antigravity',
    cli_paths: {},
    default_model: 'llama3.2',
    context_max_tokens: 8000,
    sandbox_mode: true,
    show_ai_blocks_in_editor: true,
    track_ai_contributions: true,
  },
  advanced: {
    log_level: 'info',
    log_to_file: false,
    max_undo_steps: 50,
    developer_tools: false,
    custom_css_enabled: false,
    file_watcher_enabled: true,
    file_watcher_debounce_ms: 500,
    database_vacuum_on_exit: false,
  },
};

export const SettingsModal: Component<SettingsModalProps> = (props) => {
  const [activeSection, setActiveSection] = createSignal<
    'general' | 'appearance' | 'editor' | 'kanban' | 'timer' | 'shortcuts' | 'about' | 'ai'
  >('general');
  const [settings, setSettings] = createSignal<AppSettings | null>(defaultSettings);
  const [isSaving, setIsSaving] = createSignal(false);
  const [isTestingAi, setIsTestingAi] = createSignal(false);
  const [showApiKey, setShowApiKey] = createSignal(false);
  const [showLoreSubtitles, setShowLoreSubtitles] = createSignal(
    localStorage.getItem('noven_show_lore_subtitles') !== 'false'
  );
  const [gcalClientId, setGcalClientId] = createSignal('');
  const [gcalLoopbackPort, setGcalLoopbackPort] = createSignal(DEFAULT_GOOGLE_LOOPBACK_PORT);
  const [gcalConflictStrategy, setGcalConflictStrategy] =
    createSignal<ConflictResolutionStrategy>('last_write_wins');

  const gcalConfig = createMemo(() => ({
    client_id: gcalClientId(),
    loopback_port: gcalLoopbackPort(),
    scopes: [DEFAULT_GOOGLE_CALENDAR_SCOPE],
  }));
  const gcalValidation = createMemo(() => validateGoogleOAuthConfig(gcalConfig()));
  const gcalReadiness = createMemo(() =>
    formatGoogleSyncReadiness({
      config: gcalConfig(),
      connected: false,
    })
  );

  const toggleLoreSubtitles = (val: boolean) => {
    setShowLoreSubtitles(val);
    localStorage.setItem('noven_show_lore_subtitles', String(val));
    window.dispatchEvent(new CustomEvent('noven-lore-subtitles-changed', { detail: val }));
  };
  const [aiConsoleLog, setAiConsoleLog] = createSignal<{
    type: 'info' | 'success' | 'error';
    command: string;
    status: string;
    details: string;
    time: string;
  } | null>(null);
  const [appVersion, setAppVersion] = createSignal('0.9.4');

  createEffect(() => {
    if (props.isOpen) {
      getVersion()
        .then((v) => {
          if (v) setAppVersion(v);
        })
        .catch(() => {
          // Fallback outside Tauri runtime (e.g. browser preview)
        });
    }
  });

  const handleAudioFileUpload = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    if (file.size > 8 * 1024 * 1024) {
      toastStore.error('Plik audio jest zbyt duży (maksymalnie 8MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = (uploadEvent) => {
      const dataUrl = uploadEvent.target?.result as string;
      if (dataUrl) {
        saveCustomSound(dataUrl, file.name);
        toastStore.success(`Załadowano własny dźwięk Pomodoro: ${file.name}`);
        previewTimerSound();
      }
    };
    reader.onerror = () => {
      toastStore.error('Nie udało się wczytać pliku dźwiękowego.');
    };
    reader.readAsDataURL(file);
    input.value = '';
  };

  const handleTestAiConnection = async () => {
    const cur = settings();
    if (!cur) return;
    setIsTestingAi(true);
    setAiConsoleLog({
      type: 'info',
      command: `POST ${cur.ai.api_url}/chat/completions (model: ${cur.ai.model || 'domyślny'})`,
      status: 'Wysyłanie pakietu kontrolnego...',
      details: 'Nawiązywanie połączenia socketowego z API...',
      time: new Date().toLocaleTimeString(),
    });
    try {
      const message = await invoke<string>('ai_test_connection', {
        settings: cur.ai,
        apiUrl: cur.ai.api_url,
        apiKey: cur.ai.api_key,
        model: cur.ai.model,
      });
      toastStore.success(message);
      setAiConsoleLog({
        type: 'success',
        command: `POST ${cur.ai.api_url} -> HTTP 200 OK`,
        status: 'Silnik online i gotowy do pracy',
        details: message,
        time: new Date().toLocaleTimeString(),
      });
    } catch (e: any) {
      const errStr = e?.message || String(e);
      toastStore.error(`Błąd testu AI: ${errStr}`);
      setAiConsoleLog({
        type: 'error',
        command: `POST ${cur.ai.api_url} -> ERR_CONN`,
        status: 'Nie udało się połączyć z silnikiem',
        details: errStr,
        time: new Date().toLocaleTimeString(),
      });
    } finally {
      setIsTestingAi(false);
    }
  };

  const fetchSettings = async () => {
    try {
      const data = await invoke<AppSettings>('get_app_settings');
      if (data) {
        setSettings({
          ...defaultSettings,
          ...data,
          general: { ...defaultSettings.general, ...(data.general || {}) },
          appearance: { ...defaultSettings.appearance, ...(data.appearance || {}) },
          editor: { ...defaultSettings.editor, ...(data.editor || {}) },
          kanban: { ...defaultSettings.kanban, ...(data.kanban || {}) },
          ai: { ...defaultSettings.ai, ...(data.ai || {}) },
          advanced: { ...defaultSettings.advanced, ...(data.advanced || {}) },
        });
      }
    } catch (e) {
      console.error('Błąd pobierania ustawień:', e);
      setSettings(defaultSettings);
    }
  };

  createEffect(() => {
    if (props.isOpen) {
      fetchSettings();
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          props.onClose();
        }
      };
      window.addEventListener('keydown', onKeyDown);
      onCleanup(() => window.removeEventListener('keydown', onKeyDown));
    }
  });

  const handleSave = async () => {
    const current = settings();
    if (!current) return;

    setIsSaving(true);
    try {
      await invoke('save_app_settings', { settings: current });
      themeManager.applyAppearance(current.appearance);
      window.dispatchEvent(new CustomEvent('settings-updated', { detail: current }));
      toastStore.success('Ustawienia zostały zapisane!');
      if (props.onSettingsSaved) {
        props.onSettingsSaved(current);
      }
    } catch (err) {
      console.error('Błąd zapisu ustawień:', err);
      toastStore.error(`Błąd zapisu: ${err}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    if (!(await confirmAction({ title: 'Przywróć ustawienia domyślne', message: 'Czy na pewno chcesz przywrócić wszystkie ustawienia do wartości domyślnych?', confirmLabel: 'Przywróć', variant: 'danger' }))) {
      return;
    }
    try {
      const def = await invoke<AppSettings>('reset_app_settings');
      setSettings(def);
      themeManager.applyAppearance(def.appearance);
      window.dispatchEvent(new CustomEvent('settings-updated', { detail: def }));
      if (props.onSettingsSaved) {
        props.onSettingsSaved(def);
      }
      toastStore.info('Przywrócono ustawienia domyślne');
    } catch (err) {
      console.error('Błąd resetowania ustawień:', err);
      toastStore.error('Błąd przywracania ustawień');
    }
  };

  const updateAppearanceTheme = (themeId: string) => {
    const cur = settings();
    if (!cur) return;
    const updated: AppSettings = {
      ...cur,
      appearance: { ...cur.appearance, theme: themeId },
    };
    setSettings(updated);
    themeManager.applyAppearance(updated.appearance);
  };

  const updateAppearanceAccent = (accentHex: string) => {
    const cur = settings();
    if (!cur) return;
    const updated: AppSettings = {
      ...cur,
      appearance: { ...cur.appearance, accent_color: accentHex },
    };
    setSettings(updated);
    themeManager.applyAppearance(updated.appearance);
  };

  return (
    <Show when={props.isOpen}>
      <div class="settings-modal-overlay" onClick={props.onClose}>
        <div class="settings-modal-container" onClick={(e) => e.stopPropagation()}>
          <div class="settings-header">
            <div class="settings-header-title">
              <Settings size={18} color="#818cf8" />
              <span>Ustawienia Aplikacji</span>
            </div>
            <button type="button" class="modal-close-btn" onClick={props.onClose} aria-label="Zamknij">
              <X size={16} />
            </button>
          </div>

          <div class="settings-body">
            {/* Lewa kolumna nawigacji */}
            <div class="settings-nav">
              <button
                type="button"
                class={`settings-nav-item ${activeSection() === 'general' ? 'active' : ''}`}
                style="width: 100%; text-align: left;"
                onClick={() => setActiveSection('general')}
              >
                <span class="settings-nav-icon"><Sliders size={16} /></span>
                <span>Ogólne</span>
              </button>
              <button
                type="button"
                class={`settings-nav-item ${activeSection() === 'appearance' ? 'active' : ''}`}
                style="width: 100%; text-align: left;"
                onClick={() => setActiveSection('appearance')}
              >
                <span class="settings-nav-icon"><Palette size={16} /></span>
                <span>Wygląd i Motyw</span>
              </button>
              <button
                type="button"
                class={`settings-nav-item ${activeSection() === 'editor' ? 'active' : ''}`}
                style="width: 100%; text-align: left;"
                onClick={() => setActiveSection('editor')}
              >
                <span class="settings-nav-icon"><FileEdit size={16} /></span>
                <span>Edytor Notatek NVT</span>
              </button>
              <button
                type="button"
                class={`settings-nav-item ${activeSection() === 'kanban' ? 'active' : ''}`}
                style="width: 100%; text-align: left;"
                onClick={() => setActiveSection('kanban')}
              >
                <span class="settings-nav-icon"><Kanban size={16} /></span>
                <span>Tablica Kanban</span>
              </button>
              <button
                type="button"
                class={`settings-nav-item ${activeSection() === 'timer' ? 'active' : ''}`}
                style="width: 100%; text-align: left;"
                onClick={() => setActiveSection('timer')}
              >
                <span class="settings-nav-icon"><Timer size={16} /></span>
                <span>Pomodoro i Dźwięk</span>
              </button>
              <button
                type="button"
                class={`settings-nav-item ${activeSection() === 'shortcuts' ? 'active' : ''}`}
                style="width: 100%; text-align: left;"
                onClick={() => setActiveSection('shortcuts')}
              >
                <span class="settings-nav-icon"><Keyboard size={16} /></span>
                <span>Skróty klawiszowe</span>
              </button>
              <button
                type="button"
                class={`settings-nav-item ${activeSection() === 'ai' ? 'active' : ''}`}
                style="width: 100%; text-align: left;"
                onClick={() => setActiveSection('ai')}
              >
                <span class="settings-nav-icon"><Sparkles size={16} /></span>
                <span>AI & Integracje</span>
              </button>
              <button
                type="button"
                class={`settings-nav-item ${activeSection() === 'about' ? 'active' : ''}`}
                style="width: 100%; text-align: left;"
                onClick={() => setActiveSection('about')}
              >
                <span class="settings-nav-icon"><Info size={16} /></span>
                <span>O programie</span>
              </button>
            </div>

            {/* Prawa kolumna zawartości */}
            <div class="settings-content">
              <Switch>
                {/* OGÓLNE */}
                <Match when={activeSection() === 'general'}>
                  <div class="settings-section-title">Ustawienia Ogólne</div>
                  <div class="settings-section-desc">
                    Zarządzaj podstawowymi parametrami działania i zachowania Noven.
                  </div>

                  <div class="settings-group">
                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Język interfejsu</span>
                        <span class="settings-row-hint">Wybierz preferowany język aplikacji</span>
                      </div>
                      <select
                        class="form-control"
                        style="width: 140px;"
                        value={settings()!.general.language}
                        onChange={(e) => {
                          const val = e.currentTarget.value;
                          setSettings((prev) =>
                            prev ? { ...prev, general: { ...prev.general, language: val } } : null
                          );
                        }}
                      >
                        <option value="pl">Polski</option>
                        <option value="en">English</option>
                      </select>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Uruchamiaj z Kokpitem Dnia</span>
                        <span class="settings-row-hint">Otwieraj widok „Mój Dzień & Plan Tygodnia” zamiast listy projektów przy starcie</span>
                      </div>
                      <label class="switch">
                        <input
                          type="checkbox"
                          checked={settings()!.general.start_with_cockpit !== false}
                          onChange={(e) => {
                            const val = e.currentTarget.checked;
                            setSettings((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    general: { ...prev.general, start_with_cockpit: val },
                                  }
                                : null
                            );
                          }}
                        />
                        <span class="slider"></span>
                      </label>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Otwieraj ostatni projekt</span>
                        <span class="settings-row-hint">Automatycznie ładuj ostatnio otwarty projekt przy starcie</span>
                      </div>
                      <label class="switch">
                        <input
                          type="checkbox"
                          checked={settings()!.general.start_with_last_project}
                          onChange={(e) => {
                            const val = e.currentTarget.checked;
                            setSettings((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    general: { ...prev.general, start_with_last_project: val },
                                  }
                                : null
                            );
                          }}
                        />
                        <span class="slider"></span>
                      </label>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Interwał auto-zapisu (sekundy)</span>
                        <span class="settings-row-hint">Częstotliwość automatycznego utrwalania zmian</span>
                      </div>
                      <input
                        type="number"
                        class="form-control"
                        style="width: 100px;"
                        min={5}
                        max={300}
                        value={settings()!.general.auto_save_interval_sec}
                        onInput={(e) => {
                          const raw = e.currentTarget.value;
                          if (raw === '') return;
                          const val = parseInt(raw, 10);
                          if (Number.isNaN(val)) return;
                          setSettings((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  general: { ...prev.general, auto_save_interval_sec: val },
                                }
                              : null
                          );
                        }}
                        onBlur={(e) => {
                          const parsed = parseInt(e.currentTarget.value, 10);
                          const clamped = Number.isNaN(parsed) ? 30 : Math.min(300, Math.max(5, parsed));
                          e.currentTarget.value = String(clamped);
                          setSettings((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  general: { ...prev.general, auto_save_interval_sec: clamped },
                                }
                              : null
                          );
                        }}
                      />
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Katalog danych</span>
                        <span class="settings-row-hint">{settings()!.general.data_directory}</span>
                      </div>
                    </div>
                  </div>
                </Match>

                {/* WYGLĄD */}
                <Match when={activeSection() === 'appearance'}>
                  <div class="settings-section-title">Motyw i Personalizacja</div>
                  <div class="settings-section-desc">
                    Dostosuj paletę barw, akcenty wizualne i animacje aplikacji.
                  </div>

                  <div class="settings-group">
                    <span class="settings-row-label">Wybór Motywu</span>
                    <div class="theme-picker-grid">
                      <button
                        type="button"
                        class={`theme-card ${settings()!.appearance.theme === 'dark' ? 'active' : ''}`}
                        style="text-align: left;"
                        aria-pressed={settings()!.appearance.theme === 'dark'}
                        onClick={() => updateAppearanceTheme('dark')}
                      >
                        <div class="theme-card-preview theme-preview-dark"></div>
                        <span class="theme-card-name">Noven Dark</span>
                      </button>

                      <button
                        type="button"
                        class={`theme-card ${settings()!.appearance.theme === 'light' ? 'active' : ''}`}
                        style="text-align: left;"
                        aria-pressed={settings()!.appearance.theme === 'light'}
                        onClick={() => updateAppearanceTheme('light')}
                      >
                        <div class="theme-card-preview theme-preview-light"></div>
                        <span class="theme-card-name">Noven Light</span>
                      </button>

                      <button
                        type="button"
                        class={`theme-card ${settings()!.appearance.theme === 'midnight' ? 'active' : ''}`}
                        style="text-align: left;"
                        aria-pressed={settings()!.appearance.theme === 'midnight'}
                        onClick={() => updateAppearanceTheme('midnight')}
                      >
                        <div class="theme-card-preview theme-preview-midnight"></div>
                        <span class="theme-card-name">Noven Midnight (OLED)</span>
                      </button>
                    </div>
                  </div>

                  <div class="settings-group">
                    <span class="settings-row-label">Kolor Akcentu</span>
                    <div class="accent-picker-row">
                      <For each={ACCENT_PRESETS}>
                        {(preset) => (
                          <button
                            type="button"
                            class={`accent-circle ${
                              settings()!.appearance.accent_color.toLowerCase() === preset.color.toLowerCase()
                                ? 'active'
                                : ''
                            }`}
                            style={`background-color: ${preset.color};`}
                            title={preset.name}
                            aria-label={preset.name}
                            aria-pressed={
                              settings()!.appearance.accent_color.toLowerCase() === preset.color.toLowerCase()
                            }
                            onClick={() => updateAppearanceAccent(preset.color)}
                          >
                            <Show
                              when={
                                settings()!.appearance.accent_color.toLowerCase() ===
                                preset.color.toLowerCase()
                              }
                            >
                              <span class="accent-check"><Check size={14} stroke-width={3} /></span>
                            </Show>
                          </button>
                        )}
                      </For>
                    </div>
                  </div>

                  <div class="settings-group">
                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Płynne animacje UI</span>
                        <span class="settings-row-hint">Włącz przejścia modalne, hover i drag & drop</span>
                      </div>
                      <label class="switch">
                        <input
                          type="checkbox"
                          checked={settings()!.appearance.animations_enabled}
                          onChange={(e) => {
                            const val = e.currentTarget.checked;
                            setSettings((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    appearance: { ...prev.appearance, animations_enabled: val },
                                  }
                                : null
                            );
                            themeManager.applyAnimations(val);
                          }}
                        />
                        <span class="slider"></span>
                      </label>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Podstawowy rozmiar czcionki (px)</span>
                        <span class="settings-row-hint">Domyślnie 14px</span>
                      </div>
                      <select
                        class="form-control"
                        style="width: 100px;"
                        value={settings()!.appearance.font_size_base}
                        onChange={(e) => {
                          const val = parseInt(e.currentTarget.value, 10) || 14;
                          setSettings((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  appearance: { ...prev.appearance, font_size_base: val },
                                }
                              : null
                          );
                          themeManager.applyFontSize(val);
                        }}
                      >
                        <option value={12}>12 px</option>
                        <option value={13}>13 px</option>
                        <option value={14}>14 px</option>
                        <option value={15}>15 px</option>
                        <option value={16}>16 px</option>
                      </select>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Podtytuły Lore w pasku zakładek</span>
                        <span class="settings-row-hint">Wyświetlaj unikalne nazewnictwo Noven (Atomizacja, Iskry, Krystalizacja, Pryzmat)</span>
                      </div>
                      <label class="switch">
                        <input
                          type="checkbox"
                          checked={showLoreSubtitles()}
                          onChange={(e) => toggleLoreSubtitles(e.currentTarget.checked)}
                        />
                        <span class="slider"></span>
                      </label>
                    </div>
                  </div>

                  <NvThemeImporter />
                </Match>

                {/* EDYTOR NOTATEK */}
                <Match when={activeSection() === 'editor'}>
                  <div class="settings-section-title">Edytor NovumText (.nvt)</div>
                  <div class="settings-section-desc">
                    Skonfiguruj zachowanie edytora kodu i podglądu dokumentów.
                  </div>

                  <div class="settings-group">
                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Zawijanie wierszy (Word Wrap)</span>
                        <span class="settings-row-hint">Automatyczne łamanie długich linii w edytorze</span>
                      </div>
                      <label class="switch">
                        <input
                          type="checkbox"
                          checked={settings()!.editor.word_wrap}
                          onChange={(e) => {
                            const val = e.currentTarget.checked;
                            setSettings((prev) =>
                              prev ? { ...prev, editor: { ...prev.editor, word_wrap: val } } : null
                            );
                          }}
                        />
                        <span class="slider"></span>
                      </label>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Numery linii</span>
                        <span class="settings-row-hint">Pokaż numerację wierszy w lewym marginesie</span>
                      </div>
                      <label class="switch">
                        <input
                          type="checkbox"
                          checked={settings()!.editor.show_line_numbers}
                          onChange={(e) => {
                            const val = e.currentTarget.checked;
                            setSettings((prev) =>
                              prev
                                ? { ...prev, editor: { ...prev.editor, show_line_numbers: val } }
                                : null
                            );
                          }}
                        />
                        <span class="slider"></span>
                      </label>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Synchronizacja przewijania (Sync Scroll)</span>
                        <span class="settings-row-hint">Jednoczesne przewijanie edytora i podglądu HTML</span>
                      </div>
                      <label class="switch">
                        <input
                          type="checkbox"
                          checked={settings()!.editor.sync_scroll}
                          onChange={(e) => {
                            const val = e.currentTarget.checked;
                            setSettings((prev) =>
                              prev ? { ...prev, editor: { ...prev.editor, sync_scroll: val } } : null
                            );
                          }}
                        />
                        <span class="slider"></span>
                      </label>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Rozmiar tabulacji</span>
                        <span class="settings-row-hint">Liczba spacji wstawianych przy wcięciu</span>
                      </div>
                      <select
                        class="form-control"
                        style="width: 100px;"
                        value={settings()!.editor.tab_size}
                        onChange={(e) => {
                          const val = parseInt(e.currentTarget.value) || 4;
                          setSettings((prev) =>
                            prev ? { ...prev, editor: { ...prev.editor, tab_size: val } } : null
                          );
                        }}
                      >
                        <option value={2}>2 spacje</option>
                        <option value={4}>4 spacje</option>
                      </select>
                    </div>
                  </div>
                </Match>

                {/* KANBAN */}
                <Match when={activeSection() === 'kanban'}>
                  <div class="settings-section-title">Tablica Kanban</div>
                  <div class="settings-section-desc">
                    Dostosuj widok kart zadań i parametry przepływu pracy.
                  </div>

                  <div class="settings-group">
                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Rozmiar kart</span>
                        <span class="settings-row-hint">Poziom szczegółowości informacji na karcie</span>
                      </div>
                      <select
                        class="form-control"
                        style="width: 130px;"
                        value={settings()!.kanban.card_size}
                        onChange={(e) => {
                          const val = e.currentTarget.value;
                          setSettings((prev) =>
                            prev ? { ...prev, kanban: { ...prev.kanban, card_size: val } } : null
                          );
                        }}
                      >
                        <option value="compact">Kompaktowy</option>
                        <option value="normal">Normalny</option>
                        <option value="detailed">Szczegółowy</option>
                      </select>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Pokazuj opis zadania</span>
                        <span class="settings-row-hint">Fragment tekstu opisu na karcie zadania</span>
                      </div>
                      <label class="switch">
                        <input
                          type="checkbox"
                          checked={settings()!.kanban.show_description}
                          onChange={(e) => {
                            const val = e.currentTarget.checked;
                            setSettings((prev) =>
                              prev
                                ? { ...prev, kanban: { ...prev.kanban, show_description: val } }
                                : null
                            );
                          }}
                        />
                        <span class="slider"></span>
                      </label>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Potwierdzanie usunięcia zadania</span>
                        <span class="settings-row-hint">Wyświetlaj monit bezpieczeństwa przed skasowaniem</span>
                      </div>
                      <label class="switch">
                        <input
                          type="checkbox"
                          checked={settings()!.kanban.confirm_delete}
                          onChange={(e) => {
                            const val = e.currentTarget.checked;
                            setSettings((prev) =>
                              prev
                                ? { ...prev, kanban: { ...prev.kanban, confirm_delete: val } }
                                : null
                            );
                          }}
                        />
                        <span class="slider"></span>
                      </label>
                    </div>
                  </div>
                </Match>

                {/* SKRÓTY KLAWISZOWE */}
                <Match when={activeSection() === 'shortcuts'}>
                  <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px;">
                    <div>
                      <div class="settings-section-title">Wykaz Skrótów Klawiszowych</div>
                      <div class="settings-section-desc" style="margin-bottom: 0;">
                        Aktualne przypisania skrótów w systemie Noven (zmiany z kreatora skrótów widoczne są na żywo).
                      </div>
                    </div>
                    <button
                      type="button"
                      class="btn btn-secondary"
                      style="font-size: 12px; white-space: nowrap;"
                      onClick={() => {
                        resetAllShortcuts();
                        toastStore.info('Przywrócono domyślne skróty klawiszowe');
                      }}
                    >
                      Przywróć domyślne
                    </button>
                  </div>

                  <table class="shortcuts-table">
                    <thead>
                      <tr>
                        <th>Akcja</th>
                        <th>Kombinacja</th>
                        <th>Kategoria</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={shortcuts()}>
                        {(sc) => (
                          <tr>
                            <td>{sc.label}</td>
                            <td><kbd>{sc.currentKey}</kbd></td>
                            <td>{sc.category}</td>
                          </tr>
                        )}
                      </For>
                      <tr>
                        <td>Zamknij aktywne okno / modal</td>
                        <td><kbd>Esc</kbd></td>
                        <td>Systemowe</td>
                      </tr>
                    </tbody>
                  </table>
                </Match>

                {/* POMODORO & POWIADOMIENIA DŹWIĘKOWE */}
                <Match when={activeSection() === 'timer'}>
                  <div class="settings-section-title">Timer Pomodoro & Powiadomienia Dźwiękowe</div>
                  <div class="settings-section-desc">
                    Skonfiguruj dźwiękowe powiadomienia Web Audio API o zakończeniu sesji skupienia lub przerw.
                  </div>

                  <div class="settings-group">
                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Dźwięk powiadomienia timera</span>
                        <span class="settings-row-hint">Odtwarzaj subtelny syntetyczny akord dźwiękowy po upływie czasu</span>
                      </div>
                      <label class="switch">
                        <input
                          type="checkbox"
                          checked={pomodoroSoundEnabled()}
                          onChange={(e) => {
                            updateSoundSettings(e.currentTarget.checked, pomodoroSoundType(), pomodoroSoundVolume());
                          }}
                        />
                        <span class="slider"></span>
                      </label>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Profil brzmienia (Dźwięk)</span>
                        <span class="settings-row-hint">Wybierz styl akustyczny lub wgraj własny plik dźwiękowy</span>
                      </div>
                      <div style="display: flex; align-items: center; gap: 8px;">
                        <Show when={pomodoroSoundType() === 'custom'}>
                          <Music size={15} color="#818cf8" />
                        </Show>
                        <select
                          class="form-control"
                          style="width: 220px;"
                          value={pomodoroSoundType()}
                          onChange={(e) => {
                            const newType = e.currentTarget.value as SoundType;
                            updateSoundSettings(pomodoroSoundEnabled(), newType, pomodoroSoundVolume());
                          }}
                        >
                          <option value="chime">Kryształowy Chime (Spokojny)</option>
                          <option value="crystal">Mistyczny Akord (Rezonans)</option>
                          <option value="digital">Elektroniczny Sygnał (Beep)</option>
                          <option value="custom">Własny plik audio (Wgrany)</option>
                        </select>
                      </div>
                    </div>

                    <Show when={pomodoroSoundType() === 'custom'}>
                      <div class="settings-row" style="background: rgba(99, 102, 241, 0.05); padding: 12px 14px; border-radius: 8px; border: 1px dashed rgba(99, 102, 241, 0.25);">
                        <div class="settings-row-info">
                          <span class="settings-row-label" style="display: flex; align-items: center; gap: 6px;">
                            <Music size={14} color="#818cf8" />
                            Plik dźwiękowy alarmu
                          </span>
                          <span class="settings-row-hint">
                            {customSoundFileName() ? `Aktywny plik: ${customSoundFileName()}` : 'Obsługiwane formaty: .mp3, .wav, .ogg, .m4a (maks. 8MB)'}
                          </span>
                        </div>
                        <div style="display: flex; align-items: center; gap: 8px;">
                          <input
                            type="file"
                            id="pomodoro-sound-upload"
                            accept="audio/*,.mp3,.wav,.ogg,.m4a"
                            style="display: none;"
                            onChange={handleAudioFileUpload}
                          />
                          <label
                            for="pomodoro-sound-upload"
                            class="btn btn-secondary"
                            style="cursor: pointer; display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; font-size: 13px;"
                          >
                            <Upload size={13} />
                            <span>{customSoundFileName() ? 'Zmień plik...' : 'Wybierz plik audio...'}</span>
                          </label>
                          <Show when={customSoundFileName()}>
                            <button
                              type="button"
                              class="btn btn-secondary"
                              style="color: #f43f5e; padding: 6px 10px;"
                              title="Usuń własny dźwięk"
                              onClick={() => {
                                removeCustomSound();
                                toastStore.info('Usunięto własny plik audio');
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </Show>
                        </div>
                      </div>
                    </Show>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Głośność dźwięku</span>
                        <span class="settings-row-hint">Aktualny poziom: {Math.round(pomodoroSoundVolume() * 100)}%</span>
                      </div>
                      <div style="display: flex; align-items: center; gap: 10px;">
                        <input
                          type="range"
                          min="0.05"
                          max="1.0"
                          step="0.05"
                          value={pomodoroSoundVolume()}
                          onInput={(e) => {
                            const vol = parseFloat(e.currentTarget.value);
                            updateSoundSettings(pomodoroSoundEnabled(), pomodoroSoundType(), vol);
                          }}
                          style="width: 130px; accent-color: var(--accent, #6366f1);"
                        />
                      </div>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Odsłuch próbny</span>
                        <span class="settings-row-hint">Sprawdź natężenie i profil wybranego dźwięku</span>
                      </div>
                      <button
                        type="button"
                        class="btn btn-secondary"
                        style="display: inline-flex; align-items: center; gap: 6px; padding: 6px 14px;"
                        onClick={() => previewTimerSound()}
                      >
                        <Play size={12} fill="currentColor" />
                        <span>Odtwórz dźwięk testowy</span>
                      </button>
                    </div>
                  </div>

                  <div class="settings-group" style="margin-top: 16px;">
                    <span class="settings-row-label">Cykle Pomodoro (Domyślne)</span>
                    <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-top: 8px;">
                      <div style="padding: 12px; border-radius: 8px; background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.08); text-align: center;">
                        <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase;">Praca (Focus)</div>
                        <div style="font-size: 18px; font-weight: 700; color: #f43f5e; margin-top: 4px;">25 min</div>
                      </div>
                      <div style="padding: 12px; border-radius: 8px; background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.08); text-align: center;">
                        <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase;">Krótka przerwa</div>
                        <div style="font-size: 18px; font-weight: 700; color: #10b981; margin-top: 4px;">5 min</div>
                      </div>
                      <div style="padding: 12px; border-radius: 8px; background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.08); text-align: center;">
                        <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase;">Długa przerwa</div>
                        <div style="font-size: 18px; font-weight: 700; color: #6366f1; margin-top: 4px;">15 min</div>
                      </div>
                    </div>
                  </div>
                </Match>

                {/* AI & INTEGRACJE - NOVEN AI MATRIX */}
                <Match when={activeSection() === 'ai'}>
                  <div class="settings-section-title">AI & Modele Językowe (Novus Engine Matrix)</div>
                  <div class="settings-section-desc">
                    Skonfiguruj lokalne silniki wnioskowania (LM Studio, Ollama) lub chmurowe API dla inteligentnego asystenta Novus.
                  </div>

                  {/* Stat Matrix Pills */}
                  <div class="ai-stat-matrix">
                    <div class="ai-stat-pill active">
                      <Bot size={14} color="var(--accent)" />
                      <span>Silnik: <strong>{
                        settings()!.ai.provider === 'openai_compatible' ? 'LM Studio (Lokalny)' :
                        settings()!.ai.provider === 'ollama' ? 'Ollama (Lokalny)' :
                        settings()!.ai.provider === 'gemini' ? 'Google Gemini (Cloud)' :
                        settings()!.ai.provider === 'openai' ? 'OpenAI (Cloud)' :
                        settings()!.ai.provider === 'deepseek' ? 'DeepSeek (Cloud)' :
                        'OpenRouter (Multi-LLM)'
                      }</strong></span>
                    </div>
                    <div class="ai-stat-pill">
                      <span style={{ color: settings()!.ai.provider === 'openai_compatible' || settings()!.ai.provider === 'ollama' ? '#34d399' : '#60a5fa' }}>●</span>
                      <span>Protokół: <strong>{
                        settings()!.ai.provider === 'openai_compatible' || settings()!.ai.provider === 'ollama'
                          ? 'Local Socket IPC'
                          : 'HTTPS REST / Cloud'
                      }</strong></span>
                    </div>
                    <div class="ai-stat-pill">
                      <Brain size={14} color="#38bdf8" />
                      <span>Kontekst: <strong>{settings()!.ai.context_max_tokens || 8000} tokenów</strong></span>
                    </div>
                  </div>

                  {/* 1) WYBÓR DOSTAWCY - 4 KARTY ZE STITCHA */}
                  <div style={{ 'margin-bottom': '18px' }}>
                    <label class="settings-row-label" style={{ 'font-size': '11px', 'text-transform': 'uppercase', 'letter-spacing': '0.06em', color: 'var(--text-muted)' }}>
                      Wybór Dostawcy Modelu
                    </label>

                    <div class="ai-provider-grid" style={{ 'margin-top': '8px' }}>
                      {/* Card 1: LM Studio */}
                      <button
                        type="button"
                        class={`ai-provider-card ${settings()!.ai.provider === 'openai_compatible' ? 'selected' : ''}`}
                        style={{ 'text-align': 'left', width: '100%' }}
                        onClick={() => {
                          setSettings((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  ai: {
                                    ...prev.ai,
                                    provider: 'openai_compatible',
                                    api_url: 'http://127.0.0.1:1234',
                                  },
                                }
                              : null
                          );
                        }}
                      >
                        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-start', width: '100%' }}>
                          <Monitor size={20} color="#818cf8" />
                          <span class="ai-provider-badge">Domyślny</span>
                        </div>
                        <div>
                          <div class="ai-provider-title">LM Studio (Lokalny)</div>
                          <div class="ai-provider-url">http://127.0.0.1:1234</div>
                          <div class="ai-provider-desc">Zero-latency, offline sandbox i pełna prywatność danych na dysku.</div>
                        </div>
                      </button>

                      {/* Card 2: Ollama */}
                      <button
                        type="button"
                        class={`ai-provider-card ${settings()!.ai.provider === 'ollama' ? 'selected' : ''}`}
                        style={{ 'text-align': 'left', width: '100%' }}
                        onClick={() => {
                          setSettings((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  ai: {
                                    ...prev.ai,
                                    provider: 'ollama',
                                    api_url: 'http://localhost:11434',
                                    model: prev.ai.model || 'llama3',
                                  },
                                }
                              : null
                          );
                        }}
                      >
                        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-start', width: '100%' }}>
                          <Terminal size={20} color="#34d399" />
                          <span class="ai-provider-badge">CLI Daemon</span>
                        </div>
                        <div>
                          <div class="ai-provider-title">Ollama (Lokalny)</div>
                          <div class="ai-provider-url">http://localhost:11434</div>
                          <div class="ai-provider-desc">Obsługa CLI runnera, modeli Llama 3, Qwen i Mistral.</div>
                        </div>
                      </button>

                      {/* Card 3: OpenAI */}
                      <button
                        type="button"
                        class={`ai-provider-card ${settings()!.ai.provider === 'openai' ? 'selected' : ''}`}
                        style={{ 'text-align': 'left', width: '100%' }}
                        onClick={() => {
                          setSettings((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  ai: {
                                    ...prev.ai,
                                    provider: 'openai',
                                    api_url: 'https://api.openai.com/v1',
                                    model: prev.ai.model || 'gpt-4o-mini',
                                  },
                                }
                              : null
                          );
                        }}
                      >
                        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-start', width: '100%' }}>
                          <Cloud size={20} color="#38bdf8" />
                          <span class="ai-provider-badge">Chmura API</span>
                        </div>
                        <div>
                          <div class="ai-provider-title">OpenAI (Cloud)</div>
                          <div class="ai-provider-url">api.openai.com/v1</div>
                          <div class="ai-provider-desc">Oficjalne API z modelami gpt-4o, o1-mini oraz gpt-4o-mini.</div>
                        </div>
                      </button>

                      {/* Card 4: DeepSeek / OpenRouter */}
                      <button
                        type="button"
                        class={`ai-provider-card ${settings()!.ai.provider === 'openrouter' || settings()!.ai.provider === 'deepseek' ? 'selected' : ''}`}
                        style={{ 'text-align': 'left', width: '100%' }}
                        onClick={() => {
                          setSettings((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  ai: {
                                    ...prev.ai,
                                    provider: 'openrouter',
                                    api_url: 'https://openrouter.ai/api/v1',
                                    model: prev.ai.model || 'deepseek/deepseek-chat',
                                  },
                                }
                              : null
                          );
                        }}
                      >
                        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-start', width: '100%' }}>
                          <Zap size={20} color="#f59e0b" />
                          <span class="ai-provider-badge">Brama Multi-LLM</span>
                        </div>
                        <div>
                          <div class="ai-provider-title">DeepSeek / OpenRouter</div>
                          <div class="ai-provider-url">openrouter.ai/api/v1</div>
                          <div class="ai-provider-desc">Wsparcie dla deepseek-chat, claude-3.5 oraz setek modeli open-source.</div>
                        </div>
                      </button>
                      {/* Card 5: Google Gemini */}
                      <button
                        type="button"
                        class={`ai-provider-card ${settings()!.ai.provider === 'gemini' ? 'selected' : ''}`}
                        style={{ 'text-align': 'left', width: '100%' }}
                        onClick={() => {
                          setSettings((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  ai: {
                                    ...prev.ai,
                                    provider: 'gemini',
                                    api_url: 'https://generativelanguage.googleapis.com/v1beta/openai',
                                    model: 'gemini-3.8-flash',
                                  },
                                }
                              : null
                          );
                        }}
                      >
                        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'flex-start', width: '100%' }}>
                          <Sparkles size={20} color="#a78bfa" />
                          <span class="ai-provider-badge">Google AI</span>
                        </div>
                        <div>
                          <div class="ai-provider-title">Google Gemini API</div>
                          <div class="ai-provider-url">generativelanguage.googleapis.com</div>
                          <div class="ai-provider-desc">Szybkie i ekonomiczne modele gemini-3.8-flash oraz gemini-pro z AI Studio.</div>
                        </div>
                      </button>
                    </div>
                  </div>

                  {/* 2) FORMULARZ PARAMETRÓW */}
                  <div class="settings-group" style={{ background: 'var(--bg-primary)', padding: '16px', 'border-radius': 'var(--radius-md)', border: '1px solid var(--border)' }}>
                    <div class="settings-row" style={{ 'padding-top': 0 }}>
                      <div class="settings-row-info">
                        <span class="settings-row-label">Aktywuj asystenta AI</span>
                        <span class="settings-row-hint">Włącz autonomiczne podpowiedzi, dekompozycję zadań i czat Novus</span>
                      </div>
                      <label class="switch">
                        <input
                          type="checkbox"
                          checked={settings()!.ai.enabled}
                          onChange={(e) => {
                            const val = e.currentTarget.checked;
                            setSettings((prev) =>
                              prev ? { ...prev, ai: { ...prev.ai, enabled: val } } : null
                            );
                          }}
                        />
                        <span class="slider"></span>
                      </label>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Adres URL API (Base Endpoint)</span>
                        <span class="settings-row-hint">Socket serwera LLM (np. http://127.0.0.1:1234 dla LM Studio)</span>
                      </div>
                      <input
                        type="text"
                        class="form-control"
                        style="width: 280px; font-family: var(--font-mono, monospace); font-size: 12px;"
                        value={settings()!.ai.api_url}
                        onInput={(e) => {
                          const val = e.currentTarget.value;
                          setSettings((prev) =>
                            prev ? { ...prev, ai: { ...prev.ai, api_url: val } } : null
                          );
                        }}
                      />
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Klucz API / Token Autoryzacji</span>
                        <span class="settings-row-hint">Wymagany dla OpenAI/DeepSeek (opcjonalny dla lokalnego LM Studio / Ollama)</span>
                      </div>
                      <div class="ai-key-input-wrapper" style="width: 280px;">
                        <input
                          type={showApiKey() ? 'text' : 'password'}
                          class="form-control"
                          style="width: 100%; padding-right: 32px; font-family: var(--font-mono, monospace); font-size: 12px;"
                          placeholder={settings()!.ai.provider === 'openai_compatible' || settings()!.ai.provider === 'ollama' ? 'Lokalny socket nie wymaga klucza' : 'sk-...'}
                          value={settings()!.ai.api_key}
                          onInput={(e) => {
                            const val = e.currentTarget.value;
                            setSettings((prev) =>
                              prev ? { ...prev, ai: { ...prev.ai, api_key: val } } : null
                            );
                          }}
                        />
                        <button
                          type="button"
                          class="ai-key-toggle-btn"
                          onClick={() => setShowApiKey(!showApiKey())}
                          title={showApiKey() ? 'Ukryj klucz API' : 'Pokaż klucz API'}
                        >
                          <Show when={showApiKey()} fallback={<Eye size={14} />}><EyeOff size={14} /></Show>
                        </button>
                      </div>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Identyfikator Modelu (Model ID)</span>
                        <span class="settings-row-hint">Wybierz lub wpisz nazwę załadowanego modelu (pozostaw puste dla domyślnego w LM Studio)</span>
                        <div style={{ display: 'flex', gap: '6px', 'margin-top': '4px', 'flex-wrap': 'wrap' }}>
                          <For each={['llama-3.2', 'qwen2.5', 'gpt-4o-mini', 'deepseek-chat']}>
                            {(preset) => (
                              <button
                                type="button"
                                style={{
                                  padding: '2px 8px',
                                  'font-size': '10px',
                                  'font-family': 'var(--font-mono, monospace)',
                                  background: 'rgba(255, 255, 255, 0.04)',
                                  border: '1px solid var(--border)',
                                  'border-radius': '4px',
                                  color: 'var(--text-secondary)',
                                  cursor: 'pointer',
                                }}
                                onClick={() => {
                                  setSettings((prev) =>
                                    prev ? { ...prev, ai: { ...prev.ai, model: preset } } : null
                                  );
                                }}
                              >
                                + {preset}
                              </button>
                            )}
                          </For>
                        </div>
                      </div>
                      <input
                        type="text"
                        class="form-control"
                        style="width: 220px; font-family: var(--font-mono, monospace); font-size: 12px;"
                        value={settings()!.ai.model}
                        placeholder="np. gemma-2, llama3 lub puste"
                        onInput={(e) => {
                          const val = e.currentTarget.value;
                          setSettings((prev) =>
                            prev ? { ...prev, ai: { ...prev.ai, model: val } } : null
                          );
                        }}
                      />
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Temperatura próbkowania ({settings()!.ai.temperature})</span>
                        <span class="settings-row-hint">0.0 (deterministyczny, ścisły) do 1.0 (kreatywny, swobodny)</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        style="width: 160px; accent-color: var(--accent);"
                        value={settings()!.ai.temperature}
                        onInput={(e) => {
                          const val = parseFloat(e.currentTarget.value);
                          setSettings((prev) =>
                            prev ? { ...prev, ai: { ...prev.ai, temperature: val } } : null
                          );
                        }}
                      />
                    </div>

                    {/* Przycisk Testu Połączenia */}
                    <div style="margin-top: 18px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px;">
                      <div style={{ 'font-size': '12px', color: 'var(--text-muted)' }}>
                        Test weryfikuje połączenie HTTP z lokalnym serwerem AI oraz odpowiedź modelu
                      </div>
                      <button
                        type="button"
                        class="btn btn-primary"
                        style={{
                          display: 'flex',
                          'align-items': 'center',
                          gap: '8px',
                        }}
                        disabled={isTestingAi()}
                        onClick={handleTestAiConnection}
                      >
                        <Zap size={14} /> {isTestingAi() ? 'Testowanie w toku...' : 'Przetestuj połączenie z modelem'}
                      </button>
                    </div>

                    {/* Konsola Diagnostyczna Live Response */}
                    <Show when={aiConsoleLog()}>
                      {(log) => (
                        <div class="ai-diagnostic-console">
                          <div class="ai-diagnostic-header">
                            <span>KONSOLA DIAGNOSTYCZNA AI [{log().time}]</span>
                            <span class={log().type === 'success' ? 'ai-diagnostic-success' : log().type === 'error' ? 'ai-diagnostic-error' : 'ai-diagnostic-prompt'}>
                              {log().status}
                            </span>
                          </div>
                          <div class="ai-diagnostic-body">
                            <div class="ai-diagnostic-prompt">&gt; {log().command}</div>
                            <div class={log().type === 'success' ? 'ai-diagnostic-success' : log().type === 'error' ? 'ai-diagnostic-error' : 'ai-diagnostic-text'}>
                              {log().details}
                            </div>
                          </div>
                        </div>
                      )}
                    </Show>
                  </div>

                  {/* 3) INTEGRACJA GOOGLE CALENDAR (OAuth 2.0 PKCE) */}
                  <div
                    class="settings-group"
                    style={{
                      'margin-top': '16px',
                      background: 'var(--bg-primary)',
                      padding: '16px',
                      'border-radius': 'var(--radius-md)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        'align-items': 'center',
                        'justify-content': 'space-between',
                        gap: '10px',
                        'flex-wrap': 'wrap',
                        'margin-bottom': '10px',
                      }}
                    >
                      <div class="settings-row-info">
                        <span class="settings-row-label">Google Calendar (OAuth 2.0 PKCE S256)</span>
                        <span class="settings-row-hint">
                          Podgląd gotowości konfiguracji — brak zapisanych sekretów w aplikacji
                        </span>
                      </div>
                      <span
                        style={{
                          'font-size': '11px',
                          'font-family': 'var(--font-mono, monospace)',
                          padding: '2px 8px',
                          'border-radius': 'var(--radius-sm)',
                          border: `1px solid ${gcalValidation().valid ? 'var(--success)' : 'var(--border)'}`,
                          color: gcalValidation().valid ? 'var(--success)' : 'var(--text-secondary)',
                          background: 'var(--bg-secondary)',
                        }}
                      >
                        {gcalReadiness().label}
                      </span>
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">OAuth Client ID (Desktop App)</span>
                        <span class="settings-row-hint">
                          Redirect URI: <code>{buildGoogleRedirectUri(gcalLoopbackPort())}</code>
                        </span>
                      </div>
                      <input
                        type="text"
                        class="form-control"
                        style="width: 280px; font-family: var(--font-mono, monospace); font-size: 12px;"
                        placeholder="...apps.googleusercontent.com"
                        value={gcalClientId()}
                        onInput={(e) => setGcalClientId(e.currentTarget.value)}
                      />
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Port Loopback</span>
                        <span class="settings-row-hint">Lokalny port dla callbacku OAuth (1–65535)</span>
                      </div>
                      <input
                        type="number"
                        class="form-control"
                        style="width: 110px; font-family: var(--font-mono, monospace); font-size: 12px;"
                        min={1}
                        max={65535}
                        value={gcalLoopbackPort()}
                        onInput={(e) => {
                          const parsed = parseInt(e.currentTarget.value, 10);
                          if (!Number.isNaN(parsed)) {
                            setGcalLoopbackPort(parsed);
                          }
                        }}
                      />
                    </div>

                    <div class="settings-row">
                      <div class="settings-row-info">
                        <span class="settings-row-label">Strategia konfliktów</span>
                        <span class="settings-row-hint">
                          {CONFLICT_STRATEGY_OPTIONS.find((o) => o.value === gcalConflictStrategy())?.description}
                        </span>
                      </div>
                      <select
                        class="form-control"
                        style="width: 240px;"
                        value={gcalConflictStrategy()}
                        onChange={(e) =>
                          setGcalConflictStrategy(e.currentTarget.value as ConflictResolutionStrategy)
                        }
                      >
                        <For each={CONFLICT_STRATEGY_OPTIONS}>
                          {(opt) => <option value={opt.value}>{opt.label}</option>}
                        </For>
                      </select>
                    </div>

                    <div
                      style={{
                        'margin-top': '8px',
                        'font-size': '11.5px',
                        color: gcalValidation().valid ? 'var(--success)' : 'var(--text-muted)',
                      }}
                    >
                      {gcalReadiness().detail}
                    </div>
                  </div>
                </Match>

                {/* O PROGRAMIE */}
                <Match when={activeSection() === 'about'}>
                  <div class="settings-section-title">O Aplikacji Noven</div>
                  <div class="settings-section-desc">
                    Lekka, ultraszybka i spójna platforma do zarządzania projektami i wiedzą.
                  </div>

                  <div style="padding: 16px; background-color: var(--bg-primary); border-radius: var(--radius-md); border: 1px solid var(--border); display: flex; flex-direction: column; gap: 8px;">
                    <div style="font-weight: 700; font-size: 16px; color: var(--accent);">Noven Open Beta v{appVersion()} Desktop</div>
                    <div style="margin-top: 10px; font-size: 12px; line-height: 1.55; color: var(--text-secondary);">
                      <div><strong>Autor bazowy:</strong> Damian (ItlumNaimad) • Oficjalne wydania: <strong>GitHub Releases</strong></div>
                      <div style="margin-top: 8px; padding: 8px 10px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px solid var(--border);">
                        <strong>Licencja (Noven Non-Commercial Source-Available v1.0):</strong><br />
                        • Wyłącznie do użytku osobistego i niekomercyjnego (zakaz zarabiania i komercjalizacji).<br />
                        • Modyfikacje dozwolone wyłącznie z wyraźnym oznaczeniem autora bazowego (Damian / ItlumNaimad).<br />
                        • Zakaz redystrybucji aplikacji oraz instalatorów w innych miejscach / mirrorach.<br />
                        • Zakaz podszywania się pod autorstwo oryginalnej aplikacji (szczegóły w pliku <code>LICENSE</code>).
                      </div>
                      <div style="margin-top: 8px; padding: 8px 10px; border-radius: 8px; background: rgba(99,102,241,0.08); border: 1px solid rgba(99,102,241,0.25);">
                        <strong>Narzędzia dla Agentów AI i CLI:</strong><br />
                        • <strong>Noven MCP Server v2.1.0</strong> (51 narzędzi, 3 zasoby): <code>mcp-server/index.js</code> (instalacja: <code>node mcp-server/setup-clients.js</code>)<br />
                        • <strong>Skill NovenText (.nvt):</strong> <code>.agents/skills/noven-text/SKILL.md</code> lub zasób MCP <code>noven://nvt-syntax</code><br />
                        • Pełny przewodnik: <code>docs/AI_AGENTS_AND_MCP.md</code>
                      </div>
                    </div>
                    <div style="color: var(--text-secondary); font-size: 13px;">
                      Format NovumText (.nvt) | Silnik SQLite | Rust Backend | SolidJS Frontend | Tauri v2
                    </div>
                    <div style="color: var(--text-muted); font-size: 12px; margin-top: 8px;">
                      Architektura offline-first zapewniająca całkowitą suwerenność danych na Twoim dysku lokalnym.
                    </div>
                  </div>
                </Match>
              </Switch>
            </div>
          </div>

          <div class="settings-footer">
            <div class="settings-footer-left">
              <button type="button" class="btn btn-secondary" onClick={handleReset}>
                Przywróć domyślne
              </button>
            </div>

            <div class="settings-footer-right">
              <button type="button" class="btn btn-secondary" onClick={props.onClose}>
                Zamknij
              </button>
              <button type="button" class="btn btn-primary" onClick={handleSave} disabled={isSaving()}>
                {isSaving() ? 'Zapisywanie...' : 'Zapisz ustawienia'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Show>
  );
};

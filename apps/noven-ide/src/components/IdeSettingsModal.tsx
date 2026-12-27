import {
  type Component,
  For,
  Show,
  createEffect,
  createSignal,
  onCleanup,
} from 'solid-js';
import { THEMES } from '@noven/ui-tokens';
import Check from 'lucide-solid/icons/check';
import CodeXml from 'lucide-solid/icons/code-xml';
import Eye from 'lucide-solid/icons/eye';
import Folder from 'lucide-solid/icons/folder';
import FolderPlus from 'lucide-solid/icons/folder-plus';
import Moon from 'lucide-solid/icons/moon';
import Palette from 'lucide-solid/icons/palette';
import RotateCcw from 'lucide-solid/icons/rotate-ccw';
import Settings from 'lucide-solid/icons/settings';
import Sparkles from 'lucide-solid/icons/sparkles';
import Sun from 'lucide-solid/icons/sun';
import TerminalIcon from 'lucide-solid/icons/square-terminal';
import Trash from 'lucide-solid/icons/trash';
import X from 'lucide-solid/icons/x';
import { ideApi } from '../services/ideApi';
import { ideStore } from '../stores/ideStore';

export type IdeSettingsTab = 'view' | 'editor' | 'terminal' | 'appearance';

export interface IdeSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

const EDITOR_FONT_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'mono', label: 'JetBrains Mono (mono)' },
  { value: 'Fira Code', label: 'Fira Code' },
  { value: 'Cascadia Code', label: 'Cascadia Code' },
  { value: 'Consolas', label: 'Consolas' },
  { value: 'sans', label: 'Inter (sans)' },
];

const TERMINAL_FONT_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'JetBrains Mono', label: 'JetBrains Mono' },
  { value: 'Cascadia Code', label: 'Cascadia Code' },
  { value: 'Fira Code', label: 'Fira Code' },
  { value: 'Consolas', label: 'Consolas' },
  { value: 'monospace', label: 'System monospace' },
];

const THEME_OPTIONS: ReadonlyArray<{
  id: 'dark' | 'midnight' | 'light';
  label: string;
  description: string;
}> = [
  { id: 'dark', label: 'Dark', description: 'Domyślny ciemny motyw Noven' },
  { id: 'midnight', label: 'Midnight', description: 'Głęboki kontrast OLED' },
  { id: 'light', label: 'Light', description: 'Jasny motyw do pracy w dzień' },
];

const NAV_TABS: ReadonlyArray<{ id: IdeSettingsTab; label: string }> = [
  { id: 'view', label: 'Widok' },
  { id: 'editor', label: 'Edytor' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'appearance', label: 'Motyw & Języki' },
];

interface ToggleRowProps {
  testId: string;
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

const ToggleRow: Component<ToggleRowProps> = (props) => {
  return (
    <div
      style={{
        display: 'flex',
        'align-items': 'center',
        'justify-content': 'space-between',
        gap: '16px',
        padding: '10px 12px',
        'border-radius': 'var(--radius-sm, 6px)',
        border: '1px solid var(--border)',
        background: 'var(--bg-primary)',
      }}
    >
      <div style={{ display: 'flex', 'flex-direction': 'column', gap: '2px', 'min-width': '0' }}>
        <span
          style={{
            'font-size': '13px',
            'font-weight': '500',
            color: 'var(--text-primary)',
          }}
        >
          {props.label}
        </span>
        <Show when={props.description}>
          <span style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>
            {props.description}
          </span>
        </Show>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={props.checked}
        aria-label={props.label}
        data-testid={props.testId}
        onClick={() => props.onChange(!props.checked)}
        style={{
          position: 'relative',
          width: '38px',
          height: '22px',
          'border-radius': '999px',
          border: `1px solid ${props.checked ? 'var(--accent)' : 'var(--border)'}`,
          background: props.checked ? 'var(--accent)' : 'var(--bg-tertiary)',
          transition: 'background 0.15s ease, border-color 0.15s ease',
          'flex-shrink': '0',
          cursor: 'pointer',
          padding: '0',
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: '2px',
            left: props.checked ? '18px' : '2px',
            width: '16px',
            height: '16px',
            'border-radius': '50%',
            background: '#ffffff',
            'box-shadow': '0 1px 2px rgba(0, 0, 0, 0.35)',
            transition: 'left 0.15s ease',
          }}
        />
      </button>
    </div>
  );
};

function renderTabIcon(tabId: IdeSettingsTab) {
  if (tabId === 'view') return <Eye size={14} />;
  if (tabId === 'editor') return <CodeXml size={14} />;
  if (tabId === 'terminal') return <TerminalIcon size={14} />;
  return <Palette size={14} />;
}

function renderThemeIcon(themeId: 'dark' | 'midnight' | 'light') {
  if (themeId === 'light') return <Sun size={14} />;
  if (themeId === 'midnight') return <Sparkles size={14} />;
  return <Moon size={14} />;
}

function getThemeSwatches(themeId: 'dark' | 'midnight' | 'light'): string[] {
  const colors = THEMES[themeId]?.colors ?? THEMES.dark.colors;
  return [
    colors['--bg-primary'] ?? '#131316',
    colors['--bg-secondary'] ?? '#1f1f22',
    colors['--border'] ?? '#2a2a3a',
    colors['--text-primary'] ?? '#e4e1e6',
  ];
}

function safeScanRoots(): string[] {
  try {
    const roots = ideStore.projectScanRoots?.();
    return Array.isArray(roots) ? roots : [];
  } catch {
    return [];
  }
}

function safeAddScanRoot(path: string): void {
  try {
    ideStore.addProjectScanRoot?.(path);
  } catch {
    // Non-fatal fallback
  }
}

function safeRemoveScanRoot(path: string): void {
  try {
    ideStore.removeProjectScanRoot?.(path);
  } catch {
    // Non-fatal fallback
  }
}

function safeDiscoverLocalProjects(): Promise<unknown> {
  try {
    const fn = ideStore.discoverLocalProjects;
    if (typeof fn !== 'function') return Promise.resolve([]);
    return Promise.resolve(fn()).catch(() => []);
  } catch {
    return Promise.resolve([]);
  }
}

export const IdeSettingsModal: Component<IdeSettingsModalProps> = (props) => {
  const [activeTab, setActiveTab] = createSignal<IdeSettingsTab>('view');
  const [pickingScanRoot, setPickingScanRoot] = createSignal(false);
  const [scanRootError, setScanRootError] = createSignal<string | null>(null);

  const handleAddScanRoot = async () => {
    if (pickingScanRoot()) return;
    setScanRootError(null);
    setPickingScanRoot(true);
    try {
      const picked = await ideApi.pickWorkspaceFolder();
      if (!picked) return;
      safeAddScanRoot(picked);
      void safeDiscoverLocalProjects();
    } catch (err) {
      setScanRootError(err instanceof Error ? err.message : String(err));
    } finally {
      setPickingScanRoot(false);
    }
  };

  const handleRemoveScanRoot = (root: string) => {
    setScanRootError(null);
    safeRemoveScanRoot(root);
    void safeDiscoverLocalProjects();
  };

  createEffect(() => {
    if (!props.open || typeof window === 'undefined') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        props.onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    onCleanup(() => {
      window.removeEventListener('keydown', handleKeyDown);
    });
  });

  const handleBackdropClick = (event: MouseEvent) => {
    if (event.target === event.currentTarget) {
      props.onClose();
    }
  };

  const sectionLabelStyle = {
    'font-size': '11px',
    'font-weight': '600',
    'text-transform': 'uppercase' as const,
    'letter-spacing': '0.05em',
    color: 'var(--text-muted)',
    'margin-bottom': '2px',
  };

  const fieldCardStyle = {
    display: 'flex',
    'flex-direction': 'column' as const,
    gap: '8px',
    padding: '10px 12px',
    'border-radius': 'var(--radius-sm, 6px)',
    border: '1px solid var(--border)',
    background: 'var(--bg-primary)',
  };

  const selectStyle = {
    width: '100%',
    padding: '6px 10px',
    'border-radius': 'var(--radius-sm, 6px)',
    border: '1px solid var(--border)',
    background: 'var(--bg-secondary)',
    color: 'var(--text-primary)',
    'font-size': '12px',
    'font-family': 'inherit',
  };

  return (
    <Show when={props.open}>
      <div
        class="ide-settings-backdrop"
        data-testid="ide-settings-backdrop"
        onClick={handleBackdropClick}
        style={{
          position: 'fixed',
          inset: '0',
          'z-index': 'var(--z-modal, 1150)',
          display: 'flex',
          'align-items': 'center',
          'justify-content': 'center',
          padding: '16px',
          background: 'var(--bg-overlay, rgba(0, 0, 0, 0.65))',
          'backdrop-filter': 'blur(4px)',
        }}
      >
        <div
          class="ide-settings-modal"
          data-testid="ide-settings-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Ustawienia IDE"
          style={{
            width: 'min(720px, calc(100vw - 32px))',
            height: 'min(540px, 84vh)',
            display: 'flex',
            'flex-direction': 'column',
            overflow: 'hidden',
            'border-radius': 'var(--radius-lg, 12px)',
            border: '1px solid var(--border)',
            background: 'var(--bg-secondary)',
            color: 'var(--text-primary)',
            'box-shadow': 'var(--shadow-modal, 0 24px 64px rgba(0, 0, 0, 0.6))',
            'font-family': 'var(--font-ui, inherit)',
          }}
        >
          {/* Header */}
          <header
            style={{
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'space-between',
              gap: '12px',
              padding: '12px 16px',
              background: 'var(--bg-tertiary)',
              'border-bottom': '1px solid var(--border)',
              'flex-shrink': '0',
            }}
          >
            <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
              <Settings size={16} />
              <span style={{ 'font-size': '14px', 'font-weight': '600' }}>Ustawienia IDE</span>
            </div>
            <button
              type="button"
              data-testid="ide-settings-close-btn"
              title="Zamknij (Escape)"
              aria-label="Zamknij ustawienia"
              onClick={() => props.onClose()}
              style={{
                display: 'inline-flex',
                'align-items': 'center',
                'justify-content': 'center',
                width: '28px',
                height: '28px',
                'border-radius': '6px',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              <X size={15} />
            </button>
          </header>

          {/* Main layout: Sidebar + Content */}
          <div style={{ display: 'flex', flex: '1', 'min-height': '0', overflow: 'hidden' }}>
            <nav
              aria-label="Kategorie ustawień"
              style={{
                width: '188px',
                'flex-shrink': '0',
                padding: '10px 8px',
                display: 'flex',
                'flex-direction': 'column',
                gap: '4px',
                background: 'var(--bg-primary)',
                'border-right': '1px solid var(--border)',
              }}
            >
              <For each={NAV_TABS}>
                {(tab) => {
                  const isActive = () => activeTab() === tab.id;
                  return (
                    <button
                      type="button"
                      data-testid={`ide-settings-tab-${tab.id}`}
                      aria-current={isActive() ? 'page' : undefined}
                      onClick={() => setActiveTab(tab.id)}
                      style={{
                        display: 'flex',
                        'align-items': 'center',
                        gap: '8px',
                        width: '100%',
                        padding: '8px 10px',
                        'border-radius': 'var(--radius-sm, 6px)',
                        'text-align': 'left',
                        'font-size': '12px',
                        'font-weight': isActive() ? '600' : '500',
                        border: isActive()
                          ? '1px solid var(--accent)'
                          : '1px solid transparent',
                        background: isActive() ? 'var(--bg-tertiary)' : 'transparent',
                        color: isActive() ? 'var(--text-primary)' : 'var(--text-secondary)',
                        cursor: 'pointer',
                      }}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          color: isActive() ? 'var(--accent)' : 'var(--text-muted)',
                        }}
                      >
                        {renderTabIcon(tab.id)}
                      </span>
                      <span>{tab.label}</span>
                    </button>
                  );
                }}
              </For>
            </nav>

            <div
              style={{
                flex: '1',
                'min-width': '0',
                'overflow-y': 'auto',
                padding: '16px 20px',
                display: 'flex',
                'flex-direction': 'column',
                gap: '12px',
              }}
            >
              {/* Widok */}
              <Show when={activeTab() === 'view'}>
                <div style={sectionLabelStyle}>Widok i układ</div>

                <div style={fieldCardStyle}>
                  <div
                    style={{
                      display: 'flex',
                      'align-items': 'center',
                      'justify-content': 'space-between',
                      gap: '8px',
                    }}
                  >
                    <label
                      for="ide-settings-ui-zoom"
                      style={{
                        'font-size': '13px',
                        'font-weight': '500',
                        color: 'var(--text-primary)',
                      }}
                    >
                      Powiększenie interfejsu
                    </label>
                    <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                      <span
                        data-testid="settings-zoom-value"
                        style={{
                          'font-size': '12px',
                          'font-family': 'var(--font-mono, monospace)',
                          color: 'var(--text-secondary)',
                          'min-width': '40px',
                          'text-align': 'right',
                        }}
                      >
                        {Math.round(ideStore.uiZoom() * 100)}%
                      </span>
                      <button
                        type="button"
                        data-testid="settings-zoom-reset"
                        title="Resetuj do 100%"
                        onClick={() => ideStore.setUiZoom(1.0)}
                        style={{
                          display: 'inline-flex',
                          'align-items': 'center',
                          gap: '4px',
                          padding: '3px 7px',
                          'border-radius': '4px',
                          border: '1px solid var(--border)',
                          background: 'var(--bg-secondary)',
                          color: 'var(--text-secondary)',
                          'font-size': '11px',
                          cursor: 'pointer',
                        }}
                      >
                        <RotateCcw size={11} />
                        <span>100%</span>
                      </button>
                    </div>
                  </div>
                  <input
                    id="ide-settings-ui-zoom"
                    data-testid="settings-zoom-range"
                    type="range"
                    min={80}
                    max={150}
                    step={5}
                    value={Math.round(ideStore.uiZoom() * 100)}
                    onInput={(e) => ideStore.setUiZoom(Number(e.currentTarget.value) / 100)}
                    style={{ width: '100%', 'accent-color': 'var(--accent)' }}
                  />
                </div>

                <ToggleRow
                  testId="settings-toggle-tabs"
                  label="Wyświetlaj zakładki plików"
                  description="Pokazuje pasek otwartych plików nad edytorem"
                  checked={ideStore.showTabs()}
                  onChange={(next) => ideStore.setShowTabs(next)}
                />
                <ToggleRow
                  testId="settings-toggle-context-hud"
                  label="Panel Context HUD"
                  description="Boczny panel kontekstu projektu, zadań i blokad"
                  checked={ideStore.showContextHud()}
                  onChange={(next) => ideStore.setShowContextHud(next)}
                />
                <ToggleRow
                  testId="settings-toggle-statusbar"
                  label="Pasek statusu"
                  description="Dolny pasek z informacjami o synchronizacji i gałęzi Git"
                  checked={ideStore.showStatusBar()}
                  onChange={(next) => ideStore.setShowStatusBar(next)}
                />

                <div style={{ ...sectionLabelStyle, 'margin-top': '8px' }}>
                  Katalogi skanowania projektów
                </div>

                <div style={fieldCardStyle} data-testid="settings-scan-roots-section">
                  <div
                    style={{
                      display: 'flex',
                      'align-items': 'flex-start',
                      'justify-content': 'space-between',
                      gap: '12px',
                    }}
                  >
                    <span style={{ 'font-size': '11px', color: 'var(--text-muted)', 'line-height': '1.45' }}>
                      Standardowe katalogi systemowe (Documents, Projects, source/repos, Desktop) są
                      skanowane automatycznie razem z poniższymi katalogami użytkownika.
                    </span>
                    <button
                      type="button"
                      data-testid="settings-add-scan-root-btn"
                      disabled={pickingScanRoot()}
                      onClick={() => void handleAddScanRoot()}
                      style={{
                        display: 'inline-flex',
                        'align-items': 'center',
                        gap: '6px',
                        padding: '6px 10px',
                        'border-radius': 'var(--radius-sm, 6px)',
                        border: '1px solid var(--accent)',
                        background: 'var(--accent)',
                        color: '#ffffff',
                        'font-size': '12px',
                        'font-weight': '500',
                        'flex-shrink': '0',
                        cursor: pickingScanRoot() ? 'wait' : 'pointer',
                        opacity: pickingScanRoot() ? '0.7' : '1',
                      }}
                    >
                      <FolderPlus size={13} />
                      <span>Dodaj katalog</span>
                    </button>
                  </div>

                  <Show when={scanRootError()}>
                    {(msg) => (
                      <div
                        role="alert"
                        data-testid="settings-scan-roots-error"
                        style={{
                          padding: '6px 10px',
                          'border-radius': '5px',
                          'font-size': '11px',
                          border: '1px solid rgba(244, 63, 94, 0.45)',
                          background: 'rgba(244, 63, 94, 0.12)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {msg()}
                      </div>
                    )}
                  </Show>

                  <Show
                    when={safeScanRoots().length > 0}
                    fallback={
                      <div
                        data-testid="settings-scan-roots-empty"
                        style={{
                          padding: '8px 10px',
                          'border-radius': '5px',
                          border: '1px dashed var(--border)',
                          color: 'var(--text-muted)',
                          'font-size': '11px',
                        }}
                      >
                        Brak dodatkowych katalogów użytkownika.
                      </div>
                    }
                  >
                    <div
                      style={{
                        display: 'flex',
                        'flex-direction': 'column',
                        gap: '6px',
                      }}
                    >
                      <For each={safeScanRoots()}>
                        {(root, index) => (
                          <div
                            data-testid={`settings-scan-root-row-${index()}`}
                            style={{
                              display: 'flex',
                              'align-items': 'center',
                              'justify-content': 'space-between',
                              gap: '8px',
                              padding: '6px 10px',
                              'border-radius': '5px',
                              border: '1px solid var(--border)',
                              background: 'var(--bg-secondary)',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                'align-items': 'center',
                                gap: '7px',
                                'min-width': '0',
                                flex: '1',
                              }}
                            >
                              <Folder
                                size={13}
                                style={{ color: 'var(--text-muted)', 'flex-shrink': '0' }}
                              />
                              <span
                                title={root}
                                style={{
                                  'font-size': '12px',
                                  'font-family': 'var(--font-mono, monospace)',
                                  color: 'var(--text-primary)',
                                  'white-space': 'nowrap',
                                  overflow: 'hidden',
                                  'text-overflow': 'ellipsis',
                                }}
                              >
                                {root}
                              </span>
                            </div>
                            <button
                              type="button"
                              data-testid={`settings-remove-scan-root-${index()}`}
                              title={`Usuń katalog ${root}`}
                              aria-label={`Usuń katalog ${root}`}
                              onClick={() => handleRemoveScanRoot(root)}
                              style={{
                                display: 'inline-flex',
                                'align-items': 'center',
                                'justify-content': 'center',
                                width: '24px',
                                height: '24px',
                                'border-radius': '5px',
                                border: '1px solid var(--border)',
                                background: 'var(--bg-primary)',
                                color: 'var(--text-muted)',
                                cursor: 'pointer',
                                'flex-shrink': '0',
                              }}
                            >
                              <Trash size={12} />
                            </button>
                          </div>
                        )}
                      </For>
                    </div>
                  </Show>
                </div>
              </Show>

              {/* Edytor */}
              <Show when={activeTab() === 'editor'}>
                <div style={sectionLabelStyle}>Ustawienia edytora</div>

                <div style={fieldCardStyle}>
                  <label
                    for="ide-settings-editor-font"
                    style={{ 'font-size': '13px', 'font-weight': '500' }}
                  >
                    Czcionka edytora
                  </label>
                  <select
                    id="ide-settings-editor-font"
                    data-testid="settings-editor-font"
                    value={ideStore.editorFontFamily()}
                    onChange={(e) => ideStore.setEditorFontFamily(e.currentTarget.value)}
                    style={selectStyle}
                  >
                    <For each={EDITOR_FONT_OPTIONS}>
                      {(opt) => <option value={opt.value}>{opt.label}</option>}
                    </For>
                  </select>
                </div>

                <div style={fieldCardStyle}>
                  <div
                    style={{
                      display: 'flex',
                      'align-items': 'center',
                      'justify-content': 'space-between',
                    }}
                  >
                    <label
                      for="ide-settings-editor-font-size"
                      style={{ 'font-size': '13px', 'font-weight': '500' }}
                    >
                      Rozmiar czcionki
                    </label>
                    <span
                      data-testid="settings-editor-font-size-value"
                      style={{
                        'font-size': '12px',
                        'font-family': 'var(--font-mono, monospace)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {ideStore.editorFontSize()} px
                    </span>
                  </div>
                  <input
                    id="ide-settings-editor-font-size"
                    data-testid="settings-editor-font-size"
                    type="range"
                    min={11}
                    max={24}
                    step={1}
                    value={ideStore.editorFontSize()}
                    onInput={(e) => ideStore.setEditorFontSize(Number(e.currentTarget.value))}
                    style={{ width: '100%', 'accent-color': 'var(--accent)' }}
                  />
                </div>

                <ToggleRow
                  testId="settings-toggle-word-wrap"
                  label="Zawijanie wierszy"
                  description="Zawija długie linie tekstu w obrębie szerokości edytora"
                  checked={ideStore.editorWordWrap()}
                  onChange={(next) => ideStore.setEditorWordWrap(next)}
                />
                <ToggleRow
                  testId="settings-toggle-line-numbers"
                  label="Numery linii"
                  description="Wyświetla numerację wierszy po lewej stronie edytora"
                  checked={ideStore.editorLineNumbers()}
                  onChange={(next) => ideStore.setEditorLineNumbers(next)}
                />
              </Show>

              {/* Terminal */}
              <Show when={activeTab() === 'terminal'}>
                <div style={sectionLabelStyle}>Ustawienia terminala</div>

                <div style={fieldCardStyle}>
                  <label
                    for="ide-settings-terminal-font"
                    style={{ 'font-size': '13px', 'font-weight': '500' }}
                  >
                    Czcionka terminala
                  </label>
                  <select
                    id="ide-settings-terminal-font"
                    data-testid="settings-terminal-font"
                    value={ideStore.terminalFontFamily()}
                    onChange={(e) => ideStore.setTerminalFontFamily(e.currentTarget.value)}
                    style={selectStyle}
                  >
                    <For each={TERMINAL_FONT_OPTIONS}>
                      {(opt) => <option value={opt.value}>{opt.label}</option>}
                    </For>
                  </select>
                </div>

                <div style={fieldCardStyle}>
                  <div
                    style={{
                      display: 'flex',
                      'align-items': 'center',
                      'justify-content': 'space-between',
                    }}
                  >
                    <label
                      for="ide-settings-terminal-font-size"
                      style={{ 'font-size': '13px', 'font-weight': '500' }}
                    >
                      Rozmiar czcionki
                    </label>
                    <span
                      data-testid="settings-terminal-font-size-value"
                      style={{
                        'font-size': '12px',
                        'font-family': 'var(--font-mono, monospace)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {ideStore.terminalFontSize()} px
                    </span>
                  </div>
                  <input
                    id="ide-settings-terminal-font-size"
                    data-testid="settings-terminal-font-size"
                    type="range"
                    min={10}
                    max={20}
                    step={1}
                    value={ideStore.terminalFontSize()}
                    onInput={(e) => ideStore.setTerminalFontSize(Number(e.currentTarget.value))}
                    style={{ width: '100%', 'accent-color': 'var(--accent)' }}
                  />
                </div>

                <ToggleRow
                  testId="settings-toggle-cursor-blink"
                  label="Migający kursor"
                  description="Włącza animację migania kursora w sesji xterm"
                  checked={ideStore.terminalCursorBlink()}
                  onChange={(next) => ideStore.setTerminalCursorBlink(next)}
                />
              </Show>

              {/* Motyw & Języki */}
              <Show when={activeTab() === 'appearance'}>
                <div style={sectionLabelStyle}>Motyw kolorystyczny</div>

                <div
                  style={{
                    display: 'grid',
                    'grid-template-columns': 'repeat(auto-fit, minmax(140px, 1fr))',
                    gap: '10px',
                  }}
                >
                  <For each={THEME_OPTIONS}>
                    {(theme) => {
                      const isActive = () => ideStore.activeTheme() === theme.id;
                      const swatches = getThemeSwatches(theme.id);
                      return (
                        <button
                          type="button"
                          data-testid={`settings-theme-${theme.id}`}
                          aria-pressed={isActive()}
                          onClick={() => void ideStore.applyThemeSelection(theme.id)}
                          style={{
                            display: 'flex',
                            'flex-direction': 'column',
                            gap: '8px',
                            padding: '10px',
                            'border-radius': 'var(--radius-sm, 6px)',
                            'text-align': 'left',
                            border: isActive()
                              ? '1px solid var(--accent)'
                              : '1px solid var(--border)',
                            background: isActive() ? 'var(--bg-tertiary)' : 'var(--bg-primary)',
                            color: 'var(--text-primary)',
                            cursor: 'pointer',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              'align-items': 'center',
                              'justify-content': 'space-between',
                              gap: '6px',
                            }}
                          >
                            <span
                              style={{
                                display: 'inline-flex',
                                'align-items': 'center',
                                gap: '6px',
                                'font-size': '13px',
                                'font-weight': '600',
                              }}
                            >
                              {renderThemeIcon(theme.id)}
                              <span>{theme.label}</span>
                            </span>
                            <Show when={isActive()}>
                              <span style={{ color: 'var(--accent)', display: 'inline-flex' }}>
                                <Check size={13} />
                              </span>
                            </Show>
                          </div>
                          <div style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>
                            {theme.description}
                          </div>
                          <div style={{ display: 'flex', gap: '3px', width: '100%' }}>
                            <For each={swatches}>
                              {(color) => (
                                <span
                                  style={{
                                    flex: '1',
                                    height: '10px',
                                    'border-radius': '2px',
                                    background: color,
                                    border: '1px solid var(--border)',
                                  }}
                                />
                              )}
                            </For>
                          </div>
                        </button>
                      );
                    }}
                  </For>
                </div>

                <div style={{ ...sectionLabelStyle, 'margin-top': '8px' }}>
                  Narzędzia językowe
                </div>

                <ToggleRow
                  testId="settings-toggle-language-suggestions"
                  label="Podpowiedzi linterów/kompilatorów dla języków"
                  description="Pokazuje sugestie dostępnych serwerów LSP, linterów i kompilatorów dla wykrytych języków projektu"
                  checked={ideStore.showLanguageSuggestions()}
                  onChange={(next) => ideStore.setShowLanguageSuggestions(next)}
                />
              </Show>
            </div>
          </div>

          {/* Footer */}
          <footer
            style={{
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'space-between',
              gap: '12px',
              padding: '10px 16px',
              background: 'var(--bg-tertiary)',
              'border-top': '1px solid var(--border)',
              'flex-shrink': '0',
            }}
          >
            <div
              style={{
                display: 'flex',
                'align-items': 'center',
                'flex-wrap': 'wrap',
                gap: '10px',
                'font-size': '11px',
                color: 'var(--text-muted)',
              }}
            >
              <span>
                <kbd
                  style={{
                    padding: '1px 5px',
                    'border-radius': '4px',
                    border: '1px solid var(--border)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-secondary)',
                    'font-family': 'var(--font-mono, monospace)',
                  }}
                >
                  Ctrl+,
                </kbd>{' '}
                Ustawienia
              </span>
              <span>
                <kbd
                  style={{
                    padding: '1px 5px',
                    'border-radius': '4px',
                    border: '1px solid var(--border)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-secondary)',
                    'font-family': 'var(--font-mono, monospace)',
                  }}
                >
                  Ctrl+= / - / 0
                </kbd>{' '}
                Powiększenie
              </span>
            </div>

            <button
              type="button"
              data-testid="ide-settings-done-btn"
              onClick={() => props.onClose()}
              style={{
                padding: '6px 14px',
                'border-radius': 'var(--radius-sm, 6px)',
                border: '1px solid var(--accent)',
                background: 'var(--accent)',
                color: '#ffffff',
                'font-size': '12px',
                'font-weight': '600',
                cursor: 'pointer',
              }}
            >
              Zamknij
            </button>
          </footer>
        </div>
      </div>
    </Show>
  );
};

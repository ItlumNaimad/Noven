import {
  type Component,
  For,
  Match,
  Show,
  Switch,
  createEffect,
  createSignal,
  onCleanup,
} from 'solid-js';
import Keyboard from 'lucide-solid/icons/keyboard';
import LayoutGrid from 'lucide-solid/icons/layout-grid';
import Palette from 'lucide-solid/icons/palette';
import RotateCcw from 'lucide-solid/icons/rotate-ccw';
import Settings from 'lucide-solid/icons/settings';
import X from 'lucide-solid/icons/x';
import {
  type CheckerboardTone,
  DEFAULT_PHOTO_SETTINGS,
  type DefaultCanvasBg,
  type DefaultGridSize,
  type PhotoThemeId,
  photoSettings,
  resetPhotoSettings,
  updatePhotoSettings,
} from '../utils/photoSettings';

export interface PhotoSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

type SettingsTabId = 'appearance' | 'canvas' | 'shortcuts';

interface ThemeCardOption {
  id: PhotoThemeId;
  label: string;
  subtitle: string;
  surround: string;
  panel: string;
  control: string;
  accent: string;
}

const THEME_OPTIONS: readonly ThemeCardOption[] = [
  {
    id: 'slate',
    label: 'Studio Slate',
    subtitle: 'Domyślny, jaśniejszy matowy',
    surround: '#181a20',
    panel: '#21242d',
    control: '#2a2e3a',
    accent: '#6366f1',
  },
  {
    id: 'dark',
    label: 'Deep Charcoal',
    subtitle: 'Głęboki ciemny',
    surround: '#0b0b0e',
    panel: '#141418',
    control: '#1c1c22',
    accent: '#6366f1',
  },
  {
    id: 'light',
    label: 'Studio Light',
    subtitle: 'Jasny dzienny',
    surround: '#dde1e8',
    panel: '#f1f3f7',
    control: '#ffffff',
    accent: '#4f46e5',
  },
];

interface CheckerboardOption {
  id: CheckerboardTone;
  label: string;
  colorA: string;
  colorB: string;
}

const CHECKERBOARD_OPTIONS: readonly CheckerboardOption[] = [
  { id: 'dark', label: 'Ciemna', colorA: '#1a1a21', colorB: '#272732' },
  { id: 'medium', label: 'Średnia', colorA: '#535968', colorB: '#6c7487' },
  { id: 'light', label: 'Jasna', colorA: '#d4d8e0', colorB: '#f1f4f8' },
];

const GRID_OPTIONS: readonly { value: DefaultGridSize; label: string }[] = [
  { value: 0, label: '0 px' },
  { value: 8, label: '8 px' },
  { value: 16, label: '16 px' },
  { value: 32, label: '32 px' },
];

const BG_OPTIONS: readonly { value: DefaultCanvasBg; label: string }[] = [
  { value: 'transparent', label: 'Przezroczyste' },
  { value: 'black', label: 'Czarne' },
  { value: 'white', label: 'Białe' },
];

const SHORTCUT_ROWS: readonly { keys: string; description: string }[] = [
  { keys: 'V / M / W / K', description: 'Przesunięcie / Zaznaczenie / Różdżka / Kolor-Key' },
  { keys: 'B / E / G / I', description: 'Pędzel / Gumka / Wypełnienie / Pipeta' },
  { keys: 'U / T / C', description: 'Kształty / Tekst / Przycinanie' },
  { keys: 'Del', description: 'Usuń zaznaczony obszar' },
  { keys: 'Arrow / Shift+Arrow', description: 'Przesuwanie zaznaczenia (1 px / 10 px)' },
  { keys: 'Ctrl+C / X / V / A / D', description: 'Kopiuj / Wytnij / Wklej / Zaznacz wszystko / Odznacz' },
  { keys: 'Ctrl+Z / Y', description: 'Cofnij / Ponów' },
  { keys: '[ / ]', description: 'Zmniejsz / zwiększ rozmiar pędzla' },
  { keys: 'Ctrl+S / E', description: 'Zapisz projekt / Eksportuj obraz' },
  { keys: 'Ctrl+N / O', description: 'Nowy dokument / Otwórz plik' },
  { keys: 'Ctrl+,', description: 'Otwórz ustawienia studia' },
];

const NAV_TABS: readonly { id: SettingsTabId; label: string }[] = [
  { id: 'appearance', label: 'Wygląd i Motyw' },
  { id: 'canvas', label: 'Widok i Płótno' },
  { id: 'shortcuts', label: 'Skróty klawiszowe' },
];

export const PhotoSettingsModal: Component<PhotoSettingsModalProps> = (props) => {
  const [activeTab, setActiveTab] = createSignal<SettingsTabId>('appearance');

  createEffect(() => {
    if (!props.open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        props.onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    onCleanup(() => window.removeEventListener('keydown', handleKeyDown));
  });

  const zoomPercent = () => Math.round(photoSettings().uiZoom * 100);

  return (
    <Show when={props.open}>
      <div
        class="photo-settings-backdrop"
        data-testid="photo-settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="photo-settings-title"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            props.onClose();
          }
        }}
      >
        <div class="photo-settings-modal">
          <header class="photo-settings-header">
            <h2 id="photo-settings-title" class="photo-settings-title">
              <Settings size={15} />
              <span>Ustawienia Noven Photo</span>
            </h2>
            <button
              type="button"
              class="photo-btn photo-btn-icon photo-btn-sm"
              aria-label="Zamknij ustawienia"
              onClick={() => props.onClose()}
            >
              <X size={14} />
            </button>
          </header>

          <div class="photo-settings-body">
            <nav class="photo-settings-nav" aria-label="Sekcje ustawień">
              <For each={NAV_TABS}>
                {(tab) => (
                  <button
                    type="button"
                    classList={{
                      'photo-settings-nav-item': true,
                      'is-active': activeTab() === tab.id,
                    }}
                    data-testid={`photo-settings-tab-${tab.id}`}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    <Switch>
                      <Match when={tab.id === 'appearance'}>
                        <Palette size={14} />
                      </Match>
                      <Match when={tab.id === 'canvas'}>
                        <LayoutGrid size={14} />
                      </Match>
                      <Match when={tab.id === 'shortcuts'}>
                        <Keyboard size={14} />
                      </Match>
                    </Switch>
                    <span>{tab.label}</span>
                  </button>
                )}
              </For>
            </nav>

            <div class="photo-settings-content">
              <Switch>
                <Match when={activeTab() === 'appearance'}>
                  <div class="photo-settings-group">
                    <h3 class="photo-settings-group-title">Motyw interfejsu</h3>
                    <div class="photo-theme-grid" role="radiogroup" aria-label="Motyw studia">
                      <For each={THEME_OPTIONS}>
                        {(theme) => (
                          <button
                            type="button"
                            role="radio"
                            aria-checked={photoSettings().theme === theme.id}
                            data-testid={`photo-theme-option-${theme.id}`}
                            classList={{
                              'photo-theme-chip': true,
                              'is-active': photoSettings().theme === theme.id,
                            }}
                            onClick={() => updatePhotoSettings({ theme: theme.id })}
                          >
                            <div
                              class="photo-theme-chip-preview"
                              style={{ 'background-color': theme.surround }}
                            >
                              <div
                                style={{
                                  'background-color': theme.panel,
                                  'border-right': `1px solid ${theme.control}`,
                                }}
                              />
                              <div class="photo-theme-chip-preview-stage">
                                <div
                                  class="photo-theme-chip-preview-card"
                                  style={{ 'background-color': theme.control }}
                                />
                              </div>
                              <div
                                style={{
                                  'background-color': theme.panel,
                                  'border-left': `2px solid ${theme.accent}`,
                                }}
                              />
                            </div>
                            <span class="photo-theme-chip-label">{theme.label}</span>
                            <span class="photo-theme-chip-sub">{theme.subtitle}</span>
                          </button>
                        )}
                      </For>
                    </div>
                  </div>

                  <div class="photo-settings-group">
                    <h3 class="photo-settings-group-title">Przezroczystość i skala</h3>

                    <div class="photo-settings-row">
                      <div class="photo-settings-row-meta">
                        <span class="photo-settings-row-label">Jasność szachownicy</span>
                        <span class="photo-settings-row-desc">
                          Tło pod warstwami z kanałem alfa
                        </span>
                      </div>
                      <div class="photo-checker-chip-group" role="group" aria-label="Jasność szachownicy">
                        <For each={CHECKERBOARD_OPTIONS}>
                          {(opt) => (
                            <button
                              type="button"
                              data-testid={`photo-checker-option-${opt.id}`}
                              classList={{
                                'photo-checker-chip': true,
                                'is-active': photoSettings().checkerboard === opt.id,
                              }}
                              onClick={() => updatePhotoSettings({ checkerboard: opt.id })}
                            >
                              <span
                                class="photo-checker-swatch"
                                style={{
                                  'background-color': opt.colorA,
                                  'background-image': `linear-gradient(45deg, ${opt.colorB} 25%, transparent 25%), linear-gradient(-45deg, ${opt.colorB} 25%, transparent 25%), linear-gradient(45deg, transparent 75%, ${opt.colorB} 75%), linear-gradient(-45deg, transparent 75%, ${opt.colorB} 75%)`,
                                  'background-size': '8px 8px',
                                  'background-position': '0 0, 0 4px, 4px -4px, -4px 0',
                                }}
                              />
                              <span>{opt.label}</span>
                            </button>
                          )}
                        </For>
                      </div>
                    </div>

                    <div class="photo-settings-row">
                      <div class="photo-settings-row-meta">
                        <span class="photo-settings-row-label">Skala interfejsu (UI Zoom)</span>
                        <span class="photo-settings-row-desc">Zakres 85% – 140%</span>
                      </div>
                      <div class="photo-settings-row-control">
                        <input
                          type="range"
                          class="photo-slider"
                          style={{ width: '110px' }}
                          min={85}
                          max={140}
                          step={5}
                          value={zoomPercent()}
                          aria-label="Skala interfejsu"
                          data-testid="photo-settings-ui-zoom"
                          onInput={(e) =>
                            updatePhotoSettings({ uiZoom: Number(e.currentTarget.value) / 100 })
                          }
                        />
                        <span class="photo-options-value" style={{ 'min-width': '38px' }}>
                          {zoomPercent()}%
                        </span>
                        <button
                          type="button"
                          class="photo-btn photo-btn-sm"
                          title="Resetuj skalę do 100%"
                          onClick={() =>
                            updatePhotoSettings({ uiZoom: DEFAULT_PHOTO_SETTINGS.uiZoom })
                          }
                        >
                          100%
                        </button>
                      </div>
                    </div>
                  </div>
                </Match>

                <Match when={activeTab() === 'canvas'}>
                  <div class="photo-settings-group">
                    <h3 class="photo-settings-group-title">Elementy widoku</h3>

                    <div class="photo-settings-row">
                      <div class="photo-settings-row-meta">
                        <span class="photo-settings-row-label">Pokaż linijki</span>
                        <span class="photo-settings-row-desc">
                          Górna i lewa linijka współrzędnych w pikselach
                        </span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={photoSettings().showRulers}
                        aria-label="Pokaż linijki"
                        data-testid="photo-settings-toggle-rulers"
                        classList={{
                          'photo-toggle': true,
                          'is-on': photoSettings().showRulers,
                        }}
                        onClick={() =>
                          updatePhotoSettings({ showRulers: !photoSettings().showRulers })
                        }
                      />
                    </div>

                    <div class="photo-settings-row">
                      <div class="photo-settings-row-meta">
                        <span class="photo-settings-row-label">Pokaż zakładki dokumentów</span>
                        <span class="photo-settings-row-desc">
                          Pasek otwartych projektów w górnej belce
                        </span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={photoSettings().showDocTabs}
                        aria-label="Pokaż zakładki dokumentów"
                        data-testid="photo-settings-toggle-doctabs"
                        classList={{
                          'photo-toggle': true,
                          'is-on': photoSettings().showDocTabs,
                        }}
                        onClick={() =>
                          updatePhotoSettings({ showDocTabs: !photoSettings().showDocTabs })
                        }
                      />
                    </div>
                  </div>

                  <div class="photo-settings-group">
                    <h3 class="photo-settings-group-title">Domyślne parametry nowego płótna</h3>

                    <div class="photo-settings-row">
                      <div class="photo-settings-row-meta">
                        <span class="photo-settings-row-label">Domyślna siatka pikseli</span>
                        <span class="photo-settings-row-desc">Rozmiar podziału siatki pomocniczej</span>
                      </div>
                      <div class="photo-segmented" role="group" aria-label="Domyślna siatka">
                        <For each={GRID_OPTIONS}>
                          {(opt) => (
                            <button
                              type="button"
                              classList={{
                                'photo-segmented-btn': true,
                                'is-active': photoSettings().defaultGrid === opt.value,
                              }}
                              onClick={() => updatePhotoSettings({ defaultGrid: opt.value })}
                            >
                              {opt.label}
                            </button>
                          )}
                        </For>
                      </div>
                    </div>

                    <div class="photo-settings-row">
                      <div class="photo-settings-row-meta">
                        <span class="photo-settings-row-label">Domyślne tło płótna</span>
                        <span class="photo-settings-row-desc">Wypełnienie warstwy startowej</span>
                      </div>
                      <div class="photo-segmented" role="group" aria-label="Domyślne tło">
                        <For each={BG_OPTIONS}>
                          {(opt) => (
                            <button
                              type="button"
                              classList={{
                                'photo-segmented-btn': true,
                                'is-active': photoSettings().defaultBg === opt.value,
                              }}
                              onClick={() => updatePhotoSettings({ defaultBg: opt.value })}
                            >
                              {opt.label}
                            </button>
                          )}
                        </For>
                      </div>
                    </div>
                  </div>
                </Match>

                <Match when={activeTab() === 'shortcuts'}>
                  <div class="photo-settings-group">
                    <h3 class="photo-settings-group-title">Skróty klawiszowe studia</h3>
                    <table class="photo-shortcut-table">
                      <thead>
                        <tr>
                          <th>Skrót</th>
                          <th>Akcja</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={SHORTCUT_ROWS}>
                          {(row) => (
                            <tr>
                              <td class="photo-shortcut-keys">
                                <span class="photo-kbd">{row.keys}</span>
                              </td>
                              <td>{row.description}</td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </Match>
              </Switch>
            </div>
          </div>

          <footer class="photo-settings-footer">
            <button
              type="button"
              class="photo-btn"
              data-testid="photo-settings-reset-btn"
              onClick={() => resetPhotoSettings()}
            >
              <RotateCcw size={13} />
              <span>Przywróć domyślne</span>
            </button>
            <button
              type="button"
              class="photo-btn photo-btn-primary"
              data-testid="photo-settings-close-btn"
              onClick={() => props.onClose()}
            >
              Zamknij
            </button>
          </footer>
        </div>
      </div>
    </Show>
  );
};

export default PhotoSettingsModal;

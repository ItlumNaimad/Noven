import { type Component, createSignal, For, Show } from 'solid-js';
import { confirmAction } from '../../stores/confirmStore';
import {
  X,
  Sliders,
  Check,
  Plus,
  Trash2,
  RotateCcw,
  Sparkles,
  Layers,
  Palette,
  Box,
} from 'lucide-solid';
import {
  activePreset,
  presets,
  toggleWidget,
  updateWidgetConfig,
  setBackgroundMode,
  saveCurrentAsCustomPreset,
  deleteCustomPreset,
  resetBentoToDefault,
  switchPreset,
  setLayoutType,
  toggleSnapToGrid,
  autoArrangeCanvas,
} from '../../stores/bentoStore';
import { toastStore } from '../../services/toastStore';

interface BentoCustomizerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const BentoCustomizerModal: Component<BentoCustomizerModalProps> = (props) => {
  const [newPresetName, setNewPresetName] = createSignal('');
  const [activeTab, setActiveTab] = createSignal<'widgets' | 'presets' | 'background'>('widgets');

  const handleSavePreset = () => {
    const name = newPresetName().trim();
    if (!name) {
      toastStore.info('Wpisz nazwę dla nowego układu');
      return;
    }
    const created = saveCurrentAsCustomPreset(name);
    toastStore.success(`Zapisano układ "${created.name}"`);
    setNewPresetName('');
  };

  const handleReset = async () => {
    if (await confirmAction({ title: 'Reset układu kokpitu', message: 'Czy na pewno chcesz zresetować układ kokpitu do domyślnych ustawień fabrycznych?', confirmLabel: 'Zresetuj', variant: 'danger' })) {
      resetBentoToDefault();
      toastStore.info('Przywrócono domyślny układ Bento');
    }
  };

  return (
    <Show when={props.isOpen}>
      <div class="bento-modal-backdrop" onClick={() => props.onClose()}>
        <div class="bento-modal-window" onClick={(e) => e.stopPropagation()}>
          {/* Modal Header */}
          <div class="bento-modal-header">
            <div class="bento-flex-row" style={{ gap: '10px' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  'border-radius': '9px',
                  background: 'rgba(99, 102, 241, 0.2)',
                  border: '1px solid rgba(99, 102, 241, 0.4)',
                  display: 'flex',
                  'align-items': 'center',
                  'justify-content': 'center',
                  color: '#38bdf8',
                }}
              >
                <Sliders style={{ width: '16px', height: '16px' }} />
              </div>
              <div>
                <h3 style={{ 'font-size': '14px', 'font-weight': '600', color: '#ffffff', margin: 0 }}>
                  Dostosuj Kokpit Bento
                </h3>
                <p class="bento-text-muted" style={{ margin: '2px 0 0 0' }}>
                  Modularna siatka, tło 3D i zapisywanie układów
                </p>
              </div>
            </div>
            <button
              onClick={() => props.onClose()}
              class="bento-control-btn close"
              title="Zamknij"
            >
              <X style={{ width: '16px', height: '16px' }} />
            </button>
          </div>

          {/* Subtabs Header */}
          <div class="bento-modal-tabs">
            <button
              onClick={() => setActiveTab('widgets')}
              class={`bento-modal-tab-btn ${activeTab() === 'widgets' ? 'active' : ''}`}
            >
              <Layers style={{ width: '14px', height: '14px' }} />
              <span>Panele & Kafelki</span>
            </button>
            <button
              onClick={() => setActiveTab('background')}
              class={`bento-modal-tab-btn ${activeTab() === 'background' ? 'active' : ''}`}
            >
              <Palette style={{ width: '14px', height: '14px' }} />
              <span>Tło & Animacja</span>
            </button>
            <button
              onClick={() => setActiveTab('presets')}
              class={`bento-modal-tab-btn ${activeTab() === 'presets' ? 'active' : ''}`}
            >
              <Box style={{ width: '14px', height: '14px' }} />
              <span>Zapisane Układy</span>
            </button>
          </div>

          {/* Modal Body */}
          <div class="bento-modal-body">
            {/* TAB 1: WIDGETS CONFIG */}
            <Show when={activeTab() === 'widgets'}>
              <div style={{ display: 'flex', 'flex-direction': 'column', gap: '14px' }}>
                {/* Tryb Kanwy i Opcje Rozmieszczania */}
                <div
                  style={{
                    padding: '12px 14px',
                    'border-radius': '12px',
                    background: 'rgba(99, 102, 241, 0.12)',
                    border: '1px solid rgba(99, 102, 241, 0.3)',
                    display: 'flex',
                    'flex-direction': 'column',
                    gap: '10px',
                  }}
                >
                  <div class="bento-flex-between">
                    <div>
                      <span style={{ 'font-size': '12px', 'font-weight': '600', color: '#ffffff', display: 'block' }}>
                        Tryb Rozmieszczania Paneli:
                      </span>
                      <span class="bento-text-muted">
                        Swobodna Canva pozwala na płynne przesuwanie i rozciąganie okien myszą
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        onClick={() => setLayoutType('canvas')}
                        class={`bento-action-btn ${
                          (activePreset().layoutType ?? 'canvas') === 'canvas' ? 'cyan' : ''
                        }`}
                        style={{
                          background:
                            (activePreset().layoutType ?? 'canvas') === 'canvas'
                              ? 'rgba(56, 189, 248, 0.2)'
                              : 'transparent',
                          color:
                            (activePreset().layoutType ?? 'canvas') === 'canvas'
                              ? '#38bdf8'
                              : '#94a3b8',
                          'border-color':
                            (activePreset().layoutType ?? 'canvas') === 'canvas'
                              ? 'rgba(56, 189, 248, 0.4)'
                              : 'rgba(255, 255, 255, 0.1)',
                        }}
                      >
                        Swobodna Canva
                      </button>
                      <button
                        onClick={() => setLayoutType('grid')}
                        class={`bento-action-btn ${
                          activePreset().layoutType === 'grid' ? 'indigo' : ''
                        }`}
                        style={{
                          background:
                            activePreset().layoutType === 'grid'
                              ? 'rgba(99, 102, 241, 0.2)'
                              : 'transparent',
                          color:
                            activePreset().layoutType === 'grid'
                              ? '#818cf8'
                              : '#94a3b8',
                          'border-color':
                            activePreset().layoutType === 'grid'
                              ? 'rgba(99, 102, 241, 0.4)'
                              : 'rgba(255, 255, 255, 0.1)',
                        }}
                      >
                        Siatka Bento
                      </button>
                    </div>
                  </div>

                  <div
                    class="bento-flex-between"
                    style={{
                      'padding-top': '8px',
                      'border-top': '1px solid rgba(255, 255, 255, 0.06)',
                    }}
                  >
                    <label class="bento-flex-row" style={{ gap: '8px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={activePreset().snapToGrid ?? true}
                        onChange={() => toggleSnapToGrid()}
                        class="bento-task-checkbox"
                      />
                      <span class="bento-text-muted">
                        Przyciągaj do siatki (20px) przy przesuwaniu i skalowaniu
                      </span>
                    </label>

                    <button
                      onClick={() => {
                        autoArrangeCanvas();
                        toastStore.success('Uporządkowano okna na kanwie');
                      }}
                      class="bento-action-btn amber"
                      style={{ padding: '4px 10px', 'font-size': '10px' }}
                    >
                      ⚡ Uporządkuj Kafelki
                    </button>
                  </div>
                </div>

                <p class="bento-text-muted" style={{ margin: '2px 0 0 0' }}>
                  Włączaj lub wyłączaj modularne panele oraz dostosuj ich szerokość w siatce:
                </p>
                <div style={{ display: 'flex', 'flex-direction': 'column', gap: '8px' }}>
                  <For each={activePreset().widgets}>
                    {(widget) => (
                      <div
                        style={{
                          padding: '12px 14px',
                          'border-radius': '12px',
                          background: 'rgba(0, 0, 0, 0.45)',
                          border: '1px solid rgba(255, 255, 255, 0.06)',
                          display: 'flex',
                          'align-items': 'center',
                          'justify-content': 'space-between',
                          gap: '12px',
                        }}
                      >
                        <div class="bento-flex-row" style={{ gap: '12px', 'min-width': '0' }}>
                          <input
                            type="checkbox"
                            checked={widget.enabled}
                            onChange={() => toggleWidget(widget.id)}
                            class="bento-task-checkbox"
                          />
                          <div>
                            <span style={{ 'font-size': '13px', 'font-weight': '600', color: '#f8fafc', display: 'block' }}>
                              {widget.title}
                            </span>
                            <span class="bento-text-muted">{widget.subtitle}</span>
                          </div>
                        </div>

                        {/* Szerokość kolumny */}
                        <div class="bento-flex-row" style={{ gap: '8px' }}>
                          <span class="bento-text-muted">Szerokość:</span>
                          <select
                            value={widget.colSpan}
                            onChange={(e) =>
                              updateWidgetConfig(widget.id, {
                                colSpan: Number(e.currentTarget.value) as any,
                              })
                            }
                            disabled={!widget.enabled}
                            class="bento-select"
                            style={{ padding: '5px 10px', 'font-size': '11px' }}
                          >
                            <option value={3}>3 kol. (1/4)</option>
                            <option value={4}>4 kol. (1/3)</option>
                            <option value={6}>6 kol. (1/2)</option>
                            <option value={8}>8 kol. (2/3)</option>
                            <option value={12}>12 kol. (Pełna)</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </Show>

            {/* TAB 2: BACKGROUND CONFIG */}
            <Show when={activeTab() === 'background'}>
              <div style={{ display: 'flex', 'flex-direction': 'column', gap: '14px' }}>
                <p class="bento-text-muted">
                  Wybierz rodzaj tła dla ekranu głównego. Masz do wyboru nową wolumetryczną rzeźbę 3D, lżejszy kinetyczny canvas 2D lub graf:
                </p>

                <div style={{ display: 'grid', 'grid-template-columns': 'repeat(2, 1fr)', gap: '12px' }}>
                  {/* Opcja 1: Three.js 3D */}
                  <div
                    onClick={() => setBackgroundMode('threejs')}
                    style={{
                      padding: '14px',
                      'border-radius': '12px',
                      background: activePreset().backgroundMode === 'threejs' ? 'rgba(99, 102, 241, 0.18)' : 'rgba(0, 0, 0, 0.45)',
                      border: activePreset().backgroundMode === 'threejs' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.06)',
                      cursor: 'pointer',
                      display: 'flex',
                      'flex-direction': 'column',
                      'justify-content': 'space-between',
                      gap: '8px',
                      transition: 'all 0.2s',
                    }}
                  >
                    <div class="bento-flex-between">
                      <span class="bento-flex-row" style={{ gap: '6px', 'font-size': '13px', 'font-weight': '700', color: '#ffffff' }}>
                        <Sparkles style={{ width: '15px', height: '15px', color: '#38bdf8' }} />
                        3D Quantum Three.js
                      </span>
                      <Show when={activePreset().backgroundMode === 'threejs'}>
                        <Check style={{ width: '16px', height: '16px', color: '#38bdf8' }} />
                      </Show>
                    </div>
                    <p class="bento-text-muted" style={{ margin: 0 }}>
                      2800 cząsteczek 'N', pierścienie astrolabium, parallax myszy i organiczne oddychanie.
                    </p>
                  </div>

                  {/* Opcja 2: Lżejszy 2D Shader (AntigravityCanvas) */}
                  <div
                    onClick={() => setBackgroundMode('shader')}
                    style={{
                      padding: '14px',
                      'border-radius': '12px',
                      background: activePreset().backgroundMode === 'shader' ? 'rgba(99, 102, 241, 0.18)' : 'rgba(0, 0, 0, 0.45)',
                      border: activePreset().backgroundMode === 'shader' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.06)',
                      cursor: 'pointer',
                      display: 'flex',
                      'flex-direction': 'column',
                      'justify-content': 'space-between',
                      gap: '8px',
                      transition: 'all 0.2s',
                    }}
                  >
                    <div class="bento-flex-between">
                      <span class="bento-flex-row" style={{ gap: '6px', 'font-size': '13px', 'font-weight': '700', color: '#ffffff' }}>
                        <Layers style={{ width: '15px', height: '15px', color: '#f59e0b' }} />
                        Kinetyczny 2D Canvas (Lżejszy)
                      </span>
                      <Show when={activePreset().backgroundMode === 'shader'}>
                        <Check style={{ width: '16px', height: '16px', color: '#38bdf8' }} />
                      </Show>
                    </div>
                    <p class="bento-text-muted" style={{ margin: 0 }}>
                      Lżejsza, oszczędna animacja cząsteczek na Canvas 2D (przed wdrożeniem Three.js).
                    </p>
                  </div>

                  {/* Opcja 3: Graf Powiązań */}
                  <div
                    onClick={() => setBackgroundMode('graph')}
                    style={{
                      padding: '14px',
                      'border-radius': '12px',
                      background: activePreset().backgroundMode === 'graph' ? 'rgba(99, 102, 241, 0.18)' : 'rgba(0, 0, 0, 0.45)',
                      border: activePreset().backgroundMode === 'graph' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.06)',
                      cursor: 'pointer',
                      display: 'flex',
                      'flex-direction': 'column',
                      'justify-content': 'space-between',
                      gap: '8px',
                      transition: 'all 0.2s',
                    }}
                  >
                    <div class="bento-flex-between">
                      <span style={{ 'font-size': '13px', 'font-weight': '700', color: '#ffffff' }}>Globalny Graf</span>
                      <Show when={activePreset().backgroundMode === 'graph'}>
                        <Check style={{ width: '16px', height: '16px', color: '#38bdf8' }} />
                      </Show>
                    </div>
                    <p class="bento-text-muted" style={{ margin: 0 }}>
                      Interaktywna fizyka sieci powiązań notatek w tle ekranu.
                    </p>
                  </div>

                  {/* Opcja 4: Czysta Czerń */}
                  <div
                    onClick={() => setBackgroundMode('black')}
                    style={{
                      padding: '14px',
                      'border-radius': '12px',
                      background: activePreset().backgroundMode === 'black' ? 'rgba(99, 102, 241, 0.18)' : 'rgba(0, 0, 0, 0.45)',
                      border: activePreset().backgroundMode === 'black' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.06)',
                      cursor: 'pointer',
                      display: 'flex',
                      'flex-direction': 'column',
                      'justify-content': 'space-between',
                      gap: '8px',
                      transition: 'all 0.2s',
                    }}
                  >
                    <div class="bento-flex-between">
                      <span style={{ 'font-size': '13px', 'font-weight': '700', color: '#ffffff' }}>Obsidian Dark</span>
                      <Show when={activePreset().backgroundMode === 'black'}>
                        <Check style={{ width: '16px', height: '16px', color: '#38bdf8' }} />
                      </Show>
                    </div>
                    <p class="bento-text-muted" style={{ margin: 0 }}>
                      Maksymalna czytelność i cisza wizualna bez animacji w tle.
                    </p>
                  </div>
                </div>
              </div>
            </Show>

            {/* TAB 3: PRESETS MANAGER */}
            <Show when={activeTab() === 'presets'}>
              <div style={{ display: 'flex', 'flex-direction': 'column', gap: '14px' }}>
                {/* Zapisz nowy układ */}
                <div
                  style={{
                    padding: '14px',
                    'border-radius': '12px',
                    background: 'rgba(0, 0, 0, 0.45)',
                    border: '1px solid rgba(255, 255, 255, 0.06)',
                    display: 'flex',
                    'flex-direction': 'column',
                    gap: '8px',
                  }}
                >
                  <span style={{ 'font-size': '13px', 'font-weight': '600', color: '#ffffff' }}>
                    Zapisz bieżący układ jako nowy Preset:
                  </span>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      placeholder="np. Mój Układ Poranny..."
                      value={newPresetName()}
                      onInput={(e) => setNewPresetName(e.currentTarget.value)}
                      class="bento-input"
                      style={{ flex: '1' }}
                    />
                    <button
                      onClick={handleSavePreset}
                      class="bento-primary-btn"
                    >
                      <Plus style={{ width: '14px', height: '14px' }} /> Zapisz
                    </button>
                  </div>
                </div>

                {/* Lista zapisanych układów */}
                <div style={{ display: 'flex', 'flex-direction': 'column', gap: '8px' }}>
                  <span class="bento-text-muted" style={{ 'text-transform': 'uppercase' }}>
                    Dostępne Presety:
                  </span>
                  <For each={presets()}>
                    {(preset) => (
                      <div
                        style={{
                          padding: '12px 14px',
                          'border-radius': '12px',
                          border: activePreset().id === preset.id ? '1px solid #6366f1' : '1px solid rgba(255, 255, 255, 0.05)',
                          background: activePreset().id === preset.id ? 'rgba(99, 102, 241, 0.2)' : 'rgba(0, 0, 0, 0.35)',
                          display: 'flex',
                          'align-items': 'center',
                          'justify-content': 'space-between',
                          cursor: 'pointer',
                          transition: 'all 0.2s',
                        }}
                        onClick={() => switchPreset(preset.id)}
                      >
                        <div class="bento-flex-row" style={{ gap: '8px' }}>
                          <span style={{ 'font-size': '13px', 'font-weight': '600', color: activePreset().id === preset.id ? '#38bdf8' : '#e2e8f0' }}>
                            {preset.name}
                          </span>
                          <Show when={preset.isCustom}>
                            <span class="bento-badge cyan">WŁASNY</span>
                          </Show>
                        </div>
                        <div class="bento-flex-row" style={{ gap: '8px' }}>
                          <Show when={preset.isCustom}>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteCustomPreset(preset.id);
                              }}
                              class="bento-control-btn close"
                              title="Usuń preset"
                            >
                              <Trash2 style={{ width: '13px', height: '13px' }} />
                            </button>
                          </Show>
                          <Show when={activePreset().id === preset.id}>
                            <Check style={{ width: '16px', height: '16px', color: '#38bdf8' }} />
                          </Show>
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </Show>
          </div>

          {/* Modal Footer */}
          <div class="bento-modal-footer">
            <button
              onClick={handleReset}
              class="bento-secondary-btn"
            >
              <RotateCcw style={{ width: '13px', height: '13px' }} />
              <span>Reset do domyślnych</span>
            </button>
            <button
              onClick={() => props.onClose()}
              class="bento-primary-btn"
            >
              Gotowe
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};

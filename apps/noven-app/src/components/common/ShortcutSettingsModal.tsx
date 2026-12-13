import { type Component, createSignal, For, Show, onCleanup } from 'solid-js';
import {
  X,
  Keyboard,
  RotateCcw,
  Search,
} from 'lucide-solid';
import {
  shortcuts,
  updateShortcutKey,
  resetAllShortcuts,
  formatKeyboardEvent,
  type ShortcutDefinition,
} from '../../stores/shortcutStore';

interface ShortcutSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ShortcutSettingsModal: Component<ShortcutSettingsModalProps> = (props) => {
  const [recordingActionId, setRecordingActionId] = createSignal<string | null>(null);
  const [recordedCombo, setRecordedCombo] = createSignal<string>('');
  const [search, setSearch] = createSignal('');
  const [selectedCategory, setSelectedCategory] = createSignal<string>('Wszystkie');

  const categories = ['Wszystkie', 'Nawigacja', 'Aplikacja', 'Zadania', 'Edytor', 'AI'];

  const handleKeyDownDuringRecording = (e: KeyboardEvent) => {
    if (props.isOpen && e.key === 'Escape' && !recordingActionId()) {
      e.stopPropagation();
      props.onClose();
      return;
    }
    if (!recordingActionId()) return;

    e.preventDefault();
    e.stopPropagation();

    // Escape anuluje nagrywanie
    if (e.key === 'Escape') {
      setRecordingActionId(null);
      setRecordedCombo('');
      return;
    }

    const combo = formatKeyboardEvent(e);
    // Ignoruj wciśnięcie samego Ctrl/Shift/Alt bez docelowego klawisza
    if (combo === 'Ctrl' || combo === 'Alt' || combo === 'Shift' || combo === 'Ctrl+Shift' || combo === 'Ctrl+Alt') {
      setRecordedCombo(combo + '+...');
      return;
    }

    if (combo) {
      updateShortcutKey(recordingActionId()!, combo);
      setRecordingActionId(null);
      setRecordedCombo('');
    }
  };

  window.addEventListener('keydown', handleKeyDownDuringRecording, true);
  onCleanup(() => {
    window.removeEventListener('keydown', handleKeyDownDuringRecording, true);
  });

  const filteredShortcuts = () => {
    const q = search().toLowerCase();
    const cat = selectedCategory();
    return shortcuts().filter((s) => {
      const matchesCat = cat === 'Wszystkie' || s.category === cat;
      const matchesQuery =
        !q ||
        s.label.toLowerCase().includes(q) ||
        s.currentKey.toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  };

  return (
    <Show when={props.isOpen}>
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.75)',
          'backdrop-filter': 'blur(10px)',
          '-webkit-backdrop-filter': 'blur(10px)',
          display: 'flex',
          'align-items': 'center',
          'justify-content': 'center',
          'z-index': 1100,
          animation: 'fadeIn 0.2s ease-out',
        }}
        onClick={() => {
          setRecordingActionId(null);
          props.onClose();
        }}
      >
        <div
          style={{
            background: 'rgba(18, 18, 28, 0.98)',
            border: '1px solid rgba(99, 102, 241, 0.35)',
            'border-radius': '14px',
            width: 'min(680px, 94vw)',
            'max-width': '94vw',
            'max-height': '88vh',
            display: 'flex',
            'flex-direction': 'column',
            overflow: 'hidden',
            'box-shadow': '0 25px 50px -12px rgba(0, 0, 0, 0.8), 0 0 30px rgba(99, 102, 241, 0.15)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div
            style={{
              padding: '16px 20px',
              'border-bottom': '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'space-between',
              background: 'rgba(24, 24, 38, 0.6)',
            }}
          >
            <div style={{ display: 'flex', 'align-items': 'center', gap: '10px' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  'border-radius': '8px',
                  background: 'rgba(99, 102, 241, 0.2)',
                  display: 'flex',
                  'align-items': 'center',
                  'justify-content': 'center',
                  color: '#818cf8',
                }}
              >
                <Keyboard size={18} />
              </div>
              <div>
                <h3 style={{ margin: 0, 'font-size': '15px', 'font-weight': 600, color: '#ffffff' }}>
                  Konfiguracja Skrótów Klawiszowych
                </h3>
                <span style={{ 'font-size': '12px', color: '#94a3b8' }}>
                  Dostosuj globalne skróty klawiszowe i paletę komend Noven
                </span>
              </div>
            </div>

            <button
              onClick={() => {
                setRecordingActionId(null);
                props.onClose();
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#94a3b8',
                cursor: 'pointer',
                padding: '6px',
                'border-radius': '6px',
                display: 'flex',
                'align-items': 'center',
                'justify-content': 'center',
              }}
            >
              <X size={18} />
            </button>
          </div>

          {/* Filters & Categories */}
          <div
            style={{
              padding: '12px 20px',
              display: 'flex',
              'flex-direction': 'column',
              gap: '10px',
              background: 'rgba(15, 15, 24, 0.5)',
              'border-bottom': '1px solid rgba(255, 255, 255, 0.05)',
            }}
          >
            <div style={{ display: 'flex', 'align-items': 'center', gap: '12px' }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <Search
                  size={14}
                  color="#94a3b8"
                  style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }}
                />
                <input
                  type="text"
                  placeholder="Wyszukaj skrót lub akcję..."
                  value={search()}
                  onInput={(e) => setSearch(e.currentTarget.value)}
                  style={{
                    width: '100%',
                    background: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid rgba(255, 255, 255, 0.1)',
                    'border-radius': '8px',
                    padding: '7px 12px 7px 32px',
                    color: '#ffffff',
                    'font-size': '12.5px',
                    outline: 'none',
                    'box-sizing': 'border-box',
                  }}
                />
              </div>

              <button
                onClick={resetAllShortcuts}
                title="Przywróć domyślne skróty"
                style={{
                  background: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  color: '#cbd5e1',
                  padding: '7px 12px',
                  'border-radius': '8px',
                  'font-size': '12px',
                  cursor: 'pointer',
                  display: 'flex',
                  'align-items': 'center',
                  gap: '6px',
                }}
              >
                <RotateCcw size={13} /> Domyślne
              </button>
            </div>

            {/* Category tabs */}
            <div style={{ display: 'flex', gap: '6px', 'overflow-x': 'auto' }}>
              <For each={categories}>
                {(cat) => (
                  <button
                    onClick={() => setSelectedCategory(cat)}
                    style={{
                      background:
                        selectedCategory() === cat
                          ? 'rgba(99, 102, 241, 0.25)'
                          : 'rgba(255, 255, 255, 0.03)',
                      border:
                        selectedCategory() === cat
                          ? '1px solid rgba(99, 102, 241, 0.5)'
                          : '1px solid transparent',
                      color: selectedCategory() === cat ? '#ffffff' : '#94a3b8',
                      padding: '4px 10px',
                      'border-radius': '6px',
                      'font-size': '11.5px',
                      'font-weight': selectedCategory() === cat ? 600 : 400,
                      cursor: 'pointer',
                      'white-space': 'nowrap',
                    }}
                  >
                    {cat}
                  </button>
                )}
              </For>
            </div>
          </div>

          {/* Shortcuts List */}
          <div
            style={{
              'flex-grow': 1,
              'overflow-y': 'auto',
              padding: '12px 20px',
              display: 'flex',
              'flex-direction': 'column',
              gap: '6px',
            }}
          >
            <For each={filteredShortcuts()}>
              {(sc: ShortcutDefinition) => {
                const isRecording = () => recordingActionId() === sc.id;
                const isModified = () => sc.currentKey !== sc.defaultKey;

                return (
                  <div
                    style={{
                      display: 'flex',
                      'align-items': 'center',
                      'justify-content': 'space-between',
                      padding: '10px 14px',
                      background: isRecording()
                        ? 'rgba(99, 102, 241, 0.18)'
                        : 'rgba(255, 255, 255, 0.02)',
                      border: isRecording()
                        ? '1px solid #6366f1'
                        : isModified()
                        ? '1px solid rgba(168, 85, 247, 0.3)'
                        : '1px solid rgba(255, 255, 255, 0.06)',
                      'border-radius': '8px',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', 'flex-direction': 'column', 'min-width': 0 }}>
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                        <span style={{ 'font-size': '13px', 'font-weight': 600, color: '#f8fafc' }}>
                          {sc.label}
                        </span>
                        <span
                          style={{
                            'font-size': '9.5px',
                            padding: '2px 5px',
                            'border-radius': '4px',
                            background: 'rgba(255, 255, 255, 0.06)',
                            color: '#94a3b8',
                            'text-transform': 'uppercase',
                          }}
                        >
                          {sc.category}
                        </span>
                        <Show when={isModified()}>
                          <span
                            style={{
                              'font-size': '9.5px',
                              padding: '2px 5px',
                              'border-radius': '4px',
                              background: 'rgba(168, 85, 247, 0.2)',
                              color: '#c084fc',
                              'font-weight': 600,
                            }}
                          >
                            Zmieniono
                          </span>
                        </Show>
                      </div>

                      <Show when={sc.description}>
                        <span style={{ 'font-size': '11px', color: '#94a3b8', 'margin-top': '2px' }}>
                          {sc.description}
                        </span>
                      </Show>
                    </div>

                    <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex-shrink': 0 }}>
                      <Show
                        when={isRecording()}
                        fallback={
                          <>
                            <kbd
                              style={{
                                padding: '5px 10px',
                                background: 'rgba(15, 15, 24, 0.8)',
                                border: '1px solid rgba(255, 255, 255, 0.15)',
                                'border-radius': '6px',
                                'font-family': 'monospace',
                                'font-size': '12px',
                                color: '#e2e8f0',
                                'font-weight': 600,
                                'box-shadow': '0 2px 0 rgba(0, 0, 0, 0.5)',
                              }}
                            >
                              {sc.currentKey}
                            </kbd>

                            <button
                              onClick={() => {
                                setRecordingActionId(sc.id);
                                setRecordedCombo('');
                              }}
                              style={{
                                background: 'rgba(99, 102, 241, 0.15)',
                                border: '1px solid rgba(99, 102, 241, 0.3)',
                                color: '#a5b4fc',
                                padding: '5px 10px',
                                'border-radius': '6px',
                                'font-size': '11.5px',
                                cursor: 'pointer',
                              }}
                            >
                              Zmień
                            </button>

                            <Show when={isModified()}>
                              <button
                                onClick={() => updateShortcutKey(sc.id, sc.defaultKey)}
                                title={`Przywróć domyślny (${sc.defaultKey})`}
                                style={{
                                  background: 'transparent',
                                  border: 'none',
                                  color: '#94a3b8',
                                  cursor: 'pointer',
                                  padding: '4px',
                                }}
                              >
                                <RotateCcw size={13} />
                              </button>
                            </Show>
                          </>
                        }
                      >
                        <div
                          style={{
                            padding: '5px 12px',
                            background: 'rgba(99, 102, 241, 0.3)',
                            border: '1px dashed #818cf8',
                            'border-radius': '6px',
                            color: '#ffffff',
                            'font-size': '11.5px',
                            'font-weight': 600,
                            animation: 'pulse 1.2s infinite',
                          }}
                        >
                          {recordedCombo() || 'Wciśnij kombinację klawiszy... (Esc anuluje)'}
                        </div>
                      </Show>
                    </div>
                  </div>
                );
              }}
            </For>
          </div>

          {/* Footer */}
          <div
            style={{
              padding: '12px 20px',
              'border-top': '1px solid rgba(255, 255, 255, 0.08)',
              background: 'rgba(15, 15, 24, 0.8)',
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'space-between',
            }}
          >
            <span style={{ 'font-size': '11.5px', color: '#94a3b8' }}>
              Kliknij <strong>Zmień</strong>, a następnie wciśnij nową kombinację klawiszy
            </span>

            <button
              onClick={() => {
                setRecordingActionId(null);
                props.onClose();
              }}
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                border: 'none',
                color: '#ffffff',
                padding: '7px 16px',
                'border-radius': '6px',
                'font-size': '12px',
                cursor: 'pointer',
              }}
            >
              Gotowe
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};

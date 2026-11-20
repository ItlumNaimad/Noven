import { type Component, createSignal, createEffect, onCleanup, For, Show } from 'solid-js';
import {
  X,
  Plus,
  Trash2,
  Sparkles,
  Check,
} from 'lucide-solid';
import {
  getAllSlashCommands,
  addCustomCommand,
  deleteCustomCommand,
  type SlashCommand,
} from '../../stores/customCommandsStore';

interface CustomSlashCommandsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CustomSlashCommandsModal: Component<CustomSlashCommandsModalProps> = (props) => {
  const [trigger, setTrigger] = createSignal('');
  const [title, setTitle] = createSignal('');
  const [subtitle, setSubtitle] = createSignal('');
  const [badge, setBadge] = createSignal('');
  const [iconType, setIconType] = createSignal<SlashCommand['iconType']>('code');
  const [template, setTemplate] = createSignal('');
  const [isAdding, setIsAdding] = createSignal(false);
  const [search, setSearch] = createSignal('');

  createEffect(() => {
    if (!props.isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        props.onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
  });

  const resetForm = () => {
    setTrigger('');
    setTitle('');
    setSubtitle('');
    setBadge('');
    setIconType('code');
    setTemplate('');
    setIsAdding(false);
  };

  const handleSave = () => {
    const tr = trigger().trim().replace(/^\//, '').toLowerCase();
    const ti = title().trim();
    const templ = template();

    if (!tr || !ti || !templ) {
      return;
    }

    addCustomCommand({
      trigger: tr,
      title: ti,
      subtitle: subtitle().trim() || 'Własny szablon użytkownika',
      badge: badge().trim().toUpperCase() || 'CUSTOM',
      badgeColor: '168, 85, 247',
      iconType: iconType(),
      template: templ,
    });

    resetForm();
  };

  const filteredCommands = () => {
    const q = search().toLowerCase();
    const all = getAllSlashCommands();
    if (!q) return all;
    return all.filter(
      (c) =>
        c.trigger.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q)
    );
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
        onClick={props.onClose}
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
                <Sparkles size={18} />
              </div>
              <div>
                <h3 style={{ margin: 0, 'font-size': '15px', 'font-weight': 600, color: '#ffffff' }}>
                  Zarządzaj Komendami Slash (/)
                </h3>
                <span style={{ 'font-size': '12px', color: '#94a3b8' }}>
                  Dostosuj szablony i szybkie komendy autouzupełniania NovumText
                </span>
              </div>
            </div>

            <button
              onClick={props.onClose}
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

          {/* Subheader / Search & Add */}
          <div
            style={{
              padding: '12px 20px',
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'space-between',
              gap: '12px',
              background: 'rgba(15, 15, 24, 0.5)',
              'border-bottom': '1px solid rgba(255, 255, 255, 0.05)',
            }}
          >
            <input
              type="text"
              placeholder="Filtruj komendy (np. tip, table, zadanie)..."
              value={search()}
              onInput={(e) => setSearch(e.currentTarget.value)}
              style={{
                flex: 1,
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                'border-radius': '8px',
                padding: '7px 12px',
                color: '#ffffff',
                'font-size': '12.5px',
                outline: 'none',
              }}
            />

            <button
              onClick={() => setIsAdding(!isAdding())}
              style={{
                background: isAdding() ? 'rgba(239, 68, 68, 0.2)' : 'linear-gradient(135deg, #4f46e5, #6366f1)',
                border: isAdding() ? '1px solid rgba(239, 68, 68, 0.4)' : 'none',
                color: '#ffffff',
                padding: '7px 14px',
                'border-radius': '8px',
                'font-size': '12.5px',
                'font-weight': 500,
                cursor: 'pointer',
                display: 'flex',
                'align-items': 'center',
                gap: '6px',
                transition: 'all 0.15s ease',
              }}
            >
              <Show when={isAdding()} fallback={<><Plus size={15} /> Nowa Komenda</>}>
                Anuluj
              </Show>
            </button>
          </div>

          {/* Add Form */}
          <Show when={isAdding()}>
            <div
              style={{
                padding: '16px 20px',
                background: 'rgba(26, 26, 42, 0.9)',
                'border-bottom': '1px solid rgba(99, 102, 241, 0.25)',
                display: 'flex',
                'flex-direction': 'column',
                gap: '10px',
              }}
            >
              <span style={{ 'font-size': '12px', 'font-weight': 600, color: '#c7d2fe', 'text-transform': 'uppercase' }}>
                Kreator Nowej Komendy Slash
              </span>

              <div style={{ display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ 'font-size': '11px', color: '#94a3b8', display: 'block', 'margin-bottom': '4px' }}>
                    Słowo wywołujące (po '/') *
                  </label>
                  <input
                    type="text"
                    placeholder="np. checklist, adr, bug"
                    value={trigger()}
                    onInput={(e) => setTrigger(e.currentTarget.value)}
                    style={{
                      width: '100%',
                      background: 'rgba(10, 10, 18, 0.6)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      'border-radius': '6px',
                      padding: '7px 10px',
                      color: '#ffffff',
                      'font-size': '12px',
                      'box-sizing': 'border-box',
                    }}
                  />
                </div>

                <div>
                  <label style={{ 'font-size': '11px', color: '#94a3b8', display: 'block', 'margin-bottom': '4px' }}>
                    Tytuł wyświetlany w menu *
                  </label>
                  <input
                    type="text"
                    placeholder="np. Szablon Raportu Błędu"
                    value={title()}
                    onInput={(e) => setTitle(e.currentTarget.value)}
                    style={{
                      width: '100%',
                      background: 'rgba(10, 10, 18, 0.6)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      'border-radius': '6px',
                      padding: '7px 10px',
                      color: '#ffffff',
                      'font-size': '12px',
                      'box-sizing': 'border-box',
                    }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', 'grid-template-columns': '2fr 1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ 'font-size': '11px', color: '#94a3b8', display: 'block', 'margin-bottom': '4px' }}>
                    Opis pomocniczy
                  </label>
                  <input
                    type="text"
                    placeholder="np. Wstawia checklistę weryfikacji"
                    value={subtitle()}
                    onInput={(e) => setSubtitle(e.currentTarget.value)}
                    style={{
                      width: '100%',
                      background: 'rgba(10, 10, 18, 0.6)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      'border-radius': '6px',
                      padding: '7px 10px',
                      color: '#ffffff',
                      'font-size': '12px',
                      'box-sizing': 'border-box',
                    }}
                  />
                </div>

                <div>
                  <label style={{ 'font-size': '11px', color: '#94a3b8', display: 'block', 'margin-bottom': '4px' }}>
                    Etykieta (Badge)
                  </label>
                  <input
                    type="text"
                    placeholder="np. BUG"
                    value={badge()}
                    onInput={(e) => setBadge(e.currentTarget.value)}
                    style={{
                      width: '100%',
                      background: 'rgba(10, 10, 18, 0.6)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      'border-radius': '6px',
                      padding: '7px 10px',
                      color: '#ffffff',
                      'font-size': '12px',
                      'box-sizing': 'border-box',
                    }}
                  />
                </div>

                <div>
                  <label style={{ 'font-size': '11px', color: '#94a3b8', display: 'block', 'margin-bottom': '4px' }}>
                    Ikona
                  </label>
                  <select
                    value={iconType()}
                    onChange={(e) => setIconType(e.currentTarget.value as any)}
                    style={{
                      width: '100%',
                      background: '#12121c',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      'border-radius': '6px',
                      padding: '7px 8px',
                      color: '#ffffff',
                      'font-size': '12px',
                      'box-sizing': 'border-box',
                    }}
                  >
                    <option value="code">Kod</option>
                    <option value="tip">Wskazówka (Żarówka)</option>
                    <option value="info">Info</option>
                    <option value="warn">Ostrzeżenie</option>
                    <option value="error">Błąd (Alert)</option>
                    <option value="table">Tabela</option>
                    <option value="chart">Wykres</option>
                    <option value="box">Boks</option>
                    <option value="column">Zadanie</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={{ 'font-size': '11px', color: '#94a3b8', display: 'block', 'margin-bottom': '4px' }}>
                  Szablon tekstu do wstawienia *
                </label>
                <textarea
                  rows={4}
                  placeholder="Wpisz treść formatowaną NovumText, np. :::callout[tip]{title='Tytuł'}...:::"
                  value={template()}
                  onInput={(e) => setTemplate(e.currentTarget.value)}
                  style={{
                    width: '100%',
                    background: 'rgba(10, 10, 18, 0.6)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    'border-radius': '6px',
                    padding: '8px 10px',
                    color: '#ffffff',
                    'font-family': 'monospace',
                    'font-size': '12px',
                    'box-sizing': 'border-box',
                    resize: 'vertical',
                  }}
                />
              </div>

              <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '8px' }}>
                <button
                  onClick={resetForm}
                  style={{
                    background: 'rgba(255, 255, 255, 0.06)',
                    border: 'none',
                    color: '#cbd5e1',
                    padding: '6px 12px',
                    'border-radius': '6px',
                    'font-size': '12px',
                    cursor: 'pointer',
                  }}
                >
                  Anuluj
                </button>
                <button
                  onClick={handleSave}
                  style={{
                    background: 'linear-gradient(135deg, #10b981, #059669)',
                    border: 'none',
                    color: '#ffffff',
                    padding: '6px 16px',
                    'border-radius': '6px',
                    'font-size': '12px',
                    'font-weight': 600,
                    cursor: 'pointer',
                    display: 'flex',
                    'align-items': 'center',
                    gap: '6px',
                  }}
                >
                  <Check size={14} /> Zapisz Komendę
                </button>
              </div>
            </div>
          </Show>

          {/* Commands List */}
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
            <For each={filteredCommands()}>
              {(cmd) => (
                <div
                  style={{
                    display: 'flex',
                    'align-items': 'center',
                    'justify-content': 'space-between',
                    padding: '10px 14px',
                    background: cmd.isCustom ? 'rgba(99, 102, 241, 0.08)' : 'rgba(255, 255, 255, 0.02)',
                    border: cmd.isCustom ? '1px solid rgba(99, 102, 241, 0.25)' : '1px solid rgba(255, 255, 255, 0.06)',
                    'border-radius': '8px',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', 'align-items': 'center', gap: '12px', 'min-width': 0 }}>
                    <div
                      style={{
                        padding: '4px 8px',
                        background: 'rgba(99, 102, 241, 0.15)',
                        'border-radius': '6px',
                        'font-family': 'monospace',
                        'font-size': '12px',
                        'font-weight': 700,
                        color: '#a5b4fc',
                        'white-space': 'nowrap',
                      }}
                    >
                      /{cmd.trigger}
                    </div>

                    <div style={{ display: 'flex', 'flex-direction': 'column', 'min-width': 0 }}>
                      <span style={{ 'font-size': '13px', 'font-weight': 600, color: '#f8fafc' }}>
                        {cmd.title}
                      </span>
                      <span style={{ 'font-size': '11px', color: '#94a3b8', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                        {cmd.subtitle}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', 'align-items': 'center', gap: '10px' }}>
                    <span
                      style={{
                        'font-size': '10px',
                        padding: '3px 7px',
                        'border-radius': '4px',
                        background: cmd.isCustom ? 'rgba(168, 85, 247, 0.2)' : 'rgba(255, 255, 255, 0.06)',
                        color: cmd.isCustom ? '#c084fc' : '#94a3b8',
                        'font-weight': 600,
                      }}
                    >
                      {cmd.isCustom ? 'WŁASNA' : 'SYSTEM'}
                    </span>

                    <Show when={cmd.isCustom}>
                      <button
                        onClick={() => deleteCustomCommand(cmd.id)}
                        title="Usuń tę komendę"
                        style={{
                          background: 'rgba(239, 68, 68, 0.15)',
                          border: 'none',
                          color: '#f87171',
                          padding: '5px',
                          'border-radius': '5px',
                          cursor: 'pointer',
                          display: 'flex',
                          'align-items': 'center',
                          'justify-content': 'center',
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </Show>
                  </div>
                </div>
              )}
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
              Wpisz <code>/</code> w nowej linii edytora, by wywołać menu
            </span>

            <button
              onClick={props.onClose}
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
              Zamknij
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};

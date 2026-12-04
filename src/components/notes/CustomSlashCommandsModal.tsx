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
import '../../styles/modal.css';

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
      <div class="modal-overlay" onClick={props.onClose}>
        <div
          class="modal-content"
          style={{ width: 'min(680px, 94vw)', 'max-height': '88vh' }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div class="modal-header">
            <div style={{ display: 'flex', 'align-items': 'center', gap: '10px' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  'border-radius': 'var(--radius-md)',
                  background: 'var(--accent-subtle)',
                  border: '1px solid var(--accent-border)',
                  display: 'flex',
                  'align-items': 'center',
                  'justify-content': 'center',
                  color: 'var(--accent)',
                }}
              >
                <Sparkles size={17} />
              </div>
              <div>
                <h3 class="modal-title" style={{ 'font-size': '15px' }}>
                  Zarządzaj Komendami Slash (/)
                </h3>
                <span style={{ 'font-size': '12px', color: 'var(--text-muted)' }}>
                  Dostosuj szablony i szybkie komendy autouzupełniania NovumText
                </span>
              </div>
            </div>

            <button
              type="button"
              class="modal-close-btn"
              onClick={props.onClose}
              title="Zamknij (Esc)"
              aria-label="Zamknij"
            >
              <X size={16} />
            </button>
          </div>

          {/* Subheader / Search & Add */}
          <div
            style={{
              padding: '12px 24px',
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'space-between',
              gap: '12px',
              background: 'var(--bg-secondary)',
              'border-bottom': '1px solid var(--border-subtle)',
              'flex-shrink': 0,
            }}
          >
            <input
              type="text"
              class="form-input"
              placeholder="Filtruj komendy (np. tip, table, zadanie)..."
              value={search()}
              onInput={(e) => setSearch(e.currentTarget.value)}
              style={{ flex: 1 }}
            />

            <button
              type="button"
              class={`btn btn-sm ${isAdding() ? 'btn-danger' : 'btn-primary'}`}
              onClick={() => setIsAdding(!isAdding())}
            >
              <Show when={isAdding()} fallback={<><Plus size={14} /><span>Nowa Komenda</span></>}>
                <span>Anuluj</span>
              </Show>
            </button>
          </div>

          {/* Add Form */}
          <Show when={isAdding()}>
            <div
              style={{
                padding: '16px 24px',
                background: 'var(--bg-tertiary)',
                'border-bottom': '1px solid var(--border)',
                display: 'flex',
                'flex-direction': 'column',
                gap: '12px',
                'flex-shrink': 0,
              }}
            >
              <span style={{ 'font-size': '11px', 'font-weight': 700, color: 'var(--accent)', 'text-transform': 'uppercase', 'letter-spacing': '0.05em' }}>
                Kreator Nowej Komendy Slash
              </span>

              <div style={{ display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '10px' }}>
                <div class="form-group">
                  <label class="form-label">Słowo wywołujące (po '/') *</label>
                  <input
                    type="text"
                    class="form-input"
                    placeholder="np. checklist, adr, bug"
                    value={trigger()}
                    onInput={(e) => setTrigger(e.currentTarget.value)}
                  />
                </div>

                <div class="form-group">
                  <label class="form-label">Tytuł wyświetlany w menu *</label>
                  <input
                    type="text"
                    class="form-input"
                    placeholder="np. Szablon Raportu Błędu"
                    value={title()}
                    onInput={(e) => setTitle(e.currentTarget.value)}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', 'grid-template-columns': '2fr 1fr 1fr', gap: '10px' }}>
                <div class="form-group">
                  <label class="form-label">Opis pomocniczy</label>
                  <input
                    type="text"
                    class="form-input"
                    placeholder="np. Wstawia checklistę weryfikacji"
                    value={subtitle()}
                    onInput={(e) => setSubtitle(e.currentTarget.value)}
                  />
                </div>

                <div class="form-group">
                  <label class="form-label">Etykieta (Badge)</label>
                  <input
                    type="text"
                    class="form-input"
                    placeholder="np. BUG"
                    value={badge()}
                    onInput={(e) => setBadge(e.currentTarget.value)}
                  />
                </div>

                <div class="form-group">
                  <label class="form-label">Ikona</label>
                  <select
                    class="form-select"
                    value={iconType()}
                    onChange={(e) => setIconType(e.currentTarget.value as any)}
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

              <div class="form-group">
                <label class="form-label">Szablon tekstu do wstawienia *</label>
                <textarea
                  class="form-textarea"
                  rows={3}
                  placeholder="Wpisz treść formatowaną NovumText, np. :::callout[tip]{title='Tytuł'}...:::"
                  value={template()}
                  onInput={(e) => setTemplate(e.currentTarget.value)}
                  style={{ 'font-family': 'var(--font-mono)', 'font-size': '12px' }}
                />
              </div>

              <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '8px' }}>
                <button type="button" class="btn btn-secondary btn-sm" onClick={resetForm}>
                  Anuluj
                </button>
                <button type="button" class="btn btn-primary btn-sm" onClick={handleSave}>
                  <Check size={14} />
                  <span>Zapisz Komendę</span>
                </button>
              </div>
            </div>
          </Show>

          {/* Commands List */}
          <div class="modal-body" style={{ padding: '14px 24px', gap: '8px', flex: 1 }}>
            <For each={filteredCommands()}>
              {(cmd) => (
                <div
                  style={{
                    display: 'flex',
                    'align-items': 'center',
                    'justify-content': 'space-between',
                    padding: '10px 14px',
                    background: cmd.isCustom ? 'var(--accent-subtle)' : 'var(--surface-subtle)',
                    border: cmd.isCustom ? '1px solid var(--accent-border)' : '1px solid var(--border-subtle)',
                    'border-radius': 'var(--radius-md)',
                    transition: 'all var(--transition-fast)',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', 'align-items': 'center', gap: '12px', 'min-width': 0 }}>
                    <div
                      style={{
                        padding: '4px 8px',
                        background: 'var(--accent-subtle)',
                        border: '1px solid var(--accent-border)',
                        'border-radius': '6px',
                        'font-family': 'var(--font-mono)',
                        'font-size': '12px',
                        'font-weight': 700,
                        color: 'var(--accent)',
                        'white-space': 'nowrap',
                      }}
                    >
                      /{cmd.trigger}
                    </div>

                    <div style={{ display: 'flex', 'flex-direction': 'column', 'min-width': 0 }}>
                      <span style={{ 'font-size': '13px', 'font-weight': 600, color: 'var(--text-primary)' }}>
                        {cmd.title}
                      </span>
                      <span style={{ 'font-size': '11px', color: 'var(--text-muted)', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                        {cmd.subtitle}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex-shrink': 0 }}>
                    <span
                      style={{
                        'font-size': '10px',
                        padding: '3px 7px',
                        'border-radius': '4px',
                        background: cmd.isCustom ? 'var(--accent-subtle)' : 'var(--bg-tertiary)',
                        border: '1px solid var(--border-subtle)',
                        color: cmd.isCustom ? 'var(--accent)' : 'var(--text-muted)',
                        'font-weight': 600,
                      }}
                    >
                      {cmd.isCustom ? 'WŁASNA' : 'SYSTEM'}
                    </span>

                    <Show when={cmd.isCustom}>
                      <button
                        type="button"
                        class="btn btn-danger btn-icon"
                        onClick={() => deleteCustomCommand(cmd.id)}
                        title="Usuń tę komendę"
                        aria-label="Usuń tę komendę"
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
          <div class="modal-footer" style={{ 'justify-content': 'space-between', 'align-items': 'center' }}>
            <span style={{ 'font-size': '11.5px', color: 'var(--text-muted)' }}>
              Wpisz <kbd>/</kbd> w nowej linii edytora, by wywołać menu
            </span>

            <button type="button" class="btn btn-secondary" onClick={props.onClose}>
              Zamknij
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};

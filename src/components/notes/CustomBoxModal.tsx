import { type Component, createSignal, For, Show } from 'solid-js';
import {
  Rocket,
  Gem,
  Flame,
  Atom,
  Triangle,
  Sparkles,
  Zap,
  Target,
  Wrench,
  FileText,
  Lock,
  Star,
  Shield,
  CheckCircle2,
  AlertTriangle,
  Info,
  Terminal,
  Users,
  FolderKanban,
  Package,
  Lightbulb,
} from 'lucide-solid';
import '../../styles/modal.css';

interface CustomBoxModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (snippet: string) => void;
}

const LUCIDE_BOX_ICONS = [
  { id: 'rocket', label: 'Katalizator', icon: Rocket },
  { id: 'gem', label: 'Krystalizacja', icon: Gem },
  { id: 'flame', label: 'Iskra / Priorytet', icon: Flame },
  { id: 'atom', label: 'Atomizacja', icon: Atom },
  { id: 'triangle', label: 'Pryzmat', icon: Triangle },
  { id: 'sparkles', label: 'AI & Magia', icon: Sparkles },
  { id: 'zap', label: 'Energia', icon: Zap },
  { id: 'lightbulb', label: 'Pomysł / Tip', icon: Lightbulb },
  { id: 'target', label: 'Cel projektu', icon: Target },
  { id: 'wrench', label: 'Narzędzia', icon: Wrench },
  { id: 'file-text', label: 'Dokument / Notatka', icon: FileText },
  { id: 'lock', label: 'Bezpieczeństwo', icon: Lock },
  { id: 'star', label: 'Wyróżnienie', icon: Star },
  { id: 'shield', label: 'Ochrona WAL', icon: Shield },
  { id: 'check-circle', label: 'Sukces / Gotowe', icon: CheckCircle2 },
  { id: 'alert-triangle', label: 'Ostrzeżenie', icon: AlertTriangle },
  { id: 'info', label: 'Informacja', icon: Info },
  { id: 'terminal', label: 'Kod & CLI', icon: Terminal },
  { id: 'users', label: 'Zespół & Role', icon: Users },
  { id: 'folder-kanban', label: 'Projekt', icon: FolderKanban },
  { id: 'package', label: 'Moduł AST', icon: Package },
];

const COLOR_PRESETS = [
  { label: 'Domyślny', value: '' },
  { label: 'Lazurowy', value: '#38bdf8' },
  { label: 'Szmaragdowy', value: '#4ade80' },
  { label: 'Bursztynowy', value: '#fbbf24' },
  { label: 'Różany', value: '#fb7185' },
  { label: 'Fioletowy', value: '#c084fc' },
  { label: 'Indygo', value: '#818cf8' },
  { label: 'Biały', value: '#f8fafc' },
];

const BORDER_PRESETS = [
  { label: 'Indygo', border: '#6366f1', bg: '#1e1b4b' },
  { label: 'Szmaragd', border: '#10b981', bg: '#064e3b' },
  { label: 'Bursztyn', border: '#f59e0b', bg: '#451a03' },
  { label: 'Róża', border: '#f43f5e', bg: '#4c0519' },
  { label: 'Cyan', border: '#06b6d4', bg: '#083344' },
  { label: 'Ciemnoszary', border: '#475569', bg: '#0f172a' },
];

export const CustomBoxModal: Component<CustomBoxModalProps> = (props) => {
  const [icon, setIcon] = createSignal('rocket');
  const [label, setLabel] = createSignal('Kluczowy Moduł');
  const [textColor, setTextColor] = createSignal('#38bdf8');
  const [selectedTheme, setSelectedTheme] = createSignal(BORDER_PRESETS[0]);
  const [content, setContent] = createSignal('Wpisz tutaj treść swojego wyróżnionego bloku...');

  const activeLucideIcon = () => {
    return LUCIDE_BOX_ICONS.find((item) => item.id === icon());
  };

  const handleInsert = () => {
    const parts: string[] = [];
    if (label().trim()) parts.push(`label="${label().trim()}"`);
    if (icon().trim()) parts.push(`icon="${icon().trim()}"`);
    if (textColor().trim()) parts.push(`color="${textColor().trim()}"`);
    if (selectedTheme().border) parts.push(`border="${selectedTheme().border}"`);
    if (selectedTheme().bg) parts.push(`bg="${selectedTheme().bg}"`);

    const opts = parts.join(', ');
    const snippet = `\nbox{${opts}}\n${content().trim() || 'Treść...'}\nbox{}\n`;
    props.onInsert(snippet);
    props.onClose();
  };

  return (
    <Show when={props.isOpen}>
      <div class="modal-overlay" onClick={props.onClose}>
        <div class="modal-content" style="max-width: 560px;" onClick={(e) => e.stopPropagation()}>
          <div class="modal-header">
            <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
              <Package size={18} color="#8083ff" />
              <h2 class="modal-title" style={{ margin: 0 }}>Kreator Custom Boxa (NVT)</h2>
            </div>
            <button class="modal-close" onClick={props.onClose}>&times;</button>
          </div>

          <div class="modal-body" style="display: flex; flex-direction: column; gap: 14px; max-height: 75vh; overflow-y: auto;">
            {/* Wybór Ikony Lucide */}
            <div class="form-group" style="margin: 0;">
              <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', 'margin-bottom': '6px' }}>
                <label style={{ margin: 0 }}>Wybierz Ikonę Komponentu (Lucide)</label>
                <span style={{ 'font-size': '11px', 'font-family': 'monospace', color: '#c0c1ff' }}>
                  icon="{icon()}"
                </span>
              </div>

              {/* Siatka Ikon Lucide */}
              <div
                style={{
                  display: 'grid',
                  'grid-template-columns': 'repeat(auto-fill, minmax(36px, 1fr))',
                  gap: '6px',
                  background: 'rgba(14, 14, 18, 0.7)',
                  border: '1px solid rgba(144, 143, 160, 0.2)',
                  'border-radius': '8px',
                  padding: '8px',
                  'margin-bottom': '8px',
                }}
              >
                <For each={LUCIDE_BOX_ICONS}>
                  {(item) => {
                    const isSelected = () => icon() === item.id;
                    const IconComp = item.icon;
                    return (
                      <button
                        type="button"
                        class="btn btn-secondary"
                        style={{
                          width: '36px',
                          height: '36px',
                          padding: 0,
                          display: 'flex',
                          'align-items': 'center',
                          'justify-content': 'center',
                          border: isSelected() ? '2px solid #8083ff' : '1px solid rgba(144, 143, 160, 0.2)',
                          background: isSelected() ? 'rgba(99, 102, 241, 0.35)' : 'rgba(255, 255, 255, 0.04)',
                          color: isSelected() ? '#ffffff' : '#908fa0',
                          transition: 'all 0.15s ease',
                        }}
                        onClick={() => setIcon(item.id)}
                        title={`${item.label} (icon="${item.id}")`}
                      >
                        <IconComp size={16} />
                      </button>
                    );
                  }}
                </For>
              </div>

              <input
                type="text"
                class="form-control"
                placeholder="Lub wpisz nazwę ikony lucide / dowolny znak (np. rocket, gem, flame)"
                value={icon()}
                onInput={(e) => setIcon(e.currentTarget.value)}
              />
            </div>

            {/* Etykieta nagłówka */}
            <div class="form-group" style="margin: 0;">
              <label>Etykieta Nagłówka (Tytuł)</label>
              <input
                type="text"
                class="form-control"
                placeholder="np. Architektura, Uwaga, Cel projektu"
                value={label()}
                onInput={(e) => setLabel(e.currentTarget.value)}
              />
            </div>

            {/* Kolor czcionki wewnątrz */}
            <div class="form-group" style="margin: 0;">
              <label>Kolor Czcionki wewnątrz Boxa</label>
              <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px;">
                <For each={COLOR_PRESETS}>
                  {(cp) => (
                    <button
                      type="button"
                      class="btn btn-secondary"
                      style={{
                        padding: '3px 8px',
                        'font-size': '11px',
                        color: cp.value || 'var(--text-primary)',
                        border: textColor() === cp.value ? '2px solid var(--accent)' : '1px solid var(--border)',
                        background: textColor() === cp.value ? 'rgba(99, 102, 241, 0.2)' : 'var(--bg-tertiary)',
                      }}
                      onClick={() => setTextColor(cp.value)}
                    >
                      {cp.label}
                    </button>
                  )}
                </For>
              </div>
              <div style="display: flex; gap: 8px; align-items: center;">
                <input
                  type="text"
                  class="form-control"
                  placeholder="#hex (np. #38bdf8)"
                  value={textColor()}
                  onInput={(e) => setTextColor(e.currentTarget.value)}
                />
                <input
                  type="color"
                  value={textColor() || '#38bdf8'}
                  onInput={(e) => setTextColor(e.currentTarget.value)}
                  style="width: 36px; height: 36px; border: 1px solid var(--border); border-radius: 4px; padding: 0; cursor: pointer; background: transparent;"
                />
              </div>
            </div>

            {/* Motyw ramki i tła */}
            <div class="form-group" style="margin: 0;">
              <label>Styl Obramowania i Tła</label>
              <div style="display: flex; flex-wrap: wrap; gap: 6px;">
                <For each={BORDER_PRESETS}>
                  {(bp) => (
                    <button
                      type="button"
                      class="btn btn-secondary"
                      style={{
                        padding: '4px 10px',
                        'font-size': '12px',
                        border: selectedTheme().border === bp.border ? '2px solid var(--accent)' : '1px solid var(--border)',
                        background: bp.bg,
                        color: bp.border,
                      }}
                      onClick={() => setSelectedTheme(bp)}
                    >
                      {bp.label}
                    </button>
                  )}
                </For>
              </div>
            </div>

            {/* Treść */}
            <div class="form-group" style="margin: 0;">
              <label>Domyślna Treść</label>
              <textarea
                class="form-control"
                rows={2}
                value={content()}
                onInput={(e) => setContent(e.currentTarget.value)}
              />
            </div>

            {/* Podgląd na żywo */}
            <div>
              <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 4px; display: block;">
                Podgląd Na Żywo
              </label>
              <div
                style={{
                  border: `1px solid ${selectedTheme().border}`,
                  'background-color': selectedTheme().bg,
                  'border-radius': '6px',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    'align-items': 'center',
                    gap: '8px',
                    padding: '7px 12px',
                    'border-bottom': `1px solid ${selectedTheme().border}`,
                    color: selectedTheme().border,
                    'font-weight': '600',
                    'font-size': '12px',
                  }}
                >
                  <Show
                    when={activeLucideIcon()}
                    fallback={<span>{icon()}</span>}
                  >
                    {(found) => {
                      const IconComp = found().icon;
                      return <IconComp size={16} />;
                    }}
                  </Show>
                  <span>{label()}</span>
                </div>
                <div
                  style={{
                    padding: '10px 12px',
                    'font-size': '13px',
                    color: textColor() || 'var(--text-primary)',
                  }}
                >
                  {content() || 'Treść...'}
                </div>
              </div>
            </div>
          </div>

          <div class="modal-footer">
            <button class="btn btn-secondary" onClick={props.onClose}>Anuluj</button>
            <button class="btn btn-primary" onClick={handleInsert}>Wstaw Box do Notatki</button>
          </div>
        </div>
      </div>
    </Show>
  );
};

import { type Component, For, Show, createEffect } from 'solid-js';
import {
  FileText,
  Hash,
  Heading1,
  Heading2,
  Heading3,
  Search,
  Sparkles,
  Atom,
  CheckSquare,
  AlertTriangle,
  AlertCircle,
  Flame,
  Lightbulb,
  Info,
  Table2,
  TrendingDown,
  Code,
  Image as ImageIcon,
  Package,
  Calendar,
} from 'lucide-solid';

export interface AutocompleteItem {
  id: string;
  type: 'note' | 'heading' | 'task' | 'slash' | 'event';
  title: string;
  subtitle?: string;
  badge?: string;
  badgeColor?: string;
  iconType?:
    | 'note'
    | 'h1'
    | 'h2'
    | 'h3'
    | 'hash'
    | 'atom'
    | 'column'
    | 'priority'
    | 'sprint'
    | 'tip'
    | 'info'
    | 'warn'
    | 'error'
    | 'table'
    | 'chart'
    | 'code'
    | 'image'
    | 'box'
    | 'calendar';
  level?: number;
  insertTarget: string; // Tekst wstawiany do linku / komendy
  action?: () => void;  // Opcjonalna akcja otwierająca modal (np. CustomBoxModal, ImageModal)
}

export interface NvtAutocompleteProps {
  isOpen: boolean;
  items: AutocompleteItem[];
  selectedIndex: number;
  position: { top: number; left: number };
  query: string;
  mode: 'notes' | 'headings' | 'tasks' | 'slash' | 'events';
  triggerType: 'p' | 'wiki' | 'task' | 'slash' | 'event';
  targetNoteTitle?: string;
  onSelect: (item: AutocompleteItem) => void;
  onHoverIndex?: (index: number) => void;
  onClose: () => void;
}

export const NvtAutocomplete: Component<NvtAutocompleteProps> = (props) => {
  let listRef: HTMLDivElement | undefined;

  // Auto-scroll zaznaczonej pozycji do widoku
  createEffect(() => {
    const idx = props.selectedIndex;
    if (listRef && props.isOpen) {
      const activeEl = listRef.children[idx] as HTMLElement | undefined;
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  });

  return (
    <Show when={props.isOpen}>
      <div
        class="nvt-autocomplete-popup"
        onMouseDown={(e) => {
          // Zapobiega utracie fokusu z textarea przed wykonaniem onClick na pozycji
          e.preventDefault();
        }}
        style={{
          position: 'fixed',
          top: `${props.position.top}px`,
          left: `${props.position.left}px`,
          width: '380px',
          'max-width': 'calc(100vw - 20px)',
          'max-height': '340px',
          background: 'var(--surface-glass-strong)',
          'backdrop-filter': 'blur(24px)',
          '-webkit-backdrop-filter': 'blur(24px)',
          border: '1px solid var(--accent-border)',
          'box-shadow': 'var(--shadow-modal)',
          'border-radius': 'var(--radius-lg)',
          'z-index': 'var(--z-palette)',
          display: 'flex',
          'flex-direction': 'column',
          overflow: 'hidden',
          animation: 'nvtPopupFadeIn 0.15s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {/* Nagłówek IntelliSense */}
        <div
          style={{
            padding: '8px 12px',
            background: 'var(--bg-secondary)',
            'border-bottom': '1px solid var(--border-subtle)',
            display: 'flex',
            'align-items': 'center',
            'justify-content': 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'min-width': 0 }}>
            <Show when={props.mode === 'notes'}>
              <FileText size={13} style={{ color: 'var(--info)', 'flex-shrink': 0 }} />
            </Show>
            <Show when={props.mode === 'headings'}>
              <Hash size={13} style={{ color: 'var(--accent)', 'flex-shrink': 0 }} />
            </Show>
            <Show when={props.mode === 'tasks'}>
              <Atom size={13} style={{ color: 'var(--accent)', 'flex-shrink': 0 }} />
            </Show>
            <Show when={props.mode === 'slash'}>
              <Sparkles size={13} style={{ color: 'var(--warning)', 'flex-shrink': 0 }} />
            </Show>
            <Show when={props.mode === 'events'}>
              <Calendar size={13} style={{ color: 'var(--info)', 'flex-shrink': 0 }} />
            </Show>

            <span
              style={{
                'font-size': '11px',
                'font-weight': 600,
                color:
                  props.mode === 'slash'
                    ? 'var(--warning)'
                    : props.mode === 'notes' || props.mode === 'events'
                    ? 'var(--info)'
                    : 'var(--accent)',
                'text-transform': 'uppercase',
                'letter-spacing': '0.5px',
                'white-space': 'nowrap',
                overflow: 'hidden',
                'text-overflow': 'ellipsis',
              }}
            >
              {props.mode === 'headings'
                ? `Skok do Sekcji (${props.targetNoteTitle || 'Bieżący'})`
                : props.mode === 'tasks'
                ? 'Atrybuty Zadania @task{}'
                : props.mode === 'slash'
                ? 'Szybkie Komendy NovumText /'
                : props.mode === 'events'
                ? 'Wydarzenia Kalendarza @event{}'
                : props.triggerType === 'p'
                ? 'Odnośnik p{} — Wybierz Notatkę'
                : 'Wikilink [[...]] — Wybierz Notatkę'}
            </span>
          </div>

          <span
            style={{
              'font-size': '10px',
              color: 'var(--text-muted)',
              background: 'var(--surface-subtle)',
              border: '1px solid var(--border-subtle)',
              padding: '2px 6px',
              'border-radius': 'var(--radius-sm)',
              'white-space': 'nowrap',
              'flex-shrink': 0,
            }}
          >
            {props.mode === 'notes'
              ? 'Dopisz # dla sekcji'
              : props.mode === 'headings'
              ? `${props.items.length} nagłówków`
              : props.mode === 'tasks'
              ? 'Kolumny • Priorytety'
              : props.mode === 'events'
              ? 'ID / Tytuł wydarzenia'
              : 'Wyróżnienia • Wykresy'}
          </span>
        </div>

        {/* Lista podpowiedzi */}
        <div
          ref={listRef}
          style={{
            'flex-grow': 1,
            'max-height': '240px',
            'overflow-y': 'auto',
            padding: '4px',
            display: 'flex',
            'flex-direction': 'column',
            gap: '2px',
          }}
        >
          <Show
            when={props.items.length > 0}
            fallback={
              <div
                style={{
                  padding: '20px 12px',
                  'text-align': 'center',
                  color: 'var(--text-muted)',
                  'font-size': '12px',
                  display: 'flex',
                  'flex-direction': 'column',
                  'align-items': 'center',
                  gap: '6px',
                }}
              >
                <Search size={16} style={{ color: 'var(--text-muted)' }} />
                <span>Brak pasujących elementów</span>
              </div>
            }
          >
            <For each={props.items}>
              {(item, idx) => {
                const isSelected = () => idx() === props.selectedIndex;

                return (
                  <div
                    onMouseEnter={() => props.onHoverIndex?.(idx())}
                    onClick={() => props.onSelect(item)}
                    style={{
                      display: 'flex',
                      'align-items': 'center',
                      'justify-content': 'space-between',
                      padding: '7px 10px',
                      'border-radius': '6px',
                      cursor: 'pointer',
                      transition: 'background-color 0.1s ease, border-color 0.1s ease',
                      background: isSelected()
                        ? 'var(--accent-subtle)'
                        : 'transparent',
                      border: isSelected()
                        ? '1px solid var(--accent-border)'
                        : '1px solid transparent',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        'align-items': 'center',
                        gap: '8px',
                        'min-width': 0,
                        flex: 1,
                      }}
                    >
                      {/* Ikona typu elementu */}
                      <div
                        style={{
                          'flex-shrink': 0,
                          width: '20px',
                          display: 'flex',
                          'align-items': 'center',
                          'justify-content': 'center',
                        }}
                      >
                        <Show when={item.iconType === 'note' || (!item.iconType && item.type === 'note')}>
                          <FileText size={14} style={{ color: 'var(--info)' }} />
                        </Show>
                        <Show when={item.iconType === 'h1' || item.level === 1}>
                          <Heading1 size={14} style={{ color: 'var(--accent)' }} />
                        </Show>
                        <Show when={item.iconType === 'h2' || item.level === 2}>
                          <Heading2 size={13} style={{ color: 'var(--accent-hover)' }} />
                        </Show>
                        <Show when={item.iconType === 'h3' || (item.level || 0) >= 3}>
                          <Heading3 size={12} style={{ color: 'var(--text-secondary)' }} />
                        </Show>
                        <Show when={item.iconType === 'atom'}>
                          <Atom size={14} style={{ color: 'var(--accent)' }} />
                        </Show>
                        <Show when={item.iconType === 'column'}>
                          <CheckSquare size={14} style={{ color: 'var(--info)' }} />
                        </Show>
                        <Show when={item.iconType === 'priority'}>
                          <AlertTriangle size={14} style={{ color: 'var(--warning)' }} />
                        </Show>
                        <Show when={item.iconType === 'sprint'}>
                          <Flame size={14} style={{ color: 'var(--warning)' }} />
                        </Show>
                        <Show when={item.iconType === 'tip'}>
                          <Lightbulb size={14} style={{ color: 'var(--info)' }} />
                        </Show>
                        <Show when={item.iconType === 'info'}>
                          <Info size={14} style={{ color: 'var(--accent)' }} />
                        </Show>
                        <Show when={item.iconType === 'warn'}>
                          <AlertTriangle size={14} style={{ color: 'var(--warning)' }} />
                        </Show>
                        <Show when={item.iconType === 'error'}>
                          <AlertCircle size={14} style={{ color: 'var(--error)' }} />
                        </Show>
                        <Show when={item.iconType === 'table'}>
                          <Table2 size={14} style={{ color: 'var(--success)' }} />
                        </Show>
                        <Show when={item.iconType === 'chart'}>
                          <TrendingDown size={14} style={{ color: 'var(--accent)' }} />
                        </Show>
                        <Show when={item.iconType === 'code'}>
                          <Code size={14} style={{ color: 'var(--text-secondary)' }} />
                        </Show>
                        <Show when={item.iconType === 'image'}>
                          <ImageIcon size={14} style={{ color: 'var(--info)' }} />
                        </Show>
                        <Show when={item.iconType === 'box'}>
                          <Package size={14} style={{ color: 'var(--accent)' }} />
                        </Show>
                        <Show when={item.iconType === 'calendar'}>
                          <Calendar size={14} style={{ color: 'var(--info)' }} />
                        </Show>
                      </div>

                      {/* Tytuł i podtytuł */}
                      <div
                        style={{
                          display: 'flex',
                          'flex-direction': 'column',
                          'min-width': 0,
                        }}
                      >
                        <span
                          style={{
                            'font-size': '12.5px',
                            'font-weight': isSelected() ? 600 : 500,
                            color: 'var(--text-primary)',
                            'white-space': 'nowrap',
                            overflow: 'hidden',
                            'text-overflow': 'ellipsis',
                          }}
                        >
                          {item.title}
                        </span>

                        <Show when={item.subtitle}>
                          <span
                            style={{
                              'font-size': '10.5px',
                              color: isSelected() ? 'var(--text-secondary)' : 'var(--text-muted)',
                              'white-space': 'nowrap',
                              overflow: 'hidden',
                              'text-overflow': 'ellipsis',
                            }}
                          >
                            {item.subtitle}
                          </span>
                        </Show>
                      </div>
                    </div>

                    {/* Badge z prawej strony */}
                    <Show when={item.badge}>
                      <span
                        style={{
                          'flex-shrink': 0,
                          'font-size': '10px',
                          padding: '2px 6px',
                          'border-radius': 'var(--radius-sm)',
                          background: item.badgeColor
                            ? `rgba(${item.badgeColor}, 0.18)`
                            : isSelected()
                            ? 'var(--accent-subtle)'
                            : 'var(--surface-subtle)',
                          color: isSelected() ? 'var(--text-primary)' : 'var(--text-secondary)',
                          'margin-left': '8px',
                          border: item.badgeColor
                            ? `1px solid rgba(${item.badgeColor}, 0.4)`
                            : '1px solid var(--border-subtle)',
                        }}
                      >
                        {item.badge}
                      </span>
                    </Show>
                  </div>
                );
              }}
            </For>
          </Show>
        </div>

        {/* Pasek skrótów klawiaturowych (Footer) */}
        <div
          style={{
            padding: '5px 10px',
            background: 'var(--bg-secondary)',
            'border-top': '1px solid var(--border-subtle)',
            display: 'flex',
            'align-items': 'center',
            'justify-content': 'space-between',
            'font-size': '10px',
            color: 'var(--text-muted)',
          }}
        >
          <div style={{ display: 'flex', gap: '8px' }}>
            <span>
              <kbd>↑↓</kbd> Nawigacja
            </span>
            <span>
              <kbd>↵</kbd> lub <kbd>Tab</kbd> Wybierz
            </span>
          </div>
          <span>
            <kbd>Esc</kbd> Zamknij
          </span>
        </div>
      </div>
    </Show>
  );
};

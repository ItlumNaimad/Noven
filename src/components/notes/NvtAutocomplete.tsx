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
        style={{
          position: 'fixed',
          top: `${props.position.top}px`,
          left: `${props.position.left}px`,
          width: '380px',
          'max-height': '340px',
          background: 'rgba(15, 15, 23, 0.96)',
          'backdrop-filter': 'blur(24px)',
          '-webkit-backdrop-filter': 'blur(24px)',
          border: '1px solid rgba(99, 102, 241, 0.35)',
          'box-shadow':
            '0 20px 45px rgba(0, 0, 0, 0.7), 0 0 24px rgba(99, 102, 241, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
          'border-radius': '10px',
          'z-index': 1000,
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
            background: 'rgba(24, 24, 36, 0.85)',
            'border-bottom': '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            'align-items': 'center',
            'justify-content': 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
            <Show when={props.mode === 'notes'}>
              <FileText size={13} color="#38bdf8" />
            </Show>
            <Show when={props.mode === 'headings'}>
              <Hash size={13} color="#a855f7" />
            </Show>
            <Show when={props.mode === 'tasks'}>
              <Atom size={13} color="#818cf8" />
            </Show>
            <Show when={props.mode === 'slash'}>
              <Sparkles size={13} color="#f59e0b" />
            </Show>
            <Show when={props.mode === 'events'}>
              <Calendar size={13} color="#38bdf8" />
            </Show>

            <span
              style={{
                'font-size': '11px',
                'font-weight': 600,
                color:
                  props.mode === 'headings'
                    ? '#c084fc'
                    : props.mode === 'tasks'
                    ? '#818cf8'
                    : props.mode === 'slash'
                    ? '#fbbf24'
                    : props.mode === 'events'
                    ? '#38bdf8'
                    : '#7dd3fc',
                'text-transform': 'uppercase',
                'letter-spacing': '0.5px',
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
              color: 'rgba(255, 255, 255, 0.5)',
              background: 'rgba(255, 255, 255, 0.06)',
              padding: '2px 6px',
              'border-radius': '4px',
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
                  color: 'var(--text-muted, #94a3b8)',
                  'font-size': '12px',
                  display: 'flex',
                  'flex-direction': 'column',
                  'align-items': 'center',
                  gap: '6px',
                }}
              >
                <Search size={16} color="#64748b" />
                <span>Brak pasujących elementów</span>
              </div>
            }
          >
            <For each={props.items}>
              {(item, idx) => {
                const isSelected = () => idx() === props.selectedIndex;

                return (
                  <div
                    onClick={() => props.onSelect(item)}
                    style={{
                      display: 'flex',
                      'align-items': 'center',
                      'justify-content': 'space-between',
                      padding: '7px 10px',
                      'border-radius': '6px',
                      cursor: 'pointer',
                      transition: 'all 0.12s ease',
                      background: isSelected()
                        ? 'rgba(99, 102, 241, 0.25)'
                        : 'transparent',
                      border: isSelected()
                        ? '1px solid rgba(99, 102, 241, 0.5)'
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
                          <FileText size={14} color="#38bdf8" />
                        </Show>
                        <Show when={item.iconType === 'h1' || item.level === 1}>
                          <Heading1 size={14} color="#ec4899" />
                        </Show>
                        <Show when={item.iconType === 'h2' || item.level === 2}>
                          <Heading2 size={13} color="#a855f7" />
                        </Show>
                        <Show when={item.iconType === 'h3' || (item.level || 0) >= 3}>
                          <Heading3 size={12} color="#818cf8" />
                        </Show>
                        <Show when={item.iconType === 'atom'}>
                          <Atom size={14} color="#818cf8" />
                        </Show>
                        <Show when={item.iconType === 'column'}>
                          <CheckSquare size={14} color="#38bdf8" />
                        </Show>
                        <Show when={item.iconType === 'priority'}>
                          <AlertTriangle size={14} color="#f59e0b" />
                        </Show>
                        <Show when={item.iconType === 'sprint'}>
                          <Flame size={14} color="#f59e0b" />
                        </Show>
                        <Show when={item.iconType === 'tip'}>
                          <Lightbulb size={14} color="#38bdf8" />
                        </Show>
                        <Show when={item.iconType === 'info'}>
                          <Info size={14} color="#818cf8" />
                        </Show>
                        <Show when={item.iconType === 'warn'}>
                          <AlertTriangle size={14} color="#f59e0b" />
                        </Show>
                        <Show when={item.iconType === 'error'}>
                          <AlertCircle size={14} color="#f43f5e" />
                        </Show>
                        <Show when={item.iconType === 'table'}>
                          <Table2 size={14} color="#10b981" />
                        </Show>
                        <Show when={item.iconType === 'chart'}>
                          <TrendingDown size={14} color="#a855f7" />
                        </Show>
                        <Show when={item.iconType === 'code'}>
                          <Code size={14} color="#e2e8f0" />
                        </Show>
                        <Show when={item.iconType === 'image'}>
                          <ImageIcon size={14} color="#38bdf8" />
                        </Show>
                        <Show when={item.iconType === 'box'}>
                          <Package size={14} color="#c084fc" />
                        </Show>
                        <Show when={item.iconType === 'calendar'}>
                          <Calendar size={14} color="#38bdf8" />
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
                            color: isSelected() ? '#ffffff' : '#e2e8f0',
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
                              color: isSelected() ? '#cbd5e1' : '#94a3b8',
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
                          'border-radius': '4px',
                          background: item.badgeColor
                            ? `rgba(${item.badgeColor}, 0.2)`
                            : isSelected()
                            ? 'rgba(99, 102, 241, 0.4)'
                            : 'rgba(255, 255, 255, 0.07)',
                          color: isSelected() ? '#e0e7ff' : '#94a3b8',
                          'margin-left': '8px',
                          border: item.badgeColor ? `1px solid rgba(${item.badgeColor}, 0.4)` : 'none',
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
            background: 'rgba(10, 10, 16, 0.95)',
            'border-top': '1px solid rgba(255, 255, 255, 0.06)',
            display: 'flex',
            'align-items': 'center',
            'justify-content': 'space-between',
            'font-size': '10px',
            color: 'var(--text-muted, #94a3b8)',
          }}
        >
          <div style={{ display: 'flex', gap: '8px' }}>
            <span>
              <kbd style={{ padding: '1px 3px', background: 'rgba(255,255,255,0.08)', 'border-radius': '3px' }}>↑↓</kbd> Nawigacja
            </span>
            <span>
              <kbd style={{ padding: '1px 3px', background: 'rgba(255,255,255,0.08)', 'border-radius': '3px' }}>↵</kbd> lub <kbd style={{ padding: '1px 3px', background: 'rgba(255,255,255,0.08)', 'border-radius': '3px' }}>Tab</kbd> Wybierz
            </span>
          </div>
          <span>
            <kbd style={{ padding: '1px 3px', background: 'rgba(255,255,255,0.08)', 'border-radius': '3px' }}>Esc</kbd> Zamknij
          </span>
        </div>
      </div>
    </Show>
  );
};

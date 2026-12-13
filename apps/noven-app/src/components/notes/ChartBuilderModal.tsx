import { type Component, createSignal, createEffect, onCleanup, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import {
  TrendingDown,
  BarChart3,
  PieChart,
  Percent,
  Check,
  X,
  SlidersHorizontal,
  Layers,
  Eye,
} from 'lucide-solid';
import '../../styles/modal.css';

interface SprintItem {
  id: string;
  name: string;
  is_active: boolean;
  is_completed: boolean;
}

interface ChartBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (snippet: string) => void;
  projectId?: string;
}

const CHART_TYPES = [
  { id: 'burndown', label: 'Burndown Sprintu', icon: TrendingDown, desc: 'Faktyczne wypalanie atomów w sprincie z bazy SQLite' },
  { id: 'velocity', label: 'Velocity Sprintów', icon: Layers, desc: 'Historia dowiezionych punktów w kolejnych sprintach' },
  { id: 'bar_graph', label: 'Słupkowy (Dzienny)', icon: BarChart3, desc: 'Dzienny dowóz ukończonych zadań lub wartości własne' },
  { id: 'circle_graph', label: 'Donut (Status Atomów)', icon: PieChart, desc: 'Rozkład statusów z kolumn Kanban projektu' },
  { id: 'progress_bar', label: 'Pasek Postępu', icon: Percent, desc: 'Dynamiczny gradient postępu sprintu lub zadania' },
];

const THEME_PRESETS = [
  { id: 'indigo', label: 'Indygo', color: '#6366f1' },
  { id: 'emerald', label: 'Szmaragd', color: '#10b981' },
  { id: 'amber', label: 'Bursztyn', color: '#f59e0b' },
  { id: 'rose', label: 'Róża', color: '#f43f5e' },
  { id: 'cyan', label: 'Cyjan', color: '#06b6d4' },
  { id: 'violet', label: 'Fiolet', color: '#8b5cf6' },
];

export const ChartBuilderModal: Component<ChartBuilderModalProps> = (props) => {
  const [chartType, setChartType] = createSignal<'burndown' | 'velocity' | 'bar_graph' | 'circle_graph' | 'progress_bar'>('burndown');
  const [theme, setTheme] = createSignal('indigo');
  const [sprintSelection, setSprintSelection] = createSignal('active');
  const [title, setTitle] = createSignal('');
  const [height, setHeight] = createSignal(160);
  const [sprints, setSprints] = createSignal<SprintItem[]>([]);

  // Opcje dla burndown
  const [showIdeal, setShowIdeal] = createSignal(true);
  const [showDots, setShowDots] = createSignal(true);

  // Opcje dla velocity
  const [velocityTarget, setVelocityTarget] = createSignal(30);
  const [velocityLimit, setVelocityLimit] = createSignal(5);

  // Opcje dla bar_graph
  const [barDays, setBarDays] = createSignal(7);

  // Opcje dla progress_bar
  const [progressVal, setProgressVal] = createSignal(75);
  const [progressMax, setProgressMax] = createSignal(100);
  const [progressUnit, setProgressUnit] = createSignal('%');

  // Ładowanie listy sprintów z projektu
  createEffect(() => {
    if (props.isOpen && props.projectId) {
      invoke<SprintItem[]>('list_sprints', { projectId: props.projectId })
        .then((data) => setSprints(data || []))
        .catch(() => setSprints([]));
    }
  });

  const generatedSnippet = () => {
    const type = chartType();
    const parts: string[] = [];

    if (title().trim()) {
      parts.push(`title="${title().trim()}"`);
    }

    if (theme() !== 'indigo') {
      parts.push(`theme="${theme()}"`);
    }

    if (height() !== 160) {
      parts.push(`height=${height()}`);
    }

    switch (type) {
      case 'burndown':
        if (sprintSelection() === 'active') {
          parts.push(`sprint="active"`);
        } else if (sprintSelection()) {
          parts.push(`sprint="${sprintSelection()}"`);
        }
        if (!showIdeal()) parts.push('ideal=false');
        if (!showDots()) parts.push('dots=false');
        break;

      case 'velocity':
        if (velocityTarget() !== 30) parts.push(`target=${velocityTarget()}`);
        if (velocityLimit() !== 5) parts.push(`limit=${velocityLimit()}`);
        break;

      case 'bar_graph':
        if (barDays() !== 7) parts.push(`days=${barDays()}`);
        break;

      case 'circle_graph':
        break;

      case 'progress_bar':
        if (sprintSelection() === 'active') {
          parts.push(`sprint="active"`);
        } else if (sprintSelection() && sprintSelection() !== 'manual') {
          parts.push(`sprint="${sprintSelection()}"`);
        } else {
          parts.push(`value=${progressVal()}`);
          parts.push(`max=${progressMax()}`);
          if (progressUnit()) parts.push(`unit="${progressUnit()}"`);
        }
        break;
    }

    const paramsStr = parts.length > 0 ? `{${parts.join(', ')}}` : '';
    return `\n${type}${paramsStr}\n`;
  };

  createEffect(() => {
    if (!props.isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        props.onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    onCleanup(() => window.removeEventListener('keydown', handleEsc));
  });

  const handleInsert = () => {
    props.onInsert(generatedSnippet());
    props.onClose();
  };

  return (
    <Show when={props.isOpen}>
      <div class="modal-overlay" onClick={props.onClose}>
        <div class="modal-content" style="width: min(620px, 95vw);" onClick={(e) => e.stopPropagation()}>
          {/* Nagłówek okna */}
          <div class="modal-header">
            <div style="display: flex; align-items: center; gap: 8px;">
              <SlidersHorizontal size={18} style={{ color: 'var(--accent)' }} />
              <span class="modal-title">Kreator Wykresów NovumText (.nvt)</span>
            </div>
            <button type="button" class="modal-close-btn" onClick={props.onClose} title="Zamknij (Esc)" aria-label="Zamknij">
              <X size={16} />
            </button>
          </div>

          <div class="modal-body" style="max-height: 72vh;">
            {/* Wybór typu wykresu */}
            <div class="form-group">
              <label class="form-label">Typ Wykresu</label>
              <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px;">
                <For each={CHART_TYPES}>
                  {(item) => {
                    const isSelected = () => chartType() === item.id;
                    return (
                      <button
                        type="button"
                        onClick={() => setChartType(item.id as any)}
                        style={{
                          display: 'flex',
                          'flex-direction': 'column',
                          'align-items': 'center',
                          'justify-content': 'center',
                          gap: '6px',
                          padding: '10px 6px',
                          'border-radius': 'var(--radius-md)',
                          border: isSelected() ? '2px solid var(--accent)' : '1px solid var(--border)',
                          background: isSelected() ? 'var(--accent-subtle)' : 'var(--bg-secondary)',
                          color: isSelected() ? 'var(--text-primary)' : 'var(--text-secondary)',
                          cursor: 'pointer',
                          transition: 'all var(--transition-normal)',
                          'text-align': 'center',
                        }}
                      >
                        <item.icon size={18} style={{ color: isSelected() ? 'var(--accent)' : 'currentColor' }} />
                        <span style="font-size: 11px; font-weight: 600; line-height: 1.2;">{item.label}</span>
                      </button>
                    );
                  }}
                </For>
              </div>
            </div>

            {/* Wybór motywu kolorystycznego */}
            <div class="form-group">
              <label class="form-label">Paleta Kolorystyczna (Theme)</label>
              <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                <For each={THEME_PRESETS}>
                  {(p) => {
                    const isSelected = () => theme() === p.id;
                    return (
                      <button
                        type="button"
                        onClick={() => setTheme(p.id)}
                        style={{
                          display: 'inline-flex',
                          'align-items': 'center',
                          gap: '6px',
                          padding: '6px 12px',
                          'border-radius': 'var(--radius-full)',
                          border: isSelected() ? `2px solid ${p.color}` : '1px solid var(--border)',
                          background: isSelected() ? `${p.color}22` : 'var(--bg-secondary)',
                          color: 'var(--text-primary)',
                          'font-size': '12px',
                          'font-weight': isSelected() ? '600' : '500',
                          cursor: 'pointer',
                        }}
                      >
                        <span style={{ width: '10px', height: '10px', 'border-radius': '50%', background: p.color, display: 'inline-block' }}></span>
                        <span>{p.label}</span>
                      </button>
                    );
                  }}
                </For>
              </div>
            </div>

            {/* Konfiguracja powiązania ze sprintem */}
            <Show when={chartType() === 'burndown' || chartType() === 'progress_bar'}>
              <div class="form-group">
                <label class="form-label">Powiązany Sprint (Źródło danych SQLite)</label>
                <select
                  class="form-select"
                  value={sprintSelection()}
                  onChange={(e) => setSprintSelection(e.currentTarget.value)}
                >
                  <option value="active">Aktywny Sprint (Live Binding)</option>
                  <For each={sprints()}>
                    {(sp) => (
                      <option value={sp.name}>
                        {sp.name} {sp.is_active ? '(Aktualny)' : sp.is_completed ? '(Ukończony)' : ''}
                      </option>
                    )}
                  </For>
                  <Show when={chartType() === 'progress_bar'}>
                    <option value="manual">Własne wartości ręczne</option>
                  </Show>
                </select>
                <span style="font-size: 11px; color: var(--text-muted);">
                  Wykres pobierze rzeczywiste zadania i ich daty ukończenia z bazy SQLite tego sprintu.
                </span>
              </div>
            </Show>

            {/* Opcje szczegółowe Burndown */}
            <Show when={chartType() === 'burndown'}>
              <div style="display: flex; gap: 20px; align-items: center; flex-wrap: wrap;">
                <label style="display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-secondary); cursor: pointer;">
                  <input
                    type="checkbox"
                    checked={showIdeal()}
                    onChange={(e) => setShowIdeal(e.currentTarget.checked)}
                    style={{ 'accent-color': 'var(--accent)' }}
                  />
                  <span>Linia idealnego tempa (przerywana)</span>
                </label>
                <label style="display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-secondary); cursor: pointer;">
                  <input
                    type="checkbox"
                    checked={showDots()}
                    onChange={(e) => setShowDots(e.currentTarget.checked)}
                    style={{ 'accent-color': 'var(--accent)' }}
                  />
                  <span>Punkty dzienne na wykresie</span>
                </label>
              </div>
            </Show>

            {/* Opcje szczegółowe Velocity */}
            <Show when={chartType() === 'velocity'}>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
                <div class="form-group">
                  <label class="form-label">Cel sprintu (Target pkt)</label>
                  <input
                    type="number"
                    class="form-input"
                    value={velocityTarget()}
                    onInput={(e) => setVelocityTarget(Number(e.currentTarget.value) || 30)}
                  />
                </div>
                <div class="form-group">
                  <label class="form-label">Liczba ostatnich sprintów</label>
                  <input
                    type="number"
                    class="form-input"
                    value={velocityLimit()}
                    onInput={(e) => setVelocityLimit(Number(e.currentTarget.value) || 5)}
                  />
                </div>
              </div>
            </Show>

            {/* Opcje szczegółowe Bar Graph */}
            <Show when={chartType() === 'bar_graph'}>
              <div class="form-group">
                <label class="form-label">Zakres dni wstecz</label>
                <select
                  class="form-select"
                  value={barDays()}
                  onChange={(e) => setBarDays(Number(e.currentTarget.value))}
                >
                  <option value={7}>Ostatnie 7 dni (Tydzień)</option>
                  <option value={14}>Ostatnie 14 dni (2 Tygodnie)</option>
                  <option value={30}>Ostatnie 30 dni (Miesiąc)</option>
                </select>
              </div>
            </Show>

            {/* Opcje szczegółowe Paska Postępu przy wartościach ręcznych */}
            <Show when={chartType() === 'progress_bar' && sprintSelection() === 'manual'}>
              <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px;">
                <div class="form-group">
                  <label class="form-label">Wartość</label>
                  <input
                    type="number"
                    class="form-input"
                    value={progressVal()}
                    onInput={(e) => setProgressVal(Number(e.currentTarget.value) || 0)}
                  />
                </div>
                <div class="form-group">
                  <label class="form-label">Maksimum</label>
                  <input
                    type="number"
                    class="form-input"
                    value={progressMax()}
                    onInput={(e) => setProgressMax(Number(e.currentTarget.value) || 100)}
                  />
                </div>
                <div class="form-group">
                  <label class="form-label">Jednostka</label>
                  <input
                    type="text"
                    class="form-input"
                    value={progressUnit()}
                    onInput={(e) => setProgressUnit(e.currentTarget.value)}
                  />
                </div>
              </div>
            </Show>

            {/* Opcjonalny tytuł i wysokość */}
            <div style="display: grid; grid-template-columns: 2fr 1fr; gap: 12px;">
              <div class="form-group">
                <label class="form-label">Własny tytuł wykresu (opcjonalnie)</label>
                <input
                  type="text"
                  class="form-input"
                  placeholder="Pozostaw puste dla domyślnego"
                  value={title()}
                  onInput={(e) => setTitle(e.currentTarget.value)}
                />
              </div>
              <div class="form-group">
                <label class="form-label">Wysokość (px)</label>
                <select
                  class="form-select"
                  value={height()}
                  onChange={(e) => setHeight(Number(e.currentTarget.value))}
                >
                  <option value={140}>140 px (Kompaktowy)</option>
                  <option value={160}>160 px (Domyślny)</option>
                  <option value={200}>200 px (Średni)</option>
                  <option value={240}>240 px (Duży)</option>
                </select>
              </div>
            </div>

            {/* Podgląd kodu NovumText na żywo */}
            <div style="background: var(--surface-input); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 12px;">
              <div style="font-size: 11px; font-weight: 600; color: var(--text-muted); margin-bottom: 6px; display: flex; align-items: center; gap: 6px;">
                <Eye size={12} />
                <span>Wygenerowany znacznik NovumText (.nvt):</span>
              </div>
              <pre style="margin: 0; font-family: var(--font-mono); font-size: 12px; color: var(--accent); white-space: pre-wrap; word-break: break-all;">
                {generatedSnippet().trim()}
              </pre>
            </div>
          </div>

          {/* Stopka okna */}
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" onClick={props.onClose}>
              Anuluj
            </button>
            <button type="button" class="btn btn-primary" onClick={handleInsert}>
              <Check size={15} />
              <span>Wstaw Wykres</span>
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};

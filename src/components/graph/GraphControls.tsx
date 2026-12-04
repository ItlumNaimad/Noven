import { type Component, createEffect, createSignal, For, Show } from 'solid-js';
import {
  Search,
  X,
  ChevronUp,
  ChevronDown,
  SlidersHorizontal,
  Share2,
  CircleDot,
  PanelLeftClose,
  Pin,
  RotateCcw,
} from 'lucide-solid';

export type LocalDepthMode = 'all' | '1' | '2';

export interface GraphProjectOption {
  id: string;
  name: string;
  color: string;
}

interface GraphControlsProps {
  searchQuery: string;
  onSearchChange: (query: string) => void;
  matchCount: number;
  activeMatchIndex: number;
  onPrevMatch: () => void;
  onNextMatch: () => void;
  focusSearchTrigger?: number;
  chargeStrength: number;
  onChargeChange: (val: number) => void;
  linkDistance: number;
  onDistanceChange: (val: number) => void;
  showHeadings: boolean;
  onToggleShowHeadings: (val: boolean) => void;
  hideOrphans: boolean;
  onToggleHideOrphans: (val: boolean) => void;
  localDepth: LocalDepthMode;
  onLocalDepthChange: (mode: LocalDepthMode) => void;
  hasSelectedNode: boolean;
  pinOnDrag: boolean;
  onTogglePinOnDrag: (val: boolean) => void;
  projects: GraphProjectOption[];
  selectedProjectIds: string[];
  onToggleProjectFilter: (projectId: string) => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  nodesCount: number;
  totalNodesCount: number;
  edgesCount: number;
}

export const GraphControls: Component<GraphControlsProps> = (props) => {
  const [collapsed, setCollapsed] = createSignal(false);
  let searchInputRef: HTMLInputElement | undefined;

  let prevFocusTrigger: number | undefined;
  createEffect(() => {
    const trigger = props.focusSearchTrigger;
    if (prevFocusTrigger === undefined) {
      prevFocusTrigger = trigger;
      return;
    }
    if (trigger !== prevFocusTrigger) {
      prevFocusTrigger = trigger;
      if (collapsed()) {
        setCollapsed(false);
      }
      queueMicrotask(() => {
        searchInputRef?.focus();
        searchInputRef?.select();
      });
    }
  });

  const handleSearchKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) {
        props.onPrevMatch();
      } else {
        props.onNextMatch();
      }
    } else if (e.key === 'Escape') {
      if (props.searchQuery) {
        e.stopPropagation();
        props.onSearchChange('');
      } else {
        searchInputRef?.blur();
      }
    }
  };

  const matchLabel = () => {
    if (!props.searchQuery.trim()) return '';
    if (props.matchCount === 0) return '0 / 0';
    return `${props.activeMatchIndex + 1} / ${props.matchCount}`;
  };

  return (
    <Show
      when={!collapsed()}
      fallback={
        <button
          type="button"
          class="graph-controls-pill"
          onClick={() => setCollapsed(false)}
          title="Rozwiń panel sterowania i filtrów"
        >
          <SlidersHorizontal size={14} class="graph-hud-icon" />
          <span>Filtry & Fizyka</span>
          <Show when={props.hasActiveFilters || props.searchQuery.trim().length > 0}>
            <span class="graph-pill-badge">Aktywne</span>
          </Show>
          <span class="graph-pill-count">{props.nodesCount}</span>
        </button>
      }
    >
      <aside class="graph-controls-panel" aria-label="Panel sterowania grafem">
        {/* Nagłówek HUD */}
        <div class="graph-hud-header">
          <div class="graph-hud-title">
            <SlidersHorizontal size={13} class="graph-hud-icon" />
            <span>Matryca Powiązań</span>
          </div>
          <div class="graph-hud-header-actions">
            <Show when={props.hasActiveFilters}>
              <button
                type="button"
                class="graph-icon-btn"
                onClick={props.onResetFilters}
                title="Wyczyść filtry"
              >
                <RotateCcw size={13} />
              </button>
            </Show>
            <button
              type="button"
              class="graph-icon-btn"
              onClick={() => setCollapsed(true)}
              title="Zwiń panel"
            >
              <PanelLeftClose size={14} />
            </button>
          </div>
        </div>

        {/* Wyszukiwarka z nawigacją po trafieniach */}
        <div class="graph-search-block">
          <div class="graph-search-wrapper">
            <Search size={13} class="graph-search-icon" />
            <input
              ref={searchInputRef}
              type="text"
              class="graph-search-input"
              placeholder="Szukaj węzła... (Ctrl+F)"
              value={props.searchQuery}
              onInput={(e) => props.onSearchChange(e.currentTarget.value)}
              onKeyDown={handleSearchKeyDown}
            />
            <Show when={props.searchQuery.length > 0}>
              <button
                type="button"
                class="graph-search-clear"
                onClick={() => props.onSearchChange('')}
                title="Wyczyść wyszukiwanie"
              >
                <X size={12} />
              </button>
            </Show>
          </div>

          <Show when={props.searchQuery.trim().length > 0}>
            <div class="graph-search-nav">
              <span
                class="graph-search-count"
                classList={{ 'is-empty': props.matchCount === 0 }}
              >
                {matchLabel()}
              </span>
              <div class="graph-search-nav-btns">
                <button
                  type="button"
                  class="graph-search-nav-btn"
                  disabled={props.matchCount === 0}
                  onClick={props.onPrevMatch}
                  title="Poprzednie trafienie (Shift+Enter)"
                >
                  <ChevronUp size={13} />
                </button>
                <button
                  type="button"
                  class="graph-search-nav-btn"
                  disabled={props.matchCount === 0}
                  onClick={props.onNextMatch}
                  title="Następne trafienie (Enter)"
                >
                  <ChevronDown size={13} />
                </button>
              </div>
            </div>
          </Show>
        </div>

        {/* Filtry struktury */}
        <div class="graph-section">
          <div class="graph-section-label">Filtry Widoku</div>

          <label class="graph-switch-row">
            <span class="graph-switch-text">Pokaż nagłówki</span>
            <input
              type="checkbox"
              class="graph-switch-input"
              checked={props.showHeadings}
              onChange={(e) => props.onToggleShowHeadings(e.currentTarget.checked)}
            />
            <span class="graph-switch-track" aria-hidden="true" />
          </label>

          <label class="graph-switch-row">
            <span class="graph-switch-text">Ukryj izolowane (sieroty)</span>
            <input
              type="checkbox"
              class="graph-switch-input"
              checked={props.hideOrphans}
              onChange={(e) => props.onToggleHideOrphans(e.currentTarget.checked)}
            />
            <span class="graph-switch-track" aria-hidden="true" />
          </label>

          <label class="graph-switch-row" title="Przypina przeciągnięty węzeł w miejscu upuszczenia (lub przytrzymaj Shift)">
            <span class="graph-switch-text">
              <Pin size={11} class="graph-inline-icon" />
              Przypinaj po przeciągnięciu
            </span>
            <input
              type="checkbox"
              class="graph-switch-input"
              checked={props.pinOnDrag}
              onChange={(e) => props.onTogglePinOnDrag(e.currentTarget.checked)}
            />
            <span class="graph-switch-track" aria-hidden="true" />
          </label>

          {/* Głębokość lokalna */}
          <div class="graph-depth-group">
            <div class="graph-slider-label">
              <span>Głębokość lokalna</span>
              <Show when={!props.hasSelectedNode && props.localDepth !== 'all'}>
                <span class="graph-hint-text">Wybierz węzeł</span>
              </Show>
            </div>
            <div class="graph-segmented" role="group" aria-label="Głębokość lokalna">
              <button
                type="button"
                class="graph-segment-btn"
                classList={{ active: props.localDepth === 'all' }}
                onClick={() => props.onLocalDepthChange('all')}
              >
                Wszystkie
              </button>
              <button
                type="button"
                class="graph-segment-btn"
                classList={{ active: props.localDepth === '1' }}
                disabled={!props.hasSelectedNode}
                title={
                  props.hasSelectedNode
                    ? 'Pokaż tylko bezpośrednich sąsiadów (1-hop)'
                    : 'Kliknij węzeł, aby włączyć widok lokalny'
                }
                onClick={() => props.onLocalDepthChange('1')}
              >
                1-hop
              </button>
              <button
                type="button"
                class="graph-segment-btn"
                classList={{ active: props.localDepth === '2' }}
                disabled={!props.hasSelectedNode}
                title={
                  props.hasSelectedNode
                    ? 'Pokaż sąsiadów do 2 kroków (2-hop)'
                    : 'Kliknij węzeł, aby włączyć widok lokalny'
                }
                onClick={() => props.onLocalDepthChange('2')}
              >
                2-hop
              </button>
            </div>
          </div>
        </div>

        {/* Filtry projektów (gdy jest więcej niż jeden projekt) */}
        <Show when={props.projects.length > 1}>
          <div class="graph-section">
            <div class="graph-section-label">Projekty</div>
            <div class="graph-project-chips">
              <For each={props.projects}>
                {(proj) => {
                  const isActive = () =>
                    props.selectedProjectIds.length === 0 ||
                    props.selectedProjectIds.includes(proj.id);
                  return (
                    <button
                      type="button"
                      class="graph-project-chip"
                      classList={{ active: isActive() }}
                      onClick={() => props.onToggleProjectFilter(proj.id)}
                      title={`Filtruj projekt: ${proj.name}`}
                    >
                      <span
                        class="graph-project-chip-dot"
                        style={{ 'background-color': proj.color }}
                      />
                      <span class="graph-project-chip-name">{proj.name}</span>
                    </button>
                  );
                }}
              </For>
            </div>
          </div>
        </Show>

        {/* Suwaki Fizyki d3-force */}
        <div class="graph-section">
          <div class="graph-section-label">Fizyka Symulacji</div>
          <div class="graph-slider-group">
            <div class="graph-slider-label">
              <span>Odpychanie węzłów</span>
              <span class="graph-val-badge">{Math.abs(props.chargeStrength)}</span>
            </div>
            <input
              type="range"
              min="-450"
              max="-50"
              step="10"
              class="graph-slider"
              value={props.chargeStrength}
              onInput={(e) => props.onChargeChange(Number(e.currentTarget.value))}
            />
          </div>

          <div class="graph-slider-group">
            <div class="graph-slider-label">
              <span>Długość wiązań</span>
              <span class="graph-val-badge">{props.linkDistance}px</span>
            </div>
            <input
              type="range"
              min="30"
              max="160"
              step="5"
              class="graph-slider"
              value={props.linkDistance}
              onInput={(e) => props.onDistanceChange(Number(e.currentTarget.value))}
            />
          </div>
        </div>

        {/* Telemetria Węzłów i Krawędzi */}
        <div class="graph-telemetry-row">
          <div class="graph-telemetry-item" title="Widoczne węzły / wszystkie">
            <CircleDot size={12} class="graph-telemetry-icon accent" />
            <span>Węzły:</span>
            <strong class="telemetry-val accent">
              {props.nodesCount}
              <Show when={props.nodesCount !== props.totalNodesCount}>
                <span class="telemetry-total">/{props.totalNodesCount}</span>
              </Show>
            </strong>
          </div>
          <div class="graph-telemetry-divider">|</div>
          <div class="graph-telemetry-item" title="Widoczne połączenia">
            <Share2 size={12} class="graph-telemetry-icon secondary" />
            <span>Wiązania:</span>
            <strong class="telemetry-val">{props.edgesCount}</strong>
          </div>
        </div>
      </aside>
    </Show>
  );
};

import { type Component } from 'solid-js';
import { Search, LocateFixed, Sliders, Share2, CircleDot } from 'lucide-solid';

interface GraphControlsProps {
  searchQuery: string;
  onSearchChange: (query: string) => void;
  chargeStrength: number;
  onChargeChange: (val: number) => void;
  linkDistance: number;
  onDistanceChange: (val: number) => void;
  onResetView: () => void;
  nodesCount: number;
  edgesCount: number;
}

export const GraphControls: Component<GraphControlsProps> = (props) => {
  return (
    <div class="graph-controls-panel">
      {/* Nagłówek HUD */}
      <div class="graph-hud-header">
        <div class="graph-hud-title">
          <Sliders size={13} class="graph-hud-icon" />
          <span>Matryca Powiązań</span>
        </div>
      </div>

      {/* Wyszukiwarka */}
      <div class="graph-search-wrapper">
        <Search size={13} class="graph-search-icon" />
        <input
          type="text"
          class="graph-search-input"
          placeholder="Szukaj notatki lub nagłówka..."
          value={props.searchQuery}
          onInput={(e) => props.onSearchChange(e.currentTarget.value)}
        />
      </div>

      {/* Suwaki Fizyki d3-force */}
      <div class="graph-slider-group">
        <div class="graph-slider-label">
          <span>Odpychanie węzłów:</span>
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
          <span>Długość wiązań:</span>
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

      {/* Akcje HUD */}
      <div class="graph-actions-row">
        <button class="graph-btn" onClick={props.onResetView} title="Wyśrodkuj kamerę i dopasuj skalę">
          <LocateFixed size={13} />
          <span>Centruj Kamerę</span>
        </button>
      </div>

      {/* Telemetria Węzłów i Krawędzi */}
      <div class="graph-telemetry-row">
        <div class="graph-telemetry-item" title="Liczba zindeksowanych węzłów">
          <CircleDot size={12} color="#38bdf8" />
          <span>Węzły:</span>
          <strong class="telemetry-val cyan">{props.nodesCount}</strong>
        </div>
        <div class="graph-telemetry-divider">|</div>
        <div class="graph-telemetry-item" title="Liczba powiązań między węzłami">
          <Share2 size={12} color="#818cf8" />
          <span>Wiązania:</span>
          <strong class="telemetry-val indigo">{props.edgesCount}</strong>
        </div>
      </div>
    </div>
  );
};

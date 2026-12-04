import { type Component, createResource, createSignal, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Network, Columns3, ChevronUp, ChevronDown, X, FileText } from 'lucide-solid';
import { GraphCanvas } from '../../graph/GraphCanvas';
import type { GraphData, GraphNodeDatum } from '../../../types/graph';
import '../../../styles/graph.css';

interface MiniGraphWidgetProps {
  colSpan?: number;
  rowSpan?: number;
  collapsed?: boolean;
  onSelectProject?: (projectId: string) => void;
  onOpenNote?: (noteId: string, projectId?: string) => void;
  onResize?: () => void;
  onToggleCollapse?: () => void;
  onClose?: () => void;
}

export const MiniGraphWidget: Component<MiniGraphWidgetProps> = (props) => {
  const [hoveredNode, setHoveredNode] = createSignal<GraphNodeDatum | null>(null);
  const [tooltipState, setTooltipState] = createSignal({
    x: 0,
    y: 0,
    flippedBelow: false,
  });

  const [globalGraph] = createResource(async () => {
    try {
      return await invoke<GraphData>('get_global_graph');
    } catch (e) {
      console.error('Failed to load global graph:', e);
      return { nodes: [], edges: [] };
    }
  });

  const handleNodeClick = (node: GraphNodeDatum) => {
    if (props.onOpenNote && node.note_id) {
      props.onOpenNote(node.note_id, node.project_id);
      return;
    }
    if (props.onSelectProject && node.project_id) {
      props.onSelectProject(node.project_id);
    }
  };

  const handleNodeHover = (
    node: GraphNodeDatum | null,
    screenX: number,
    screenY: number,
    containerWidth = 320,
    containerHeight = 148
  ) => {
    setHoveredNode(node);
    if (!node) return;

    const halfW = 105;
    const clampedX = Math.max(
      halfW + 8,
      Math.min(Math.max(halfW + 8, containerWidth - halfW - 8), screenX)
    );
    const flippedBelow = screenY < 64;
    const clampedY = flippedBelow
      ? Math.min(Math.max(16, containerHeight - 58), screenY + 14)
      : Math.max(64, Math.min(containerHeight - 10, screenY));

    setTooltipState({ x: clampedX, y: clampedY, flippedBelow });
  };

  return (
    <section
      class={`bento-card theme-purple col-span-${props.colSpan || 6} row-span-${props.rowSpan || 1} ${
        props.collapsed ? 'collapsed' : ''
      }`}
    >
      {/* 1. Nagłówek Okna z Pełnymi Kontrolkami */}
      <header class="bento-card-header">
        <div class="bento-header-info">
          <div class="bento-header-icon mini-graph-header-icon">
            <Network size={16} />
          </div>
          <div class="bento-header-text">
            <div class="bento-header-title">
              <span>Graf Wiedzy & Relacji</span>
              <span class="bento-badge purple">
                {globalGraph()?.nodes.length || 0} WĘZŁÓW
              </span>
            </div>
            <div class="bento-header-subtitle">Topologia Połączeń Projektowych</div>
          </div>
        </div>

        {/* Kontrolki Zarządzania Oknem */}
        <div class="bento-card-controls">
          <button
            type="button"
            class="bento-control-btn resize"
            onClick={(e) => {
              e.stopPropagation();
              props.onResize?.();
            }}
            title="Zmień szerokość (1/3 → 1/2 → Pełna)"
          >
            <Columns3 size={13} />
          </button>
          <button
            type="button"
            class="bento-control-btn collapse"
            onClick={(e) => {
              e.stopPropagation();
              props.onToggleCollapse?.();
            }}
            title={props.collapsed ? 'Rozwiń panel' : 'Zwiń panel'}
          >
            {props.collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          </button>
          <button
            type="button"
            class="bento-control-btn close"
            onClick={(e) => {
              e.stopPropagation();
              props.onClose?.();
            }}
            title="Ukryj panel"
          >
            <X size={13} />
          </button>
        </div>
      </header>

      {/* 2. Ciało Karty */}
      <div class="bento-card-body mini-graph-body">
        <div class="mini-graph-viewport">
          <Show
            when={(globalGraph()?.nodes || []).length > 0}
            fallback={
              <div class="mini-graph-empty">
                <Network size={22} class="mini-graph-empty-icon" />
                <span class="mini-graph-empty-title">Brak powiązań między notatkami</span>
                <span class="mini-graph-empty-hint">Użyj p&#123;&#125; lub ref&#123;&#125; w .nvt</span>
              </div>
            }
          >
            <div class="mini-graph-canvas-layer">
              <GraphCanvas
                nodes={globalGraph()!.nodes}
                edges={globalGraph()!.edges}
                chargeStrength={-150}
                linkDistance={55}
                searchQuery=""
                compact={true}
                showLabels="hover"
                autoFit={true}
                onNodeClick={handleNodeClick}
                onNodeHover={handleNodeHover}
              />
            </div>

            <Show when={hoveredNode()}>
              {(node) => (
                <div
                  class="graph-tooltip"
                  classList={{ 'is-flipped-below': tooltipState().flippedBelow }}
                  style={{
                    left: `${tooltipState().x}px`,
                    top: `${tooltipState().y}px`,
                  }}
                >
                  <div class="tooltip-header">
                    <span
                      class="tooltip-dot"
                      style={{ 'background-color': node().color || 'var(--accent)' }}
                    />
                    <span class="tooltip-title">{node().label}</span>
                  </div>
                  <div class="tooltip-meta">
                    <FileText size={11} class="meta-icon" />
                    <span>{node().project_name || node().note_title}</span>
                  </div>
                </div>
              )}
            </Show>
          </Show>
        </div>
      </div>

      {/* 3. Stopka */}
      <footer class="bento-card-footer">
        <span class="bento-text-muted">D3 Force • Na żądanie</span>
        <span class="mini-graph-footer-status">Interaktywny</span>
      </footer>
    </section>
  );
};

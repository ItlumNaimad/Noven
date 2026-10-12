import { type Component, createSignal, createResource, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Network, FileText, Layers } from 'lucide-solid';
import { GraphCanvas } from './GraphCanvas';
import { GraphControls } from './GraphControls';
import type { GraphData, GraphNodeDatum } from '../../types/graph';
import '../../styles/graph.css';

interface GraphViewProps {
  projectId: string;
  onOpenNote?: (noteId: string) => void;
}

export const GraphView: Component<GraphViewProps> = (props) => {
  const [searchQuery, setSearchQuery] = createSignal('');
  const [chargeStrength, setChargeStrength] = createSignal(-220);
  const [linkDistance, setLinkDistance] = createSignal(75);
  const [resetTrigger, setResetTrigger] = createSignal(0);

  const [hoveredNode, setHoveredNode] = createSignal<GraphNodeDatum | null>(null);
  const [tooltipPos, setTooltipPos] = createSignal({ x: 0, y: 0 });

  const [graphData] = createResource(
    () => props.projectId,
    async (id) => {
      try {
        const res = await invoke<GraphData>('get_project_graph', { projectId: id });
        return res;
      } catch (err) {
        console.error('Failed to load project graph:', err);
        return { nodes: [], edges: [] };
      }
    }
  );

  const handleNodeClick = (node: GraphNodeDatum) => {
    if (props.onOpenNote) {
      props.onOpenNote(node.note_id);
    }
  };

  const handleNodeHover = (node: GraphNodeDatum | null, screenX: number, screenY: number) => {
    setHoveredNode(node);
    setTooltipPos({ x: screenX, y: screenY });
  };

  return (
    <div class="graph-view-wrapper">
      <Show
        when={!graphData.loading}
        fallback={
          <div class="graph-loading-overlay">
            <Network size={22} class="graph-spin-icon" />
            <span>Inicjalizacja matrycy grafu wiedzy...</span>
          </div>
        }
      >
        <GraphControls
          searchQuery={searchQuery()}
          onSearchChange={setSearchQuery}
          chargeStrength={chargeStrength()}
          onChargeChange={setChargeStrength}
          linkDistance={linkDistance()}
          onDistanceChange={setLinkDistance}
          onResetView={() => setResetTrigger((prev) => prev + 1)}
          nodesCount={graphData()?.nodes.length || 0}
          edgesCount={graphData()?.edges.length || 0}
        />

        <GraphCanvas
          nodes={graphData()?.nodes || []}
          edges={graphData()?.edges || []}
          chargeStrength={chargeStrength()}
          linkDistance={linkDistance()}
          searchQuery={searchQuery()}
          resetTrigger={resetTrigger()}
          onNodeClick={handleNodeClick}
          onNodeHover={handleNodeHover}
        />

        {/* Pływający Tooltip nad najechanym węzłem (HUD Inspector) */}
        <Show when={hoveredNode()}>
          {(node) => (
            <div
              class="graph-tooltip"
              style={{
                left: `${tooltipPos().x}px`,
                top: `${tooltipPos().y}px`,
              }}
            >
              <div class="tooltip-header">
                <span class="tooltip-dot" />
                <span class="tooltip-title">{node().label}</span>
              </div>
              <div class="tooltip-meta">
                <FileText size={11} class="meta-icon" />
                <span>Notatka: <strong>{node().note_title}</strong></span>
              </div>
              <div class="tooltip-meta">
                <Layers size={11} class="meta-icon" />
                <span>Typ: {node().heading_level === 0 ? 'Notatka główna' : `Nagłówek H${node().heading_level}`}</span>
              </div>
            </div>
          )}
        </Show>

        {/* Legenda typów połączeń (HUD Legend) */}
        <div class="graph-legend">
          <div class="graph-legend-title">
            <Network size={11} />
            <span>Legenda Powiązań</span>
          </div>
          <div class="legend-item">
            <span class="legend-dot" style="background-color: var(--accent, #6366f1);" />
            <span>Węzeł Notatki / Nagłówka</span>
          </div>
          <div class="legend-item">
            <span class="legend-line" style="background-color: #6366f1;" />
            <span>Powiązanie p&#123;&#125; (Point)</span>
          </div>
          <div class="legend-item">
            <span class="legend-line" style="background-color: #10b981;" />
            <span>Osadzenie (Embed)</span>
          </div>
          <div class="legend-item">
            <span class="legend-line dashed" />
            <span>Referencja (Ref)</span>
          </div>
        </div>
      </Show>
    </div>
  );
};


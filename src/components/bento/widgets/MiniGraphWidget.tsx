import { type Component, createResource, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Network, Columns3, ChevronUp, ChevronDown, X } from 'lucide-solid';
import { GraphCanvas } from '../../graph/GraphCanvas';
import type { GraphData, GraphNodeDatum } from '../../../types/graph';

interface MiniGraphWidgetProps {
  colSpan?: number;
  rowSpan?: number;
  collapsed?: boolean;
  onSelectProject?: (projectId: string) => void;
  onResize?: () => void;
  onToggleCollapse?: () => void;
  onClose?: () => void;
}

export const MiniGraphWidget: Component<MiniGraphWidgetProps> = (props) => {
  const [globalGraph] = createResource(async () => {
    try {
      return await invoke<GraphData>('get_global_graph');
    } catch (e) {
      console.error('Failed to load global graph:', e);
      return { nodes: [], edges: [] };
    }
  });

  const handleNodeClick = (node: GraphNodeDatum) => {
    if (props.onSelectProject && node.project_id) {
      props.onSelectProject(node.project_id);
    }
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
          <div
            class="bento-header-icon"
            style={{
              background: 'rgba(168, 85, 247, 0.15)',
              border: '1px solid rgba(168, 85, 247, 0.35)',
              color: '#c084fc',
            }}
          >
            <Network style={{ width: '16px', height: '16px' }} />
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
            class="bento-control-btn resize"
            onClick={(e) => {
              e.stopPropagation();
              props.onResize?.();
            }}
            title="Zmień szerokość (1/3 → 1/2 → Pełna)"
          >
            <Columns3 style={{ width: '13px', height: '13px' }} />
          </button>
          <button
            class="bento-control-btn collapse"
            onClick={(e) => {
              e.stopPropagation();
              props.onToggleCollapse?.();
            }}
            title={props.collapsed ? 'Rozwiń panel' : 'Zwiń panel'}
          >
            {props.collapsed ? (
              <ChevronDown style={{ width: '13px', height: '13px' }} />
            ) : (
              <ChevronUp style={{ width: '13px', height: '13px' }} />
            )}
          </button>
          <button
            class="bento-control-btn close"
            onClick={(e) => {
              e.stopPropagation();
              props.onClose?.();
            }}
            title="Ukryj panel"
          >
            <X style={{ width: '13px', height: '13px' }} />
          </button>
        </div>
      </header>

      {/* 2. Ciało Karty */}
      <div class="bento-card-body" style={{ padding: '8px' }}>
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '140px',
            'border-radius': '10px',
            overflow: 'hidden',
            background: 'rgba(0, 0, 0, 0.45)',
            border: '1px solid rgba(255, 255, 255, 0.05)',
          }}
        >
          <Show
            when={(globalGraph()?.nodes || []).length > 0}
            fallback={
              <div
                style={{
                  height: '100%',
                  display: 'flex',
                  'align-items': 'center',
                  'justify-content': 'center',
                  color: '#64748b',
                  'font-family': 'monospace',
                  'font-size': '12px',
                }}
              >
                Brak powiązań między notatkami
              </div>
            }
          >
            <div style={{ position: 'absolute', inset: 0 }}>
              <GraphCanvas
                nodes={globalGraph()!.nodes}
                edges={globalGraph()!.edges}
                chargeStrength={-160}
                linkDistance={60}
                searchQuery=""
                onNodeClick={handleNodeClick}
              />
            </div>
          </Show>
        </div>
      </div>

      {/* 3. Stopka */}
      <footer class="bento-card-footer">
        <span class="bento-text-muted">D3 Force Simulation • 60fps</span>
        <span style={{ 'font-size': '10px', color: '#c084fc', 'font-family': 'monospace' }}>
          Interaktywny
        </span>
      </footer>
    </section>
  );
};

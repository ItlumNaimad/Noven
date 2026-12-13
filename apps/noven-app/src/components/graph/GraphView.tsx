import {
  type Component,
  createSignal,
  createResource,
  createMemo,
  createEffect,
  onMount,
  onCleanup,
  Show,
  For,
} from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import {
  Network,
  FileText,
  Layers,
  X,
  Pin,
  PinOff,
  ExternalLink,
  ArrowUpRight,
  ArrowDownLeft,
  Clock,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Pause,
  Play,
  ChevronDown,
  ChevronUp,
  RotateCcw,
} from 'lucide-solid';
import {
  GraphCanvas,
  type GraphCanvasFocusTarget,
  type GraphCanvasZoomTrigger,
  type GraphCanvasPinTrigger,
} from './GraphCanvas';
import {
  GraphControls,
  type LocalDepthMode,
  type GraphProjectOption,
} from './GraphControls';
import type { GraphData, GraphNodeDatum, GraphEdgeDatum } from '../../types/graph';
import '../../styles/graph.css';

interface GraphViewProps {
  projectId: string;
  onOpenNote?: (noteId: string) => void;
}

interface NeighborLink {
  node: GraphNodeDatum;
  edgeType: string;
}

function getEdgeId(endpoint: string | GraphNodeDatum): string {
  return typeof endpoint === 'object' ? endpoint.id : endpoint;
}

function formatEdgeTypeLabel(edgeType: string): string {
  switch (edgeType) {
    case 'point':
      return 'Point';
    case 'embed':
      return 'Embed';
    case 'reference':
      return 'Ref';
    case 'heading_child':
      return 'Sekcja';
    default:
      return edgeType;
  }
}

function formatModifiedDate(raw: string): string {
  if (!raw) return 'Brak daty';
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return raw;
  return new Intl.DateTimeFormat('pl-PL', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(parsed));
}

export const GraphView: Component<GraphViewProps> = (props) => {
  const [searchQuery, setSearchQuery] = createSignal('');
  const [chargeStrength, setChargeStrength] = createSignal(-220);
  const [linkDistance, setLinkDistance] = createSignal(75);
  const [showHeadings, setShowHeadings] = createSignal(true);
  const [hideOrphans, setHideOrphans] = createSignal(false);
  const [localDepth, setLocalDepth] = createSignal<LocalDepthMode>('all');
  const [selectedProjectIds, setSelectedProjectIds] = createSignal<string[]>([]);
  const [pinOnDrag, setPinOnDrag] = createSignal(false);
  const [isPaused, setIsPaused] = createSignal(false);
  const [zoomPercent, setZoomPercent] = createSignal(100);
  const [legendCollapsed, setLegendCollapsed] = createSignal(false);

  const [selectedNodeId, setSelectedNodeId] = createSignal<string | null>(null);
  const [pinnedNodeIds, setPinnedNodeIds] = createSignal<string[]>([]);
  const [hoveredNode, setHoveredNode] = createSignal<GraphNodeDatum | null>(null);
  const [tooltipState, setTooltipState] = createSignal({
    x: 0,
    y: 0,
    flippedBelow: false,
  });

  const [activeMatchIndex, setActiveMatchIndex] = createSignal(0);
  const [fitTrigger, setFitTrigger] = createSignal(0);
  const [focusSearchTrigger, setFocusSearchTrigger] = createSignal(0);
  const [zoomTrigger, setZoomTrigger] = createSignal<GraphCanvasZoomTrigger | null>(null);
  const [focusTarget, setFocusTarget] = createSignal<GraphCanvasFocusTarget | null>(null);
  const [togglePinTrigger, setTogglePinTrigger] = createSignal<GraphCanvasPinTrigger | null>(null);

  let triggerSeq = 0;
  const nextSeq = () => {
    triggerSeq += 1;
    return triggerSeq;
  };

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

  // Reset selection when switching projects
  createEffect(() => {
    void props.projectId;
    setSelectedNodeId(null);
    setLocalDepth('all');
    setSelectedProjectIds([]);
  });

  const rawNodes = createMemo(() => graphData()?.nodes ?? []);
  const rawEdges = createMemo(() => graphData()?.edges ?? []);

  const availableProjects = createMemo<GraphProjectOption[]>(() => {
    const map = new Map<string, GraphProjectOption>();
    for (const n of rawNodes()) {
      if (!n.project_id) continue;
      if (!map.has(n.project_id)) {
        map.set(n.project_id, {
          id: n.project_id,
          name: n.project_name || n.project_id,
          color: n.color || 'var(--accent)',
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  });

  const filteredGraph = createMemo<{ nodes: GraphNodeDatum[]; edges: GraphEdgeDatum[] }>(() => {
    const nodes = rawNodes();
    const edges = rawEdges();
    if (nodes.length === 0) return { nodes: [], edges: [] };

    const projFilter = selectedProjectIds();
    const allowHeadings = showHeadings();

    // 1. Project + heading filters
    const baseNodes = nodes.filter((n) => {
      if (!allowHeadings && n.heading_level > 0) return false;
      if (projFilter.length > 0 && !projFilter.includes(n.project_id)) return false;
      return true;
    });

    let allowedIds = new Set(baseNodes.map((n) => n.id));
    let survivingEdges = edges.filter(
      (e) => allowedIds.has(getEdgeId(e.source)) && allowedIds.has(getEdgeId(e.target))
    );

    // 2. Local neighborhood depth filter (1-hop / 2-hop)
    const depthMode = localDepth();
    const selId = selectedNodeId();
    if (depthMode !== 'all' && selId && allowedIds.has(selId)) {
      const maxHops = depthMode === '1' ? 1 : 2;
      const adj = new Map<string, string[]>();
      for (const e of survivingEdges) {
        const s = getEdgeId(e.source);
        const t = getEdgeId(e.target);
        if (!adj.has(s)) adj.set(s, []);
        if (!adj.has(t)) adj.set(t, []);
        adj.get(s)!.push(t);
        adj.get(t)!.push(s);
      }

      const visited = new Set<string>([selId]);
      const queue: Array<{ id: string; depth: number }> = [{ id: selId, depth: 0 }];
      while (queue.length > 0) {
        const current = queue.shift()!;
        if (current.depth >= maxHops) continue;
        const neighbors = adj.get(current.id) || [];
        for (const nid of neighbors) {
          if (!visited.has(nid)) {
            visited.add(nid);
            queue.push({ id: nid, depth: current.depth + 1 });
          }
        }
      }

      allowedIds = visited;
      survivingEdges = survivingEdges.filter(
        (e) => allowedIds.has(getEdgeId(e.source)) && allowedIds.has(getEdgeId(e.target))
      );
    }

    // 3. Hide isolated (orphan) nodes
    if (hideOrphans()) {
      const connected = new Set<string>();
      for (const e of survivingEdges) {
        connected.add(getEdgeId(e.source));
        connected.add(getEdgeId(e.target));
      }
      allowedIds = connected;
      survivingEdges = survivingEdges.filter(
        (e) => allowedIds.has(getEdgeId(e.source)) && allowedIds.has(getEdgeId(e.target))
      );
    }

    const finalNodes = baseNodes.filter((n) => allowedIds.has(n.id));
    return { nodes: finalNodes, edges: survivingEdges };
  });

  const matchingNodes = createMemo(() => {
    const q = searchQuery().trim().toLowerCase();
    if (!q) return [];
    return filteredGraph().nodes.filter(
      (n) => n.label.toLowerCase().includes(q) || n.note_title.toLowerCase().includes(q)
    );
  });

  createEffect(() => {
    void searchQuery();
    setActiveMatchIndex(0);
  });

  createEffect(() => {
    const count = matchingNodes().length;
    if (count > 0 && activeMatchIndex() >= count) {
      setActiveMatchIndex(0);
    }
  });

  const activeSearchNodeId = createMemo(() => {
    const matches = matchingNodes();
    if (matches.length === 0) return null;
    const idx = Math.min(activeMatchIndex(), matches.length - 1);
    return matches[idx]?.id ?? null;
  });

  const jumpToMatch = (delta: number) => {
    const matches = matchingNodes();
    if (matches.length === 0) return;
    const nextIdx = (activeMatchIndex() + delta + matches.length) % matches.length;
    setActiveMatchIndex(nextIdx);
    const target = matches[nextIdx];
    if (target) {
      setFocusTarget({ nodeId: target.id, seq: nextSeq() });
    }
  };

  const selectedNode = createMemo<GraphNodeDatum | null>(() => {
    const id = selectedNodeId();
    if (!id) return null;
    return filteredGraph().nodes.find((n) => n.id === id) ?? null;
  });

  const selectedNodeNeighbors = createMemo<{
    outgoing: NeighborLink[];
    incoming: NeighborLink[];
  }>(() => {
    const node = selectedNode();
    if (!node) return { outgoing: [], incoming: [] };

    const nodeMap = new Map<string, GraphNodeDatum>();
    for (const n of filteredGraph().nodes) {
      nodeMap.set(n.id, n);
    }

    const outgoing: NeighborLink[] = [];
    const incoming: NeighborLink[] = [];

    for (const e of filteredGraph().edges) {
      const sId = getEdgeId(e.source);
      const tId = getEdgeId(e.target);
      if (sId === node.id) {
        const targetNode = nodeMap.get(tId);
        if (targetNode) outgoing.push({ node: targetNode, edgeType: e.edge_type });
      } else if (tId === node.id) {
        const sourceNode = nodeMap.get(sId);
        if (sourceNode) incoming.push({ node: sourceNode, edgeType: e.edge_type });
      }
    }

    return { outgoing, incoming };
  });

  const activeEdgeTypes = createMemo(() => {
    const types = new Set<string>();
    for (const e of filteredGraph().edges) {
      types.add(e.edge_type);
    }
    return types;
  });

  const hasActiveFilters = createMemo(
    () =>
      searchQuery().trim().length > 0 ||
      !showHeadings() ||
      hideOrphans() ||
      localDepth() !== 'all' ||
      selectedProjectIds().length > 0
  );

  const resetFilters = () => {
    setSearchQuery('');
    setShowHeadings(true);
    setHideOrphans(false);
    setLocalDepth('all');
    setSelectedProjectIds([]);
  };

  const toggleProjectFilter = (projectId: string) => {
    const allIds = availableProjects().map((p) => p.id);
    const current = selectedProjectIds();

    if (current.length === 0) {
      // Currently showing all -> isolate clicked project
      setSelectedProjectIds([projectId]);
      return;
    }

    if (current.includes(projectId)) {
      const next = current.filter((id) => id !== projectId);
      setSelectedProjectIds(next.length === 0 ? [] : next);
    } else {
      const next = [...current, projectId];
      setSelectedProjectIds(next.length >= allIds.length ? [] : next);
    }
  };

  const handleNodeClick = (node: GraphNodeDatum) => {
    setSelectedNodeId(node.id);
  };

  const handleNodeDoubleClick = (node: GraphNodeDatum) => {
    if (props.onOpenNote) {
      props.onOpenNote(node.note_id);
    }
  };

  const handleSelectNeighbor = (node: GraphNodeDatum) => {
    setSelectedNodeId(node.id);
    setFocusTarget({ nodeId: node.id, seq: nextSeq() });
  };

  const handleNodeHover = (
    node: GraphNodeDatum | null,
    screenX: number,
    screenY: number,
    containerWidth = 800,
    containerHeight = 600
  ) => {
    setHoveredNode(node);
    if (!node) return;

    const halfTooltipW = 135;
    const minTopForAbove = 96;
    const clampedX = Math.max(
      halfTooltipW + 12,
      Math.min(Math.max(halfTooltipW + 12, containerWidth - halfTooltipW - 12), screenX)
    );
    const flippedBelow = screenY < minTopForAbove;
    const clampedY = flippedBelow
      ? Math.min(Math.max(24, containerHeight - 104), screenY + 18)
      : Math.max(minTopForAbove, Math.min(containerHeight - 20, screenY));

    setTooltipState({ x: clampedX, y: clampedY, flippedBelow });
  };

  // Global keyboard shortcuts for GraphView
  onMount(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFocusSearchTrigger((n) => n + 1);
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (selectedNodeId()) {
          setSelectedNodeId(null);
        } else if (searchQuery()) {
          setSearchQuery('');
        }
        return;
      }

      if (isTyping) return;

      const lower = e.key.toLowerCase();
      if (lower === 'f' || e.key === '0') {
        e.preventDefault();
        setFitTrigger((n) => n + 1);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoomTrigger({ factor: 1.2, seq: nextSeq() });
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setZoomTrigger({ factor: 0.83, seq: nextSeq() });
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPaused((p) => !p);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    onCleanup(() => window.removeEventListener('keydown', handleKeyDown));
  });

  const isSelectedPinned = () => {
    const id = selectedNodeId();
    return id ? pinnedNodeIds().includes(id) : false;
  };

  return (
    <div class="graph-view-wrapper">
      <Show
        when={!graphData.loading}
        fallback={
          <div class="graph-loading-overlay">
            <Network size={24} class="graph-spin-icon" />
            <span>Inicjalizacja matrycy grafu wiedzy...</span>
          </div>
        }
      >
        <GraphControls
          searchQuery={searchQuery()}
          onSearchChange={setSearchQuery}
          matchCount={matchingNodes().length}
          activeMatchIndex={activeMatchIndex()}
          onPrevMatch={() => jumpToMatch(-1)}
          onNextMatch={() => jumpToMatch(1)}
          focusSearchTrigger={focusSearchTrigger()}
          chargeStrength={chargeStrength()}
          onChargeChange={setChargeStrength}
          linkDistance={linkDistance()}
          onDistanceChange={setLinkDistance}
          showHeadings={showHeadings()}
          onToggleShowHeadings={setShowHeadings}
          hideOrphans={hideOrphans()}
          onToggleHideOrphans={setHideOrphans}
          localDepth={localDepth()}
          onLocalDepthChange={setLocalDepth}
          hasSelectedNode={Boolean(selectedNode())}
          pinOnDrag={pinOnDrag()}
          onTogglePinOnDrag={setPinOnDrag}
          projects={availableProjects()}
          selectedProjectIds={selectedProjectIds()}
          onToggleProjectFilter={toggleProjectFilter}
          hasActiveFilters={hasActiveFilters()}
          onResetFilters={resetFilters}
          nodesCount={filteredGraph().nodes.length}
          totalNodesCount={rawNodes().length}
          edgesCount={filteredGraph().edges.length}
        />

        <Show
          when={rawNodes().length > 0}
          fallback={
            <div class="graph-empty-state">
              <div class="graph-empty-icon">
                <Network size={28} />
              </div>
              <h3 class="graph-empty-title">Brak węzłów w grafie wiedzy</h3>
              <p class="graph-empty-desc">
                Twórz notatki i łącz je za pomocą składni <code>p&#123;&#125;</code>,{' '}
                <code>embed&#123;&#125;</code>, <code>ref&#123;&#125;</code> lub nagłówków
                strukturalnych, aby zbudować mapę powiązań.
              </p>
            </div>
          }
        >
          <Show
            when={filteredGraph().nodes.length > 0}
            fallback={
              <div class="graph-empty-state">
                <div class="graph-empty-icon">
                  <Network size={26} />
                </div>
                <h3 class="graph-empty-title">Brak węzłów spełniających kryteria</h3>
                <p class="graph-empty-desc">
                  Aktywne filtry lub wyszukiwanie ukryły wszystkie węzły w tym projekcie.
                </p>
                <button type="button" class="graph-btn graph-btn-primary" onClick={resetFilters}>
                  <RotateCcw size={13} />
                  <span>Wyczyść filtry</span>
                </button>
              </div>
            }
          >
            <GraphCanvas
              nodes={filteredGraph().nodes}
              edges={filteredGraph().edges}
              chargeStrength={chargeStrength()}
              linkDistance={linkDistance()}
              searchQuery={searchQuery()}
              selectedNodeId={selectedNodeId()}
              activeSearchNodeId={activeSearchNodeId()}
              isPaused={isPaused()}
              pinOnDrag={pinOnDrag()}
              fitTrigger={fitTrigger()}
              zoomTrigger={zoomTrigger()}
              focusTarget={focusTarget()}
              togglePinTrigger={togglePinTrigger()}
              onPinnedNodesChange={setPinnedNodeIds}
              onZoomChange={setZoomPercent}
              onNodeClick={handleNodeClick}
              onNodeDoubleClick={handleNodeDoubleClick}
              onNodeHover={handleNodeHover}
            />
          </Show>
        </Show>

        {/* Pływający Tooltip nad najechanym węzłem */}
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
                <span>
                  Notatka: <strong>{node().note_title}</strong>
                </span>
              </div>
              <div class="tooltip-meta">
                <Layers size={11} class="meta-icon" />
                <span>
                  {node().heading_level === 0
                    ? 'Notatka główna'
                    : `Nagłówek H${node().heading_level}`}
                </span>
              </div>
            </div>
          )}
        </Show>

        {/* Prawy Panel Inspektora Węzła */}
        <Show when={selectedNode()}>
          {(node) => (
            <aside class="graph-inspector-drawer" aria-label="Inspektor węzła">
              <div class="inspector-header">
                <div class="inspector-badges">
                  <span class="inspector-type-badge">
                    {node().heading_level === 0
                      ? 'Notatka główna'
                      : `Nagłówek H${node().heading_level}`}
                  </span>
                  <Show when={node().project_name}>
                    <span class="inspector-project-pill">
                      <span
                        class="inspector-project-dot"
                        style={{ 'background-color': node().color || 'var(--accent)' }}
                      />
                      <span>{node().project_name}</span>
                    </span>
                  </Show>
                </div>
                <button
                  type="button"
                  class="graph-icon-btn"
                  onClick={() => setSelectedNodeId(null)}
                  title="Zamknij inspektor (Esc)"
                >
                  <X size={14} />
                </button>
              </div>

              <h3 class="inspector-title">{node().label}</h3>

              <Show when={node().heading_level > 0}>
                <div class="inspector-subtitle">
                  <FileText size={12} />
                  <span>W notatce: {node().note_title}</span>
                </div>
              </Show>

              <div class="inspector-meta-row">
                <Clock size={12} />
                <span>Zmodyfikowano: {formatModifiedDate(node().last_modified)}</span>
              </div>

              <div class="inspector-actions">
                <Show when={props.onOpenNote}>
                  <button
                    type="button"
                    class="graph-btn graph-btn-primary"
                    onClick={() => props.onOpenNote?.(node().note_id)}
                  >
                    <ExternalLink size={13} />
                    <span>Otwórz w edytorze</span>
                  </button>
                </Show>
                <button
                  type="button"
                  class="graph-btn"
                  classList={{ 'is-active': isSelectedPinned() }}
                  onClick={() =>
                    setTogglePinTrigger({ nodeId: node().id, seq: nextSeq() })
                  }
                  title={
                    isSelectedPinned()
                      ? 'Odepnij pozycję węzła'
                      : 'Przypnij aktualną pozycję węzła'
                  }
                >
                  {isSelectedPinned() ? <PinOff size={13} /> : <Pin size={13} />}
                  <span>{isSelectedPinned() ? 'Odepnij' : 'Przypnij'}</span>
                </button>
              </div>

              <div class="inspector-connections">
                <Show
                  when={
                    selectedNodeNeighbors().outgoing.length > 0 ||
                    selectedNodeNeighbors().incoming.length > 0
                  }
                  fallback={
                    <div class="inspector-empty-links">
                      Brak aktywnych powiązań dla tego węzła.
                    </div>
                  }
                >
                  <Show when={selectedNodeNeighbors().outgoing.length > 0}>
                    <div class="inspector-link-group">
                      <div class="inspector-link-header">
                        <ArrowUpRight size={12} />
                        <span>Wychodzące ({selectedNodeNeighbors().outgoing.length})</span>
                      </div>
                      <div class="inspector-link-list">
                        <For each={selectedNodeNeighbors().outgoing}>
                          {(link) => (
                            <button
                              type="button"
                              class="inspector-neighbor-item"
                              onClick={() => handleSelectNeighbor(link.node)}
                            >
                              <span class={`inspector-edge-tag type-${link.edgeType}`}>
                                {formatEdgeTypeLabel(link.edgeType)}
                              </span>
                              <span class="inspector-neighbor-label">{link.node.label}</span>
                            </button>
                          )}
                        </For>
                      </div>
                    </div>
                  </Show>

                  <Show when={selectedNodeNeighbors().incoming.length > 0}>
                    <div class="inspector-link-group">
                      <div class="inspector-link-header">
                        <ArrowDownLeft size={12} />
                        <span>Przychodzące ({selectedNodeNeighbors().incoming.length})</span>
                      </div>
                      <div class="inspector-link-list">
                        <For each={selectedNodeNeighbors().incoming}>
                          {(link) => (
                            <button
                              type="button"
                              class="inspector-neighbor-item"
                              onClick={() => handleSelectNeighbor(link.node)}
                            >
                              <span class={`inspector-edge-tag type-${link.edgeType}`}>
                                {formatEdgeTypeLabel(link.edgeType)}
                              </span>
                              <span class="inspector-neighbor-label">{link.node.label}</span>
                            </button>
                          )}
                        </For>
                      </div>
                    </div>
                  </Show>
                </Show>
              </div>
            </aside>
          )}
        </Show>

        {/* Dolny Pasek Kamery & Fizyki */}
        <div class="graph-camera-toolbar" role="toolbar" aria-label="Sterowanie kamerą grafu">
          <button
            type="button"
            class="camera-tool-btn"
            onClick={() => setZoomTrigger({ factor: 0.83, seq: nextSeq() })}
            title="Oddal (-)"
          >
            <ZoomOut size={14} />
          </button>
          <span class="camera-zoom-readout" title="Aktualne powiększenie">
            {zoomPercent()}%
          </span>
          <button
            type="button"
            class="camera-tool-btn"
            onClick={() => setZoomTrigger({ factor: 1.2, seq: nextSeq() })}
            title="Przybliż (+)"
          >
            <ZoomIn size={14} />
          </button>

          <span class="camera-toolbar-divider" />

          <button
            type="button"
            class="camera-tool-btn"
            onClick={() => setFitTrigger((n) => n + 1)}
            title="Dopasuj graf do ekranu (F / 0)"
          >
            <Maximize2 size={14} />
          </button>

          <button
            type="button"
            class="camera-tool-btn"
            classList={{ 'is-paused': isPaused() }}
            onClick={() => setIsPaused((p) => !p)}
            title={isPaused() ? 'Wznów fizykę (Spacja)' : 'Wstrzymaj fizykę (Spacja)'}
          >
            {isPaused() ? <Play size={14} /> : <Pause size={14} />}
            <span class="camera-btn-label">{isPaused() ? 'Wznów' : 'Pauza'}</span>
          </button>
        </div>

        {/* Składana Legenda Powiązań */}
        <div
          class="graph-legend"
          classList={{
            'is-collapsed': legendCollapsed(),
            'has-inspector': Boolean(selectedNode()),
          }}
        >
          <button
            type="button"
            class="graph-legend-toggle"
            onClick={() => setLegendCollapsed((c) => !c)}
            title={legendCollapsed() ? 'Rozwiń legendę' : 'Zwiń legendę'}
          >
            <span class="graph-legend-title">
              <Network size={11} />
              <span>Legenda</span>
            </span>
            {legendCollapsed() ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>

          <Show when={!legendCollapsed()}>
            <div class="graph-legend-items">
              <div class="legend-item">
                <span class="legend-dot" />
                <span>Węzeł Notatki / Nagłówka</span>
              </div>
              <Show when={activeEdgeTypes().size === 0 || activeEdgeTypes().has('point')}>
                <div class="legend-item">
                  <span class="legend-line point" />
                  <span>Powiązanie p&#123;&#125; (Point)</span>
                </div>
              </Show>
              <Show when={activeEdgeTypes().size === 0 || activeEdgeTypes().has('embed')}>
                <div class="legend-item">
                  <span class="legend-line embed" />
                  <span>Osadzenie (Embed)</span>
                </div>
              </Show>
              <Show when={activeEdgeTypes().size === 0 || activeEdgeTypes().has('reference')}>
                <div class="legend-item">
                  <span class="legend-line dashed" />
                  <span>Referencja (Ref)</span>
                </div>
              </Show>
              <Show when={activeEdgeTypes().has('heading_child')}>
                <div class="legend-item">
                  <span class="legend-line heading" />
                  <span>Struktura nagłówków</span>
                </div>
              </Show>
            </div>
          </Show>
        </div>
      </Show>
    </div>
  );
};

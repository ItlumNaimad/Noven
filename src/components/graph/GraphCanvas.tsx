import { type Component, onMount, onCleanup, createEffect } from 'solid-js';
import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCenter,
  forceCollide,
  type Simulation,
} from 'd3-force';
import type { GraphNodeDatum, GraphEdgeDatum } from '../../types/graph';

interface GraphCanvasProps {
  nodes: GraphNodeDatum[];
  edges: GraphEdgeDatum[];
  chargeStrength: number;
  linkDistance: number;
  searchQuery: string;
  onNodeClick?: (node: GraphNodeDatum) => void;
  onNodeHover?: (node: GraphNodeDatum | null, screenX: number, screenY: number) => void;
  resetTrigger?: number;
}

export const GraphCanvas: Component<GraphCanvasProps> = (props) => {
  let canvasRef: HTMLCanvasElement | undefined;
  let containerRef: HTMLDivElement | undefined;
  let animFrameId: number;
  let simulation: Simulation<GraphNodeDatum, GraphEdgeDatum> | undefined;

  // Stan kamery (Zoom & Pan)
  let transform = { x: 0, y: 0, k: 1 };
  let isPanning = false;
  let startPanX = 0;
  let startPanY = 0;

  // Przeciąganie węzła
  let draggedNode: GraphNodeDatum | null = null;
  let hoveredNode: GraphNodeDatum | null = null;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let didDragMove = false;

  const getNodeRadius = (level: number): number => {
    switch (level) {
      case 0: return 11; // Root notatki
      case 1: return 8.5; // H1
      case 2: return 6.5; // H2
      case 3: return 5;   // H3
      default: return 3.5;// H4
    }
  };

  const resize = () => {
    if (!canvasRef || !containerRef) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = containerRef.getBoundingClientRect();
    canvasRef.width = rect.width * dpr;
    canvasRef.height = rect.height * dpr;
  };

  // Inicjalizacja lub aktualizacja symulacji d3-force
  const initSimulation = () => {
    if (!containerRef) return;
    const rect = containerRef.getBoundingClientRect();
    const width = rect.width || 800;
    const height = rect.height || 600;

    // Początkowa pozycja kamery na środek
    if (transform.x === 0 && transform.y === 0) {
      transform.x = width / 2;
      transform.y = height / 2;
      transform.k = 1;
    }

    if (simulation) {
      simulation.stop();
    }

    // Przypisanie promieni węzłom
    const nodes = props.nodes.map((n) => {
      n.radius = getNodeRadius(n.heading_level);
      return n;
    });

    const edges = props.edges.map((e) => ({ ...e }));

    simulation = forceSimulation<GraphNodeDatum>(nodes)
      .force(
        'link',
        forceLink<GraphNodeDatum, GraphEdgeDatum>(edges)
          .id((d) => d.id)
          .distance(props.linkDistance)
      )
      .force('charge', forceManyBody().strength(props.chargeStrength))
      .force('center', forceCenter(0, 0))
      .force(
        'collide',
        forceCollide<GraphNodeDatum>()
          .radius((d) => d.radius + 6)
          .iterations(2)
      )
      .alphaDecay(0.028);
  };

  // Rysowanie klatki Canvas
  const draw = () => {
    if (!canvasRef || !containerRef) return;
    const ctx = canvasRef.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;

    ctx.save();
    ctx.clearRect(0, 0, canvasRef.width, canvasRef.height);
    ctx.scale(dpr, dpr);

    // Zastosuj macierz kamery
    ctx.translate(transform.x, transform.y);
    ctx.scale(transform.k, transform.k);

    const query = props.searchQuery.trim().toLowerCase();

    // 1. Rysowanie krawędzi
    for (const edge of props.edges) {
      const source = typeof edge.source === 'object' ? edge.source : props.nodes.find((n) => n.id === edge.source);
      const target = typeof edge.target === 'object' ? edge.target : props.nodes.find((n) => n.id === edge.target);

      if (!source || !target || source.x == null || source.y == null || target.x == null || target.y == null) {
        continue;
      }

      ctx.beginPath();
      ctx.moveTo(source.x, source.y);
      ctx.lineTo(target.x, target.y);

      if (edge.edge_type === 'point') {
        ctx.strokeStyle = 'rgba(99, 102, 241, 0.65)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([]);
      } else if (edge.edge_type === 'reference') {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
      } else if (edge.edge_type === 'embed') {
        ctx.strokeStyle = 'rgba(34, 197, 94, 0.6)';
        ctx.lineWidth = 2.0;
        ctx.setLineDash([]);
      } else {
        // heading_child
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
        ctx.lineWidth = 1.0;
        ctx.setLineDash([]);
      }

      ctx.stroke();
    }

    ctx.setLineDash([]);

    // 2. Rysowanie węzłów
    for (const node of props.nodes) {
      if (node.x == null || node.y == null) continue;

      const isMatching = query.length > 0 && (node.label.toLowerCase().includes(query) || node.note_title.toLowerCase().includes(query));
      const isHovered = hoveredNode?.id === node.id;
      const r = node.radius || 6;

      ctx.beginPath();
      ctx.arc(node.x, node.y, isHovered ? r + 3 : r, 0, 2 * Math.PI);

      // Kolor węzła
      if (isMatching) {
        ctx.fillStyle = '#f59e0b';
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 12;
      } else if (isHovered) {
        ctx.fillStyle = '#fff';
        ctx.shadowColor = node.color || '#6366f1';
        ctx.shadowBlur = 14;
      } else {
        ctx.fillStyle = node.color || '#6366f1';
        ctx.shadowBlur = 0;
      }

      ctx.fill();

      // Obwódka dla węzłów głównych
      if (node.heading_level === 0) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.stroke();
      }

      ctx.shadowBlur = 0;

      // 3. Etykiety tekstowe
      const shouldDrawLabel = isHovered || isMatching || node.heading_level <= 1 || transform.k > 1.3;
      if (shouldDrawLabel) {
        ctx.font = `${node.heading_level === 0 ? 'bold 11px' : '10px'} system-ui, sans-serif`;
        ctx.fillStyle = isHovered ? '#ffffff' : 'rgba(226, 232, 240, 0.85)';
        ctx.fillText(node.label, node.x + r + 4, node.y + 3);
      }
    }

    ctx.restore();
    animFrameId = requestAnimationFrame(draw);
  };

  // Konwersja współrzędnych ekranowych do świata grafu
  const screenToWorld = (screenX: number, screenY: number) => {
    const worldX = (screenX - transform.x) / transform.k;
    const worldY = (screenY - transform.y) / transform.k;
    return { worldX, worldY };
  };

  const findNodeAt = (screenX: number, screenY: number): GraphNodeDatum | null => {
    const { worldX, worldY } = screenToWorld(screenX, screenY);
    for (const node of props.nodes) {
      if (node.x == null || node.y == null) continue;
      const dx = node.x - worldX;
      const dy = node.y - worldY;
      const hitRadius = (node.radius || 6) + 5;
      if (dx * dx + dy * dy <= hitRadius * hitRadius) {
        return node;
      }
    }
    return null;
  };

  // Obsługa myszy: Zoom
  const handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!containerRef) return;
    const rect = containerRef.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.87;
    const newK = Math.min(4.5, Math.max(0.2, transform.k * zoomFactor));

    transform.x = mouseX - (mouseX - transform.x) * (newK / transform.k);
    transform.y = mouseY - (mouseY - transform.y) * (newK / transform.k);
    transform.k = newK;
  };

  // Obsługa myszy: Pan & Drag węzłów
  const handleMouseDown = (e: MouseEvent) => {
    if (!containerRef) return;
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
    didDragMove = false;
    const rect = containerRef.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const clickedNode = findNodeAt(mouseX, mouseY);
    if (clickedNode) {
      draggedNode = clickedNode;
      draggedNode.fx = clickedNode.x;
      draggedNode.fy = clickedNode.y;
      if (simulation) {
        simulation.alphaTarget(0.3).restart();
      }
    } else {
      isPanning = true;
      startPanX = e.clientX - transform.x;
      startPanY = e.clientY - transform.y;
      containerRef.classList.add('grabbing');
    }
  };

  const handleMouseMove = (e: MouseEvent) => {
    if (!containerRef) return;
    const rect = containerRef.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    if (draggedNode || isPanning) {
      const dx = e.clientX - pointerDownX;
      const dy = e.clientY - pointerDownY;
      if (dx * dx + dy * dy > 16) {
        didDragMove = true;
      }
    }

    if (draggedNode) {
      const { worldX, worldY } = screenToWorld(mouseX, mouseY);
      draggedNode.fx = worldX;
      draggedNode.fy = worldY;
    } else if (isPanning) {
      transform.x = e.clientX - startPanX;
      transform.y = e.clientY - startPanY;
    } else {
      // Hover hit-testing
      const node = findNodeAt(mouseX, mouseY);
      hoveredNode = node;
      if (props.onNodeHover) {
        props.onNodeHover(node, mouseX, mouseY);
      }
    }
  };

  const handleMouseUp = () => {
    if (draggedNode) {
      draggedNode.fx = null;
      draggedNode.fy = null;
      draggedNode = null;
      if (simulation) {
        simulation.alphaTarget(0);
      }
    }
    if (isPanning && containerRef) {
      isPanning = false;
      containerRef.classList.remove('grabbing');
    }
  };

  const handleMouseLeave = () => {
    handleMouseUp();
    if (hoveredNode) {
      hoveredNode = null;
      props.onNodeHover?.(null, 0, 0);
    }
  };

  const handleClick = (e: MouseEvent) => {
    if (didDragMove) {
      didDragMove = false;
      return;
    }
    if (!containerRef) return;
    const rect = containerRef.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const node = findNodeAt(mouseX, mouseY);
    if (node && props.onNodeClick) {
      props.onNodeClick(node);
    }
  };

  // Reaktywne aktualizacje sił fizyki
  createEffect(() => {
    const charge = props.chargeStrength;
    const dist = props.linkDistance;
    if (simulation) {
      simulation.force('charge', forceManyBody().strength(charge));
      const linkForce = simulation.force('link') as any;
      if (linkForce && linkForce.distance) {
        linkForce.distance(dist);
      }
      simulation.alpha(0.3).restart();
    }
  });

  // Reaktywne resetowanie pozycji kamery
  createEffect(() => {
    props.resetTrigger;
    if (containerRef) {
      const rect = containerRef.getBoundingClientRect();
      transform.x = rect.width / 2;
      transform.y = rect.height / 2;
      transform.k = 1;
    }
  });

  // Przebuduj symulację przy zmianie węzłów/krawędzi
  createEffect(() => {
    void props.nodes.length;
    void props.edges.length;
    initSimulation();
  });

  onMount(() => {
    resize();
    window.addEventListener('resize', resize);
    initSimulation();
    animFrameId = requestAnimationFrame(draw);

    onCleanup(() => {
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(animFrameId);
      if (simulation) simulation.stop();
    });
  });

  return (
    <div
      ref={containerRef}
      class="graph-canvas-container"
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseLeave}
      onClick={handleClick}
    >
      <canvas ref={canvasRef} class="graph-canvas" />
    </div>
  );
};

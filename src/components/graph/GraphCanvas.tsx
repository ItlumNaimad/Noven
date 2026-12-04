import { type Component, onMount, onCleanup, createEffect, mergeProps } from 'solid-js';
import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCenter,
  forceCollide,
  type Simulation,
} from 'd3-force';
import type { GraphNodeDatum, GraphEdgeDatum } from '../../types/graph';
import '../../styles/graph.css';

export interface GraphCanvasFocusTarget {
  nodeId: string;
  seq: number;
}

export interface GraphCanvasZoomTrigger {
  factor: number;
  seq: number;
}

export interface GraphCanvasPinTrigger {
  nodeId: string;
  seq: number;
}

export interface GraphCanvasProps {
  nodes: GraphNodeDatum[];
  edges: GraphEdgeDatum[];
  chargeStrength: number;
  linkDistance: number;
  searchQuery: string;
  onNodeClick?: (node: GraphNodeDatum) => void;
  onNodeDoubleClick?: (node: GraphNodeDatum) => void;
  onNodeHover?: (
    node: GraphNodeDatum | null,
    screenX: number,
    screenY: number,
    containerWidth?: number,
    containerHeight?: number
  ) => void;
  resetTrigger?: number;
  fitTrigger?: number;
  zoomTrigger?: GraphCanvasZoomTrigger | null;
  focusTarget?: GraphCanvasFocusTarget | null;
  selectedNodeId?: string | null;
  activeSearchNodeId?: string | null;
  isPaused?: boolean;
  pinOnDrag?: boolean;
  unpinNodeTrigger?: GraphCanvasPinTrigger | null;
  togglePinTrigger?: GraphCanvasPinTrigger | null;
  onPinnedNodesChange?: (pinnedIds: string[]) => void;
  onZoomChange?: (zoomPercent: number) => void;
  compact?: boolean;
  showLabels?: 'auto' | 'hover' | 'none';
  autoFit?: boolean;
}

interface SimEdge extends GraphEdgeDatum {
  sourceNode?: GraphNodeDatum;
  targetNode?: GraphNodeDatum;
  curveOffset: number;
}

interface ThemePalette {
  isLight: boolean;
  graphBg: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentHover: string;
  accentSubtle: string;
  border: string;
  surfaceGlassStrong: string;
  surfaceElevated: string;
  fontUi: string;
}

interface CameraAnimation {
  startX: number;
  startY: number;
  startK: number;
  targetX: number;
  targetY: number;
  targetK: number;
  startTime: number;
  duration: number;
}

interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 4.5;
const EMBED_COLOR = '#10b981';
const SEARCH_MATCH_COLOR = '#f59e0b';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function parseColorRgb(raw: string): [number, number, number] | null {
  const color = raw.trim();
  if (!color) return null;

  if (color.startsWith('#')) {
    const hex = color.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      return Number.isNaN(r) ? null : [r, g, b];
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return Number.isNaN(r) ? null : [r, g, b];
    }
    return null;
  }

  const rgbMatch = color.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }
  return null;
}

function withAlpha(rawColor: string, alpha: number, fallback = 'rgba(99, 102, 241, 1)'): string {
  const rgb = parseColorRgb(rawColor) ?? parseColorRgb(fallback);
  if (!rgb) return fallback;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp(alpha, 0, 1)})`;
}

function readThemePalette(): ThemePalette {
  const root = document.documentElement;
  const styles = getComputedStyle(root);
  const readVar = (name: string, fallback: string): string => {
    const val = styles.getPropertyValue(name).trim();
    return val || fallback;
  };
  const isLight = root.getAttribute('data-theme') === 'light';

  return {
    isLight,
    graphBg: readVar('--graph-bg', isLight ? '#f8fafc' : '#0a0a10'),
    textPrimary: readVar('--text-primary', isLight ? '#0f172a' : '#e4e1e6'),
    textSecondary: readVar('--text-secondary', isLight ? '#334155' : '#c7c4d7'),
    textMuted: readVar('--text-muted', isLight ? '#64748b' : '#908fa0'),
    accent: readVar('--accent', '#6366f1'),
    accentHover: readVar('--accent-hover', '#818cf8'),
    accentSubtle: readVar('--accent-subtle', 'rgba(99, 102, 241, 0.15)'),
    border: readVar('--border', isLight ? '#cbd5e1' : '#2a2a3a'),
    surfaceGlassStrong: readVar(
      '--surface-glass-strong',
      isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(16, 16, 23, 0.95)'
    ),
    surfaceElevated: readVar('--surface-elevated', isLight ? '#ffffff' : '#1f1f29'),
    fontUi: readVar('--font-ui', "'Inter', system-ui, -apple-system, sans-serif"),
  };
}

function getNodeRadius(level: number): number {
  switch (level) {
    case 0:
      return 11.5;
    case 1:
      return 8.5;
    case 2:
      return 6.5;
    case 3:
      return 5;
    default:
      return 3.75;
  }
}

function computeRecencyOpacity(lastModified: string): number {
  if (!lastModified) return 0.92;
  const parsed = Date.parse(lastModified);
  if (Number.isNaN(parsed)) return 0.92;
  const ageDays = Math.max(0, (Date.now() - parsed) / 86_400_000);
  if (ageDays <= 1) return 1;
  if (ageDays <= 7) return 0.92;
  if (ageDays <= 30) return 0.82;
  if (ageDays <= 90) return 0.72;
  return 0.64;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  angle: number,
  size: number
) {
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(
    tipX - size * Math.cos(angle - Math.PI / 6),
    tipY - size * Math.sin(angle - Math.PI / 6)
  );
  ctx.lineTo(
    tipX - size * Math.cos(angle + Math.PI / 6),
    tipY - size * Math.sin(angle + Math.PI / 6)
  );
  ctx.closePath();
  ctx.fill();
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export const GraphCanvas: Component<GraphCanvasProps> = (rawProps) => {
  const props = mergeProps(
    {
      compact: false,
      showLabels: 'auto' as const,
      autoFit: false,
      isPaused: false,
      pinOnDrag: false,
    },
    rawProps
  );

  let canvasRef: HTMLCanvasElement | undefined;
  let containerRef: HTMLDivElement | undefined;
  let rafId: number | null = null;
  let simulation: Simulation<GraphNodeDatum, SimEdge> | undefined;

  let canvasWidth = 800;
  let canvasHeight = 600;
  let lastDpr = 1;

  // Resolved simulation state (isolated clones — never mutates props.nodes/props.edges)
  let simNodes: GraphNodeDatum[] = [];
  let simEdges: SimEdge[] = [];
  let simNodeMap = new Map<string, GraphNodeDatum>();
  let adjacency = new Map<string, Set<string>>();
  const pinnedNodeIds = new Set<string>();

  // Camera state
  const transform = { x: 0, y: 0, k: 1 };
  let cameraInitialized = false;
  let userMovedCamera = false;
  let cameraAnim: CameraAnimation | null = null;
  let lastReportedZoom = 100;

  // Pointer & drag state
  let isPanning = false;
  let startPanX = 0;
  let startPanY = 0;
  let draggedNode: GraphNodeDatum | null = null;
  let draggedShiftKey = false;
  let wasPinnedBeforeDrag = false;
  let hoveredNode: GraphNodeDatum | null = null;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let didDragMove = false;
  let windowListenersAttached = false;
  let autoFitTicksRemaining = 0;

  // Cached theme colors updated via MutationObserver
  let palette: ThemePalette = readThemePalette();

  const reportZoomIfChanged = () => {
    const pct = Math.round(transform.k * 100);
    if (pct !== lastReportedZoom) {
      lastReportedZoom = pct;
      props.onZoomChange?.(pct);
    }
  };

  const emitPinnedChange = () => {
    props.onPinnedNodesChange?.(Array.from(pinnedNodeIds));
  };

  const scheduleDraw = () => {
    if (rafId !== null) return;
    rafId = requestAnimationFrame(renderFrame);
  };

  const startCameraAnimation = (targetX: number, targetY: number, targetK: number, duration = 260) => {
    cameraAnim = {
      startX: transform.x,
      startY: transform.y,
      startK: transform.k,
      targetX,
      targetY,
      targetK: clamp(targetK, MIN_ZOOM, MAX_ZOOM),
      startTime: performance.now(),
      duration,
    };
    scheduleDraw();
  };

  const fitToBounds = (animate = true) => {
    if (!containerRef) return;
    const rect = containerRef.getBoundingClientRect();
    const width = rect.width || canvasWidth;
    const height = rect.height || canvasHeight;
    if (width <= 0 || height <= 0) return;

    const positioned = simNodes.filter((n) => n.x != null && n.y != null);
    if (positioned.length === 0) {
      if (animate) {
        startCameraAnimation(width / 2, height / 2, 1);
      } else {
        transform.x = width / 2;
        transform.y = height / 2;
        transform.k = 1;
        reportZoomIfChanged();
        scheduleDraw();
      }
      return;
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of positioned) {
      const r = n.radius || 8;
      minX = Math.min(minX, (n.x as number) - r);
      maxX = Math.max(maxX, (n.x as number) + r);
      minY = Math.min(minY, (n.y as number) - r);
      maxY = Math.max(maxY, (n.y as number) + r);
    }

    const padding = props.compact ? 26 : 56;
    const boxW = Math.max(40, maxX - minX);
    const boxH = Math.max(40, maxY - minY);
    const availW = Math.max(40, width - padding * 2);
    const availH = Math.max(40, height - padding * 2);

    const targetK = clamp(Math.min(availW / boxW, availH / boxH), 0.25, props.compact ? 1.55 : 2.1);
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const targetX = width / 2 - centerX * targetK;
    const targetY = height / 2 - centerY * targetK;

    if (animate) {
      startCameraAnimation(targetX, targetY, targetK, 280);
    } else {
      cameraAnim = null;
      transform.x = targetX;
      transform.y = targetY;
      transform.k = targetK;
      reportZoomIfChanged();
      scheduleDraw();
    }
  };

  const focusNodeById = (nodeId: string) => {
    const node = simNodeMap.get(nodeId);
    if (!node || node.x == null || node.y == null) return;
    const width = canvasWidth || 800;
    const height = canvasHeight || 600;
    const targetK = clamp(Math.max(transform.k, 1.25), MIN_ZOOM, 2.4);
    const targetX = width / 2 - node.x * targetK;
    const targetY = height / 2 - node.y * targetK;
    userMovedCamera = true;
    startCameraAnimation(targetX, targetY, targetK, 300);
  };

  const resizeCanvas = () => {
    if (!canvasRef || !containerRef) return;
    const rect = containerRef.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const nextW = Math.max(1, Math.round(rect.width));
    const nextH = Math.max(1, Math.round(rect.height));

    if (
      canvasWidth === nextW &&
      canvasHeight === nextH &&
      lastDpr === dpr &&
      canvasRef.width === Math.round(nextW * dpr)
    ) {
      return;
    }

    canvasWidth = nextW;
    canvasHeight = nextH;
    lastDpr = dpr;
    canvasRef.width = Math.round(nextW * dpr);
    canvasRef.height = Math.round(nextH * dpr);

    if (!cameraInitialized) {
      transform.x = nextW / 2;
      transform.y = nextH / 2;
      transform.k = 1;
      cameraInitialized = true;
      reportZoomIfChanged();
    } else if (props.autoFit && !userMovedCamera) {
      fitToBounds(false);
    }

    scheduleDraw();
  };

  const initSimulation = () => {
    if (!containerRef) return;
    const rect = containerRef.getBoundingClientRect();
    canvasWidth = rect.width || canvasWidth || 800;
    canvasHeight = rect.height || canvasHeight || 600;

    if (!cameraInitialized) {
      transform.x = canvasWidth / 2;
      transform.y = canvasHeight / 2;
      transform.k = 1;
      cameraInitialized = true;
      reportZoomIfChanged();
    }

    if (simulation) {
      simulation.stop();
    }

    const prevMap = simNodeMap;
    const nextNodeMap = new Map<string, GraphNodeDatum>();

    // Clone incoming nodes so props.nodes is never mutated in-place
    simNodes = props.nodes.map((n) => {
      const prev = prevMap.get(n.id);
      const isPinned = pinnedNodeIds.has(n.id);
      const cloned: GraphNodeDatum = {
        ...n,
        radius: getNodeRadius(n.heading_level),
        x: prev?.x ?? n.x,
        y: prev?.y ?? n.y,
        vx: prev?.vx ?? n.vx,
        vy: prev?.vy ?? n.vy,
        fx: isPinned ? (prev?.fx ?? prev?.x ?? n.fx ?? null) : null,
        fy: isPinned ? (prev?.fy ?? prev?.y ?? n.fy ?? null) : null,
      };
      nextNodeMap.set(cloned.id, cloned);
      return cloned;
    });

    // Drop stale pinned IDs that are no longer in the dataset
    let pinnedPruned = false;
    for (const pid of Array.from(pinnedNodeIds)) {
      if (!nextNodeMap.has(pid)) {
        pinnedNodeIds.delete(pid);
        pinnedPruned = true;
      }
    }
    if (pinnedPruned) emitPinnedChange();

    simNodeMap = nextNodeMap;

    // Build adjacency and pair counts for curved reciprocal edges
    const nextAdjacency = new Map<string, Set<string>>();
    const pairBuckets = new Map<string, SimEdge[]>();
    const rawSimEdges: SimEdge[] = [];

    for (const e of props.edges) {
      const srcId = typeof e.source === 'object' ? e.source.id : e.source;
      const tgtId = typeof e.target === 'object' ? e.target.id : e.target;
      const srcNode = nextNodeMap.get(srcId);
      const tgtNode = nextNodeMap.get(tgtId);
      if (!srcNode || !tgtNode) continue;

      const simEdge: SimEdge = {
        ...e,
        source: srcId,
        target: tgtId,
        sourceNode: srcNode,
        targetNode: tgtNode,
        curveOffset: 0,
      };
      rawSimEdges.push(simEdge);

      if (!nextAdjacency.has(srcId)) nextAdjacency.set(srcId, new Set());
      if (!nextAdjacency.has(tgtId)) nextAdjacency.set(tgtId, new Set());
      nextAdjacency.get(srcId)!.add(tgtId);
      nextAdjacency.get(tgtId)!.add(srcId);

      const pairKey = srcId < tgtId ? `${srcId}::${tgtId}` : `${tgtId}::${srcId}`;
      const bucket = pairBuckets.get(pairKey);
      if (bucket) {
        bucket.push(simEdge);
      } else {
        pairBuckets.set(pairKey, [simEdge]);
      }
    }

    // Assign symmetrical offsets when parallel or reciprocal edges share a node pair
    for (const bucket of pairBuckets.values()) {
      if (bucket.length <= 1) continue;
      const total = bucket.length;
      for (let i = 0; i < total; i++) {
        bucket[i].curveOffset = (i - (total - 1) / 2) * 24;
      }
    }

    simEdges = rawSimEdges;
    adjacency = nextAdjacency;

    if (hoveredNode && !nextNodeMap.has(hoveredNode.id)) {
      hoveredNode = null;
      props.onNodeHover?.(null, 0, 0, canvasWidth, canvasHeight);
    }

    autoFitTicksRemaining = props.autoFit && !userMovedCamera ? 16 : 0;

    simulation = forceSimulation<GraphNodeDatum>(simNodes)
      .force(
        'link',
        forceLink<GraphNodeDatum, SimEdge>(simEdges)
          .id((d) => d.id)
          .distance(props.linkDistance)
      )
      .force('charge', forceManyBody().strength(props.chargeStrength))
      .force('center', forceCenter(0, 0))
      .force(
        'collide',
        forceCollide<GraphNodeDatum>()
          .radius((d) => d.radius + 7)
          .iterations(2)
      )
      .alphaDecay(0.028)
      .on('tick', () => {
        if (autoFitTicksRemaining > 0) {
          autoFitTicksRemaining -= 1;
          if (autoFitTicksRemaining === 0 && !userMovedCamera) {
            fitToBounds(false);
          }
        }
        scheduleDraw();
      })
      .on('end', () => {
        if (autoFitTicksRemaining > 0 && !userMovedCamera) {
          autoFitTicksRemaining = 0;
          fitToBounds(false);
        }
      });

    if (props.isPaused) {
      simulation.stop();
    }

    scheduleDraw();
  };

  const drawSpatialGrid = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    let spacing = 40;
    while (spacing * transform.k < 22) spacing *= 2;
    while (spacing * transform.k > 90) spacing /= 2;

    const worldLeft = (0 - transform.x) / transform.k;
    const worldRight = (width - transform.x) / transform.k;
    const worldTop = (0 - transform.y) / transform.k;
    const worldBottom = (height - transform.y) / transform.k;

    const startX = Math.floor(worldLeft / spacing) * spacing;
    const startY = Math.floor(worldTop / spacing) * spacing;

    // Guard against pathological extreme bounds
    const cols = Math.min(100, Math.ceil((worldRight - startX) / spacing) + 1);
    const rows = Math.min(100, Math.ceil((worldBottom - startY) / spacing) + 1);

    ctx.fillStyle = withAlpha(palette.textMuted, palette.isLight ? 0.18 : 0.14);
    const dotSize = 1.25 / transform.k;

    for (let ix = 0; ix < cols; ix++) {
      const gx = startX + ix * spacing;
      for (let iy = 0; iy < rows; iy++) {
        const gy = startY + iy * spacing;
        ctx.fillRect(gx - dotSize * 0.5, gy - dotSize * 0.5, dotSize, dotSize);
      }
    }
  };

  const drawLabels = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    focusId: string | null,
    neighborSet: Set<string> | undefined,
    query: string
  ) => {
    if (props.showLabels === 'none') return;

    interface LabelCandidate {
      node: GraphNodeDatum;
      priority: number;
      isHovered: boolean;
      isSelected: boolean;
      isMatch: boolean;
      isActiveMatch: boolean;
      isNeighbor: boolean;
    }

    const candidates: LabelCandidate[] = [];
    for (const node of simNodes) {
      if (node.x == null || node.y == null) continue;
      const isHovered = hoveredNode?.id === node.id;
      const isSelected = props.selectedNodeId === node.id;
      const isActiveMatch = props.activeSearchNodeId === node.id;
      const isMatch =
        query.length > 0 &&
        (node.label.toLowerCase().includes(query) || node.note_title.toLowerCase().includes(query));
      const isNeighbor = neighborSet ? neighborSet.has(node.id) : false;

      let priority = 0;
      if (isHovered) priority = 100;
      else if (isSelected) priority = 96;
      else if (isActiveMatch) priority = 92;
      else if (isMatch) priority = 82;
      else if (isNeighbor && focusId) priority = 72;
      else if (props.showLabels === 'hover') continue;
      else if (props.compact) {
        if (node.heading_level === 0 && transform.k >= 0.85) priority = 40;
        else continue;
      } else if (node.heading_level === 0) priority = 55;
      else if (node.heading_level === 1 && transform.k >= 0.85) priority = 35;
      else if (transform.k >= 1.25) priority = 18;
      else continue;

      candidates.push({
        node,
        priority,
        isHovered,
        isSelected,
        isMatch,
        isActiveMatch,
        isNeighbor,
      });
    }

    if (candidates.length === 0) return;

    candidates.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      if (a.node.heading_level !== b.node.heading_level) {
        return a.node.heading_level - b.node.heading_level;
      }
      return a.node.label.localeCompare(b.node.label);
    });

    const placedBoxes: LabelBox[] = [];
    const maxLabelWidth = props.compact ? 145 : 185;

    ctx.textBaseline = 'middle';

    for (const cand of candidates) {
      const { node, isHovered, isSelected, isMatch, isActiveMatch, isNeighbor } = cand;
      const sx = (node.x as number) * transform.k + transform.x;
      const sy = (node.y as number) * transform.k + transform.y;
      if (sx < -140 || sx > width + 140 || sy < -40 || sy > height + 40) continue;

      const screenRadius = (node.radius || 6) * transform.k;
      const baseFontSize = node.heading_level === 0 ? 12 : 11;
      const fontSize = clamp(baseFontSize + (transform.k - 1) * 0.6, 10.5, 13);
      const fontWeight = isHovered || isSelected || node.heading_level === 0 ? '600' : '500';
      ctx.font = `${fontWeight} ${fontSize.toFixed(1)}px ${palette.fontUi}`;

      let text = node.label;
      let textW = ctx.measureText(text).width;
      if (textW > maxLabelWidth) {
        while (text.length > 3 && ctx.measureText(`${text}…`).width > maxLabelWidth) {
          text = text.slice(0, -1);
        }
        text = `${text}…`;
        textW = ctx.measureText(text).width;
      }

      const showPill = isHovered || isSelected || isMatch || isActiveMatch;
      const padX = showPill ? 7 : 3;
      const padY = showPill ? 3.5 : 2;
      const boxW = textW + padX * 2;
      const boxH = fontSize + padY * 2;
      const boxX = sx + screenRadius + 6;
      const boxY = sy - boxH / 2;

      const box: LabelBox = { x: boxX - 2, y: boxY - 2, w: boxW + 4, h: boxH + 4 };
      const forceRender = isHovered || isSelected || isActiveMatch;

      if (!forceRender && placedBoxes.some((placed) => boxesOverlap(placed, box))) {
        continue;
      }
      placedBoxes.push(box);

      // Dim labels of unfocused nodes slightly when focus mode or search is active
      let labelAlpha = 0.9;
      if (focusId && !isHovered && !isSelected && !isNeighbor) {
        labelAlpha = 0.22;
      } else if (query.length > 0 && !isMatch && !isHovered && !isSelected) {
        labelAlpha = 0.25;
      } else if (node.heading_level > 0 && !isHovered && !isSelected) {
        labelAlpha = 0.82;
      }

      if (showPill) {
        drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, 6);
        ctx.fillStyle = withAlpha(palette.surfaceGlassStrong, 0.94);
        ctx.fill();
        ctx.lineWidth = isHovered || isSelected ? 1.25 : 1;
        ctx.strokeStyle = isMatch
          ? withAlpha(SEARCH_MATCH_COLOR, 0.7)
          : isHovered || isSelected
          ? withAlpha(palette.accent, 0.65)
          : withAlpha(palette.border, 0.85);
        ctx.stroke();
      }

      ctx.fillStyle = withAlpha(
        isHovered || isSelected ? palette.textPrimary : palette.textSecondary,
        labelAlpha
      );
      ctx.fillText(text, boxX + padX, sy + 0.5);
    }
  };

  const draw = () => {
    if (!canvasRef || !containerRef) return;
    const ctx = canvasRef.getContext('2d');
    if (!ctx) return;

    const dpr = lastDpr || window.devicePixelRatio || 1;
    const width = canvasWidth;
    const height = canvasHeight;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvasRef.width, canvasRef.height);
    ctx.scale(dpr, dpr);

    // World transform
    ctx.save();
    ctx.translate(transform.x, transform.y);
    ctx.scale(transform.k, transform.k);

    if (!props.compact) {
      drawSpatialGrid(ctx, width, height);
    }

    const query = props.searchQuery.trim().toLowerCase();
    const focusId = draggedNode?.id ?? hoveredNode?.id ?? props.selectedNodeId ?? null;
    const neighborSet = focusId ? adjacency.get(focusId) : undefined;

    // Precompute search matches in a Set when query is active
    let matchedIds: Set<string> | null = null;
    if (query.length > 0) {
      matchedIds = new Set<string>();
      for (const n of simNodes) {
        if (n.label.toLowerCase().includes(query) || n.note_title.toLowerCase().includes(query)) {
          matchedIds.add(n.id);
        }
      }
    }

    // 1. Draw edges using pre-resolved references (O(E), zero per-frame nodes.find())
    const showArrows = !props.compact && (transform.k > 0.72 || focusId !== null);

    for (const edge of simEdges) {
      const source =
        edge.sourceNode ??
        (typeof edge.source === 'object' ? edge.source : simNodeMap.get(edge.source));
      const target =
        edge.targetNode ??
        (typeof edge.target === 'object' ? edge.target : simNodeMap.get(edge.target));

      if (!source || !target || source.x == null || source.y == null || target.x == null || target.y == null) {
        continue;
      }

      const isIncident = focusId !== null && (source.id === focusId || target.id === focusId);
      const isSearchIncident =
        matchedIds !== null && (matchedIds.has(source.id) || matchedIds.has(target.id));

      let edgeOpacityScale = 1;
      if (focusId !== null) {
        edgeOpacityScale = isIncident ? 1.35 : 0.18;
      } else if (matchedIds !== null) {
        edgeOpacityScale = isSearchIncident ? 1.0 : 0.16;
      }

      let baseColor = palette.border;
      let baseAlpha = 0.35;
      let lineWidth = 1.0;
      let dashed = false;

      if (edge.edge_type === 'point') {
        baseColor = palette.accent;
        baseAlpha = 0.62;
        lineWidth = 1.6;
      } else if (edge.edge_type === 'embed') {
        baseColor = EMBED_COLOR;
        baseAlpha = 0.68;
        lineWidth = 2.05;
      } else if (edge.edge_type === 'reference') {
        baseColor = palette.textMuted;
        baseAlpha = 0.48;
        lineWidth = 1.3;
        dashed = true;
      } else {
        // heading_child
        baseColor = palette.textMuted;
        baseAlpha = palette.isLight ? 0.28 : 0.22;
        lineWidth = 1.0;
      }

      const strokeAlpha = clamp(baseAlpha * edgeOpacityScale, 0.05, 0.96);
      const strokeColor = withAlpha(baseColor, strokeAlpha);

      ctx.strokeStyle = strokeColor;
      ctx.fillStyle = strokeColor;
      ctx.lineWidth = isIncident ? lineWidth * 1.25 : lineWidth;
      ctx.setLineDash(dashed ? [4, 4] : []);

      const sx = source.x;
      const sy = source.y;
      const tx = target.x;
      const ty = target.y;
      const dx = tx - sx;
      const dy = ty - sy;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.001) continue;

      let ctrlX = (sx + tx) / 2;
      let ctrlY = (sy + ty) / 2;

      ctx.beginPath();
      ctx.moveTo(sx, sy);

      if (edge.curveOffset !== 0) {
        // Canonical normal for consistent symmetric curvature on bidirectional pairs
        const canonical = source.id < target.id;
        const nx = (canonical ? -dy : dy) / dist;
        const ny = (canonical ? dx : -dx) / dist;
        ctrlX += nx * edge.curveOffset;
        ctrlY += ny * edge.curveOffset;
        ctx.quadraticCurveTo(ctrlX, ctrlY, tx, ty);
      } else {
        ctx.lineTo(tx, ty);
      }
      ctx.stroke();

      // Directional arrowheads on 'point' edges when zoomed in or focused
      if (edge.edge_type === 'point' && showArrows && (isIncident || transform.k > 0.72)) {
        ctx.setLineDash([]);
        const targetR = target.radius || 6;
        const tanX = edge.curveOffset !== 0 ? tx - ctrlX : dx;
        const tanY = edge.curveOffset !== 0 ? ty - ctrlY : dy;
        const angle = Math.atan2(tanY, tanX);
        if (dist > targetR + 10) {
          const tipX = tx - Math.cos(angle) * (targetR + 2.5);
          const tipY = ty - Math.sin(angle) * (targetR + 2.5);
          const arrowSize = clamp(6.2 / Math.sqrt(Math.max(0.5, transform.k)), 4.5, 7.5);
          drawArrowhead(ctx, tipX, tipY, angle, arrowSize);
        }
      }
    }

    ctx.setLineDash([]);

    // 2. Draw nodes
    for (const node of simNodes) {
      if (node.x == null || node.y == null) continue;

      const isHovered = hoveredNode?.id === node.id;
      const isSelected = props.selectedNodeId === node.id;
      const isActiveMatch = props.activeSearchNodeId === node.id;
      const isMatching = matchedIds !== null && matchedIds.has(node.id);
      const isNeighbor = neighborSet ? neighborSet.has(node.id) : false;
      const isPinned = pinnedNodeIds.has(node.id);

      let nodeAlpha = computeRecencyOpacity(node.last_modified);
      if (focusId !== null) {
        if (isHovered || isSelected || isNeighbor) {
          nodeAlpha = 1;
        } else {
          nodeAlpha = 0.18;
        }
      } else if (matchedIds !== null) {
        nodeAlpha = isMatching ? 1 : 0.18;
      }

      const baseColor = node.color || palette.accent;
      const r = (node.radius || 6) + (isHovered ? 2.2 : isSelected ? 1.5 : 0);

      // Soft radial halo for root notes, hovered, selected, and active search targets
      if ((node.heading_level === 0 || isHovered || isSelected || isActiveMatch) && nodeAlpha > 0.3) {
        const haloRadius = r + (isHovered || isSelected || isActiveMatch ? 8 : 5);
        const haloColor = isMatching || isActiveMatch ? SEARCH_MATCH_COLOR : baseColor;
        const grad = ctx.createRadialGradient(node.x, node.y, r * 0.6, node.x, node.y, haloRadius);
        grad.addColorStop(0, withAlpha(haloColor, isHovered || isSelected ? 0.34 : 0.16));
        grad.addColorStop(1, withAlpha(haloColor, 0));
        ctx.beginPath();
        ctx.arc(node.x, node.y, haloRadius, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
      }

      // Main node body
      ctx.beginPath();
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);

      if (isMatching || isActiveMatch) {
        ctx.fillStyle = withAlpha(SEARCH_MATCH_COLOR, nodeAlpha);
      } else if (isHovered) {
        ctx.fillStyle = palette.isLight ? palette.accent : '#ffffff';
      } else {
        ctx.fillStyle = withAlpha(baseColor, nodeAlpha);
      }
      ctx.fill();

      // Root note ring (theme-aware contrast)
      if (node.heading_level === 0) {
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = palette.isLight
          ? withAlpha(palette.textPrimary, nodeAlpha * 0.72)
          : withAlpha('#ffffff', nodeAlpha * 0.78);
        ctx.stroke();
      }

      // Selected or active search ring
      if (isSelected || isActiveMatch) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, r + 3.5, 0, Math.PI * 2);
        ctx.lineWidth = 2;
        ctx.strokeStyle = isActiveMatch ? SEARCH_MATCH_COLOR : palette.accent;
        ctx.stroke();
      }

      // Pinned indicator ring (crisp dashed ring)
      if (isPinned) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, r + 5.5, 0, Math.PI * 2);
        ctx.lineWidth = 1.4;
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = withAlpha(palette.textPrimary, 0.78);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    ctx.restore();

    // 3. Draw scale-clamped, collision-culled labels in screen coordinates
    drawLabels(ctx, width, height, focusId, neighborSet, query);

    ctx.restore();
  };

  const renderFrame = (now: number) => {
    rafId = null;

    if (cameraAnim) {
      const elapsed = now - cameraAnim.startTime;
      const t = clamp(elapsed / cameraAnim.duration, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      transform.x = cameraAnim.startX + (cameraAnim.targetX - cameraAnim.startX) * eased;
      transform.y = cameraAnim.startY + (cameraAnim.targetY - cameraAnim.startY) * eased;
      transform.k = cameraAnim.startK + (cameraAnim.targetK - cameraAnim.startK) * eased;
      reportZoomIfChanged();

      if (t >= 1) {
        cameraAnim = null;
      }
    }

    draw();

    if (cameraAnim !== null) {
      scheduleDraw();
    }
  };

  const screenToWorld = (screenX: number, screenY: number) => ({
    worldX: (screenX - transform.x) / transform.k,
    worldY: (screenY - transform.y) / transform.k,
  });

  const findNodeAt = (screenX: number, screenY: number): GraphNodeDatum | null => {
    const { worldX, worldY } = screenToWorld(screenX, screenY);
    const pad = 5 / Math.max(0.5, transform.k);
    // Iterate backwards so top-drawn nodes are hit first
    for (let i = simNodes.length - 1; i >= 0; i--) {
      const node = simNodes[i];
      if (node.x == null || node.y == null) continue;
      const dx = node.x - worldX;
      const dy = node.y - worldY;
      const hitRadius = (node.radius || 6) + pad;
      if (dx * dx + dy * dy <= hitRadius * hitRadius) {
        return node;
      }
    }
    return null;
  };

  const attachWindowPointerListeners = () => {
    if (windowListenersAttached) return;
    windowListenersAttached = true;
    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
  };

  const detachWindowPointerListeners = () => {
    if (!windowListenersAttached) return;
    windowListenersAttached = false;
    window.removeEventListener('mousemove', handleWindowMouseMove);
    window.removeEventListener('mouseup', handleWindowMouseUp);
  };

  const handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!containerRef) return;
    cameraAnim = null;
    userMovedCamera = true;

    const rect = containerRef.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.14 : 0.88;
    const newK = clamp(transform.k * zoomFactor, MIN_ZOOM, MAX_ZOOM);

    transform.x = mouseX - (mouseX - transform.x) * (newK / transform.k);
    transform.y = mouseY - (mouseY - transform.y) * (newK / transform.k);
    transform.k = newK;

    reportZoomIfChanged();
    scheduleDraw();
  };

  const handleMouseDown = (e: MouseEvent) => {
    if (e.button !== 0 || !containerRef) return;
    cameraAnim = null;
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
    didDragMove = false;

    const rect = containerRef.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const clickedNode = findNodeAt(mouseX, mouseY);
    if (clickedNode) {
      draggedNode = clickedNode;
      draggedShiftKey = e.shiftKey;
      wasPinnedBeforeDrag = pinnedNodeIds.has(clickedNode.id);
      draggedNode.fx = clickedNode.x;
      draggedNode.fy = clickedNode.y;
      if (hoveredNode) {
        hoveredNode = null;
        props.onNodeHover?.(null, 0, 0, canvasWidth, canvasHeight);
      }
      if (simulation && !props.isPaused) {
        simulation.alphaTarget(0.28).restart();
      }
      attachWindowPointerListeners();
      scheduleDraw();
    } else {
      isPanning = true;
      userMovedCamera = true;
      startPanX = e.clientX - transform.x;
      startPanY = e.clientY - transform.y;
      if (hoveredNode) {
        hoveredNode = null;
        props.onNodeHover?.(null, 0, 0, canvasWidth, canvasHeight);
      }
      containerRef.classList.add('grabbing');
      attachWindowPointerListeners();
    }
  };

  const handleWindowMouseMove = (e: MouseEvent) => {
    if (!containerRef) return;
    const rect = containerRef.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    if (draggedNode || isPanning) {
      const dx = e.clientX - pointerDownX;
      const dy = e.clientY - pointerDownY;
      if (dx * dx + dy * dy > 20) {
        didDragMove = true;
      }
    }

    if (draggedNode) {
      if (e.shiftKey) draggedShiftKey = true;
      const { worldX, worldY } = screenToWorld(mouseX, mouseY);
      draggedNode.fx = worldX;
      draggedNode.fy = worldY;
      draggedNode.x = worldX;
      draggedNode.y = worldY;
      scheduleDraw();
    } else if (isPanning) {
      transform.x = e.clientX - startPanX;
      transform.y = e.clientY - startPanY;
      scheduleDraw();
    }
  };

  const handleWindowMouseUp = () => {
    detachWindowPointerListeners();

    if (draggedNode) {
      const shouldPin =
        wasPinnedBeforeDrag || (didDragMove && (props.pinOnDrag || draggedShiftKey));

      if (shouldPin) {
        pinnedNodeIds.add(draggedNode.id);
        draggedNode.fx = draggedNode.x ?? draggedNode.fx;
        draggedNode.fy = draggedNode.y ?? draggedNode.fy;
        emitPinnedChange();
      } else {
        draggedNode.fx = null;
        draggedNode.fy = null;
      }

      draggedNode = null;
      draggedShiftKey = false;
      wasPinnedBeforeDrag = false;
      if (simulation) {
        simulation.alphaTarget(0);
      }
      scheduleDraw();
    }

    if (isPanning && containerRef) {
      isPanning = false;
      containerRef.classList.remove('grabbing');
    }
  };

  const handleCanvasMouseMove = (e: MouseEvent) => {
    if (draggedNode || isPanning || !containerRef) return;
    const rect = containerRef.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const node = findNodeAt(mouseX, mouseY);
    const prevId = hoveredNode?.id ?? null;
    const nextId = node?.id ?? null;
    if (nextId !== prevId) {
      hoveredNode = node;
      containerRef.classList.toggle('is-hovering-node', node !== null);
      scheduleDraw();
    }
    if (node !== null || nextId !== prevId) {
      props.onNodeHover?.(node, mouseX, mouseY, rect.width, rect.height);
    }
  };

  const handleMouseLeave = () => {
    if (draggedNode || isPanning) return;
    if (hoveredNode) {
      hoveredNode = null;
      containerRef?.classList.remove('is-hovering-node');
      props.onNodeHover?.(null, 0, 0, canvasWidth, canvasHeight);
      scheduleDraw();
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

  const handleDoubleClick = (e: MouseEvent) => {
    if (!containerRef || !props.onNodeDoubleClick) return;
    const rect = containerRef.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const node = findNodeAt(mouseX, mouseY);
    if (node) {
      props.onNodeDoubleClick(node);
    }
  };

  // Update simulation forces reactively
  createEffect(() => {
    const charge = props.chargeStrength;
    const dist = props.linkDistance;
    if (simulation) {
      simulation.force('charge', forceManyBody().strength(charge));
      const linkForce = simulation.force('link') as ReturnType<typeof forceLink<GraphNodeDatum, SimEdge>> | undefined;
      if (linkForce && typeof linkForce.distance === 'function') {
        linkForce.distance(dist);
      }
      if (!props.isPaused) {
        simulation.alpha(0.32).restart();
      }
      scheduleDraw();
    }
  });

  // Pause / resume simulation
  createEffect(() => {
    const paused = props.isPaused;
    if (!simulation) return;
    if (paused) {
      simulation.stop();
    } else {
      simulation.alpha(0.22).restart();
    }
    scheduleDraw();
  });

  // Reset view trigger (backwards-compatible)
  let prevResetTrigger: number | undefined;
  createEffect(() => {
    const trigger = props.resetTrigger;
    if (prevResetTrigger === undefined) {
      prevResetTrigger = trigger;
      return;
    }
    if (trigger !== prevResetTrigger) {
      prevResetTrigger = trigger;
      userMovedCamera = false;
      fitToBounds(true);
    }
  });

  // Explicit Zoom-to-Fit trigger
  let prevFitTrigger: number | undefined;
  createEffect(() => {
    const trigger = props.fitTrigger;
    if (prevFitTrigger === undefined) {
      prevFitTrigger = trigger;
      return;
    }
    if (trigger !== prevFitTrigger) {
      prevFitTrigger = trigger;
      userMovedCamera = false;
      fitToBounds(true);
    }
  });

  // Programmatic Zoom +/- trigger
  let prevZoomSeq: number | undefined;
  createEffect(() => {
    const zt = props.zoomTrigger;
    if (!zt || zt.seq === prevZoomSeq) return;
    prevZoomSeq = zt.seq;
    const width = canvasWidth || 800;
    const height = canvasHeight || 600;
    const cx = width / 2;
    const cy = height / 2;
    const nextK = clamp(transform.k * zt.factor, MIN_ZOOM, MAX_ZOOM);
    const nextX = cx - (cx - transform.x) * (nextK / transform.k);
    const nextY = cy - (cy - transform.y) * (nextK / transform.k);
    userMovedCamera = true;
    startCameraAnimation(nextX, nextY, nextK, 180);
  });

  // Jump camera to specific node
  let prevFocusSeq: number | undefined;
  createEffect(() => {
    const ft = props.focusTarget;
    if (!ft || ft.seq === prevFocusSeq) return;
    prevFocusSeq = ft.seq;
    focusNodeById(ft.nodeId);
  });

  // Unpin single node from external Inspector
  let prevUnpinSeq: number | undefined;
  createEffect(() => {
    const up = props.unpinNodeTrigger;
    if (!up || up.seq === prevUnpinSeq) return;
    prevUnpinSeq = up.seq;
    pinnedNodeIds.delete(up.nodeId);
    const node = simNodeMap.get(up.nodeId);
    if (node) {
      node.fx = null;
      node.fy = null;
      if (simulation && !props.isPaused) {
        simulation.alpha(0.18).restart();
      }
    }
    emitPinnedChange();
    scheduleDraw();
  });

  // Toggle pin state from external Inspector
  let prevTogglePinSeq: number | undefined;
  createEffect(() => {
    const tp = props.togglePinTrigger;
    if (!tp || tp.seq === prevTogglePinSeq) return;
    prevTogglePinSeq = tp.seq;
    const node = simNodeMap.get(tp.nodeId);
    if (pinnedNodeIds.has(tp.nodeId)) {
      pinnedNodeIds.delete(tp.nodeId);
      if (node) {
        node.fx = null;
        node.fy = null;
        if (simulation && !props.isPaused) {
          simulation.alpha(0.18).restart();
        }
      }
    } else {
      pinnedNodeIds.add(tp.nodeId);
      if (node) {
        node.fx = node.x ?? null;
        node.fy = node.y ?? null;
      }
    }
    emitPinnedChange();
    scheduleDraw();
  });

  // Re-render on visual-only prop changes (selection, search query, labels)
  createEffect(() => {
    void props.selectedNodeId;
    void props.activeSearchNodeId;
    void props.searchQuery;
    void props.showLabels;
    void props.compact;
    scheduleDraw();
  });

  // Rebuild simulation whenever nodes or edges content/IDs change (not just length)
  let mounted = false;
  createEffect(() => {
    const nodeSig = props.nodes
      .map((n) => `${n.id}:${n.heading_level}:${n.color}:${n.label}:${n.last_modified}`)
      .join('|');
    const edgeSig = props.edges
      .map((e) => {
        const s = typeof e.source === 'object' ? e.source.id : e.source;
        const t = typeof e.target === 'object' ? e.target.id : e.target;
        return `${s}->${t}:${e.edge_type}`;
      })
      .join('|');
    void nodeSig;
    void edgeSig;
    if (mounted) {
      initSimulation();
    }
  });

  onMount(() => {
    mounted = true;
    palette = readThemePalette();
    resizeCanvas();
    initSimulation();

    const resizeObserver = new ResizeObserver(() => {
      resizeCanvas();
    });
    if (containerRef) {
      resizeObserver.observe(containerRef);
    }

    const handleDprChange = () => {
      resizeCanvas();
      watchDpr();
    };
    let dprMediaQuery: MediaQueryList | null = null;
    const watchDpr = () => {
      if (dprMediaQuery) {
        dprMediaQuery.removeEventListener('change', handleDprChange);
      }
      if (typeof window.matchMedia === 'function') {
        dprMediaQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
        dprMediaQuery.addEventListener('change', handleDprChange);
      }
    };
    watchDpr();
    window.addEventListener('resize', resizeCanvas);

    // Watch for theme / accent / style mutations on <html>
    const themeObserver = new MutationObserver(() => {
      palette = readThemePalette();
      scheduleDraw();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style', 'class'],
    });

    onCleanup(() => {
      mounted = false;
      resizeObserver.disconnect();
      themeObserver.disconnect();
      window.removeEventListener('resize', resizeCanvas);
      if (dprMediaQuery) {
        dprMediaQuery.removeEventListener('change', handleDprChange);
        dprMediaQuery = null;
      }
      detachWindowPointerListeners();
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (simulation) {
        simulation.stop();
      }
    });
  });

  return (
    <div
      ref={containerRef}
      class="graph-canvas-container"
      classList={{ 'is-compact': props.compact }}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleCanvasMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={handleClick}
      onDblClick={handleDoubleClick}
    >
      <canvas ref={canvasRef} class="graph-canvas" />
    </div>
  );
};

import {
  type Component,
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
} from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import {
  Check,
  ChevronDown,
  Circle,
  CircleCheck,
  Copy,
  Download,
  ExternalLink,
  FileCode,
  FileText,
  Folder,
  Frame,
  Image as ImageIcon,
  LayoutGrid,
  LayoutTemplate,
  Link2,
  Maximize2,
  Minus,
  Pencil,
  Plus,
  Redo2,
  Save,
  Search,
  SquareCheck,
  StickyNote,
  Trash2,
  Undo2,
  X,
} from 'lucide-solid';
import {
  CANVAS_NODE_COLORS,
  CANVAS_TEMPLATES,
  type CanvasTemplateId,
  type NvtCanvasDocument,
  type NvtCanvasEdge,
  type NvtCanvasNode,
  type NvtCanvasNodeKind,
  type NvtCanvasSide,
  buildBezierEdgePath,
  computeEdgeAnchor,
  createCanvasFromTemplate,
  createCanvasNode,
  createEmptyCanvas,
  exportCanvasToMarkdown,
  exportCanvasToSvg,
  parseCanvas,
  serializeCanvas,
  slugifyCanvasName,
  snapToGrid,
} from '../../utils/nvtCanvas';
import { confirmAction } from '../../stores/confirmStore';
import { toastStore } from '../../services/toastStore';
import '../../styles/nvt-canvas.css';

export interface NvtCanvasNoteRef {
  id: string;
  title: string;
  content?: string;
  folder?: string;
}

export interface NvtCanvasTaskRef {
  id: string;
  short_id?: string | null;
  title: string;
  priority?: string;
  completed_at?: string | null;
}

export interface NvtCanvasViewProps {
  projectId: string;
  notes: NvtCanvasNoteRef[];
  tasks?: NvtCanvasTaskRef[];
  onOpenNote?: (noteId: string) => void;
  onOpenPhoto?: (path?: string) => void;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.0;
const GRID_STEP = 16;
const DOT_SPACING = 24;
const MAX_CANVAS_HISTORY = 30;
const DEFAULT_CANVAS_NAME = 'Tablica główna';
const SIDES: readonly NvtCanvasSide[] = ['top', 'right', 'bottom', 'left'];

type PopoverKind = 'switcher' | 'note' | 'task' | 'template' | 'export' | null;

type InteractionState =
  | { mode: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
  | {
      mode: 'drag';
      nodeId: string;
      startX: number;
      startY: number;
      origPositions: Array<{ id: string; x: number; y: number }>;
      moved: boolean;
      preSnapshot: NvtCanvasDocument;
    }
  | {
      mode: 'resize';
      nodeId: string;
      startX: number;
      startY: number;
      origW: number;
      origH: number;
      minW: number;
      minH: number;
      resized: boolean;
      preSnapshot: NvtCanvasDocument;
    }
  | {
      mode: 'connect';
      fromNodeId: string;
      fromSide: NvtCanvasSide;
      cursorWorldX: number;
      cursorWorldY: number;
      hoverNodeId: string | null;
    };

type CanvasSummaryDto = {
  slug: string;
  name: string;
  updatedAt?: string;
  nodeCount?: number;
  edgeCount?: number;
};

function safeParseCanvas(raw: string): NvtCanvasDocument | null {
  try {
    return parseCanvas(raw);
  } catch {
    return null;
  }
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function makeLocalId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function getStorageKey(projectId: string, slug: string): string {
  return `noven_canvas_v1:${projectId}:${slug}`;
}

function getRegistryKey(projectId: string): string {
  return `noven_canvas_list_v1:${projectId}`;
}

function readLocalRegistry(projectId: string): string[] {
  try {
    const raw = localStorage.getItem(getRegistryKey(projectId));
    if (!raw) return [DEFAULT_CANVAS_NAME];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    }
  } catch {
    // ignore storage errors
  }
  return [DEFAULT_CANVAS_NAME];
}

function writeLocalRegistry(projectId: string, names: string[]): void {
  try {
    localStorage.setItem(getRegistryKey(projectId), JSON.stringify(Array.from(new Set(names))));
  } catch {
    // ignore storage errors
  }
}

function stripNvtExcerpt(content?: string): string {
  if (!content) return '';
  return content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/@(?:task|event|link)\{[^}]*\}/g, ' ')
    .replace(/^(?:calendar|burndown|progress_bar|kanban|chart|callout)\{[\s\S]*?\}/gm, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`~>]+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 260);
}

function cloneCanvasDoc(source: NvtCanvasDocument): NvtCanvasDocument {
  return {
    ...source,
    viewport: { ...source.viewport },
    nodes: source.nodes.map((n) => ({
      ...n,
      ...(n.meta ? { meta: JSON.parse(JSON.stringify(n.meta)) as Record<string, unknown> } : {}),
    })),
    edges: source.edges.map((e) => ({ ...e })),
  };
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function priorityClass(priority?: string): string {
  switch ((priority || 'none').toLowerCase()) {
    case 'critical':
      return 'prio-critical';
    case 'high':
      return 'prio-high';
    case 'medium':
      return 'prio-medium';
    case 'low':
      return 'prio-low';
    default:
      return 'prio-none';
  }
}

function closestSideToPoint(node: NvtCanvasNode, wx: number, wy: number): NvtCanvasSide {
  let best: NvtCanvasSide = 'left';
  let bestDist = Infinity;
  for (const side of SIDES) {
    const anchor = computeEdgeAnchor(node, side);
    const dx = anchor.x - wx;
    const dy = anchor.y - wy;
    const dist = dx * dx + dy * dy;
    if (dist < bestDist) {
      bestDist = dist;
      best = side;
    }
  }
  return best;
}

export const NvtCanvasView: Component<NvtCanvasViewProps> = (props) => {
  let rootRef: HTMLDivElement | undefined;
  let viewportRef: HTMLDivElement | undefined;

  const [canvasEntries, setCanvasEntries] = createSignal<Array<{ name: string; slug: string }>>([
    { name: DEFAULT_CANVAS_NAME, slug: slugifyCanvasName(DEFAULT_CANVAS_NAME) },
  ]);
  const [activeCanvasName, setActiveCanvasName] = createSignal<string>(DEFAULT_CANVAS_NAME);
  const [activeCanvasSlug, setActiveCanvasSlug] = createSignal<string>(
    slugifyCanvasName(DEFAULT_CANVAS_NAME)
  );
  const [doc, setDoc] = createSignal<NvtCanvasDocument>(createEmptyCanvas(DEFAULT_CANVAS_NAME));
  const [undoStack, setUndoStack] = createSignal<NvtCanvasDocument[]>([]);
  const [redoStack, setRedoStack] = createSignal<NvtCanvasDocument[]>([]);
  const [isDirty, setIsDirty] = createSignal(false);
  const [isSaving, setIsSaving] = createSignal(false);

  const [zoom, setZoom] = createSignal(1);
  const [panX, setPanX] = createSignal(80);
  const [panY, setPanY] = createSignal(60);
  const [isSpaceDown, setIsSpaceDown] = createSignal(false);

  const [selectedNodeId, setSelectedNodeId] = createSignal<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = createSignal<string | null>(null);
  const [editingEdgeId, setEditingEdgeId] = createSignal<string | null>(null);
  const [editingGroupId, setEditingGroupId] = createSignal<string | null>(null);

  const [openPopover, setOpenPopover] = createSignal<PopoverKind>(null);
  const [noteQuery, setNoteQuery] = createSignal('');
  const [taskQuery, setTaskQuery] = createSignal('');
  const [newCanvasInput, setNewCanvasInput] = createSignal('');

  const [interaction, setInteraction] = createSignal<InteractionState | null>(null);

  // Derived maps for fast lookup
  const notesById = createMemo(() => {
    const map = new Map<string, NvtCanvasNoteRef>();
    for (const n of props.notes) map.set(n.id, n);
    return map;
  });

  const tasksById = createMemo(() => {
    const map = new Map<string, NvtCanvasTaskRef>();
    for (const t of props.tasks ?? []) map.set(t.id, t);
    return map;
  });

  const nodesById = createMemo(() => {
    const map = new Map<string, NvtCanvasNode>();
    for (const n of doc().nodes) map.set(n.id, n);
    return map;
  });

  const groupNodeIds = createMemo(() =>
    doc()
      .nodes.filter((n) => n.kind === 'group')
      .map((n) => n.id)
  );
  const cardNodeIds = createMemo(() =>
    doc()
      .nodes.filter((n) => n.kind !== 'group')
      .map((n) => n.id)
  );

  const filteredNotes = createMemo(() => {
    const q = noteQuery().trim().toLowerCase();
    if (!q) return props.notes;
    return props.notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        (n.folder || '').toLowerCase().includes(q)
    );
  });

  const filteredTasks = createMemo(() => {
    const list = props.tasks ?? [];
    const q = taskQuery().trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.short_id || '').toLowerCase().includes(q)
    );
  });

  const selectedEdge = createMemo(() => {
    const id = selectedEdgeId();
    if (!id) return null;
    return doc().edges.find((e) => e.id === id) ?? null;
  });

  const edgesById = createMemo(() => {
    const map = new Map<string, NvtCanvasEdge>();
    for (const e of doc().edges) map.set(e.id, e);
    return map;
  });

  const edgeRenderIds = createMemo(() => {
    const map = nodesById();
    return doc()
      .edges.filter((edge) => map.has(edge.fromNode) && map.has(edge.toNode))
      .map((edge) => edge.id);
  });

  const getEdgeGeometry = (edgeId: string) => {
    const edge = edgesById().get(edgeId);
    if (!edge) return null;
    const map = nodesById();
    const fromNode = map.get(edge.fromNode);
    const toNode = map.get(edge.toNode);
    if (!fromNode || !toNode) return null;
    const from = computeEdgeAnchor(fromNode, edge.fromSide);
    const to = computeEdgeAnchor(toNode, edge.toSide);
    const path = buildBezierEdgePath(from, edge.fromSide, to, edge.toSide);
    return {
      edge,
      path,
      midX: (from.x + to.x) / 2,
      midY: (from.y + to.y) / 2,
    };
  };

  const draftEdgePath = createMemo(() => {
    const state = interaction();
    if (!state || state.mode !== 'connect') return null;
    const fromNode = nodesById().get(state.fromNodeId);
    if (!fromNode) return null;
    const from = computeEdgeAnchor(fromNode, state.fromSide);
    const to = { x: state.cursorWorldX, y: state.cursorWorldY };
    const opposite: Record<NvtCanvasSide, NvtCanvasSide> = {
      top: 'bottom',
      bottom: 'top',
      left: 'right',
      right: 'left',
    };
    return buildBezierEdgePath(from, state.fromSide, to, opposite[state.fromSide]);
  });

  const gridStyle = createMemo(() => {
    const z = zoom();
    const step = DOT_SPACING * z;
    return {
      'background-image': 'radial-gradient(circle, rgba(255, 255, 255, 0.085) 1px, transparent 1px)',
      'background-size': `${step}px ${step}px`,
      'background-position': `${panX()}px ${panY()}px`,
    };
  });

  const stageStyle = createMemo(() => ({
    transform: `translate(${panX()}px, ${panY()}px) scale(${zoom()})`,
  }));

  // Coordinate helpers
  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = viewportRef?.getBoundingClientRect();
    const sx = rect ? clientX - rect.left : clientX;
    const sy = rect ? clientY - rect.top : clientY;
    return {
      x: (sx - panX()) / zoom(),
      y: (sy - panY()) / zoom(),
      sx,
      sy,
    };
  };

  const getViewportCenterWorld = () => {
    const rect = viewportRef?.getBoundingClientRect();
    const cx = rect ? rect.width / 2 : 400;
    const cy = rect ? rect.height / 2 : 300;
    return {
      x: snapToGrid((cx - panX()) / zoom(), GRID_STEP),
      y: snapToGrid((cy - panY()) / zoom(), GRID_STEP),
    };
  };

  // Document mutation & undo/redo helpers
  const clearHistory = () => {
    setUndoStack([]);
    setRedoStack([]);
  };

  const pushUndoSnapshot = (snapshot: NvtCanvasDocument = doc()) => {
    const cloned = cloneCanvasDoc(snapshot);
    setUndoStack((prev) => {
      const next = [...prev, cloned];
      return next.length > MAX_CANVAS_HISTORY ? next.slice(next.length - MAX_CANVAS_HISTORY) : next;
    });
    setRedoStack([]);
  };

  const handleUndo = () => {
    const stack = undoStack();
    if (stack.length === 0) return;
    const previous = stack[stack.length - 1];
    setUndoStack(stack.slice(0, -1));
    setRedoStack((prev) => {
      const next = [...prev, cloneCanvasDoc(doc())];
      return next.length > MAX_CANVAS_HISTORY ? next.slice(next.length - MAX_CANVAS_HISTORY) : next;
    });
    setDoc(cloneCanvasDoc(previous));
    setSelectedNodeId((id) => (id && previous.nodes.some((n) => n.id === id) ? id : null));
    setSelectedEdgeId((id) => (id && previous.edges.some((e) => e.id === id) ? id : null));
    setEditingEdgeId(null);
    setEditingGroupId(null);
    setIsDirty(true);
  };

  const handleRedo = () => {
    const stack = redoStack();
    if (stack.length === 0) return;
    const nextDoc = stack[stack.length - 1];
    setRedoStack(stack.slice(0, -1));
    setUndoStack((prev) => {
      const next = [...prev, cloneCanvasDoc(doc())];
      return next.length > MAX_CANVAS_HISTORY ? next.slice(next.length - MAX_CANVAS_HISTORY) : next;
    });
    setDoc(cloneCanvasDoc(nextDoc));
    setSelectedNodeId((id) => (id && nextDoc.nodes.some((n) => n.id === id) ? id : null));
    setSelectedEdgeId((id) => (id && nextDoc.edges.some((e) => e.id === id) ? id : null));
    setEditingEdgeId(null);
    setEditingGroupId(null);
    setIsDirty(true);
  };

  const buildExportDoc = (): NvtCanvasDocument => ({
    ...doc(),
    name: activeCanvasName().trim() || DEFAULT_CANVAS_NAME,
    viewport: { x: panX(), y: panY(), zoom: zoom() },
  });

  const handleExportSvg = () => {
    setOpenPopover(null);
    const current = buildExportDoc();
    const svg = exportCanvasToSvg(current);
    const filename = `${slugifyCanvasName(current.name)}.svg`;
    downloadTextFile(filename, svg, 'image/svg+xml;charset=utf-8');
    toastStore.success(`Wyeksportowano SVG „${filename}”`);
  };

  const handleExportMarkdown = () => {
    setOpenPopover(null);
    const current = buildExportDoc();
    const md = exportCanvasToMarkdown(current);
    const filename = `${slugifyCanvasName(current.name)}.md`;
    downloadTextFile(filename, md, 'text/markdown;charset=utf-8');
    toastStore.success(`Wyeksportowano Markdown „${filename}”`);
  };

  const handleCopyMarkdown = async () => {
    setOpenPopover(null);
    const current = buildExportDoc();
    const md = exportCanvasToMarkdown(current);
    try {
      await navigator.clipboard.writeText(md);
      toastStore.success('Skopiowano Markdown do schowka');
    } catch {
      toastStore.error('Nie udało się skopiować do schowka');
    }
  };

  const updateDoc = (updater: (current: NvtCanvasDocument) => NvtCanvasDocument) => {
    setDoc((prev) => {
      const next = updater(prev);
      return next;
    });
    setIsDirty(true);
  };

  // Load & Save (Tauri IPC with graceful localStorage fallback)
  const loadCanvasByName = async (projectId: string, name: string, explicitSlug?: string) => {
    const slug = explicitSlug || slugifyCanvasName(name);
    let loaded: NvtCanvasDocument | null = null;

    try {
      const raw = await invoke<string>('load_project_canvas', {
        projectId,
        slug,
      });
      if (raw) {
        loaded = safeParseCanvas(raw);
      }
    } catch {
      // Fallback to localStorage outside Tauri or before command registration
    }

    if (!loaded) {
      try {
        const localRaw = localStorage.getItem(getStorageKey(projectId, slug));
        if (localRaw) {
          loaded = safeParseCanvas(localRaw);
        }
      } catch {
        // ignore storage errors
      }
    }

    const resolvedName = loaded?.name || name;
    setActiveCanvasName(resolvedName);
    setActiveCanvasSlug(slug);
    setDoc(loaded ?? createEmptyCanvas(resolvedName));
    clearHistory();
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setEditingEdgeId(null);
    setEditingGroupId(null);
    setIsDirty(false);

    if (loaded) {
      const vp = loaded.viewport;
      const isDefaultVp = vp.x === 0 && vp.y === 0 && vp.zoom === 1;
      if (isDefaultVp && loaded.nodes.length > 0) {
        requestAnimationFrame(() => fitView());
      } else {
        setZoom(clamp(vp.zoom, MIN_ZOOM, MAX_ZOOM));
        setPanX(vp.x);
        setPanY(vp.y);
      }
    } else {
      setZoom(1);
      setPanX(80);
      setPanY(60);
    }
  };

  const refreshCanvasList = async (projectId: string) => {
    const localNames = readLocalRegistry(projectId);
    const bySlug = new Map<string, { name: string; slug: string }>();
    try {
      const list = await invoke<CanvasSummaryDto[]>('list_project_canvases', { projectId });
      if (Array.isArray(list)) {
        for (const item of list) {
          const slug = item?.slug?.trim();
          if (!slug) continue;
          bySlug.set(slug, { name: item.name?.trim() || slug, slug });
        }
      }
    } catch {
      // graceful fallback
    }
    for (const localName of localNames) {
      const slug = slugifyCanvasName(localName);
      if (!bySlug.has(slug)) {
        bySlug.set(slug, { name: localName, slug });
      }
    }
    const merged = Array.from(bySlug.values());
    if (merged.length === 0) {
      merged.push({ name: DEFAULT_CANVAS_NAME, slug: slugifyCanvasName(DEFAULT_CANVAS_NAME) });
    }
    setCanvasEntries(merged);
    return merged;
  };

  const saveCanvas = async () => {
    if (isSaving()) return;
    setIsSaving(true);
    const projectId = props.projectId;
    const name = activeCanvasName().trim() || DEFAULT_CANVAS_NAME;
    const slug = activeCanvasSlug() || slugifyCanvasName(name);
    const current: NvtCanvasDocument = {
      ...doc(),
      version: 1,
      name,
      viewport: { x: panX(), y: panY(), zoom: zoom() },
      updatedAt: new Date().toISOString(),
    };
    const serialized = serializeCanvas(current);

    let savedRemote = false;
    try {
      await invoke<CanvasSummaryDto>('save_project_canvas', {
        projectId,
        slug,
        contentJson: serialized,
      });
      savedRemote = true;
    } catch {
      // fallback to localStorage
    }

    try {
      localStorage.setItem(getStorageKey(projectId, slug), serialized);
      const existing = canvasEntries();
      const nextEntries = existing.some((e) => e.slug === slug)
        ? existing.map((e) => (e.slug === slug ? { name, slug } : e))
        : [...existing, { name, slug }];
      setCanvasEntries(nextEntries);
      writeLocalRegistry(projectId, nextEntries.map((e) => e.name));
    } catch {
      // ignore storage quota errors
    }

    setDoc(current);
    setIsDirty(false);
    setIsSaving(false);

    if (savedRemote) {
      toastStore.success(`Zapisano canvas „${name}”`);
    } else {
      toastStore.info(`Zapisano lokalnie „${name}”`);
    }
  };

  createEffect(() => {
    const pid = props.projectId;
    if (!pid) return;
    void (async () => {
      const entries = await refreshCanvasList(pid);
      const first = entries[0] || {
        name: DEFAULT_CANVAS_NAME,
        slug: slugifyCanvasName(DEFAULT_CANVAS_NAME),
      };
      await loadCanvasByName(pid, first.name, first.slug);
    })();
  });

  // View controls
  const fitView = () => {
    const nodes = doc().nodes;
    const rect = viewportRef?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    if (nodes.length === 0) {
      setZoom(1);
      setPanX(80);
      setPanY(60);
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.kind === 'group' ? n.y - 32 : n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + n.height);
    }

    const padding = 72;
    const contentW = Math.max(100, maxX - minX);
    const contentH = Math.max(100, maxY - minY);
    const nextZoom = clamp(
      Math.min((rect.width - padding * 2) / contentW, (rect.height - padding * 2) / contentH),
      MIN_ZOOM,
      1.25
    );
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    setZoom(nextZoom);
    setPanX(rect.width / 2 - centerX * nextZoom);
    setPanY(rect.height / 2 - centerY * nextZoom);
  };

  const applyZoomFactor = (factor: number, centerSx?: number, centerSy?: number) => {
    const rect = viewportRef?.getBoundingClientRect();
    const sx = centerSx ?? (rect ? rect.width / 2 : 400);
    const sy = centerSy ?? (rect ? rect.height / 2 : 300);
    const current = zoom();
    const next = clamp(Math.round(current * factor * 100) / 100, MIN_ZOOM, MAX_ZOOM);
    if (next === current) return;
    const ratio = next / current;
    setPanX(sx - (sx - panX()) * ratio);
    setPanY(sy - (sy - panY()) * ratio);
    setZoom(next);
  };

  // Node & edge creation
  const addNode = (
    kind: NvtCanvasNodeKind,
    overrides?: Partial<NvtCanvasNode>
  ) => {
    const center = getViewportCenterWorld();
    const offset = (doc().nodes.length % 5) * GRID_STEP;
    const base = createCanvasNode(kind, center.x - 130 + offset, center.y - 80 + offset);
    const node: NvtCanvasNode = {
      ...base,
      ...overrides,
      x: snapToGrid(overrides?.x ?? base.x, GRID_STEP),
      y: snapToGrid(overrides?.y ?? base.y, GRID_STEP),
      width: snapToGrid(overrides?.width ?? base.width, GRID_STEP),
      height: snapToGrid(overrides?.height ?? base.height, GRID_STEP),
    };
    pushUndoSnapshot();
    updateDoc((current) => ({ ...current, nodes: [...current.nodes, node] }));
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
    setOpenPopover(null);
  };

  const addNoteNode = (note: NvtCanvasNoteRef) => {
    addNode('note', {
      noteId: note.id,
      title: note.title,
      text: stripNvtExcerpt(note.content),
      width: 272,
      height: 176,
    });
  };

  const addTaskNode = (task?: NvtCanvasTaskRef) => {
    addNode('task', {
      taskId: task?.id,
      title: task?.title || 'Nowe zadanie',
      text: task?.short_id || '',
      width: 256,
      height: 112,
    });
  };

  const addTextNode = () => {
    addNode('text', {
      title: 'Notatka',
      text: '',
      width: 256,
      height: 160,
    });
  };

  const addTextNodeAt = (worldX: number, worldY: number) => {
    const node = createCanvasNode(
      'text',
      snapToGrid(worldX - 128, GRID_STEP),
      snapToGrid(worldY - 80, GRID_STEP),
      {
        title: 'Notatka',
        text: '',
        width: 256,
        height: 160,
      },
    );
    pushUndoSnapshot();
    updateDoc((current) => ({ ...current, nodes: [...current.nodes, node] }));
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
    setEditingEdgeId(null);
    setEditingGroupId(null);
    setOpenPopover(null);
    requestAnimationFrame(() => {
      const textarea = viewportRef?.querySelector(
        `[data-canvas-node-id="${node.id}"] textarea`,
      ) as HTMLTextAreaElement | null;
      textarea?.focus();
    });
  };

  const applyTemplate = async (templateId: CanvasTemplateId) => {
    setOpenPopover(null);
    const meta = CANVAS_TEMPLATES.find((t) => t.id === templateId);
    if (!meta) return;

    if (doc().nodes.length > 0) {
      const confirmed = await confirmAction({
        title: 'Zastosować szablon?',
        message: `Szablon „${meta.label}” zastąpi obecne karty i powiązania na tej tablicy.`,
        confirmLabel: 'Zastosuj szablon',
        cancelLabel: 'Anuluj',
        variant: 'danger',
      });
      if (!confirmed) return;
    }

    pushUndoSnapshot();
    const next = createCanvasFromTemplate(templateId, activeCanvasName());
    setDoc(next);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setEditingEdgeId(null);
    setEditingGroupId(null);
    setIsDirty(true);
    requestAnimationFrame(() => fitView());
    toastStore.info(`Załadowano szablon „${meta.label}”`);
  };

  const addGroupNode = () => {
    addNode('group', {
      title: 'Nowa grupa',
      width: 448,
      height: 288,
    });
  };

  const addImageNode = () => {
    addNode('image', {
      title: 'Obraz / zasób',
      imagePath: '',
      width: 256,
      height: 192,
    });
  };

  const updateNodeFields = (nodeId: string, patch: Partial<NvtCanvasNode>) => {
    updateDoc((current) => ({
      ...current,
      nodes: current.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
    }));
  };

  const cycleNodeColor = (nodeId: string) => {
    const current = nodesById().get(nodeId);
    if (!current) return;
    const idx = current.color ? CANVAS_NODE_COLORS.indexOf(current.color) : -1;
    const nextColor = CANVAS_NODE_COLORS[(idx + 1) % CANVAS_NODE_COLORS.length];
    pushUndoSnapshot();
    updateNodeFields(nodeId, { color: nextColor });
  };

  const deleteNode = (nodeId: string) => {
    pushUndoSnapshot();
    updateDoc((current) => ({
      ...current,
      nodes: current.nodes.filter((n) => n.id !== nodeId),
      edges: current.edges.filter((e) => e.fromNode !== nodeId && e.toNode !== nodeId),
    }));
    if (selectedNodeId() === nodeId) setSelectedNodeId(null);
  };

  const deleteEdge = (edgeId: string) => {
    pushUndoSnapshot();
    updateDoc((current) => ({
      ...current,
      edges: current.edges.filter((e) => e.id !== edgeId),
    }));
    if (selectedEdgeId() === edgeId) setSelectedEdgeId(null);
    if (editingEdgeId() === edgeId) setEditingEdgeId(null);
  };

  const updateEdgeLabel = (edgeId: string, label: string) => {
    updateDoc((current) => ({
      ...current,
      edges: current.edges.map((e) => (e.id === edgeId ? { ...e, label } : e)),
    }));
  };

  const createCanvasByName = () => {
    const trimmed = newCanvasInput().trim();
    if (!trimmed) return;
    const slug = slugifyCanvasName(trimmed);
    setNewCanvasInput('');
    setOpenPopover(null);
    const existing = canvasEntries();
    const nextEntries = existing.some((e) => e.slug === slug)
      ? existing
      : [...existing, { name: trimmed, slug }];
    setCanvasEntries(nextEntries);
    writeLocalRegistry(props.projectId, nextEntries.map((e) => e.name));
    setActiveCanvasName(trimmed);
    setActiveCanvasSlug(slug);
    setDoc(createEmptyCanvas(trimmed));
    clearHistory();
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setIsDirty(true);
    setZoom(1);
    setPanX(80);
    setPanY(60);
  };

  // Pointer & wheel handlers
  const handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    const rect = viewportRef?.getBoundingClientRect();
    if (!rect) return;
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    applyZoomFactor(factor, sx, sy);
  };

  const handleViewportPointerDown = (e: PointerEvent) => {
    const isMiddle = e.button === 1;
    const isLeft = e.button === 0;
    const target = e.target as HTMLElement | null;
    const onBackground = target === viewportRef || target?.classList.contains('nvt-canvas-stage');

    if (openPopover()) {
      setOpenPopover(null);
    }

    if (isMiddle || (isLeft && (isSpaceDown() || onBackground))) {
      if (isLeft && onBackground && !isSpaceDown()) {
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        setEditingEdgeId(null);
        setEditingGroupId(null);
      }
      e.preventDefault();
      setInteraction({
        mode: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        origPanX: panX(),
        origPanY: panY(),
      });
    }
  };

  const handleViewportDblClick = (e: MouseEvent) => {
    if (isSpaceDown()) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const isEmptyBackground =
      target === viewportRef || target.classList.contains('nvt-canvas-stage');
    if (!isEmptyBackground) return;
    if (
      target.closest(
        '.nvt-canvas-node, .nvt-canvas-edge-group, .nvt-canvas-edge-chip, .nvt-canvas-toolbar, .nvt-canvas-top-bar, .nvt-canvas-popover',
      )
    ) {
      return;
    }
    const world = screenToWorld(e.clientX, e.clientY);
    addTextNodeAt(world.x, world.y);
  };

  const startNodeDrag = (e: PointerEvent, node: NvtCanvasNode) => {
    if (e.button !== 0) return;
    if (isSpaceDown()) return;
    if (isEditableElement(e.target)) return;
    e.stopPropagation();
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
    setEditingEdgeId(null);
    setOpenPopover(null);

    const origPositions: Array<{ id: string; x: number; y: number }> = [
      { id: node.id, x: node.x, y: node.y },
    ];

    // Obsidian-style: dragging a group carries nodes whose center sits inside it
    if (node.kind === 'group') {
      for (const other of doc().nodes) {
        if (other.id === node.id) continue;
        const cx = other.x + other.width / 2;
        const cy = other.y + other.height / 2;
        if (
          cx >= node.x &&
          cx <= node.x + node.width &&
          cy >= node.y &&
          cy <= node.y + node.height
        ) {
          origPositions.push({ id: other.id, x: other.x, y: other.y });
        }
      }
    }

    setInteraction({
      mode: 'drag',
      nodeId: node.id,
      startX: e.clientX,
      startY: e.clientY,
      origPositions,
      moved: false,
      preSnapshot: cloneCanvasDoc(doc()),
    });
  };

  const startNodeResize = (e: PointerEvent, node: NvtCanvasNode) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
    setInteraction({
      mode: 'resize',
      nodeId: node.id,
      startX: e.clientX,
      startY: e.clientY,
      origW: node.width,
      origH: node.height,
      minW: node.kind === 'group' ? 224 : 192,
      minH: node.kind === 'group' ? 144 : 96,
      resized: false,
      preSnapshot: cloneCanvasDoc(doc()),
    });
  };

  const startConnect = (e: PointerEvent, node: NvtCanvasNode, side: NvtCanvasSide) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const world = screenToWorld(e.clientX, e.clientY);
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
    setInteraction({
      mode: 'connect',
      fromNodeId: node.id,
      fromSide: side,
      cursorWorldX: world.x,
      cursorWorldY: world.y,
      hoverNodeId: null,
    });
  };

  const findNodeIdAtPoint = (clientX: number, clientY: number): string | null => {
    const els = document.elementsFromPoint(clientX, clientY);
    for (const el of els) {
      if (el instanceof HTMLElement && el.dataset.canvasNodeId) {
        return el.dataset.canvasNodeId;
      }
    }
    return null;
  };

  onMount(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const state = interaction();
      if (!state) return;

      if (state.mode === 'pan') {
        setPanX(state.origPanX + (e.clientX - state.startX));
        setPanY(state.origPanY + (e.clientY - state.startY));
        return;
      }

      if (state.mode === 'drag') {
        const dx = (e.clientX - state.startX) / zoom();
        const dy = (e.clientY - state.startY) / zoom();
        if (!state.moved && Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
        const posMap = new Map<string, { x: number; y: number }>();
        for (const entry of state.origPositions) {
          posMap.set(entry.id, {
            x: snapToGrid(entry.x + dx, GRID_STEP),
            y: snapToGrid(entry.y + dy, GRID_STEP),
          });
        }
        setInteraction({ ...state, moved: true });
        setDoc((prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) => {
            const p = posMap.get(n.id);
            return p ? { ...n, x: p.x, y: p.y } : n;
          }),
        }));
        setIsDirty(true);
        return;
      }

      if (state.mode === 'resize') {
        const dx = (e.clientX - state.startX) / zoom();
        const dy = (e.clientY - state.startY) / zoom();
        const nextW = Math.max(state.minW, snapToGrid(state.origW + dx, GRID_STEP));
        const nextH = Math.max(state.minH, snapToGrid(state.origH + dy, GRID_STEP));
        if (!state.resized && nextW === state.origW && nextH === state.origH) return;
        if (!state.resized) {
          setInteraction({ ...state, resized: true });
        }
        setDoc((prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) =>
            n.id === state.nodeId ? { ...n, width: nextW, height: nextH } : n
          ),
        }));
        setIsDirty(true);
        return;
      }

      if (state.mode === 'connect') {
        const world = screenToWorld(e.clientX, e.clientY);
        const targetId = findNodeIdAtPoint(e.clientX, e.clientY);
        setInteraction({
          ...state,
          cursorWorldX: world.x,
          cursorWorldY: world.y,
          hoverNodeId: targetId && targetId !== state.fromNodeId ? targetId : null,
        });
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const state = interaction();
      if (!state) return;

      if (state.mode === 'drag' && state.moved) {
        pushUndoSnapshot(state.preSnapshot);
      } else if (state.mode === 'resize' && state.resized) {
        pushUndoSnapshot(state.preSnapshot);
      } else if (state.mode === 'connect') {
        const targetId = findNodeIdAtPoint(e.clientX, e.clientY);
        if (targetId && targetId !== state.fromNodeId) {
          const targetNode = nodesById().get(targetId);
          if (targetNode) {
            const world = screenToWorld(e.clientX, e.clientY);
            const toSide = closestSideToPoint(targetNode, world.x, world.y);
            const exists = doc().edges.some(
              (edge) =>
                edge.fromNode === state.fromNodeId &&
                edge.fromSide === state.fromSide &&
                edge.toNode === targetId &&
                edge.toSide === toSide
            );
            if (!exists) {
              const newEdge: NvtCanvasEdge = {
                id: makeLocalId('edge'),
                fromNode: state.fromNodeId,
                fromSide: state.fromSide,
                toNode: targetId,
                toSide,
              };
              pushUndoSnapshot();
              updateDoc((current) => ({
                ...current,
                edges: [...current.edges, newEdge],
              }));
              setSelectedEdgeId(newEdge.id);
              setSelectedNodeId(null);
            }
          }
        }
      }

      setInteraction(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (rootRef && (rootRef.contains(document.activeElement) || document.activeElement === document.body)) {
          e.preventDefault();
          void saveCanvas();
        }
        return;
      }

      if (e.key === 'Escape') {
        setOpenPopover(null);
        setEditingEdgeId(null);
        setEditingGroupId(null);
        setInteraction(null);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        return;
      }

      if (isEditableElement(e.target)) return;

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'z') {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedo();
          } else {
            handleUndo();
          }
          return;
        }
        if (key === 'y' && !e.shiftKey) {
          e.preventDefault();
          handleRedo();
          return;
        }
      }

      if (e.code === 'Space' && !e.repeat) {
        setIsSpaceDown(true);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        const edgeId = selectedEdgeId();
        const nodeId = selectedNodeId();
        if (edgeId) {
          e.preventDefault();
          deleteEdge(edgeId);
        } else if (nodeId) {
          e.preventDefault();
          deleteNode(nodeId);
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpaceDown(false);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    onCleanup(() => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    });
  });

  const isHoverTarget = (nodeId: string) => {
    const state = interaction();
    return state?.mode === 'connect' && state.hoverNodeId === nodeId;
  };

  const isDraggingNode = (nodeId: string) => {
    const state = interaction();
    return state?.mode === 'drag' && state.nodeId === nodeId && state.moved;
  };

  const renderHandles = (getNode: () => NvtCanvasNode) => (
    <For each={SIDES}>
      {(side) => (
        <div
          class={`nvt-canvas-handle side-${side}`}
          title={`Przeciągnij, aby połączyć (${side})`}
          onPointerDown={(e) => startConnect(e, getNode(), side)}
        />
      )}
    </For>
  );

  const renderRegularCard = (nodeId: string) => {
    const node = createMemo(() => nodesById().get(nodeId));
    const linkedNote = createMemo(() => {
      const nid = node()?.noteId;
      return nid ? notesById().get(nid) : undefined;
    });
    const linkedTask = createMemo(() => {
      const tid = node()?.taskId;
      return tid ? tasksById().get(tid) : undefined;
    });

    return (
      <Show when={node()}>
        {(n) => (
          <div
            data-canvas-node-id={nodeId}
            classList={{
              'nvt-canvas-node': true,
              [`kind-${n().kind}`]: true,
              'is-selected': selectedNodeId() === nodeId,
              'is-dragging': isDraggingNode(nodeId),
              'is-drop-target': isHoverTarget(nodeId),
            }}
            style={{
              left: `${n().x}px`,
              top: `${n().y}px`,
              width: `${n().width}px`,
              height: `${n().height}px`,
              ...(n().color ? { 'border-top-color': n().color, 'border-top-width': '3px' } : {}),
            }}
            onPointerDown={(e) => {
              if (!isEditableElement(e.target)) {
                setSelectedNodeId(nodeId);
                setSelectedEdgeId(null);
              }
            }}
            onDblClick={() => {
              const nid = n().noteId;
              if (n().kind === 'note' && nid) {
                props.onOpenNote?.(nid);
              }
            }}
          >
            <div
              class="nvt-canvas-node-header"
              onPointerDown={(e) => startNodeDrag(e, n())}
            >
              <span class="nvt-canvas-node-kind">
                <Show when={n().kind === 'note'}>
                  <FileText size={13} />
                  <span class="nvt-canvas-node-kind-label">Notatka .nvt</span>
                </Show>
                <Show when={n().kind === 'text'}>
                  <StickyNote size={13} />
                  <span class="nvt-canvas-node-kind-label">Karta tekstu</span>
                </Show>
                <Show when={n().kind === 'task'}>
                  <SquareCheck size={13} />
                  <span class="nvt-canvas-node-kind-label">Zadanie</span>
                </Show>
                <Show when={n().kind === 'image'}>
                  <ImageIcon size={13} />
                  <span class="nvt-canvas-node-kind-label">Obraz</span>
                </Show>
              </span>

              <span class="nvt-canvas-node-actions">
                <Show when={selectedNodeId() === nodeId}>
                  <button
                    type="button"
                    class="nvt-canvas-icon-btn"
                    title="Zmień kolor karty"
                    aria-label="Zmień kolor karty"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      cycleNodeColor(nodeId);
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-block',
                        width: '11px',
                        height: '11px',
                        'border-radius': '9999px',
                        'background-color': n().color || 'var(--text-muted)',
                        border: '1px solid rgba(255, 255, 255, 0.25)',
                      }}
                    />
                  </button>
                </Show>
                <Show when={n().kind === 'note' && n().noteId && props.onOpenNote}>
                  <button
                    type="button"
                    class="nvt-canvas-icon-btn"
                    title="Otwórz notatkę w edytorze"
                    onClick={(e) => {
                      e.stopPropagation();
                      const nid = n().noteId;
                      if (nid) props.onOpenNote?.(nid);
                    }}
                  >
                    <ExternalLink size={12} />
                  </button>
                </Show>
                <button
                  type="button"
                  class="nvt-canvas-icon-btn is-danger"
                  title="Usuń kartę"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteNode(nodeId);
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </span>
            </div>

            <div class="nvt-canvas-node-body">
              {/* NOTE */}
              <Show when={n().kind === 'note'}>
                <Show
                  when={linkedNote()}
                  fallback={
                    <>
                      <div class="nvt-canvas-note-title">{n().title || 'Odłączona notatka'}</div>
                      <div class="nvt-canvas-note-missing">
                        {n().text || 'Notatka nie została znaleziona w projekcie.'}
                      </div>
                    </>
                  }
                >
                  {(note) => (
                    <>
                      <Show when={note().folder}>
                        <span class="nvt-canvas-note-folder">
                          <Folder size={10} />
                          {note().folder}
                        </span>
                      </Show>
                      <div class="nvt-canvas-note-title">{note().title}</div>
                      <div class="nvt-canvas-note-excerpt">
                        {stripNvtExcerpt(note().content) || 'Brak treści do podglądu.'}
                      </div>
                    </>
                  )}
                </Show>
              </Show>

              {/* TEXT */}
              <Show when={n().kind === 'text'}>
                <textarea
                  class="nvt-canvas-textarea"
                  value={n().text || ''}
                  placeholder="Wpisz notatkę, pomysł lub checklistę..."
                  onInput={(e) => updateNodeFields(nodeId, { text: e.currentTarget.value })}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedNodeId(nodeId);
                    setSelectedEdgeId(null);
                  }}
                />
              </Show>

              {/* TASK */}
              <Show when={n().kind === 'task'}>
                {(() => {
                  const task = () => linkedTask();
                  const isDone = () => Boolean(task()?.completed_at);
                  const shortId = () => task()?.short_id || n().text || '@task';
                  const priority = () => task()?.priority || 'none';
                  const title = () => task()?.title || n().title || 'Zadanie';
                  return (
                    <>
                      <div class="nvt-canvas-task-meta">
                        <span class={`nvt-canvas-priority-dot ${priorityClass(priority())}`} />
                        <span class="nvt-canvas-task-shortid">{shortId()}</span>
                        <span classList={{ 'nvt-canvas-task-status': true, 'is-done': isDone() }}>
                          <Show when={isDone()} fallback={<Circle size={12} />}>
                            <CircleCheck size={12} />
                          </Show>
                          {isDone() ? 'Ukończone' : 'Aktywne'}
                        </span>
                      </div>
                      <div classList={{ 'nvt-canvas-task-title': true, 'is-done': isDone() }}>
                        {title()}
                      </div>
                    </>
                  );
                })()}
              </Show>

              {/* IMAGE */}
              <Show when={n().kind === 'image'}>
                <div class="nvt-canvas-image-placeholder">
                  <ImageIcon size={24} />
                  <Show when={n().imagePath || n().text}>
                    <div class="nvt-canvas-image-path">{n().imagePath || n().text}</div>
                  </Show>
                  <button
                    type="button"
                    class="nvt-canvas-image-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onOpenPhoto?.(n().imagePath || n().text || undefined);
                    }}
                  >
                    <ExternalLink size={12} />
                    Otwórz zasób
                  </button>
                </div>
              </Show>
            </div>

            {renderHandles(n)}
            <div
              class="nvt-canvas-resize-handle"
              title="Zmień rozmiar"
              onPointerDown={(e) => startNodeResize(e, n())}
            />
          </div>
        )}
      </Show>
    );
  };

  return (
    <div ref={rootRef} class="nvt-canvas-root" tabindex={0}>
      {/* TOP BAR */}
      <div class="nvt-canvas-top-bar">
        <div class="nvt-canvas-switcher-wrap">
          <button
            type="button"
            class="nvt-canvas-pill"
            onClick={() => setOpenPopover(openPopover() === 'switcher' ? null : 'switcher')}
          >
            <LayoutGrid size={13} />
            <span>{activeCanvasName()}</span>
            <Show when={isDirty()}>
              <span class="nvt-canvas-dirty-dot" title="Niezapisane zmiany" />
            </Show>
            <ChevronDown size={13} />
          </button>

          <Show when={openPopover() === 'switcher'}>
            <div class="nvt-canvas-popover is-below">
              <div class="nvt-canvas-popover-list">
                <For each={canvasEntries()}>
                  {(entry) => (
                    <button
                      type="button"
                      classList={{
                        'nvt-canvas-popover-item': true,
                        'is-active': entry.slug === activeCanvasSlug(),
                      }}
                      onClick={() => {
                        setOpenPopover(null);
                        void loadCanvasByName(props.projectId, entry.name, entry.slug);
                      }}
                    >
                      <LayoutGrid size={13} />
                      <span class="nvt-canvas-popover-item-title">{entry.name}</span>
                      <Show when={entry.slug === activeCanvasSlug()}>
                        <Check size={13} />
                      </Show>
                    </button>
                  )}
                </For>
              </div>
              <div class="nvt-canvas-popover-create">
                <input
                  type="text"
                  placeholder="Nowa tablica..."
                  value={newCanvasInput()}
                  onInput={(e) => setNewCanvasInput(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      createCanvasByName();
                    }
                  }}
                />
                <button
                  type="button"
                  class="nvt-canvas-tool-btn is-icon is-primary"
                  title="Utwórz tablicę"
                  onClick={createCanvasByName}
                >
                  <Plus size={13} />
                </button>
              </div>
            </div>
          </Show>
        </div>

        <Show
          when={selectedEdge()}
          fallback={
            <div class="nvt-canvas-meta-chip">
              <span>{doc().nodes.length} kart</span>
              <span>·</span>
              <span>{doc().edges.length} powiązań</span>
            </div>
          }
        >
          {(edge) => (
            <div class="nvt-canvas-edge-inspector">
              <Link2 size={13} />
              <input
                type="text"
                class="nvt-canvas-edge-inspector-input"
                placeholder="Etykieta powiązania..."
                value={edge().label || ''}
                onInput={(e) => updateEdgeLabel(edge().id, e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') {
                    e.currentTarget.blur();
                  }
                }}
              />
              <button
                type="button"
                class="nvt-canvas-icon-btn is-danger"
                title="Usuń powiązanie"
                onClick={() => deleteEdge(edge().id)}
              >
                <Trash2 size={12} />
              </button>
            </div>
          )}
        </Show>
      </div>

      {/* INFINITE VIEWPORT */}
      <div
        ref={viewportRef}
        classList={{
          'nvt-canvas-viewport': true,
          'is-space-pan': isSpaceDown(),
          'is-panning': interaction()?.mode === 'pan',
          'is-connecting': interaction()?.mode === 'connect',
        }}
        style={gridStyle()}
        onWheel={handleWheel}
        onPointerDown={handleViewportPointerDown}
        onDblClick={handleViewportDblClick}
      >
        <div class="nvt-canvas-stage" style={stageStyle()}>
          {/* LAYER 1: GROUPS (behind cards & edges) */}
          <div class="nvt-canvas-layer-groups">
            <For each={groupNodeIds()}>
              {(groupId) => {
                const group = createMemo(() => nodesById().get(groupId));
                return (
                  <Show when={group()}>
                    {(g) => (
                      <div
                        data-canvas-node-id={groupId}
                        classList={{
                          'nvt-canvas-node': true,
                          'kind-group': true,
                          'is-selected': selectedNodeId() === groupId,
                          'is-dragging': isDraggingNode(groupId),
                          'is-drop-target': isHoverTarget(groupId),
                        }}
                        style={{
                          left: `${g().x}px`,
                          top: `${g().y}px`,
                          width: `${g().width}px`,
                          height: `${g().height}px`,
                          ...(g().color ? { 'border-top-color': g().color, 'border-top-width': '3px' } : {}),
                        }}
                        onPointerDown={(e) => {
                          if (!isEditableElement(e.target)) {
                            setSelectedNodeId(groupId);
                            setSelectedEdgeId(null);
                          }
                        }}
                      >
                        <div
                          class="nvt-canvas-group-header"
                          onPointerDown={(e) => startNodeDrag(e, g())}
                          onDblClick={(e) => {
                            e.stopPropagation();
                            setEditingGroupId(groupId);
                          }}
                        >
                          <Frame size={11} />
                          <Show
                            when={editingGroupId() === groupId}
                            fallback={<span>{g().title || 'Grupa'}</span>}
                          >
                            <input
                              type="text"
                              class="nvt-canvas-group-input"
                              value={g().title || ''}
                              autofocus
                              onInput={(e) =>
                                updateNodeFields(groupId, { title: e.currentTarget.value })
                              }
                              onBlur={() => setEditingGroupId(null)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === 'Escape') {
                                  setEditingGroupId(null);
                                }
                              }}
                            />
                          </Show>
                          <Show when={selectedNodeId() === groupId}>
                            <button
                              type="button"
                              class="nvt-canvas-icon-btn"
                              title="Zmień kolor grupy"
                              aria-label="Zmień kolor grupy"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                cycleNodeColor(groupId);
                              }}
                            >
                              <span
                                style={{
                                  display: 'inline-block',
                                  width: '10px',
                                  height: '10px',
                                  'border-radius': '9999px',
                                  'background-color': g().color || 'var(--text-muted)',
                                  border: '1px solid rgba(255, 255, 255, 0.25)',
                                }}
                              />
                            </button>
                          </Show>
                          <button
                            type="button"
                            class="nvt-canvas-icon-btn"
                            title="Zmień nazwę"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingGroupId(groupId);
                            }}
                          >
                            <Pencil size={10} />
                          </button>
                        </div>

                        {renderHandles(g)}
                        <div
                          class="nvt-canvas-resize-handle"
                          title="Zmień rozmiar grupy"
                          onPointerDown={(e) => startNodeResize(e, g())}
                        />
                      </div>
                    )}
                  </Show>
                );
              }}
            </For>
          </div>

          {/* LAYER 2: SVG BEZIER EDGES */}
          <svg class="nvt-canvas-edges-svg" aria-hidden="true">
            <defs>
              <marker
                id="nvt-canvas-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--text-muted)" />
              </marker>
              <marker
                id="nvt-canvas-arrow-selected"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
              </marker>
            </defs>

            <For each={edgeRenderIds()}>
              {(edgeId) => {
                const geom = createMemo(() => getEdgeGeometry(edgeId));
                const isSelected = () => selectedEdgeId() === edgeId;
                return (
                  <Show when={geom()}>
                    {(item) => (
                      <g
                        classList={{
                          'nvt-canvas-edge-group': true,
                          'is-selected': isSelected(),
                        }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedEdgeId(edgeId);
                          setSelectedNodeId(null);
                        }}
                        onDblClick={(e) => {
                          e.stopPropagation();
                          setSelectedEdgeId(edgeId);
                          setEditingEdgeId(edgeId);
                        }}
                      >
                        <path class="nvt-canvas-edge-hit" d={item().path} />
                        <path
                          class="nvt-canvas-edge-path"
                          d={item().path}
                          marker-end={
                            isSelected()
                              ? 'url(#nvt-canvas-arrow-selected)'
                              : 'url(#nvt-canvas-arrow)'
                          }
                        />
                      </g>
                    )}
                  </Show>
                );
              }}
            </For>

            <Show when={draftEdgePath()}>
              {(d) => (
                <path
                  class="nvt-canvas-edge-draft"
                  d={d()}
                  marker-end="url(#nvt-canvas-arrow-selected)"
                />
              )}
            </Show>
          </svg>

          {/* LAYER 3: CARDS */}
          <div class="nvt-canvas-layer-nodes">
            <For each={cardNodeIds()}>{(nodeId) => renderRegularCard(nodeId)}</For>
          </div>

          {/* LAYER 4: EDGE LABEL CHIPS */}
          <div class="nvt-canvas-edge-labels">
            <For each={edgeRenderIds()}>
              {(edgeId) => {
                const geom = createMemo(() => getEdgeGeometry(edgeId));
                const isSelected = () => selectedEdgeId() === edgeId;
                const isEditing = () => editingEdgeId() === edgeId;
                return (
                  <Show when={geom()}>
                    {(item) => (
                      <Show when={item().edge.label || isSelected() || isEditing()}>
                        <div
                          classList={{
                            'nvt-canvas-edge-chip': true,
                            'is-selected': isSelected(),
                          }}
                          style={{
                            left: `${item().midX}px`,
                            top: `${item().midY}px`,
                          }}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setSelectedEdgeId(edgeId);
                            setSelectedNodeId(null);
                          }}
                          onDblClick={(e) => {
                            e.stopPropagation();
                            setEditingEdgeId(edgeId);
                          }}
                        >
                          <Show
                            when={isEditing()}
                            fallback={<span>{item().edge.label || 'Dodaj etykietę'}</span>}
                          >
                            <input
                              type="text"
                              class="nvt-canvas-edge-chip-input"
                              value={item().edge.label || ''}
                              placeholder="Etykieta..."
                              autofocus
                              onInput={(e) => updateEdgeLabel(edgeId, e.currentTarget.value)}
                              onBlur={() => setEditingEdgeId(null)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === 'Escape') {
                                  setEditingEdgeId(null);
                                }
                              }}
                            />
                          </Show>
                          <Show when={isSelected() && !isEditing()}>
                            <button
                              type="button"
                              class="nvt-canvas-edge-delete-btn"
                              title="Usuń powiązanie"
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteEdge(edgeId);
                              }}
                            >
                              <X size={10} />
                            </button>
                          </Show>
                        </div>
                      </Show>
                    )}
                  </Show>
                );
              }}
            </For>
          </div>
        </div>

        <Show when={doc().nodes.length === 0}>
          <div class="nvt-canvas-empty-hint">
            <strong>Pusta tablica NVT Canvas</strong>
            <span>Dodaj notatkę .nvt, kartę tekstu, zadanie lub szablon z paska poniżej — albo kliknij dwukrotnie tło.</span>
          </div>
        </Show>
      </div>

      {/* FLOATING BOTTOM TOOLBAR */}
      <div class="nvt-canvas-toolbar">
        {/* + Notatka .nvt picker */}
        <div class="nvt-canvas-tool-group">
          <button
            type="button"
            classList={{
              'nvt-canvas-tool-btn': true,
              'is-active': openPopover() === 'note',
            }}
            onClick={() => {
              setNoteQuery('');
              setOpenPopover(openPopover() === 'note' ? null : 'note');
            }}
            title="Dodaj notatkę .nvt"
          >
            <FileText size={14} />
            <span class="nvt-canvas-tool-label">+ Notatka .nvt</span>
          </button>

          <Show when={openPopover() === 'note'}>
            <div class="nvt-canvas-popover is-above">
              <div class="nvt-canvas-popover-search">
                <Search size={13} />
                <input
                  type="text"
                  placeholder="Szukaj notatki..."
                  value={noteQuery()}
                  autofocus
                  onInput={(e) => setNoteQuery(e.currentTarget.value)}
                />
              </div>
              <div class="nvt-canvas-popover-list">
                <For
                  each={filteredNotes()}
                  fallback={<div class="nvt-canvas-popover-empty">Brak pasujących notatek</div>}
                >
                  {(note) => (
                    <button
                      type="button"
                      class="nvt-canvas-popover-item"
                      onClick={() => addNoteNode(note)}
                    >
                      <FileText size={13} />
                      <span class="nvt-canvas-popover-item-title">{note.title}</span>
                      <Show when={note.folder}>
                        <span class="nvt-canvas-popover-item-meta">{note.folder}</span>
                      </Show>
                    </button>
                  )}
                </For>
              </div>
            </div>
          </Show>
        </div>

        {/* + Karta tekstu */}
        <button
          type="button"
          class="nvt-canvas-tool-btn"
          onClick={addTextNode}
          title="Dodaj kartę tekstu"
        >
          <StickyNote size={14} />
          <span class="nvt-canvas-tool-label">+ Karta tekstu</span>
        </button>

        {/* + Zadanie */}
        <div class="nvt-canvas-tool-group">
          <button
            type="button"
            classList={{
              'nvt-canvas-tool-btn': true,
              'is-active': openPopover() === 'task',
            }}
            onClick={() => {
              if ((props.tasks ?? []).length === 0) {
                addTaskNode();
              } else {
                setTaskQuery('');
                setOpenPopover(openPopover() === 'task' ? null : 'task');
              }
            }}
            title="Dodaj kartę zadania"
          >
            <SquareCheck size={14} />
            <span class="nvt-canvas-tool-label">+ Zadanie</span>
          </button>

          <Show when={openPopover() === 'task'}>
            <div class="nvt-canvas-popover is-above">
              <div class="nvt-canvas-popover-search">
                <Search size={13} />
                <input
                  type="text"
                  placeholder="Szukaj zadania..."
                  value={taskQuery()}
                  autofocus
                  onInput={(e) => setTaskQuery(e.currentTarget.value)}
                />
              </div>
              <div class="nvt-canvas-popover-list">
                <For
                  each={filteredTasks()}
                  fallback={<div class="nvt-canvas-popover-empty">Brak pasujących zadań</div>}
                >
                  {(task) => (
                    <button
                      type="button"
                      class="nvt-canvas-popover-item"
                      onClick={() => addTaskNode(task)}
                    >
                      <span class={`nvt-canvas-priority-dot ${priorityClass(task.priority)}`} />
                      <span class="nvt-canvas-popover-item-title">{task.title}</span>
                      <Show when={task.short_id}>
                        <span class="nvt-canvas-popover-item-meta">{task.short_id}</span>
                      </Show>
                    </button>
                  )}
                </For>
              </div>
            </div>
          </Show>
        </div>

        {/* + Grupa */}
        <button
          type="button"
          class="nvt-canvas-tool-btn"
          onClick={addGroupNode}
          title="Dodaj grupę"
        >
          <Frame size={14} />
          <span class="nvt-canvas-tool-label">+ Grupa</span>
        </button>

        {/* + Obraz */}
        <button
          type="button"
          class="nvt-canvas-tool-btn is-icon"
          onClick={addImageNode}
          title="Dodaj kartę obrazu"
        >
          <ImageIcon size={14} />
        </button>

        {/* Szablon */}
        <div class="nvt-canvas-tool-group">
          <button
            type="button"
            classList={{
              'nvt-canvas-tool-btn': true,
              'is-active': openPopover() === 'template',
            }}
            onClick={() => setOpenPopover(openPopover() === 'template' ? null : 'template')}
            title="Wczytaj szablon startowy"
          >
            <LayoutTemplate size={14} />
            <span class="nvt-canvas-tool-label">Szablon</span>
          </button>

          <Show when={openPopover() === 'template'}>
            <div class="nvt-canvas-popover is-above" style={{ 'min-width': '250px' }}>
              <div class="nvt-canvas-popover-list">
                <For each={CANVAS_TEMPLATES}>
                  {(tpl) => (
                    <button
                      type="button"
                      class="nvt-canvas-popover-item"
                      style={{ 'align-items': 'flex-start', padding: '8px 10px' }}
                      onClick={() => void applyTemplate(tpl.id)}
                    >
                      <LayoutTemplate size={13} style={{ 'margin-top': '2px', 'flex-shrink': '0' }} />
                      <span style={{ display: 'flex', 'flex-direction': 'column', gap: '2px', 'text-align': 'left' }}>
                        <span class="nvt-canvas-popover-item-title">{tpl.label}</span>
                        <span style={{ 'font-size': '11px', color: 'var(--text-muted)', 'line-height': '1.3' }}>
                          {tpl.description}
                        </span>
                      </span>
                    </button>
                  )}
                </For>
              </div>
            </div>
          </Show>
        </div>

        <div class="nvt-canvas-divider" />

        {/* Undo / Redo */}
        <button
          type="button"
          class="nvt-canvas-tool-btn is-icon"
          disabled={undoStack().length === 0}
          onClick={handleUndo}
          title="Cofnij (Ctrl+Z)"
          aria-label="Cofnij"
        >
          <Undo2 size={14} />
        </button>
        <button
          type="button"
          class="nvt-canvas-tool-btn is-icon"
          disabled={redoStack().length === 0}
          onClick={handleRedo}
          title="Ponów (Ctrl+Shift+Z)"
          aria-label="Ponów"
        >
          <Redo2 size={14} />
        </button>

        <div class="nvt-canvas-divider" />

        {/* Fit View */}
        <button
          type="button"
          class="nvt-canvas-tool-btn"
          onClick={fitView}
          title="Dopasuj widok"
        >
          <Maximize2 size={14} />
          <span class="nvt-canvas-tool-label">Dopasuj widok</span>
        </button>

        {/* Zoom Controls */}
        <button
          type="button"
          class="nvt-canvas-tool-btn is-icon"
          onClick={() => applyZoomFactor(1 / 1.15)}
          title="Pomniejsz"
        >
          <Minus size={14} />
        </button>
        <button
          type="button"
          class="nvt-canvas-zoom-label"
          onClick={() => {
            setZoom(1);
            setPanX(80);
            setPanY(60);
          }}
          title="Resetuj powiększenie (100%)"
        >
          {Math.round(zoom() * 100)}%
        </button>
        <button
          type="button"
          class="nvt-canvas-tool-btn is-icon"
          onClick={() => applyZoomFactor(1.15)}
          title="Powiększ"
        >
          <Plus size={14} />
        </button>

        <div class="nvt-canvas-divider" />

        {/* Export Menu */}
        <div class="nvt-canvas-tool-group">
          <button
            type="button"
            classList={{
              'nvt-canvas-tool-btn': true,
              'is-active': openPopover() === 'export',
            }}
            onClick={() => setOpenPopover(openPopover() === 'export' ? null : 'export')}
            title="Eksportuj tablicę"
          >
            <Download size={14} />
            <span class="nvt-canvas-tool-label">Eksportuj</span>
          </button>

          <Show when={openPopover() === 'export'}>
            <div
              class="nvt-canvas-popover is-above"
              style={{ left: 'auto', right: '0', 'min-width': '220px' }}
            >
              <div class="nvt-canvas-popover-list">
                <button
                  type="button"
                  class="nvt-canvas-popover-item"
                  onClick={handleExportSvg}
                >
                  <FileCode size={13} />
                  <span class="nvt-canvas-popover-item-title">Eksportuj jako SVG</span>
                </button>
                <button
                  type="button"
                  class="nvt-canvas-popover-item"
                  onClick={handleExportMarkdown}
                >
                  <FileText size={13} />
                  <span class="nvt-canvas-popover-item-title">Eksportuj jako Markdown</span>
                </button>
                <button
                  type="button"
                  class="nvt-canvas-popover-item"
                  onClick={() => void handleCopyMarkdown()}
                >
                  <Copy size={13} />
                  <span class="nvt-canvas-popover-item-title">Kopiuj Markdown</span>
                </button>
              </div>
            </div>
          </Show>
        </div>

        {/* Save */}
        <button
          type="button"
          class="nvt-canvas-tool-btn is-primary"
          disabled={isSaving()}
          onClick={() => void saveCanvas()}
          title="Zapisz canvas (Ctrl+S)"
        >
          <Save size={14} />
          <span class="nvt-canvas-tool-label">{isSaving() ? 'Zapisywanie...' : 'Zapisz'}</span>
        </button>
      </div>
    </div>
  );
};

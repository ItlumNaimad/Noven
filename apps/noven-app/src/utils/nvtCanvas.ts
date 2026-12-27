export type NvtCanvasNodeKind = 'note' | 'text' | 'task' | 'image' | 'group';

export type NvtCanvasSide = 'top' | 'right' | 'bottom' | 'left';

export interface NvtCanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface NvtCanvasNode {
  id: string;
  kind: NvtCanvasNodeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  title?: string;
  text?: string;
  noteId?: string;
  taskId?: string;
  imagePath?: string;
  color?: string;
  zIndex?: number;
  meta?: Record<string, unknown>;
}

export interface NvtCanvasEdge {
  id: string;
  fromNode: string;
  fromSide: NvtCanvasSide;
  toNode: string;
  toSide: NvtCanvasSide;
  label?: string;
  color?: string;
}

export interface NvtCanvasDocument {
  version: 1;
  name: string;
  viewport: NvtCanvasViewport;
  nodes: NvtCanvasNode[];
  edges: NvtCanvasEdge[];
  updatedAt: string;
}

const VALID_NODE_KINDS: ReadonlySet<string> = new Set<NvtCanvasNodeKind>([
  'note',
  'text',
  'task',
  'image',
  'group',
]);

const VALID_SIDES: ReadonlySet<string> = new Set<NvtCanvasSide>([
  'top',
  'right',
  'bottom',
  'left',
]);

const DEFAULT_NODE_DIMENSIONS: Record<NvtCanvasNodeKind, { width: number; height: number }> = {
  note: { width: 280, height: 200 },
  text: { width: 240, height: 160 },
  task: { width: 260, height: 140 },
  image: { width: 320, height: 220 },
  group: { width: 480, height: 320 },
};

function generateNodeId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `node-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export type CanvasTemplateId = 'architecture' | 'sprint-board' | 'brainstorm';

export interface CanvasTemplateMeta {
  id: CanvasTemplateId;
  label: string;
  description: string;
}

export const CANVAS_TEMPLATES: readonly CanvasTemplateMeta[] = [
  {
    id: 'architecture',
    label: 'Architektura',
    description: 'Moduły, API, baza danych i przepływ',
  },
  {
    id: 'sprint-board',
    label: 'Tablica Sprintu',
    description: 'Kolumny Cel / W toku / Gotowe',
  },
  {
    id: 'brainstorm',
    label: 'Burza Mózgów',
    description: 'Centralny temat + 4 gałęzie pomysłów',
  },
];

export function createEmptyCanvas(name: string): NvtCanvasDocument {
  const trimmed = name.trim();
  return {
    version: 1,
    name: trimmed || 'Untitled Canvas',
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [],
    edges: [],
    updatedAt: new Date().toISOString(),
  };
}

export function createCanvasFromTemplate(
  templateId: CanvasTemplateId,
  name?: string,
): NvtCanvasDocument {
  const meta = CANVAS_TEMPLATES.find((t) => t.id === templateId);
  if (!meta) {
    throw new Error(`Unknown canvas template: ${String(templateId)}`);
  }

  const doc = createEmptyCanvas(name?.trim() || meta.label);

  if (templateId === 'architecture') {
    doc.nodes = [
      createCanvasNode('text', 0, 160, {
        id: 'arch-client',
        width: 240,
        height: 144,
        title: 'Klient (UI)',
        text: 'Klient (UI)\n• Widoki i interakcje\n• Stan lokalny / cache',
      }),
      createCanvasNode('text', 320, 160, {
        id: 'arch-api',
        width: 240,
        height: 144,
        title: 'API / Backend',
        text: 'API / Backend\n• Logika biznesowa\n• Walidacja i autoryzacja',
      }),
      createCanvasNode('text', 640, 48, {
        id: 'arch-db',
        width: 240,
        height: 144,
        title: 'Baza danych',
        text: 'Baza danych\n• Tabele i indeksy\n• Migracje i kopie zapasowe',
      }),
      createCanvasNode('text', 640, 272, {
        id: 'arch-cache',
        width: 240,
        height: 144,
        title: 'Cache / Kolejka',
        text: 'Cache / Kolejka\n• Sesje i wyniki zapytań\n• Zdarzenia asynchroniczne',
      }),
      createCanvasNode('text', 320, 384, {
        id: 'arch-observability',
        width: 240,
        height: 128,
        title: 'Monitoring i bezpieczeństwo',
        text: 'Monitoring i bezpieczeństwo\n• Logi i metryki\n• Audyt błędów',
      }),
    ];
    doc.edges = [
      {
        id: 'edge-arch-client-api',
        fromNode: 'arch-client',
        fromSide: 'right',
        toNode: 'arch-api',
        toSide: 'left',
        label: 'HTTP / IPC',
      },
      {
        id: 'edge-arch-api-db',
        fromNode: 'arch-api',
        fromSide: 'right',
        toNode: 'arch-db',
        toSide: 'left',
        label: 'SQL',
      },
      {
        id: 'edge-arch-api-cache',
        fromNode: 'arch-api',
        fromSide: 'right',
        toNode: 'arch-cache',
        toSide: 'left',
        label: 'cache / zdarzenia',
      },
      {
        id: 'edge-arch-api-obs',
        fromNode: 'arch-api',
        fromSide: 'bottom',
        toNode: 'arch-observability',
        toSide: 'top',
        label: 'telemetria',
      },
    ];
    return doc;
  }

  if (templateId === 'sprint-board') {
    doc.nodes = [
      createCanvasNode('text', 0, 0, {
        id: 'sprint-col-goal',
        width: 256,
        height: 144,
        title: 'Cel',
        text: 'Cel\n• Co dostarczamy w sprincie?\n• Kryteria sukcesu',
      }),
      createCanvasNode('text', 320, 0, {
        id: 'sprint-col-wip',
        width: 256,
        height: 144,
        title: 'W toku',
        text: 'W toku\n• Aktywne zadania zespołu\n• Ryzyka i blokery',
      }),
      createCanvasNode('text', 640, 0, {
        id: 'sprint-col-done',
        width: 256,
        height: 144,
        title: 'Gotowe',
        text: 'Gotowe\n• Code review zakończony\n• Testy i dokumentacja',
      }),
      createCanvasNode('task', 0, 192, {
        id: 'sprint-task-goal',
        width: 256,
        height: 112,
        title: 'Zdefiniuj priorytetowe zadania',
        text: '@task',
      }),
      createCanvasNode('task', 320, 192, {
        id: 'sprint-task-wip',
        width: 256,
        height: 112,
        title: 'Zrealizuj główny przyrost',
        text: '@task',
      }),
      createCanvasNode('task', 640, 192, {
        id: 'sprint-task-done',
        width: 256,
        height: 112,
        title: 'Przeprowadź demo sprintu',
        text: '@task',
      }),
    ];
    doc.edges = [
      {
        id: 'edge-sprint-goal-wip',
        fromNode: 'sprint-col-goal',
        fromSide: 'right',
        toNode: 'sprint-col-wip',
        toSide: 'left',
        label: 'start',
      },
      {
        id: 'edge-sprint-wip-done',
        fromNode: 'sprint-col-wip',
        fromSide: 'right',
        toNode: 'sprint-col-done',
        toSide: 'left',
        label: 'akceptacja',
      },
      {
        id: 'edge-sprint-goal-task',
        fromNode: 'sprint-col-goal',
        fromSide: 'bottom',
        toNode: 'sprint-task-goal',
        toSide: 'top',
      },
      {
        id: 'edge-sprint-wip-task',
        fromNode: 'sprint-col-wip',
        fromSide: 'bottom',
        toNode: 'sprint-task-wip',
        toSide: 'top',
      },
      {
        id: 'edge-sprint-done-task',
        fromNode: 'sprint-col-done',
        fromSide: 'bottom',
        toNode: 'sprint-task-done',
        toSide: 'top',
      },
    ];
    return doc;
  }

  doc.nodes = [
    createCanvasNode('text', 320, 192, {
      id: 'brainstorm-center',
      width: 256,
      height: 144,
      title: 'Centralny temat',
      text: 'Centralny temat\nWpisz problem lub cel,\nktóry chcesz rozwinąć.',
    }),
    createCanvasNode('text', 0, 0, {
      id: 'brainstorm-branch-1',
      width: 240,
      height: 144,
      title: 'Gałąź 1: Użytkownicy',
      text: 'Użytkownicy\n• Jakie potrzeby rozwiązujemy?\n• Kto skorzysta najbardziej?',
    }),
    createCanvasNode('text', 656, 0, {
      id: 'brainstorm-branch-2',
      width: 240,
      height: 144,
      title: 'Gałąź 2: Rozwiązania',
      text: 'Rozwiązania\n• Proponowane funkcje\n• Alternatywne podejścia',
    }),
    createCanvasNode('text', 0, 384, {
      id: 'brainstorm-branch-3',
      width: 240,
      height: 144,
      title: 'Gałąź 3: Ryzyka',
      text: 'Ryzyka i ograniczenia\n• Co może pójść nie tak?\n• Jak to zabezpieczyć?',
    }),
    createCanvasNode('text', 656, 384, {
      id: 'brainstorm-branch-4',
      width: 240,
      height: 144,
      title: 'Gałąź 4: Kolejne kroki',
      text: 'Kolejne kroki\n• Szybkie eksperymenty\n• Pierwsze zadania do wykonania',
    }),
  ];
  doc.edges = [
    {
      id: 'edge-bs-center-1',
      fromNode: 'brainstorm-center',
      fromSide: 'left',
      toNode: 'brainstorm-branch-1',
      toSide: 'right',
    },
    {
      id: 'edge-bs-center-2',
      fromNode: 'brainstorm-center',
      fromSide: 'right',
      toNode: 'brainstorm-branch-2',
      toSide: 'left',
    },
    {
      id: 'edge-bs-center-3',
      fromNode: 'brainstorm-center',
      fromSide: 'left',
      toNode: 'brainstorm-branch-3',
      toSide: 'right',
    },
    {
      id: 'edge-bs-center-4',
      fromNode: 'brainstorm-center',
      fromSide: 'right',
      toNode: 'brainstorm-branch-4',
      toSide: 'left',
    },
  ];
  return doc;
}

export function createCanvasNode(
  kind: NvtCanvasNodeKind,
  x: number,
  y: number,
  partial?: Partial<Omit<NvtCanvasNode, 'kind'>>,
): NvtCanvasNode {
  const defaults = DEFAULT_NODE_DIMENSIONS[kind];
  return {
    ...partial,
    id: partial?.id && partial.id.trim().length > 0 ? partial.id : generateNodeId(),
    kind,
    x: partial?.x ?? x,
    y: partial?.y ?? y,
    width: partial?.width ?? defaults.width,
    height: partial?.height ?? defaults.height,
  };
}

export function snapToGrid(value: number, gridSize = 16): number {
  if (!Number.isFinite(gridSize) || gridSize <= 0 || !Number.isFinite(value)) {
    return value;
  }
  const snapped = Math.round(value / gridSize) * gridSize;
  return snapped === 0 ? 0 : snapped;
}

export function computeEdgeAnchor(
  node: NvtCanvasNode,
  side: NvtCanvasSide,
): { x: number; y: number } {
  switch (side) {
    case 'top':
      return { x: node.x + node.width / 2, y: node.y };
    case 'right':
      return { x: node.x + node.width, y: node.y + node.height / 2 };
    case 'bottom':
      return { x: node.x + node.width / 2, y: node.y + node.height };
    case 'left':
      return { x: node.x, y: node.y + node.height / 2 };
  }
}

function sideNormal(side: NvtCanvasSide): { dx: number; dy: number } {
  switch (side) {
    case 'top':
      return { dx: 0, dy: -1 };
    case 'right':
      return { dx: 1, dy: 0 };
    case 'bottom':
      return { dx: 0, dy: 1 };
    case 'left':
      return { dx: -1, dy: 0 };
  }
}

export function buildBezierEdgePath(
  from: { x: number; y: number },
  fromSide: NvtCanvasSide,
  to: { x: number; y: number },
  toSide: NvtCanvasSide,
): string {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const offset = Math.max(40, Math.min(180, distance * 0.45));
  const n1 = sideNormal(fromSide);
  const n2 = sideNormal(toSide);

  const cp1x = from.x + n1.dx * offset;
  const cp1y = from.y + n1.dy * offset;
  const cp2x = to.x + n2.dx * offset;
  const cp2y = to.y + n2.dy * offset;

  return `M ${from.x} ${from.y} C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${to.x} ${to.y}`;
}

export function serializeCanvas(doc: NvtCanvasDocument): string {
  if (!isPlainObject(doc) || doc.version !== 1) {
    throw new Error('Canvas document must be a v1 object');
  }
  return JSON.stringify(doc, null, 2);
}

function assertOptionalString(
  obj: Record<string, unknown>,
  key: string,
  context: string,
): void {
  if (key in obj && obj[key] !== undefined && typeof obj[key] !== 'string') {
    throw new Error(`${context}.${key} must be a string`);
  }
}

export function parseCanvas(raw: string): NvtCanvasDocument {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new Error('Canvas JSON input must be a non-empty string');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid canvas JSON: ${message}`);
  }

  if (!isPlainObject(parsed)) {
    throw new Error('Canvas JSON root must be an object');
  }
  if (parsed.version !== 1) {
    throw new Error(`Unsupported canvas version: expected 1, got ${String(parsed.version)}`);
  }
  if (typeof parsed.name !== 'string') {
    throw new Error('Canvas document field "name" must be a string');
  }
  if (typeof parsed.updatedAt !== 'string') {
    throw new Error('Canvas document field "updatedAt" must be a string');
  }

  if (!isPlainObject(parsed.viewport)) {
    throw new Error('Canvas document field "viewport" must be an object');
  }
  const { x: vx, y: vy, zoom } = parsed.viewport;
  if (!isFiniteNumber(vx) || !isFiniteNumber(vy) || !isFiniteNumber(zoom) || zoom <= 0) {
    throw new Error('Canvas viewport must have finite x, y and zoom > 0');
  }

  if (!Array.isArray(parsed.nodes)) {
    throw new Error('Canvas document field "nodes" must be an array');
  }
  for (let i = 0; i < parsed.nodes.length; i += 1) {
    const node = parsed.nodes[i];
    const ctx = `nodes[${i}]`;
    if (!isPlainObject(node)) {
      throw new Error(`${ctx} must be an object`);
    }
    if (typeof node.id !== 'string' || node.id.trim().length === 0) {
      throw new Error(`${ctx}.id must be a non-empty string`);
    }
    if (typeof node.kind !== 'string' || !VALID_NODE_KINDS.has(node.kind)) {
      throw new Error(`${ctx}.kind must be a valid node kind`);
    }
    if (
      !isFiniteNumber(node.x) ||
      !isFiniteNumber(node.y) ||
      !isFiniteNumber(node.width) ||
      !isFiniteNumber(node.height) ||
      node.width < 0 ||
      node.height < 0
    ) {
      throw new Error(`${ctx} must have finite x, y and non-negative width, height`);
    }
    assertOptionalString(node, 'title', ctx);
    assertOptionalString(node, 'text', ctx);
    assertOptionalString(node, 'noteId', ctx);
    assertOptionalString(node, 'taskId', ctx);
    assertOptionalString(node, 'imagePath', ctx);
    assertOptionalString(node, 'color', ctx);
    if ('zIndex' in node && node.zIndex !== undefined && !isFiniteNumber(node.zIndex)) {
      throw new Error(`${ctx}.zIndex must be a finite number`);
    }
    if ('meta' in node && node.meta !== undefined && !isPlainObject(node.meta)) {
      throw new Error(`${ctx}.meta must be an object`);
    }
  }

  if (!Array.isArray(parsed.edges)) {
    throw new Error('Canvas document field "edges" must be an array');
  }
  for (let i = 0; i < parsed.edges.length; i += 1) {
    const edge = parsed.edges[i];
    const ctx = `edges[${i}]`;
    if (!isPlainObject(edge)) {
      throw new Error(`${ctx} must be an object`);
    }
    if (typeof edge.id !== 'string' || edge.id.trim().length === 0) {
      throw new Error(`${ctx}.id must be a non-empty string`);
    }
    if (typeof edge.fromNode !== 'string' || edge.fromNode.trim().length === 0) {
      throw new Error(`${ctx}.fromNode must be a non-empty string`);
    }
    if (typeof edge.toNode !== 'string' || edge.toNode.trim().length === 0) {
      throw new Error(`${ctx}.toNode must be a non-empty string`);
    }
    if (typeof edge.fromSide !== 'string' || !VALID_SIDES.has(edge.fromSide)) {
      throw new Error(`${ctx}.fromSide must be a valid side`);
    }
    if (typeof edge.toSide !== 'string' || !VALID_SIDES.has(edge.toSide)) {
      throw new Error(`${ctx}.toSide must be a valid side`);
    }
    assertOptionalString(edge, 'label', ctx);
    assertOptionalString(edge, 'color', ctx);
  }

  return parsed as unknown as NvtCanvasDocument;
}

export function slugifyCanvasName(name: string): string {
  const normalized = name
    .replace(/[łŁ]/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '');

  return normalized || 'untitled-canvas';
}

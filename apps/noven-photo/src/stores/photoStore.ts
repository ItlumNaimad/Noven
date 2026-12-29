import { createMemo, createRoot, createSignal } from 'solid-js';
import type {
  BgRemovalParams,
  PhotoDocument,
  PhotoLayer,
  PhotoTool,
  SelectionRect,
  ShapeKind,
} from '../types/photo';

export type PhotoAppView = 'quickstart' | 'studio';

interface HistoryEntry {
  label: string;
  snapshot: PhotoDocument;
}

export const MAX_HISTORY = 40;

const DEFAULT_BG_PARAMS: BgRemovalParams = {
  tolerance: 32,
  feather: 2,
  contiguous: true,
  antiAlias: true,
};

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function cloneDoc(doc: PhotoDocument): PhotoDocument {
  return {
    ...doc,
    layers: doc.layers.map((layer) => ({ ...layer })),
  };
}

function createSolidLayerDataUrl(
  width: number,
  height: number,
  bg: 'transparent' | 'black' | 'white',
): string | undefined {
  if (bg === 'transparent' || typeof document === 'undefined') {
    return undefined;
  }
  if (typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom')) {
    return undefined;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.fillStyle = bg === 'black' ? '#000000' : '#ffffff';
  ctx.fillRect(0, 0, width, height);
  return canvas.toDataURL('image/png');
}

const [photoDoc, setPhotoDoc] = createSignal<PhotoDocument | null>(null);
const [activeView, setActiveView] = createSignal<PhotoAppView>('quickstart');
const [activeTool, setActiveTool] = createSignal<PhotoTool>('brush');
const [fgColor, setFgColor] = createSignal<string>('#ffffff');
const [bgColor, setBgColor] = createSignal<string>('#000000');
const [brushSize, setBrushSize] = createSignal<number>(12);
const [brushHardness, setBrushHardness] = createSignal<number>(0.85);
const [brushOpacity, setBrushOpacity] = createSignal<number>(1);
const [shapeKind, setShapeKind] = createSignal<ShapeKind>('rect');
const [zoom, setZoom] = createSignal<number>(1);
const [pan, setPan] = createSignal<{ x: number; y: number }>({ x: 0, y: 0 });
const [pixelGrid, setPixelGrid] = createSignal<boolean>(false);
const [selection, setSelection] = createSignal<SelectionRect | null>(null);
const [bgParams, setBgParams] = createSignal<BgRemovalParams>({ ...DEFAULT_BG_PARAMS });
const [exportModalOpen, setExportModalOpen] = createSignal<boolean>(false);
const [aiStudioOpen, setAiStudioOpen] = createSignal<boolean>(false);
const [selectedPixelsCount, setSelectedPixelsCount] = createSignal<number>(0);
const [layerCanvasRevision, setLayerCanvasRevision] = createSignal<number>(0);

const [undoStack, setUndoStack] = createSignal<HistoryEntry[]>([]);
const [redoStack, setRedoStack] = createSignal<HistoryEntry[]>([]);

let compositeProvider: (() => Uint8ClampedArray | null) | null = null;

export const { activeLayer, historyLabels, canUndo, canRedo } = createRoot(() => ({
  activeLayer: createMemo<PhotoLayer | null>(() => {
    const doc = photoDoc();
    if (!doc || !doc.activeLayerId) return null;
    return doc.layers.find((layer) => layer.id === doc.activeLayerId) ?? null;
  }),
  historyLabels: createMemo<string[]>(() => undoStack().map((entry) => entry.label)),
  canUndo: createMemo<boolean>(() => undoStack().length > 0),
  canRedo: createMemo<boolean>(() => redoStack().length > 0),
}));

export function bumpLayerRevision(): void {
  setLayerCanvasRevision((prev) => prev + 1);
}

export function setCompositeRgbaProvider(provider: (() => Uint8ClampedArray | null) | null): void {
  compositeProvider = provider;
}

export function getCompositeRgba(): Uint8ClampedArray | null {
  return compositeProvider ? compositeProvider() : null;
}

export function pushHistory(label: string): void {
  const doc = photoDoc();
  if (!doc) return;
  const entry: HistoryEntry = {
    label,
    snapshot: cloneDoc(doc),
  };
  setUndoStack((prev) => {
    const next = [...prev, entry];
    if (next.length > MAX_HISTORY) {
      return next.slice(next.length - MAX_HISTORY);
    }
    return next;
  });
  setRedoStack([]);
}

export function undo(): boolean {
  const stack = undoStack();
  const current = photoDoc();
  if (stack.length === 0 || !current) return false;

  const entry = stack[stack.length - 1];
  setUndoStack(stack.slice(0, -1));
  setRedoStack((prev) => {
    const next = [...prev, { label: entry.label, snapshot: cloneDoc(current) }];
    if (next.length > MAX_HISTORY) {
      return next.slice(next.length - MAX_HISTORY);
    }
    return next;
  });
  setPhotoDoc(cloneDoc(entry.snapshot));
  bumpLayerRevision();
  return true;
}

export function redo(): boolean {
  const stack = redoStack();
  const current = photoDoc();
  if (stack.length === 0 || !current) return false;

  const entry = stack[stack.length - 1];
  setRedoStack(stack.slice(0, -1));
  setUndoStack((prev) => {
    const next = [...prev, { label: entry.label, snapshot: cloneDoc(current) }];
    if (next.length > MAX_HISTORY) {
      return next.slice(next.length - MAX_HISTORY);
    }
    return next;
  });
  setPhotoDoc(cloneDoc(entry.snapshot));
  bumpLayerRevision();
  return true;
}

export function newDocument(
  name: string,
  width: number,
  height: number,
  bg: 'transparent' | 'black' | 'white' = 'transparent',
  projectId?: string,
): PhotoDocument {
  const now = new Date().toISOString();
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));

  const baseLayer: PhotoLayer = {
    id: makeId('layer'),
    name: 'Background',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: safeW,
    height: safeH,
    dataUrl: createSolidLayerDataUrl(safeW, safeH, bg),
  };

  const doc: PhotoDocument = {
    id: makeId('doc'),
    name: name.trim() || 'Untitled',
    projectId,
    width: safeW,
    height: safeH,
    layers: [baseLayer],
    activeLayerId: baseLayer.id,
    dirty: false,
    createdAt: now,
    updatedAt: now,
  };

  setUndoStack([]);
  setRedoStack([]);
  setSelection(null);
  setSelectedPixelsCount(0);
  setZoom(1);
  setPan({ x: 0, y: 0 });
  setPhotoDoc(doc);
  setActiveView('studio');
  bumpLayerRevision();
  return doc;
}

export function addLayer(name?: string): PhotoLayer | null {
  const doc = photoDoc();
  if (!doc) return null;

  pushHistory('Add Layer');

  const layer: PhotoLayer = {
    id: makeId('layer'),
    name: name?.trim() || `Layer ${doc.layers.length + 1}`,
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: doc.width,
    height: doc.height,
  };

  const activeIdx = doc.activeLayerId
    ? doc.layers.findIndex((item) => item.id === doc.activeLayerId)
    : -1;
  const insertIdx = activeIdx >= 0 ? activeIdx + 1 : doc.layers.length;
  const nextLayers = [...doc.layers];
  nextLayers.splice(insertIdx, 0, layer);

  setPhotoDoc({
    ...doc,
    layers: nextLayers,
    activeLayerId: layer.id,
    dirty: true,
    updatedAt: new Date().toISOString(),
  });
  bumpLayerRevision();
  return layer;
}

export function duplicateLayer(id: string): PhotoLayer | null {
  const doc = photoDoc();
  if (!doc) return null;

  const idx = doc.layers.findIndex((item) => item.id === id);
  if (idx < 0) return null;

  pushHistory('Duplicate Layer');

  const source = doc.layers[idx];
  const copy: PhotoLayer = {
    ...source,
    id: makeId('layer'),
    name: `${source.name} Copy`,
  };

  const nextLayers = [...doc.layers];
  nextLayers.splice(idx + 1, 0, copy);

  setPhotoDoc({
    ...doc,
    layers: nextLayers,
    activeLayerId: copy.id,
    dirty: true,
    updatedAt: new Date().toISOString(),
  });
  bumpLayerRevision();
  return copy;
}

export function removeLayer(id: string): boolean {
  const doc = photoDoc();
  if (!doc || doc.layers.length <= 1) return false;

  const idx = doc.layers.findIndex((item) => item.id === id);
  if (idx < 0) return false;

  pushHistory('Remove Layer');

  const nextLayers = doc.layers.filter((item) => item.id !== id);
  let nextActiveId = doc.activeLayerId;
  if (doc.activeLayerId === id) {
    const fallbackIdx = Math.max(0, Math.min(idx - 1, nextLayers.length - 1));
    nextActiveId = nextLayers[fallbackIdx]?.id ?? null;
  }

  setPhotoDoc({
    ...doc,
    layers: nextLayers,
    activeLayerId: nextActiveId,
    dirty: true,
    updatedAt: new Date().toISOString(),
  });
  bumpLayerRevision();
  return true;
}

export function mergeLayerDown(id: string): boolean {
  const doc = photoDoc();
  if (!doc) return false;

  const idx = doc.layers.findIndex((item) => item.id === id);
  if (idx <= 0) return false;

  pushHistory('Merge Layer Down');

  const lower = doc.layers[idx - 1];
  const upper = doc.layers[idx];
  const merged: PhotoLayer = {
    ...lower,
    dataUrl: upper.dataUrl ?? lower.dataUrl,
    visible: lower.visible || upper.visible,
  };

  const nextLayers = [...doc.layers];
  nextLayers.splice(idx - 1, 2, merged);

  setPhotoDoc({
    ...doc,
    layers: nextLayers,
    activeLayerId: merged.id,
    dirty: true,
    updatedAt: new Date().toISOString(),
  });
  bumpLayerRevision();
  return true;
}

export function toggleLayerVisibility(id: string): void {
  const doc = photoDoc();
  if (!doc) return;

  const idx = doc.layers.findIndex((item) => item.id === id);
  if (idx < 0) return;

  pushHistory('Toggle Visibility');

  const nextLayers = doc.layers.map((layer) =>
    layer.id === id ? { ...layer, visible: !layer.visible } : layer,
  );

  setPhotoDoc({
    ...doc,
    layers: nextLayers,
    dirty: true,
    updatedAt: new Date().toISOString(),
  });
  bumpLayerRevision();
}

export function toggleLayerLock(id: string): void {
  const doc = photoDoc();
  if (!doc) return;

  const idx = doc.layers.findIndex((item) => item.id === id);
  if (idx < 0) return;

  pushHistory('Toggle Lock');

  const nextLayers = doc.layers.map((layer) =>
    layer.id === id ? { ...layer, locked: !layer.locked } : layer,
  );

  setPhotoDoc({
    ...doc,
    layers: nextLayers,
    dirty: true,
    updatedAt: new Date().toISOString(),
  });
}

export function updateLayerProps(id: string, patch: Partial<PhotoLayer>): void {
  const doc = photoDoc();
  if (!doc) return;

  const exists = doc.layers.some((item) => item.id === id);
  if (!exists) return;

  const nextLayers = doc.layers.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer));

  setPhotoDoc({
    ...doc,
    layers: nextLayers,
    dirty: true,
    updatedAt: new Date().toISOString(),
  });

  if (
    'visible' in patch ||
    'opacity' in patch ||
    'blendMode' in patch ||
    'x' in patch ||
    'y' in patch ||
    'width' in patch ||
    'height' in patch ||
    'dataUrl' in patch
  ) {
    bumpLayerRevision();
  }
}

export function selectLayer(id: string): void {
  const doc = photoDoc();
  if (!doc) return;
  if (!doc.layers.some((item) => item.id === id)) return;
  setPhotoDoc({
    ...doc,
    activeLayerId: id,
  });
}

export function reorderLayers(fromIdx: number, toIdx: number): void {
  const doc = photoDoc();
  if (!doc) return;
  if (
    fromIdx === toIdx ||
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= doc.layers.length ||
    toIdx >= doc.layers.length
  ) {
    return;
  }

  pushHistory('Reorder Layers');

  const nextLayers = [...doc.layers];
  const [moved] = nextLayers.splice(fromIdx, 1);
  nextLayers.splice(toIdx, 0, moved);

  setPhotoDoc({
    ...doc,
    layers: nextLayers,
    dirty: true,
    updatedAt: new Date().toISOString(),
  });
  bumpLayerRevision();
}

export function insertImageLayer(
  name: string,
  dataUrl: string,
  width: number,
  height: number,
  x = 0,
  y = 0,
  historyLabel = 'Insert Layer',
): PhotoLayer | null {
  const doc = photoDoc();
  if (!doc) return null;

  pushHistory(historyLabel);

  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const layer: PhotoLayer = {
    id: makeId('layer'),
    name: name.trim() || `Layer ${doc.layers.length + 1}`,
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: Math.round(x),
    y: Math.round(y),
    width: safeW,
    height: safeH,
    dataUrl,
  };

  const activeIdx = doc.activeLayerId
    ? doc.layers.findIndex((item) => item.id === doc.activeLayerId)
    : -1;
  const insertIdx = activeIdx >= 0 ? activeIdx + 1 : doc.layers.length;
  const nextLayers = [...doc.layers];
  nextLayers.splice(insertIdx, 0, layer);

  setPhotoDoc({
    ...doc,
    layers: nextLayers,
    activeLayerId: layer.id,
    dirty: true,
    updatedAt: new Date().toISOString(),
  });
  bumpLayerRevision();
  return layer;
}

export {
  photoDoc,
  setPhotoDoc,
  activeView,
  setActiveView,
  activeTool,
  setActiveTool,
  fgColor,
  setFgColor,
  bgColor,
  setBgColor,
  brushSize,
  setBrushSize,
  brushHardness,
  setBrushHardness,
  brushOpacity,
  setBrushOpacity,
  shapeKind,
  setShapeKind,
  zoom,
  setZoom,
  pan,
  setPan,
  pixelGrid,
  setPixelGrid,
  selection,
  setSelection,
  bgParams,
  setBgParams,
  exportModalOpen,
  setExportModalOpen,
  aiStudioOpen,
  setAiStudioOpen,
  selectedPixelsCount,
  setSelectedPixelsCount,
  layerCanvasRevision,
};

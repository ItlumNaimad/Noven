import {
  type Component,
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
} from 'solid-js';
import ArrowLeft from 'lucide-solid/icons/arrow-left';
import Brush from 'lucide-solid/icons/brush';
import Crop from 'lucide-solid/icons/crop';
import Download from 'lucide-solid/icons/download';
import DropletOff from 'lucide-solid/icons/droplet-off';
import Eraser from 'lucide-solid/icons/eraser';
import Move from 'lucide-solid/icons/move';
import PaintBucket from 'lucide-solid/icons/paint-bucket';
import Pipette from 'lucide-solid/icons/pipette';
import Redo2 from 'lucide-solid/icons/redo-2';
import Settings from 'lucide-solid/icons/settings';
import Shapes from 'lucide-solid/icons/shapes';
import Sparkles from 'lucide-solid/icons/sparkles';
import SquareDashed from 'lucide-solid/icons/square-dashed';
import TypeIcon from 'lucide-solid/icons/type';
import Undo2 from 'lucide-solid/icons/undo-2';
import Wand from 'lucide-solid/icons/wand';
import ZoomIn from 'lucide-solid/icons/zoom-in';
import ZoomOut from 'lucide-solid/icons/zoom-out';
import {
  applyBoxBlur,
  applyColorAdjustments,
  applyGrayscale,
  applyInvert,
  blendModeToCompositeOp,
  blitRectIntoBuffer,
  clearRectInBuffer,
  type ColorAdjustments,
  colorKeyEraseBuffer,
  computeTrimBounds,
  cropBufferToRect,
  drawShapeOnBuffer,
  extractRectFromBuffer,
  flipHorizontalBuffer,
  flipVerticalBuffer,
  floodFillBuffer,
  hexToRgba,
  magicWandClearBuffer,
  paintBrushDab,
  rasterizeTextToBuffer,
  resizeBuffer,
  rgbaToHex,
  rotate90CwBuffer,
} from '../engine/canvasEngine';
import {
  activeLayer,
  activeTool,
  aiStudioOpen,
  bgColor,
  bgParams,
  brushHardness,
  brushOpacity,
  brushSize,
  canRedo,
  canUndo,
  fgColor,
  insertImageLayer,
  layerCanvasRevision,
  pan,
  photoDoc,
  pixelGrid,
  pushHistory,
  redo,
  reorderLayers,
  selectedPixelsCount,
  selection,
  setActiveTool,
  setAiStudioOpen,
  setBgColor,
  setBgParams,
  setBrushSize,
  setCompositeRgbaProvider,
  setFgColor,
  setPan,
  setPhotoDoc,
  setSelectedPixelsCount,
  setSelection,
  setZoom,
  shapeKind,
  undo,
  updateLayerProps,
  zoom,
} from '../stores/photoStore';
import type { PhotoLayer, PhotoTool, SelectionRect } from '../types/photo';
import { photoSettings, setPhotoSettingsOpen } from '../utils/photoSettings';
import { AiGeneratorPanel } from './AiGeneratorPanel';
import { InspectorPanel } from './InspectorPanel';
import { ToolOptionsBar } from './ToolOptionsBar';

export interface StudioWorkspaceProps {
  onOpenExport: () => void;
  onBackToStart?: () => void;
}

interface ToolDef {
  id: PhotoTool;
  shortcut: string;
  label: string;
  icon: Component<{ size?: number }>;
}

const TOOL_DEFS: ToolDef[] = [
  { id: 'move', shortcut: 'V', label: 'Move', icon: Move },
  { id: 'marquee', shortcut: 'M', label: 'Marquee', icon: SquareDashed },
  { id: 'wand', shortcut: 'W', label: 'Magic Wand', icon: Wand },
  { id: 'colorkey', shortcut: 'K', label: 'Color-Key', icon: DropletOff },
  { id: 'brush', shortcut: 'B', label: 'Brush', icon: Brush },
  { id: 'eraser', shortcut: 'E', label: 'Eraser', icon: Eraser },
  { id: 'fill', shortcut: 'G', label: 'Fill', icon: PaintBucket },
  { id: 'eyedropper', shortcut: 'I', label: 'Eyedropper', icon: Pipette },
  { id: 'shape', shortcut: 'U', label: 'Shape', icon: Shapes },
  { id: 'text', shortcut: 'T', label: 'Text', icon: TypeIcon },
  { id: 'crop', shortcut: 'C', label: 'Crop', icon: Crop },
];

const SHORTCUT_TO_TOOL: Record<string, PhotoTool> = Object.fromEntries(
  TOOL_DEFS.map((item) => [item.shortcut.toLowerCase(), item.id]),
) as Record<string, PhotoTool>;

const CODE_TO_TOOL: Record<string, PhotoTool> = {
  KeyV: 'move',
  KeyM: 'marquee',
  KeyW: 'wand',
  KeyK: 'colorkey',
  KeyB: 'brush',
  KeyE: 'eraser',
  KeyG: 'fill',
  KeyI: 'eyedropper',
  KeyU: 'shape',
  KeyT: 'text',
  KeyC: 'crop',
};

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 8;

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(z * 100) / 100));
}

function getCursorForTool(tool: PhotoTool): string {
  switch (tool) {
    case 'move':
      return 'grab';
    case 'eyedropper':
      return 'crosshair';
    case 'text':
      return 'text';
    case 'brush':
    case 'eraser':
    case 'marquee':
    case 'crop':
    case 'shape':
    case 'wand':
    case 'colorkey':
      return 'crosshair';
    default:
      return 'default';
  }
}

export const StudioWorkspace: Component<StudioWorkspaceProps> = (props) => {
  let displayCanvasRef: HTMLCanvasElement | undefined;
  let viewportRef: HTMLDivElement | undefined;
  let floatingTextInputRef: HTMLInputElement | undefined;

  const [cursorPos, setCursorPos] = createSignal<{ x: number; y: number } | null>(null);
  const [spacePressed, setSpacePressed] = createSignal(false);
  const [textSize, setTextSize] = createSignal<number>(28);
  const [textFont, setTextFont] = createSignal<string>('Inter, sans-serif');
  const [textBold, setTextBold] = createSignal<boolean>(false);
  const [textDraft, setTextDraft] = createSignal<{ x: number; y: number; value: string } | null>(
    null,
  );

  const layerBuffers = new Map<string, { data: Uint8ClampedArray; width: number; height: number }>();
  const loadedDataUrls = new Map<string, string>();

  let isPointerDown = false;
  let isPanning = false;
  let isMovingSelection = false;
  let isMovingLayer = false;
  let moveSelectionMoved = false;
  let moveLayerMoved = false;
  let moveLayerId: string | null = null;
  let moveStartLayerPos: { x: number; y: number } | null = null;
  let moveStartSelPos: { x: number; y: number } | null = null;
  let panStartX = 0;
  let panStartY = 0;
  let panOriginX = 0;
  let panOriginY = 0;
  let lastPt: { x: number; y: number } | null = null;
  let dragStartPt: { x: number; y: number } | null = null;
  let shapePreviewSnapshot: Uint8ClampedArray | null = null;

  let floatingPixels: { data: Uint8ClampedArray; width: number; height: number } | null = null;
  let floatingBaseData: Uint8ClampedArray | null = null;
  let floatingOrigin: { x: number; y: number } | null = null;
  let floatingStartRect: SelectionRect | null = null;
  let floatingLayerId: string | null = null;
  let floatingIsPasted = false;
  let internalClipboard: { data: Uint8ClampedArray; width: number; height: number } | null = null;

  const clearFloatingState = () => {
    floatingPixels = null;
    floatingBaseData = null;
    floatingOrigin = null;
    floatingStartRect = null;
    floatingLayerId = null;
    floatingIsPasted = false;
  };

  const docWidth = createMemo(() => photoDoc()?.width ?? 512);
  const docHeight = createMemo(() => photoDoc()?.height ?? 512);

  const ensureLayerBuffer = (layer: PhotoLayer) => {
    const existing = layerBuffers.get(layer.id);
    if (existing && existing.width === layer.width && existing.height === layer.height) {
      return existing;
    }
    const created = {
      data: new Uint8ClampedArray(Math.max(1, layer.width) * Math.max(1, layer.height) * 4),
      width: Math.max(1, layer.width),
      height: Math.max(1, layer.height),
    };
    layerBuffers.set(layer.id, created);
    return created;
  };

  const bufferToDataUrl = (buf: { data: Uint8ClampedArray; width: number; height: number }): string | undefined => {
    if (typeof document === 'undefined') return undefined;
    if (typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom')) {
      return undefined;
    }
    const c = document.createElement('canvas');
    c.width = buf.width;
    c.height = buf.height;
    const ctx = c.getContext('2d');
    if (!ctx) return undefined;
    const img = ctx.createImageData(buf.width, buf.height);
    img.data.set(buf.data);
    ctx.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  };

  const renderComposite = () => {
    const doc = photoDoc();
    const canvas = displayCanvasRef;
    if (!doc || !canvas) return;
    if (canvas.width !== doc.width) canvas.width = doc.width;
    if (canvas.height !== doc.height) canvas.height = doc.height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, doc.width, doc.height);

    const scratch = document.createElement('canvas');
    for (const layer of doc.layers) {
      if (!layer.visible) continue;
      const buf = ensureLayerBuffer(layer);
      if (scratch.width !== buf.width) scratch.width = buf.width;
      if (scratch.height !== buf.height) scratch.height = buf.height;
      const sctx = scratch.getContext('2d');
      if (!sctx) continue;
      const img = sctx.createImageData(buf.width, buf.height);
      img.data.set(buf.data);
      sctx.putImageData(img, 0, 0);

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity));
      ctx.globalCompositeOperation = blendModeToCompositeOp(layer.blendMode);
      ctx.drawImage(scratch, layer.x, layer.y);
      ctx.restore();
    }
  };

  const getCompositeData = (): Uint8ClampedArray | null => {
    const canvas = displayCanvasRef;
    const doc = photoDoc();
    if (!canvas || !doc) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    try {
      return ctx.getImageData(0, 0, doc.width, doc.height).data;
    } catch {
      return null;
    }
  };

  createEffect(() => {
    setCompositeRgbaProvider(getCompositeData);
    onCleanup(() => setCompositeRgbaProvider(null));
  });

  createEffect(() => {
    const doc = photoDoc();
    layerCanvasRevision();
    if (!doc) return;

    const activeIds = new Set(doc.layers.map((l) => l.id));
    if (floatingLayerId && !activeIds.has(floatingLayerId)) {
      clearFloatingState();
    }
    for (const id of layerBuffers.keys()) {
      if (!activeIds.has(id)) {
        layerBuffers.delete(id);
        loadedDataUrls.delete(id);
      }
    }

    for (const layer of doc.layers) {
      ensureLayerBuffer(layer);
      const url = layer.dataUrl;
      if (url && loadedDataUrls.get(layer.id) !== url) {
        loadedDataUrls.set(layer.id, url);
        const img = new Image();
        img.onload = () => {
          const buf = ensureLayerBuffer(layer);
          const off = document.createElement('canvas');
          off.width = buf.width;
          off.height = buf.height;
          const octx = off.getContext('2d');
          if (!octx) return;
          octx.clearRect(0, 0, buf.width, buf.height);
          octx.drawImage(img, 0, 0, buf.width, buf.height);
          const pixels = octx.getImageData(0, 0, buf.width, buf.height).data;
          buf.data.set(pixels);
          renderComposite();
        };
        img.src = url;
      }
    }

    renderComposite();
  });

  const commitLayerBuffer = (
    layer: PhotoLayer,
    label: string,
    buf: { data: Uint8ClampedArray; width: number; height: number },
  ) => {
    pushHistory(label);
    const dataUrl = bufferToDataUrl(buf);
    if (dataUrl) {
      loadedDataUrls.set(layer.id, dataUrl);
      updateLayerProps(layer.id, {
        width: buf.width,
        height: buf.height,
        dataUrl,
      });
    } else {
      updateLayerProps(layer.id, { width: buf.width, height: buf.height });
    }
    renderComposite();
  };

  const commitActiveBuffer = (
    label: string,
    buf: { data: Uint8ClampedArray; width: number; height: number },
  ) => {
    const layer = activeLayer();
    if (!layer) return;
    commitLayerBuffer(layer, label, buf);
  };

  const findLayerById = (id: string | null): PhotoLayer | null => {
    if (!id) return null;
    const doc = photoDoc();
    if (!doc) return null;
    return doc.layers.find((item) => item.id === id) ?? null;
  };

  const isPointInSelection = (pt: { x: number; y: number }, sel: SelectionRect | null): boolean => {
    if (!sel) return false;
    return pt.x >= sel.x && pt.x < sel.x + sel.width && pt.y >= sel.y && pt.y < sel.y + sel.height;
  };

  const clientDeltaToCanvas = (dxClient: number, dyClient: number): { dx: number; dy: number } => {
    const canvas = displayCanvasRef;
    const doc = photoDoc();
    if (!canvas || !doc) return { dx: 0, dy: 0 };
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      const z = Math.max(0.01, zoom());
      return { dx: Math.round(dxClient / z), dy: Math.round(dyClient / z) };
    }
    return {
      dx: Math.round((dxClient / rect.width) * doc.width),
      dy: Math.round((dyClient / rect.height) * doc.height),
    };
  };

  const commitFloatingSelection = (label = 'Move Selection') => {
    if (!floatingPixels || !floatingBaseData) return;
    const targetLayer = findLayerById(floatingLayerId) ?? activeLayer();
    if (!targetLayer || targetLayer.locked) {
      clearFloatingState();
      return;
    }
    const buf = ensureLayerBuffer(targetLayer);
    const sel =
      targetLayer.id === activeLayer()?.id && selection()
        ? selection()!
        : floatingOrigin
          ? {
              x: floatingOrigin.x,
              y: floatingOrigin.y,
              width: floatingPixels.width,
              height: floatingPixels.height,
            }
          : null;
    if (!sel) {
      buf.data = new Uint8ClampedArray(floatingBaseData);
      clearFloatingState();
      renderComposite();
      return;
    }
    buf.data = blitRectIntoBuffer(
      floatingBaseData,
      buf.width,
      buf.height,
      floatingPixels.data,
      floatingPixels.width,
      floatingPixels.height,
      sel.x,
      sel.y,
    );
    clearFloatingState();
    commitLayerBuffer(targetLayer, label, buf);
  };

  const liftSelectionIntoFloating = (
    layer: PhotoLayer,
    buf: { data: Uint8ClampedArray; width: number; height: number },
    sel: SelectionRect,
  ): boolean => {
    if (floatingPixels && floatingBaseData && floatingLayerId === layer.id) {
      return true;
    }
    if (floatingPixels && floatingLayerId !== layer.id) {
      commitFloatingSelection('Move Selection');
    }
    const extracted = extractRectFromBuffer(buf.data, buf.width, buf.height, sel);
    if (extracted.width <= 0 || extracted.height <= 0) return false;
    const cleared = clearRectInBuffer(buf.data, buf.width, buf.height, sel);
    const originX = Math.max(0, Math.floor(sel.x));
    const originY = Math.max(0, Math.floor(sel.y));
    floatingPixels = extracted;
    floatingBaseData = cleared.data;
    floatingOrigin = { x: originX, y: originY };
    floatingStartRect = {
      x: originX,
      y: originY,
      width: extracted.width,
      height: extracted.height,
    };
    floatingLayerId = layer.id;
    floatingIsPasted = false;
    return true;
  };

  const handleDeleteSelection = () => {
    const sel = selection();
    if (!sel) return;
    const layer = activeLayer();
    if (!layer || layer.locked) return;
    const buf = ensureLayerBuffer(layer);
    if (floatingPixels && floatingBaseData && floatingLayerId === layer.id) {
      buf.data = new Uint8ClampedArray(floatingBaseData);
      clearFloatingState();
    } else {
      if (floatingPixels) {
        commitFloatingSelection('Move Selection');
      }
      const cleared = clearRectInBuffer(buf.data, buf.width, buf.height, sel);
      buf.data = cleared.data;
    }
    setSelection(null);
    setSelectedPixelsCount(0);
    commitActiveBuffer('Delete Selection', buf);
  };

  const handleCopySelection = () => {
    const sel = selection();
    if (!sel) return;
    const layer = activeLayer();
    if (!layer) return;
    const buf = ensureLayerBuffer(layer);
    const copied =
      floatingPixels && floatingLayerId === layer.id
        ? {
            data: new Uint8ClampedArray(floatingPixels.data),
            width: floatingPixels.width,
            height: floatingPixels.height,
          }
        : extractRectFromBuffer(buf.data, buf.width, buf.height, sel);
    if (copied.width <= 0 || copied.height <= 0) return;
    internalClipboard = copied;

    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof ClipboardItem !== 'undefined' &&
      !navigator.userAgent.includes('jsdom')
    ) {
      const c = document.createElement('canvas');
      c.width = copied.width;
      c.height = copied.height;
      const ctx = c.getContext('2d');
      if (ctx) {
        const img = ctx.createImageData(copied.width, copied.height);
        img.data.set(copied.data);
        ctx.putImageData(img, 0, 0);
        c.toBlob((blob) => {
          if (!blob) return;
          void navigator.clipboard
            .write([new ClipboardItem({ 'image/png': blob })])
            .catch(() => {});
        }, 'image/png');
      }
    }
  };

  const handleCutSelection = () => {
    if (!selection()) return;
    handleCopySelection();
    handleDeleteSelection();
  };

  const handlePasteInternalSelection = (): boolean => {
    if (!internalClipboard) return false;
    const layer = activeLayer();
    if (!layer || layer.locked) return false;
    if (floatingPixels) {
      commitFloatingSelection('Move Selection');
    }
    const buf = ensureLayerBuffer(layer);
    const px =
      buf.width > internalClipboard.width + 16
        ? 16
        : Math.max(0, Math.floor((buf.width - internalClipboard.width) / 2));
    const py =
      buf.height > internalClipboard.height + 16
        ? 16
        : Math.max(0, Math.floor((buf.height - internalClipboard.height) / 2));

    floatingBaseData = new Uint8ClampedArray(buf.data);
    floatingPixels = {
      data: new Uint8ClampedArray(internalClipboard.data),
      width: internalClipboard.width,
      height: internalClipboard.height,
    };
    floatingOrigin = { x: px, y: py };
    floatingStartRect = null;
    floatingLayerId = layer.id;
    floatingIsPasted = true;

    setSelection({
      x: px,
      y: py,
      width: internalClipboard.width,
      height: internalClipboard.height,
    });
    buf.data = blitRectIntoBuffer(
      floatingBaseData,
      buf.width,
      buf.height,
      floatingPixels.data,
      floatingPixels.width,
      floatingPixels.height,
      px,
      py,
    );
    renderComposite();
    return true;
  };

  const nudgeSelection = (dx: number, dy: number) => {
    const sel = selection();
    if (!sel) return;
    const layer = activeLayer();
    if (!layer || layer.locked) return;
    const buf = ensureLayerBuffer(layer);
    if (!liftSelectionIntoFloating(layer, buf, sel) || !floatingPixels || !floatingBaseData || !floatingOrigin) {
      return;
    }
    const nextX = floatingOrigin.x + dx;
    const nextY = floatingOrigin.y + dy;
    floatingOrigin = { x: nextX, y: nextY };
    setSelection({
      x: nextX,
      y: nextY,
      width: floatingPixels.width,
      height: floatingPixels.height,
    });
    buf.data = blitRectIntoBuffer(
      floatingBaseData,
      buf.width,
      buf.height,
      floatingPixels.data,
      floatingPixels.width,
      floatingPixels.height,
      nextX,
      nextY,
    );
    renderComposite();
  };

  const switchTool = (tool: PhotoTool) => {
    commitFloatingSelection('Move Selection');
    if (tool !== 'text') {
      setTextDraft(null);
    }
    setActiveTool(tool);
  };

  const cancelFloatingText = () => {
    setTextDraft(null);
    viewportRef?.focus({ preventScroll: true });
  };

  const commitFloatingText = () => {
    const draft = textDraft();
    const doc = photoDoc();
    if (!draft || !doc) {
      setTextDraft(null);
      return;
    }
    const text = draft.value.trim();
    if (!text) {
      setTextDraft(null);
      return;
    }
    const rasterized = rasterizeTextToBuffer(doc.width, doc.height, text, draft.x, draft.y, {
      fontSize: textSize(),
      fontFamily: textFont(),
      color: fgColor(),
      bold: textBold(),
    });

    const layerId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `layer-${crypto.randomUUID()}`
        : `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const buf = { data: rasterized, width: doc.width, height: doc.height };
    const dataUrl = bufferToDataUrl(buf);

    pushHistory('Add Text');
    layerBuffers.set(layerId, buf);
    if (dataUrl) {
      loadedDataUrls.set(layerId, dataUrl);
    }

    const snippet = text.length > 20 ? `${text.slice(0, 20)}…` : text;
    const newLayer: PhotoLayer = {
      id: layerId,
      name: `Text: ${snippet}`,
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: doc.width,
      height: doc.height,
      dataUrl,
    };

    const activeIdx = doc.activeLayerId
      ? doc.layers.findIndex((item) => item.id === doc.activeLayerId)
      : -1;
    const insertIdx = activeIdx >= 0 ? activeIdx + 1 : doc.layers.length;
    const nextLayers = [...doc.layers];
    nextLayers.splice(insertIdx, 0, newLayer);

    setTextDraft(null);
    setPhotoDoc({
      ...doc,
      layers: nextLayers,
      activeLayerId: newLayer.id,
      dirty: true,
      updatedAt: new Date().toISOString(),
    });
    renderComposite();
    viewportRef?.focus({ preventScroll: true });
  };

  const handleApplyCrop = () => {
    const doc = photoDoc();
    const sel = selection();
    if (!doc || !sel) return;
    commitFloatingSelection('Move Selection');

    const clampedX = Math.max(0, Math.min(doc.width - 1, Math.floor(sel.x)));
    const clampedY = Math.max(0, Math.min(doc.height - 1, Math.floor(sel.y)));
    const clampedW = Math.max(1, Math.min(doc.width - clampedX, Math.round(sel.width)));
    const clampedH = Math.max(1, Math.min(doc.height - clampedY, Math.round(sel.height)));
    const rect = { x: clampedX, y: clampedY, width: clampedW, height: clampedH };

    pushHistory('Crop Canvas');

    const nextLayers: PhotoLayer[] = doc.layers.map((layer) => {
      const buf = ensureLayerBuffer(layer);
      let sourceData = buf.data;
      let sourceW = buf.width;
      let sourceH = buf.height;

      if (layer.x !== 0 || layer.y !== 0 || buf.width !== doc.width || buf.height !== doc.height) {
        const aligned = new Uint8ClampedArray(doc.width * doc.height * 4);
        sourceData = blitRectIntoBuffer(
          aligned,
          doc.width,
          doc.height,
          buf.data,
          buf.width,
          buf.height,
          layer.x,
          layer.y,
        );
        sourceW = doc.width;
        sourceH = doc.height;
      }

      const cropped = cropBufferToRect(sourceData, sourceW, sourceH, rect);
      layerBuffers.set(layer.id, cropped);
      const dataUrl = bufferToDataUrl(cropped);
      if (dataUrl) {
        loadedDataUrls.set(layer.id, dataUrl);
      } else {
        loadedDataUrls.delete(layer.id);
      }
      return {
        ...layer,
        x: 0,
        y: 0,
        width: cropped.width,
        height: cropped.height,
        dataUrl,
      };
    });

    setSelection(null);
    setSelectedPixelsCount(0);
    setPhotoDoc({
      ...doc,
      width: rect.width,
      height: rect.height,
      layers: nextLayers,
      dirty: true,
      updatedAt: new Date().toISOString(),
    });
    renderComposite();
  };

  const handleUndo = () => {
    if (textDraft()) {
      cancelFloatingText();
      return;
    }
    if (floatingPixels && floatingBaseData) {
      const targetLayer = findLayerById(floatingLayerId) ?? activeLayer();
      if (targetLayer) {
        const buf = ensureLayerBuffer(targetLayer);
        if (floatingStartRect) {
          buf.data = blitRectIntoBuffer(
            floatingBaseData,
            buf.width,
            buf.height,
            floatingPixels.data,
            floatingPixels.width,
            floatingPixels.height,
            floatingStartRect.x,
            floatingStartRect.y,
          );
          setSelection({ ...floatingStartRect });
        } else {
          buf.data = new Uint8ClampedArray(floatingBaseData);
          setSelection(null);
        }
      }
      clearFloatingState();
      renderComposite();
      return;
    }
    undo();
  };

  const handleRedo = () => {
    if (floatingPixels) {
      commitFloatingSelection('Move Selection');
    }
    redo();
  };

  const clientToCanvas = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const canvas = displayCanvasRef;
    const doc = photoDoc();
    if (!canvas || !doc) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.floor(((clientX - rect.left) / rect.width) * doc.width);
    const y = Math.floor(((clientY - rect.top) / rect.height) * doc.height);
    return {
      x: Math.max(0, Math.min(doc.width - 1, x)),
      y: Math.max(0, Math.min(doc.height - 1, y)),
    };
  };

  const stampStrokeSegment = (
    buf: { data: Uint8ClampedArray; width: number; height: number },
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ) => {
    const isEraser = activeTool() === 'eraser';
    const radius = Math.max(0.5, brushSize() / 2);
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const step = Math.max(1, radius * 0.35);
    const steps = Math.max(1, Math.ceil(dist / step));
    const [r, g, b] = hexToRgba(fgColor());
    const alpha = Math.round(brushOpacity() * 255);

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      if (isEraser) {
        const minX = Math.max(0, Math.floor(cx - radius));
        const maxX = Math.min(buf.width - 1, Math.ceil(cx + radius));
        const minY = Math.max(0, Math.floor(cy - radius));
        const maxY = Math.min(buf.height - 1, Math.ceil(cy + radius));
        for (let py = minY; py <= maxY; py++) {
          for (let px = minX; px <= maxX; px++) {
            const d = Math.hypot(px - cx, py - cy);
            if (d > radius) continue;
            const idx = (py * buf.width + px) * 4 + 3;
            const inner = radius * brushHardness();
            const factor =
              d > inner && radius > inner ? 1 - (d - inner) / (radius - inner) : 1;
            const eraseAlpha = Math.round(buf.data[idx] * (1 - brushOpacity() * factor));
            buf.data[idx] = Math.max(0, eraseAlpha);
          }
        }
      } else {
        paintBrushDab(buf.data, buf.width, buf.height, cx, cy, radius, brushHardness(), [
          r,
          g,
          b,
          alpha,
        ]);
      }
    }
  };

  const handlePointerDown = (e: PointerEvent) => {
    const doc = photoDoc();
    if (!doc) return;

    if (activeTool() !== 'text') {
      viewportRef?.focus({ preventScroll: true });
    }

    if (e.button === 1 || spacePressed()) {
      isPanning = true;
      panStartX = e.clientX;
      panStartY = e.clientY;
      panOriginX = pan().x;
      panOriginY = pan().y;
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      return;
    }

    const pt = clientToCanvas(e.clientX, e.clientY);
    if (!pt) return;
    setCursorPos(pt);

    const tool = activeTool();
    if (tool === 'eyedropper') {
      const composite = getCompositeData();
      if (composite) {
        const idx = (pt.y * doc.width + pt.x) * 4;
        setFgColor(rgbaToHex(composite[idx], composite[idx + 1], composite[idx + 2]));
      }
      return;
    }

    if (tool === 'text') {
      e.preventDefault();
      commitFloatingSelection('Move Selection');
      if (textDraft()?.value.trim()) {
        commitFloatingText();
      }
      setTextDraft({ x: pt.x, y: pt.y, value: '' });
      queueMicrotask(() => floatingTextInputRef?.focus());
      return;
    }

    if (tool === 'crop') {
      commitFloatingSelection('Move Selection');
      isPointerDown = true;
      lastPt = pt;
      dragStartPt = pt;
      setSelection({ x: pt.x, y: pt.y, width: 1, height: 1 });
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      return;
    }

    const layer = activeLayer();
    if (!layer || layer.locked) return;
    const buf = ensureLayerBuffer(layer);
    const sel = selection();

    if ((tool === 'move' || tool === 'marquee') && sel && isPointInSelection(pt, sel)) {
      if (liftSelectionIntoFloating(layer, buf, sel) && floatingOrigin) {
        isMovingSelection = true;
        moveSelectionMoved = false;
        panStartX = e.clientX;
        panStartY = e.clientY;
        moveStartSelPos = { x: floatingOrigin.x, y: floatingOrigin.y };
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      }
      return;
    }

    if (tool === 'move') {
      if (floatingPixels) {
        commitFloatingSelection('Move Selection');
      }
      isMovingLayer = true;
      moveLayerMoved = false;
      moveLayerId = layer.id;
      moveStartLayerPos = { x: layer.x, y: layer.y };
      panStartX = e.clientX;
      panStartY = e.clientY;
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      return;
    }

    if (floatingPixels) {
      commitFloatingSelection('Move Selection');
    }

    if (tool === 'fill') {
      const [r, g, b] = hexToRgba(fgColor());
      const res = floodFillBuffer(
        buf.data,
        buf.width,
        buf.height,
        pt.x,
        pt.y,
        [r, g, b, Math.round(brushOpacity() * 255)],
        bgParams().tolerance,
        bgParams().contiguous,
      );
      if (res.filled > 0) {
        buf.data = res.data;
        commitActiveBuffer('Flood Fill', buf);
      }
      return;
    }

    if (tool === 'wand') {
      const idx = (pt.y * buf.width + pt.x) * 4;
      const sampledHex = rgbaToHex(buf.data[idx], buf.data[idx + 1], buf.data[idx + 2]);
      setBgParams((prev) => ({ ...prev, targetColor: sampledHex }));
      const res = magicWandClearBuffer(buf.data, buf.width, buf.height, pt.x, pt.y, {
        ...bgParams(),
        targetColor: undefined,
      });
      buf.data = res.data;
      setSelectedPixelsCount(res.selectedPixels);
      commitActiveBuffer('Magic Wand Clear', buf);
      return;
    }

    if (tool === 'colorkey') {
      const idx = (pt.y * buf.width + pt.x) * 4;
      const targetRgb: [number, number, number] = [
        buf.data[idx],
        buf.data[idx + 1],
        buf.data[idx + 2],
      ];
      setBgParams((prev) => ({ ...prev, targetColor: rgbaToHex(...targetRgb) }));
      const res = colorKeyEraseBuffer(
        buf.data,
        buf.width,
        buf.height,
        targetRgb,
        bgParams().tolerance,
        bgParams().feather,
      );
      buf.data = res.data;
      setSelectedPixelsCount(res.erasedPixels);
      commitActiveBuffer('Color-Key Erase', buf);
      return;
    }

    isPointerDown = true;
    lastPt = pt;
    dragStartPt = pt;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);

    if (tool === 'brush' || tool === 'eraser') {
      stampStrokeSegment(buf, pt.x, pt.y, pt.x, pt.y);
      renderComposite();
    } else if (tool === 'shape') {
      shapePreviewSnapshot = new Uint8ClampedArray(buf.data);
    } else if (tool === 'marquee' || tool === 'crop') {
      setSelection({ x: pt.x, y: pt.y, width: 1, height: 1 });
    }
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (isPanning) {
      setPan({
        x: panOriginX + (e.clientX - panStartX),
        y: panOriginY + (e.clientY - panStartY),
      });
      return;
    }

    const pt = clientToCanvas(e.clientX, e.clientY);
    if (pt) setCursorPos(pt);

    if (isMovingSelection && moveStartSelPos && floatingPixels && floatingBaseData) {
      const { dx, dy } = clientDeltaToCanvas(e.clientX - panStartX, e.clientY - panStartY);
      if (dx !== 0 || dy !== 0) {
        moveSelectionMoved = true;
      }
      const nextX = moveStartSelPos.x + dx;
      const nextY = moveStartSelPos.y + dy;
      floatingOrigin = { x: nextX, y: nextY };
      setSelection({
        x: nextX,
        y: nextY,
        width: floatingPixels.width,
        height: floatingPixels.height,
      });
      const layer = findLayerById(floatingLayerId) ?? activeLayer();
      if (layer && !layer.locked) {
        const buf = ensureLayerBuffer(layer);
        buf.data = blitRectIntoBuffer(
          floatingBaseData,
          buf.width,
          buf.height,
          floatingPixels.data,
          floatingPixels.width,
          floatingPixels.height,
          nextX,
          nextY,
        );
        renderComposite();
      }
      return;
    }

    if (isMovingLayer && moveStartLayerPos && moveLayerId) {
      const { dx, dy } = clientDeltaToCanvas(e.clientX - panStartX, e.clientY - panStartY);
      if (!moveLayerMoved && (dx !== 0 || dy !== 0)) {
        moveLayerMoved = true;
        pushHistory('Move Layer');
      }
      if (moveLayerMoved) {
        updateLayerProps(moveLayerId, {
          x: moveStartLayerPos.x + dx,
          y: moveStartLayerPos.y + dy,
        });
      }
      return;
    }

    if (!isPointerDown || !pt) return;

    const tool = activeTool();
    if (tool === 'crop' && dragStartPt) {
      const x = Math.min(dragStartPt.x, pt.x);
      const y = Math.min(dragStartPt.y, pt.y);
      const w = Math.max(1, Math.abs(pt.x - dragStartPt.x));
      const h = Math.max(1, Math.abs(pt.y - dragStartPt.y));
      setSelection({ x, y, width: w, height: h });
      return;
    }

    const layer = activeLayer();
    if (!layer || layer.locked) return;
    const buf = ensureLayerBuffer(layer);

    if ((tool === 'brush' || tool === 'eraser') && lastPt) {
      stampStrokeSegment(buf, lastPt.x, lastPt.y, pt.x, pt.y);
      lastPt = pt;
      renderComposite();
    } else if (tool === 'shape' && dragStartPt && shapePreviewSnapshot) {
      buf.data.set(shapePreviewSnapshot);
      const [r, g, b] = hexToRgba(fgColor());
      drawShapeOnBuffer(
        buf.data,
        buf.width,
        buf.height,
        shapeKind(),
        dragStartPt.x,
        dragStartPt.y,
        pt.x,
        pt.y,
        [r, g, b, Math.round(brushOpacity() * 255)],
        brushSize(),
      );
      renderComposite();
    } else if (tool === 'marquee' && dragStartPt) {
      const x = Math.min(dragStartPt.x, pt.x);
      const y = Math.min(dragStartPt.y, pt.y);
      const w = Math.max(1, Math.abs(pt.x - dragStartPt.x));
      const h = Math.max(1, Math.abs(pt.y - dragStartPt.y));
      setSelection({ x, y, width: w, height: h });
    }
  };

  const handlePointerUp = () => {
    if (isPanning) {
      isPanning = false;
      return;
    }
    if (isMovingSelection) {
      isMovingSelection = false;
      const sel = selection();
      if (sel) {
        floatingOrigin = { x: sel.x, y: sel.y };
      }
      if (moveSelectionMoved) {
        commitFloatingSelection('Move Selection');
      } else if (!floatingIsPasted && floatingPixels && floatingBaseData) {
        const targetLayer = findLayerById(floatingLayerId) ?? activeLayer();
        if (targetLayer && sel) {
          const buf = ensureLayerBuffer(targetLayer);
          buf.data = blitRectIntoBuffer(
            floatingBaseData,
            buf.width,
            buf.height,
            floatingPixels.data,
            floatingPixels.width,
            floatingPixels.height,
            sel.x,
            sel.y,
          );
        }
        clearFloatingState();
        renderComposite();
      }
      moveStartSelPos = null;
      moveSelectionMoved = false;
      return;
    }
    if (isMovingLayer) {
      isMovingLayer = false;
      moveStartLayerPos = null;
      moveLayerId = null;
      moveLayerMoved = false;
      return;
    }
    if (!isPointerDown) return;
    isPointerDown = false;

    const tool = activeTool();
    const layer = activeLayer();
    if (layer && !layer.locked) {
      const buf = ensureLayerBuffer(layer);
      if (tool === 'brush') {
        commitActiveBuffer('Brush Stroke', buf);
      } else if (tool === 'eraser') {
        commitActiveBuffer('Erase Stroke', buf);
      } else if (tool === 'shape') {
        shapePreviewSnapshot = null;
        commitActiveBuffer(`Shape (${shapeKind()})`, buf);
      }
    }

    lastPt = null;
    dragStartPt = null;
  };

  const handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    setZoom((prev) => clampZoom(prev + delta * (prev >= 2 ? 2 : 1)));
  };

  const handleRotate90 = () => {
    const doc = photoDoc();
    const layer = activeLayer();
    if (!doc || !layer || layer.locked) return;
    commitFloatingSelection('Move Selection');
    const buf = ensureLayerBuffer(layer);
    const rotated = rotate90CwBuffer(buf.data, buf.width, buf.height);
    layerBuffers.set(layer.id, rotated);
    pushHistory('Rotate 90°');
    const nextW = rotated.width;
    const nextH = rotated.height;
    const dataUrl = bufferToDataUrl(rotated);
    if (dataUrl) loadedDataUrls.set(layer.id, dataUrl);
    setPhotoDoc({
      ...doc,
      width: nextW,
      height: nextH,
      layers: doc.layers.map((item) =>
        item.id === layer.id ? { ...item, width: nextW, height: nextH, dataUrl } : item,
      ),
      dirty: true,
      updatedAt: new Date().toISOString(),
    });
    renderComposite();
  };

  const handleFlipH = () => {
    const layer = activeLayer();
    if (!layer || layer.locked) return;
    commitFloatingSelection('Move Selection');
    const buf = ensureLayerBuffer(layer);
    const flipped = flipHorizontalBuffer(buf.data, buf.width, buf.height);
    layerBuffers.set(layer.id, flipped);
    commitActiveBuffer('Flip Horizontal', flipped);
  };

  const handleFlipV = () => {
    const layer = activeLayer();
    if (!layer || layer.locked) return;
    commitFloatingSelection('Move Selection');
    const buf = ensureLayerBuffer(layer);
    const flipped = flipVerticalBuffer(buf.data, buf.width, buf.height);
    layerBuffers.set(layer.id, flipped);
    commitActiveBuffer('Flip Vertical', flipped);
  };

  const handleTrimBounds = () => {
    const doc = photoDoc();
    const layer = activeLayer();
    if (!doc || !layer || layer.locked) return;
    commitFloatingSelection('Move Selection');
    const buf = ensureLayerBuffer(layer);
    const bounds = computeTrimBounds(buf.data, buf.width, buf.height);
    if (bounds.isEmpty) return;

    const cropped = new Uint8ClampedArray(bounds.width * bounds.height * 4);
    for (let y = 0; y < bounds.height; y++) {
      for (let x = 0; x < bounds.width; x++) {
        const src = ((bounds.y + y) * buf.width + (bounds.x + x)) * 4;
        const dst = (y * bounds.width + x) * 4;
        cropped[dst] = buf.data[src];
        cropped[dst + 1] = buf.data[src + 1];
        cropped[dst + 2] = buf.data[src + 2];
        cropped[dst + 3] = buf.data[src + 3];
      }
    }

    const nextBuf = { data: cropped, width: bounds.width, height: bounds.height };
    layerBuffers.set(layer.id, nextBuf);
    pushHistory('Trim Transparent');
    const dataUrl = bufferToDataUrl(nextBuf);
    if (dataUrl) loadedDataUrls.set(layer.id, dataUrl);
    setPhotoDoc({
      ...doc,
      width: bounds.width,
      height: bounds.height,
      layers: doc.layers.map((item) =>
        item.id === layer.id
          ? { ...item, x: 0, y: 0, width: bounds.width, height: bounds.height, dataUrl }
          : item,
      ),
      dirty: true,
      updatedAt: new Date().toISOString(),
    });
    setSelection(null);
    renderComposite();
  };

  const handleClearSelection = () => {
    commitFloatingSelection('Move Selection');
    setSelection(null);
    setSelectedPixelsCount(0);
  };

  const handleClearBgKey = () => {
    setBgParams((prev) => ({ ...prev, targetColor: undefined }));
    setSelectedPixelsCount(0);
  };

  const handleApplyAdjustments = (adj: ColorAdjustments, blurRadius: number) => {
    const layer = activeLayer();
    if (!layer || layer.locked) return;
    const hasColorAdj =
      adj.brightness !== 0 ||
      adj.contrast !== 0 ||
      adj.saturation !== 0 ||
      adj.hueShift !== 0;
    const hasBlur = blurRadius > 0;
    if (!hasColorAdj && !hasBlur) return;

    commitFloatingSelection('Move Selection');
    const buf = ensureLayerBuffer(layer);
    let nextData = buf.data;
    if (hasColorAdj) {
      nextData = applyColorAdjustments(nextData, adj);
    }
    if (hasBlur) {
      nextData = applyBoxBlur(nextData, buf.width, buf.height, blurRadius);
    }
    buf.data = nextData;
    commitActiveBuffer(hasColorAdj ? 'Color Adjustments' : 'Blur', buf);
  };

  const handleApplyFilter = (filter: 'grayscale' | 'invert') => {
    const layer = activeLayer();
    if (!layer || layer.locked) return;
    commitFloatingSelection('Move Selection');
    const buf = ensureLayerBuffer(layer);
    buf.data =
      filter === 'grayscale' ? applyGrayscale(buf.data) : applyInvert(buf.data);
    commitActiveBuffer(filter === 'grayscale' ? 'Grayscale' : 'Invert', buf);
  };

  const handleReorderLayer = (layerId: string, direction: 'up' | 'down') => {
    const doc = photoDoc();
    if (!doc) return;
    const idx = doc.layers.findIndex((item) => item.id === layerId);
    if (idx < 0) return;
    const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
    if (targetIdx < 0 || targetIdx >= doc.layers.length) return;
    commitFloatingSelection('Move Selection');
    reorderLayers(idx, targetIdx);
  };

  const handleResizeImage = (
    newW: number,
    newH: number,
    mode: 'nearest' | 'bilinear' = 'bilinear',
  ) => {
    const doc = photoDoc();
    if (!doc || !Number.isFinite(newW) || !Number.isFinite(newH)) return;
    const targetW = Math.max(1, Math.min(8192, Math.round(newW)));
    const targetH = Math.max(1, Math.min(8192, Math.round(newH)));
    if (targetW === doc.width && targetH === doc.height) return;

    commitFloatingSelection('Move Selection');
    pushHistory('Resize Image');

    const nextLayers: PhotoLayer[] = doc.layers.map((layer) => {
      const buf = ensureLayerBuffer(layer);
      let sourceData = buf.data;
      let sourceW = buf.width;
      let sourceH = buf.height;

      if (layer.x !== 0 || layer.y !== 0 || buf.width !== doc.width || buf.height !== doc.height) {
        const aligned = new Uint8ClampedArray(doc.width * doc.height * 4);
        sourceData = blitRectIntoBuffer(
          aligned,
          doc.width,
          doc.height,
          buf.data,
          buf.width,
          buf.height,
          layer.x,
          layer.y,
        );
        sourceW = doc.width;
        sourceH = doc.height;
      }

      const resizedData = resizeBuffer(sourceData, sourceW, sourceH, targetW, targetH, mode);
      const resizedBuf = { data: resizedData, width: targetW, height: targetH };
      layerBuffers.set(layer.id, resizedBuf);
      const dataUrl = bufferToDataUrl(resizedBuf);
      if (dataUrl) {
        loadedDataUrls.set(layer.id, dataUrl);
      } else {
        loadedDataUrls.delete(layer.id);
      }
      return {
        ...layer,
        x: 0,
        y: 0,
        width: targetW,
        height: targetH,
        dataUrl,
      };
    });

    setSelection(null);
    setSelectedPixelsCount(0);
    setPhotoDoc({
      ...doc,
      width: targetW,
      height: targetH,
      layers: nextLayers,
      dirty: true,
      updatedAt: new Date().toISOString(),
    });
    renderComposite();
  };

  const handleSwapColors = () => {
    const prev = fgColor();
    setFgColor(bgColor());
    setBgColor(prev);
  };

  createEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const code = e.code;
      const key = e.key;
      const lower = key.toLowerCase();

      if (code === 'Space' || key === ' ') {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }

      if (key === 'Escape' || code === 'Escape') {
        e.preventDefault();
        handleClearSelection();
        return;
      }

      if ((key === 'Enter' || code === 'Enter') && activeTool() === 'crop' && selection()) {
        e.preventDefault();
        handleApplyCrop();
        return;
      }

      if ((key === 'Delete' || key === 'Backspace' || code === 'Delete' || code === 'Backspace') && selection()) {
        e.preventDefault();
        handleDeleteSelection();
        return;
      }

      if (
        selection() &&
        (key === 'ArrowUp' ||
          key === 'ArrowDown' ||
          key === 'ArrowLeft' ||
          key === 'ArrowRight' ||
          code === 'ArrowUp' ||
          code === 'ArrowDown' ||
          code === 'ArrowLeft' ||
          code === 'ArrowRight')
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        if (key === 'ArrowUp' || code === 'ArrowUp') nudgeSelection(0, -step);
        else if (key === 'ArrowDown' || code === 'ArrowDown') nudgeSelection(0, step);
        else if (key === 'ArrowLeft' || code === 'ArrowLeft') nudgeSelection(-step, 0);
        else if (key === 'ArrowRight' || code === 'ArrowRight') nudgeSelection(step, 0);
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        if ((code === 'KeyZ' || lower === 'z') && e.shiftKey) {
          e.preventDefault();
          handleRedo();
        } else if (code === 'KeyZ' || lower === 'z') {
          e.preventDefault();
          handleUndo();
        } else if (code === 'KeyY' || lower === 'y') {
          e.preventDefault();
          handleRedo();
        } else if (code === 'KeyA' || lower === 'a') {
          e.preventDefault();
          commitFloatingSelection('Move Selection');
          setSelection({ x: 0, y: 0, width: docWidth(), height: docHeight() });
        } else if (code === 'KeyD' || lower === 'd') {
          e.preventDefault();
          handleClearSelection();
        } else if ((code === 'KeyC' || lower === 'c') && selection()) {
          e.preventDefault();
          handleCopySelection();
        } else if ((code === 'KeyX' || lower === 'x') && selection()) {
          e.preventDefault();
          handleCutSelection();
        } else if ((code === 'KeyV' || lower === 'v') && internalClipboard) {
          e.preventDefault();
          handlePasteInternalSelection();
        } else if ((code === 'KeyG' || lower === 'g') && e.shiftKey) {
          e.preventDefault();
          setAiStudioOpen((prev) => !prev);
        } else if (code === 'KeyS' || lower === 's' || code === 'KeyE' || lower === 'e') {
          e.preventDefault();
          commitFloatingSelection('Move Selection');
          props.onOpenExport();
        }
        return;
      }

      if (e.altKey) return;

      const mappedTool = CODE_TO_TOOL[code] ?? SHORTCUT_TO_TOOL[lower];
      if (mappedTool) {
        e.preventDefault();
        switchTool(mappedTool);
        return;
      }

      if (code === 'BracketLeft' || key === '[') {
        e.preventDefault();
        setBrushSize((prev) => Math.max(1, prev - (e.shiftKey ? 10 : 2)));
      } else if (code === 'BracketRight' || key === ']') {
        e.preventDefault();
        setBrushSize((prev) => Math.min(128, prev + (e.shiftKey ? 10 : 2)));
      } else if (key === '+' || key === '=' || code === 'Equal' || code === 'NumpadAdd') {
        e.preventDefault();
        setZoom((prev) => clampZoom(prev + 0.25));
      } else if (key === '-' || code === 'Minus' || code === 'NumpadSubtract') {
        e.preventDefault();
        setZoom((prev) => clampZoom(prev - 0.25));
      } else if (key === '0' || code === 'Digit0' || code === 'Numpad0') {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === ' ') {
        setSpacePressed(false);
      }
    };

    const onBlur = () => {
      setSpacePressed(false);
      isPanning = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    onCleanup(() => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    });
  });

  const rulerStep = createMemo(() => {
    const z = zoom();
    if (z >= 4) return 16;
    if (z >= 2) return 32;
    if (z >= 0.75) return 64;
    return 128;
  });

  const xTicks = createMemo(() => {
    const count = Math.ceil(1600 / (rulerStep() * zoom()));
    return Array.from({ length: Math.min(count, 40) }, (_, i) => i * rulerStep());
  });

  const yTicks = createMemo(() => {
    const count = Math.ceil(1000 / (rulerStep() * zoom()));
    return Array.from({ length: Math.min(count, 32) }, (_, i) => i * rulerStep());
  });

  const stageWidth = createMemo(() => Math.round(docWidth() * zoom()));
  const stageHeight = createMemo(() => Math.round(docHeight() * zoom()));

  return (
    <div class="photo-shell" data-testid="photo-studio-workspace">
      <header class="photo-titlebar">
        <div class="photo-titlebar-group">
          <div class="photo-brand">
            <span class="photo-brand-mark" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <rect x="1.5" y="1.5" width="13" height="13" rx="2" stroke="#6366f1" stroke-width="1.5" />
                <rect x="4" y="4" width="4" height="4" fill="#e4e4e7" />
                <rect x="8" y="8" width="4" height="4" fill="#90909f" />
              </svg>
            </span>
          </div>

          <Show when={props.onBackToStart}>
            {(onBack) => (
              <button
                type="button"
                class="photo-btn photo-btn-sm"
                title="Back to Start"
                data-testid="photo-back-start"
                onClick={() => onBack()()}
              >
                <ArrowLeft size={12} />
                <span>Start</span>
              </button>
            )}
          </Show>

          <Show when={photoSettings().showDocTabs}>
            <div class="photo-doc-tab" data-testid="photo-doc-tab">
              <span class="photo-doc-tab-name">{photoDoc()?.name ?? 'Untitled'}</span>
              <Show when={photoDoc()?.dirty}>
                <span class="photo-doc-dirty" title="Unsaved changes">
                  *
                </span>
              </Show>
              <span class="photo-mono" style={{ color: 'var(--photo-muted)' }}>
                {docWidth()}x{docHeight()}
              </span>
            </div>
          </Show>
        </div>

        <div class="photo-titlebar-group">
          <button
            type="button"
            class="photo-btn photo-btn-icon"
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            disabled={!canUndo()}
            onClick={handleUndo}
          >
            <Undo2 size={13} />
          </button>
          <button
            type="button"
            class="photo-btn photo-btn-icon"
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            disabled={!canRedo()}
            onClick={handleRedo}
          >
            <Redo2 size={13} />
          </button>

          <span class="photo-divider-v" />

          <span class="photo-badge photo-mono">{Math.round(zoom() * 100)}%</span>

          <button
            type="button"
            class="photo-btn photo-btn-icon"
            data-testid="photo-settings-btn"
            title="Settings (Ctrl+,)"
            aria-label="Settings"
            onClick={() => setPhotoSettingsOpen(true)}
          >
            <Settings size={13} />
          </button>

          <button
            type="button"
            classList={{
              'photo-btn': true,
              'photo-btn-sm': true,
              'photo-btn-active': aiStudioOpen(),
            }}
            data-testid="photo-ai-studio-btn"
            title="AI Studio (Ctrl+Shift+G)"
            onClick={() => setAiStudioOpen((prev) => !prev)}
          >
            <Sparkles size={12} />
            <span>AI Studio</span>
          </button>

          <button
            type="button"
            class="photo-btn photo-btn-primary"
            data-testid="photo-export-btn"
            onClick={() => props.onOpenExport()}
          >
            <Download size={13} />
            <span>Export</span>
          </button>
        </div>
      </header>

      <ToolOptionsBar
        onRotate90={handleRotate90}
        onFlipH={handleFlipH}
        onFlipV={handleFlipV}
        onTrim={handleTrimBounds}
        onClearSelection={handleClearSelection}
        onDeleteSelection={handleDeleteSelection}
        textSize={textSize()}
        textFont={textFont()}
        textBold={textBold()}
        onTextSizeChange={setTextSize}
        onTextFontChange={setTextFont}
        onTextBoldToggle={() => setTextBold((prev) => !prev)}
        onApplyCrop={handleApplyCrop}
        onCancelCrop={handleClearSelection}
      />

      <div class="photo-studio-body">
        <nav class="photo-tool-rail" aria-label="Studio tools">
          <div class="photo-tool-list">
            <For each={TOOL_DEFS}>
              {(tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    type="button"
                    classList={{
                      'photo-tool-btn': true,
                      'is-active': activeTool() === tool.id,
                    }}
                    data-testid={`photo-tool-${tool.id}`}
                    title={`${tool.label} (${tool.shortcut})`}
                    aria-label={`${tool.label} (${tool.shortcut})`}
                    aria-pressed={activeTool() === tool.id}
                    onClick={() => switchTool(tool.id)}
                  >
                    <Icon size={15} />
                  </button>
                );
              }}
            </For>
          </div>

          <button
            type="button"
            class="photo-rail-swatches"
            title={`FG ${fgColor().toUpperCase()} / BG ${bgColor().toUpperCase()} (click to swap)`}
            onClick={handleSwapColors}
          >
            <span class="photo-rail-swatch-bg" style={{ 'background-color': bgColor() }} />
            <span class="photo-rail-swatch-fg" style={{ 'background-color': fgColor() }} />
          </button>
        </nav>

        <div
          class="photo-viewport-wrap"
          style={
            photoSettings().showRulers
              ? undefined
              : {
                  'grid-template-columns': 'minmax(0, 1fr)',
                  'grid-template-rows': 'minmax(0, 1fr)',
                }
          }
        >
          <Show when={photoSettings().showRulers}>
            <div class="photo-ruler-corner">px</div>

            <div class="photo-ruler-top" aria-hidden="true">
              <For each={xTicks()}>
                {(px) => (
                  <div
                    class="photo-ruler-tick-x is-major"
                    style={{ left: `${Math.round(px * zoom())}px` }}
                  >
                    <span class="photo-ruler-label-x">{px}</span>
                  </div>
                )}
              </For>
            </div>

            <div class="photo-ruler-left" aria-hidden="true">
              <For each={yTicks()}>
                {(px) => (
                  <div
                    class="photo-ruler-tick-y is-major"
                    style={{ top: `${Math.round(px * zoom())}px` }}
                  >
                    <span class="photo-ruler-label-y">{px}</span>
                  </div>
                )}
              </For>
            </div>
          </Show>

          <div
            ref={viewportRef}
            class="photo-viewport"
            data-testid="photo-viewport"
            tabIndex={-1}
            onWheel={handleWheel}
            style={{
              cursor: spacePressed() ? 'grab' : getCursorForTool(activeTool()),
            }}
          >
            <div
              class="photo-canvas-stage photo-checkerboard"
              style={{
                width: `${stageWidth()}px`,
                height: `${stageHeight()}px`,
                transform: `translate(${pan().x}px, ${pan().y}px)`,
              }}
            >
              <canvas
                ref={displayCanvasRef}
                width={docWidth()}
                height={docHeight()}
                classList={{
                  'photo-canvas': true,
                  'is-pixelated': zoom() >= 2 || pixelGrid(),
                }}
                data-testid="photo-canvas"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onPointerLeave={() => setCursorPos(null)}
              />

              <Show when={pixelGrid()}>
                <div
                  class="photo-pixel-grid-overlay"
                  style={{
                    'background-image':
                      'linear-gradient(to right, rgba(99, 102, 241, 0.24) 1px, transparent 1px), linear-gradient(to bottom, rgba(99, 102, 241, 0.24) 1px, transparent 1px)',
                    'background-size': `${Math.max(4, 16 * zoom())}px ${Math.max(4, 16 * zoom())}px`,
                  }}
                />
              </Show>

              <Show when={activeTool() !== 'crop' ? selection() : null}>
                {(sel) => (
                  <div
                    class="photo-selection-overlay"
                    style={{
                      left: `${sel().x * zoom()}px`,
                      top: `${sel().y * zoom()}px`,
                      width: `${sel().width * zoom()}px`,
                      height: `${sel().height * zoom()}px`,
                    }}
                  />
                )}
              </Show>

              <Show when={activeTool() === 'crop' ? selection() : null}>
                {(sel) => (
                  <div class="photo-crop-mask">
                    <div
                      class="photo-crop-overlay"
                      data-testid="photo-crop-overlay"
                      style={{
                        left: `${sel().x * zoom()}px`,
                        top: `${sel().y * zoom()}px`,
                        width: `${sel().width * zoom()}px`,
                        height: `${sel().height * zoom()}px`,
                      }}
                    />
                  </div>
                )}
              </Show>

              <Show when={textDraft()}>
                {(draft) => (
                  <input
                    ref={(el) => {
                      floatingTextInputRef = el;
                      queueMicrotask(() => el.focus());
                    }}
                    type="text"
                    class="photo-floating-text-input"
                    data-testid="photo-floating-text-input"
                    aria-label="Canvas text input"
                    placeholder="Type text..."
                    value={draft().value}
                    style={{
                      left: `${draft().x * zoom()}px`,
                      top: `${draft().y * zoom()}px`,
                      'font-size': `${Math.max(10, Math.round(textSize() * zoom()))}px`,
                      'font-family': textFont(),
                      'font-weight': textBold() ? '700' : '400',
                      color: fgColor(),
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onInput={(e) =>
                      setTextDraft((prev) =>
                        prev ? { ...prev, value: e.currentTarget.value } : null,
                      )
                    }
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.isComposing) return;
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        commitFloatingText();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelFloatingText();
                      }
                    }}
                  />
                )}
              </Show>
            </div>
          </div>
        </div>

        <Show when={aiStudioOpen()}>
          <AiGeneratorPanel
            canvasWidth={docWidth()}
            canvasHeight={docHeight()}
            onInsertLayer={(result, layerName) => {
              insertImageLayer(
                layerName,
                result.dataUrl,
                result.width,
                result.height,
                0,
                0,
                'AI Generate Layer',
              );
            }}
            onClose={() => setAiStudioOpen(false)}
          />
        </Show>

        <InspectorPanel
          onTrimBounds={handleTrimBounds}
          onClearBgKey={handleClearBgKey}
          onApplyAdjustments={handleApplyAdjustments}
          onApplyFilter={handleApplyFilter}
          onReorderLayer={handleReorderLayer}
          onResizeImage={handleResizeImage}
        />
      </div>

      <footer class="photo-statusbar" data-testid="photo-statusbar">
        <div class="photo-status-group">
          <span class="photo-status-val">
            {docWidth()} x {docHeight()} px
          </span>
          <span class="photo-status-sep">|</span>
          <span>RGBA 8-bit</span>
          <span class="photo-status-sep">|</span>
          <span>
            X: <span class="photo-status-val">{cursorPos()?.x ?? '--'}</span> Y:{' '}
            <span class="photo-status-val">{cursorPos()?.y ?? '--'}</span>
          </span>
          <Show when={selectedPixelsCount() > 0}>
            <span class="photo-status-sep">|</span>
            <span>
              Affected: <span class="photo-status-val">{selectedPixelsCount()} px</span>
            </span>
          </Show>
          <Show when={selection()}>
            {(sel) => (
              <>
                <span class="photo-status-sep">|</span>
                <span>
                  Sel:{' '}
                  <span class="photo-status-val">
                    {sel().width}x{sel().height}
                  </span>
                </span>
              </>
            )}
          </Show>
        </div>

        <div class="photo-status-group">
          <Show when={activeLayer()}>
            {(layer) => <span>{layer().name}</span>}
          </Show>
          <span class="photo-status-sep">|</span>
          <div class="photo-zoom-controls">
            <button
              type="button"
              class="photo-zoom-btn"
              title="Zoom out (-)"
              aria-label="Zoom out"
              onClick={() => setZoom((prev) => clampZoom(prev - 0.25))}
            >
              <ZoomOut size={12} />
            </button>
            <span class="photo-status-val">Zoom: {Math.round(zoom() * 100)}%</span>
            <button
              type="button"
              class="photo-zoom-btn"
              title="Zoom in (+)"
              aria-label="Zoom in"
              onClick={() => setZoom((prev) => clampZoom(prev + 0.25))}
            >
              <ZoomIn size={12} />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default StudioWorkspace;

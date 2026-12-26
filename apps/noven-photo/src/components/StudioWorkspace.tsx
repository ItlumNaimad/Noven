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
import Shapes from 'lucide-solid/icons/shapes';
import SquareDashed from 'lucide-solid/icons/square-dashed';
import TypeIcon from 'lucide-solid/icons/type';
import Undo2 from 'lucide-solid/icons/undo-2';
import Wand from 'lucide-solid/icons/wand';
import ZoomIn from 'lucide-solid/icons/zoom-in';
import ZoomOut from 'lucide-solid/icons/zoom-out';
import {
  blendModeToCompositeOp,
  computeTrimBounds,
  drawShapeOnBuffer,
  flipHorizontalBuffer,
  flipVerticalBuffer,
  floodFillBuffer,
  hexToRgba,
  magicWandClearBuffer,
  paintBrushDab,
  rgbaToHex,
  rotate90CwBuffer,
  colorKeyEraseBuffer,
} from '../engine/canvasEngine';
import {
  activeLayer,
  activeTool,
  bgColor,
  bgParams,
  brushHardness,
  brushOpacity,
  brushSize,
  canRedo,
  canUndo,
  fgColor,
  layerCanvasRevision,
  pan,
  photoDoc,
  pixelGrid,
  pushHistory,
  redo,
  selectedPixelsCount,
  selection,
  setActiveTool,
  setBgColor,
  setBgParams,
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
import type { PhotoLayer, PhotoTool } from '../types/photo';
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

  const [cursorPos, setCursorPos] = createSignal<{ x: number; y: number } | null>(null);
  const [spacePressed, setSpacePressed] = createSignal(false);

  const layerBuffers = new Map<string, { data: Uint8ClampedArray; width: number; height: number }>();
  const loadedDataUrls = new Map<string, string>();

  let isPointerDown = false;
  let isPanning = false;
  let panStartX = 0;
  let panStartY = 0;
  let panOriginX = 0;
  let panOriginY = 0;
  let lastPt: { x: number; y: number } | null = null;
  let dragStartPt: { x: number; y: number } | null = null;
  let shapePreviewSnapshot: Uint8ClampedArray | null = null;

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

  const commitActiveBuffer = (label: string, buf: { data: Uint8ClampedArray; width: number; height: number }) => {
    const layer = activeLayer();
    if (!layer) return;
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

    if (e.button === 1 || spacePressed() || activeTool() === 'move') {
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

    const layer = activeLayer();
    if (!layer || layer.locked) return;
    const buf = ensureLayerBuffer(layer);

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
    if (!isPointerDown || !pt) return;

    const tool = activeTool();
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
    } else if ((tool === 'marquee' || tool === 'crop') && dragStartPt) {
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
    const buf = ensureLayerBuffer(layer);
    const flipped = flipHorizontalBuffer(buf.data, buf.width, buf.height);
    layerBuffers.set(layer.id, flipped);
    commitActiveBuffer('Flip Horizontal', flipped);
  };

  const handleFlipV = () => {
    const layer = activeLayer();
    if (!layer || layer.locked) return;
    const buf = ensureLayerBuffer(layer);
    const flipped = flipVerticalBuffer(buf.data, buf.width, buf.height);
    layerBuffers.set(layer.id, flipped);
    commitActiveBuffer('Flip Vertical', flipped);
  };

  const handleTrimBounds = () => {
    const doc = photoDoc();
    const layer = activeLayer();
    if (!doc || !layer || layer.locked) return;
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
    setSelection(null);
    setSelectedPixelsCount(0);
  };

  const handleClearBgKey = () => {
    setBgParams((prev) => ({ ...prev, targetColor: undefined }));
    setSelectedPixelsCount(0);
  };

  const handleSwapColors = () => {
    const prev = fgColor();
    setFgColor(bgColor());
    setBgColor(prev);
  };

  createEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      if (e.code === 'Space') {
        setSpacePressed(true);
        return;
      }

      if (e.key === 'Escape') {
        handleClearSelection();
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 'z' && e.shiftKey) {
          e.preventDefault();
          redo();
        } else if (key === 'z') {
          e.preventDefault();
          undo();
        } else if (key === 'y') {
          e.preventDefault();
          redo();
        } else if (key === 'e') {
          e.preventDefault();
          props.onOpenExport();
        }
        return;
      }

      const lower = e.key.toLowerCase();
      if (SHORTCUT_TO_TOOL[lower]) {
        e.preventDefault();
        setActiveTool(SHORTCUT_TO_TOOL[lower]);
        return;
      }

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((prev) => clampZoom(prev + 0.25));
      } else if (e.key === '-') {
        e.preventDefault();
        setZoom((prev) => clampZoom(prev - 0.25));
      } else if (e.key === '0') {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    onCleanup(() => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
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
        </div>

        <div class="photo-titlebar-group">
          <button
            type="button"
            class="photo-btn photo-btn-icon"
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            disabled={!canUndo()}
            onClick={() => undo()}
          >
            <Undo2 size={13} />
          </button>
          <button
            type="button"
            class="photo-btn photo-btn-icon"
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            disabled={!canRedo()}
            onClick={() => redo()}
          >
            <Redo2 size={13} />
          </button>

          <span class="photo-divider-v" />

          <span class="photo-badge photo-mono">{Math.round(zoom() * 100)}%</span>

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
                    onClick={() => setActiveTool(tool.id)}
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

        <div class="photo-viewport-wrap">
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

          <div
            ref={viewportRef}
            class="photo-viewport"
            data-testid="photo-viewport"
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

              <Show when={selection()}>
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
            </div>
          </div>
        </div>

        <InspectorPanel
          onTrimBounds={handleTrimBounds}
          onClearBgKey={handleClearBgKey}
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

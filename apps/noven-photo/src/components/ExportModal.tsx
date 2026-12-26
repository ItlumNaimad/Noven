import {
  type Component,
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from 'solid-js';
import Check from 'lucide-solid/icons/check';
import Copy from 'lucide-solid/icons/copy';
import Download from 'lucide-solid/icons/download';
import FolderOpen from 'lucide-solid/icons/folder-open';
import ImageIcon from 'lucide-solid/icons/image';
import LoaderCircle from 'lucide-solid/icons/loader-circle';
import Lock from 'lucide-solid/icons/lock';
import LockOpen from 'lucide-solid/icons/lock-open';
import X from 'lucide-solid/icons/x';
import {
  exportImageFile,
  pickSaveFile,
  recordRecentFile,
  saveNvPhoto,
} from '../services/photoApi';
import type {
  ExportFormat,
  ExportOptions,
  NvPhotoManifest,
  PhotoDocument,
  ResamplingMode,
  TrimBounds,
} from '../types/photo';

export interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  document: PhotoDocument | null;
  previewDataUrl?: string;
  trimmedBounds?: TrimBounds;
  onExportComplete?: (path: string) => void;
}

interface FormatTab {
  id: ExportFormat;
  label: string;
  shortLabel: string;
  ext: string;
  supportsAlpha: boolean;
  supportsQuality: boolean;
}

const FORMAT_TABS: readonly FormatTab[] = [
  { id: 'png', label: 'PNG RGBA', shortLabel: 'PNG', ext: 'png', supportsAlpha: true, supportsQuality: false },
  { id: 'webp', label: 'WebP', shortLabel: 'WEBP', ext: 'webp', supportsAlpha: true, supportsQuality: true },
  { id: 'jpg', label: 'JPG', shortLabel: 'JPG', ext: 'jpg', supportsAlpha: false, supportsQuality: true },
  { id: 'ico', label: 'ICO', shortLabel: 'ICO', ext: 'ico', supportsAlpha: true, supportsQuality: false },
  { id: 'nvphoto', label: '.nvphoto', shortLabel: 'NVPHOTO', ext: 'nvphoto', supportsAlpha: true, supportsQuality: false },
];

const QUICK_SCALES = [
  { label: '0.5x', factor: 0.5 },
  { label: '1x', factor: 1 },
  { label: '2x', factor: 2 },
] as const;

const ICO_DEFAULT_SIZES = [16, 32, 48, 64, 128, 256];

const STUDIO = {
  backdrop: 'rgba(11, 11, 14, 0.84)',
  surface: '#16161a',
  panel: '#141418',
  control: '#1c1c22',
  border: '#292933',
  accent: '#6366f1',
  accentHover: '#818cf8',
  accentSubtle: 'rgba(99, 102, 241, 0.14)',
  text: '#e4e4e7',
  textSecondary: '#b4b4c0',
  textMuted: '#71717a',
  error: '#ef4444',
  errorBg: 'rgba(239, 68, 68, 0.12)',
  success: '#22c55e',
  fontUi: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  fontMono: '"JetBrains Mono", "Fira Code", ui-monospace, monospace',
} as const;

/**
 * Estimates exported asset size in kilobytes for live feedback in the export modal.
 */
export function estimateExportSizeKb(
  width: number,
  height: number,
  format: ExportFormat,
  quality = 90,
): number {
  const safeW = Number.isFinite(width) ? Math.max(0, Math.round(width)) : 0;
  const safeH = Number.isFinite(height) ? Math.max(0, Math.round(height)) : 0;
  const pixels = safeW * safeH;
  if (pixels <= 0) {
    return 0;
  }

  const clampedQuality = Number.isFinite(quality)
    ? Math.min(100, Math.max(1, quality))
    : 90;
  const q = clampedQuality / 100;
  const rawRgbaBytes = pixels * 4;

  let estimatedBytes: number;
  switch (format) {
    case 'png':
      estimatedBytes = rawRgbaBytes * 0.42 + 2048;
      break;
    case 'webp':
      estimatedBytes = rawRgbaBytes * (0.04 + 0.22 * q * q) + 1024;
      break;
    case 'jpg':
      estimatedBytes = rawRgbaBytes * (0.05 + 0.26 * q * q) + 1024;
      break;
    case 'ico':
      estimatedBytes = rawRgbaBytes * 0.58 + 4096;
      break;
    case 'nvphoto':
      estimatedBytes = rawRgbaBytes * 0.52 + 8192;
      break;
  }

  return Math.max(0.1, Math.round((estimatedBytes / 1024) * 10) / 10);
}

/**
 * Computes resized output dimensions with optional aspect-ratio locking.
 */
export function computeScaledDimensions(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  lockAspect: boolean,
  changed: 'w' | 'h',
): { width: number; height: number } {
  const safeSrcW = Number.isFinite(srcW) && srcW > 0 ? Math.max(1, Math.round(srcW)) : 1;
  const safeSrcH = Number.isFinite(srcH) && srcH > 0 ? Math.max(1, Math.round(srcH)) : 1;
  const nextW = Number.isFinite(targetW) && targetW > 0 ? Math.max(1, Math.round(targetW)) : safeSrcW;
  const nextH = Number.isFinite(targetH) && targetH > 0 ? Math.max(1, Math.round(targetH)) : safeSrcH;

  if (!lockAspect) {
    return { width: nextW, height: nextH };
  }

  if (changed === 'w') {
    return {
      width: nextW,
      height: Math.max(1, Math.round((nextW * safeSrcH) / safeSrcW)),
    };
  }

  return {
    width: Math.max(1, Math.round((nextH * safeSrcW) / safeSrcH)),
    height: nextH,
  };
}

function stripExtension(name: string): string {
  const trimmed = name.trim() || 'asset';
  return trimmed.replace(/\.(png|webp|jpe?g|ico|bmp|nvphoto)$/i, '');
}

function replaceExtension(path: string, format: ExportFormat): string {
  const base = path.trim();
  if (!base) {
    return `asset.${format}`;
  }
  const hasKnownExt = /\.(png|webp|jpe?g|ico|bmp|nvphoto)$/i.test(base);
  if (hasKnownExt) {
    return base.replace(/\.(png|webp|jpe?g|ico|bmp|nvphoto)$/i, `.${format}`);
  }
  return `${base}.${format}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function dataUrlToBase64(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode preview image.'));
    img.src = src;
  });
}

async function renderDocumentToCanvas(
  doc: PhotoDocument,
  sourceUrl: string | undefined,
  outW: number,
  outH: number,
  resampling: ResamplingMode,
  preserveAlpha: boolean,
  cropBounds?: TrimBounds,
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(outW));
  canvas.height = Math.max(1, Math.round(outH));

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize 2D export canvas.');
  }

  ctx.imageSmoothingEnabled = resampling === 'lanczos';
  ctx.imageSmoothingQuality = resampling === 'lanczos' ? 'high' : 'low';

  if (!preserveAlpha) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  const sx = cropBounds && !cropBounds.isEmpty ? cropBounds.x : 0;
  const sy = cropBounds && !cropBounds.isEmpty ? cropBounds.y : 0;
  const sw = cropBounds && !cropBounds.isEmpty ? cropBounds.width : doc.width;
  const sh = cropBounds && !cropBounds.isEmpty ? cropBounds.height : doc.height;

  if (sourceUrl) {
    const img = await loadImage(sourceUrl);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  const visibleLayers = doc.layers.filter((layer) => layer.visible && layer.dataUrl);
  if (visibleLayers.length === 0) {
    return canvas;
  }

  const composite = document.createElement('canvas');
  composite.width = Math.max(1, Math.round(doc.width));
  composite.height = Math.max(1, Math.round(doc.height));
  const compCtx = composite.getContext('2d');
  if (!compCtx) {
    return canvas;
  }

  for (const layer of visibleLayers) {
    if (!layer.dataUrl) continue;
    const img = await loadImage(layer.dataUrl);
    compCtx.save();
    compCtx.globalAlpha = Math.max(0, Math.min(1, layer.opacity));
    const mode = layer.blendMode;
    compCtx.globalCompositeOperation =
      mode === 'normal' ? 'source-over' : mode;
    compCtx.drawImage(img, layer.x, layer.y, layer.width, layer.height);
    compCtx.restore();
  }

  ctx.drawImage(composite, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export const ExportModal: Component<ExportModalProps> = (props) => {
  const [format, setFormat] = createSignal<ExportFormat>('png');
  const [targetWidth, setTargetWidth] = createSignal(512);
  const [targetHeight, setTargetHeight] = createSignal(512);
  const [lockAspect, setLockAspect] = createSignal(true);
  const [resampling, setResampling] = createSignal<ResamplingMode>('nearest');
  const [trimEdges, setTrimEdges] = createSignal(false);
  const [preserveAlpha, setPreserveAlpha] = createSignal(true);
  const [quality, setQuality] = createSignal(90);
  const [destinationPath, setDestinationPath] = createSignal('');
  const [isExporting, setIsExporting] = createSignal(false);
  const [copyState, setCopyState] = createSignal<'idle' | 'copied' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = createSignal<string | null>(null);

  const activeFormat = createMemo<FormatTab>(
    () => FORMAT_TABS.find((tab) => tab.id === format()) ?? FORMAT_TABS[0],
  );

  const hasTrimBounds = createMemo(
    () => Boolean(props.trimmedBounds && !props.trimmedBounds.isEmpty),
  );

  const sourceDimensions = createMemo(() => {
    const doc = props.document;
    const bounds = props.trimmedBounds;
    if (trimEdges() && bounds && !bounds.isEmpty) {
      return { width: Math.max(1, bounds.width), height: Math.max(1, bounds.height) };
    }
    return {
      width: Math.max(1, doc?.width ?? 512),
      height: Math.max(1, doc?.height ?? 512),
    };
  });

  const effectivePreviewUrl = createMemo(() => {
    if (props.previewDataUrl) {
      return props.previewDataUrl;
    }
    const doc = props.document;
    if (!doc) {
      return undefined;
    }
    const firstVisible = [...doc.layers]
      .reverse()
      .find((layer) => layer.visible && layer.dataUrl);
    return firstVisible?.dataUrl;
  });

  const estimatedSizeKb = createMemo(() =>
    estimateExportSizeKb(targetWidth(), targetHeight(), format(), quality()),
  );

  const effectivePreserveAlpha = createMemo(() =>
    activeFormat().supportsAlpha ? preserveAlpha() : false,
  );

  const defaultFileName = createMemo(() => {
    const doc = props.document;
    const baseName = stripExtension(doc?.name ?? 'asset');
    return `${baseName}.${activeFormat().ext}`;
  });

  // Sync dimensions and default path whenever modal opens for a document
  createEffect(() => {
    if (!props.open) return;
    const doc = props.document;
    if (!doc) return;

    setErrorMessage(null);
    setCopyState('idle');
    setTrimEdges(Boolean(props.trimmedBounds && !props.trimmedBounds.isEmpty));
    const baseW =
      props.trimmedBounds && !props.trimmedBounds.isEmpty
        ? props.trimmedBounds.width
        : doc.width;
    const baseH =
      props.trimmedBounds && !props.trimmedBounds.isEmpty
        ? props.trimmedBounds.height
        : doc.height;
    setTargetWidth(Math.max(1, Math.round(baseW)));
    setTargetHeight(Math.max(1, Math.round(baseH)));

    if (doc.path) {
      setDestinationPath(replaceExtension(doc.path, format()));
    } else {
      setDestinationPath(`${stripExtension(doc.name)}.${format()}`);
    }
  });

  // Update file extension when format tab switches
  const handleSelectFormat = (nextFormat: ExportFormat) => {
    setFormat(nextFormat);
    setErrorMessage(null);
    const currentPath = destinationPath().trim();
    if (currentPath) {
      setDestinationPath(replaceExtension(currentPath, nextFormat));
    } else {
      setDestinationPath(`${stripExtension(props.document?.name ?? 'asset')}.${nextFormat}`);
    }
  };

  const handleToggleTrim = (checked: boolean) => {
    setTrimEdges(checked);
    const doc = props.document;
    if (!doc) return;
    const bounds = props.trimmedBounds;
    if (checked && bounds && !bounds.isEmpty) {
      setTargetWidth(Math.max(1, Math.round(bounds.width)));
      setTargetHeight(Math.max(1, Math.round(bounds.height)));
    } else {
      setTargetWidth(Math.max(1, Math.round(doc.width)));
      setTargetHeight(Math.max(1, Math.round(doc.height)));
    }
  };

  const handleWidthChange = (raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const src = sourceDimensions();
    const scaled = computeScaledDimensions(
      src.width,
      src.height,
      parsed,
      targetHeight(),
      lockAspect(),
      'w',
    );
    setTargetWidth(scaled.width);
    setTargetHeight(scaled.height);
  };

  const handleHeightChange = (raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const src = sourceDimensions();
    const scaled = computeScaledDimensions(
      src.width,
      src.height,
      targetWidth(),
      parsed,
      lockAspect(),
      'h',
    );
    setTargetWidth(scaled.width);
    setTargetHeight(scaled.height);
  };

  const handleApplyScale = (factor: number) => {
    const src = sourceDimensions();
    setTargetWidth(Math.max(1, Math.round(src.width * factor)));
    setTargetHeight(Math.max(1, Math.round(src.height * factor)));
  };

  const handleBrowse = async () => {
    setErrorMessage(null);
    try {
      const picked = await pickSaveFile(defaultFileName(), format());
      if (picked) {
        setDestinationPath(picked);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to open save dialog.');
    }
  };

  const handleCopyRgba = async () => {
    const doc = props.document;
    if (!doc) return;

    setErrorMessage(null);
    try {
      if (
        typeof navigator === 'undefined' ||
        !navigator.clipboard ||
        typeof navigator.clipboard.write !== 'function' ||
        typeof ClipboardItem === 'undefined'
      ) {
        setCopyState('error');
        setErrorMessage('Clipboard image copy is not available in this runtime.');
        return;
      }

      const canvas = await renderDocumentToCanvas(
        doc,
        props.previewDataUrl,
        targetWidth(),
        targetHeight(),
        resampling(),
        effectivePreserveAlpha(),
        trimEdges() ? props.trimmedBounds : undefined,
      );

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png'),
      );
      if (!blob) {
        throw new Error('Could not encode RGBA image for clipboard.');
      }

      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopyState('copied');
      window.setTimeout(() => setCopyState('idle'), 1800);
    } catch (err) {
      setCopyState('error');
      setErrorMessage(err instanceof Error ? err.message : 'Failed to copy RGBA image.');
    }
  };

  const handleExport = async () => {
    const doc = props.document;
    if (!doc || isExporting()) return;

    setErrorMessage(null);
    setIsExporting(true);

    try {
      let targetPath = destinationPath().trim();
      if (!targetPath) {
        const picked = await pickSaveFile(defaultFileName(), format());
        if (!picked) {
          setIsExporting(false);
          return;
        }
        targetPath = picked;
        setDestinationPath(picked);
      }

      const outW = Math.max(1, Math.round(targetWidth()));
      const outH = Math.max(1, Math.round(targetHeight()));
      const currentFormat = format();

      if (currentFormat === 'nvphoto') {
        const manifest: NvPhotoManifest = {
          version: 1,
          id: doc.id,
          name: doc.name,
          width: doc.width,
          height: doc.height,
          projectId: doc.projectId,
          layers: doc.layers.map(({ dataUrl: _dataUrl, ...meta }) => meta),
          createdAt: doc.createdAt,
          updatedAt: new Date().toISOString(),
        };

        const layerPngs: Record<string, string> = {};
        for (const layer of doc.layers) {
          if (layer.dataUrl) {
            layerPngs[layer.id] = dataUrlToBase64(layer.dataUrl);
          }
        }

        await saveNvPhoto(targetPath, manifest, layerPngs);
      } else {
        const canvas = await renderDocumentToCanvas(
          doc,
          props.previewDataUrl,
          outW,
          outH,
          resampling(),
          effectivePreserveAlpha(),
          trimEdges() ? props.trimmedBounds : undefined,
        );
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Failed to read RGBA pixel buffer.');
        }

        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const rgbaBase64 = bytesToBase64(
          new Uint8Array(
            imageData.data.buffer,
            imageData.data.byteOffset,
            imageData.data.byteLength,
          ),
        );

        const src = sourceDimensions();
        const options: ExportOptions = {
          format: currentFormat,
          scale: outW / Math.max(1, src.width),
          resampling: resampling(),
          includeBackground: !effectivePreserveAlpha(),
          ...(activeFormat().supportsQuality ? { quality: quality() } : {}),
          ...(currentFormat === 'ico'
            ? {
                icoSizes: ICO_DEFAULT_SIZES.filter(
                  (size) => size <= Math.max(outW, outH),
                ),
              }
            : {}),
        };

        await exportImageFile(targetPath, rgbaBase64, outW, outH, options);
      }

      try {
        await recordRecentFile({
          path: targetPath,
          name: doc.name,
          width: outW,
          height: outH,
          updatedAt: new Date().toISOString(),
          previewDataUrl: props.previewDataUrl,
        });
      } catch {
        // Non-fatal metadata update
      }

      props.onExportComplete?.(targetPath);
      props.onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  createEffect(() => {
    if (!props.open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        props.onClose();
        return;
      }

      const target = event.target as HTMLElement | null;
      const isEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && !isEditable) {
        event.preventDefault();
        void handleCopyRgba();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
  });

  return (
    <Show when={props.open && props.document}>
      {(doc) => (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="photo-export-title"
          onClick={(event) => {
            if (event.target === event.currentTarget && !isExporting()) {
              props.onClose();
            }
          }}
          style={{
            position: 'fixed',
            inset: '0',
            'z-index': 1000,
            display: 'flex',
            'align-items': 'center',
            'justify-content': 'center',
            padding: '16px',
            'background-color': STUDIO.backdrop,
            'font-family': STUDIO.fontUi,
          }}
        >
          <div
            style={{
              width: 'min(840px, 100%)',
              'max-height': 'calc(100vh - 32px)',
              display: 'flex',
              'flex-direction': 'column',
              'background-color': STUDIO.surface,
              border: `1px solid ${STUDIO.border}`,
              'border-radius': '6px',
              color: STUDIO.text,
              overflow: 'hidden',
            }}
          >
            {/* Header */}
            <header
              style={{
                display: 'flex',
                'align-items': 'center',
                'justify-content': 'space-between',
                padding: '12px 16px',
                'background-color': STUDIO.panel,
                'border-bottom': `1px solid ${STUDIO.border}`,
              }}
            >
              <h2
                id="photo-export-title"
                style={{
                  margin: '0',
                  'font-size': '13px',
                  'font-weight': '600',
                  'letter-spacing': '-0.01em',
                  color: STUDIO.text,
                  overflow: 'hidden',
                  'text-overflow': 'ellipsis',
                  'white-space': 'nowrap',
                }}
              >
                Export Asset — {doc().name}
              </h2>
              <button
                type="button"
                aria-label="Close export modal"
                onClick={props.onClose}
                style={{
                  display: 'inline-flex',
                  'align-items': 'center',
                  'justify-content': 'center',
                  width: '26px',
                  height: '26px',
                  padding: '0',
                  'background-color': 'transparent',
                  border: `1px solid transparent`,
                  'border-radius': '4px',
                  color: STUDIO.textMuted,
                  cursor: 'pointer',
                }}
              >
                <X size={15} />
              </button>
            </header>

            {/* Body */}
            <div
              style={{
                display: 'flex',
                'flex-direction': 'row',
                'min-height': '390px',
                overflow: 'auto',
              }}
            >
              {/* Left pane (45%): live checkerboard preview + metrics */}
              <section
                style={{
                  flex: '0 0 45%',
                  display: 'flex',
                  'flex-direction': 'column',
                  'background-color': '#0b0b0e',
                  'border-right': `1px solid ${STUDIO.border}`,
                  'min-width': '260px',
                }}
              >
                <div
                  style={{
                    flex: '1',
                    display: 'flex',
                    'align-items': 'center',
                    'justify-content': 'center',
                    padding: '20px',
                    'background-color': '#18181d',
                    'background-image':
                      'conic-gradient(#24242c 25%, #18181d 25% 50%, #24242c 50% 75%, #18181d 75%)',
                    'background-size': '16px 16px',
                    'min-height': '280px',
                  }}
                >
                  <Show
                    when={effectivePreviewUrl()}
                    fallback={
                      <div
                        style={{
                          display: 'flex',
                          'flex-direction': 'column',
                          'align-items': 'center',
                          gap: '8px',
                          color: STUDIO.textMuted,
                          'font-size': '12px',
                        }}
                      >
                        <ImageIcon size={28} />
                        <span>{targetWidth()} × {targetHeight()} canvas</span>
                      </div>
                    }
                  >
                    {(src) => (
                      <img
                        src={src()}
                        alt={`Export preview of ${doc().name}`}
                        style={{
                          'max-width': '100%',
                          'max-height': '300px',
                          'object-fit': 'contain',
                          'image-rendering': resampling() === 'nearest' ? 'pixelated' : 'auto',
                          border: `1px solid ${STUDIO.border}`,
                          'background-color': effectivePreserveAlpha() ? 'transparent' : '#000000',
                        }}
                      />
                    )}
                  </Show>
                </div>

                <div
                  style={{
                    padding: '10px 14px',
                    'background-color': STUDIO.panel,
                    'border-top': `1px solid ${STUDIO.border}`,
                    'font-family': STUDIO.fontMono,
                    'font-size': '11px',
                    color: STUDIO.textSecondary,
                    display: 'flex',
                    'flex-wrap': 'wrap',
                    gap: '6px',
                    'align-items': 'center',
                  }}
                >
                  <span>
                    Output: {targetWidth()} × {targetHeight()} px
                    {trimEdges() && hasTrimBounds() ? ' (trimmed)' : ''}
                  </span>
                  <span style={{ color: STUDIO.textMuted }}>|</span>
                  <span>Est. Size: {estimatedSizeKb().toFixed(1)} KB</span>
                  <span style={{ color: STUDIO.textMuted }}>|</span>
                  <span style={{ color: STUDIO.accent, 'font-weight': '600' }}>
                    {activeFormat().shortLabel}
                  </span>
                </div>
              </section>

              {/* Right pane (55%): format, resize, options, destination */}
              <section
                style={{
                  flex: '1 1 55%',
                  display: 'flex',
                  'flex-direction': 'column',
                  gap: '14px',
                  padding: '16px 18px',
                  'background-color': STUDIO.surface,
                }}
              >
                {/* Format segmented tabs */}
                <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
                  <label
                    style={{
                      'font-size': '11px',
                      'font-weight': '500',
                      color: STUDIO.textMuted,
                      'text-transform': 'uppercase',
                      'letter-spacing': '0.04em',
                    }}
                  >
                    Format
                  </label>
                  <div
                    role="tablist"
                    aria-label="Export format"
                    style={{
                      display: 'grid',
                      'grid-template-columns': 'repeat(5, minmax(0, 1fr))',
                      gap: '4px',
                      padding: '3px',
                      'background-color': STUDIO.panel,
                      border: `1px solid ${STUDIO.border}`,
                      'border-radius': '6px',
                    }}
                  >
                    <For each={FORMAT_TABS}>
                      {(tab) => {
                        const isActive = () => format() === tab.id;
                        return (
                          <button
                            type="button"
                            role="tab"
                            aria-selected={isActive()}
                            onClick={() => handleSelectFormat(tab.id)}
                            style={{
                              padding: '6px 4px',
                              'font-size': '11px',
                              'font-weight': isActive() ? '600' : '500',
                              'font-family': tab.id === 'nvphoto' ? STUDIO.fontMono : STUDIO.fontUi,
                              color: isActive() ? '#ffffff' : STUDIO.textSecondary,
                              'background-color': isActive() ? STUDIO.accent : 'transparent',
                              border: 'none',
                              'border-radius': '4px',
                              cursor: 'pointer',
                              'white-space': 'nowrap',
                            }}
                          >
                            {tab.label}
                          </button>
                        );
                      }}
                    </For>
                  </div>
                </div>

                {/* Resize W / H + Aspect lock + Quick scales */}
                <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
                  <div
                    style={{
                      display: 'flex',
                      'align-items': 'center',
                      'justify-content': 'space-between',
                    }}
                  >
                    <label
                      style={{
                        'font-size': '11px',
                        'font-weight': '500',
                        color: STUDIO.textMuted,
                        'text-transform': 'uppercase',
                        'letter-spacing': '0.04em',
                      }}
                    >
                      Dimensions
                    </label>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <For each={QUICK_SCALES}>
                        {(scale) => (
                          <button
                            type="button"
                            onClick={() => handleApplyScale(scale.factor)}
                            style={{
                              padding: '2px 7px',
                              'font-family': STUDIO.fontMono,
                              'font-size': '11px',
                              color: STUDIO.textSecondary,
                              'background-color': STUDIO.control,
                              border: `1px solid ${STUDIO.border}`,
                              'border-radius': '4px',
                              cursor: 'pointer',
                            }}
                          >
                            {scale.label}
                          </button>
                        )}
                      </For>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      'grid-template-columns': '1fr 32px 1fr',
                      gap: '8px',
                      'align-items': 'center',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        'align-items': 'center',
                        gap: '6px',
                        padding: '0 8px',
                        height: '32px',
                        'background-color': STUDIO.control,
                        border: `1px solid ${STUDIO.border}`,
                        'border-radius': '4px',
                      }}
                    >
                      <span
                        style={{
                          'font-family': STUDIO.fontMono,
                          'font-size': '11px',
                          color: STUDIO.textMuted,
                        }}
                      >
                        W
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={16384}
                        aria-label="Output width"
                        value={targetWidth()}
                        onInput={(event) => handleWidthChange(event.currentTarget.value)}
                        style={{
                          width: '100%',
                          background: 'transparent',
                          border: 'none',
                          outline: 'none',
                          color: STUDIO.text,
                          'font-family': STUDIO.fontMono,
                          'font-size': '12px',
                        }}
                      />
                      <span
                        style={{
                          'font-family': STUDIO.fontMono,
                          'font-size': '10px',
                          color: STUDIO.textMuted,
                        }}
                      >
                        px
                      </span>
                    </div>

                    <button
                      type="button"
                      aria-label={lockAspect() ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                      aria-pressed={lockAspect()}
                      title={lockAspect() ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
                      onClick={() => setLockAspect((prev) => !prev)}
                      style={{
                        display: 'inline-flex',
                        'align-items': 'center',
                        'justify-content': 'center',
                        width: '32px',
                        height: '32px',
                        padding: '0',
                        'background-color': lockAspect() ? STUDIO.accentSubtle : STUDIO.control,
                        border: `1px solid ${lockAspect() ? STUDIO.accent : STUDIO.border}`,
                        'border-radius': '4px',
                        color: lockAspect() ? STUDIO.accentHover : STUDIO.textMuted,
                        cursor: 'pointer',
                      }}
                    >
                      <Show when={lockAspect()} fallback={<LockOpen size={14} />}>
                        <Lock size={14} />
                      </Show>
                    </button>

                    <div
                      style={{
                        display: 'flex',
                        'align-items': 'center',
                        gap: '6px',
                        padding: '0 8px',
                        height: '32px',
                        'background-color': STUDIO.control,
                        border: `1px solid ${STUDIO.border}`,
                        'border-radius': '4px',
                      }}
                    >
                      <span
                        style={{
                          'font-family': STUDIO.fontMono,
                          'font-size': '11px',
                          color: STUDIO.textMuted,
                        }}
                      >
                        H
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={16384}
                        aria-label="Output height"
                        value={targetHeight()}
                        onInput={(event) => handleHeightChange(event.currentTarget.value)}
                        style={{
                          width: '100%',
                          background: 'transparent',
                          border: 'none',
                          outline: 'none',
                          color: STUDIO.text,
                          'font-family': STUDIO.fontMono,
                          'font-size': '12px',
                        }}
                      />
                      <span
                        style={{
                          'font-family': STUDIO.fontMono,
                          'font-size': '10px',
                          color: STUDIO.textMuted,
                        }}
                      >
                        px
                      </span>
                    </div>
                  </div>
                </div>

                {/* Resampling */}
                <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
                  <label
                    for="photo-export-resampling"
                    style={{
                      'font-size': '11px',
                      'font-weight': '500',
                      color: STUDIO.textMuted,
                      'text-transform': 'uppercase',
                      'letter-spacing': '0.04em',
                    }}
                  >
                    Resampling
                  </label>
                  <select
                    id="photo-export-resampling"
                    value={resampling()}
                    onChange={(event) => setResampling(event.currentTarget.value as ResamplingMode)}
                    style={{
                      height: '32px',
                      padding: '0 8px',
                      'background-color': STUDIO.control,
                      border: `1px solid ${STUDIO.border}`,
                      'border-radius': '4px',
                      color: STUDIO.text,
                      'font-family': STUDIO.fontUi,
                      'font-size': '12px',
                      outline: 'none',
                    }}
                  >
                    <option value="nearest">Nearest-Neighbor (Pixel Art)</option>
                    <option value="lanczos">Lanczos (Smooth)</option>
                  </select>
                </div>

                {/* Checkboxes */}
                <div style={{ display: 'flex', 'flex-direction': 'column', gap: '8px' }}>
                  <label
                    style={{
                      display: 'inline-flex',
                      'align-items': 'center',
                      gap: '8px',
                      'font-size': '12px',
                      color: hasTrimBounds() ? STUDIO.textSecondary : STUDIO.textMuted,
                      cursor: hasTrimBounds() ? 'pointer' : 'not-allowed',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={trimEdges()}
                      disabled={!hasTrimBounds()}
                      onChange={(event) => handleToggleTrim(event.currentTarget.checked)}
                      style={{ 'accent-color': STUDIO.accent }}
                    />
                    <span>Trim transparent edges</span>
                  </label>

                  <label
                    style={{
                      display: 'inline-flex',
                      'align-items': 'center',
                      gap: '8px',
                      'font-size': '12px',
                      color: activeFormat().supportsAlpha ? STUDIO.textSecondary : STUDIO.textMuted,
                      cursor: activeFormat().supportsAlpha ? 'pointer' : 'not-allowed',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={effectivePreserveAlpha()}
                      disabled={!activeFormat().supportsAlpha}
                      onChange={(event) => setPreserveAlpha(event.currentTarget.checked)}
                      style={{ 'accent-color': STUDIO.accent }}
                    />
                    <span>
                      Preserve alpha channel
                      {!activeFormat().supportsAlpha ? ' (unsupported by JPG)' : ''}
                    </span>
                  </label>
                </div>

                {/* Quality slider (WebP / JPG only) */}
                <Show when={activeFormat().supportsQuality}>
                  <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
                    <div
                      style={{
                        display: 'flex',
                        'align-items': 'center',
                        'justify-content': 'space-between',
                      }}
                    >
                      <label
                        for="photo-export-quality"
                        style={{
                          'font-size': '11px',
                          'font-weight': '500',
                          color: STUDIO.textMuted,
                          'text-transform': 'uppercase',
                          'letter-spacing': '0.04em',
                        }}
                      >
                        Quality
                      </label>
                      <span
                        style={{
                          'font-family': STUDIO.fontMono,
                          'font-size': '12px',
                          color: STUDIO.text,
                        }}
                      >
                        {quality()}%
                      </span>
                    </div>
                    <input
                      id="photo-export-quality"
                      type="range"
                      min={1}
                      max={100}
                      value={quality()}
                      onInput={(event) => setQuality(Number(event.currentTarget.value))}
                      style={{
                        width: '100%',
                        'accent-color': STUDIO.accent,
                        cursor: 'pointer',
                      }}
                    />
                  </div>
                </Show>

                {/* Destination path */}
                <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
                  <label
                    for="photo-export-path"
                    style={{
                      'font-size': '11px',
                      'font-weight': '500',
                      color: STUDIO.textMuted,
                      'text-transform': 'uppercase',
                      'letter-spacing': '0.04em',
                    }}
                  >
                    Destination
                  </label>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      id="photo-export-path"
                      type="text"
                      value={destinationPath()}
                      onInput={(event) => setDestinationPath(event.currentTarget.value)}
                      placeholder={defaultFileName()}
                      style={{
                        flex: '1',
                        height: '32px',
                        padding: '0 8px',
                        'background-color': STUDIO.control,
                        border: `1px solid ${STUDIO.border}`,
                        'border-radius': '4px',
                        color: STUDIO.text,
                        'font-family': STUDIO.fontMono,
                        'font-size': '11px',
                        outline: 'none',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => void handleBrowse()}
                      style={{
                        display: 'inline-flex',
                        'align-items': 'center',
                        gap: '6px',
                        height: '32px',
                        padding: '0 10px',
                        'background-color': STUDIO.control,
                        border: `1px solid ${STUDIO.border}`,
                        'border-radius': '4px',
                        color: STUDIO.text,
                        'font-size': '12px',
                        cursor: 'pointer',
                        'white-space': 'nowrap',
                      }}
                    >
                      <FolderOpen size={14} />
                      <span>Browse</span>
                    </button>
                  </div>
                </div>

                {/* Error message */}
                <Show when={errorMessage()}>
                  {(msg) => (
                    <div
                      role="alert"
                      style={{
                        padding: '8px 10px',
                        'background-color': STUDIO.errorBg,
                        border: `1px solid ${STUDIO.error}`,
                        'border-radius': '4px',
                        color: '#fca5a5',
                        'font-size': '11px',
                      }}
                    >
                      {msg()}
                    </div>
                  )}
                </Show>
              </section>
            </div>

            {/* Footer */}
            <footer
              style={{
                display: 'flex',
                'align-items': 'center',
                'justify-content': 'space-between',
                padding: '12px 16px',
                'background-color': STUDIO.panel,
                'border-top': `1px solid ${STUDIO.border}`,
                gap: '12px',
              }}
            >
              <button
                type="button"
                onClick={() => void handleCopyRgba()}
                style={{
                  display: 'inline-flex',
                  'align-items': 'center',
                  gap: '6px',
                  height: '32px',
                  padding: '0 12px',
                  'background-color': STUDIO.control,
                  border: `1px solid ${copyState() === 'copied' ? STUDIO.success : STUDIO.border}`,
                  'border-radius': '4px',
                  color: copyState() === 'copied' ? STUDIO.success : STUDIO.text,
                  'font-size': '12px',
                  cursor: 'pointer',
                }}
              >
                <Show when={copyState() === 'copied'} fallback={<Copy size={14} />}>
                  <Check size={14} />
                </Show>
                <span>
                  {copyState() === 'copied' ? 'Copied RGBA' : 'Copy RGBA (Ctrl+C)'}
                </span>
              </button>

              <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                <button
                  type="button"
                  onClick={props.onClose}
                  disabled={isExporting()}
                  style={{
                    height: '32px',
                    padding: '0 14px',
                    'background-color': STUDIO.control,
                    border: `1px solid ${STUDIO.border}`,
                    'border-radius': '4px',
                    color: STUDIO.textSecondary,
                    'font-size': '12px',
                    cursor: isExporting() ? 'not-allowed' : 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport()}
                  disabled={isExporting()}
                  style={{
                    display: 'inline-flex',
                    'align-items': 'center',
                    gap: '6px',
                    height: '32px',
                    padding: '0 14px',
                    'background-color': STUDIO.accent,
                    border: `1px solid ${STUDIO.accent}`,
                    'border-radius': '4px',
                    color: '#ffffff',
                    'font-size': '12px',
                    'font-weight': '600',
                    cursor: isExporting() ? 'wait' : 'pointer',
                    opacity: isExporting() ? 0.8 : 1,
                  }}
                >
                  <Show when={isExporting()} fallback={<Download size={14} />}>
                    <LoaderCircle size={14} />
                  </Show>
                  <span>
                    {isExporting()
                      ? 'Exporting...'
                      : `Export ${activeFormat().shortLabel}`}
                  </span>
                </button>
              </div>
            </footer>
          </div>
        </div>
      )}
    </Show>
  );
};

export default ExportModal;

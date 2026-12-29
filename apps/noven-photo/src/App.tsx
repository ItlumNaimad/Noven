import { type Component, Show, createEffect, createSignal, onCleanup, onMount } from 'solid-js';
import '@noven/ui-tokens/tokens.css';
import './styles/photo.css';
import { ExportModal } from './components/ExportModal';
import { PhotoSettingsModal } from './components/PhotoSettingsModal';
import { QuickStartView } from './components/QuickStartView';
import { StudioWorkspace } from './components/StudioWorkspace';
import {
  getLaunchContext,
  isTauriRuntime,
  listRecentFiles,
  loadNvPhoto,
  openImageFile,
  pickOpenFile,
  updatePhotoActiveDocument,
} from './services/photoApi';
import {
  activeView,
  exportModalOpen,
  insertImageLayer,
  newDocument,
  photoDoc,
  setActiveView,
  setExportModalOpen,
  setPhotoDoc,
  setPixelGrid,
} from './stores/photoStore';
import type { PhotoActiveDocSummary, PhotoDocument, PhotoLayer, RecentPhotoItem } from './types/photo';
import { photoSettings, photoSettingsOpen, setPhotoSettingsOpen } from './utils/photoSettings';

function fileNameFromPath(path: string): string {
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] || 'Untitled';
}

function rgbaBase64ToDataUrl(rgbaBase64: string, width: number, height: number): string {
  const binary = atob(rgbaBase64);
  const bytes = new Uint8ClampedArray(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const imageData = new ImageData(bytes, canvas.width, canvas.height);
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read clipboard image blob.'));
    reader.readAsDataURL(blob);
  });
}

function measureImage(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () =>
      resolve({
        width: Math.max(1, img.naturalWidth || 512),
        height: Math.max(1, img.naturalHeight || 512),
      });
    img.onerror = () => reject(new Error('Failed to decode pasted image.'));
    img.src = dataUrl;
  });
}

export const App: Component = () => {
  const [recentFiles, setRecentFiles] = createSignal<RecentPhotoItem[]>([]);
  const [linkedProject, setLinkedProject] = createSignal<string | undefined>(undefined);

  const refreshRecentFiles = async () => {
    try {
      const items = await listRecentFiles();
      if (Array.isArray(items)) {
        setRecentFiles(items);
      }
    } catch {
      // Safe fallback when backend command is unavailable (e.g. web preview)
    }
  };

  const handleCreateCanvas = (
    width: number,
    height: number,
    bg: 'transparent' | 'black' | 'white',
    grid: number,
  ) => {
    newDocument('Untitled', width, height, bg, linkedProject());
    setPixelGrid(grid > 0);
    setActiveView('studio');
  };

  const handleOpenFile = async (path?: string) => {
    try {
      const targetPath = path ?? (await pickOpenFile());
      if (!targetPath) return;

      const lower = targetPath.toLowerCase();
      if (lower.endsWith('.nvphoto')) {
        const loaded = await loadNvPhoto(targetPath);
        const manifest = loaded.manifest;
        const layers: PhotoLayer[] = manifest.layers.map((meta) => {
          const pngBase64 = loaded.layerPngs?.[meta.id];
          return {
            ...meta,
            dataUrl: pngBase64 ? `data:image/png;base64,${pngBase64}` : undefined,
          };
        });

        const doc: PhotoDocument = {
          id: manifest.id,
          name: manifest.name,
          path: targetPath,
          projectId: manifest.projectId ?? linkedProject(),
          width: manifest.width,
          height: manifest.height,
          layers,
          activeLayerId: layers[layers.length - 1]?.id ?? null,
          dirty: false,
          createdAt: manifest.createdAt,
          updatedAt: manifest.updatedAt,
        };
        setPhotoDoc(doc);
        setActiveView('studio');
        return;
      }

      const img = await openImageFile(targetPath);
      const now = new Date().toISOString();
      const layerId = `layer-${crypto.randomUUID?.() ?? Date.now()}`;
      const dataUrl =
        img.dataUrl ||
        (img.rgbaBase64 ? rgbaBase64ToDataUrl(img.rgbaBase64, img.width, img.height) : undefined);

      const layer: PhotoLayer = {
        id: layerId,
        name: 'Background',
        visible: true,
        locked: false,
        opacity: 1,
        blendMode: 'normal',
        x: 0,
        y: 0,
        width: img.width,
        height: img.height,
        dataUrl,
      };

      const doc: PhotoDocument = {
        id: `doc-${crypto.randomUUID?.() ?? Date.now()}`,
        name: fileNameFromPath(targetPath),
        path: targetPath,
        projectId: linkedProject(),
        width: img.width,
        height: img.height,
        layers: [layer],
        activeLayerId: layerId,
        dirty: false,
        createdAt: now,
        updatedAt: now,
      };

      setPhotoDoc(doc);
      setActiveView('studio');
    } catch {
      // Leave current view intact if file open is cancelled or fails
    }
  };

  const handlePasteClipboard = async () => {
    try {
      if (
        typeof navigator === 'undefined' ||
        !navigator.clipboard ||
        typeof navigator.clipboard.read !== 'function'
      ) {
        return;
      }

      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((type) => type.startsWith('image/'));
        if (!imageType) continue;

        const blob = await item.getType(imageType);
        const dataUrl = await readBlobAsDataUrl(blob);
        const { width, height } = await measureImage(dataUrl);
        const now = new Date().toISOString();
        const layerId = `layer-${crypto.randomUUID?.() ?? Date.now()}`;

        const doc: PhotoDocument = {
          id: `doc-${crypto.randomUUID?.() ?? Date.now()}`,
          name: 'Clipboard Image',
          projectId: linkedProject(),
          width,
          height,
          layers: [
            {
              id: layerId,
              name: 'Pasted Layer',
              visible: true,
              locked: false,
              opacity: 1,
              blendMode: 'normal',
              x: 0,
              y: 0,
              width,
              height,
              dataUrl,
            },
          ],
          activeLayerId: layerId,
          dirty: true,
          createdAt: now,
          updatedAt: now,
        };

        setPhotoDoc(doc);
        setActiveView('studio');
        return;
      }
    } catch {
      // Clipboard read denied or empty — stay cleanly on QuickStart
    }
  };

  createEffect(() => {
    const s = photoSettings();
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-photo-theme', s.theme);
      document.documentElement.setAttribute('data-checkerboard', s.checkerboard);
    }
  });

  createEffect(() => {
    const doc = photoDoc();
    if (!isTauriRuntime()) return;
    const summary: PhotoActiveDocSummary | null = doc
      ? {
          id: doc.id,
          name: doc.name,
          path: doc.path,
          width: doc.width,
          height: doc.height,
          layerCount: doc.layers.length,
          activeLayerId: doc.activeLayerId,
          dirty: doc.dirty,
        }
      : null;
    void updatePhotoActiveDocument(summary).catch(() => {});
  });

  onMount(() => {
    const unlisteners: Array<() => void> = [];
    let disposed = false;

    if (isTauriRuntime()) {
      void (async () => {
        try {
          const { listen } = await import('@tauri-apps/api/event');
          if (disposed) return;

          const unOpen = await listen<{ path?: string }>('photo:mcp-open', (event) => {
            const path = event.payload?.path;
            if (path) {
              void handleOpenFile(path);
            }
          });
          unlisteners.push(unOpen);

          const unNew = await listen<{
            name?: string;
            width?: number;
            height?: number;
            bg?: 'transparent' | 'black' | 'white';
            projectId?: string;
          }>('photo:mcp-new', (event) => {
            const payload = event.payload;
            if (!payload?.width || !payload?.height) return;
            newDocument(
              payload.name ?? 'Untitled',
              payload.width,
              payload.height,
              payload.bg ?? 'transparent',
              payload.projectId ?? linkedProject(),
            );
            setActiveView('studio');
          });
          unlisteners.push(unNew);

          const unInsert = await listen<{
            name?: string;
            dataUrl?: string;
            width?: number;
            height?: number;
            x?: number;
            y?: number;
          }>('photo:mcp-insert-layer', (event) => {
            const payload = event.payload;
            if (!payload?.dataUrl || !payload?.width || !payload?.height) return;
            if (!photoDoc()) {
              newDocument('Untitled', payload.width, payload.height, 'transparent', linkedProject());
              setActiveView('studio');
            }
            insertImageLayer(
              payload.name ?? 'Inserted Layer',
              payload.dataUrl,
              payload.width,
              payload.height,
              payload.x ?? 0,
              payload.y ?? 0,
              'MCP Insert Layer',
            );
          });
          unlisteners.push(unInsert);

          if (disposed) {
            for (const fn of unlisteners) fn();
            unlisteners.length = 0;
          }
        } catch {
          // Ignore event bridge failures outside desktop runtime.
        }
      })();
    }

    onCleanup(() => {
      disposed = true;
      for (const fn of unlisteners) fn();
      unlisteners.length = 0;
    });

    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

      const isComma = e.code === 'Comma' || e.key === ',';
      if (isComma && !e.shiftKey) {
        e.preventDefault();
        setPhotoSettingsOpen(!photoSettingsOpen());
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if (e.shiftKey) return;

      const key = e.key.toLowerCase();
      if (e.code === 'KeyN' || key === 'n') {
        e.preventDefault();
        const s = photoSettings();
        handleCreateCanvas(512, 512, s.defaultBg, s.defaultGrid);
      } else if (e.code === 'KeyO' || key === 'o') {
        e.preventDefault();
        void handleOpenFile();
      } else if ((e.code === 'KeyV' || key === 'v') && activeView() === 'quickstart') {
        e.preventDefault();
        void handlePasteClipboard();
      }
    };

    window.addEventListener('keydown', onGlobalKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onGlobalKeyDown));

    void (async () => {
      try {
        const [context] = await Promise.all([
          getLaunchContext(),
          refreshRecentFiles(),
        ]);

        if (context?.projectId) {
          setLinkedProject(context.projectId);
        }

        if (context?.openPath) {
          await handleOpenFile(context.openPath);
          return;
        }

        if (context?.newWidth && context?.newHeight) {
          newDocument(
            'Untitled',
            context.newWidth,
            context.newHeight,
            'transparent',
            context.projectId,
          );
          setActiveView('studio');
          return;
        }
      } catch {
        await refreshRecentFiles();
      }

      setActiveView('quickstart');
    })();
  });

  return (
    <div
      class="photo-app-root"
      data-photo-theme={photoSettings().theme}
      data-checkerboard={photoSettings().checkerboard}
      style={{
        width: '100%',
        height: '100%',
        zoom: String(photoSettings().uiZoom),
      }}
    >
      <div
        class="photo-app-shell"
        style={{
          width: '100%',
          height: '100%',
          'background-color': 'var(--photo-bg, #0b0b0e)',
          color: 'var(--photo-text, #e4e4e7)',
          'font-family': 'var(--font-ui, "Inter", system-ui, sans-serif)',
          overflow: 'hidden',
        }}
      >
        <Show
          when={activeView() === 'studio'}
          fallback={
            <QuickStartView
              onCreateCanvas={handleCreateCanvas}
              onOpenFile={(path?: string) => void handleOpenFile(path)}
              onPasteClipboard={() => void handlePasteClipboard()}
              linkedProject={linkedProject()}
              recentFiles={recentFiles()}
            />
          }
        >
          <StudioWorkspace
            onOpenExport={() => setExportModalOpen(true)}
            onBackToStart={() => setActiveView('quickstart')}
          />
        </Show>

        <ExportModal
          open={exportModalOpen()}
          onClose={() => setExportModalOpen(false)}
          document={photoDoc()}
          onExportComplete={(savedPath) => {
            const doc = photoDoc();
            if (doc) {
              setPhotoDoc({
                ...doc,
                path: savedPath,
                dirty: false,
                updatedAt: new Date().toISOString(),
              });
            }
            void refreshRecentFiles();
          }}
        />

        <PhotoSettingsModal
          open={photoSettingsOpen()}
          onClose={() => setPhotoSettingsOpen(false)}
        />
      </div>
    </div>
  );
};

export default App;

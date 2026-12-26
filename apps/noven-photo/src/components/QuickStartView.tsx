import { type Component, createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import ClipboardPaste from 'lucide-solid/icons/clipboard-paste';
import FilePlus from 'lucide-solid/icons/file-plus';
import FolderOpen from 'lucide-solid/icons/folder-open';
import ImageIcon from 'lucide-solid/icons/image';
import Plus from 'lucide-solid/icons/plus';
import { DEFAULT_CANVAS_PRESETS } from '../engine/canvasEngine';
import type { RecentPhotoItem } from '../types/photo';

export interface QuickStartViewProps {
  onCreateCanvas: (
    width: number,
    height: number,
    bg: 'transparent' | 'black' | 'white',
    grid: number,
  ) => void;
  onOpenFile: (path?: string) => void;
  onPasteClipboard: () => void;
  linkedProject?: string;
  recentFiles?: RecentPhotoItem[];
}

type CanvasBgOption = 'transparent' | 'black' | 'white';

const BG_OPTIONS: { value: CanvasBgOption; label: string }[] = [
  { value: 'transparent', label: 'Transparent' },
  { value: 'black', label: 'Black' },
  { value: 'white', label: 'White' },
];

function computePreviewSize(width: number, height: number): { w: number; h: number } {
  const maxW = 72;
  const maxH = 52;
  const ratio = width / Math.max(1, height);
  if (ratio >= maxW / maxH) {
    return { w: maxW, h: Math.max(20, Math.round(maxW / ratio)) };
  }
  return { w: Math.max(20, Math.round(maxH * ratio)), h: maxH };
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().slice(0, 10);
}

export const QuickStartView: Component<QuickStartViewProps> = (props) => {
  const [customWidth, setCustomWidth] = createSignal(512);
  const [customHeight, setCustomHeight] = createSignal(512);
  const [canvasBg, setCanvasBg] = createSignal<CanvasBgOption>('transparent');
  const [gridEnabled, setGridEnabled] = createSignal(false);

  const clampedWidth = () => Math.max(1, Math.min(8192, Math.round(customWidth() || 1)));
  const clampedHeight = () => Math.max(1, Math.min(8192, Math.round(customHeight() || 1)));
  const activeGrid = () => (gridEnabled() ? 16 : 0);

  const handleCreateCustom = () => {
    props.onCreateCanvas(clampedWidth(), clampedHeight(), canvasBg(), activeGrid());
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
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key === 'n') {
        e.preventDefault();
        handleCreateCustom();
      } else if (key === 'o') {
        e.preventDefault();
        props.onOpenFile();
      } else if (key === 'v') {
        e.preventDefault();
        props.onPasteClipboard();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
  });

  const recentList = () => props.recentFiles ?? [];

  return (
    <div class="photo-quickstart" data-testid="photo-quickstart">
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
            <span>Noven Photo</span>
            <span class="photo-brand-version">0.1.0</span>
          </div>
        </div>
        <div class="photo-titlebar-group">
          <Show when={props.linkedProject}>
            {(project) => (
              <span class="photo-badge" data-testid="photo-linked-project">
                <span class="photo-badge-dot" aria-hidden="true" />
                <span>Linked Project</span>
                <span class="photo-mono" style={{ color: 'var(--photo-text)' }}>
                  {project()}
                </span>
              </span>
            )}
          </Show>
        </div>
      </header>

      <main class="photo-qs-body">
        <div class="photo-qs-frame">
          <section class="photo-qs-col-left" aria-label="Quick Actions and Recent Files">
            <div class="photo-qs-header">
              <span class="photo-section-label">Actions</span>
            </div>

            <div class="photo-qs-actions">
              <button
                type="button"
                class="photo-qs-action-btn is-primary"
                data-testid="photo-qs-new"
                onClick={handleCreateCustom}
              >
                <span class="photo-qs-action-left">
                  <FilePlus size={15} />
                  <span>New Canvas</span>
                </span>
                <span class="photo-qs-kbd">Ctrl+N</span>
              </button>

              <button
                type="button"
                class="photo-qs-action-btn"
                data-testid="photo-qs-open"
                onClick={() => props.onOpenFile()}
              >
                <span class="photo-qs-action-left">
                  <FolderOpen size={15} />
                  <span>Open File / .nvphoto</span>
                </span>
                <span class="photo-qs-kbd">Ctrl+O</span>
              </button>

              <button
                type="button"
                class="photo-qs-action-btn"
                data-testid="photo-qs-paste"
                onClick={() => props.onPasteClipboard()}
              >
                <span class="photo-qs-action-left">
                  <ClipboardPaste size={15} />
                  <span>Paste from Clipboard</span>
                </span>
                <span class="photo-qs-kbd">Ctrl+V</span>
              </button>
            </div>

            <div class="photo-qs-header">
              <span class="photo-section-label">Recent Files</span>
              <span class="photo-mono" style={{ color: 'var(--photo-muted)' }}>
                {recentList().length}
              </span>
            </div>

            <div class="photo-qs-recent-list" data-testid="photo-qs-recent">
              <Show
                when={recentList().length > 0}
                fallback={<div class="photo-qs-empty">No recent files</div>}
              >
                <For each={recentList()}>
                  {(item) => (
                    <button
                      type="button"
                      class="photo-qs-recent-row"
                      title={item.path}
                      onClick={() => props.onOpenFile(item.path)}
                    >
                      <span class="photo-qs-recent-thumb photo-checkerboard-sm">
                        <Show when={item.previewDataUrl} fallback={<ImageIcon size={13} />}>
                          {(src) => <img src={src()} alt={item.name} />}
                        </Show>
                      </span>
                      <span class="photo-qs-recent-meta">
                        <span class="photo-qs-recent-name">{item.name}</span>
                        <span class="photo-qs-recent-sub">
                          {item.width}x{item.height} px · {formatShortDate(item.updatedAt)}
                        </span>
                      </span>
                    </button>
                  )}
                </For>
              </Show>
            </div>
          </section>

          <section class="photo-qs-col-right" aria-label="Canvas Presets and Custom Dimensions">
            <div class="photo-qs-header">
              <span class="photo-section-label">Test Asset Presets (Power of Two)</span>
              <span class="photo-mono" style={{ color: 'var(--photo-muted)' }}>
                64-1440 px
              </span>
            </div>

            <div class="photo-preset-grid" data-testid="photo-preset-grid">
              <For each={DEFAULT_CANVAS_PRESETS.slice(0, 6)}>
                {(preset) => {
                  const preview = computePreviewSize(preset.width, preset.height);
                  return (
                    <button
                      type="button"
                      class="photo-preset-card"
                      data-testid={`photo-preset-${preset.id}`}
                      onClick={() =>
                        props.onCreateCanvas(preset.width, preset.height, canvasBg(), activeGrid())
                      }
                    >
                      <div class="photo-preset-preview-wrap">
                        <div
                          class="photo-preset-preview photo-checkerboard-sm"
                          style={{
                            width: `${preview.w}px`,
                            height: `${preview.h}px`,
                          }}
                        />
                      </div>
                      <div class="photo-preset-footer">
                        <div class="photo-preset-title-row">
                          <span class="photo-preset-name">{preset.label}</span>
                          <span class="photo-preset-cat">{preset.category}</span>
                        </div>
                        <span class="photo-preset-dim">
                          {preset.width} x {preset.height} px
                        </span>
                      </div>
                    </button>
                  );
                }}
              </For>
            </div>

            <div class="photo-custom-bar" data-testid="photo-custom-canvas">
              <div class="photo-qs-header">
                <span class="photo-section-label">Custom Canvas</span>
                <span class="photo-mono" style={{ color: 'var(--photo-muted)' }}>
                  RGBA 8-bit
                </span>
              </div>

              <div class="photo-custom-controls">
                <label class="photo-dim-field">
                  <span>W</span>
                  <input
                    type="number"
                    class="photo-input photo-input-mono"
                    min={1}
                    max={8192}
                    value={customWidth()}
                    aria-label="Canvas width"
                    onInput={(e) => setCustomWidth(Number(e.currentTarget.value))}
                  />
                </label>

                <label class="photo-dim-field">
                  <span>H</span>
                  <input
                    type="number"
                    class="photo-input photo-input-mono"
                    min={1}
                    max={8192}
                    value={customHeight()}
                    aria-label="Canvas height"
                    onInput={(e) => setCustomHeight(Number(e.currentTarget.value))}
                  />
                </label>

                <div class="photo-segmented" role="group" aria-label="Canvas background">
                  <For each={BG_OPTIONS}>
                    {(opt) => (
                      <button
                        type="button"
                        classList={{
                          'photo-segmented-btn': true,
                          'is-active': canvasBg() === opt.value,
                        }}
                        onClick={() => setCanvasBg(opt.value)}
                      >
                        {opt.label}
                      </button>
                    )}
                  </For>
                </div>

                <label class="photo-checkbox">
                  <input
                    type="checkbox"
                    checked={gridEnabled()}
                    onChange={(e) => setGridEnabled(e.currentTarget.checked)}
                  />
                  <span>Pixel Grid (16px)</span>
                </label>

                <button
                  type="button"
                  class="photo-btn photo-btn-primary"
                  style={{ 'margin-left': 'auto' }}
                  data-testid="photo-create-custom"
                  onClick={handleCreateCustom}
                >
                  <Plus size={13} />
                  <span>Create Canvas</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};

export default QuickStartView;

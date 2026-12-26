import {
  type Component,
  createEffect,
  createMemo,
  createSignal,
  For,
  Show,
} from 'solid-js';
import Copy from 'lucide-solid/icons/copy';
import Cpu from 'lucide-solid/icons/cpu';
import Eye from 'lucide-solid/icons/eye';
import EyeOff from 'lucide-solid/icons/eye-off';
import Layers from 'lucide-solid/icons/layers';
import Lock from 'lucide-solid/icons/lock';
import LockOpen from 'lucide-solid/icons/lock-open';
import Merge from 'lucide-solid/icons/merge';
import Plus from 'lucide-solid/icons/plus';
import Scissors from 'lucide-solid/icons/scissors';
import Trash from 'lucide-solid/icons/trash';
import { hexToRgba, hsvToRgb, rgbaToHex, rgbToHsv } from '../engine/canvasEngine';
import { rmbgModelStatus } from '../services/photoApi';
import {
  activeLayer,
  activeTool,
  addLayer,
  bgColor,
  bgParams,
  duplicateLayer,
  fgColor,
  historyLabels,
  mergeLayerDown,
  photoDoc,
  removeLayer,
  selectLayer,
  setBgColor,
  setBgParams,
  setFgColor,
  toggleLayerLock,
  toggleLayerVisibility,
  updateLayerProps,
} from '../stores/photoStore';
import type { BlendMode, RmbgModelStatus } from '../types/photo';

export interface InspectorPanelProps {
  onTrimBounds?: () => void;
  onClearBgKey?: () => void;
  rmbgStatus?: RmbgModelStatus | null;
}

const BLEND_MODES: { value: BlendMode; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' },
];

const HEX_PATTERN = /^#?[0-9a-fA-F]{6}$/;

export const InspectorPanel: Component<InspectorPanelProps> = (props) => {
  const [hue, setHue] = createSignal(0);
  const [sat, setSat] = createSignal(0);
  const [val, setVal] = createSignal(1);
  const [hexDraft, setHexDraft] = createSignal(fgColor().toUpperCase());
  const [fetchedRmbg, setFetchedRmbg] = createSignal<RmbgModelStatus | null>(null);

  let svFieldRef: HTMLDivElement | undefined;
  let hueBarRef: HTMLDivElement | undefined;

  const isBgRemovalMode = createMemo(() => {
    const tool = activeTool();
    return tool === 'wand' || tool === 'colorkey';
  });

  createEffect(() => {
    const current = fgColor();
    const [r, g, b] = hexToRgba(current);
    const [h, s, v] = rgbToHsv(r, g, b);
    if (s > 0.01) {
      setHue(h);
    }
    setSat(s);
    setVal(v);
    setHexDraft(current.toUpperCase());
  });

  createEffect(() => {
    if (props.rmbgStatus !== undefined) return;
    if (!isBgRemovalMode()) return;
    let active = true;
    rmbgModelStatus()
      .then((status) => {
        if (active) setFetchedRmbg(status);
      })
      .catch(() => {
        // Ignore IPC errors in browser/test environments.
      });
    return () => {
      active = false;
    };
  });

  const resolvedRmbg = createMemo(() =>
    props.rmbgStatus !== undefined ? props.rmbgStatus : fetchedRmbg(),
  );

  const fgRgb = createMemo(() => hexToRgba(fgColor()));

  const pureHueHex = createMemo(() => {
    const [r, g, b] = hsvToRgb(hue(), 1, 1);
    return rgbaToHex(r, g, b);
  });

  const applyHsv = (h: number, s: number, v: number) => {
    setHue(h);
    setSat(s);
    setVal(v);
    const [r, g, b] = hsvToRgb(h, s, v);
    setFgColor(rgbaToHex(r, g, b));
  };

  const updateSvFromPointer = (clientX: number, clientY: number) => {
    if (!svFieldRef) return;
    const rect = svFieldRef.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nextSat = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const nextVal = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    applyHsv(hue(), nextSat, nextVal);
  };

  const updateHueFromPointer = (clientX: number) => {
    if (!hueBarRef) return;
    const rect = hueBarRef.getBoundingClientRect();
    if (rect.width <= 0) return;
    const nextHue = Math.max(0, Math.min(360, ((clientX - rect.left) / rect.width) * 360));
    applyHsv(nextHue, sat(), val());
  };

  const handleHexInput = (raw: string) => {
    setHexDraft(raw);
    if (HEX_PATTERN.test(raw.trim())) {
      const normalized = raw.trim().startsWith('#') ? raw.trim() : `#${raw.trim()}`;
      setFgColor(normalized.toLowerCase());
    }
  };

  const handleSwapColors = () => {
    const prevFg = fgColor();
    setFgColor(bgColor());
    setBgColor(prevFg);
  };

  const updateBg = (patch: Partial<ReturnType<typeof bgParams>>) => {
    setBgParams((prev) => ({ ...prev, ...patch }));
  };

  const reversedLayers = createMemo(() => {
    const doc = photoDoc();
    if (!doc) return [];
    return [...doc.layers].reverse();
  });

  const recentHistory = createMemo(() => {
    const items = historyLabels();
    return items.slice(-6).reverse();
  });

  const activeLayerIndex = createMemo(() => {
    const doc = photoDoc();
    const layer = activeLayer();
    if (!doc || !layer) return -1;
    return doc.layers.findIndex((item) => item.id === layer.id);
  });

  return (
    <aside class="photo-inspector" data-testid="photo-inspector">
      <Show
        when={isBgRemovalMode()}
        fallback={
          <section class="photo-inspector-section" data-testid="photo-color-section">
            <div class="photo-inspector-head">
              <span class="photo-section-label">Color</span>
              <span class="photo-mono" style={{ color: 'var(--photo-muted)' }}>
                {fgRgb()[0]} {fgRgb()[1]} {fgRgb()[2]}
              </span>
            </div>

            <div
              ref={svFieldRef}
              class="photo-sv-field"
              style={{ 'background-color': pureHueHex() }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                updateSvFromPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (e.buttons !== 1) return;
                updateSvFromPointer(e.clientX, e.clientY);
              }}
            >
              <div class="photo-sv-white" />
              <div class="photo-sv-black" />
              <div
                class="photo-sv-handle"
                style={{
                  left: `${sat() * 100}%`,
                  top: `${(1 - val()) * 100}%`,
                }}
              />
            </div>

            <div
              ref={hueBarRef}
              class="photo-hue-bar"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                updateHueFromPointer(e.clientX);
              }}
              onPointerMove={(e) => {
                if (e.buttons !== 1) return;
                updateHueFromPointer(e.clientX);
              }}
            >
              <div class="photo-hue-handle" style={{ left: `${(hue() / 360) * 100}%` }} />
            </div>

            <div class="photo-color-row">
              <button
                type="button"
                class="photo-swatch-pair"
                title="Swap foreground and background colors"
                onClick={handleSwapColors}
              >
                <span
                  class="photo-swatch-pair-bg"
                  style={{ 'background-color': bgColor() }}
                />
                <span
                  class="photo-swatch-pair-fg"
                  style={{ 'background-color': fgColor() }}
                />
              </button>

              <input
                type="text"
                class="photo-input photo-input-mono"
                style={{ flex: '1', 'min-width': '0' }}
                value={hexDraft()}
                aria-label="Foreground hex color"
                spellcheck={false}
                onInput={(e) => handleHexInput(e.currentTarget.value)}
                onBlur={() => setHexDraft(fgColor().toUpperCase())}
              />
            </div>
          </section>
        }
      >
        <section class="photo-inspector-section" data-testid="photo-bg-removal-section">
          <div class="photo-inspector-head">
            <span class="photo-section-label">Background Removal</span>
            <span class="photo-mono" style={{ color: 'var(--photo-muted)' }}>
              {activeTool() === 'wand' ? 'Wand' : 'Color-Key'}
            </span>
          </div>

          <div class="photo-inspector-row">
            <span style={{ color: 'var(--photo-muted)', 'font-size': '11px' }}>Sampled Key</span>
            <div class="photo-key-swatch-wrap">
              <div class="photo-key-swatch photo-checkerboard-sm">
                <div
                  class="photo-key-swatch-fill"
                  style={{ 'background-color': bgParams().targetColor ?? 'transparent' }}
                />
              </div>
              <span class="photo-mono" style={{ color: 'var(--photo-text)' }}>
                {(bgParams().targetColor ?? 'AUTO').toUpperCase()}
              </span>
              <Show when={bgParams().targetColor}>
                <button
                  type="button"
                  class="photo-btn photo-btn-sm"
                  onClick={() => props.onClearBgKey?.()}
                >
                  Reset
                </button>
              </Show>
            </div>
          </div>

          <label class="photo-inspector-field">
            <span class="photo-inspector-field-label">
              <span>Tolerance</span>
              <span class="photo-mono" style={{ color: 'var(--photo-text)' }}>
                {bgParams().tolerance}
              </span>
            </span>
            <input
              type="range"
              class="photo-slider"
              min={0}
              max={255}
              value={bgParams().tolerance}
              aria-label="Background tolerance"
              onInput={(e) => updateBg({ tolerance: Number(e.currentTarget.value) })}
            />
          </label>

          <label class="photo-inspector-field">
            <span class="photo-inspector-field-label">
              <span>Edge Feather</span>
              <span class="photo-mono" style={{ color: 'var(--photo-text)' }}>
                {bgParams().feather}px
              </span>
            </span>
            <input
              type="range"
              class="photo-slider"
              min={0}
              max={32}
              value={bgParams().feather}
              aria-label="Edge feather"
              onInput={(e) => updateBg({ feather: Number(e.currentTarget.value) })}
            />
          </label>

          <div class="photo-inspector-row">
            <label class="photo-checkbox">
              <input
                type="checkbox"
                checked={bgParams().contiguous}
                onChange={(e) => updateBg({ contiguous: e.currentTarget.checked })}
              />
              <span>Contiguous</span>
            </label>
            <label class="photo-checkbox">
              <input
                type="checkbox"
                checked={bgParams().antiAlias}
                onChange={(e) => updateBg({ antiAlias: e.currentTarget.checked })}
              />
              <span>Anti-alias</span>
            </label>
          </div>

          <button
            type="button"
            class="photo-btn"
            style={{ width: '100%' }}
            data-testid="photo-trim-bounds-btn"
            onClick={() => props.onTrimBounds?.()}
          >
            <Scissors size={13} />
            <span>Trim Transparent Bounds</span>
          </button>

          <div class="photo-onnx-slot" data-testid="photo-onnx-phase2-slot">
            <div class="photo-onnx-header">
              <span class="photo-onnx-title">
                <Cpu size={12} />
                <span>Local AI Cutout</span>
              </span>
              <span class="photo-onnx-meta">ONNX · RMBG-1.4</span>
            </div>
            <button
              type="button"
              class="photo-btn"
              style={{ width: '100%' }}
              disabled
              title="Phase 2: Offline ONNX model download is not enabled in v0.1"
            >
              Download Model (44 MB)
            </button>
            <span class="photo-onnx-meta">
              {resolvedRmbg()?.installed
                ? `Installed · ${resolvedRmbg()?.modelName}`
                : 'Faza 2 · Offline ONNX runtime pending'}
            </span>
          </div>
        </section>
      </Show>

      <section class="photo-inspector-section is-grow" data-testid="photo-layers-section">
        <div class="photo-inspector-head">
          <span class="photo-section-label" style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px' }}>
            <Layers size={11} />
            <span>Layers</span>
          </span>
          <span class="photo-mono" style={{ color: 'var(--photo-muted)' }}>
            {photoDoc()?.layers.length ?? 0}
          </span>
        </div>

        <div class="photo-layer-controls">
          <select
            class="photo-select"
            aria-label="Layer blend mode"
            disabled={!activeLayer()}
            value={activeLayer()?.blendMode ?? 'normal'}
            onChange={(e) => {
              const layer = activeLayer();
              if (!layer) return;
              updateLayerProps(layer.id, { blendMode: e.currentTarget.value as BlendMode });
            }}
          >
            <For each={BLEND_MODES}>
              {(mode) => <option value={mode.value}>{mode.label}</option>}
            </For>
          </select>

          <div class="photo-layer-opacity-wrap">
            <input
              type="number"
              class="photo-input photo-input-mono"
              min={0}
              max={100}
              aria-label="Layer opacity"
              disabled={!activeLayer()}
              value={Math.round((activeLayer()?.opacity ?? 1) * 100)}
              onInput={(e) => {
                const layer = activeLayer();
                if (!layer) return;
                const clamped = Math.max(0, Math.min(100, Number(e.currentTarget.value)));
                updateLayerProps(layer.id, { opacity: clamped / 100 });
              }}
            />
            <span class="photo-mono" style={{ color: 'var(--photo-muted)' }}>
              %
            </span>
          </div>
        </div>

        <div class="photo-layer-list">
          <For each={reversedLayers()}>
            {(layer) => {
              const isSelected = () => activeLayer()?.id === layer.id;
              return (
                <div
                  classList={{
                    'photo-layer-row': true,
                    'is-selected': isSelected(),
                  }}
                  role="button"
                  tabIndex={0}
                  onClick={() => selectLayer(layer.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      selectLayer(layer.id);
                    }
                  }}
                >
                  <button
                    type="button"
                    classList={{ 'photo-layer-toggle': true, 'is-off': !layer.visible }}
                    title={layer.visible ? 'Hide layer' : 'Show layer'}
                    aria-label={layer.visible ? 'Hide layer' : 'Show layer'}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleLayerVisibility(layer.id);
                    }}
                  >
                    <Show when={layer.visible} fallback={<EyeOff size={12} />}>
                      <Eye size={12} />
                    </Show>
                  </button>

                  <span class="photo-layer-thumb photo-checkerboard-sm">
                    <Show when={layer.dataUrl}>
                      {(src) => <img src={src()} alt={layer.name} />}
                    </Show>
                  </span>

                  <span class="photo-layer-info" title={`${layer.width}x${layer.height} px`}>
                    <span class="photo-layer-name">{layer.name}</span>
                    <Show when={layer.blendMode !== 'normal' || layer.opacity < 1}>
                      <span class="photo-layer-sub">
                        {layer.blendMode} · {Math.round(layer.opacity * 100)}%
                      </span>
                    </Show>
                  </span>

                  <button
                    type="button"
                    classList={{ 'photo-layer-toggle': true, 'is-off': !layer.locked }}
                    title={layer.locked ? 'Unlock layer' : 'Lock layer'}
                    aria-label={layer.locked ? 'Unlock layer' : 'Lock layer'}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleLayerLock(layer.id);
                    }}
                  >
                    <Show when={layer.locked} fallback={<LockOpen size={11} />}>
                      <Lock size={11} />
                    </Show>
                  </button>
                </div>
              );
            }}
          </For>
        </div>

        <div class="photo-layer-footer">
          <button
            type="button"
            class="photo-btn photo-btn-sm photo-btn-icon"
            title="New layer"
            aria-label="New layer"
            onClick={() => addLayer()}
          >
            <Plus size={12} />
          </button>
          <button
            type="button"
            class="photo-btn photo-btn-sm photo-btn-icon"
            title="Duplicate layer"
            aria-label="Duplicate layer"
            disabled={!activeLayer()}
            onClick={() => {
              const layer = activeLayer();
              if (layer) duplicateLayer(layer.id);
            }}
          >
            <Copy size={11} />
          </button>
          <button
            type="button"
            class="photo-btn photo-btn-sm photo-btn-icon"
            title="Merge down"
            aria-label="Merge down"
            disabled={activeLayerIndex() <= 0}
            onClick={() => {
              const layer = activeLayer();
              if (layer) mergeLayerDown(layer.id);
            }}
          >
            <Merge size={12} />
          </button>
          <button
            type="button"
            class="photo-btn photo-btn-sm photo-btn-icon photo-btn-danger"
            title="Delete layer"
            aria-label="Delete layer"
            disabled={(photoDoc()?.layers.length ?? 0) <= 1 || !activeLayer()}
            onClick={() => {
              const layer = activeLayer();
              if (layer) removeLayer(layer.id);
            }}
          >
            <Trash size={11} />
          </button>
        </div>
      </section>

      <section class="photo-inspector-section" data-testid="photo-history-section">
        <div class="photo-inspector-head">
          <span class="photo-section-label">History</span>
          <span class="photo-mono" style={{ color: 'var(--photo-muted)' }}>
            {historyLabels().length}
          </span>
        </div>

        <div class="photo-history-list">
          <Show
            when={recentHistory().length > 0}
            fallback={
              <div class="photo-history-row">
                <span>Document opened</span>
                <span class="photo-history-index">0</span>
              </div>
            }
          >
            <For each={recentHistory()}>
              {(label, idx) => (
                <div
                  classList={{
                    'photo-history-row': true,
                    'is-latest': idx() === 0,
                  }}
                >
                  <span>{label}</span>
                  <span class="photo-history-index">{historyLabels().length - idx()}</span>
                </div>
              )}
            </For>
          </Show>
        </div>
      </section>
    </aside>
  );
};

export default InspectorPanel;

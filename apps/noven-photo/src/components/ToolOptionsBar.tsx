import { type Component, For, Match, Show, Switch } from 'solid-js';
import ArrowLeftRight from 'lucide-solid/icons/arrow-left-right';
import ArrowUpDown from 'lucide-solid/icons/arrow-up-down';
import Bold from 'lucide-solid/icons/bold';
import Check from 'lucide-solid/icons/check';
import Circle from 'lucide-solid/icons/circle';
import Grid3x3 from 'lucide-solid/icons/grid-3x3';
import RotateCw from 'lucide-solid/icons/rotate-cw';
import Scissors from 'lucide-solid/icons/scissors';
import Slash from 'lucide-solid/icons/slash';
import Square from 'lucide-solid/icons/square';
import Trash from 'lucide-solid/icons/trash';
import X from 'lucide-solid/icons/x';
import {
  activeTool,
  bgParams,
  brushHardness,
  brushOpacity,
  brushSize,
  fgColor,
  pixelGrid,
  selection,
  setActiveTool,
  setBgParams,
  setBrushHardness,
  setBrushOpacity,
  setBrushSize,
  setPixelGrid,
  setShapeKind,
  shapeKind,
} from '../stores/photoStore';
import type { ShapeKind } from '../types/photo';

export interface ToolOptionsBarProps {
  onRotate90?: () => void;
  onFlipH?: () => void;
  onFlipV?: () => void;
  onTrim?: () => void;
  onClearSelection?: () => void;
  onDeleteSelection?: () => void;
  textSize?: number;
  textFont?: string;
  textBold?: boolean;
  onTextSizeChange?: (size: number) => void;
  onTextFontChange?: (font: string) => void;
  onTextBoldToggle?: () => void;
  onApplyCrop?: () => void;
  onCancelCrop?: () => void;
}

export const TEXT_FONT_OPTIONS = [
  { label: 'Inter', value: 'Inter, sans-serif' },
  { label: 'Consolas', value: 'Consolas, monospace' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Arial', value: 'Arial, sans-serif' },
] as const;

const SHAPE_OPTIONS: { kind: ShapeKind; label: string }[] = [
  { kind: 'rect', label: 'Rect' },
  { kind: 'ellipse', label: 'Ellipse' },
  { kind: 'line', label: 'Line' },
];

export const ToolOptionsBar: Component<ToolOptionsBarProps> = (props) => {
  const updateBg = (patch: Partial<ReturnType<typeof bgParams>>) => {
    setBgParams((prev) => ({ ...prev, ...patch }));
  };

  const clampTextSize = (raw: number): number => {
    if (!Number.isFinite(raw)) return 28;
    return Math.max(8, Math.min(200, Math.round(raw)));
  };

  const currentTextSize = () => props.textSize ?? 28;
  const currentTextFont = () => props.textFont ?? 'Inter, sans-serif';
  const currentTextBold = () => props.textBold ?? false;

  return (
    <div class="photo-options-bar" data-testid="photo-tool-options-bar">
      <div class="photo-options-section">
        <Switch
          fallback={
            <div class="photo-options-section">
              <span class="photo-section-label">{activeTool().toUpperCase()}</span>
              <span class="photo-divider-v" />
              <span class="photo-mono" style={{ color: 'var(--photo-muted)' }}>
                {activeTool() === 'move' && 'Drag canvas with Space+drag or pan view (V)'}
                {activeTool() === 'eyedropper' && 'Click pixel to sample foreground color (I)'}
              </span>
            </div>
          }
        >
          <Match when={activeTool() === 'brush' || activeTool() === 'eraser'}>
            <div class="photo-options-section" data-testid="photo-options-brush">
              <span class="photo-section-label">
                {activeTool() === 'brush' ? 'Brush' : 'Eraser'}
              </span>
              <span class="photo-divider-v" />

              <label class="photo-options-param">
                <span>Size</span>
                <input
                  type="range"
                  class="photo-slider"
                  min={1}
                  max={128}
                  value={brushSize()}
                  aria-label="Brush size"
                  onInput={(e) => setBrushSize(Number(e.currentTarget.value))}
                />
                <span class="photo-options-value">{brushSize()}px</span>
              </label>

              <label class="photo-options-param">
                <span>Hardness</span>
                <input
                  type="range"
                  class="photo-slider"
                  min={0}
                  max={100}
                  value={Math.round(brushHardness() * 100)}
                  aria-label="Brush hardness"
                  onInput={(e) => setBrushHardness(Number(e.currentTarget.value) / 100)}
                />
                <span class="photo-options-value">{Math.round(brushHardness() * 100)}%</span>
              </label>

              <label class="photo-options-param">
                <span>Opacity</span>
                <input
                  type="range"
                  class="photo-slider"
                  min={1}
                  max={100}
                  value={Math.round(brushOpacity() * 100)}
                  aria-label="Brush opacity"
                  onInput={(e) => setBrushOpacity(Number(e.currentTarget.value) / 100)}
                />
                <span class="photo-options-value">{Math.round(brushOpacity() * 100)}%</span>
              </label>

              <Show when={activeTool() === 'brush'}>
                <span class="photo-divider-v" />
                <div class="photo-options-param">
                  <span
                    class="photo-swatch-inline"
                    style={{ 'background-color': fgColor() }}
                    title={`Foreground ${fgColor()}`}
                  />
                  <span class="photo-mono" style={{ color: 'var(--photo-text)' }}>
                    {fgColor().toUpperCase()}
                  </span>
                </div>
              </Show>
            </div>
          </Match>

          <Match when={activeTool() === 'wand' || activeTool() === 'colorkey'}>
            <div class="photo-options-section" data-testid="photo-options-wand">
              <div class="photo-segmented" role="group" aria-label="Background removal mode">
                <button
                  type="button"
                  classList={{
                    'photo-segmented-btn': true,
                    'is-active': activeTool() === 'wand',
                  }}
                  onClick={() => setActiveTool('wand')}
                >
                  Magic Wand
                </button>
                <button
                  type="button"
                  classList={{
                    'photo-segmented-btn': true,
                    'is-active': activeTool() === 'colorkey',
                  }}
                  onClick={() => setActiveTool('colorkey')}
                >
                  Color-Key
                </button>
              </div>

              <span class="photo-divider-v" />

              <label class="photo-options-param">
                <span>Tolerance</span>
                <input
                  type="range"
                  class="photo-slider"
                  min={0}
                  max={255}
                  value={bgParams().tolerance}
                  aria-label="Tolerance"
                  onInput={(e) => updateBg({ tolerance: Number(e.currentTarget.value) })}
                />
                <span class="photo-options-value">{bgParams().tolerance}</span>
              </label>

              <label class="photo-options-param">
                <span>Feather</span>
                <input
                  type="range"
                  class="photo-slider"
                  min={0}
                  max={32}
                  value={bgParams().feather}
                  aria-label="Edge feather"
                  onInput={(e) => updateBg({ feather: Number(e.currentTarget.value) })}
                />
                <span class="photo-options-value">{bgParams().feather}px</span>
              </label>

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

              <button
                type="button"
                class="photo-btn photo-btn-sm"
                onClick={() => props.onClearSelection?.()}
              >
                Clear
              </button>
            </div>
          </Match>

          <Match when={activeTool() === 'shape'}>
            <div class="photo-options-section" data-testid="photo-options-shape">
              <span class="photo-section-label">Shape</span>
              <div class="photo-segmented" role="group" aria-label="Shape kind">
                <For each={SHAPE_OPTIONS}>
                  {(item) => (
                    <button
                      type="button"
                      classList={{
                        'photo-segmented-btn': true,
                        'is-active': shapeKind() === item.kind,
                      }}
                      onClick={() => setShapeKind(item.kind)}
                    >
                      <Switch>
                        <Match when={item.kind === 'rect'}>
                          <Square size={11} />
                        </Match>
                        <Match when={item.kind === 'ellipse'}>
                          <Circle size={11} />
                        </Match>
                        <Match when={item.kind === 'line'}>
                          <Slash size={11} />
                        </Match>
                      </Switch>
                      <span>{item.label}</span>
                    </button>
                  )}
                </For>
              </div>

              <span class="photo-divider-v" />

              <label class="photo-options-param">
                <span>Stroke</span>
                <input
                  type="range"
                  class="photo-slider"
                  min={1}
                  max={64}
                  value={brushSize()}
                  aria-label="Stroke width"
                  onInput={(e) => setBrushSize(Number(e.currentTarget.value))}
                />
                <span class="photo-options-value">{brushSize()}px</span>
              </label>

              <label class="photo-options-param">
                <span>Opacity</span>
                <input
                  type="range"
                  class="photo-slider"
                  min={1}
                  max={100}
                  value={Math.round(brushOpacity() * 100)}
                  aria-label="Shape opacity"
                  onInput={(e) => setBrushOpacity(Number(e.currentTarget.value) / 100)}
                />
                <span class="photo-options-value">{Math.round(brushOpacity() * 100)}%</span>
              </label>

              <span
                class="photo-swatch-inline"
                style={{ 'background-color': fgColor() }}
                title={`Stroke ${fgColor()}`}
              />
            </div>
          </Match>

          <Match when={activeTool() === 'fill'}>
            <div class="photo-options-section" data-testid="photo-options-fill">
              <span class="photo-section-label">Fill</span>
              <span class="photo-divider-v" />
              <label class="photo-options-param">
                <span>Tolerance</span>
                <input
                  type="range"
                  class="photo-slider"
                  min={0}
                  max={255}
                  value={bgParams().tolerance}
                  aria-label="Fill tolerance"
                  onInput={(e) => updateBg({ tolerance: Number(e.currentTarget.value) })}
                />
                <span class="photo-options-value">{bgParams().tolerance}</span>
              </label>
              <label class="photo-checkbox">
                <input
                  type="checkbox"
                  checked={bgParams().contiguous}
                  onChange={(e) => updateBg({ contiguous: e.currentTarget.checked })}
                />
                <span>Contiguous</span>
              </label>
              <span
                class="photo-swatch-inline"
                style={{ 'background-color': fgColor() }}
                title={`Fill ${fgColor()}`}
              />
            </div>
          </Match>

          <Match when={activeTool() === 'marquee'}>
            <div class="photo-options-section" data-testid="photo-options-marquee">
              <span class="photo-section-label">Marquee</span>
              <span class="photo-divider-v" />
              <Show
                when={selection()}
                fallback={
                  <span class="photo-mono" style={{ color: 'var(--photo-muted)' }}>
                    Drag to select region
                  </span>
                }
              >
                {(sel) => (
                  <span class="photo-mono" style={{ color: 'var(--photo-text)' }}>
                    {sel().x},{sel().y} · {sel().width}x{sel().height} px
                  </span>
                )}
              </Show>
            </div>
          </Match>

          <Match when={activeTool() === 'text'}>
            <div class="photo-tool-opt-group" data-testid="photo-options-text">
              <span class="photo-section-label">Text</span>
              <span class="photo-divider-v" />

              <label class="photo-options-param">
                <span>Size</span>
                <input
                  type="range"
                  class="photo-slider"
                  min={8}
                  max={200}
                  value={currentTextSize()}
                  aria-label="Font size slider"
                  data-testid="photo-text-size-slider"
                  onInput={(e) => props.onTextSizeChange?.(clampTextSize(Number(e.currentTarget.value)))}
                />
                <input
                  type="number"
                  class="photo-input photo-input-mono photo-text-size-input"
                  min={8}
                  max={200}
                  value={currentTextSize()}
                  aria-label="Font size"
                  data-testid="photo-text-size-input"
                  onInput={(e) => props.onTextSizeChange?.(clampTextSize(Number(e.currentTarget.value)))}
                />
              </label>

              <select
                class="photo-select"
                aria-label="Font family"
                data-testid="photo-text-font-select"
                value={currentTextFont()}
                onChange={(e) => props.onTextFontChange?.(e.currentTarget.value)}
              >
                <For each={TEXT_FONT_OPTIONS}>
                  {(opt) => <option value={opt.value}>{opt.label}</option>}
                </For>
              </select>

              <button
                type="button"
                classList={{
                  'photo-btn': true,
                  'photo-btn-sm': true,
                  'photo-btn-icon': true,
                  'photo-btn-active': currentTextBold(),
                }}
                aria-label="Toggle bold text"
                aria-pressed={currentTextBold()}
                title="Bold"
                data-testid="photo-text-bold-btn"
                onClick={() => props.onTextBoldToggle?.()}
              >
                <Bold size={12} />
              </button>

              <span class="photo-divider-v" />

              <div class="photo-options-param" data-testid="photo-text-color-indicator">
                <span
                  class="photo-swatch-inline"
                  style={{ 'background-color': fgColor() }}
                  title={`Text color ${fgColor()}`}
                />
                <span class="photo-mono" style={{ color: 'var(--photo-text)' }}>
                  {fgColor().toUpperCase()}
                </span>
              </div>
            </div>
          </Match>

          <Match when={activeTool() === 'crop'}>
            <div class="photo-tool-opt-group" data-testid="photo-options-crop">
              <span class="photo-section-label">Crop</span>
              <span class="photo-divider-v" />
              <Show
                when={selection()}
                fallback={
                  <span class="photo-mono" style={{ color: 'var(--photo-muted)' }}>
                    Przeciągnij obszar przycinania
                  </span>
                }
              >
                {(sel) => (
                  <span
                    class="photo-mono"
                    data-testid="photo-crop-readout"
                    style={{ color: 'var(--photo-text)' }}
                  >
                    {sel().x},{sel().y} · {sel().width}x{sel().height} px
                  </span>
                )}
              </Show>

              <span class="photo-divider-v" />

              <button
                type="button"
                class="photo-btn photo-btn-sm photo-btn-primary"
                data-testid="photo-crop-apply-btn"
                disabled={!selection()}
                title="Przytnij płótno (Enter)"
                onClick={() => props.onApplyCrop?.()}
              >
                <Check size={12} />
                <span>Przytnij płótno (Enter)</span>
              </button>

              <button
                type="button"
                class="photo-btn photo-btn-sm"
                data-testid="photo-crop-cancel-btn"
                disabled={!selection()}
                title="Anuluj (Esc)"
                onClick={() => props.onCancelCrop?.()}
              >
                <X size={12} />
                <span>Anuluj (Esc)</span>
              </button>
            </div>
          </Match>
        </Switch>

        <Show when={selection() && activeTool() !== 'crop'}>
          <span class="photo-divider-v" />
          <button
            type="button"
            class="photo-btn photo-btn-sm photo-btn-danger"
            data-testid="photo-delete-selection-btn"
            title="Usuń zaznaczony obszar (Del)"
            onClick={() => props.onDeleteSelection?.()}
          >
            <Trash size={12} />
            <span>Usuń (Del)</span>
          </button>
          <button
            type="button"
            class="photo-btn photo-btn-sm"
            data-testid="photo-clear-selection-btn"
            title="Odznacz zaznaczenie (Esc)"
            onClick={() => props.onClearSelection?.()}
          >
            <X size={12} />
            <span>Odznacz (Esc)</span>
          </button>
        </Show>
      </div>

      <div class="photo-options-section">
        <span class="photo-divider-v" />
        <button
          type="button"
          class="photo-btn photo-btn-sm"
          title="Rotate 90° clockwise"
          onClick={() => props.onRotate90?.()}
        >
          <RotateCw size={12} />
          <span>Rotate 90°</span>
        </button>
        <button
          type="button"
          class="photo-btn photo-btn-sm"
          title="Flip horizontal"
          onClick={() => props.onFlipH?.()}
        >
          <ArrowLeftRight size={12} />
          <span>Flip H</span>
        </button>
        <button
          type="button"
          class="photo-btn photo-btn-sm"
          title="Flip vertical"
          onClick={() => props.onFlipV?.()}
        >
          <ArrowUpDown size={12} />
          <span>Flip V</span>
        </button>
        <button
          type="button"
          class="photo-btn photo-btn-sm"
          title="Trim transparent bounds"
          onClick={() => props.onTrim?.()}
        >
          <Scissors size={12} />
          <span>Trim Transparent</span>
        </button>
        <button
          type="button"
          classList={{
            'photo-btn': true,
            'photo-btn-sm': true,
            'photo-btn-active': pixelGrid(),
          }}
          title="Toggle 16px pixel grid overlay"
          onClick={() => setPixelGrid((prev) => !prev)}
        >
          <Grid3x3 size={12} />
          <span>Pixel Grid 16px</span>
        </button>
      </div>
    </div>
  );
};

export default ToolOptionsBar;

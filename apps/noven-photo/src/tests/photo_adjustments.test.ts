import { createComponent } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockApplyColorAdjustments = vi.fn(
  (
    src: Uint8ClampedArray,
    _adj: { brightness: number; contrast: number; saturation: number; hueShift: number },
  ) => new Uint8ClampedArray(src),
);
const mockApplyBoxBlur = vi.fn(
  (src: Uint8ClampedArray, _width: number, _height: number, _radius: number) =>
    new Uint8ClampedArray(src),
);
const mockApplyGrayscale = vi.fn((src: Uint8ClampedArray) => new Uint8ClampedArray(src));
const mockApplyInvert = vi.fn((src: Uint8ClampedArray) => new Uint8ClampedArray(src));
const mockResizeBuffer = vi.fn(
  (
    _src: Uint8ClampedArray,
    _srcW: number,
    _srcH: number,
    dstW: number,
    dstH: number,
    _mode?: 'nearest' | 'bilinear',
  ) => new Uint8ClampedArray(dstW * dstH * 4),
);

vi.mock('../engine/canvasEngine', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    applyColorAdjustments: (
      src: Uint8ClampedArray,
      adj: { brightness: number; contrast: number; saturation: number; hueShift: number },
    ) => mockApplyColorAdjustments(src, adj),
    applyBoxBlur: (src: Uint8ClampedArray, width: number, height: number, radius: number) =>
      mockApplyBoxBlur(src, width, height, radius),
    applyGrayscale: (src: Uint8ClampedArray) => mockApplyGrayscale(src),
    applyInvert: (src: Uint8ClampedArray) => mockApplyInvert(src),
    resizeBuffer: (
      src: Uint8ClampedArray,
      srcW: number,
      srcH: number,
      dstW: number,
      dstH: number,
      mode?: 'nearest' | 'bilinear',
    ) => mockResizeBuffer(src, srcW, srcH, dstW, dstH, mode),
  };
});

import { InspectorPanel } from '../components/InspectorPanel';
import { StudioWorkspace } from '../components/StudioWorkspace';
import {
  activeTool,
  addLayer,
  historyLabels,
  newDocument,
  photoDoc,
  redo,
  selection,
  setActiveTool,
  setSelection,
  toggleLayerLock,
  undo,
} from '../stores/photoStore';

let dispose: (() => void) | null = null;
let container: HTMLDivElement;

function mount(factory: () => ReturnType<typeof createComponent>): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  dispose = render(factory, container);
}

beforeEach(() => {
  mockApplyColorAdjustments.mockClear();
  mockApplyBoxBlur.mockClear();
  mockApplyGrayscale.mockClear();
  mockApplyInvert.mockClear();
  mockResizeBuffer.mockClear();
  newDocument('adjust.png', 200, 100, 'transparent');
  setActiveTool('brush');
  setSelection(null);
});

afterEach(() => {
  if (dispose) {
    dispose();
    dispose = null;
  }
  if (container?.parentNode) {
    container.parentNode.removeChild(container);
  }
});

describe('InspectorPanel Adjustments, Filters & Resize UI', () => {
  it('toggles Korekcja i Filtry, applies/resets adjustments, fires quick filters, and stops keydown propagation on numeric inputs', () => {
    const onApplyAdjustments = vi.fn();
    const onApplyFilter = vi.fn();

    mount(() =>
      createComponent(InspectorPanel, {
        onApplyAdjustments,
        onApplyFilter,
      }),
    );

    const toggle = container.querySelector(
      '[data-testid="photo-adjustments-toggle"]',
    ) as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('[data-testid="photo-adjustments-body"]')).toBeNull();

    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    const brightnessInput = container.querySelector(
      '[data-testid="photo-adj-brightness-input"]',
    ) as HTMLInputElement;
    const contrastSlider = container.querySelector(
      '[data-testid="photo-adj-contrast"]',
    ) as HTMLInputElement;
    const saturationSlider = container.querySelector(
      '[data-testid="photo-adj-saturation"]',
    ) as HTMLInputElement;
    const hueSlider = container.querySelector('[data-testid="photo-adj-hue"]') as HTMLInputElement;
    const blurSlider = container.querySelector('[data-testid="photo-adj-blur"]') as HTMLInputElement;

    const keySpy = vi.fn();
    window.addEventListener('keydown', keySpy);
    brightnessInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));
    expect(keySpy).not.toHaveBeenCalled();
    window.removeEventListener('keydown', keySpy);

    brightnessInput.value = '25';
    brightnessInput.dispatchEvent(new Event('input', { bubbles: true }));
    contrastSlider.value = '-15';
    contrastSlider.dispatchEvent(new Event('input', { bubbles: true }));
    saturationSlider.value = '40';
    saturationSlider.dispatchEvent(new Event('input', { bubbles: true }));
    hueSlider.value = '90';
    hueSlider.dispatchEvent(new Event('input', { bubbles: true }));
    blurSlider.value = '3';
    blurSlider.dispatchEvent(new Event('input', { bubbles: true }));

    (container.querySelector('[data-testid="photo-adj-apply-btn"]') as HTMLButtonElement).click();
    expect(onApplyAdjustments).toHaveBeenCalledWith(
      { brightness: 25, contrast: -15, saturation: 40, hueShift: 90 },
      3,
    );

    (container.querySelector('[data-testid="photo-adj-reset-btn"]') as HTMLButtonElement).click();
    expect(brightnessInput.value).toBe('0');
    expect(contrastSlider.value).toBe('0');
    expect(saturationSlider.value).toBe('0');
    expect(hueSlider.value).toBe('0');
    expect(blurSlider.value).toBe('0');

    (container.querySelector('[data-testid="photo-filter-grayscale-btn"]') as HTMLButtonElement).click();
    (container.querySelector('[data-testid="photo-filter-invert-btn"]') as HTMLButtonElement).click();
    expect(onApplyFilter).toHaveBeenNthCalledWith(1, 'grayscale');
    expect(onApplyFilter).toHaveBeenNthCalledWith(2, 'invert');
  });

  it('maintains aspect ratio when locked, allows free resize when unlocked, and calls onResizeImage', () => {
    const onResizeImage = vi.fn();

    mount(() => createComponent(InspectorPanel, { onResizeImage }));

    (container.querySelector('[data-testid="photo-resize-toggle"]') as HTMLButtonElement).click();

    const widthInput = container.querySelector(
      '[data-testid="photo-resize-width-input"]',
    ) as HTMLInputElement;
    const heightInput = container.querySelector(
      '[data-testid="photo-resize-height-input"]',
    ) as HTMLInputElement;
    const lockBtn = container.querySelector(
      '[data-testid="photo-resize-lock-btn"]',
    ) as HTMLButtonElement;
    const modeSelect = container.querySelector(
      '[data-testid="photo-resize-mode-select"]',
    ) as HTMLSelectElement;

    expect(widthInput.value).toBe('200');
    expect(heightInput.value).toBe('100');
    expect(lockBtn.getAttribute('aria-pressed')).toBe('true');

    widthInput.value = '400';
    widthInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(heightInput.value).toBe('200');

    lockBtn.click();
    expect(lockBtn.getAttribute('aria-pressed')).toBe('false');
    heightInput.value = '300';
    heightInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(widthInput.value).toBe('400');

    modeSelect.value = 'nearest';
    modeSelect.dispatchEvent(new Event('change', { bubbles: true }));

    const keySpy = vi.fn();
    window.addEventListener('keydown', keySpy);
    widthInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', bubbles: true }));
    expect(keySpy).not.toHaveBeenCalled();
    window.removeEventListener('keydown', keySpy);

    (container.querySelector('[data-testid="photo-resize-apply-btn"]') as HTMLButtonElement).click();
    expect(onResizeImage).toHaveBeenCalledWith(400, 300, 'nearest');
    expect(container.querySelector('[data-testid="photo-resize-panel"]')).toBeNull();
  });

  it('disables Move Up on top layer and Move Down on bottom layer and reports direction correctly', () => {
    const baseId = photoDoc()!.layers[0].id;
    const topLayer = addLayer('Top')!;
    const onReorderLayer = vi.fn();

    mount(() => createComponent(InspectorPanel, { onReorderLayer }));

    const topUpBtn = container.querySelector(
      `[data-testid="photo-layer-up-${topLayer.id}"]`,
    ) as HTMLButtonElement;
    const topDownBtn = container.querySelector(
      `[data-testid="photo-layer-down-${topLayer.id}"]`,
    ) as HTMLButtonElement;
    const baseUpBtn = container.querySelector(
      `[data-testid="photo-layer-up-${baseId}"]`,
    ) as HTMLButtonElement;
    const baseDownBtn = container.querySelector(
      `[data-testid="photo-layer-down-${baseId}"]`,
    ) as HTMLButtonElement;

    expect(topUpBtn.disabled).toBe(true);
    expect(topDownBtn.disabled).toBe(false);
    expect(baseUpBtn.disabled).toBe(false);
    expect(baseDownBtn.disabled).toBe(true);

    topDownBtn.click();
    baseUpBtn.click();
    expect(onReorderLayer).toHaveBeenNthCalledWith(1, topLayer.id, 'down');
    expect(onReorderLayer).toHaveBeenNthCalledWith(2, baseId, 'up');
  });
});

describe('StudioWorkspace adjustments, filters, reorder & resize integration', () => {
  it('applies adjustments/blur with single Undo snapshot, respects locked layers, and applies quick filters', () => {
    mount(() => createComponent(StudioWorkspace, { onOpenExport: vi.fn() }));

    (container.querySelector('[data-testid="photo-adjustments-toggle"]') as HTMLButtonElement).click();

    const brightnessInput = container.querySelector(
      '[data-testid="photo-adj-brightness-input"]',
    ) as HTMLInputElement;
    const blurInput = container.querySelector(
      '[data-testid="photo-adj-blur-input"]',
    ) as HTMLInputElement;

    // Single-letter shortcut must NOT change tool while typing
    brightnessInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));
    expect(activeTool()).toBe('brush');

    brightnessInput.value = '10';
    brightnessInput.dispatchEvent(new Event('input', { bubbles: true }));
    blurInput.value = '2';
    blurInput.dispatchEvent(new Event('input', { bubbles: true }));

    (container.querySelector('[data-testid="photo-adj-apply-btn"]') as HTMLButtonElement).click();
    expect(mockApplyColorAdjustments).toHaveBeenCalledOnce();
    expect(mockApplyBoxBlur).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), 200, 100, 2);
    expect(historyLabels()).toEqual(['Color Adjustments']);

    // Blur-only pushes 'Blur'
    (container.querySelector('[data-testid="photo-adj-reset-btn"]') as HTMLButtonElement).click();
    blurInput.value = '4';
    blurInput.dispatchEvent(new Event('input', { bubbles: true }));
    (container.querySelector('[data-testid="photo-adj-apply-btn"]') as HTMLButtonElement).click();
    expect(historyLabels()).toEqual(['Color Adjustments', 'Blur']);

    // Quick filters
    (container.querySelector('[data-testid="photo-filter-grayscale-btn"]') as HTMLButtonElement).click();
    expect(mockApplyGrayscale).toHaveBeenCalledOnce();
    (container.querySelector('[data-testid="photo-filter-invert-btn"]') as HTMLButtonElement).click();
    expect(mockApplyInvert).toHaveBeenCalledOnce();
    expect(historyLabels()).toEqual(['Color Adjustments', 'Blur', 'Grayscale', 'Invert']);

    // Locked layer disables controls and prevents edits
    toggleLayerLock(photoDoc()!.activeLayerId!);
    expect(
      (container.querySelector('[data-testid="photo-filter-grayscale-btn"]') as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (container.querySelector('[data-testid="photo-adj-apply-btn"]') as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('reorders layers in doc index order and resizes all layers with Undo/Redo', () => {
    const baseId = photoDoc()!.layers[0].id;
    const midLayer = addLayer('Middle')!;
    const topLayer = addLayer('Top')!;
    setSelection({ x: 5, y: 5, width: 20, height: 20 });

    mount(() => createComponent(StudioWorkspace, { onOpenExport: vi.fn() }));

    // Visual order: [Top, Middle, Background]; doc order: [Background(0), Middle(1), Top(2)]
    (
      container.querySelector(`[data-testid="photo-layer-down-${topLayer.id}"]`) as HTMLButtonElement
    ).click();
    expect(photoDoc()!.layers.map((l) => l.id)).toEqual([baseId, topLayer.id, midLayer.id]);

    (
      container.querySelector(`[data-testid="photo-layer-up-${baseId}"]`) as HTMLButtonElement
    ).click();
    expect(photoDoc()!.layers.map((l) => l.id)).toEqual([topLayer.id, baseId, midLayer.id]);

    // Resize all 3 layers via UI
    (container.querySelector('[data-testid="photo-resize-toggle"]') as HTMLButtonElement).click();
    const widthInput = container.querySelector(
      '[data-testid="photo-resize-width-input"]',
    ) as HTMLInputElement;
    widthInput.value = '100';
    widthInput.dispatchEvent(new Event('input', { bubbles: true }));
    (container.querySelector('[data-testid="photo-resize-apply-btn"]') as HTMLButtonElement).click();

    expect(mockResizeBuffer).toHaveBeenCalledTimes(3);
    expect(photoDoc()!.width).toBe(100);
    expect(photoDoc()!.height).toBe(50);
    expect(photoDoc()!.layers.every((l) => l.width === 100 && l.height === 50)).toBe(true);
    expect(selection()).toBeNull();
    expect(historyLabels().at(-1)).toBe('Resize Image');

    // Undo / Redo restores dimensions
    expect(undo()).toBe(true);
    expect(photoDoc()!.width).toBe(200);
    expect(photoDoc()!.height).toBe(100);
    expect(redo()).toBe(true);
    expect(photoDoc()!.width).toBe(100);
    expect(photoDoc()!.height).toBe(50);
  });
});

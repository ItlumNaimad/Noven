import { createComponent } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockCropBufferToRect = vi.fn(
  (
    src: Uint8ClampedArray,
    srcWidth: number,
    srcHeight: number,
    rect: { x: number; y: number; width: number; height: number },
  ) => {
    const out = new Uint8ClampedArray(rect.width * rect.height * 4);
    for (let y = 0; y < rect.height; y++) {
      for (let x = 0; x < rect.width; x++) {
        const sx = rect.x + x;
        const sy = rect.y + y;
        if (sx < 0 || sy < 0 || sx >= srcWidth || sy >= srcHeight) continue;
        const si = (sy * srcWidth + sx) * 4;
        const di = (y * rect.width + x) * 4;
        out[di] = src[si];
        out[di + 1] = src[si + 1];
        out[di + 2] = src[si + 2];
        out[di + 3] = src[si + 3];
      }
    }
    return { data: out, width: rect.width, height: rect.height };
  },
);

const mockRasterizeTextToBuffer = vi.fn(
  (
    width: number,
    height: number,
    _text: string,
    _x: number,
    _y: number,
    _opts: { fontSize: number; fontFamily: string; color: string; bold?: boolean },
  ) => {
    const out = new Uint8ClampedArray(width * height * 4);
    out[0] = 255;
    out[3] = 255;
    return out;
  },
);

vi.mock('../engine/canvasEngine', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    cropBufferToRect: (
      src: Uint8ClampedArray,
      srcWidth: number,
      srcHeight: number,
      rect: { x: number; y: number; width: number; height: number },
    ) => mockCropBufferToRect(src, srcWidth, srcHeight, rect),
    rasterizeTextToBuffer: (
      width: number,
      height: number,
      text: string,
      x: number,
      y: number,
      opts: { fontSize: number; fontFamily: string; color: string; bold?: boolean },
    ) => mockRasterizeTextToBuffer(width, height, text, x, y, opts),
  };
});

import { StudioWorkspace } from '../components/StudioWorkspace';
import { ToolOptionsBar } from '../components/ToolOptionsBar';
import {
  activeTool,
  addLayer,
  historyLabels,
  newDocument,
  photoDoc,
  redo,
  selection,
  setActiveTool,
  setFgColor,
  setSelection,
  undo,
} from '../stores/photoStore';

let dispose: (() => void) | null = null;
let container: HTMLDivElement;

function mount(factory: () => ReturnType<typeof createComponent>): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  dispose = render(factory, container);
}

async function readPhotoCss(): Promise<string> {
  const fsSpec = 'node:fs';
  const pathSpec = 'node:path';
  const fs = (await import(/* @vite-ignore */ fsSpec)) as {
    readFileSync(path: string, encoding: 'utf-8'): string;
  };
  const path = (await import(/* @vite-ignore */ pathSpec)) as {
    resolve(...segments: string[]): string;
  };
  return fs.readFileSync(path.resolve('src/styles/photo.css'), 'utf-8');
}

function mockCanvasRect(canvas: HTMLCanvasElement, width = 200, height = 100): void {
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
}

beforeEach(() => {
  mockCropBufferToRect.mockClear();
  mockRasterizeTextToBuffer.mockClear();
  newDocument('test.png', 200, 100, 'transparent');
  setActiveTool('brush');
  setFgColor('#ff5500');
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
  vi.restoreAllMocks();
});

describe('Text & Crop ToolOptionsBar controls', () => {
  it('renders Text controls with font sizes 8..200, 4 fonts, bold toggle, and synced color', () => {
    const onTextSizeChange = vi.fn();
    const onTextFontChange = vi.fn();
    const onTextBoldToggle = vi.fn();

    setActiveTool('text');
    mount(() =>
      createComponent(ToolOptionsBar, {
        textSize: 28,
        textFont: 'Inter, sans-serif',
        textBold: false,
        onTextSizeChange,
        onTextFontChange,
        onTextBoldToggle,
      }),
    );

    const bar = container.querySelector('[data-testid="photo-options-text"]');
    expect(bar).not.toBeNull();
    expect(bar?.classList.contains('photo-tool-opt-group')).toBe(true);

    const slider = container.querySelector('[data-testid="photo-text-size-slider"]') as HTMLInputElement;
    expect(slider.min).toBe('8');
    expect(slider.max).toBe('200');
    expect(slider.value).toBe('28');

    const sizeInput = container.querySelector('[data-testid="photo-text-size-input"]') as HTMLInputElement;
    sizeInput.value = '48';
    sizeInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onTextSizeChange).toHaveBeenCalledWith(48);

    const fontSelect = container.querySelector('[data-testid="photo-text-font-select"]') as HTMLSelectElement;
    const optionValues = Array.from(fontSelect.options).map((o) => o.value);
    expect(optionValues).toEqual([
      'Inter, sans-serif',
      'Consolas, monospace',
      'Georgia, serif',
      'Arial, sans-serif',
    ]);
    fontSelect.value = 'Consolas, monospace';
    fontSelect.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onTextFontChange).toHaveBeenCalledWith('Consolas, monospace');

    const boldBtn = container.querySelector('[data-testid="photo-text-bold-btn"]') as HTMLButtonElement;
    boldBtn.click();
    expect(onTextBoldToggle).toHaveBeenCalledOnce();

    expect(container.querySelector('[data-testid="photo-text-color-indicator"]')?.textContent).toContain(
      '#FF5500',
    );
  });

  it('renders Crop controls with dimensions readout and Polish action buttons', () => {
    const onApplyCrop = vi.fn();
    const onCancelCrop = vi.fn();

    setActiveTool('crop');
    mount(() =>
      createComponent(ToolOptionsBar, {
        onApplyCrop,
        onCancelCrop,
      }),
    );

    const applyBtn = container.querySelector('[data-testid="photo-crop-apply-btn"]') as HTMLButtonElement;
    const cancelBtn = container.querySelector('[data-testid="photo-crop-cancel-btn"]') as HTMLButtonElement;
    expect(applyBtn.textContent).toContain('Przytnij płótno (Enter)');
    expect(cancelBtn.textContent).toContain('Anuluj (Esc)');
    expect(applyBtn.disabled).toBe(true);
    expect(cancelBtn.disabled).toBe(true);

    setSelection({ x: 10, y: 20, width: 80, height: 40 });
    expect(container.querySelector('[data-testid="photo-crop-readout"]')?.textContent).toContain(
      '10,20 · 80x40 px',
    );
    expect(applyBtn.disabled).toBe(false);
    expect(cancelBtn.disabled).toBe(false);

    applyBtn.click();
    expect(onApplyCrop).toHaveBeenCalledOnce();
    cancelBtn.click();
    expect(onCancelCrop).toHaveBeenCalledOnce();
  });
});

describe('StudioWorkspace Text (T) tool', () => {
  it('opens floating input, blocks global shortcuts while typing, cancels on Escape, commits on Enter with Undo/Redo', () => {
    setActiveTool('text');
    mount(() => createComponent(StudioWorkspace, { onOpenExport: vi.fn() }));

    const canvas = container.querySelector('[data-testid="photo-canvas"]') as HTMLCanvasElement;
    mockCanvasRect(canvas, 200, 100);

    // Click to open floating text input
    canvas.dispatchEvent(
      new MouseEvent('pointerdown', { clientX: 40, clientY: 30, button: 0, bubbles: true }),
    );
    const input = container.querySelector('[data-testid="photo-floating-text-input"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.classList.contains('photo-floating-text-input')).toBe(true);

    // Shortcuts must NOT trigger while typing in floating input
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', bubbles: true }));
    expect(activeTool()).toBe('text');

    // Escape cancels without adding layer or history
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    expect(container.querySelector('[data-testid="photo-floating-text-input"]')).toBeNull();
    expect(photoDoc()?.layers.length).toBe(1);
    expect(historyLabels().length).toBe(0);

    // Configure text options in options bar
    const sizeInput = container.querySelector('[data-testid="photo-text-size-input"]') as HTMLInputElement;
    sizeInput.value = '36';
    sizeInput.dispatchEvent(new Event('input', { bubbles: true }));
    const fontSelect = container.querySelector('[data-testid="photo-text-font-select"]') as HTMLSelectElement;
    fontSelect.value = 'Georgia, serif';
    fontSelect.dispatchEvent(new Event('change', { bubbles: true }));
    (container.querySelector('[data-testid="photo-text-bold-btn"]') as HTMLButtonElement).click();

    // Open again and commit with Enter
    canvas.dispatchEvent(
      new MouseEvent('pointerdown', { clientX: 25, clientY: 15, button: 0, bubbles: true }),
    );
    const input2 = container.querySelector('[data-testid="photo-floating-text-input"]') as HTMLInputElement;
    input2.value = 'Hello Noven';
    input2.dispatchEvent(new Event('input', { bubbles: true }));
    input2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));

    expect(container.querySelector('[data-testid="photo-floating-text-input"]')).toBeNull();
    expect(mockRasterizeTextToBuffer).toHaveBeenCalledWith(200, 100, 'Hello Noven', 25, 15, {
      fontSize: 36,
      fontFamily: 'Georgia, serif',
      color: '#ff5500',
      bold: true,
    });
    expect(photoDoc()?.layers.length).toBe(2);
    expect(historyLabels()).toEqual(['Add Text']);

    // Undo / Redo restores cleanly
    expect(undo()).toBe(true);
    expect(photoDoc()?.layers.length).toBe(1);
    expect(redo()).toBe(true);
    expect(photoDoc()?.layers.length).toBe(2);
  });
});

describe('StudioWorkspace Crop (C) tool', () => {
  it('shows crop overlay, applies cropBufferToRect across all layers on Enter with Undo/Redo, and cancels on Escape', () => {
    addLayer('Overlay');
    setActiveTool('crop');
    mount(() => createComponent(StudioWorkspace, { onOpenExport: vi.fn() }));

    setSelection({ x: 20, y: 10, width: 100, height: 50 });
    expect(container.querySelector('[data-testid="photo-crop-overlay"]')).not.toBeNull();

    // Escape cancels crop rect without altering doc
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    expect(selection()).toBeNull();
    expect(container.querySelector('[data-testid="photo-crop-overlay"]')).toBeNull();
    expect(photoDoc()?.width).toBe(200);
    expect(photoDoc()?.height).toBe(100);

    // Apply crop via Enter
    setSelection({ x: 20, y: 10, width: 100, height: 50 });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));

    expect(mockCropBufferToRect).toHaveBeenCalledTimes(2);
    expect(photoDoc()?.width).toBe(100);
    expect(photoDoc()?.height).toBe(50);
    expect(photoDoc()?.layers.every((l) => l.width === 100 && l.height === 50)).toBe(true);
    expect(selection()).toBeNull();
    expect(historyLabels().at(-1)).toBe('Crop Canvas');

    // Undo restores original dimensions and both layers
    expect(undo()).toBe(true);
    expect(photoDoc()?.width).toBe(200);
    expect(photoDoc()?.height).toBe(100);
    expect(photoDoc()?.layers.every((l) => l.width === 200 && l.height === 100)).toBe(true);

    // Redo re-applies crop dimensions
    expect(redo()).toBe(true);
    expect(photoDoc()?.width).toBe(100);
    expect(photoDoc()?.height).toBe(50);
  });
});

describe('photo.css rules for Text & Crop tools', () => {
  it('defines .photo-floating-text-input, .photo-crop-overlay, and .photo-tool-opt-group', async () => {
    const css = await readPhotoCss();
    expect(css).toContain('.photo-floating-text-input');
    expect(css).toContain('.photo-crop-overlay');
    expect(css).toContain('.photo-tool-opt-group');
  });
});

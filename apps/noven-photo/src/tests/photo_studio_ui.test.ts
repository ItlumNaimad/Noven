import { createComponent } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InspectorPanel } from '../components/InspectorPanel';
import { QuickStartView } from '../components/QuickStartView';
import { StudioWorkspace } from '../components/StudioWorkspace';
import { ToolOptionsBar } from '../components/ToolOptionsBar';
import {
  newDocument,
  pushHistory,
  setActiveTool,
  setBgParams,
  setPixelGrid,
} from '../stores/photoStore';

let dispose: (() => void) | null = null;
let container: HTMLDivElement;

function mount(factory: () => ReturnType<typeof createComponent>): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  dispose = render(factory, container);
}

beforeEach(() => {
  newDocument('sprite.png', 256, 256, 'transparent');
  setActiveTool('brush');
  setPixelGrid(false);
  setBgParams({
    tolerance: 32,
    feather: 2,
    contiguous: true,
    antiAlias: true,
  });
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

describe('QuickStartView (PHOTO-01)', () => {
  it('renders action buttons, linked project badge, and power-of-two presets', () => {
    const onCreateCanvas = vi.fn();
    const onOpenFile = vi.fn();
    const onPasteClipboard = vi.fn();

    mount(() =>
      createComponent(QuickStartView, {
        onCreateCanvas,
        onOpenFile,
        onPasteClipboard,
        linkedProject: 'noven-assets',
        recentFiles: [
          {
            path: 'C:/assets/hero.nvphoto',
            name: 'hero.nvphoto',
            width: 512,
            height: 512,
            updatedAt: '2026-12-26T12:00:00Z',
          },
        ],
      }),
    );

    expect(container.textContent).toContain('Noven Photo');
    expect(container.textContent).toContain('noven-assets');
    expect(container.textContent).toContain('New Canvas');
    expect(container.textContent).toContain('Open File / .nvphoto');
    expect(container.textContent).toContain('Paste from Clipboard');
    expect(container.textContent).toContain('hero.nvphoto');

    const presetCards = container.querySelectorAll('.photo-preset-card');
    expect(presetCards.length).toBe(6);

    (container.querySelector('[data-testid="photo-preset-sprite-256"]') as HTMLButtonElement).click();
    expect(onCreateCanvas).toHaveBeenCalledWith(256, 256, 'transparent', 16);

    (container.querySelector('[data-testid="photo-qs-open"]') as HTMLButtonElement).click();
    expect(onOpenFile).toHaveBeenCalledWith();

    (container.querySelector('[data-testid="photo-qs-paste"]') as HTMLButtonElement).click();
    expect(onPasteClipboard).toHaveBeenCalledOnce();
  });
});

describe('ToolOptionsBar', () => {
  it('switches controls dynamically between Brush, Magic Wand, and Shape', () => {
    mount(() => createComponent(ToolOptionsBar, {}));

    expect(container.querySelector('[data-testid="photo-options-brush"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="photo-options-wand"]')).toBeNull();
    expect(container.textContent).toContain('Hardness');

    setActiveTool('wand');
    expect(container.querySelector('[data-testid="photo-options-wand"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="photo-options-brush"]')).toBeNull();
    expect(container.textContent).toContain('Magic Wand');
    expect(container.textContent).toContain('Color-Key');
    expect(container.textContent).toContain('Contiguous');

    setActiveTool('shape');
    expect(container.querySelector('[data-testid="photo-options-shape"]')).not.toBeNull();
    expect(container.textContent).toContain('Ellipse');
  });
});

describe('InspectorPanel', () => {
  it('shows Color picker by default and switches to Background Removal + muted ONNX slot when wand active', () => {
    pushHistory('Brush Stroke');

    mount(() =>
      createComponent(InspectorPanel, {
        rmbgStatus: {
          installed: false,
          modelName: 'RMBG-1.4 (ONNX)',
          modelPath: '',
          sizeBytes: 0,
        },
      }),
    );

    expect(container.querySelector('[data-testid="photo-color-section"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="photo-bg-removal-section"]')).toBeNull();
    expect(container.textContent).toContain('Background');
    expect(container.textContent).toContain('Brush Stroke');

    setActiveTool('wand');
    expect(container.querySelector('[data-testid="photo-bg-removal-section"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="photo-onnx-phase2-slot"]')).not.toBeNull();
    expect(container.textContent).toContain('Local AI Cutout');
    expect(container.textContent).toContain('ONNX · RMBG-1.4');
    expect(container.textContent).toContain('Download Model (44 MB)');

    const dlBtn = container.querySelector(
      '[data-testid="photo-onnx-phase2-slot"] button',
    ) as HTMLButtonElement;
    expect(dlBtn.disabled).toBe(true);
  });
});

describe('StudioWorkspace (PHOTO-02 / PHOTO-03)', () => {
  it('renders tool rail testids, canvas, inspector, status bar, and handles tool switching', () => {
    const onOpenExport = vi.fn();
    const onBackToStart = vi.fn();

    mount(() =>
      createComponent(StudioWorkspace, {
        onOpenExport,
        onBackToStart,
      }),
    );

    const expectedTools = [
      'move',
      'marquee',
      'wand',
      'colorkey',
      'brush',
      'eraser',
      'fill',
      'eyedropper',
      'shape',
      'text',
      'crop',
    ];
    for (const id of expectedTools) {
      expect(container.querySelector(`[data-testid="photo-tool-${id}"]`)).not.toBeNull();
    }

    (container.querySelector('[data-testid="photo-tool-wand"]') as HTMLButtonElement).click();
    expect(container.querySelector('[data-testid="photo-bg-removal-section"]')).not.toBeNull();

    expect(container.querySelector('[data-testid="photo-statusbar"]')?.textContent).toContain(
      '256 x 256 px',
    );
    expect(container.querySelector('[data-testid="photo-statusbar"]')?.textContent).toContain(
      'RGBA 8-bit',
    );

    (container.querySelector('[data-testid="photo-export-btn"]') as HTMLButtonElement).click();
    expect(onOpenExport).toHaveBeenCalledOnce();

    (container.querySelector('[data-testid="photo-back-start"]') as HTMLButtonElement).click();
    expect(onBackToStart).toHaveBeenCalledOnce();
  });
});

import { createComponent } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiGeneratorPanel } from '../components/AiGeneratorPanel';
import { StudioWorkspace } from '../components/StudioWorkspace';
import {
  activeLayer,
  activeTool,
  aiStudioOpen,
  canRedo,
  canUndo,
  insertImageLayer,
  newDocument,
  photoDoc,
  redo,
  setActiveTool,
  setAiStudioOpen,
  undo,
} from '../stores/photoStore';
import type { AiGenerateResult, AiProviderHealth } from '../types/photo';
import {
  DEFAULT_AI_ENDPOINTS,
  photoSettings,
  resetPhotoSettings,
  updatePhotoSettings,
} from '../utils/photoSettings';

let dispose: (() => void) | null = null;
let container: HTMLDivElement;

function mount(factory: () => ReturnType<typeof createComponent>): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  dispose = render(factory, container);
}

beforeEach(() => {
  localStorage.clear();
  resetPhotoSettings();
  newDocument('ai-test.png', 512, 512, 'transparent');
  setActiveTool('brush');
  setAiStudioOpen(false);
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

describe('insertImageLayer & Undo/Redo', () => {
  it('inserts above active layer, marks dirty, and supports Undo/Redo', () => {
    const baseId = photoDoc()!.layers[0].id;
    const inserted = insertImageLayer(
      'AI Portrait',
      'data:image/png;base64,iVBORw0KGgo=',
      256,
      256,
      10,
      20,
      'AI Generate Layer',
    );

    expect(inserted).not.toBeNull();
    expect(photoDoc()!.layers.length).toBe(2);
    expect(photoDoc()!.layers[1].id).toBe(inserted!.id);
    expect(photoDoc()!.layers[1].x).toBe(10);
    expect(photoDoc()!.layers[1].y).toBe(20);
    expect(activeLayer()?.id).toBe(inserted!.id);
    expect(photoDoc()!.dirty).toBe(true);
    expect(canUndo()).toBe(true);

    expect(undo()).toBe(true);
    expect(photoDoc()!.layers.length).toBe(1);
    expect(activeLayer()?.id).toBe(baseId);
    expect(canRedo()).toBe(true);

    expect(redo()).toBe(true);
    expect(photoDoc()!.layers.length).toBe(2);
    expect(activeLayer()?.id).toBe(inserted!.id);
  });
});

describe('AI settings persistence', () => {
  it('persists provider, endpoint, and clamps generation defaults', () => {
    updatePhotoSettings({
      aiProvider: 'a1111',
      aiEndpointUrl: DEFAULT_AI_ENDPOINTS.a1111,
      aiDefaultSteps: 250,
      aiDefaultCfg: 99,
      aiDefaultWidth: 515,
      aiDefaultHeight: 32,
    });

    expect(photoSettings().aiProvider).toBe('a1111');
    expect(photoSettings().aiEndpointUrl).toBe('http://127.0.0.1:7860');
    expect(photoSettings().aiDefaultSteps).toBe(100);
    expect(photoSettings().aiDefaultCfg).toBe(30);
    expect(photoSettings().aiDefaultWidth).toBe(512);
    expect(photoSettings().aiDefaultHeight).toBe(64);

    const raw = JSON.parse(localStorage.getItem('noven_photo_settings_v1') || '{}');
    expect(raw.aiProvider).toBe('a1111');
    expect(raw.aiDefaultSteps).toBe(100);
  });
});

describe('AiGeneratorPanel', () => {
  it('renders provider tabs, isolates typing from tool shortcuts, and calls generation/insert callbacks', async () => {
    const fakeResult: AiGenerateResult = {
      pngBase64: 'iVBORw0KGgo=',
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      width: 512,
      height: 512,
      seed: 1337,
      provider: 'comfyui',
      model: 'sdxl.safetensors',
      elapsedMs: 420,
    };

    const fakeHealth: AiProviderHealth[] = [
      {
        provider: 'comfyui',
        endpointUrl: 'http://127.0.0.1:8188',
        reachable: true,
        models: ['sdxl.safetensors'],
        message: 'Connected (1 checkpoint(s) available).',
      },
      {
        provider: 'a1111',
        endpointUrl: 'http://127.0.0.1:7860',
        reachable: false,
        models: [],
        message: 'Unreachable',
      },
      {
        provider: 'sdcpp',
        endpointUrl: 'http://127.0.0.1:8080',
        reachable: false,
        models: [],
        message: 'Unreachable',
      },
    ];

    const onInsertLayer = vi.fn();
    const onClose = vi.fn();
    const onGenerate = vi.fn().mockResolvedValue(fakeResult);
    const onDetectLocal = vi.fn().mockResolvedValue(fakeHealth);

    mount(() =>
      createComponent(AiGeneratorPanel, {
        canvasWidth: 640,
        canvasHeight: 480,
        onInsertLayer,
        onClose,
        onGenerate,
        onDetectLocal,
      }),
    );

    expect(container.querySelector('[data-testid="photo-ai-tab-comfyui"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="photo-ai-tab-a1111"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="photo-ai-tab-sdcpp"]')).not.toBeNull();

    // Switching to SD.cpp reveals CLI binary & model path inputs
    (container.querySelector('[data-testid="photo-ai-tab-sdcpp"]') as HTMLButtonElement).click();
    expect(container.querySelector('[data-testid="photo-ai-cli-input"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="photo-ai-model-path-input"]')).not.toBeNull();

    // Switch back to ComfyUI and probe
    (container.querySelector('[data-testid="photo-ai-tab-comfyui"]') as HTMLButtonElement).click();
    (container.querySelector('[data-testid="photo-ai-detect-btn"]') as HTMLButtonElement).click();
    await Promise.resolve();
    await Promise.resolve();
    expect(onDetectLocal).toHaveBeenCalledOnce();
    expect(container.querySelector('[data-testid="photo-ai-model-select"]')).not.toBeNull();

    // Verify stopPropagation prevents tool shortcuts (e.g., pressing 'v' doesn't switch away from 'brush')
    const promptInput = container.querySelector(
      '[data-testid="photo-ai-prompt-input"]',
    ) as HTMLTextAreaElement;
    const keyEvent = new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', bubbles: true, cancelable: true });
    let propagatedToWindow = false;
    const windowListener = () => {
      propagatedToWindow = true;
    };
    window.addEventListener('keydown', windowListener);
    promptInput.dispatchEvent(keyEvent);
    window.removeEventListener('keydown', windowListener);
    expect(propagatedToWindow).toBe(false);
    expect(activeTool()).toBe('brush');

    // Fill prompt and generate
    promptInput.value = 'dark studio icon';
    promptInput.dispatchEvent(new Event('input', { bubbles: true }));
    (container.querySelector('[data-testid="photo-ai-generate-btn"]') as HTMLButtonElement).click();
    await Promise.resolve();
    await Promise.resolve();

    expect(onGenerate).toHaveBeenCalledOnce();
    expect(onInsertLayer).toHaveBeenCalledWith(fakeResult, 'AI: dark studio icon');
    expect(container.querySelector('[data-testid="photo-ai-preview"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="photo-ai-history-strip"]')).not.toBeNull();
  });

  it('toggles docked panel from StudioWorkspace header button', () => {
    mount(() =>
      createComponent(StudioWorkspace, {
        onOpenExport: vi.fn(),
      }),
    );

    expect(aiStudioOpen()).toBe(false);
    expect(container.querySelector('[data-testid="photo-ai-generator-panel"]')).toBeNull();

    (container.querySelector('[data-testid="photo-ai-studio-btn"]') as HTMLButtonElement).click();
    expect(aiStudioOpen()).toBe(true);
    expect(container.querySelector('[data-testid="photo-ai-generator-panel"]')).not.toBeNull();
  });
});

import {
  type Component,
  createMemo,
  createSignal,
  For,
  Show,
} from 'solid-js';
import Dices from 'lucide-solid/icons/dices';
import Layers from 'lucide-solid/icons/layers';
import LoaderCircle from 'lucide-solid/icons/loader-circle';
import RefreshCw from 'lucide-solid/icons/refresh-cw';
import Sparkles from 'lucide-solid/icons/sparkles';
import X from 'lucide-solid/icons/x';
import {
  aiCheckProviderHealth,
  aiDetectLocalProviders,
  aiGenerateImage,
} from '../services/photoApi';
import type {
  AiGenerateRequest,
  AiGenerateResult,
  AiProviderHealth,
  AiProviderKind,
} from '../types/photo';
import {
  DEFAULT_AI_ENDPOINTS,
  photoSettings,
  updatePhotoSettings,
} from '../utils/photoSettings';

export interface AiGeneratorPanelProps {
  canvasWidth: number;
  canvasHeight: number;
  onInsertLayer: (result: AiGenerateResult, layerName: string) => void;
  onClose: () => void;
  onGenerate?: (request: AiGenerateRequest) => Promise<AiGenerateResult>;
  onDetectLocal?: () => Promise<AiProviderHealth[]>;
  onCheckHealth?: (
    provider: AiProviderKind,
    endpointUrl?: string,
    cliBinaryPath?: string,
  ) => Promise<AiProviderHealth>;
}

const MAX_HISTORY_ITEMS = 6;

const PROVIDER_TABS: { id: AiProviderKind; label: string; portHint: string }[] = [
  { id: 'comfyui', label: 'ComfyUI', portHint: '127.0.0.1:8188' },
  { id: 'a1111', label: 'A1111 / Forge', portHint: '127.0.0.1:7860' },
  { id: 'sdcpp', label: 'SD.cpp', portHint: '127.0.0.1:8080' },
];

const SIZE_PRESETS: { label: string; width: number; height: number }[] = [
  { label: '512×512', width: 512, height: 512 },
  { label: '768×768', width: 768, height: 768 },
  { label: '1024×1024', width: 1024, height: 1024 },
];

function roundTo8(val: number): number {
  const clamped = Math.max(64, Math.min(2048, Math.round(val)));
  return Math.max(64, Math.min(2048, Math.round(clamped / 8) * 8));
}

function stopShortcutLeak(e: KeyboardEvent): void {
  e.stopPropagation();
}

function setupHintForProvider(provider: AiProviderKind): string {
  switch (provider) {
    case 'comfyui':
      return 'Start ComfyUI locally on http://127.0.0.1:8188 (python main.py --listen 127.0.0.1 --port 8188).';
    case 'a1111':
      return 'Start A1111/Forge with --api enabled on http://127.0.0.1:7860.';
    case 'sdcpp':
      return 'Start sd-server on http://127.0.0.1:8080 or provide the SD.cpp CLI binary and model path below.';
  }
}

export const AiGeneratorPanel: Component<AiGeneratorPanelProps> = (props) => {
  const initial = photoSettings();
  const [provider, setProvider] = createSignal<AiProviderKind>(initial.aiProvider);
  const [endpointUrl, setEndpointUrl] = createSignal<string>(initial.aiEndpointUrl);
  const [cliBinaryPath, setCliBinaryPath] = createSignal<string>(initial.aiCliBinaryPath);
  const [modelPath, setModelPath] = createSignal<string>(initial.aiModelPath);
  const [prompt, setPrompt] = createSignal<string>('');
  const [negativePrompt, setNegativePrompt] = createSignal<string>('');
  const [width, setWidth] = createSignal<number>(initial.aiDefaultWidth);
  const [height, setHeight] = createSignal<number>(initial.aiDefaultHeight);
  const [steps, setSteps] = createSignal<number>(initial.aiDefaultSteps);
  const [cfgScale, setCfgScale] = createSignal<number>(initial.aiDefaultCfg);
  const [seed, setSeed] = createSignal<number>(-1);
  const [selectedModel, setSelectedModel] = createSignal<string>('');
  const [autoInsert, setAutoInsert] = createSignal<boolean>(true);

  const [healthMap, setHealthMap] = createSignal<Partial<Record<AiProviderKind, AiProviderHealth>>>({});
  const [isDetecting, setIsDetecting] = createSignal<boolean>(false);
  const [isGenerating, setIsGenerating] = createSignal<boolean>(false);
  const [errorMessage, setErrorMessage] = createSignal<string | null>(null);
  const [latestResult, setLatestResult] = createSignal<AiGenerateResult | null>(null);
  const [history, setHistory] = createSignal<AiGenerateResult[]>([]);

  const currentHealth = createMemo<AiProviderHealth | undefined>(() => healthMap()[provider()]);
  const availableModels = createMemo<string[]>(() => currentHealth()?.models ?? []);

  const handleSelectProvider = (next: AiProviderKind) => {
    setProvider(next);
    const defaultUrl = DEFAULT_AI_ENDPOINTS[next];
    const currentKnown = healthMap()[next]?.endpointUrl;
    const nextUrl = currentKnown && currentKnown.startsWith('http') ? currentKnown : defaultUrl;
    setEndpointUrl(nextUrl);
    setSelectedModel(healthMap()[next]?.models[0] ?? '');
    setErrorMessage(null);
    updatePhotoSettings({ aiProvider: next, aiEndpointUrl: nextUrl });
  };

  const handleEndpointBlur = () => {
    const trimmed = endpointUrl().trim() || DEFAULT_AI_ENDPOINTS[provider()];
    setEndpointUrl(trimmed);
    updatePhotoSettings({ aiEndpointUrl: trimmed });
  };

  const handleDetectLocal = async () => {
    setIsDetecting(true);
    setErrorMessage(null);
    try {
      const detect = props.onDetectLocal ?? aiDetectLocalProviders;
      const results = await detect();
      const nextMap: Partial<Record<AiProviderKind, AiProviderHealth>> = { ...healthMap() };
      for (const item of results) {
        nextMap[item.provider] = item;
      }
      setHealthMap(nextMap);

      const cur = nextMap[provider()];
      if (cur?.models.length && !selectedModel()) {
        setSelectedModel(cur.models[0]);
      }

      if (!cur?.reachable) {
        const firstReachable = results.find((item) => item.reachable);
        if (firstReachable) {
          setProvider(firstReachable.provider);
          setEndpointUrl(firstReachable.endpointUrl);
          setSelectedModel(firstReachable.models[0] ?? '');
          updatePhotoSettings({
            aiProvider: firstReachable.provider,
            aiEndpointUrl: firstReachable.endpointUrl,
          });
        }
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsDetecting(false);
    }
  };

  const handleCheckCurrent = async () => {
    setIsDetecting(true);
    setErrorMessage(null);
    try {
      const checker = props.onCheckHealth ?? aiCheckProviderHealth;
      const res = await checker(
        provider(),
        endpointUrl().trim() || undefined,
        provider() === 'sdcpp' ? cliBinaryPath().trim() || undefined : undefined,
      );
      setHealthMap((prev) => ({ ...prev, [res.provider]: res }));
      if (res.models.length && !res.models.includes(selectedModel())) {
        setSelectedModel(res.models[0]);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsDetecting(false);
    }
  };

  const handleRandomizeSeed = () => {
    setSeed(Math.floor(Math.random() * 2_147_483_647));
  };

  const handleSizePreset = (w: number, h: number) => {
    const rw = roundTo8(w);
    const rh = roundTo8(h);
    setWidth(rw);
    setHeight(rh);
    updatePhotoSettings({ aiDefaultWidth: rw, aiDefaultHeight: rh });
  };

  const makeLayerName = (text: string): string => {
    const clean = text.trim().replace(/\s+/g, ' ');
    if (!clean) return 'AI Layer';
    return clean.length > 22 ? `AI: ${clean.slice(0, 22)}…` : `AI: ${clean}`;
  };

  const handleGenerate = async () => {
    const cleanPrompt = prompt().trim();
    if (!cleanPrompt) {
      setErrorMessage('Enter a prompt before generating.');
      return;
    }

    const reqWidth = roundTo8(width());
    const reqHeight = roundTo8(height());
    const reqSteps = Math.max(1, Math.min(100, Math.round(steps())));
    const reqCfg = Math.max(1, Math.min(30, Number(cfgScale()) || 7));

    updatePhotoSettings({
      aiProvider: provider(),
      aiEndpointUrl: endpointUrl().trim() || DEFAULT_AI_ENDPOINTS[provider()],
      aiCliBinaryPath: cliBinaryPath(),
      aiModelPath: modelPath(),
      aiDefaultWidth: reqWidth,
      aiDefaultHeight: reqHeight,
      aiDefaultSteps: reqSteps,
      aiDefaultCfg: reqCfg,
    });

    const request: AiGenerateRequest = {
      provider: provider(),
      endpointUrl: endpointUrl().trim() || undefined,
      cliBinaryPath:
        provider() === 'sdcpp' ? cliBinaryPath().trim() || undefined : undefined,
      modelPath: provider() === 'sdcpp' ? modelPath().trim() || undefined : undefined,
      prompt: cleanPrompt,
      negativePrompt: negativePrompt().trim() || undefined,
      width: reqWidth,
      height: reqHeight,
      steps: reqSteps,
      cfgScale: reqCfg,
      seed: Number.isFinite(seed()) ? Math.trunc(seed()) : -1,
      checkpoint: selectedModel().trim() || undefined,
    };

    setIsGenerating(true);
    setErrorMessage(null);
    try {
      const runGenerate = props.onGenerate ?? aiGenerateImage;
      const result = await runGenerate(request);
      setLatestResult(result);
      setHistory((prev) => [result, ...prev].slice(0, MAX_HISTORY_ITEMS));
      if (autoInsert()) {
        props.onInsertLayer(result, makeLayerName(cleanPrompt));
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <aside
      class="photo-ai-panel"
      data-testid="photo-ai-generator-panel"
      aria-label="AI Generator Studio"
    >
      <div class="photo-ai-header">
        <div class="photo-ai-title">
          <Sparkles size={13} />
          <span>AI Studio</span>
        </div>
        <button
          type="button"
          class="photo-btn photo-btn-sm photo-btn-icon"
          title="Close AI Studio (Ctrl+Shift+G)"
          aria-label="Close AI Studio"
          data-testid="photo-ai-close-btn"
          onClick={() => props.onClose()}
        >
          <X size={12} />
        </button>
      </div>

      <div class="photo-ai-body">
        <div class="photo-ai-section">
          <div class="photo-ai-row-between">
            <span class="photo-section-label">Provider</span>
            <button
              type="button"
              class="photo-btn photo-btn-sm"
              data-testid="photo-ai-detect-btn"
              disabled={isDetecting()}
              onClick={() => void handleDetectLocal()}
            >
              <RefreshCw size={11} />
              <span>{isDetecting() ? 'Probing...' : 'Detect Local'}</span>
            </button>
          </div>

          <div class="photo-segmented photo-ai-tabs" role="tablist" aria-label="AI Providers">
            <For each={PROVIDER_TABS}>
              {(tab) => {
                const isReachable = () => healthMap()[tab.id]?.reachable === true;
                return (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={provider() === tab.id}
                    data-testid={`photo-ai-tab-${tab.id}`}
                    classList={{
                      'photo-segmented-btn': true,
                      'photo-ai-tab-btn': true,
                      'is-active': provider() === tab.id,
                    }}
                    onClick={() => handleSelectProvider(tab.id)}
                  >
                    <span
                      classList={{
                        'photo-ai-dot': true,
                        'is-online': isReachable(),
                      }}
                    />
                    <span>{tab.label}</span>
                  </button>
                );
              }}
            </For>
          </div>

          <div class="photo-ai-health-row">
            <span
              classList={{
                'photo-ai-dot': true,
                'is-online': currentHealth()?.reachable === true,
              }}
            />
            <span class="photo-ai-health-text">
              {currentHealth()
                ? currentHealth()!.message
                : `Not checked (${PROVIDER_TABS.find((t) => t.id === provider())?.portHint})`}
            </span>
            <button
              type="button"
              class="photo-btn photo-btn-sm"
              disabled={isDetecting()}
              onClick={() => void handleCheckCurrent()}
            >
              Ping
            </button>
          </div>
        </div>

        <div class="photo-ai-section">
          <label class="photo-ai-field">
            <span class="photo-section-label">Endpoint URL</span>
            <input
              type="text"
              class="photo-input photo-input-mono"
              data-testid="photo-ai-endpoint-input"
              value={endpointUrl()}
              placeholder={DEFAULT_AI_ENDPOINTS[provider()]}
              onInput={(e) => setEndpointUrl(e.currentTarget.value)}
              onBlur={handleEndpointBlur}
              onKeyDown={stopShortcutLeak}
            />
          </label>

          <Show when={provider() === 'sdcpp'}>
            <label class="photo-ai-field">
              <span class="photo-section-label">CLI Binary (optional)</span>
              <input
                type="text"
                class="photo-input photo-input-mono"
                data-testid="photo-ai-cli-input"
                value={cliBinaryPath()}
                placeholder="C:\tools\sd.exe"
                onInput={(e) => setCliBinaryPath(e.currentTarget.value)}
                onBlur={() => updatePhotoSettings({ aiCliBinaryPath: cliBinaryPath() })}
                onKeyDown={stopShortcutLeak}
              />
            </label>
            <label class="photo-ai-field">
              <span class="photo-section-label">Model Path (optional)</span>
              <input
                type="text"
                class="photo-input photo-input-mono"
                data-testid="photo-ai-model-path-input"
                value={modelPath()}
                placeholder="C:\models\sdxl.gguf"
                onInput={(e) => setModelPath(e.currentTarget.value)}
                onBlur={() => updatePhotoSettings({ aiModelPath: modelPath() })}
                onKeyDown={stopShortcutLeak}
              />
            </label>
          </Show>

          <Show when={availableModels().length > 0}>
            <label class="photo-ai-field">
              <span class="photo-section-label">Model / Checkpoint</span>
              <select
                class="photo-select photo-input-mono"
                data-testid="photo-ai-model-select"
                value={selectedModel()}
                onChange={(e) => setSelectedModel(e.currentTarget.value)}
                onKeyDown={stopShortcutLeak}
              >
                <For each={availableModels()}>
                  {(model) => <option value={model}>{model}</option>}
                </For>
              </select>
            </label>
          </Show>
        </div>

        <div class="photo-ai-section">
          <label class="photo-ai-field">
            <span class="photo-section-label">Prompt</span>
            <textarea
              class="photo-input photo-ai-textarea"
              data-testid="photo-ai-prompt-input"
              rows={3}
              placeholder="Describe the asset, material, lighting, angle..."
              value={prompt()}
              onInput={(e) => setPrompt(e.currentTarget.value)}
              onKeyDown={stopShortcutLeak}
            />
          </label>

          <label class="photo-ai-field">
            <span class="photo-section-label">Negative Prompt</span>
            <textarea
              class="photo-input photo-ai-textarea"
              data-testid="photo-ai-negative-input"
              rows={2}
              placeholder="blurry, watermark, low contrast..."
              value={negativePrompt()}
              onInput={(e) => setNegativePrompt(e.currentTarget.value)}
              onKeyDown={stopShortcutLeak}
            />
          </label>
        </div>

        <div class="photo-ai-section">
          <div class="photo-ai-row-between">
            <span class="photo-section-label">Dimensions</span>
            <span class="photo-mono photo-ai-dim-readout">
              {width()}×{height()}
            </span>
          </div>

          <div class="photo-ai-preset-row">
            <For each={SIZE_PRESETS}>
              {(preset) => (
                <button
                  type="button"
                  classList={{
                    'photo-btn': true,
                    'photo-btn-sm': true,
                    'photo-btn-active': width() === preset.width && height() === preset.height,
                  }}
                  onClick={() => handleSizePreset(preset.width, preset.height)}
                >
                  {preset.label}
                </button>
              )}
            </For>
            <button
              type="button"
              class="photo-btn photo-btn-sm"
              data-testid="photo-ai-match-canvas"
              onClick={() => handleSizePreset(props.canvasWidth, props.canvasHeight)}
            >
              Match Canvas
            </button>
          </div>

          <div class="photo-ai-params-grid">
            <label class="photo-ai-field">
              <span class="photo-section-label">Steps</span>
              <input
                type="number"
                class="photo-input photo-input-mono"
                data-testid="photo-ai-steps-input"
                min={1}
                max={100}
                value={steps()}
                onInput={(e) => setSteps(Number(e.currentTarget.value))}
                onKeyDown={stopShortcutLeak}
              />
            </label>
            <label class="photo-ai-field">
              <span class="photo-section-label">CFG</span>
              <input
                type="number"
                class="photo-input photo-input-mono"
                data-testid="photo-ai-cfg-input"
                min={1}
                max={30}
                step={0.5}
                value={cfgScale()}
                onInput={(e) => setCfgScale(Number(e.currentTarget.value))}
                onKeyDown={stopShortcutLeak}
              />
            </label>
          </div>

          <div class="photo-ai-seed-row">
            <label class="photo-ai-field" style={{ flex: '1' }}>
              <span class="photo-section-label">Seed (-1 random)</span>
              <input
                type="number"
                class="photo-input photo-input-mono"
                data-testid="photo-ai-seed-input"
                value={seed()}
                onInput={(e) => setSeed(Number(e.currentTarget.value))}
                onKeyDown={stopShortcutLeak}
              />
            </label>
            <button
              type="button"
              class="photo-btn photo-btn-icon"
              title="Randomize Seed"
              aria-label="Randomize Seed"
              data-testid="photo-ai-seed-random-btn"
              onClick={handleRandomizeSeed}
            >
              <Dices size={13} />
            </button>
          </div>

          <label class="photo-checkbox">
            <input
              type="checkbox"
              checked={autoInsert()}
              onChange={(e) => setAutoInsert(e.currentTarget.checked)}
              onKeyDown={stopShortcutLeak}
            />
            <span>Auto-insert as new layer (Undo-able)</span>
          </label>
        </div>

        <button
          type="button"
          class="photo-btn photo-btn-primary photo-ai-generate-btn"
          data-testid="photo-ai-generate-btn"
          disabled={isGenerating()}
          onClick={() => void handleGenerate()}
        >
          <Show when={isGenerating()} fallback={<Sparkles size={13} />}>
            <LoaderCircle size={13} class="photo-spin" />
          </Show>
          <span>{isGenerating() ? 'Generating...' : 'Generate Layer'}</span>
        </button>

        <Show when={errorMessage()}>
          {(err) => (
            <div class="photo-ai-error" data-testid="photo-ai-error-banner" role="alert">
              <div class="photo-ai-error-title">{err()}</div>
              <div class="photo-ai-error-hint">{setupHintForProvider(provider())}</div>
            </div>
          )}
        </Show>

        <Show when={latestResult()}>
          {(res) => (
            <div class="photo-ai-preview-box" data-testid="photo-ai-preview">
              <img
                src={res().dataUrl}
                alt="Latest AI generation preview"
                class="photo-ai-preview-img photo-checkerboard-sm"
              />
              <div class="photo-ai-row-between">
                <span class="photo-mono photo-ai-meta">
                  {res().width}×{res().height} · seed {res().seed} · {res().elapsedMs}ms
                </span>
                <button
                  type="button"
                  class="photo-btn photo-btn-sm"
                  data-testid="photo-ai-insert-again-btn"
                  onClick={() => props.onInsertLayer(res(), makeLayerName(prompt()))}
                >
                  <Layers size={11} />
                  <span>Insert</span>
                </button>
              </div>
            </div>
          )}
        </Show>

        <Show when={history().length > 0}>
          <div class="photo-ai-section">
            <span class="photo-section-label">Recent ({history().length}/{MAX_HISTORY_ITEMS})</span>
            <div class="photo-ai-history-strip" data-testid="photo-ai-history-strip">
              <For each={history()}>
                {(item) => (
                  <button
                    type="button"
                    class="photo-ai-history-thumb photo-checkerboard-sm"
                    title={`Insert (${item.width}×${item.height}, seed ${item.seed})`}
                    onClick={() => props.onInsertLayer(item, `AI Layer (${item.seed})`)}
                  >
                    <img src={item.dataUrl} alt={`Seed ${item.seed}`} />
                  </button>
                )}
              </For>
            </div>
          </div>
        </Show>
      </div>
    </aside>
  );
};

export default AiGeneratorPanel;

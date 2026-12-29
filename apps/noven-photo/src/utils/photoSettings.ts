import { createSignal } from 'solid-js';
import type { AiProviderKind } from '../types/photo';

export type PhotoThemeId = 'slate' | 'dark' | 'light';
export type CheckerboardTone = 'dark' | 'medium' | 'light';
export type DefaultGridSize = 0 | 8 | 16 | 32;
export type DefaultCanvasBg = 'transparent' | 'black' | 'white';

export interface PhotoSettingsState {
  theme: PhotoThemeId;
  checkerboard: CheckerboardTone;
  uiZoom: number;
  showRulers: boolean;
  showDocTabs: boolean;
  defaultGrid: DefaultGridSize;
  defaultBg: DefaultCanvasBg;
  aiProvider: AiProviderKind;
  aiEndpointUrl: string;
  aiCliBinaryPath: string;
  aiModelPath: string;
  aiDefaultSteps: number;
  aiDefaultCfg: number;
  aiDefaultWidth: number;
  aiDefaultHeight: number;
}

const STORAGE_KEY = 'noven_photo_settings_v1';
const MIN_UI_ZOOM = 0.85;
const MAX_UI_ZOOM = 1.4;

const VALID_THEMES = new Set<PhotoThemeId>(['slate', 'dark', 'light']);
const VALID_CHECKERBOARDS = new Set<CheckerboardTone>(['dark', 'medium', 'light']);
const VALID_GRIDS = new Set<DefaultGridSize>([0, 8, 16, 32]);
const VALID_BGS = new Set<DefaultCanvasBg>(['transparent', 'black', 'white']);
const VALID_AI_PROVIDERS = new Set<AiProviderKind>(['comfyui', 'a1111', 'sdcpp']);

export const DEFAULT_AI_ENDPOINTS: Record<AiProviderKind, string> = {
  comfyui: 'http://127.0.0.1:8188',
  a1111: 'http://127.0.0.1:7860',
  sdcpp: 'http://127.0.0.1:8080',
};

export const DEFAULT_PHOTO_SETTINGS: PhotoSettingsState = {
  theme: 'slate',
  checkerboard: 'medium',
  uiZoom: 1.0,
  showRulers: true,
  showDocTabs: true,
  defaultGrid: 16,
  defaultBg: 'transparent',
  aiProvider: 'comfyui',
  aiEndpointUrl: DEFAULT_AI_ENDPOINTS.comfyui,
  aiCliBinaryPath: '',
  aiModelPath: '',
  aiDefaultSteps: 20,
  aiDefaultCfg: 7.0,
  aiDefaultWidth: 512,
  aiDefaultHeight: 512,
};

function clampAiDimension(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  const clamped = Math.max(64, Math.min(2048, value));
  return Math.max(64, Math.min(2048, Math.round(clamped / 8) * 8));
}

function clampAiSteps(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PHOTO_SETTINGS.aiDefaultSteps;
  return Math.max(1, Math.min(100, Math.round(value)));
}

function clampAiCfg(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PHOTO_SETTINGS.aiDefaultCfg;
  return Math.round(Math.max(1, Math.min(30, value)) * 10) / 10;
}

export function clampPhotoUiZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_PHOTO_SETTINGS.uiZoom;
  const clamped = Math.max(MIN_UI_ZOOM, Math.min(MAX_UI_ZOOM, zoom));
  return Math.round(clamped * 100) / 100;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
      return null;
    }
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function normalizeSettings(raw: Partial<PhotoSettingsState> | null | undefined): PhotoSettingsState {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PHOTO_SETTINGS };
  }

  const aiProvider =
    raw.aiProvider && VALID_AI_PROVIDERS.has(raw.aiProvider)
      ? raw.aiProvider
      : DEFAULT_PHOTO_SETTINGS.aiProvider;

  return {
    theme: raw.theme && VALID_THEMES.has(raw.theme) ? raw.theme : DEFAULT_PHOTO_SETTINGS.theme,
    checkerboard:
      raw.checkerboard && VALID_CHECKERBOARDS.has(raw.checkerboard)
        ? raw.checkerboard
        : DEFAULT_PHOTO_SETTINGS.checkerboard,
    uiZoom:
      typeof raw.uiZoom === 'number'
        ? clampPhotoUiZoom(raw.uiZoom)
        : DEFAULT_PHOTO_SETTINGS.uiZoom,
    showRulers:
      typeof raw.showRulers === 'boolean' ? raw.showRulers : DEFAULT_PHOTO_SETTINGS.showRulers,
    showDocTabs:
      typeof raw.showDocTabs === 'boolean' ? raw.showDocTabs : DEFAULT_PHOTO_SETTINGS.showDocTabs,
    defaultGrid:
      raw.defaultGrid !== undefined && VALID_GRIDS.has(raw.defaultGrid)
        ? raw.defaultGrid
        : DEFAULT_PHOTO_SETTINGS.defaultGrid,
    defaultBg:
      raw.defaultBg && VALID_BGS.has(raw.defaultBg)
        ? raw.defaultBg
        : DEFAULT_PHOTO_SETTINGS.defaultBg,
    aiProvider,
    aiEndpointUrl:
      typeof raw.aiEndpointUrl === 'string' && raw.aiEndpointUrl.trim().length > 0
        ? raw.aiEndpointUrl.trim()
        : DEFAULT_AI_ENDPOINTS[aiProvider],
    aiCliBinaryPath:
      typeof raw.aiCliBinaryPath === 'string'
        ? raw.aiCliBinaryPath
        : DEFAULT_PHOTO_SETTINGS.aiCliBinaryPath,
    aiModelPath:
      typeof raw.aiModelPath === 'string' ? raw.aiModelPath : DEFAULT_PHOTO_SETTINGS.aiModelPath,
    aiDefaultSteps:
      typeof raw.aiDefaultSteps === 'number'
        ? clampAiSteps(raw.aiDefaultSteps)
        : DEFAULT_PHOTO_SETTINGS.aiDefaultSteps,
    aiDefaultCfg:
      typeof raw.aiDefaultCfg === 'number'
        ? clampAiCfg(raw.aiDefaultCfg)
        : DEFAULT_PHOTO_SETTINGS.aiDefaultCfg,
    aiDefaultWidth:
      typeof raw.aiDefaultWidth === 'number'
        ? clampAiDimension(raw.aiDefaultWidth, DEFAULT_PHOTO_SETTINGS.aiDefaultWidth)
        : DEFAULT_PHOTO_SETTINGS.aiDefaultWidth,
    aiDefaultHeight:
      typeof raw.aiDefaultHeight === 'number'
        ? clampAiDimension(raw.aiDefaultHeight, DEFAULT_PHOTO_SETTINGS.aiDefaultHeight)
        : DEFAULT_PHOTO_SETTINGS.aiDefaultHeight,
  };
}

function loadPersistedSettings(): PhotoSettingsState {
  const storage = getSafeStorage();
  if (!storage) return { ...DEFAULT_PHOTO_SETTINGS };

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PHOTO_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<PhotoSettingsState>;
    return normalizeSettings(parsed);
  } catch {
    return { ...DEFAULT_PHOTO_SETTINGS };
  }
}

function persistSettings(state: PhotoSettingsState): void {
  const storage = getSafeStorage();
  if (!storage) return;

  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota or restricted storage errors in headless/test contexts.
  }
}

const [photoSettings, setPhotoSettings] = createSignal<PhotoSettingsState>(loadPersistedSettings());
const [photoSettingsOpen, setPhotoSettingsOpen] = createSignal<boolean>(false);

export { photoSettings, photoSettingsOpen, setPhotoSettingsOpen };

export function updatePhotoSettings(patch: Partial<PhotoSettingsState>): void {
  setPhotoSettings((prev) => {
    const next = normalizeSettings({ ...prev, ...patch });
    persistSettings(next);
    return next;
  });
}

export function resetPhotoSettings(): void {
  const next = { ...DEFAULT_PHOTO_SETTINGS };
  setPhotoSettings(next);
  persistSettings(next);
}

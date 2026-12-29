import { invoke } from '@tauri-apps/api/core';
import {
  base64ToBytes,
  bytesToBase64,
  colorKeyEraseBuffer,
  flipHorizontalBuffer,
  flipVerticalBuffer,
  magicWandClearBuffer,
  rotate90CwBuffer,
  rotate180Buffer,
} from '../engine/canvasEngine';
import type {
  AiGenerateRequest,
  AiGenerateResult,
  AiProviderHealth,
  AiProviderKind,
  BgRemovalParams,
  ExportFormat,
  ExportOptions,
  NvPhotoManifest,
  PhotoActiveDocSummary,
  PhotoLaunchContext,
  RecentPhotoItem,
  RmbgModelStatus,
} from '../types/photo';

export interface PhotoStatusResponse {
  app_name: string;
  identifier: string;
  version: string;
  source: string;
  core_ready: boolean;
}

export interface OpenedImageResult {
  path: string;
  name: string;
  width: number;
  height: number;
  dataUrl: string;
  rgbaBase64?: string;
}

export interface ExportImageResult {
  path: string;
  bytesWritten: number;
  format: ExportFormat;
}

export interface LoadedNvPhotoResult {
  manifest: NvPhotoManifest;
  layerPngs: Record<string, string>;
}

export type RgbaTransformOp = 'rotate_90_cw' | 'rotate_180' | 'flip_horizontal' | 'flip_vertical';

export interface RgbaBufferResult {
  rgbaBase64: string;
  width: number;
  height: number;
}

export interface MagicWandResult {
  rgbaBase64: string;
  selectedPixels: number;
}

export interface ColorKeyResult {
  rgbaBase64: string;
  erasedPixels: number;
}

const RECENT_FILES_STORAGE_KEY = 'noven-photo:recent-files';
const MAX_RECENT_FILES = 20;
const browserNvPhotoStore = new Map<string, LoadedNvPhotoResult>();

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
}

function readLocalRecentFiles(): RecentPhotoItem[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(RECENT_FILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as RecentPhotoItem[]) : [];
  } catch {
    return [];
  }
}

function writeLocalRecentFiles(items: RecentPhotoItem[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      RECENT_FILES_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_RECENT_FILES)),
    );
  } catch {
    // Ignore storage quota errors in browser preview mode.
  }
}

export async function getPhotoStatus(): Promise<PhotoStatusResponse> {
  if (isTauriRuntime()) {
    return invoke<PhotoStatusResponse>('get_photo_status');
  }
  return {
    app_name: 'Noven Photo',
    identifier: 'app.noven.photo',
    version: '0.4.0',
    source: 'browser_preview',
    core_ready: true,
  };
}

export async function getLaunchContext(): Promise<PhotoLaunchContext> {
  if (isTauriRuntime()) {
    return invoke<PhotoLaunchContext>('get_launch_context');
  }
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const openPath = params.get('open') ?? undefined;
  const projectId = params.get('project') ?? undefined;
  const w = params.get('width');
  const h = params.get('height');
  const newWidth = w ? Number.parseInt(w, 10) : undefined;
  const newHeight = h ? Number.parseInt(h, 10) : undefined;

  return {
    openPath,
    projectId,
    newWidth: Number.isFinite(newWidth) ? newWidth : undefined,
    newHeight: Number.isFinite(newHeight) ? newHeight : undefined,
  };
}

export async function listRecentFiles(): Promise<RecentPhotoItem[]> {
  if (isTauriRuntime()) {
    return invoke<RecentPhotoItem[]>('list_recent_files');
  }
  return readLocalRecentFiles();
}

export async function recordRecentFile(item: RecentPhotoItem): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('record_recent_file', { item });
    return;
  }
  const existing = readLocalRecentFiles().filter((entry) => entry.path !== item.path);
  writeLocalRecentFiles([item, ...existing]);
}

export async function pickOpenFile(): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>('pick_open_file');
  }
  return null;
}

export async function pickSaveFile(
  defaultName: string,
  format: ExportFormat,
): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>('pick_save_file', { defaultName, format });
  }
  const base = defaultName.replace(/\.[^.]+$/, '');
  return `${base}.${format}`;
}

export async function openImageFile(path: string): Promise<OpenedImageResult> {
  if (isTauriRuntime()) {
    return invoke<OpenedImageResult>('open_image_file', { path });
  }
  throw new Error(`Opening filesystem paths is unavailable in browser preview: ${path}`);
}

export async function exportImageFile(
  path: string,
  rgbaBase64: string,
  width: number,
  height: number,
  options: ExportOptions,
): Promise<ExportImageResult> {
  if (isTauriRuntime()) {
    return invoke<ExportImageResult>('export_image_file', {
      path,
      rgbaBase64,
      width,
      height,
      options,
    });
  }
  const byteLength = base64ToBytes(rgbaBase64).byteLength;
  return {
    path,
    bytesWritten: byteLength,
    format: options.format,
  };
}

export async function saveNvPhoto(
  path: string,
  manifest: NvPhotoManifest,
  layerPngs: Record<string, string>,
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('save_nvphoto', { path, manifest, layerPngs });
    return;
  }
  browserNvPhotoStore.set(path, {
    manifest: { ...manifest, layers: manifest.layers.map((layer) => ({ ...layer })) },
    layerPngs: { ...layerPngs },
  });
}

export async function loadNvPhoto(path: string): Promise<LoadedNvPhotoResult> {
  if (isTauriRuntime()) {
    return invoke<LoadedNvPhotoResult>('load_nvphoto', { path });
  }
  const cached = browserNvPhotoStore.get(path);
  if (!cached) {
    throw new Error(`Project file not found in browser preview store: ${path}`);
  }
  return cached;
}

export async function rmbgModelStatus(): Promise<RmbgModelStatus> {
  if (isTauriRuntime()) {
    return invoke<RmbgModelStatus>('rmbg_model_status');
  }
  return {
    installed: false,
    modelName: 'RMBG-1.4 (ONNX)',
    modelPath: '',
    sizeBytes: 0,
  };
}

export async function transformRgba(
  rgbaBase64: string,
  width: number,
  height: number,
  op: RgbaTransformOp,
): Promise<RgbaBufferResult> {
  if (isTauriRuntime()) {
    return invoke<RgbaBufferResult>('transform_rgba', { rgbaBase64, width, height, op });
  }

  const raw = new Uint8ClampedArray(base64ToBytes(rgbaBase64));
  let result;
  switch (op) {
    case 'rotate_90_cw':
      result = rotate90CwBuffer(raw, width, height);
      break;
    case 'rotate_180':
      result = rotate180Buffer(raw, width, height);
      break;
    case 'flip_horizontal':
      result = flipHorizontalBuffer(raw, width, height);
      break;
    case 'flip_vertical':
      result = flipVerticalBuffer(raw, width, height);
      break;
  }

  return {
    rgbaBase64: bytesToBase64(new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength)),
    width: result.width,
    height: result.height,
  };
}

export async function magicWandClear(
  rgbaBase64: string,
  width: number,
  height: number,
  startX: number,
  startY: number,
  params: BgRemovalParams,
): Promise<MagicWandResult> {
  if (isTauriRuntime()) {
    return invoke<MagicWandResult>('magic_wand_clear', {
      rgbaBase64,
      width,
      height,
      startX,
      startY,
      params,
    });
  }

  const raw = new Uint8ClampedArray(base64ToBytes(rgbaBase64));
  const result = magicWandClearBuffer(raw, width, height, startX, startY, params);
  return {
    rgbaBase64: bytesToBase64(new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength)),
    selectedPixels: result.selectedPixels,
  };
}

export async function colorKeyErase(
  rgbaBase64: string,
  width: number,
  height: number,
  targetRgb: [number, number, number],
  tolerance: number,
  feather: number,
): Promise<ColorKeyResult> {
  if (isTauriRuntime()) {
    return invoke<ColorKeyResult>('color_key_erase', {
      rgbaBase64,
      width,
      height,
      targetRgb,
      tolerance,
      feather,
    });
  }

  const raw = new Uint8ClampedArray(base64ToBytes(rgbaBase64));
  const result = colorKeyEraseBuffer(raw, width, height, targetRgb, tolerance, feather);
  return {
    rgbaBase64: bytesToBase64(new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength)),
    erasedPixels: result.erasedPixels,
  };
}

export async function aiCheckProviderHealth(
  provider: AiProviderKind,
  endpointUrl?: string,
  cliBinaryPath?: string,
): Promise<AiProviderHealth> {
  if (isTauriRuntime()) {
    return invoke<AiProviderHealth>('ai_check_provider_health', {
      provider,
      endpointUrl,
      cliBinaryPath,
    });
  }
  const defaults: Record<AiProviderKind, string> = {
    comfyui: 'http://127.0.0.1:8188',
    a1111: 'http://127.0.0.1:7860',
    sdcpp: 'http://127.0.0.1:8080',
  };
  return {
    provider,
    endpointUrl: endpointUrl || defaults[provider],
    reachable: false,
    models: [],
    message: 'Local AI provider probing requires the desktop Tauri runtime.',
  };
}

export async function aiDetectLocalProviders(): Promise<AiProviderHealth[]> {
  if (isTauriRuntime()) {
    return invoke<AiProviderHealth[]>('ai_detect_local_providers');
  }
  return [
    {
      provider: 'comfyui',
      endpointUrl: 'http://127.0.0.1:8188',
      reachable: false,
      models: [],
      message: 'Desktop runtime required for local detection.',
    },
    {
      provider: 'a1111',
      endpointUrl: 'http://127.0.0.1:7860',
      reachable: false,
      models: [],
      message: 'Desktop runtime required for local detection.',
    },
    {
      provider: 'sdcpp',
      endpointUrl: 'http://127.0.0.1:8080',
      reachable: false,
      models: [],
      message: 'Desktop runtime required for local detection.',
    },
  ];
}

export async function aiGenerateImage(request: AiGenerateRequest): Promise<AiGenerateResult> {
  if (isTauriRuntime()) {
    return invoke<AiGenerateResult>('ai_generate_image', { request });
  }
  throw new Error('Local AI image generation requires the desktop Tauri runtime.');
}

export async function updatePhotoActiveDocument(
  summary: PhotoActiveDocSummary | null,
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('update_photo_active_document', { summary });
  }
}

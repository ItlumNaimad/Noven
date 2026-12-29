export type PhotoTool =
  | 'move'
  | 'marquee'
  | 'wand'
  | 'colorkey'
  | 'brush'
  | 'eraser'
  | 'fill'
  | 'eyedropper'
  | 'shape'
  | 'text'
  | 'crop';

export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay';

export type ShapeKind = 'rect' | 'ellipse' | 'line';

export type ExportFormat = 'png' | 'webp' | 'jpg' | 'ico' | 'nvphoto';

export type ResamplingMode = 'nearest' | 'lanczos';

export interface PhotoLayerMeta {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode: BlendMode;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PhotoLayer extends PhotoLayerMeta {
  /** Base64 PNG or data URL holding lossless RGBA pixel buffer */
  dataUrl?: string;
}

export interface PhotoDocument {
  id: string;
  name: string;
  path?: string;
  projectId?: string;
  width: number;
  height: number;
  layers: PhotoLayer[];
  activeLayerId: string | null;
  dirty: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SelectionRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BgRemovalParams {
  tolerance: number;
  feather: number;
  contiguous: boolean;
  antiAlias: boolean;
  targetColor?: string;
}

export interface ExportOptions {
  format: ExportFormat;
  quality?: number;
  scale?: number;
  resampling?: ResamplingMode;
  includeBackground?: boolean;
  icoSizes?: number[];
}

export interface NvPhotoManifest {
  version: 1;
  id: string;
  name: string;
  width: number;
  height: number;
  projectId?: string;
  layers: PhotoLayerMeta[];
  createdAt: string;
  updatedAt: string;
}

export interface PhotoLaunchContext {
  openPath?: string;
  newWidth?: number;
  newHeight?: number;
  projectId?: string;
}

export interface RecentPhotoItem {
  path: string;
  name: string;
  width: number;
  height: number;
  updatedAt: string;
  previewDataUrl?: string;
}

export interface RmbgModelStatus {
  installed: boolean;
  modelName: string;
  modelPath: string;
  sizeBytes: number;
  downloadUrl?: string;
}

export interface TrimBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  isEmpty: boolean;
}

export interface CanvasPreset {
  id: string;
  label: string;
  width: number;
  height: number;
  category: 'icon' | 'texture' | 'studio';
}

export type AiProviderKind = 'comfyui' | 'a1111' | 'sdcpp';

export interface AiProviderHealth {
  provider: AiProviderKind;
  endpointUrl: string;
  reachable: boolean;
  models: string[];
  message: string;
}

export interface AiGenerateRequest {
  provider: AiProviderKind;
  endpointUrl?: string;
  cliBinaryPath?: string;
  modelPath?: string;
  prompt: string;
  negativePrompt?: string;
  width: number;
  height: number;
  steps: number;
  cfgScale: number;
  seed: number;
  checkpoint?: string;
  sampler?: string;
  timeoutSecs?: number;
}

export interface AiGenerateResult {
  pngBase64: string;
  dataUrl: string;
  width: number;
  height: number;
  seed: number;
  provider: AiProviderKind;
  model: string;
  elapsedMs: number;
}

export interface PhotoActiveDocSummary {
  id: string;
  name: string;
  path?: string;
  width: number;
  height: number;
  layerCount: number;
  activeLayerId: string | null;
  dirty: boolean;
}

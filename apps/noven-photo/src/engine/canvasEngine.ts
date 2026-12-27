import type {
  BgRemovalParams,
  BlendMode,
  CanvasPreset,
  SelectionRect,
  ShapeKind,
  TrimBounds,
} from '../types/photo';

export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export const DEFAULT_CANVAS_PRESETS: CanvasPreset[] = [
  { id: 'icon-64', label: '64x64 Icon', width: 64, height: 64, category: 'icon' },
  { id: 'badge-128', label: '128x128 UI Badge', width: 128, height: 128, category: 'icon' },
  { id: 'sprite-256', label: '256x256 Sprite', width: 256, height: 256, category: 'texture' },
  {
    id: 'texture-512',
    label: '512x512 Game Texture',
    width: 512,
    height: 512,
    category: 'texture',
  },
  { id: 'hd-1024', label: '1024x1024 HD Asset', width: 1024, height: 1024, category: 'studio' },
  {
    id: 'mockup-1440',
    label: '1440x900 App Mockup',
    width: 1440,
    height: 900,
    category: 'studio',
  },
];

export function clampByte(v: number): number {
  if (!Number.isFinite(v)) return 0;
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return Math.round(v);
}

export function hexToRgba(hex: string, alpha?: number): [number, number, number, number] {
  const raw = hex.trim().replace(/^#/, '');
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 255;

  if (raw.length === 3 || raw.length === 4) {
    r = parseInt(raw[0] + raw[0], 16);
    g = parseInt(raw[1] + raw[1], 16);
    b = parseInt(raw[2] + raw[2], 16);
    if (raw.length === 4) {
      a = parseInt(raw[3] + raw[3], 16);
    }
  } else if (raw.length === 6 || raw.length === 8) {
    r = parseInt(raw.slice(0, 2), 16);
    g = parseInt(raw.slice(2, 4), 16);
    b = parseInt(raw.slice(4, 6), 16);
    if (raw.length === 8) {
      a = parseInt(raw.slice(6, 8), 16);
    }
  }

  return [
    clampByte(Number.isNaN(r) ? 0 : r),
    clampByte(Number.isNaN(g) ? 0 : g),
    clampByte(Number.isNaN(b) ? 0 : b),
    alpha !== undefined ? clampByte(alpha) : clampByte(Number.isNaN(a) ? 255 : a),
  ];
}

export function rgbaToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const val = Math.max(0, Math.min(1, v));

  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hue < 60) {
    r1 = c;
    g1 = x;
  } else if (hue < 120) {
    r1 = x;
    g1 = c;
  } else if (hue < 180) {
    g1 = c;
    b1 = x;
  } else if (hue < 240) {
    g1 = x;
    b1 = c;
  } else if (hue < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return [clampByte((r1 + m) * 255), clampByte((g1 + m) * 255), clampByte((b1 + m) * 255)];
}

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = clampByte(r) / 255;
  const gn = clampByte(g) / 255;
  const bn = clampByte(b) / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let h = 0;
  if (delta > 0) {
    if (max === rn) {
      h = 60 * (((gn - bn) / delta) % 6);
    } else if (max === gn) {
      h = 60 * ((bn - rn) / delta + 2);
    } else {
      h = 60 * ((rn - gn) / delta + 4);
    }
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : delta / max;
  return [h, s, max];
}

export function computeTrimBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): TrimBounds {
  if (width <= 0 || height <= 0 || data.length < width * height * 4) {
    return { x: 0, y: 0, width: 0, height: 0, isEmpty: true };
  }

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[rowOffset + x * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, width: 0, height: 0, isEmpty: true };
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    isEmpty: false,
  };
}

function maxChannelDiffRgba(
  data: Uint8ClampedArray,
  idx: number,
  sr: number,
  sg: number,
  sb: number,
  sa: number,
): number {
  const dr = Math.abs(data[idx] - sr);
  const dg = Math.abs(data[idx + 1] - sg);
  const db = Math.abs(data[idx + 2] - sb);
  const da = Math.abs(data[idx + 3] - sa);
  return Math.max(dr, dg, db, da);
}

function maxChannelDiffRgb(
  data: Uint8ClampedArray,
  idx: number,
  tr: number,
  tg: number,
  tb: number,
): number {
  const dr = Math.abs(data[idx] - tr);
  const dg = Math.abs(data[idx + 1] - tg);
  const db = Math.abs(data[idx + 2] - tb);
  return Math.max(dr, dg, db);
}

export function floodFillBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fillColor: [number, number, number, number],
  tolerance: number,
  contiguous = true,
): { data: Uint8ClampedArray; filled: number } {
  const out = new Uint8ClampedArray(data);
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);

  if (width <= 0 || height <= 0 || sx < 0 || sy < 0 || sx >= width || sy >= height) {
    return { data: out, filled: 0 };
  }

  const total = width * height;
  if (out.length < total * 4) {
    return { data: out, filled: 0 };
  }

  const seedIdx = (sy * width + sx) * 4;
  const sr = out[seedIdx];
  const sg = out[seedIdx + 1];
  const sb = out[seedIdx + 2];
  const sa = out[seedIdx + 3];

  const fr = clampByte(fillColor[0]);
  const fg = clampByte(fillColor[1]);
  const fb = clampByte(fillColor[2]);
  const fa = clampByte(fillColor[3]);
  const tol = Math.max(0, tolerance);

  let filled = 0;

  if (!contiguous) {
    for (let p = 0; p < total; p++) {
      const idx = p * 4;
      if (maxChannelDiffRgba(out, idx, sr, sg, sb, sa) <= tol) {
        if (out[idx] !== fr || out[idx + 1] !== fg || out[idx + 2] !== fb || out[idx + 3] !== fa) {
          out[idx] = fr;
          out[idx + 1] = fg;
          out[idx + 2] = fb;
          out[idx + 3] = fa;
          filled++;
        }
      }
    }
    return { data: out, filled };
  }

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const startPos = sy * width + sx;
  visited[startPos] = 1;
  queue[tail++] = startPos;

  while (head < tail) {
    const pos = queue[head++];
    const idx = pos * 4;
    if (out[idx] !== fr || out[idx + 1] !== fg || out[idx + 2] !== fb || out[idx + 3] !== fa) {
      out[idx] = fr;
      out[idx + 1] = fg;
      out[idx + 2] = fb;
      out[idx + 3] = fa;
      filled++;
    }

    const x = pos % width;
    const y = (pos - x) / width;

    if (x > 0) {
      const n = pos - 1;
      if (!visited[n] && maxChannelDiffRgba(data, n * 4, sr, sg, sb, sa) <= tol) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (x + 1 < width) {
      const n = pos + 1;
      if (!visited[n] && maxChannelDiffRgba(data, n * 4, sr, sg, sb, sa) <= tol) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y > 0) {
      const n = pos - width;
      if (!visited[n] && maxChannelDiffRgba(data, n * 4, sr, sg, sb, sa) <= tol) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y + 1 < height) {
      const n = pos + width;
      if (!visited[n] && maxChannelDiffRgba(data, n * 4, sr, sg, sb, sa) <= tol) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  return { data: out, filled };
}

export function magicWandClearBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  params: BgRemovalParams,
): { data: Uint8ClampedArray; selectedPixels: number } {
  const out = new Uint8ClampedArray(data);
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);

  if (width <= 0 || height <= 0 || sx < 0 || sy < 0 || sx >= width || sy >= height) {
    return { data: out, selectedPixels: 0 };
  }

  const total = width * height;
  if (out.length < total * 4) {
    return { data: out, selectedPixels: 0 };
  }

  const seedIdx = (sy * width + sx) * 4;
  const seedRgba: [number, number, number, number] = params.targetColor
    ? hexToRgba(params.targetColor)
    : [data[seedIdx], data[seedIdx + 1], data[seedIdx + 2], data[seedIdx + 3]];

  const [sr, sg, sb, sa] = seedRgba;
  const tol = Math.max(0, params.tolerance);
  const feather = Math.max(0, params.feather);
  const selected = new Uint8Array(total);
  let selectedPixels = 0;

  if (!params.contiguous) {
    for (let p = 0; p < total; p++) {
      const idx = p * 4;
      const diff = maxChannelDiffRgba(data, idx, sr, sg, sb, sa);
      if (diff <= tol) {
        selected[p] = 1;
        if (out[idx + 3] > 0) {
          out[idx + 3] = 0;
          selectedPixels++;
        }
      } else if (feather > 0 && diff <= tol + feather && out[idx + 3] > 0) {
        const factor = (diff - tol) / feather;
        out[idx + 3] = clampByte(out[idx + 3] * factor);
        selectedPixels++;
      }
    }
    return { data: out, selectedPixels };
  }

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const startPos = sy * width + sx;
  visited[startPos] = 1;
  queue[tail++] = startPos;

  while (head < tail) {
    const pos = queue[head++];
    selected[pos] = 1;
    const idx = pos * 4;
    if (out[idx + 3] > 0) {
      out[idx + 3] = 0;
      selectedPixels++;
    }

    const x = pos % width;
    const y = (pos - x) / width;

    const tryNeighbor = (n: number) => {
      if (visited[n]) return;
      const diff = maxChannelDiffRgba(data, n * 4, sr, sg, sb, sa);
      if (diff <= tol) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    };

    if (x > 0) tryNeighbor(pos - 1);
    if (x + 1 < width) tryNeighbor(pos + 1);
    if (y > 0) tryNeighbor(pos - width);
    if (y + 1 < height) tryNeighbor(pos + width);
  }

  if (feather > 0 || params.antiAlias) {
    const edgeRange = feather > 0 ? tol + feather : tol + 12;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const pos = y * width + x;
        if (selected[pos]) continue;
        const idx = pos * 4;
        if (out[idx + 3] === 0) continue;

        const touchesSelected =
          (x > 0 && selected[pos - 1] === 1) ||
          (x + 1 < width && selected[pos + 1] === 1) ||
          (y > 0 && selected[pos - width] === 1) ||
          (y + 1 < height && selected[pos + width] === 1);

        if (!touchesSelected) continue;

        const diff = maxChannelDiffRgba(data, idx, sr, sg, sb, sa);
        if (feather > 0 && diff <= tol + feather) {
          const factor = (diff - tol) / feather;
          out[idx + 3] = clampByte(out[idx + 3] * factor);
        } else if (params.antiAlias && diff <= edgeRange) {
          out[idx + 3] = clampByte(out[idx + 3] * 0.5);
        }
      }
    }
  }

  return { data: out, selectedPixels };
}

export function colorKeyEraseBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  targetRgb: [number, number, number],
  tolerance: number,
  feather: number,
): { data: Uint8ClampedArray; erasedPixels: number } {
  const out = new Uint8ClampedArray(data);
  const total = width * height;
  if (width <= 0 || height <= 0 || out.length < total * 4) {
    return { data: out, erasedPixels: 0 };
  }

  const tr = clampByte(targetRgb[0]);
  const tg = clampByte(targetRgb[1]);
  const tb = clampByte(targetRgb[2]);
  const tol = Math.max(0, tolerance);
  const f = Math.max(0, feather);
  let erasedPixels = 0;

  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    const origAlpha = out[idx + 3];
    if (origAlpha === 0) continue;

    const diff = maxChannelDiffRgb(out, idx, tr, tg, tb);
    if (diff <= tol) {
      out[idx + 3] = 0;
      erasedPixels++;
    } else if (f > 0 && diff <= tol + f) {
      const factor = (diff - tol) / f;
      out[idx + 3] = clampByte(origAlpha * factor);
      erasedPixels++;
    }
  }

  return { data: out, erasedPixels };
}

export function rotate90CwBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): PixelBuffer {
  const outWidth = height;
  const outHeight = width;
  const out = new Uint8ClampedArray(outWidth * outHeight * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      const dx = height - 1 - y;
      const dy = x;
      const dst = (dy * outWidth + dx) * 4;
      out[dst] = data[src];
      out[dst + 1] = data[src + 1];
      out[dst + 2] = data[src + 2];
      out[dst + 3] = data[src + 3];
    }
  }

  return { data: out, width: outWidth, height: outHeight };
}

export function rotate180Buffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): PixelBuffer {
  const out = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      const dst = ((height - 1 - y) * width + (width - 1 - x)) * 4;
      out[dst] = data[src];
      out[dst + 1] = data[src + 1];
      out[dst + 2] = data[src + 2];
      out[dst + 3] = data[src + 3];
    }
  }

  return { data: out, width, height };
}

export function flipHorizontalBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): PixelBuffer {
  const out = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      const dst = (y * width + (width - 1 - x)) * 4;
      out[dst] = data[src];
      out[dst + 1] = data[src + 1];
      out[dst + 2] = data[src + 2];
      out[dst + 3] = data[src + 3];
    }
  }

  return { data: out, width, height };
}

export function flipVerticalBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): PixelBuffer {
  const out = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      const dst = ((height - 1 - y) * width + x) * 4;
      out[dst] = data[src];
      out[dst + 1] = data[src + 1];
      out[dst + 2] = data[src + 2];
      out[dst + 3] = data[src + 3];
    }
  }

  return { data: out, width, height };
}

function compositePixel(
  data: Uint8ClampedArray,
  idx: number,
  sr: number,
  sg: number,
  sb: number,
  saNorm: number,
): void {
  if (saNorm <= 0) return;

  const daNorm = data[idx + 3] / 255;
  const outA = saNorm + daNorm * (1 - saNorm);
  if (outA <= 0) {
    data[idx] = 0;
    data[idx + 1] = 0;
    data[idx + 2] = 0;
    data[idx + 3] = 0;
    return;
  }

  data[idx] = clampByte((sr * saNorm + data[idx] * daNorm * (1 - saNorm)) / outA);
  data[idx + 1] = clampByte((sg * saNorm + data[idx + 1] * daNorm * (1 - saNorm)) / outA);
  data[idx + 2] = clampByte((sb * saNorm + data[idx + 2] * daNorm * (1 - saNorm)) / outA);
  data[idx + 3] = clampByte(outA * 255);
}

export function paintBrushDab(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  hardness: number,
  rgba: [number, number, number, number],
): void {
  if (width <= 0 || height <= 0 || radius <= 0) return;

  const r = Math.max(0.5, radius);
  const h = Math.max(0, Math.min(1, hardness));
  const sr = clampByte(rgba[0]);
  const sg = clampByte(rgba[1]);
  const sb = clampByte(rgba[2]);
  const baseAlpha = clampByte(rgba[3]) / 255;
  if (baseAlpha <= 0) return;

  const minX = Math.max(0, Math.floor(cx - r));
  const maxX = Math.min(width - 1, Math.ceil(cx + r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxY = Math.min(height - 1, Math.ceil(cy + r));
  const innerRadius = r * h;

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const dist = Math.hypot(dx, dy);
      if (dist > r) continue;

      let falloff = 1;
      if (dist > innerRadius && r > innerRadius) {
        falloff = 1 - (dist - innerRadius) / (r - innerRadius);
      }

      const idx = (y * width + x) * 4;
      compositePixel(data, idx, sr, sg, sb, baseAlpha * Math.max(0, Math.min(1, falloff)));
    }
  }
}

export function drawShapeOnBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  kind: ShapeKind,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgba: [number, number, number, number],
  strokeWidth: number,
): void {
  if (width <= 0 || height <= 0) return;

  const sw = Math.max(1, Math.round(strokeWidth));
  const sr = clampByte(rgba[0]);
  const sg = clampByte(rgba[1]);
  const sb = clampByte(rgba[2]);
  const sa = clampByte(rgba[3]) / 255;

  const plot = (px: number, py: number) => {
    const ix = Math.round(px);
    const iy = Math.round(py);
    if (ix < 0 || iy < 0 || ix >= width || iy >= height) return;
    compositePixel(data, (iy * width + ix) * 4, sr, sg, sb, sa);
  };

  if (kind === 'line') {
    const ix0 = Math.round(x0);
    const iy0 = Math.round(y0);
    const ix1 = Math.round(x1);
    const iy1 = Math.round(y1);
    const steps = Math.max(Math.abs(ix1 - ix0), Math.abs(iy1 - iy0), 1);

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = ix0 + (ix1 - ix0) * t;
      const py = iy0 + (iy1 - iy0) * t;
      if (sw === 1) {
        plot(px, py);
      } else {
        paintBrushDab(data, width, height, px, py, sw / 2, 1, rgba);
      }
    }
    return;
  }

  const left = Math.round(Math.min(x0, x1));
  const right = Math.round(Math.max(x0, x1));
  const top = Math.round(Math.min(y0, y1));
  const bottom = Math.round(Math.max(y0, y1));

  if (kind === 'rect') {
    for (let y = Math.max(0, top); y <= Math.min(height - 1, bottom); y++) {
      for (let x = Math.max(0, left); x <= Math.min(width - 1, right); x++) {
        const onBorder =
          x < left + sw || x > right - sw || y < top + sw || y > bottom - sw;
        if (onBorder) {
          compositePixel(data, (y * width + x) * 4, sr, sg, sb, sa);
        }
      }
    }
    return;
  }

  if (kind === 'ellipse') {
    const rx = (right - left) / 2;
    const ry = (bottom - top) / 2;
    const cx = left + rx;
    const cy = top + ry;

    if (rx <= 0 || ry <= 0) {
      plot(cx, cy);
      return;
    }

    const innerRx = Math.max(0, rx - sw);
    const innerRy = Math.max(0, ry - sw);

    for (let y = Math.max(0, top); y <= Math.min(height - 1, bottom); y++) {
      const dy = y - cy;
      for (let x = Math.max(0, left); x <= Math.min(width - 1, right); x++) {
        const dx = x - cx;
        const outerVal = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
        if (outerVal > 1.05) continue;

        if (innerRx <= 0 || innerRy <= 0) {
          compositePixel(data, (y * width + x) * 4, sr, sg, sb, sa);
        } else {
          const innerVal = (dx * dx) / (innerRx * innerRx) + (dy * dy) / (innerRy * innerRy);
          if (innerVal >= 0.95) {
            compositePixel(data, (y * width + x) * 4, sr, sg, sb, sa);
          }
        }
      }
    }
  }
}

export function blendModeToCompositeOp(mode: BlendMode): GlobalCompositeOperation {
  switch (mode) {
    case 'multiply':
      return 'multiply';
    case 'screen':
      return 'screen';
    case 'overlay':
      return 'overlay';
    case 'normal':
    default:
      return 'source-over';
  }
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  if (typeof btoa === 'function') {
    const chunkSize = 0x8000;
    const parts: string[] = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      parts.push(String.fromCharCode(...slice));
    }
    return btoa(parts.join(''));
  }

  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    out += BASE64_ALPHABET[b0 >> 2];
    out += BASE64_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
    out += has1 ? BASE64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
    out += has2 ? BASE64_ALPHABET[b2 & 0x3f] : '=';
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  const cleaned = b64.replace(/[\r\n\s]+/g, '');
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  const outLen = Math.floor((cleaned.length * 3) / 4) - padding;
  const out = new Uint8Array(Math.max(0, outLen));
  let ptr = 0;
  for (let i = 0; i < cleaned.length; i += 4) {
    const c0 = BASE64_ALPHABET.indexOf(cleaned[i]);
    const c1 = BASE64_ALPHABET.indexOf(cleaned[i + 1]);
    const c2 = cleaned[i + 2] === '=' ? -1 : BASE64_ALPHABET.indexOf(cleaned[i + 2]);
    const c3 = cleaned[i + 3] === '=' ? -1 : BASE64_ALPHABET.indexOf(cleaned[i + 3]);
    if (c0 < 0 || c1 < 0) continue;
    if (ptr < out.length) out[ptr++] = (c0 << 2) | (c1 >> 4);
    if (c2 >= 0 && ptr < out.length) out[ptr++] = ((c1 & 0x0f) << 4) | (c2 >> 2);
    if (c3 >= 0 && ptr < out.length) out[ptr++] = ((c2 & 0x03) << 6) | c3;
  }
  return out;
}

function clampSelectionRect(
  width: number,
  height: number,
  rect: SelectionRect,
): { x0: number; y0: number; x1: number; y1: number } | null {
  if (
    width <= 0 ||
    height <= 0 ||
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0
  ) {
    return null;
  }

  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(width, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(height, Math.ceil(rect.y + rect.height));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x0, y0, x1, y1 };
}

export function clearRectInBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  rect: SelectionRect,
): { data: Uint8ClampedArray; cleared: number } {
  const out = new Uint8ClampedArray(data);
  if (width <= 0 || height <= 0 || out.length < width * height * 4) {
    return { data: out, cleared: 0 };
  }

  const bounds = clampSelectionRect(width, height, rect);
  if (!bounds) {
    return { data: out, cleared: 0 };
  }

  let cleared = 0;
  for (let y = bounds.y0; y < bounds.y1; y++) {
    const rowOffset = y * width * 4;
    for (let x = bounds.x0; x < bounds.x1; x++) {
      const idx = rowOffset + x * 4;
      if (out[idx + 3] > 0) cleared++;
      out[idx] = 0;
      out[idx + 1] = 0;
      out[idx + 2] = 0;
      out[idx + 3] = 0;
    }
  }

  return { data: out, cleared };
}

export function extractRectFromBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  rect: SelectionRect,
): { data: Uint8ClampedArray; width: number; height: number } {
  if (width <= 0 || height <= 0 || data.length < width * height * 4) {
    return { data: new Uint8ClampedArray(0), width: 0, height: 0 };
  }

  const bounds = clampSelectionRect(width, height, rect);
  if (!bounds) {
    return { data: new Uint8ClampedArray(0), width: 0, height: 0 };
  }

  const outWidth = bounds.x1 - bounds.x0;
  const outHeight = bounds.y1 - bounds.y0;
  const out = new Uint8ClampedArray(outWidth * outHeight * 4);
  const copyBytes = outWidth * 4;

  for (let y = 0; y < outHeight; y++) {
    const srcStart = ((bounds.y0 + y) * width + bounds.x0) * 4;
    out.set(data.subarray(srcStart, srcStart + copyBytes), y * copyBytes);
  }

  return { data: out, width: outWidth, height: outHeight };
}

export function blitRectIntoBuffer(
  dst: Uint8ClampedArray,
  dstW: number,
  dstH: number,
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  destX: number,
  destY: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dst);
  if (
    dstW <= 0 ||
    dstH <= 0 ||
    srcW <= 0 ||
    srcH <= 0 ||
    out.length < dstW * dstH * 4 ||
    src.length < srcW * srcH * 4 ||
    !Number.isFinite(destX) ||
    !Number.isFinite(destY)
  ) {
    return out;
  }

  const ox = Math.round(destX);
  const oy = Math.round(destY);
  const srcX0 = Math.max(0, -ox);
  const srcY0 = Math.max(0, -oy);
  const srcX1 = Math.min(srcW, dstW - ox);
  const srcY1 = Math.min(srcH, dstH - oy);

  if (srcX1 <= srcX0 || srcY1 <= srcY0) {
    return out;
  }

  for (let sy = srcY0; sy < srcY1; sy++) {
    const dy = sy + oy;
    const srcRow = sy * srcW * 4;
    const dstRow = dy * dstW * 4;
    for (let sx = srcX0; sx < srcX1; sx++) {
      const sIdx = srcRow + sx * 4;
      const saNorm = src[sIdx + 3] / 255;
      if (saNorm <= 0) continue;
      const dIdx = dstRow + (sx + ox) * 4;
      compositePixel(out, dIdx, src[sIdx], src[sIdx + 1], src[sIdx + 2], saNorm);
    }
  }

  return out;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RasterizeTextOptions {
  fontSize: number;
  fontFamily: string;
  color: string;
  bold?: boolean;
}

export function normalizeCropRect(
  rect: CropRect,
  srcWidth: number,
  srcHeight: number,
): CropRect {
  const maxW = Math.max(1, Math.floor(Number.isFinite(srcWidth) ? srcWidth : 1));
  const maxH = Math.max(1, Math.floor(Number.isFinite(srcHeight) ? srcHeight : 1));
  if (
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height)
  ) {
    return { x: 0, y: 0, width: maxW, height: maxH };
  }

  const x0 = Math.max(0, Math.min(maxW - 1, Math.round(rect.x)));
  const y0 = Math.max(0, Math.min(maxH - 1, Math.round(rect.y)));
  const x1 = Math.max(x0 + 1, Math.min(maxW, Math.round(rect.x + rect.width)));
  const y1 = Math.max(y0 + 1, Math.min(maxH, Math.round(rect.y + rect.height)));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export function cropBufferToRect(
  src: Uint8ClampedArray,
  srcWidth: number,
  srcHeight: number,
  rect: CropRect,
): { data: Uint8ClampedArray; width: number; height: number } {
  const empty1x1 = (): { data: Uint8ClampedArray; width: number; height: number } => ({
    data: new Uint8ClampedArray(4),
    width: 1,
    height: 1,
  });

  if (
    !Number.isFinite(srcWidth) ||
    !Number.isFinite(srcHeight) ||
    srcWidth <= 0 ||
    srcHeight <= 0 ||
    src.length < srcWidth * srcHeight * 4 ||
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0
  ) {
    return empty1x1();
  }

  const rawX0 = Math.round(rect.x);
  const rawY0 = Math.round(rect.y);
  const rawX1 = Math.round(rect.x + rect.width);
  const rawY1 = Math.round(rect.y + rect.height);
  if (rawX1 <= 0 || rawY1 <= 0 || rawX0 >= srcWidth || rawY0 >= srcHeight) {
    return empty1x1();
  }

  const bounds = normalizeCropRect(rect, srcWidth, srcHeight);
  const out = new Uint8ClampedArray(bounds.width * bounds.height * 4);
  const rowBytes = bounds.width * 4;

  for (let row = 0; row < bounds.height; row++) {
    const srcStart = ((bounds.y + row) * srcWidth + bounds.x) * 4;
    out.set(src.subarray(srcStart, srcStart + rowBytes), row * rowBytes);
  }

  return { data: out, width: bounds.width, height: bounds.height };
}

export function formatCanvasFont(opts: RasterizeTextOptions): string {
  const size = Number.isFinite(opts.fontSize) && opts.fontSize > 0 ? opts.fontSize : 16;
  const family = opts.fontFamily.trim() || 'sans-serif';
  return `${opts.bold ? '700 ' : ''}${size}px ${family}`;
}

export function rasterizeTextToBuffer(
  width: number,
  height: number,
  text: string,
  x: number,
  y: number,
  opts: RasterizeTextOptions,
): Uint8ClampedArray {
  const w = Number.isFinite(width) ? Math.max(0, Math.floor(width)) : 0;
  const h = Number.isFinite(height) ? Math.max(0, Math.floor(height)) : 0;
  const out = new Uint8ClampedArray(w * h * 4);

  if (w <= 0 || h <= 0 || !text.trim() || typeof document === 'undefined') {
    return out;
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;

  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return out;
  }
  if (!ctx) {
    return out;
  }

  const fontSize = Number.isFinite(opts.fontSize) && opts.fontSize > 0 ? opts.fontSize : 16;
  ctx.textBaseline = 'top';
  ctx.fillStyle = opts.color;
  ctx.font = formatCanvasFont(opts);

  const lineHeight = Math.round(fontSize * 1.25);
  const drawX = Number.isFinite(x) ? x : 0;
  const drawY = Number.isFinite(y) ? y : 0;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], drawX, drawY + i * lineHeight);
  }

  return new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data);
}

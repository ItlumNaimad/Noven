import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CANVAS_PRESETS,
  applyBoxBlur,
  applyColorAdjustments,
  applyGrayscale,
  applyInvert,
  base64ToBytes,
  blendModeToCompositeOp,
  blitRectIntoBuffer,
  bytesToBase64,
  clampByte,
  clearRectInBuffer,
  colorKeyEraseBuffer,
  computeTrimBounds,
  cropBufferToRect,
  drawShapeOnBuffer,
  extractRectFromBuffer,
  flipHorizontalBuffer,
  flipVerticalBuffer,
  floodFillBuffer,
  formatCanvasFont,
  hexToRgba,
  hsvToRgb,
  magicWandClearBuffer,
  normalizeCropRect,
  paintBrushDab,
  rasterizeTextToBuffer,
  resizeBuffer,
  rgbToHsv,
  rgbaToHex,
  rotate180Buffer,
  rotate90CwBuffer,
} from '../engine/canvasEngine';
import {
  MAX_HISTORY,
  activeLayer,
  activeView,
  addLayer,
  canRedo,
  canUndo,
  duplicateLayer,
  getCompositeRgba,
  historyLabels,
  layerCanvasRevision,
  mergeLayerDown,
  newDocument,
  photoDoc,
  pushHistory,
  redo,
  removeLayer,
  reorderLayers,
  selectLayer,
  setCompositeRgbaProvider,
  toggleLayerLock,
  toggleLayerVisibility,
  undo,
  updateLayerProps,
} from '../stores/photoStore';
import {
  colorKeyErase,
  getPhotoStatus,
  isTauriRuntime,
  magicWandClear,
  transformRgba,
} from '../services/photoApi';
import {
  DEFAULT_PHOTO_SETTINGS,
  clampPhotoUiZoom,
  photoSettings,
  photoSettingsOpen,
  resetPhotoSettings,
  setPhotoSettingsOpen,
  updatePhotoSettings,
} from '../utils/photoSettings';

function makeBuffer(width: number, height: number, fill: [number, number, number, number] = [0, 0, 0, 0]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = fill[0];
    data[i * 4 + 1] = fill[1];
    data[i * 4 + 2] = fill[2];
    data[i * 4 + 3] = fill[3];
  }
  return data;
}

function setPx(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  rgba: [number, number, number, number],
) {
  const idx = (y * width + x) * 4;
  data[idx] = rgba[0];
  data[idx + 1] = rgba[1];
  data[idx + 2] = rgba[2];
  data[idx + 3] = rgba[3];
}

function getPx(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
): [number, number, number, number] {
  const idx = (y * width + x) * 4;
  return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
}

describe('canvasEngine color and utility helpers', () => {
  it('clamps bytes and converts hex/rgba/hsv accurately', () => {
    expect(clampByte(-12)).toBe(0);
    expect(clampByte(300)).toBe(255);
    expect(clampByte(127.6)).toBe(128);
    expect(clampByte(Number.NaN)).toBe(0);

    expect(hexToRgba('#ff0080')).toEqual([255, 0, 128, 255]);
    expect(hexToRgba('#f08')).toEqual([255, 0, 136, 255]);
    expect(hexToRgba('#11223380')).toEqual([17, 34, 51, 128]);
    expect(hexToRgba('#112233', 64)).toEqual([17, 34, 51, 64]);
    expect(rgbaToHex(17, 34, 255)).toBe('#1122ff');

    expect(hsvToRgb(0, 1, 1)).toEqual([255, 0, 0]);
    expect(hsvToRgb(120, 1, 1)).toEqual([0, 255, 0]);
    expect(hsvToRgb(240, 1, 1)).toEqual([0, 0, 255]);
    const [h, s, v] = rgbToHsv(255, 0, 0);
    expect(h).toBeCloseTo(0);
    expect(s).toBeCloseTo(1);
    expect(v).toBeCloseTo(1);

    expect(blendModeToCompositeOp('normal')).toBe('source-over');
    expect(blendModeToCompositeOp('multiply')).toBe('multiply');
    expect(blendModeToCompositeOp('screen')).toBe('screen');
    expect(blendModeToCompositeOp('overlay')).toBe('overlay');
    expect(DEFAULT_CANVAS_PRESETS.length).toBe(6);
  });

  it('round-trips base64 byte encoding', () => {
    const src = new Uint8Array([0, 1, 127, 128, 254, 255]);
    expect(base64ToBytes(bytesToBase64(src))).toEqual(src);
  });
});

describe('canvasEngine pixel buffer operations', () => {
  it('computes trim bounds for empty and non-empty buffers', () => {
    const empty = makeBuffer(8, 8);
    expect(computeTrimBounds(empty, 8, 8)).toEqual({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      isEmpty: true,
    });

    const buf = makeBuffer(8, 8);
    setPx(buf, 8, 2, 3, [255, 0, 0, 255]);
    setPx(buf, 8, 5, 6, [0, 255, 0, 100]);
    expect(computeTrimBounds(buf, 8, 8)).toEqual({
      x: 2,
      y: 3,
      width: 4,
      height: 4,
      isEmpty: false,
    });
  });

  it('flood fills contiguous and non-contiguous regions without mutating source', () => {
    const buf = makeBuffer(5, 3, [255, 255, 255, 255]);
    // Vertical wall at x=2 separating left and right white halves
    for (let y = 0; y < 3; y++) {
      setPx(buf, 5, 2, y, [0, 0, 0, 255]);
    }

    const contig = floodFillBuffer(buf, 5, 3, 0, 0, [255, 0, 0, 255], 0, true);
    expect(contig.filled).toBe(6);
    expect(getPx(contig.data, 5, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(getPx(contig.data, 5, 4, 0)).toEqual([255, 255, 255, 255]);
    // Original buffer remains untouched
    expect(getPx(buf, 5, 0, 0)).toEqual([255, 255, 255, 255]);

    const global = floodFillBuffer(buf, 5, 3, 0, 0, [0, 0, 255, 255], 0, false);
    expect(global.filled).toBe(12);
    expect(getPx(global.data, 5, 4, 2)).toEqual([0, 0, 255, 255]);
    expect(getPx(global.data, 5, 2, 1)).toEqual([0, 0, 0, 255]);
  });

  it('clears background with magic wand (contiguous and non-contiguous)', () => {
    const buf = makeBuffer(5, 3, [250, 250, 250, 255]);
    for (let y = 0; y < 3; y++) {
      setPx(buf, 5, 2, y, [10, 20, 30, 255]);
    }
    setPx(buf, 5, 1, 1, [242, 244, 246, 255]);

    const contig = magicWandClearBuffer(buf, 5, 3, 0, 0, {
      tolerance: 10,
      feather: 0,
      contiguous: true,
      antiAlias: false,
    });
    expect(contig.selectedPixels).toBe(6);
    expect(getPx(contig.data, 5, 0, 0)[3]).toBe(0);
    expect(getPx(contig.data, 5, 1, 1)[3]).toBe(0);
    expect(getPx(contig.data, 5, 2, 1)[3]).toBe(255);
    expect(getPx(contig.data, 5, 4, 0)[3]).toBe(255);

    const nonContig = magicWandClearBuffer(buf, 5, 3, 0, 0, {
      tolerance: 10,
      feather: 0,
      contiguous: false,
      antiAlias: false,
    });
    expect(nonContig.selectedPixels).toBe(12);
    expect(getPx(nonContig.data, 5, 4, 2)[3]).toBe(0);
    expect(getPx(nonContig.data, 5, 2, 1)[3]).toBe(255);
  });

  it('erases target color key with tolerance and feathering', () => {
    const buf = makeBuffer(4, 1, [0, 255, 0, 255]);
    setPx(buf, 4, 1, 0, [15, 245, 10, 255]); // within tolerance=20
    setPx(buf, 4, 2, 0, [30, 225, 0, 255]); // maxDiff=30 -> half alpha with feather=20
    setPx(buf, 4, 3, 0, [255, 0, 0, 255]); // untouched

    const res = colorKeyEraseBuffer(buf, 4, 1, [0, 255, 0], 20, 20);
    expect(res.erasedPixels).toBe(3);
    expect(getPx(res.data, 4, 0, 0)[3]).toBe(0);
    expect(getPx(res.data, 4, 1, 0)[3]).toBe(0);
    expect(getPx(res.data, 4, 2, 0)[3]).toBeGreaterThan(100);
    expect(getPx(res.data, 4, 2, 0)[3]).toBeLessThan(160);
    expect(getPx(res.data, 4, 3, 0)[3]).toBe(255);
  });

  it('rotates and flips buffers accurately', () => {
    const buf = makeBuffer(3, 2);
    setPx(buf, 3, 0, 0, [1, 0, 0, 255]);
    setPx(buf, 3, 2, 0, [2, 0, 0, 255]);
    setPx(buf, 3, 0, 1, [3, 0, 0, 255]);
    setPx(buf, 3, 2, 1, [4, 0, 0, 255]);

    const r90 = rotate90CwBuffer(buf, 3, 2);
    expect(r90.width).toBe(2);
    expect(r90.height).toBe(3);
    expect(getPx(r90.data, 2, 1, 0)[0]).toBe(1);
    expect(getPx(r90.data, 2, 1, 2)[0]).toBe(2);
    expect(getPx(r90.data, 2, 0, 0)[0]).toBe(3);
    expect(getPx(r90.data, 2, 0, 2)[0]).toBe(4);

    const r180 = rotate180Buffer(buf, 3, 2);
    expect(getPx(r180.data, 3, 2, 1)[0]).toBe(1);
    expect(getPx(r180.data, 3, 0, 0)[0]).toBe(4);

    const fh = flipHorizontalBuffer(buf, 3, 2);
    expect(getPx(fh.data, 3, 2, 0)[0]).toBe(1);
    expect(getPx(fh.data, 3, 0, 0)[0]).toBe(2);

    const fv = flipVerticalBuffer(buf, 3, 2);
    expect(getPx(fv.data, 3, 0, 1)[0]).toBe(1);
    expect(getPx(fv.data, 3, 0, 0)[0]).toBe(3);
  });

  it('paints brush dabs with hardness falloff and draws shapes', () => {
    const buf = makeBuffer(11, 11);
    paintBrushDab(buf, 11, 11, 5, 5, 4, 0.25, [255, 0, 0, 255]);
    expect(getPx(buf, 11, 5, 5)).toEqual([255, 0, 0, 255]);
    expect(getPx(buf, 11, 8, 5)[3]).toBeGreaterThan(0);
    expect(getPx(buf, 11, 8, 5)[3]).toBeLessThan(255);
    expect(getPx(buf, 11, 0, 0)[3]).toBe(0);

    const shapeBuf = makeBuffer(12, 12);
    drawShapeOnBuffer(shapeBuf, 12, 12, 'rect', 2, 2, 9, 9, [0, 255, 0, 255], 1);
    expect(getPx(shapeBuf, 12, 2, 2)[3]).toBe(255);
    expect(getPx(shapeBuf, 12, 9, 9)[3]).toBe(255);
    expect(getPx(shapeBuf, 12, 5, 5)[3]).toBe(0);

    drawShapeOnBuffer(shapeBuf, 12, 12, 'line', 0, 0, 11, 11, [0, 0, 255, 255], 1);
    expect(getPx(shapeBuf, 12, 5, 5)).toEqual([0, 0, 255, 255]);
  });
});

describe('photoStore lifecycle, layers, and undo/redo', () => {
  it('manages documents, layers, reordering, and merge down', () => {
    const revBefore = layerCanvasRevision();
    const doc = newDocument('Sprite Test', 64, 64, 'transparent', 'proj-1');
    expect(doc.width).toBe(64);
    expect(doc.layers).toHaveLength(1);
    expect(activeView()).toBe('studio');
    expect(layerCanvasRevision()).toBeGreaterThan(revBefore);

    const baseId = doc.layers[0].id;
    expect(removeLayer(baseId)).toBe(false);

    const l2 = addLayer('Ink');
    expect(l2).not.toBeNull();
    expect(photoDoc()?.layers).toHaveLength(2);
    expect(activeLayer()?.id).toBe(l2!.id);

    const l2Copy = duplicateLayer(l2!.id);
    expect(l2Copy).not.toBeNull();
    expect(l2Copy?.name).toBe('Ink Copy');
    expect(photoDoc()?.layers).toHaveLength(3);

    toggleLayerVisibility(l2!.id);
    expect(photoDoc()?.layers.find((l) => l.id === l2!.id)?.visible).toBe(false);

    toggleLayerLock(l2!.id);
    expect(photoDoc()?.layers.find((l) => l.id === l2!.id)?.locked).toBe(true);

    updateLayerProps(l2!.id, { opacity: 0.4 });
    expect(photoDoc()?.layers.find((l) => l.id === l2!.id)?.opacity).toBe(0.4);

    selectLayer(baseId);
    expect(activeLayer()?.id).toBe(baseId);

    reorderLayers(0, 2);
    expect(photoDoc()?.layers[2].id).toBe(baseId);

    expect(mergeLayerDown(baseId)).toBe(true);
    expect(photoDoc()?.layers).toHaveLength(2);

    const fakeComposite = makeBuffer(2, 2, [10, 20, 30, 255]);
    setCompositeRgbaProvider(() => fakeComposite);
    expect(getCompositeRgba()).toBe(fakeComposite);
    setCompositeRgbaProvider(null);
    expect(getCompositeRgba()).toBeNull();
  });

  it('supports undo/redo ring buffer capped at 40 snapshots', () => {
    newDocument('History Test', 32, 32);
    expect(canUndo()).toBe(false);
    expect(canRedo()).toBe(false);

    for (let i = 0; i < MAX_HISTORY + 10; i++) {
      pushHistory(`Step ${i}`);
      updateLayerProps(activeLayer()!.id, { name: `Step ${i}` });
    }

    expect(historyLabels()).toHaveLength(MAX_HISTORY);
    expect(historyLabels()[0]).toBe('Step 10');
    expect(canUndo()).toBe(true);

    expect(undo()).toBe(true);
    expect(activeLayer()?.name).toBe(`Step ${MAX_HISTORY + 8}`);
    expect(canRedo()).toBe(true);

    expect(redo()).toBe(true);
    expect(activeLayer()?.name).toBe(`Step ${MAX_HISTORY + 9}`);
    expect(canRedo()).toBe(false);
  });
});

describe('photoApi browser preview fallbacks', () => {
  it('runs transforms and background removal offline in non-Tauri runtime', async () => {
    expect(isTauriRuntime()).toBe(false);
    const status = await getPhotoStatus();
    expect(status.app_name).toBe('Noven Photo');
    expect(status.core_ready).toBe(true);

    const buf = makeBuffer(2, 2, [255, 255, 255, 255]);
    setPx(buf, 2, 0, 0, [0, 0, 0, 255]);
    const b64 = bytesToBase64(new Uint8Array(buf.buffer));

    const rot = await transformRgba(b64, 2, 2, 'rotate_90_cw');
    const rotBytes = new Uint8ClampedArray(base64ToBytes(rot.rgbaBase64));
    expect(rot.width).toBe(2);
    expect(getPx(rotBytes, 2, 1, 0)).toEqual([0, 0, 0, 255]);

    const wand = await magicWandClear(b64, 2, 2, 1, 1, {
      tolerance: 0,
      feather: 0,
      contiguous: true,
      antiAlias: false,
    });
    expect(wand.selectedPixels).toBe(3);

    const key = await colorKeyErase(b64, 2, 2, [255, 255, 255], 0, 0);
    expect(key.erasedPixels).toBe(3);
  });
});

describe('canvasEngine selection buffer helpers', () => {
  it('clears rect non-destructively with bounds clamping and alpha count', () => {
    const buf = makeBuffer(4, 4, [20, 40, 60, 255]);
    setPx(buf, 4, 1, 1, [0, 0, 0, 0]);

    const partial = clearRectInBuffer(buf, 4, 4, { x: 1, y: 1, width: 2, height: 2 });
    expect(partial.cleared).toBe(3);
    expect(getPx(partial.data, 4, 1, 1)).toEqual([0, 0, 0, 0]);
    expect(getPx(partial.data, 4, 2, 2)).toEqual([0, 0, 0, 0]);
    expect(getPx(partial.data, 4, 0, 0)).toEqual([20, 40, 60, 255]);
    expect(getPx(partial.data, 4, 3, 3)).toEqual([20, 40, 60, 255]);
    // Source remains untouched
    expect(getPx(buf, 4, 2, 2)).toEqual([20, 40, 60, 255]);

    const clamped = clearRectInBuffer(buf, 4, 4, { x: -2, y: -1, width: 4, height: 3 });
    expect(clamped.cleared).toBe(3); // (0,0), (1,0), (0,1); (1,1) already transparent
    expect(getPx(clamped.data, 4, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(getPx(clamped.data, 4, 1, 0)).toEqual([0, 0, 0, 0]);
    expect(getPx(clamped.data, 4, 2, 0)).toEqual([20, 40, 60, 255]);
    expect(getPx(clamped.data, 4, 0, 2)).toEqual([20, 40, 60, 255]);

    const outside = clearRectInBuffer(buf, 4, 4, { x: 10, y: 10, width: 2, height: 2 });
    expect(outside.cleared).toBe(0);
    expect(outside.data).toEqual(buf);
  });

  it('extracts and blits rects with roundtrip move, negative clipping, and alpha-over blending', () => {
    const src = makeBuffer(4, 4);
    setPx(src, 4, 1, 1, [255, 0, 0, 255]);
    setPx(src, 4, 2, 1, [0, 255, 0, 255]);
    setPx(src, 4, 1, 2, [0, 0, 255, 128]);

    const extracted = extractRectFromBuffer(src, 4, 4, { x: 1, y: 1, width: 2, height: 2 });
    expect(extracted.width).toBe(2);
    expect(extracted.height).toBe(2);
    expect(getPx(extracted.data, 2, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(getPx(extracted.data, 2, 1, 0)).toEqual([0, 255, 0, 255]);
    expect(getPx(extracted.data, 2, 0, 1)).toEqual([0, 0, 255, 128]);

    const clampedExtract = extractRectFromBuffer(src, 4, 4, { x: -1, y: 0, width: 3, height: 2 });
    expect(clampedExtract.width).toBe(2);
    expect(clampedExtract.height).toBe(2);
    expect(getPx(clampedExtract.data, 2, 1, 1)).toEqual([255, 0, 0, 255]);

    // Roundtrip cut & move onto cleared copy
    const cleared = clearRectInBuffer(src, 4, 4, { x: 1, y: 1, width: 2, height: 2 });
    const moved = blitRectIntoBuffer(
      cleared.data,
      4,
      4,
      extracted.data,
      extracted.width,
      extracted.height,
      2,
      2,
    );
    expect(getPx(moved, 4, 1, 1)).toEqual([0, 0, 0, 0]);
    expect(getPx(moved, 4, 2, 2)).toEqual([255, 0, 0, 255]);
    expect(getPx(moved, 4, 3, 2)).toEqual([0, 255, 0, 255]);
    expect(getPx(moved, 4, 2, 3)).toEqual([0, 0, 255, 128]);

    // Negative offset clipping + source-over alpha blending
    const dst = makeBuffer(3, 3, [255, 255, 255, 255]);
    const patch = makeBuffer(2, 2);
    setPx(patch, 2, 0, 0, [0, 0, 0, 255]); // clipped out at (-1, -1)
    setPx(patch, 2, 1, 1, [0, 0, 255, 128]); // lands at (0, 0) blended over white

    const blitted = blitRectIntoBuffer(dst, 3, 3, patch, 2, 2, -1, -1);
    const corner = getPx(blitted, 3, 0, 0);
    expect(corner[0]).toBeGreaterThan(120);
    expect(corner[0]).toBeLessThan(135);
    expect(corner[1]).toBeGreaterThan(120);
    expect(corner[1]).toBeLessThan(135);
    expect(corner[2]).toBe(255);
    expect(corner[3]).toBe(255);
    expect(getPx(blitted, 3, 1, 1)).toEqual([255, 255, 255, 255]);
    // Destination remains untouched
    expect(getPx(dst, 3, 0, 0)).toEqual([255, 255, 255, 255]);
  });
});

describe('photoSettings persisted store', () => {
  it('uses slate default theme, clamps zoom, updates, and resets settings', () => {
    resetPhotoSettings();
    expect(photoSettings()).toEqual(DEFAULT_PHOTO_SETTINGS);
    expect(photoSettings().theme).toBe('slate');
    expect(photoSettings().checkerboard).toBe('medium');
    expect(photoSettings().uiZoom).toBe(1.0);
    expect(photoSettings().showRulers).toBe(true);
    expect(photoSettings().showDocTabs).toBe(true);
    expect(photoSettings().defaultGrid).toBe(16);
    expect(photoSettings().defaultBg).toBe('transparent');

    expect(clampPhotoUiZoom(0.2)).toBe(0.85);
    expect(clampPhotoUiZoom(2.5)).toBe(1.4);
    expect(clampPhotoUiZoom(1.15)).toBe(1.15);
    expect(clampPhotoUiZoom(Number.NaN)).toBe(1.0);

    updatePhotoSettings({
      theme: 'light',
      checkerboard: 'dark',
      uiZoom: 1.8,
      showRulers: false,
      defaultGrid: 32,
      defaultBg: 'black',
    });
    expect(photoSettings()).toEqual({
      ...DEFAULT_PHOTO_SETTINGS,
      theme: 'light',
      checkerboard: 'dark',
      uiZoom: 1.4,
      showRulers: false,
      showDocTabs: true,
      defaultGrid: 32,
      defaultBg: 'black',
    });

    if (typeof globalThis.localStorage !== 'undefined') {
      const saved = JSON.parse(globalThis.localStorage.getItem('noven_photo_settings_v1') || '{}');
      expect(saved.theme).toBe('light');
      expect(saved.uiZoom).toBe(1.4);
    }

    setPhotoSettingsOpen(true);
    expect(photoSettingsOpen()).toBe(true);
    setPhotoSettingsOpen(false);
    expect(photoSettingsOpen()).toBe(false);

    resetPhotoSettings();
    expect(photoSettings()).toEqual(DEFAULT_PHOTO_SETTINGS);
  });
});

describe('canvasEngine crop and text rasterization helpers', () => {
  it('normalizes crop rects cleanly with rounding and bounds clamping', () => {
    expect(normalizeCropRect({ x: 1.4, y: 2.6, width: 3.2, height: 2.1 }, 10, 10)).toEqual({
      x: 1,
      y: 3,
      width: 4,
      height: 2,
    });
    expect(normalizeCropRect({ x: -5, y: -2, width: 8, height: 6 }, 10, 10)).toEqual({
      x: 0,
      y: 0,
      width: 3,
      height: 4,
    });
    expect(normalizeCropRect({ x: 9, y: 9, width: 5, height: 5 }, 10, 10)).toEqual({
      x: 9,
      y: 9,
      width: 1,
      height: 1,
    });
    expect(normalizeCropRect({ x: Number.NaN, y: 0, width: 4, height: 4 }, 8, 6)).toEqual({
      x: 0,
      y: 0,
      width: 8,
      height: 6,
    });
  });

  it('crops sub-rectangles accurately and handles clamping and invalid rects safely', () => {
    const src = makeBuffer(4, 3);
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 4; x++) {
        setPx(src, 4, x, y, [x * 10, y * 10, x + y, 255]);
      }
    }

    const sub = cropBufferToRect(src, 4, 3, { x: 1, y: 1, width: 2, height: 2 });
    expect(sub.width).toBe(2);
    expect(sub.height).toBe(2);
    expect(getPx(sub.data, 2, 0, 0)).toEqual([10, 10, 2, 255]);
    expect(getPx(sub.data, 2, 1, 0)).toEqual([20, 10, 3, 255]);
    expect(getPx(sub.data, 2, 0, 1)).toEqual([10, 20, 3, 255]);
    expect(getPx(sub.data, 2, 1, 1)).toEqual([20, 20, 4, 255]);

    const clamped = cropBufferToRect(src, 4, 3, { x: -1, y: 1, width: 3, height: 5 });
    expect(clamped.width).toBe(2);
    expect(clamped.height).toBe(2);
    expect(getPx(clamped.data, 2, 0, 0)).toEqual([0, 10, 1, 255]);
    expect(getPx(clamped.data, 2, 1, 1)).toEqual([10, 20, 3, 255]);

    const frac = cropBufferToRect(src, 4, 3, { x: 0.6, y: 0.4, width: 1.8, height: 1.2 });
    expect(frac.width).toBe(1);
    expect(frac.height).toBe(2);
    expect(getPx(frac.data, 1, 0, 0)).toEqual([10, 0, 1, 255]);
    expect(getPx(frac.data, 1, 0, 1)).toEqual([10, 10, 2, 255]);

    const oob = cropBufferToRect(src, 4, 3, { x: 10, y: 10, width: 2, height: 2 });
    expect(oob.width).toBe(1);
    expect(oob.height).toBe(1);
    expect(oob.data).toEqual(new Uint8ClampedArray([0, 0, 0, 0]));

    const zero = cropBufferToRect(src, 4, 3, { x: 1, y: 1, width: 0, height: 0 });
    expect(zero.width).toBe(1);
    expect(zero.height).toBe(1);
    expect(zero.data).toEqual(new Uint8ClampedArray([0, 0, 0, 0]));

    const badSrc = cropBufferToRect(new Uint8ClampedArray(0), 0, 0, {
      x: 0,
      y: 0,
      width: 2,
      height: 2,
    });
    expect(badSrc.width).toBe(1);
    expect(badSrc.height).toBe(1);
    expect(badSrc.data).toEqual(new Uint8ClampedArray([0, 0, 0, 0]));
  });

  it('formats canvas fonts and rasterizes text safely without throwing in Node/jsdom', () => {
    expect(
      formatCanvasFont({ fontSize: 24, fontFamily: 'Inter, sans-serif', color: '#fff' }),
    ).toBe('24px Inter, sans-serif');
    expect(
      formatCanvasFont({ fontSize: 18, fontFamily: 'monospace', color: '#000', bold: true }),
    ).toBe('700 18px monospace');
    expect(formatCanvasFont({ fontSize: 0, fontFamily: '   ', color: '#fff' })).toBe(
      '16px sans-serif',
    );

    const opts = { fontSize: 16, fontFamily: 'sans-serif', color: '#ffffff' };
    const buf = rasterizeTextToBuffer(12, 8, 'Hello\nWorld', 1, 1, opts);
    expect(buf).toBeInstanceOf(Uint8ClampedArray);
    expect(buf.length).toBe(12 * 8 * 4);

    const empty = rasterizeTextToBuffer(6, 4, '   ', 0, 0, opts);
    expect(empty.length).toBe(6 * 4 * 4);
    expect(empty.every((v) => v === 0)).toBe(true);

    expect(rasterizeTextToBuffer(0, 4, 'Hi', 0, 0, opts).length).toBe(0);
    expect(rasterizeTextToBuffer(4, -2, 'Hi', 0, 0, opts).length).toBe(0);
  });
});

describe('canvasEngine color adjustments, filters, blur, and resampling', () => {
  it('applies color adjustments non-mutatingly with identity copy, brightness, contrast, saturation, and hue shift', () => {
    const src = new Uint8ClampedArray([
      255, 0, 0, 200,
      100, 150, 200, 128,
      50, 50, 50, 0,
    ]);
    const snapshot = new Uint8ClampedArray(src);

    // Identity copy returns a distinct Uint8ClampedArray with identical bytes
    const id = applyColorAdjustments(src, {
      brightness: 0,
      contrast: 0,
      saturation: 0,
      hueShift: 0,
    });
    expect(id).not.toBe(src);
    expect(id).toEqual(src);

    // Brightness shift lifts channels and preserves alpha
    const brighter = applyColorAdjustments(src, {
      brightness: 20,
      contrast: 0,
      saturation: 0,
      hueShift: 0,
    });
    expect(brighter[4]).toBe(151); // 100 + round(51)
    expect(brighter[5]).toBe(201); // 150 + 51
    expect(brighter[6]).toBe(251); // 200 + 51
    expect(brighter[7]).toBe(128);
    expect(brighter[3]).toBe(200);

    // Contrast boost pushes dark values darker and light values lighter
    const highContrast = applyColorAdjustments(src, {
      brightness: 0,
      contrast: 50,
      saturation: 0,
      hueShift: 0,
    });
    expect(highContrast[4]).toBeLessThan(100); // below 128 gets darker
    expect(highContrast[6]).toBeGreaterThan(200); // above 128 gets brighter
    expect(highContrast[7]).toBe(128);

    // Full desaturation (-100) collapses RGB channels to equal gray values
    const desat = applyColorAdjustments(src, {
      brightness: 0,
      contrast: 0,
      saturation: -100,
      hueShift: 0,
    });
    expect(desat[0]).toBe(desat[1]);
    expect(desat[1]).toBe(desat[2]);
    expect(desat[3]).toBe(200);
    expect(desat[4]).toBe(desat[5]);
    expect(desat[5]).toBe(desat[6]);
    expect(desat[7]).toBe(128);

    // Hue shift +180 rotates pure red (255, 0, 0) to cyan (0, 255, 255)
    const rotated = applyColorAdjustments(src, {
      brightness: 0,
      contrast: 0,
      saturation: 0,
      hueShift: 180,
    });
    expect(Array.from(rotated.slice(0, 4))).toEqual([0, 255, 255, 200]);

    // Source never mutated
    expect(src).toEqual(snapshot);
  });

  it('inverts RGB channels while preserving alpha and restores exact pixels on double-invert', () => {
    const src = new Uint8ClampedArray([10, 128, 250, 77, 0, 255, 42, 0]);
    const inv = applyInvert(src);
    expect(inv).not.toBe(src);
    expect(Array.from(inv)).toEqual([245, 127, 5, 77, 255, 0, 213, 0]);

    const restored = applyInvert(inv);
    expect(restored).toEqual(src);
    expect(Array.from(src)).toEqual([10, 128, 250, 77, 0, 255, 42, 0]);
  });

  it('computes Rec.709 grayscale luminance and preserves alpha', () => {
    const src = new Uint8ClampedArray([
      255, 0, 0, 255,   // 0.2126 * 255 = 54.213 -> 54
      0, 255, 0, 180,   // 0.7152 * 255 = 182.376 -> 182
      0, 0, 255, 40,    // 0.0722 * 255 = 18.411 -> 18
      100, 100, 100, 0, // 100
    ]);
    const gray = applyGrayscale(src);
    expect(gray).not.toBe(src);
    expect(Array.from(gray)).toEqual([
      54, 54, 54, 255,
      182, 182, 182, 180,
      18, 18, 18, 40,
      100, 100, 100, 0,
    ]);
  });

  it('applies separable alpha-aware box blur with identity radius 0, impulse smoothing, and no black fringe', () => {
    // Radius 0 returns an exact non-mutating copy
    const impulse = makeBuffer(5, 5, [0, 0, 0, 255]);
    setPx(impulse, 5, 2, 2, [255, 255, 255, 255]);

    const id = applyBoxBlur(impulse, 5, 5, 0);
    expect(id).not.toBe(impulse);
    expect(id).toEqual(impulse);

    // Radius 1 spreads center impulse evenly across the 3x3 neighborhood (255 / 9 = 28)
    const blurred = applyBoxBlur(impulse, 5, 5, 1);
    expect(getPx(blurred, 5, 2, 2)).toEqual([28, 28, 28, 255]);
    expect(getPx(blurred, 5, 1, 1)).toEqual([28, 28, 28, 255]);
    expect(getPx(blurred, 5, 3, 3)).toEqual([28, 28, 28, 255]);
    expect(getPx(blurred, 5, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(getPx(impulse, 5, 2, 2)).toEqual([255, 255, 255, 255]);

    // Alpha-aware: opaque red next to transparent [0,0,0,0] must not bleed black into RGB
    const alphaEdge = makeBuffer(4, 1, [0, 0, 0, 0]);
    setPx(alphaEdge, 4, 0, 0, [255, 0, 0, 255]);
    setPx(alphaEdge, 4, 1, 0, [255, 0, 0, 255]);

    const edgeBlur = applyBoxBlur(alphaEdge, 4, 1, 1);
    const feathered = getPx(edgeBlur, 4, 2, 0);
    expect(feathered[0]).toBe(255); // Pure red RGB preserved, no black fringe
    expect(feathered[1]).toBe(0);
    expect(feathered[2]).toBe(0);
    expect(feathered[3]).toBeGreaterThan(0);
    expect(feathered[3]).toBeLessThan(255);
    expect(getPx(edgeBlur, 4, 3, 0)).toEqual([0, 0, 0, 0]);
  });

  it('resizes buffers using nearest crisp blocks and smooth bilinear interpolation with exact byte lengths', () => {
    const src = makeBuffer(2, 2);
    setPx(src, 2, 0, 0, [255, 0, 0, 255]);
    setPx(src, 2, 1, 0, [0, 255, 0, 255]);
    setPx(src, 2, 0, 1, [0, 0, 255, 255]);
    setPx(src, 2, 1, 1, [255, 255, 0, 255]);
    const snapshot = new Uint8ClampedArray(src);

    // Nearest 2x2 -> 4x4 produces crisp 2x2 quadrants
    const near = resizeBuffer(src, 2, 2, 4, 4, 'nearest');
    expect(near.length).toBe(4 * 4 * 4);
    expect(getPx(near, 4, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(getPx(near, 4, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(getPx(near, 4, 2, 0)).toEqual([0, 255, 0, 255]);
    expect(getPx(near, 4, 3, 1)).toEqual([0, 255, 0, 255]);
    expect(getPx(near, 4, 0, 3)).toEqual([0, 0, 255, 255]);
    expect(getPx(near, 4, 3, 3)).toEqual([255, 255, 0, 255]);

    // Bilinear 2x1 black-to-white -> 4x1 produces smooth monotonic intermediate grays
    const ramp = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]);
    const smooth = resizeBuffer(ramp, 2, 1, 4, 1, 'bilinear');
    expect(smooth.length).toBe(4 * 1 * 4);
    expect(getPx(smooth, 4, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(getPx(smooth, 4, 1, 0)[0]).toBeGreaterThan(0);
    expect(getPx(smooth, 4, 1, 0)[0]).toBeLessThan(128);
    expect(getPx(smooth, 4, 2, 0)[0]).toBeGreaterThan(128);
    expect(getPx(smooth, 4, 2, 0)[0]).toBeLessThan(255);
    expect(getPx(smooth, 4, 3, 0)).toEqual([255, 255, 255, 255]);

    // Clamps non-positive / fractional target dims safely to integers >= 1
    const clamped = resizeBuffer(src, 2, 2, 0, -5, 'bilinear');
    expect(clamped.length).toBe(4);
    const same = resizeBuffer(src, 2, 2, 2, 2, 'bilinear');
    expect(same).not.toBe(src);
    expect(same).toEqual(src);

    // Source remains untouched
    expect(src).toEqual(snapshot);
  });
});

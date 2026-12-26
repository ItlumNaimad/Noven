import { describe, expect, it, vi } from 'vitest';
import type { ExportFormat } from '../types/photo';

vi.mock('../services/photoApi', () => ({
  pickSaveFile: vi.fn(),
  exportImageFile: vi.fn(),
  saveNvPhoto: vi.fn(),
  recordRecentFile: vi.fn(),
}));

import {
  computeScaledDimensions,
  estimateExportSizeKb,
} from '../components/ExportModal';

const ALL_FORMATS: ExportFormat[] = ['png', 'webp', 'jpg', 'ico', 'nvphoto'];

describe('estimateExportSizeKb', () => {
  it('returns 0 for zero or negative dimensions', () => {
    for (const format of ALL_FORMATS) {
      expect(estimateExportSizeKb(0, 512, format)).toBe(0);
      expect(estimateExportSizeKb(512, 0, format)).toBe(0);
      expect(estimateExportSizeKb(-64, 64, format)).toBe(0);
      expect(estimateExportSizeKb(64, -64, format)).toBe(0);
    }
  });

  it('returns positive kilobyte estimates for all 5 export formats', () => {
    for (const format of ALL_FORMATS) {
      const size = estimateExportSizeKb(512, 512, format);
      expect(size).toBeGreaterThan(0);
      expect(Number.isFinite(size)).toBe(true);
    }
  });

  it('increases monotonically with output resolution', () => {
    for (const format of ALL_FORMATS) {
      const small = estimateExportSizeKb(128, 128, format);
      const medium = estimateExportSizeKb(512, 512, format);
      const large = estimateExportSizeKb(1024, 1024, format);
      expect(medium).toBeGreaterThan(small);
      expect(large).toBeGreaterThan(medium);
    }
  });

  it('responds to quality parameter for lossy formats (webp and jpg)', () => {
    const webpLow = estimateExportSizeKb(512, 512, 'webp', 25);
    const webpHigh = estimateExportSizeKb(512, 512, 'webp', 95);
    expect(webpHigh).toBeGreaterThan(webpLow);

    const jpgLow = estimateExportSizeKb(512, 512, 'jpg', 25);
    const jpgHigh = estimateExportSizeKb(512, 512, 'jpg', 95);
    expect(jpgHigh).toBeGreaterThan(jpgLow);
  });

  it('ignores quality parameter for lossless formats (png, ico, nvphoto)', () => {
    for (const format of ['png', 'ico', 'nvphoto'] as const) {
      expect(estimateExportSizeKb(256, 256, format, 10)).toBe(
        estimateExportSizeKb(256, 256, format, 100),
      );
    }
  });

  it('produces sensible relative sizes across formats', () => {
    const webp = estimateExportSizeKb(512, 512, 'webp', 80);
    const png = estimateExportSizeKb(512, 512, 'png');
    const nvphoto = estimateExportSizeKb(512, 512, 'nvphoto');
    expect(webp).toBeLessThan(png);
    expect(nvphoto).toBeGreaterThan(png);
  });
});

describe('computeScaledDimensions', () => {
  it('allows independent width and height when aspect lock is off', () => {
    expect(computeScaledDimensions(512, 512, 300, 120, false, 'w')).toEqual({
      width: 300,
      height: 120,
    });
    expect(computeScaledDimensions(1920, 1080, 640, 640, false, 'h')).toEqual({
      width: 640,
      height: 640,
    });
  });

  it('preserves aspect ratio when aspect lock is on and width changes', () => {
    expect(computeScaledDimensions(1600, 900, 800, 900, true, 'w')).toEqual({
      width: 800,
      height: 450,
    });
    expect(computeScaledDimensions(512, 512, 256, 512, true, 'w')).toEqual({
      width: 256,
      height: 256,
    });
    expect(computeScaledDimensions(200, 300, 100, 300, true, 'w')).toEqual({
      width: 100,
      height: 150,
    });
  });

  it('preserves aspect ratio when aspect lock is on and height changes', () => {
    expect(computeScaledDimensions(1600, 900, 1600, 450, true, 'h')).toEqual({
      width: 800,
      height: 450,
    });
    expect(computeScaledDimensions(200, 300, 200, 600, true, 'h')).toEqual({
      width: 400,
      height: 600,
    });
  });

  it('rounds fractional scaled values cleanly and clamps minimums to 1px', () => {
    expect(computeScaledDimensions(100, 300, 33, 300, true, 'w')).toEqual({
      width: 33,
      height: 99,
    });
    expect(computeScaledDimensions(1000, 10, 5, 10, true, 'w')).toEqual({
      width: 5,
      height: 1,
    });
    expect(computeScaledDimensions(0, 0, -50, Number.NaN, true, 'w')).toEqual({
      width: 1,
      height: 1,
    });
  });
});

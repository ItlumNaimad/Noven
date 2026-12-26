import { describe, expect, it } from 'vitest';

const EDITABLE_PHOTO_EXTENSIONS = new Set([
  'png',
  'webp',
  'jpg',
  'jpeg',
  'ico',
  'bmp',
  'nvphoto',
]);

/**
 * Frontend mirror of `photo_bridge::is_editable_photo_file` in `src-tauri/src/photo_bridge.rs`.
 */
export function isEditablePhotoPath(path: string): boolean {
  const trimmed = path.trim();
  if (!trimmed) return false;
  const base = trimmed.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return false;
  const ext = base.slice(dot + 1).toLowerCase();
  return EDITABLE_PHOTO_EXTENSIONS.has(ext);
}

describe('photo_bridge extension contract', () => {
  it('accepts supported raster and .nvphoto extensions (case-insensitive)', () => {
    expect(isEditablePhotoPath('sprite.png')).toBe(true);
    expect(isEditablePhotoPath('assets/canvas.nvphoto')).toBe(true);
    expect(isEditablePhotoPath('banner.webp')).toBe(true);
    expect(isEditablePhotoPath('photo.jpg')).toBe(true);
    expect(isEditablePhotoPath('photo.jpeg')).toBe(true);
    expect(isEditablePhotoPath('app.ico')).toBe(true);
    expect(isEditablePhotoPath('bitmap.bmp')).toBe(true);
    expect(isEditablePhotoPath('C:\\proj\\HERO.PNG')).toBe(true);
    expect(isEditablePhotoPath('  design/Mock.NvPhoto  ')).toBe(true);
  });

  it('rejects non-photo files, compound non-photo extensions, and missing extensions', () => {
    expect(isEditablePhotoPath('src/lib.rs')).toBe(false);
    expect(isEditablePhotoPath('docs/notes.md')).toBe(false);
    expect(isEditablePhotoPath('Makefile')).toBe(false);
    expect(isEditablePhotoPath('image.png.bak')).toBe(false);
    expect(isEditablePhotoPath('.png')).toBe(false);
    expect(isEditablePhotoPath('trailing.')).toBe(false);
    expect(isEditablePhotoPath('')).toBe(false);
    expect(isEditablePhotoPath('   ')).toBe(false);
  });
});
